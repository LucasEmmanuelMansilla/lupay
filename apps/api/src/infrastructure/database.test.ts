import { X509Certificate } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestWallet, type TestWallet } from '../test-support.ts';
import { findBrokenAuditRow } from './audit-log.ts';
import { connect, migrate, serverOptions } from './database.ts';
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

describe('access from outside the server', () => {
  it('protects every table with row level security, also the ones added later', async () => {
    const open = await wallet.db
      .select({ name: sql<string>`relname` })
      .from(sql`pg_class`)
      .where(
        sql`relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') AND NOT relrowsecurity`,
      );
    expect(open).toEqual([]);
  });

  // Supabase creates these roles and gives them everything in `public`, reachable over the internet.
  it('leaves the public roles of Supabase without any permission', async () => {
    const connection = await connect('pglite:');
    try {
      await connection.runScript(`
        CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
          GRANT ALL ON TABLES TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
          GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
          GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;`);
      await migrate(connection);
      await connection.runScript(`
        CREATE TABLE later (id bigint GENERATED ALWAYS AS IDENTITY);
        CREATE FUNCTION later() RETURNS integer LANGUAGE sql AS 'SELECT 1';`);
      const grants = await connection.db
        .select({ grant: sql<string>`object || ' ' || grantee::regrole || ' ' || privilege_type` })
        .from(
          sql`(
            SELECT relname AS object, relacl AS acl FROM pg_class
              WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'S')
            UNION ALL
            SELECT proname, coalesce(proacl, acldefault('f', proowner)) FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
          ) objects CROSS JOIN LATERAL aclexplode(acl)`,
        )
        .where(sql`grantee <> current_user::regrole`);
      expect(grants).toEqual([]);
    } finally {
      await connection.close();
    }
  });
});

describe('connection to a server', () => {
  it.each(['localhost', '127.0.0.1', '[::1]'])('uses no TLS on this machine: %s', (host) => {
    const url = `postgres://postgres@${host}:5432/postgres`;
    expect(serverOptions(url)).toEqual({ connectionString: url });
  });

  it.each(['', '?sslmode=disable', '?sslmode=no-verify&uselibpqcompat=true', '?ssl=0'])(
    'always verifies the certificate of a remote server, whatever the address says: %j',
    (query) => {
      const options = serverOptions(`postgres://user:pass@db.example.com:5432/postgres${query}`);
      expect(options.connectionString).toBe('postgres://user:pass@db.example.com:5432/postgres');
      expect(options.ssl?.rejectUnauthorized).toBe(true);
    },
  );

  it('does not reveal the password when the address is wrong', () => {
    expect(() => serverOptions('postgres://user:se/cret@host:x/db')).toThrow(
      /^The database address is not valid/,
    );
  });

  it('does not reveal the password when a folder and a server are mixed', async () => {
    await expect(connect('pglite:.pglitepostgres://user:secret@localhost/lupay')).rejects.toThrow(
      /^The database address mixes a local folder and a server: leave only one$/,
    );
  });

  it('trusts the authority of Supabase and the usual ones', () => {
    const authorities = serverOptions('postgres://db.example.com/postgres').ssl?.ca ?? [];
    const subjects = authorities.map((pem) => new X509Certificate(pem).subject);
    expect(subjects.filter((subject) => subject.includes('Supabase Root 2021 CA'))).toHaveLength(1);
    expect(subjects.length).toBeGreaterThan(1);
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
