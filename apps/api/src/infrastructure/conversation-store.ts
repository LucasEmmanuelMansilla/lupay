import { asc, desc, eq, sql } from 'drizzle-orm';
import type { Store, StoredMessage } from '../application/ports.ts';
import type { Database } from './database.ts';
import { agentUsage, conversations, messages } from './schema.ts';

const toMessage = (row: typeof messages.$inferSelect): StoredMessage => ({
  id: row.id,
  role: row.role,
  content: row.content,
  createdAt: row.createdAt.getTime(),
});

export function conversationStore(db: Database): Store['conversations'] {
  return {
    async create({ id, userId, at }) {
      await db.insert(conversations).values({ id, userId, createdAt: new Date(at) });
    },
    async latestOf(userId) {
      const [row] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.userId, userId))
        .orderBy(desc(conversations.createdAt), desc(conversations.id))
        .limit(1);
      return row?.id ?? null;
    },
    async ownerOf(id) {
      const [row] = await db
        .select({ userId: conversations.userId })
        .from(conversations)
        .where(eq(conversations.id, id));
      return row?.userId ?? null;
    },
    async messagesOf(id) {
      const rows = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, id))
        .orderBy(asc(messages.id));
      return rows.map(toMessage);
    },
    async messageOf(id) {
      const [row] = await db.select().from(messages).where(eq(messages.id, id));
      return row ? toMessage(row) : null;
    },
    async append(id, { role, content, createdAt }) {
      const [row] = await db
        .insert(messages)
        .values({ conversationId: id, role, content, createdAt: new Date(createdAt) })
        .returning({ id: messages.id });
      if (!row) {
        throw new Error('A saved message must have an id');
      }
      return row.id;
    },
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
  };
}

export function agentUsageStore(db: Database): Store['agentUsage'] {
  return {
    async add(userId, { value: usedOn }, usage) {
      await db
        .insert(agentUsage)
        .values({ userId, usedOn, turns: 1, ...usage })
        .onConflictDoUpdate({
          target: [agentUsage.userId, agentUsage.usedOn],
          set: {
            turns: sql`${agentUsage.turns} + 1`,
            inputTokens: sql`${agentUsage.inputTokens} + ${usage.inputTokens}`,
            cachedInputTokens: sql`${agentUsage.cachedInputTokens} + ${usage.cachedInputTokens}`,
            outputTokens: sql`${agentUsage.outputTokens} + ${usage.outputTokens}`,
            costMicros: sql`${agentUsage.costMicros} + ${usage.costMicros}`,
          },
        });
    },
    async costOn({ value: usedOn }, userId) {
      const [row] = await db
        .select({
          own: sql<string>`coalesce(sum(${agentUsage.costMicros})
            FILTER (WHERE ${agentUsage.userId} = ${userId}), 0)::text`,
          everyone: sql<string>`coalesce(sum(${agentUsage.costMicros}), 0)::text`,
        })
        .from(agentUsage)
        .where(eq(agentUsage.usedOn, usedOn));
      return { own: BigInt(row?.own ?? '0'), everyone: BigInt(row?.everyone ?? '0') };
    },
  };
}
