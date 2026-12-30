import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { rootCertificates } from 'node:tls';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';

export type Database = PgDatabase<PgQueryResultHKT>;

export type Connection = {
  readonly db: Database;
  /** Runs several statements at once. Only for migrations: it takes no parameters. */
  readonly runScript: (script: string) => Promise<void>;
  readonly close: () => Promise<void>;
};

const PGLITE = 'pglite:';
const MIGRATIONS = new URL('./migrations/', import.meta.url);
/** Supabase signs its servers with its own authority, which Node does not know. It is public. */
const SUPABASE_CA = new URL('./certificates/supabase-root-2021.crt', import.meta.url);
const THIS_MACHINE = new Set(['localhost', '127.0.0.1', '[::1]']);
const CONNECT_TIMEOUT_MS = 10_000;

/** `pglite:` keeps the database in memory and `pglite:<folder>` on disk, both without a server. */
export async function connect(url: string): Promise<Connection> {
  if (url.startsWith(PGLITE)) {
    if (url.includes('://')) {
      // As a folder it would fail with an error that shows the whole text, and with it the password.
      throw new Error('The database address mixes a local folder and a server: leave only one');
    }
    const { PGlite } = await import('@electric-sql/pglite');
    const client = await PGlite.create(url.slice(PGLITE.length) || 'memory://');
    return {
      db: drizzlePglite({ client }),
      runScript: async (script) => {
        await client.exec(script);
      },
      close: () => client.close(),
    };
  }
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    ...serverOptions(url),
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
  });
  // An idle connection was lost, for example because PostgreSQL restarted. The pool already
  // replaces it, but without a listener Node would stop the whole server.
  pool.on('error', () => undefined);
  return {
    db: drizzlePg({ client: pool }),
    runScript: async (script) => {
      await pool.query(script);
    },
    close: () => pool.end(),
  };
}

type ServerOptions = {
  readonly connectionString: string;
  readonly ssl?: { readonly ca: string[]; readonly rejectUnauthorized: true };
};

/**
 * Outside this machine the connection is always encrypted and the server has to prove who it is.
 * `pg` lets the address turn that off, so its TLS parameters are removed.
 */
export function serverOptions(url: string): ServerOptions {
  const address = URL.parse(url);
  if (!address) {
    // The error of `new URL` carries the whole text, and with it the password.
    throw new Error('The database address is not valid. Is the password percent-encoded?');
  }
  if (THIS_MACHINE.has(address.hostname)) {
    return { connectionString: url };
  }
  for (const name of [...address.searchParams.keys()]) {
    if (name.startsWith('ssl') || name === 'uselibpqcompat') {
      address.searchParams.delete(name);
    }
  }
  return {
    connectionString: address.href,
    ssl: {
      ca: [...rootCertificates, readFileSync(SUPABASE_CA, 'utf8')],
      rejectUnauthorized: true,
    },
  };
}

/** Applies each pending file in its own transaction. The lock keeps two servers from overlapping. */
export async function migrate({ db, runScript }: Connection): Promise<void> {
  await runScript('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
  const files = (await readdir(MIGRATIONS)).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    const script = await readFile(new URL(file, MIGRATIONS), 'utf8');
    const applied = await db.execute(`SELECT name FROM schema_migrations WHERE name = '${file}'`);
    if (rowsOf(applied).length === 0) {
      // The insert comes first: if another server got there before, it fails and nothing repeats.
      await runScript(`BEGIN;
        LOCK TABLE schema_migrations IN EXCLUSIVE MODE;
        INSERT INTO schema_migrations (name) VALUES ('${file}');
        ${script}
        COMMIT;`);
    }
  }
}

function rowsOf(result: unknown): readonly unknown[] {
  return typeof result === 'object' &&
    result !== null &&
    'rows' in result &&
    Array.isArray(result.rows)
    ? result.rows
    : [];
}
