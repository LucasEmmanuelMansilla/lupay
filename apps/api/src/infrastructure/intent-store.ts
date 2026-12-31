import { Intent } from '@lupay/domain';
import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { OperationContent, Store, StoredIntent } from '../application/ports.ts';
import type { Database } from './database.ts';
import { devices, intents, pins } from './schema.ts';

const minorUnits = z.string().regex(/^[1-9][0-9]*$/);

const scope = z.enum(['transfers', 'bill_payments', 'alias_change', 'login', 'all']);

const adminContent = <Kind extends string, Shape extends z.ZodRawShape>(kind: Kind, shape: Shape) =>
  z.strictObject({
    kind: z.literal(kind),
    targetUserId: z.string(),
    targetAccountId: z.string(),
    targetName: z.string(),
    reason: z.string(),
    ...shape,
  });

const contentSchema: z.ZodType<OperationContent> = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('transfer'),
    toAccountId: z.string(),
    toHolderName: z.string(),
    toAlias: z.string(),
    toIdentifier: z.string(),
    amountMinor: minorUnits,
    note: z.string(),
  }),
  z.strictObject({
    kind: z.literal('bill_payment'),
    billId: z.string(),
    billerAccountId: z.string(),
    amountMinor: minorUnits,
  }),
  z.strictObject({
    kind: z.literal('alias_change'),
    currentAlias: z.string(),
    nextAlias: z.string(),
  }),
  adminContent('balance_adjustment', { requestedMinor: z.string().regex(/^-?[1-9][0-9]*$/) }),
  adminContent('admin_alias_change', { currentAlias: z.string(), nextAlias: z.string() }),
  adminContent('identifier_change', { currentIdentifier: z.string(), nextIdentifier: z.string() }),
  adminContent('restriction', { scope, expiresAt: z.string() }),
  adminContent('restriction_lift', { restrictionId: z.string(), scope }),
]);

function toStoredIntent(row: typeof intents.$inferSelect): StoredIntent {
  const { id, ownerId, capability, contentHash } = row;
  return {
    intent: Intent.restore(
      { id, ownerId, capability, contentHash },
      row.status,
      row.expiresAt?.getTime() ?? null,
    ),
    content: contentSchema.parse(row.content),
    subject: row.subject,
    targetAccountId: row.targetAccountId,
    conversationId: row.conversationId,
    nonce: row.nonce,
    createdAt: row.createdAt.getTime(),
    outcomeMessageId: row.outcomeMessageId,
  };
}

const isWaiting = eq(intents.status, 'awaiting_confirmation');

export function intentStore(db: Database): Store['intents'] {
  const select = (id: string, ownerId: string) =>
    db
      .select()
      .from(intents)
      .where(and(eq(intents.id, id), eq(intents.ownerId, ownerId)));
  return {
    async add({ intent, ...stored }) {
      await db.insert(intents).values({
        ...stored,
        ...intent.details,
        status: intent.status,
        createdAt: new Date(stored.createdAt),
        expiresAt: intent.expiresAt === null ? null : new Date(intent.expiresAt),
      });
    },
    async find(id, ownerId) {
      const [row] = await select(id, ownerId);
      return row ? toStoredIntent(row) : null;
    },
    async lock(id, ownerId) {
      const [row] = await select(id, ownerId).for('update');
      return row ? toStoredIntent(row) : null;
    },
    async ofConversation(conversationId) {
      const rows = await db
        .select()
        .from(intents)
        .where(eq(intents.conversationId, conversationId));
      return rows.map(toStoredIntent);
    },
    async close(id, status, outcomeMessageId) {
      const closed = await db
        .update(intents)
        .set({ status, outcomeMessageId })
        .where(and(eq(intents.id, id), isWaiting))
        .returning({ id: intents.id });
      if (closed.length !== 1) {
        throw new Error('Only an intent that was waiting can end');
      }
    },
    async supersedeOwn({ ownerId, subject, intentId, at }) {
      const isReplaced =
        intentId === null
          ? eq(intents.subject, subject)
          : or(eq(intents.subject, subject), eq(intents.id, intentId));
      await db
        .update(intents)
        .set({
          status: sql`CASE WHEN ${intents.expiresAt} <= ${new Date(at).toISOString()}::timestamptz
            THEN 'expired' ELSE 'superseded' END`,
        })
        .where(and(eq(intents.ownerId, ownerId), isWaiting, isReplaced));
    },
    async supersedePendingTo(accountId, { alias, identifier }) {
      await db
        .update(intents)
        .set({ status: 'superseded' })
        .where(
          and(
            eq(intents.targetAccountId, accountId),
            eq(intents.capability, 'transfers'),
            isWaiting,
            or(
              sql`${intents.content} ->> 'toAlias' IS DISTINCT FROM ${alias}::text`,
              sql`${intents.content} ->> 'toIdentifier' IS DISTINCT FROM ${identifier ?? ''}::text`,
            ),
          ),
        );
    },
    async cancelBlocked(ownerId, scope) {
      await db
        .update(intents)
        .set({ status: 'cancelled' })
        .where(
          and(
            eq(intents.ownerId, ownerId),
            isWaiting,
            scope === 'all' ? isNotNull(intents.capability) : eq(intents.capability, scope),
          ),
        );
    },
  };
}

export function pinStore(db: Database): Store['pins'] {
  const select = (userId: string) =>
    db.select({ hash: pins.hash }).from(pins).where(eq(pins.userId, userId));
  return {
    async hashOf(userId) {
      const [row] = await select(userId);
      return row?.hash ?? null;
    },
    async lockHash(userId) {
      const [row] = await select(userId).for('update');
      return row?.hash ?? null;
    },
    async save(userId, hash, at) {
      const values = { hash, changedAt: new Date(at) };
      await db
        .insert(pins)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: pins.userId, set: values });
    },
  };
}

export function deviceStore(db: Database): Store['devices'] {
  return {
    async isActive(id, userId) {
      const [row] = await db
        .select({ id: devices.id })
        .from(devices)
        .where(and(eq(devices.id, id), eq(devices.userId, userId), isNull(devices.revokedAt)));
      return row !== undefined;
    },
    async add({ id, userId, at }) {
      await db.insert(devices).values({ id, userId, createdAt: new Date(at) });
    },
    async revokeAll(userId, at) {
      await db
        .update(devices)
        .set({ revokedAt: new Date(at) })
        .where(and(eq(devices.userId, userId), isNull(devices.revokedAt)));
    },
  };
}
