import { balanceResponseSchema } from '@lupay/contracts';
import { ApiError, createApi } from './api';

type Call = { readonly url: string; readonly init: RequestInit };

const json = (body: object, init: ResponseInit = {}) => new Response(JSON.stringify(body), init);

function setUp(answers: (() => Promise<Response>)[], saved: string | null = null) {
  const calls: Call[] = [];
  let stored = saved;
  const api = createApi({
    baseUrl: 'https://api.test',
    fetch: (url, init) => {
      calls.push({ url, init });
      const answer = answers.shift();
      return answer ? answer() : Promise.reject(new TypeError('no answer'));
    },
    storage: {
      read: () => Promise.resolve(stored),
      write: (value) => {
        stored = value;
        return Promise.resolve();
      },
      remove: () => {
        stored = null;
        return Promise.resolve();
      },
    },
  });
  const headerOf = (index: number, name: string) =>
    new Headers(calls[index]?.init.headers).get(name);
  return { api, calls, headerOf, stored: () => stored };
}

const answer = (response: Response) => () => Promise.resolve(response);
const signedIn = () => answer(json({}, { headers: { 'set-cookie': 'token=one; Path=/' } }));
const balance = { balance: { amountMinor: '5', currency: 'ARS' } };

test('keeps the session in protected storage and sends it only to the API', async () => {
  const renewed = json(balance, { headers: { 'set-cookie': 'token=two; Path=/' } });
  const { api, calls, headerOf, stored } = setUp([
    signedIn(),
    answer(renewed),
    answer(json(balance)),
  ]);
  await api.session.restore();
  expect(api.session.status()).toBe('signedOut');
  await api.session.signIn('ana@lupay.test', 'x');
  expect([api.session.status(), stored()]).toEqual(['signedIn', 'token=one']);
  await api.get('/v1/balance', balanceResponseSchema);
  await api.get('/v1/balance', balanceResponseSchema);
  expect([headerOf(1, 'cookie'), headerOf(2, 'cookie')]).toEqual(['token=one', 'token=two']);
  expect(stored()).toBe('token=two');
  expect(calls.every(({ url }) => url.startsWith('https://api.test/v1/'))).toBe(true);
  // The network library must not keep its own copy, which would be plain text.
  expect(calls.every(({ init }) => init.credentials === 'omit')).toBe(true);
});

test('a session that ended sends the person to sign in', async () => {
  const ended = answer(json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 }));
  const { api, stored } = setUp([ended], 'token=old');
  await api.session.restore();
  expect(api.session.status()).toBe('signedIn');
  await expect(api.get('/v1/balance', balanceResponseSchema)).rejects.toThrow('UNAUTHENTICATED');
  expect([api.session.status(), stored()]).toEqual(['signedOut', null]);
});

test('signing out forgets the session even without network', async () => {
  const { api, stored } = setUp([], 'token=old');
  await api.session.restore();
  await api.session.signOut();
  expect([api.session.status(), stored()]).toEqual(['signedOut', null]);
});

test('an answer that arrives after signing out does not bring the session back', async () => {
  let arrive: (response: Response) => void = () => undefined;
  const late = () =>
    new Promise<Response>((resolve) => {
      arrive = resolve;
    });
  const { api, stored } = setUp([late, answer(json({}))], 'token=old');
  await api.session.restore();
  const pending = api.get('/v1/balance', balanceResponseSchema);
  await api.session.signOut();
  arrive(json(balance, { headers: { 'set-cookie': 'token=back; Path=/' } }));
  await pending;
  expect([api.session.status(), stored()]).toEqual(['signedOut', null]);
});

test('errors have the code of the server, or say that it could not be reached', async () => {
  const { api } = setUp([
    answer(json({ error: { code: 'AGENT_BUSY' } }, { status: 409 })),
    answer(new Response('<html>', { status: 502 })),
  ]);
  const codes: string[] = [];
  for (let i = 0; i < 3; i++) {
    await api.get('/v1/balance', balanceResponseSchema).catch((error: unknown) => {
      codes.push(error instanceof ApiError ? error.code : 'other');
    });
  }
  expect(codes).toEqual(['AGENT_BUSY', 'HTTP_502', 'NETWORK']);
});
