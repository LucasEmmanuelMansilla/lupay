import { createHash } from 'node:crypto';
import { asc, desc, sql } from 'drizzle-orm';
import type { AuditRecord } from '../application/ports.ts';
import type { Database } from './database.ts';
import { auditLog } from './schema.ts';

const FIRST_HASH = '0'.repeat(64);
/** Arbitrary constant: identifies the audit log among PostgreSQL advisory locks. */
const AUDIT_LOCK = 7_201_001;

/** PostgreSQL does not keep the order of JSON keys, so they are sorted before hashing. */
function sortedEntries(value: Readonly<Record<string, string>> | null) {
  return value && Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
}

function hashOf(record: AuditRecord, previousHash: string): string {
  const content = JSON.stringify([
    previousHash,
    record.occurredAt,
    record.actorUserId,
    record.channel,
    record.action,
    record.accountId,
    sortedEntries(record.previousValue),
    sortedEntries(record.newValue),
  ]);
  return createHash('sha256').update(content).digest('hex');
}

/** Each row carries the hash of the one before it, so altering any row breaks the chain. */
export async function appendAudit(db: Database, record: AuditRecord): Promise<void> {
  // Held until the transaction ends: two rows can never follow the same one.
  await db.execute(sql`SELECT pg_advisory_xact_lock(${AUDIT_LOCK})`);
  const [last] = await db
    .select({ hash: auditLog.hash })
    .from(auditLog)
    .orderBy(desc(auditLog.id))
    .limit(1);
  const previousHash = last?.hash ?? FIRST_HASH;
  await db.insert(auditLog).values({
    ...record,
    occurredAt: new Date(record.occurredAt),
    previousHash,
    hash: hashOf(record, previousHash),
  });
}

/** Returns the id of the first altered row, or null when the whole chain is intact. */
export async function findBrokenAuditRow(db: Database): Promise<bigint | null> {
  let previousHash = FIRST_HASH;
  for (const row of await db.select().from(auditLog).orderBy(asc(auditLog.id))) {
    const expected = hashOf({ ...row, occurredAt: row.occurredAt.getTime() }, previousHash);
    if (row.previousHash !== previousHash || row.hash !== expected) {
      return row.id;
    }
    previousHash = row.hash;
  }
  return null;
}
