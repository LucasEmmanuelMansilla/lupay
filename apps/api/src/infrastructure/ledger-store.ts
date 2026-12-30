import {
  Bill,
  CalendarDate,
  LedgerTransaction,
  Money,
  type DomainError,
  type Result,
} from '@lupay/domain';
import { and, asc, desc, eq, isNull, lt, ne, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AccountBill, Movement, Store } from '../application/ports.ts';
import { accountStore } from './account-store.ts';
import type { Database } from './database.ts';
import { accounts, bills, ledgerEntries, ledgerTransactions } from './schema.ts';

/** Stored rows were valid when written. If one is not anymore, going on would be worse. */
function trusted<T>(result: Result<T, DomainError>, what: string): T {
  if (!result.ok) {
    throw new Error(`Corrupt ${what}: ${result.error.code}`);
  }
  return result.value;
}

/** PostgreSQL returns sums as text because they may not fit in a JavaScript number. */
function sumOf(entries: typeof ledgerEntries) {
  return sql<string>`coalesce(sum(${entries.amountMinor}), 0)::text`;
}

function toMoney(sum: string | undefined): Money {
  return Money.ofMinor(BigInt(sum ?? '0'));
}

const other = alias(ledgerEntries, 'other_entry');

/** The entry of the account joined with the opposite one. Every operation has exactly two. */
function selectMovements(db: Database, accountId: string, condition: SQL | undefined) {
  return db
    .select({
      cursor: ledgerEntries.id,
      amountMinor: ledgerEntries.amountMinor,
      transaction: ledgerTransactions,
      otherAccountId: other.accountId,
      holderName: other.holderName,
      alias: other.alias,
      identifier: other.identifier,
      brand: accounts.brand,
    })
    .from(ledgerEntries)
    .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.transactionId))
    .innerJoin(
      other,
      and(
        eq(other.transactionId, ledgerEntries.transactionId),
        ne(other.accountId, ledgerEntries.accountId),
      ),
    )
    .innerJoin(accounts, eq(accounts.id, other.accountId))
    .where(and(eq(ledgerEntries.accountId, accountId), condition))
    .orderBy(desc(ledgerEntries.id));
}

function toMovement(row: Awaited<ReturnType<typeof selectMovements>>[number]): Movement {
  const { transaction, holderName, alias: aliasThen, identifier, brand } = row;
  return {
    cursor: row.cursor,
    transactionId: transaction.id,
    kind: transaction.kind,
    amount: Money.ofMinor(row.amountMinor),
    note: transaction.note,
    occurredAt: transaction.occurredAt.getTime(),
    counterparty: row.otherAccountId.startsWith('system:')
      ? null
      : { holderName, alias: aliasThen, identifier, brand },
  };
}

export function ledgerStore(db: Database): Store['ledger'] {
  return {
    async balanceOf(accountId) {
      const [row] = await db
        .select({ total: sumOf(ledgerEntries) })
        .from(ledgerEntries)
        .where(eq(ledgerEntries.accountId, accountId));
      return toMoney(row?.total);
    },
    async transferredOn(accountId, date) {
      const day = sql`(${ledgerTransactions.occurredAt} AT TIME ZONE 'America/Argentina/Buenos_Aires')::date`;
      const [row] = await db
        .select({ total: sumOf(ledgerEntries) })
        .from(ledgerEntries)
        .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.transactionId))
        .where(
          and(
            eq(ledgerEntries.accountId, accountId),
            lt(ledgerEntries.amountMinor, 0n),
            eq(ledgerTransactions.kind, 'transfer'),
            sql`${day} = ${date.value}::date`,
          ),
        );
      return toMoney(row?.total).negated();
    },
    async findByKey(idempotencyKey) {
      const [row] = await db
        .select()
        .from(ledgerTransactions)
        .where(eq(ledgerTransactions.idempotencyKey, idempotencyKey));
      if (!row) {
        return null;
      }
      const { kind, note } = row;
      if (kind === 'reversal') {
        throw new Error('Reversals cannot be repeated by idempotency key');
      }
      const entries = await db
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.transactionId, row.id));
      const transaction = LedgerTransaction.create({
        id: row.id,
        idempotencyKey,
        kind,
        occurredAt: row.occurredAt.getTime(),
        entries: entries.map(({ accountId, amountMinor }) => ({
          accountId,
          amount: Money.ofMinor(amountMinor),
        })),
      });
      return { transaction: trusted(transaction, 'ledger transaction'), note };
    },
    async append(transaction, note) {
      await db.insert(ledgerTransactions).values({
        id: transaction.id,
        idempotencyKey: transaction.idempotencyKey,
        kind: transaction.kind,
        note: note.value,
        reverses: transaction.reverses,
        occurredAt: new Date(transaction.occurredAt),
      });
      for (const { accountId, amount } of transaction.entries) {
        const account = await accountStore(db).byId(accountId);
        if (!account) {
          throw new Error('A ledger entry needs an existing account');
        }
        await db.insert(ledgerEntries).values({
          transactionId: transaction.id,
          accountId,
          amountMinor: amount.minor,
          holderName: account.holderName,
          alias: account.alias,
          identifier: account.identifier?.value ?? null,
        });
      }
    },
    async movements(accountId, { before, limit }) {
      const older = before === null ? undefined : lt(ledgerEntries.id, before);
      return (await selectMovements(db, accountId, older).limit(limit)).map(toMovement);
    },
    async movement(accountId, transactionId) {
      const [row] = await selectMovements(
        db,
        accountId,
        eq(ledgerEntries.transactionId, transactionId),
      );
      return row ? toMovement(row) : null;
    },
  };
}

function toAccountBill(row: {
  readonly bill: typeof bills.$inferSelect;
  readonly billerName: string;
  readonly billerBrand: string | null;
}): AccountBill {
  const { bill } = row;
  const { paidTransactionId: transactionId, paidAmountMinor } = bill;
  const details = {
    id: bill.id,
    period: bill.period,
    amount: Money.ofMinor(bill.amountMinor),
    dueOn: trusted(CalendarDate.parse(bill.dueOn), 'due date'),
    lateAmount: Money.ofMinor(bill.lateAmountMinor),
    secondDueOn: trusted(CalendarDate.parse(bill.secondDueOn), 'due date'),
  };
  const payment =
    transactionId !== null && paidAmountMinor !== null
      ? { transactionId, amount: Money.ofMinor(paidAmountMinor) }
      : null;
  return {
    bill: trusted(Bill.create(details, payment), 'bill'),
    billerAccountId: bill.billerAccountId,
    billerName: row.billerName,
    billerBrand: row.billerBrand,
    service: bill.service,
  };
}

export function billStore(db: Database): Store['bills'] {
  const select = () =>
    db
      .select({ bill: bills, billerName: accounts.holderName, billerBrand: accounts.brand })
      .from(bills)
      .innerJoin(accounts, eq(accounts.id, bills.billerAccountId));
  return {
    async ofAccount(accountId) {
      const rows = await select()
        .where(eq(bills.accountId, accountId))
        .orderBy(asc(bills.dueOn), asc(bills.id));
      return rows.map(toAccountBill);
    },
    async lock(billId, accountId) {
      const [row] = await select()
        .where(and(eq(bills.id, billId), eq(bills.accountId, accountId)))
        .for('update', { of: bills });
      return row ? toAccountBill(row) : null;
    },
    async markPaid({ details, payment }) {
      if (!payment) {
        throw new Error('Only a paid bill can be marked as paid');
      }
      const updated = await db
        .update(bills)
        .set({ paidTransactionId: payment.transactionId, paidAmountMinor: payment.amount.minor })
        .where(and(eq(bills.id, details.id), isNull(bills.paidTransactionId)))
        .returning({ id: bills.id });
      if (updated.length !== 1) {
        throw new Error('The bill was already paid');
      }
    },
  };
}
