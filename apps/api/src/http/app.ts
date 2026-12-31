import {
  chatRequestSchema,
  confirmIntentRequestSchema,
  movementsQuerySchema,
  registerDeviceRequestSchema,
  resolveRecipientRequestSchema,
  setPinRequestSchema,
  shortcutRequestSchema,
  signInRequestSchema,
  type BalanceResponse,
  type ChatMessage,
  type ChatRequest,
  type ConfirmIntentRequest,
  type ConfirmIntentResponse,
  type ConversationResponse,
  type DeviceChallengeResponse,
  type ErrorResponse,
  type HealthResponse,
  type IntentsResponse,
  type MeResponse,
  type RecipientResponse,
  type RegisterDeviceResponse,
  type ServerEvent,
  type ShortcutRequest,
  type ShortcutResponse,
  type SignInRequest,
} from '@lupay/contracts';
import type { DomainError, Result } from '@lupay/domain';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { matchedRoutes } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import { streamSSE } from 'hono/streaming';
import type { Actor } from '../application/ports.ts';
import type { Authentication, Session } from '../application/session.ts';
import type { Confirmations, UseCases } from '../application/use-cases.ts';
import {
  presentAccount,
  presentBills,
  presentContacts,
  presentIntents,
  presentLimits,
  presentMovement,
  presentMovements,
} from '../presentation/wallet.ts';
import { createRateLimit } from '../rate-limit.ts';

type AppEnv = { Variables: { session: Session; actor: Actor } };

export type AppServices = {
  /** Commands are left out on purpose: money moves only through a confirmed intent. */
  readonly queries: UseCases['queries'];
  readonly listIntents: UseCases['intents']['list'];
  /** The only door to money and identity. The assistant does not have it (INV-6). */
  readonly confirmations: Omit<Confirmations, 'confirm'> & {
    confirm(
      actor: Actor,
      request: ConfirmIntentRequest & { readonly intentId: string },
    ): Promise<Result<ConfirmIntentResponse, DomainError>>;
  };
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
  /** The conversation. It reads the wallet and prepares operations, but it never confirms them. */
  readonly assistant: {
    start(session: Session): Promise<ConversationResponse>;
    latest(session: Session): Promise<Result<ConversationResponse, { readonly code: string }>>;
    reply(
      session: Session,
      request: ChatRequest,
      signal: AbortSignal,
    ): Promise<Result<Response, { readonly code: string }>>;
    runShortcut(
      session: Session,
      request: ShortcutRequest,
    ): Promise<Result<ChatMessage[], { readonly code: string }>>;
  };
  /** Shared with the agent: both ways of looking up an address count together. */
  readonly allowSearch: (userId: string) => boolean;
  readonly subscribe: (
    userId: string,
    listener: {
      readonly receive: (event: ServerEvent) => void;
      readonly replaced: () => void;
    },
  ) => () => void;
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
/** Far more than the app needs. It is a ceiling over the ones that each route has. */
const REQUESTS_PER_MINUTE = 240;
const MESSAGES_PER_MINUTE = 15;
const CONVERSATIONS_PER_MINUTE = 5;
const SHORTCUTS_PER_MINUTE = 60;
const CONFIRMATIONS_PER_MINUTE = 20;
const PIN_REQUESTS_PER_MINUTE = 10;

type FailureStatus = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 503;

const STATUS: ReadonlyMap<string, FailureStatus> = new Map<string, FailureStatus>([
  ['AGENT_BUSY', 409],
  ['AGENT_QUOTA_EXCEEDED', 429],
  ['AGENT_UNAVAILABLE', 503],
  ['CAPABILITY_BLOCKED', 403],
  ['CONVERSATION_FULL', 409],
  // Not 401: the session is fine, and the app would close it.
  ['DEVICE_NOT_RECOGNIZED', 403],
  ['DEVICE_NOT_TRUSTED', 403],
  ['INTENT_CONTENT_MISMATCH', 409],
  ['INTENT_EXPIRED', 409],
  ['INTENT_NOT_PENDING', 409],
  ['INTENT_SUPERSEDED', 409],
  ['PASSWORD_INCORRECT', 403],
  ['PIN_INCORRECT', 403],
  ['PIN_NOT_SET', 409],
  ['SUPERUSER_ONLY', 403],
]);

function fail(c: Context, status: FailureStatus, code: string) {
  return c.json({ error: { code } } satisfies ErrorResponse, status);
}

function failWith(c: Context, error: DomainError | { readonly code: string }) {
  if ('retryAfterMs' in error) {
    c.header('retry-after', Math.ceil(error.retryAfterMs / 1000).toString());
    return fail(c, 429, error.code);
  }
  const { code } = error;
  return fail(c, STATUS.get(code) ?? (code.endsWith('_NOT_FOUND') ? 404 : 422), code);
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
  const routes = new Hono<AppEnv>();
  const allowRequest = createRateLimit({
    max: REQUESTS_PER_MINUTE,
    windowMs: 60_000,
    now: services.now,
  });
  routes.use(requireSession(services));
  routes.use(async (c, next) => {
    if (!allowRequest(c.get('session').userId)) {
      return fail(c, 429, 'TOO_MANY_REQUESTS');
    }
    await next();
    return undefined;
  });

  routes.get('/me', async (c) => {
    const { userId, role } = c.get('session');
    const hasPin = await services.confirmations.hasPin(c.get('actor'));
    return c.json({ userId, role, hasPin } satisfies MeResponse);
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
    return result.ok ? c.json(presentLimits(result.value)) : failWith(c, result.error);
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
    return result.ok ? c.json(presentMovements(result.value)) : failWith(c, result.error);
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
    if (!services.allowSearch(c.get('session').userId)) {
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
      const unsubscribe = services.subscribe(session.userId, {
        receive: (event) => {
          void stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
        },
        replaced: () => {
          void stream.close();
        },
      });
      stream.onAbort(unsubscribe);
      try {
        await stream.writeSSE({ event: 'ready', data: '{}' });
        // Checking does not renew the session: an open connection is not use.
        while (!stream.aborted && !stream.closed && (await services.auth.isActive(session.id))) {
          await stream.sleep(services.heartbeatMs);
          await stream.writeSSE({ event: 'ping', data: '{}' });
        }
      } finally {
        unsubscribe();
      }
    });
  });

  addConversationRoutes(routes, services);
  addConfirmationRoutes(routes, services);
  return routes;
}

function addConversationRoutes(routes: Hono<AppEnv>, services: AppServices): void {
  const { assistant, now } = services;
  const perMinute = (max: number) => createRateLimit({ max, windowMs: 60_000, now });
  const allowMessage = perMinute(MESSAGES_PER_MINUTE);
  const allowConversation = perMinute(CONVERSATIONS_PER_MINUTE);
  const allowShortcut = perMinute(SHORTCUTS_PER_MINUTE);

  routes.post('/conversations', async (c) => {
    const session = c.get('session');
    return allowConversation(session.userId)
      ? c.json(await assistant.start(session), 201)
      : fail(c, 429, 'TOO_MANY_REQUESTS');
  });

  routes.get('/conversations/latest', async (c) => {
    const result = await assistant.latest(c.get('session'));
    return result.ok ? c.json(result.value) : failWith(c, result.error);
  });

  routes.post('/chat', async (c) => {
    const session = c.get('session');
    if (!allowMessage(session.userId)) {
      return fail(c, 429, 'TOO_MANY_REQUESTS');
    }
    const body = chatRequestSchema.safeParse(await readJson(c));
    if (!body.success) {
      return fail(c, 400, 'INVALID_REQUEST');
    }
    const result = await assistant.reply(session, body.data, c.req.raw.signal);
    return result.ok ? result.value : failWith(c, result.error);
  });

  routes.post('/shortcuts', async (c) => {
    const session = c.get('session');
    if (!allowShortcut(session.userId)) {
      return fail(c, 429, 'TOO_MANY_REQUESTS');
    }
    const body = shortcutRequestSchema.safeParse(await readJson(c));
    if (!body.success) {
      return fail(c, 400, 'INVALID_REQUEST');
    }
    const result = await assistant.runShortcut(session, body.data);
    return result.ok
      ? c.json({ messages: result.value } satisfies ShortcutResponse)
      : failWith(c, result.error);
  });
}

/**
 * How a person confirms: outside the chat and without the model. Everything that proves who they are
 * travels in the body, never in the URL.
 */
function addConfirmationRoutes(routes: Hono<AppEnv>, services: AppServices): void {
  const { confirmations, listIntents, now } = services;
  const allowConfirmation = createRateLimit({
    max: CONFIRMATIONS_PER_MINUTE,
    windowMs: 60_000,
    now,
  });
  const allowPin = createRateLimit({ max: PIN_REQUESTS_PER_MINUTE, windowMs: 60_000, now });

  routes.get('/conversations/:id/intents', async (c) => {
    const result = await listIntents(c.get('actor'), { conversationId: c.req.param('id') });
    return result.ok
      ? c.json({ intents: presentIntents(result.value) } satisfies IntentsResponse)
      : failWith(c, result.error);
  });

  routes.post('/intents/:id/confirm', async (c) => {
    if (!allowConfirmation(c.get('session').userId)) {
      return fail(c, 429, 'TOO_MANY_REQUESTS');
    }
    const body = confirmIntentRequestSchema.safeParse(await readJson(c));
    if (!body.success) {
      return fail(c, 400, 'INVALID_REQUEST');
    }
    const request = { ...body.data, intentId: c.req.param('id') };
    const result = await confirmations.confirm(c.get('actor'), request);
    return result.ok ? c.json(result.value) : failWith(c, result.error);
  });

  routes.post('/intents/:id/cancel', async (c) => {
    const result = await confirmations.cancel(c.get('actor'), { intentId: c.req.param('id') });
    return result.ok ? c.body(null, 204) : failWith(c, result.error);
  });

  routes.put('/pin', async (c) => {
    if (!allowPin(c.get('session').userId)) {
      return fail(c, 429, 'TOO_MANY_REQUESTS');
    }
    const body = setPinRequestSchema.safeParse(await readJson(c));
    if (!body.success) {
      return fail(c, 400, 'INVALID_REQUEST');
    }
    const result = await confirmations.setPin(c.get('actor'), body.data);
    return result.ok ? c.body(null, 204) : failWith(c, result.error);
  });

  routes.post('/devices/challenge', (c) => {
    const challenge = confirmations.challengeDevice(c.get('actor'));
    return c.json({ challenge } satisfies DeviceChallengeResponse);
  });

  routes.post('/devices', async (c) => {
    if (!allowPin(c.get('session').userId)) {
      return fail(c, 429, 'TOO_MANY_REQUESTS');
    }
    const body = registerDeviceRequestSchema.safeParse(await readJson(c));
    if (!body.success) {
      return fail(c, 400, 'INVALID_REQUEST');
    }
    const result = await confirmations.registerDevice(c.get('actor'), body.data);
    return result.ok
      ? c.json(result.value satisfies RegisterDeviceResponse, 201)
      : failWith(c, result.error);
  });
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
