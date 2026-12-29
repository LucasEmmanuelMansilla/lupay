import { readdir, readFile } from 'node:fs/promises';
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

/** `pglite:` keeps the database in memory and `pglite:<folder>` on disk, both without a server. */
export async function connect(url: string): Promise<Connection> {
  if (url.startsWith(PGLITE)) {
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
  const pool = new pg.Pool({ connectionString: url });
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
