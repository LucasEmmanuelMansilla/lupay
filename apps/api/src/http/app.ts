import {
  movementsQuerySchema,
  resolveRecipientRequestSchema,
  signInRequestSchema,
  type BalanceResponse,
  type ErrorResponse,
  type HealthResponse,
  type LimitsResponse,
  type MeResponse,
  type MovementsResponse,
  type RecipientResponse,
  type ServerEvent,
  type SignInRequest,
} from '@lupay/contracts';
import type { DomainError } from '@lupay/domain';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { matchedRoutes } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import { streamSSE } from 'hono/streaming';
import type { Actor } from '../application/ports.ts';
import type { Authentication, Session } from '../application/session.ts';
import type { UseCases } from '../application/use-cases.ts';
import { presentAccount, presentBills, presentContacts, presentMovement } from './presenters.ts';
import { createRateLimit } from './rate-limit.ts';

type AppEnv = { Variables: { session: Session; actor: Actor } };

export type AppServices = {
  /** Commands are left out on purpose: money moves only with a signed confirmation (M5). */
  readonly queries: UseCases['queries'];
  readonly auth: {
    signIn(
      credentials: SignInRequest,
      request: Request,
      clientAddress: string,
    ): Promise<Response | { readonly retryAfterMs: number }>;
    signOut(request: Request, clientAddress: string): Promise<Response>;
    authenticate(headers: Headers): Promise<Authentication>;
    isActive(sessionId: string): Promise<boolean>;
  };
  readonly subscribe: (userId: string, listener: (event: ServerEvent) => void) => () => void;
  readonly clientAddress: (context: Context) => string;
  readonly log: {
    request(entry: {
      readonly method: string;
      readonly route: string;
      readonly status: number;
      readonly durationMs: number;
    }): void;
    failure(error: unknown): void;
  };
  readonly now: () => number;
  readonly heartbeatMs: number;
};

const MAX_BODY_BYTES = 16 * 1024;
const RECIPIENT_SEARCHES_PER_MINUTE = 20;

function fail(c: Context, status: 400 | 401 | 403 | 404 | 413 | 422 | 429 | 500, code: string) {
  return c.json({ error: { code } } satisfies ErrorResponse, status);
}

function failWith(c: Context, error: DomainError) {
  const { code } = error;
  if (code.endsWith('_NOT_FOUND')) {
    return fail(c, 404, code);
  }
  return fail(c, code === 'CAPABILITY_BLOCKED' ? 403 : 422, code);
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined; // The schema rejects it like any other invalid body.
  }
}

function requireSession({ auth }: AppServices): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const result = await auth.authenticate(c.req.raw.headers);
    if (result.status === 'anonymous') {
      return fail(c, 401, 'UNAUTHENTICATED');
    }
    if (result.status === 'blocked') {
      return fail(c, 403, 'CAPABILITY_BLOCKED');
    }
    for (const cookie of result.setCookies) {
      c.header('set-cookie', cookie, { append: true });
    }
    c.set('session', result.session);
    c.set('actor', { userId: result.session.userId, channel: 'app' });
    await next();
    return undefined;
  };
}

function walletRoutes(services: AppServices): Hono<AppEnv> {
  const { queries } = services;
  const allowSearch = createRateLimit({
    max: RECIPIENT_SEARCHES_PER_MINUTE,
    windowMs: 60_000,
    now: services.now,
  });
  const routes = new Hono<AppEnv>();
  routes.use(requireSession(services));

  routes.get('/me', (c) => {
    const { userId, role } = c.get('session');
    return c.json({ userId, role } satisfies MeResponse);
  });

  routes.get('/balance', async (c) => {
    const result = await queries.getBalance(c.get('actor'));
    return result.ok
      ? c.json({ balance: result.value.toJSON() } satisfies BalanceResponse)
      : failWith(c, result.error);
  });

  routes.get('/account', async (c) => {
    const result = await queries.getAccountData(c.get('actor'));
    return result.ok ? c.json(presentAccount(result.value)) : failWith(c, result.error);
  });

  routes.get('/limits', async (c) => {
    const result = await queries.getLimits(c.get('actor'));
    if (!result.ok) {
      return failWith(c, result.error);
    }
    const { perTransfer, daily, remainingToday } = result.value;
    return c.json({
      perTransfer: perTransfer.toJSON(),
      daily: daily.toJSON(),
      remainingToday: remainingToday.toJSON(),
    } satisfies LimitsResponse);
  });

  routes.get('/movements', async (c) => {
    const query = movementsQuerySchema.safeParse(c.req.query());
    if (!query.success) {
      return fail(c, 400, 'INVALID_REQUEST');
    }
    const { before, limit } = query.data;
    const result = await queries.listMovements(c.get('actor'), {
      before: before === undefined ? null : BigInt(before),
      limit,
    });
    if (!result.ok) {
      return failWith(c, result.error);
    }
    return c.json({
      movements: result.value.movements.map(presentMovement),
      next: result.value.next?.toString() ?? null,
    } satisfies MovementsResponse);
  });

  routes.get('/movements/:id', async (c) => {
    const result = await queries.getMovement(c.get('actor'), { transactionId: c.req.param('id') });
    return result.ok ? c.json(presentMovement(result.value)) : failWith(c, result.error);
  });

  routes.get('/bills', async (c) => {
    const result = await queries.listBills(c.get('actor'));
    return result.ok ? c.json(presentBills(result.value)) : failWith(c, result.error);
  });

  routes.get('/contacts', async (c) => {
    const result = await queries.listContacts(c.get('actor'));
    return result.ok ? c.json(presentContacts(result.value)) : failWith(c, result.error);
  });

  // POST although it only reads: a CVU must not end up in a URL.
  routes.post('/recipients/resolve', async (c) => {
    if (!allowSearch(c.get('session').userId)) {
      return fail(c, 429, 'TOO_MANY_REQUESTS');
    }
    const body = resolveRecipientRequestSchema.safeParse(await readJson(c));
    if (!body.success) {
      return fail(c, 400, 'INVALID_REQUEST');
    }
    const result = await queries.resolveRecipient(c.get('actor'), body.data);
    if (!result.ok) {
      return failWith(c, result.error);
    }
    const { account, isOwn, hasRecentAlias } = result.value;
    return c.json({
      ...presentAccount(account),
      accountId: account.id,
      isOwn,
      hasRecentAlias,
    } satisfies RecipientResponse);
  });

  routes.get('/events', (c) => {
    const session = c.get('session');
    return streamSSE(c, async (stream) => {
      const unsubscribe = services.subscribe(session.userId, (event) => {
        void stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
      });
      stream.onAbort(unsubscribe);
      try {
        await stream.writeSSE({ event: 'ready', data: '{}' });
        // Checking does not renew the session: an open connection is not use.
        while (!stream.aborted && (await services.auth.isActive(session.id))) {
          await stream.sleep(services.heartbeatMs);
          await stream.writeSSE({ event: 'ping', data: '{}' });
        }
      } finally {
        unsubscribe();
      }
    });
  });

  return routes;
}

export function createApp(services: AppServices): Hono<AppEnv> {
  const { auth, clientAddress, log, now } = services;
  const app = new Hono<AppEnv>();

  app.use(async (c, next) => {
    const startedAt = now();
    await next();
    // The route pattern, not the URL: it carries no identifiers.
    log.request({
      method: c.req.method,
      route: matchedRoutes(c).findLast(({ path }) => !path.endsWith('*'))?.path ?? 'unknown',
      status: c.res.status,
      durationMs: now() - startedAt,
    });
  });
  app.use(secureHeaders());
  app.use(
    bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => fail(c, 413, 'REQUEST_TOO_LARGE') }),
  );
  app.use('/v1/*', async (c, next) => {
    c.header('cache-control', 'no-store');
    await next();
  });
  app.onError((error, c) => {
    log.failure(error);
    return fail(c, 500, 'INTERNAL_ERROR');
  });
  app.notFound((c) => fail(c, 404, 'NOT_FOUND'));

  app.get('/health', (c) => c.json({ status: 'ok' } satisfies HealthResponse));

  // The only better-auth routes that exist for the outside.
  app.post('/v1/auth/sign-in/email', async (c) => {
    const body = signInRequestSchema.safeParse(await readJson(c));
    if (!body.success) {
      return fail(c, 400, 'INVALID_REQUEST');
    }
    const result = await auth.signIn(body.data, c.req.raw, clientAddress(c));
    if (result instanceof Response) {
      return result;
    }
    c.header('retry-after', Math.ceil(result.retryAfterMs / 1000).toString());
    return fail(c, 429, 'TOO_MANY_REQUESTS');
  });
  app.post('/v1/auth/sign-out', (c) => auth.signOut(c.req.raw, clientAddress(c)));

  app.route('/v1', walletRoutes(services));
  return app;
}
