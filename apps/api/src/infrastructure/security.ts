import {
  argon2,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
  type Argon2Parameters,
} from 'node:crypto';
import { promisify } from 'node:util';
import { confirmationText } from '@lupay/contracts';
import { err, ok, type DomainError, type Result } from '@lupay/domain';
import { verifyPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import type { OperationContent, Security } from '../application/ports.ts';
import type { AttemptGuard } from './attempt-guard.ts';
import type { Database } from './database.ts';
import { credentials, users } from './schema.ts';

/** The first option that OWASP recommends for Argon2id: 19 MiB, two passes and one thread. */
const ARGON2 = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 };
const SALT_BYTES = 16;
const KEY_BYTES = 32;

const argon2Async = promisify<'argon2id', Argon2Parameters, Buffer>(argon2);

/** PostgreSQL does not keep the order of JSON keys, so they are sorted before hashing. */
export function fingerprint(content: OperationContent): string {
  const entries = Object.entries(content).sort(([a], [b]) => (a < b ? -1 : 1));
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

function areEqual(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createSecurity(options: {
  readonly db: Database;
  readonly guard: AttemptGuard;
  /** The one of the server. Each use derives its own key from it: none can stand for another. */
  readonly secret: string;
}): Security {
  const { db, guard, secret } = options;
  const derive = (use: string) =>
    Buffer.from(hkdfSync('sha256', secret, '', `lupay/${use}`, KEY_BYTES));
  // Six digits are guessed in hours by whoever steals the table, unless they also have this key.
  const pinKey = derive('pin/v1');
  const pinSubject = (userId: string) => `pin:${userId}`;

  const hashWith = (pin: string, salt: Buffer) =>
    argon2Async('argon2id', { ...ARGON2, message: pin, nonce: salt, secret: pinKey });

  async function attempt(
    subject: string,
    isRight: () => Promise<boolean>,
    failure: 'PASSWORD_INCORRECT' | 'PIN_INCORRECT',
  ): Promise<Result<void, DomainError>> {
    const blocked = await guard.begin(subject);
    if (blocked) {
      return err({ code: 'TOO_MANY_ATTEMPTS', retryAfterMs: blocked.retryAfterMs });
    }
    if (!(await isRight())) {
      return err({ code: failure });
    }
    await guard.succeeded(subject);
    return ok(undefined);
  }

  return {
    async checkPassword(userId, password) {
      const [person] = await db
        .select({ email: users.email, hash: credentials.password })
        .from(users)
        .innerJoin(credentials, eq(credentials.userId, users.id))
        .where(and(eq(users.id, userId), eq(credentials.providerId, 'credential')));
      const hash = person?.hash;
      if (!hash) {
        return err({ code: 'PASSWORD_INCORRECT' });
      }
      // The same count as signing in: this route is not a second chance to guess the password.
      return attempt(person.email, () => verifyPassword({ hash, password }), 'PASSWORD_INCORRECT');
    },
    async hashPin(pin) {
      const salt = randomBytes(SALT_BYTES);
      const hash = await hashWith(pin.reveal(), salt);
      return `${salt.toString('base64url')}.${hash.toString('base64url')}`;
    },
    checkPin(userId, pin, stored) {
      const [salt = '', hash = ''] = stored.split('.');
      const isRight = async () =>
        areEqual(
          await hashWith(pin, Buffer.from(salt, 'base64url')),
          Buffer.from(hash, 'base64url'),
        );
      return attempt(pinSubject(userId), isRight, 'PIN_INCORRECT');
    },
    forgetPinAttempts: (userId) => guard.succeeded(pinSubject(userId)),
    secretOf: (deviceId) => derive(`device/v1/${deviceId}`).toString('hex'),
    isSignedBy(deviceId, confirmation, signature) {
      const expected = createHmac('sha256', derive(`device/v1/${deviceId}`))
        .update(confirmationText(confirmation))
        .digest();
      return areEqual(expected, Buffer.from(signature, 'hex'));
    },
  };
}
