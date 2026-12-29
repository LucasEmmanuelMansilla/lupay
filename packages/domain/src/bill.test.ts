import { describe, expect, it } from 'vitest';
import { Bill } from './bill.ts';
import { CalendarDate } from './calendar-date.ts';
import { Money } from './money.ts';
import { unwrap } from './test-support.ts';

const day = (text: string) => unwrap(CalendarDate.parse(text));
const details = {
  id: 'bill-1',
  period: '2026-11',
  amount: Money.ofMinor(100_00n),
  dueOn: day('2026-12-10'),
  lateAmount: Money.ofMinor(105_00n),
  secondDueOn: day('2026-12-20'),
};
const bill = unwrap(Bill.create(details));

describe('Bill', () => {
  it.each([
    ['2026-12-10', 'pending', 100_00n],
    ['2026-12-11', 'overdue', 105_00n],
    ['2026-12-20', 'overdue', 105_00n],
    ['2027-06-01', 'overdue', 105_00n],
  ])('on %s is %s', (today, status, due) => {
    expect(bill.statusOn(day(today))).toBe(status);
    expect(unwrap(bill.amountDueOn(day(today))).minor).toBe(due);
  });

  it('keeps its payment when it is read back from storage', () => {
    const payment = { transactionId: 'tx-1', amount: details.amount };
    const stored = unwrap(Bill.create(details, payment));
    expect(stored.statusOn(day('2026-12-15'))).toBe('paid');
    expect(stored.payment).toEqual(payment);
  });

  it('is paid only once and records what was charged', () => {
    const paid = unwrap(bill.pay(day('2026-12-15'), 'tx-1'));
    expect(paid.statusOn(day('2026-12-15'))).toBe('paid');
    expect(paid.payment).toEqual({ transactionId: 'tx-1', amount: details.lateAmount });
    expect(paid.pay(day('2026-12-15'), 'tx-2')).toEqual({
      ok: false,
      error: { code: 'BILL_ALREADY_PAID' },
    });
  });

  it.each([
    { amount: Money.zero },
    { lateAmount: Money.ofMinor(99_99n) },
    { secondDueOn: details.dueOn },
    { period: '2026-13' },
  ])('rejects inconsistent data: %j', (change) => {
    expect(Bill.create({ ...details, ...change })).toEqual({
      ok: false,
      error: { code: 'INVALID_BILL' },
    });
  });
});
