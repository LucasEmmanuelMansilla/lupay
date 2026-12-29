import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import type { SignInRequest } from '@lupay/contracts';
import { checkCapability } from '@lupay/domain';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { and, eq, gt } from 'drizzle-orm';
import type { Store } from '../application/ports.ts';
import type { Authentication } from '../application/session.ts';
import type { Database } from './database.ts';
import { credentials, sessions, users, verifications } from './schema.ts';
import { createSignInGuard } from './sign-in-guard.ts';

const SUPERUSER_IDLE_SECONDS = 10 * 60;
const DAY_SECONDS = 24 * 60 * 60;
const CLIENT_ADDRESS_HEADER = 'x-lupay-client-address';

const LOGIN_BLOCKED = 'CAPABILITY_BLOCKED';

/**
 * The password was right but the person is blocked. The status is not enough: a request with a
 * foreign origin also gets a 403, before anyone looks at the password.
 */
async function isBlockedPerson(response: Response): Promise<boolean> {
  if (response.status !== 403) {
    return false;
  }
  const body: unknown = await response.clone().json();
  return typeof body === 'object' && body !== null && 'code' in body && body.code === LOGIN_BLOCKED;
}

export type AuthConfig = {
  readonly secret: string;
  readonly baseUrl: string;
  /** How long a session lasts without use. The superuser never gets more than 10 minutes. */
  readonly sessionIdleMinutes: number;
};

export function createAuth(options: {
  readonly db: Database;
  readonly store: Store;
  readonly now: () => number;
  readonly newId: () => string;
  readonly config: AuthConfig;
}) {
  const { db, store, now, config } = options;
  const guard = createSignInGuard(db, now);
  const idleSeconds = config.sessionIdleMinutes * 60;

  const isLoginBlocked = async (userId: string) =>
    !checkCapability(await store.restrictions.ofUser(userId), 'login', now()).ok;

  function expiresAt(role: unknown): Date {
    const seconds = role === 'user' ? idleSeconds : Math.min(idleSeconds, SUPERUSER_IDLE_SECONDS);
    return new Date(now() + seconds * 1000);
  }

  const auth = betterAuth({
    baseURL: config.baseUrl,
    basePath: '/v1/auth',
    secret: config.secret,
    telemetry: { enabled: false },
    logger: { disabled: true }, // Its messages may include emails. Failures reach onError.
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: users,
        session: sessions,
        account: credentials,
        verification: verifications,
      },
    }),
    emailAndPassword: { enabled: true, disableSignUp: true },
    user: { additionalFields: { role: { type: 'string', required: true, input: false } } },
    session: { expiresIn: idleSeconds, updateAge: Math.min(DAY_SECONDS, idleSeconds / 10) },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: { '/sign-in/email': { window: 60, max: 10 } },
    },
    advanced: {
      // Explicit because better-auth turns both checks off on its own when NODE_ENV is `test`.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
      database: { generateId: () => options.newId() },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            if (await isLoginBlocked(session.userId)) {
              throw new APIError('FORBIDDEN', { code: LOGIN_BLOCKED });
            }
            const [user] = await db
              .select({ role: users.role })
              .from(users)
              .where(eq(users.id, session.userId));
            return { data: { ...session, expiresAt: expiresAt(user?.role) } };
          },
        },
        update: {
          // Renewing uses the same length for everyone: here it goes back to the one of each role.
          before: (session, context) =>
            Promise.resolve({
              data: { ...session, expiresAt: expiresAt(context?.context.session?.user.role) },
            }),
        },
      },
    },
  });

  /** Only what we choose reaches better-auth: no redirects or options sent by the client. */
  function forward(path: string, request: Request, clientAddress: string, body?: object) {
    const headers = new Headers({ [CLIENT_ADDRESS_HEADER]: clientAddress });
    for (const name of ['cookie', 'origin', 'user-agent']) {
      const value = request.headers.get(name);
      if (value !== null) {
        headers.set(name, value);
      }
    }
    if (body) {
      headers.set('content-type', 'application/json');
    }
    return auth.handler(
      new Request(new URL(`/v1/auth${path}`, config.baseUrl), {
        method: request.method,
        headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
  }

  return {
    async signIn(
      credentialsSent: SignInRequest,
      request: Request,
      clientAddress: string,
    ): Promise<Response | { readonly retryAfterMs: number }> {
      const { email, password } = credentialsSent;
      const blocked = await guard.begin(email);
      if (blocked) {
        return blocked;
      }
      const response = await forward('/sign-in/email', request, clientAddress, { email, password });
      if (response.ok || (await isBlockedPerson(response))) {
        await guard.succeeded(email);
      }
      return response;
    },

    signOut: (request: Request, clientAddress: string) =>
      forward('/sign-out', request, clientAddress, {}),

    /** Identifies the person and renews the session. */
    async authenticate(requestHeaders: Headers): Promise<Authentication> {
      const { headers, response } = await auth.api.getSession({
        headers: new Headers({ cookie: requestHeaders.get('cookie') ?? '' }),
        returnHeaders: true,
      });
      if (!response) {
        return { status: 'anonymous' };
      }
      const { session, user } = response;
      if (await isLoginBlocked(user.id)) {
        return { status: 'blocked' };
      }
      return {
        status: 'active',
        session: {
          id: session.id,
          userId: user.id,
          role: user.role === 'superuser' ? 'superuser' : 'user',
        },
        setCookies: headers.getSetCookie(),
      };
    },

    /** For long connections: checks the session without renewing it. */
    async isActive(sessionId: string): Promise<boolean> {
      const [session] = await db
        .select({ userId: sessions.userId })
        .from(sessions)
        .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, new Date(now()))));
      return session !== undefined && !(await isLoginBlocked(session.userId));
    },
  };
}
