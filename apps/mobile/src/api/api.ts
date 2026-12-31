import { errorResponseSchema } from '@lupay/contracts';
import { parseCookies, receiveCookies, writeCookies } from './cookies';

const TIMEOUT_MS = 15_000;

/** What went wrong, with the code of the server or `NETWORK` when it could not be reached. */
export class ApiError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
  }
}

/** A place in the phone that only this app can read, protected by the system. */
type SecretStorage = {
  readonly read: () => Promise<string | null>;
  readonly write: (value: string) => Promise<void>;
  readonly remove: () => Promise<void>;
};

type ApiOptions = {
  readonly baseUrl: string;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly storage: SecretStorage;
};

type Schema<T> = { readonly parse: (value: unknown) => T };

export type SessionStatus = 'unknown' | 'signedOut' | 'signedIn';

async function codeOf(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  const parsed = errorResponseSchema.safeParse(body);
  return parsed.success ? parsed.data.error.code : `HTTP_${String(response.status)}`;
}

/**
 * The only way to the server. It keeps the session cookie by itself, in protected storage, instead
 * of leaving it to the network library, which saves it as plain text.
 */
export function createApi({ baseUrl, fetch, storage }: ApiOptions) {
  let cookies = '';
  let status: SessionStatus = 'unknown';
  const listeners = new Set<() => void>();

  function setStatus(next: SessionStatus) {
    if (next !== status) {
      status = next;
      listeners.forEach((listener) => {
        listener();
      });
    }
  }

  async function keep(next: string) {
    if (next !== cookies) {
      cookies = next;
      await (next === '' ? storage.remove() : storage.write(next));
    }
  }

  async function send(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('origin', baseUrl); // The server checks it. No browser fills it in here.
    if (cookies !== '') {
      headers.set('cookie', cookies);
    }
    const sentWith = cookies;
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, { ...init, headers, credentials: 'omit' });
    } catch (error) {
      if (init.signal?.aborted) {
        throw error;
      }
      throw new ApiError('NETWORK');
    }
    const received = response.headers.get('set-cookie');
    // An answer that was on its way when the person left must not bring the session back.
    if (received !== null && sentWith === cookies) {
      await keep(writeCookies(receiveCookies(parseCookies(cookies), received)));
    }
    if (!response.ok) {
      const code = await codeOf(response);
      if (code === 'UNAUTHENTICATED' && sentWith === cookies) {
        await keep('');
        setStatus('signedOut');
      }
      throw new ApiError(code);
    }
    return response;
  }

  /** For everything except the conversation, which takes as long as it needs. */
  async function sendInTime(path: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, TIMEOUT_MS);
    try {
      return await send(path, { ...init, signal: controller.signal });
    } catch (error) {
      throw error instanceof ApiError ? error : new ApiError('NETWORK');
    } finally {
      clearTimeout(timer);
    }
  }

  const sendJson = (method: 'POST' | 'PUT', path: string, body: object) =>
    sendInTime(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  return {
    /** Without a time limit and with the raw answer: for the conversation. */
    send,
    get: async <T>(path: string, schema: Schema<T>): Promise<T> =>
      schema.parse(await (await sendInTime(path)).json()),
    post: async <T>(path: string, body: object, schema: Schema<T>): Promise<T> =>
      schema.parse(await (await sendJson('POST', path, body)).json()),
    /** For what answers nothing. */
    tell: async (method: 'POST' | 'PUT', path: string, body: object): Promise<void> => {
      await sendJson(method, path, body);
    },
    session: {
      status: () => status,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      restore: async () => {
        cookies = (await storage.read().catch(() => null)) ?? '';
        setStatus(cookies === '' ? 'signedOut' : 'signedIn');
      },
      signIn: async (email: string, password: string) => {
        await sendJson('POST', '/v1/auth/sign-in/email', { email, password });
        setStatus('signedIn');
      },
      /** The phone forgets the session even when the server cannot be told. */
      signOut: async () => {
        try {
          await sendInTime('/v1/auth/sign-out', { method: 'POST' });
        } catch {
          // The session that stays on the server ends by itself, and nobody has its key anymore.
        } finally {
          await keep('');
          setStatus('signedOut');
        }
      },
    },
  };
}

export type Api = ReturnType<typeof createApi>;
