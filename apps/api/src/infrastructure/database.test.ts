import { sql } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestWallet, type TestWallet } from '../test-support.ts';
import { findBrokenAuditRow } from './audit-log.ts';
import { migrate } from './database.ts';
import * as schema from './schema.ts';

let wallet: TestWallet;
beforeAll(async () => {
  wallet = await createTestWallet();
});
afterAll(() => wallet.connection.close());

const run = (statement: string) => wallet.connection.runScript(statement);

describe('migrations', () => {
  it('can run again without repeating anything', async () => {
    await expect(migrate(wallet.connection)).resolves.toBeUndefined();
  });

  it('create the same columns that the code declares', async () => {
    const declared = Object.values(schema)
      .filter((table) => table instanceof PgTable)
      .flatMap((table) => {
        const { name, columns } = getTableConfig(table);
        return columns.map(
          (column) =>
            `${name}.${column.name} ${column.getSQLType()} ${column.notNull ? 'required' : 'optional'}`,
        );
      });
    const rows = await wallet.db
      .select({
        column: sql<string>`c.table_name || '.' || c.column_name || ' ' || c.data_type
          || CASE c.is_nullable WHEN 'NO' THEN ' required' ELSE ' optional' END`,
      })
      .from(sql`information_schema.columns c`)
      .where(sql`c.table_schema = 'public' AND c.table_name <> 'schema_migrations'`);
    expect(rows.map(({ column }) => column).sort()).toEqual(declared.sort());
  });
});

describe('append-only tables', () => {
  it.each([
    ['ledger_transactions', "note = 'x'"],
    ['ledger_entries', 'amount_minor = 1'],
    ['alias_changes', "previous_alias = 'x'"],
    ['audit_log', "hash = 'x'"],
  ])('%s rejects changes and removals', async (table, change) => {
    await expect(run(`UPDATE ${table} SET ${change}`)).rejects.toThrow('append-only');
    await expect(run(`DELETE FROM ${table}`)).rejects.toThrow('append-only');
    await expect(run(`TRUNCATE ${table} CASCADE`)).rejects.toThrow('append-only');
  });
});

describe('ledger checks inside the database', () => {
  const insert = (id: string, entries: readonly (readonly [string, number])[]) =>
    run(`BEGIN;
      INSERT INTO ledger_transactions (id, idempotency_key, kind, note, occurred_at)
        VALUES ('${id}', '${id}', 'transfer', '', now());
      ${entries
        .map(
          ([account, amount]) =>
            `INSERT INTO ledger_entries (transaction_id, account_id, amount_minor, holder_name)
             VALUES ('${id}', '${account}', ${String(amount)}, '');`,
        )
        .join('')}
      COMMIT;`);

  it('reject transactions that do not add up to zero', async () => {
    const { accountId } = await wallet.createPerson();
    await expect(
      insert('unbalanced', [
        ['system:adjustments', -100],
        [accountId, 99],
      ]),
    ).rejects.toThrow('not balanced');
    await expect(insert('single', [[accountId, 1]])).rejects.toThrow('not balanced');
  });

  it('reject a person ending below zero even if the code forgot to check', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 100n });
    const beto = await wallet.createPerson();
    await expect(
      insert('overdraft', [
        [ana.accountId, -101],
        [beto.accountId, 101],
      ]),
    ).rejects.toThrow('would become negative');
    expect(await wallet.balanceOf(ana)).toBe(100n);
  });
});

it('the audit chain reveals an altered row', async () => {
  const ana = await wallet.createPerson({ balanceMinor: 500n });
  const beto = await wallet.createPerson();
  await wallet.send(ana, beto, 200n);
  expect(await findBrokenAuditRow(wallet.db)).toBeNull();

  // Someone with full control of the database.
  await run(`ALTER TABLE audit_log DISABLE TRIGGER USER;
    UPDATE audit_log SET new_value = jsonb_set(new_value, '{amountMinor}', '"1"')
      WHERE action = 'transfer';
    ALTER TABLE audit_log ENABLE TRIGGER USER;`);
  expect(await findBrokenAuditRow(wallet.db)).not.toBeNull();
});
