import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Database } from './database.ts';
import { signInAttempts } from './schema.ts';

const FREE_ATTEMPTS = 5;
const FIRST_BLOCK_MS = 60 * 1000;
/** Short enough that nobody can lock another person out for long by failing on purpose. */
const LONGEST_BLOCK_MS = 15 * 60 * 1000;
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Progressive block for whoever tries passwords or PINs, by email or by any other subject. It
 * behaves the same for emails that do not exist, so it does not reveal who has an account.
 */
export function createAttemptGuard(db: Database, now: () => number) {
  const hash = (subject: string) => createHash('sha256').update(subject).digest('hex');
  return {
    /** Counts the attempt before checking the secret: parallel attempts cannot slip through. */
    async begin(subject: string): Promise<{ readonly retryAfterMs: number } | null> {
      const emailHash = hash(subject);
      const at = now();
      return db.transaction(async (tx) => {
        await tx
          .insert(signInAttempts)
          .values({ emailHash, failures: 0, lastAttemptAt: new Date(at) })
          .onConflictDoNothing();
        const [row] = await tx
          .select()
          .from(signInAttempts)
          .where(eq(signInAttempts.emailHash, emailHash))
          .for('update');
        const blockedUntil = row?.blockedUntil?.getTime() ?? 0;
        if (blockedUntil > at) {
          return { retryAfterMs: blockedUntil - at };
        }
        const isOld = !row || at - row.lastAttemptAt.getTime() > FORGET_AFTER_MS;
        const failures = (isOld ? 0 : row.failures) + 1;
        const blockMs = Math.min(
          FIRST_BLOCK_MS * 2 ** (failures - FREE_ATTEMPTS),
          LONGEST_BLOCK_MS,
        );
        await tx
          .update(signInAttempts)
          .set({
            failures,
            lastAttemptAt: new Date(at),
            blockedUntil: failures >= FREE_ATTEMPTS ? new Date(at + blockMs) : null,
          })
          .where(eq(signInAttempts.emailHash, emailHash));
        return null;
      });
    },
    async succeeded(subject: string): Promise<void> {
      await db
        .update(signInAttempts)
        .set({ failures: 0, blockedUntil: null })
        .where(eq(signInAttempts.emailHash, hash(subject)));
    },
  };
}

export type AttemptGuard = ReturnType<typeof createAttemptGuard>;
