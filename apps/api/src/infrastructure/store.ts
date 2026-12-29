import { err, ok, Restriction, type DomainError, type Result } from '@lupay/domain';
import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';
import type { Dependencies, Store } from '../application/ports.ts';
import { accountStore, aliasStore, contactStore } from './account-store.ts';
import { appendAudit } from './audit-log.ts';
import type { Database } from './database.ts';
import { billStore, ledgerStore } from './ledger-store.ts';
import { conversations, intents, messages, outbox, restrictions } from './schema.ts';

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
        .select({ id: outbox.id, type: outbox.type, accountId: outbox.accountId })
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
    aliases: aliasStore(db),
    ledger: ledgerStore(db),
    bills: billStore(db),
    contacts: contactStore(db),
    restrictions: restrictionStore(db),
    intents: {
      async supersedePendingTo(accountId) {
        await db
          .update(intents)
          .set({ status: 'superseded' })
          .where(
            and(
              eq(intents.targetAccountId, accountId),
              eq(intents.status, 'awaiting_confirmation'),
            ),
          );
      },
    },
    conversations: {
      async addSystemMessage(userId, content, at) {
        const own = await db
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.userId, userId));
        if (own.length > 0) {
          await db.insert(messages).values(
            own.map(({ id }) => ({
              conversationId: id,
              role: 'system' as const,
              content,
              createdAt: new Date(at),
            })),
          );
        }
      },
    },
    audit: { append: (record) => appendAudit(db, record) },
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
