import type { CalendarDate } from './calendar-date.ts';
import type { DomainError } from './errors.ts';
import type { Money } from './money.ts';
import { err, ok, type Result } from './result.ts';

type BillDetails = {
  readonly id: string;
  /** Billed period, as "YYYY-MM". */
  readonly period: string;
  readonly amount: Money;
  readonly dueOn: CalendarDate;
  /** Total set by the biller for payments after the first due date, surcharge included. */
  readonly lateAmount: Money;
  readonly secondDueOn: CalendarDate;
};

type BillPayment = { readonly transactionId: string; readonly amount: Money };

const PERIOD = /^[0-9]{4}-(?:0[1-9]|1[0-2])$/;

export class Bill {
  readonly details: BillDetails;
  readonly payment: BillPayment | null;

  private constructor(details: BillDetails, payment: BillPayment | null) {
    this.details = details;
    this.payment = payment;
  }

  /** `payment` is only for bills already paid when they are read back from storage. */
  static create(
    details: BillDetails,
    payment: BillPayment | null = null,
  ): Result<Bill, DomainError> {
    const isValid =
      PERIOD.test(details.period) &&
      details.amount.isPositive() &&
      !details.amount.isGreaterThan(details.lateAmount) &&
      details.secondDueOn.isAfter(details.dueOn);
    return isValid ? ok(new Bill(details, payment)) : err({ code: 'INVALID_BILL' });
  }

  statusOn(today: CalendarDate): 'pending' | 'overdue' | 'paid' {
    if (this.payment) {
      return 'paid';
    }
    return today.isAfter(this.details.dueOn) ? 'overdue' : 'pending';
  }

  /** The late amount has no end date: an old bill can always be settled. */
  amountDueOn(today: CalendarDate): Result<Money, DomainError> {
    const status = this.statusOn(today);
    if (status === 'paid') {
      return err({ code: 'BILL_ALREADY_PAID' });
    }
    return ok(status === 'overdue' ? this.details.lateAmount : this.details.amount);
  }

  pay(today: CalendarDate, transactionId: string): Result<Bill, DomainError> {
    const due = this.amountDueOn(today);
    return due.ok ? ok(new Bill(this.details, { transactionId, amount: due.value })) : due;
  }
}
