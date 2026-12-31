import { err, ok, Restriction, type DomainError, type Result } from '@lupay/domain';
import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';
import type { Dependencies, Store } from '../application/ports.ts';
import { accountStore, aliasStore, contactStore, identifierStore } from './account-store.ts';
import { auditStore } from './audit-log.ts';
import { agentUsageStore, conversationStore } from './conversation-store.ts';
import type { Database } from './database.ts';
import { deviceStore, intentStore, pinStore } from './intent-store.ts';
import { billStore, ledgerStore } from './ledger-store.ts';
import { outbox, restrictions, sessions, users } from './schema.ts';

const MAX_RETRY_DELAY_MS = 5 * 60 * 1000;

function restrictionStore(db: Database): Store['restrictions'] {
  return {
    async ofUser(userId) {
      const rows = await db.select().from(restrictions).where(eq(restrictions.userId, userId));
      return rows.map((row) => {
        const restriction = Restriction.create({
          id: row.id,
          scope: row.scope,
          reason: row.reason,
          authorId: row.authorId,
          createdAt: row.createdAt.getTime(),
          expiresAt: row.expiresAt?.getTime() ?? null,
        });
        const current =
          restriction.ok && row.liftedBy !== null && row.liftedAt !== null
            ? restriction.value.lift(row.liftedBy, row.liftedAt.getTime())
            : restriction;
        if (!current.ok) {
          // Ignoring it could unblock someone.
          throw new Error(`Corrupt restriction ${row.id}: ${current.error.code}`);
        }
        return current.value;
      });
    },
    async add(userId, { details }) {
      const { createdAt, expiresAt, ...rest } = details;
      await db.insert(restrictions).values({
        ...rest,
        userId,
        createdAt: new Date(createdAt),
        expiresAt: expiresAt === null ? null : new Date(expiresAt),
      });
    },
    async lift({ details, lifted }) {
      if (!lifted) {
        throw new Error('Only a lifted restriction can be saved as lifted');
      }
      const saved = await db
        .update(restrictions)
        .set({ liftedBy: lifted.authorId, liftedAt: new Date(lifted.at) })
        .where(and(eq(restrictions.id, details.id), isNull(restrictions.liftedAt)))
        .returning({ id: restrictions.id });
      if (saved.length !== 1) {
        throw new Error('The restriction was already lifted');
      }
    },
  };
}

function outboxStore(db: Database): Store['outbox'] {
  return {
    async append(event, at) {
      const instant = new Date(at);
      await db
        .insert(outbox)
        .values({ ...event, createdAt: instant, nextAttemptAt: instant, attempts: 0 });
    },
    async claimNext(now) {
      const [row] = await db
        .select({
          id: outbox.id,
          type: outbox.type,
          accountId: outbox.accountId,
          causedBy: outbox.causedBy,
          subjectId: outbox.subjectId,
        })
        .from(outbox)
        .where(and(isNull(outbox.processedAt), lte(outbox.nextAttemptAt, new Date(now))))
        .orderBy(asc(outbox.nextAttemptAt), asc(outbox.id))
        .limit(1)
        .for('update', { skipLocked: true });
      return row ?? null;
    },
    async markProcessed(id, at) {
      await db
        .update(outbox)
        .set({ processedAt: new Date(at) })
        .where(eq(outbox.id, id));
    },
    async postpone(id, now) {
      const [row] = await db
        .update(outbox)
        .set({ attempts: sql`${outbox.attempts} + 1` })
        .where(eq(outbox.id, id))
        .returning({ attempts: outbox.attempts });
      const delay = Math.min(1000 * 2 ** (row?.attempts ?? 0), MAX_RETRY_DELAY_MS);
      await db
        .update(outbox)
        .set({ nextAttemptAt: new Date(now + delay) })
        .where(eq(outbox.id, id));
    },
  };
}

export function createStore(db: Database): Store {
  return {
    accounts: accountStore(db),
    users: {
      async roleOf(userId) {
        const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
        return row?.role ?? null;
      },
    },
    sessions: {
      async closeAll(userId) {
        await db.delete(sessions).where(eq(sessions.userId, userId));
      },
    },
    aliases: aliasStore(db),
    identifiers: identifierStore(db),
    ledger: ledgerStore(db),
    bills: billStore(db),
    contacts: contactStore(db),
    restrictions: restrictionStore(db),
    intents: intentStore(db),
    pins: pinStore(db),
    devices: deviceStore(db),
    conversations: conversationStore(db),
    agentUsage: agentUsageStore(db),
    audit: auditStore(db),
    outbox: outboxStore(db),
  };
}

/** Carries an expected error out of the transaction so that the database undoes it. */
class Rollback extends Error {
  readonly reason: DomainError;

  constructor(reason: DomainError) {
    super(reason.code);
    this.reason = reason;
  }
}

export function createUnitOfWork(db: Database): Dependencies['atomically'] {
  return async <T>(work: (store: Store) => Promise<Result<T, DomainError>>) => {
    try {
      return ok(
        await db.transaction(async (tx) => {
          const result = await work(createStore(tx));
          if (!result.ok) {
            throw new Rollback(result.error);
          }
          return result.value;
        }),
      );
    } catch (error) {
      if (error instanceof Rollback) {
        return err(error.reason);
      }
      throw error;
    }
  };
}
