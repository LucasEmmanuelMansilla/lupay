import type { ChatMessage, Shortcut } from '@lupay/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createApi } from '../api/api';
import { ApiProvider } from '../api/api-context';
import { samplesOf } from '../gallery/samples';
import { HomeScreen } from './home-screen';

const CONVERSATION = '6b1f6f5e-3a55-4c7e-9f0a-2f4a4c2f9d10';
const OTHER = '0d7a3b52-7c1d-4b43-8a4e-0d5b2a6c1e77';
const ARS = 'ARS';

type Handler = (body: unknown, init: RequestInit) => Response | Promise<Response>;

const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const failure = (status: number, code: string) => json({ error: { code } }, status);

const readyBlock = (type: Parameters<typeof samplesOf>[0]) => {
  const view = samplesOf(type)
    .map((sample) => sample.view)
    .find(({ status }) => status === 'ready');
  if (view?.status !== 'ready') {
    throw new Error(`There is no ready sample of ${type}`);
  }
  return view.block;
};

const movements = [
  {
    id: 'mov-1',
    kind: 'transfer',
    amount: { amountMinor: '-150000', currency: ARS },
    occurredAt: '2026-12-28T15:00:00.000Z',
    note: '',
    counterparty: {
      holderName: 'Ana Prueba',
      alias: 'ana.prueba',
      identifier: null,
      picture: null,
    },
  },
];

const stream = (...chunks: object[]) => {
  const lines = [{ type: 'start', messageId: 'answer' }, ...chunks, { type: 'finish' }];
  const text = lines.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('');
  return new Response(`${text}data: [DONE]\n\n`, {
    headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
  });
};
const say = (text: string) => [
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: text },
  { type: 'text-end', id: 't' },
];

const user = userEvent.setup();

async function open(
  overrides: Record<string, Handler> = {},
  saved: readonly ChatMessage[] = [],
  role = 'user',
) {
  const calls: { readonly route: string; readonly body: unknown }[] = [];
  const handlers: Record<string, Handler> = {
    'GET /v1/me': () => json({ userId: 'ana', role, hasPin: true }),
    'GET /v1/conversations/latest': () => json({ conversationId: CONVERSATION, messages: saved }),
    'GET /v1/balance': () => json({ balance: { amountMinor: '1234500', currency: ARS } }),
    'GET /v1/bills': () => json({ bills: [] }),
    'GET /v1/movements': () => json({ movements, next: null }),
    'GET /v1/account': () => failure(500, 'INTERNAL_ERROR'),
    'POST /v1/auth/sign-out': () => json({}),
    ...overrides,
  };
  const api = createApi({
    baseUrl: 'https://api.test',
    fetch: async (url, init) => {
      const { pathname } = new URL(url);
      const route = `${init.method ?? 'GET'} ${pathname}`;
      const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null;
      calls.push({ route, body });
      const handler = handlers[route];
      return handler ? handler(body, init) : failure(404, 'NOT_FOUND');
    },
    storage: {
      read: () => Promise.resolve('token=x'),
      write: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    },
  });
  await api.session.restore();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ApiProvider value={api}>
        <QueryClientProvider client={client}>
          <HomeScreen hidesAmounts={false} onToggleAmounts={jest.fn()} onOpenGallery={null} />
        </QueryClientProvider>
      </ApiProvider>
    </SafeAreaProvider>,
  );
  const bodiesOf = (route: string) =>
    calls.filter((call) => call.route === route).map(({ body }) => body);
  return { api, bodiesOf };
}

const input = () => screen.findByLabelText('Escribí qué necesitás');

async function write(text: string) {
  await user.paste(await input(), text);
  await user.press(screen.getByRole('button', { name: 'Enviar mensaje' }));
}

/** Never repeated, like the ones of the server. */
let lastId = 100;
const nextId = () => String((lastId += 1));

const answerOf = (shortcut: Shortcut, type: Parameters<typeof samplesOf>[0]) =>
  json({
    messages: [
      { id: nextId(), role: 'user', parts: [{ type: 'text', text: `Pedido ${shortcut}` }] },
      {
        id: nextId(),
        role: 'assistant',
        parts: [{ type: 'data-block', id: 'b', data: readyBlock(type) }],
      },
    ],
  });

// React Native loads its parts the first time they are used. Without a cache, as in CI, compiling
// them takes longer than a whole test may, so that happens here and not in the first one.
beforeAll(async () => {
  await open();
  await user.press(await screen.findByRole('button', { name: 'Más opciones' }));
  await screen.unmount();
}, 60_000);

test('sends only what was written and shows the block and the text', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  const { bodiesOf } = await open(
    {
      'POST /v1/chat': () =>
        stream(
          { type: 'start-step' },
          { type: 'data-progress', data: { type: 'limits', subject: null }, transient: true },
          { type: 'data-block', id: 'b', data: readyBlock('limits') },
          ...say('Hoy podés enviar eso.'),
        ),
    },
    [{ id: '1', role: 'user', parts: [{ type: 'text', text: 'Algo de antes' }] }],
  );
  await write('¿cuánto puedo enviar?');
  expect(await screen.findByText('Hoy podés enviar eso.')).toBeOnTheScreen();
  expect(screen.getByLabelText('Vos: ¿cuánto puedo enviar?')).toBeOnTheScreen();
  // Neither the history nor anything else travels (INV-8).
  expect(bodiesOf('POST /v1/chat')).toEqual([
    { conversationId: CONVERSATION, text: '¿cuánto puedo enviar?' },
  ]);
  await waitFor(() => {
    expect(announce).toHaveBeenCalledWith('Tus límites en la pantalla. Hoy podés enviar eso.');
  });
});

test('sending money starts with a message that the person finishes', async () => {
  const { bodiesOf } = await open({ 'POST /v1/chat': () => stream(...say('¿A quién?')) });
  expect(await screen.findByRole('button', { name: 'Enviar mensaje' })).toBeDisabled();
  await user.press(screen.getByRole('button', { name: 'Enviar dinero' }));
  expect(await input()).toHaveDisplayValue('Quiero enviar ');
  expect(bodiesOf('POST /v1/chat')).toEqual([]);
  await write('Quiero enviar 5000 a Ana');
  await user.press(screen.getByRole('button', { name: 'Enviar dinero' }));
  expect(bodiesOf('POST /v1/chat')).toEqual([
    { conversationId: CONVERSATION, text: 'Quiero enviar 5000 a Ana' },
  ]);
});

test('sending money does not erase what the person was writing', async () => {
  await open();
  await user.paste(await input(), 'mandale 200 a Ana');
  await user.press(screen.getByRole('button', { name: 'Enviar dinero' }));
  expect(await input()).toHaveDisplayValue('mandale 200 a Ana');
});

test('what goes wrong is announced, with the way out', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  await open({ 'POST /v1/shortcuts': () => failure(429, 'TOO_MANY_REQUESTS') });
  await user.press(await screen.findByRole('button', { name: 'Límites' }));
  expect(await screen.findByText('Fueron muchos pedidos seguidos')).toBeOnTheScreen();
  expect(announce).toHaveBeenCalledWith(
    'Fueron muchos pedidos seguidos. Esperá un minuto y probá de nuevo.',
  );
});

test('an account that does not open says why, and can be opened again', async () => {
  let isDown = true;
  const answer = (body: object) => () => {
    if (isDown) {
      throw new TypeError('no network');
    }
    return json(body);
  };
  await open({
    'GET /v1/me': answer({ userId: 'ana', role: 'user', hasPin: true }),
    'GET /v1/conversations/latest': answer({ conversationId: CONVERSATION, messages: [] }),
  });
  expect(
    await screen.findByText('Revisá tu internet y probá de nuevo. Tu dinero está bien.'),
  ).toBeOnTheScreen();
  isDown = false;
  await user.press(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await input()).toBeOnTheScreen();
});

test('without the agent, says so, gives the text back and the shortcuts still answer', async () => {
  const { bodiesOf } = await open({
    'POST /v1/chat': () => failure(503, 'AGENT_UNAVAILABLE'),
    'POST /v1/shortcuts': () => answerOf('limits', 'limits'),
  });
  await write('hola');
  expect(await screen.findByText('No podemos responder pedidos escritos')).toBeOnTheScreen();
  expect(await input()).toHaveDisplayValue('hola');
  expect(screen.queryByLabelText('Vos: hola')).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Límites' }));
  expect(await screen.findByLabelText('Vos: Pedido limits')).toBeOnTheScreen();
  expect(bodiesOf('POST /v1/shortcuts')).toEqual([
    { conversationId: CONVERSATION, shortcut: 'limits' },
  ]);
  expect(screen.queryByText('No podemos responder pedidos escritos')).not.toBeOnTheScreen();
});

test('a shortcut that fails can be asked for again', async () => {
  let isDown = true;
  await open({
    'POST /v1/shortcuts': () => {
      if (isDown) {
        throw new TypeError('no network');
      }
      return answerOf('bills', 'bill_list');
    },
  });
  await user.press(await screen.findByRole('button', { name: 'Facturas' }));
  expect(await screen.findByText('No hay conexión con LuPay')).toBeOnTheScreen();
  isDown = false;
  await user.press(screen.getByRole('button', { name: 'Pedir de nuevo' }));
  expect(await screen.findByLabelText('Vos: Pedido bills')).toBeOnTheScreen();
});

test('the answer can be stopped, and what arrived stays', async () => {
  let wasStopped = false;
  await open({
    'POST /v1/chat': (_body, { signal }) => {
      const encoder = new TextEncoder();
      const chunks = [{ type: 'start', messageId: 'a' }, ...say('Estoy pensan').slice(0, 2)];
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            for (const chunk of chunks) {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
            }
            signal?.addEventListener('abort', () => {
              wasStopped = true;
              controller.error(new DOMException('stopped', 'AbortError'));
            });
          },
        }),
      );
    },
  });
  await write('contame');
  expect(await screen.findByText('Estoy pensan')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Detener la respuesta' }));
  expect(await screen.findByRole('button', { name: 'Enviar mensaje' })).toBeOnTheScreen();
  expect(wasStopped).toBe(true);
  expect(screen.getByText('Estoy pensan')).toBeOnTheScreen();
});

test('without conversations it starts one, and from a full one it starts another', async () => {
  let started = 0;
  await open({
    'GET /v1/conversations/latest': () => failure(404, 'CONVERSATION_NOT_FOUND'),
    'POST /v1/conversations': () =>
      json({ conversationId: started++ === 0 ? CONVERSATION : OTHER, messages: [] }),
    'POST /v1/chat': () => failure(409, 'CONVERSATION_FULL'),
  });
  await write('hola');
  await user.press(await screen.findByRole('button', { name: 'Empezar una nueva' }));
  await waitFor(() => {
    expect(screen.queryByText('Esta conversación ya es muy larga')).not.toBeOnTheScreen();
  });
  expect(started).toBe(2);
});

test('a movement opens over the conversation and goes back to it', async () => {
  const saved: ChatMessage[] = [
    {
      id: '2',
      role: 'assistant',
      parts: [
        {
          type: 'data-block',
          id: 'b',
          data: {
            schemaVersion: 1,
            id: 'b',
            type: 'movement_list',
            asOf: new Date().toISOString(),
            data: { movements, next: '7' },
          },
        },
      ],
    },
  ];
  await open({ 'GET /v1/movements/mov-1': () => json(movements[0] ?? {}) }, saved);
  await user.press(await screen.findByRole('button', { name: /^Ana Prueba\. Enviaste/ }));
  expect(await screen.findByText('mov-1')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Cerrar' }));
  expect(screen.queryByText('mov-1')).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Ver movimientos anteriores' }));
  expect(await screen.findByText('Movimientos anteriores')).toBeOnTheScreen();
});

test('signing out from the menu', async () => {
  const { api } = await open();
  await user.press(await screen.findByRole('button', { name: 'Más opciones' }));
  await user.press(screen.getByRole('button', { name: 'Salir de LuPay' }));
  await waitFor(() => {
    expect(api.session.status()).toBe('signedOut');
  });
});

test('the superuser has their own start and shortcuts, and nothing of a wallet', async () => {
  const { bodiesOf } = await open(
    { 'POST /v1/shortcuts': () => answerOf('admin_people', 'admin_user_list') },
    [],
    'superuser',
  );
  expect(await screen.findByText('Administración')).toBeOnTheScreen();
  expect(screen.queryByText('Saldo disponible')).not.toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Facturas' })).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Personas' }));
  await user.press(await screen.findByRole('button', { name: /^Julieta Ferreyra\./ }));
  await waitFor(() => {
    expect(bodiesOf('POST /v1/shortcuts')).toEqual([
      { conversationId: CONVERSATION, shortcut: 'admin_people' },
      { conversationId: CONVERSATION, shortcut: 'admin_person', userId: 'user-julieta' },
    ]);
  });
  for (const route of ['balance', 'account', 'bills', 'movements', 'events']) {
    expect(bodiesOf(`GET /v1/${route}`)).toEqual([]);
  }
});

describe('when LuPay changes something of the account', () => {
  const notice = readyBlock('account_notice');
  const messageOf = (id: string, blockId: string): ChatMessage => ({
    id,
    role: 'assistant',
    parts: [{ type: 'data-block', id: blockId, data: notice }],
  });

  /** A connection that stays open, and how to send an event through it. */
  function connect() {
    const encoder = new TextEncoder();
    let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
    return {
      handler: ((_body, { signal }) =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(opened) {
              controller = opened;
              signal?.addEventListener('abort', () => {
                opened.error(new DOMException('stopped', 'AbortError'));
              });
            },
          }),
        )) satisfies Handler,
      send: async (text: string) => {
        await waitFor(() => {
          expect(controller).not.toBeNull();
        });
        controller?.enqueue(encoder.encode(text));
      },
    };
  }

  test('the notice and the new data appear by themselves, once', async () => {
    const events = connect();
    let messages: ChatMessage[] = [];
    const { bodiesOf } = await open({
      'GET /v1/events': events.handler,
      'GET /v1/conversations/latest': () => json({ conversationId: CONVERSATION, messages }),
    });
    await input();
    const readings = bodiesOf('GET /v1/balance').length;
    messages = [messageOf('7', 'notice-1')];
    // Cut in the middle, as the network may do.
    await events.send('event: balance_adj');
    await events.send('usted\ndata: {}\n\n');
    expect(await screen.findByText('LuPay cambió tu alias')).toBeOnTheScreen();
    await waitFor(() => {
      expect(bodiesOf('GET /v1/balance').length).toBeGreaterThan(readings);
    });
    const asked = bodiesOf('GET /v1/conversations/latest').length;
    await events.send('event: ping\ndata: {}\n\nevent: ready\ndata: {}\n\n');
    await waitFor(() => {
      expect(bodiesOf('GET /v1/conversations/latest')).toHaveLength(asked + 1);
    });
    expect(screen.getAllByText('LuPay cambió tu alias')).toHaveLength(1);
  });

  test('what was already there does not come twice', async () => {
    const events = connect();
    const { bodiesOf } = await open({ 'GET /v1/events': events.handler }, [
      messageOf('7', 'notice-1'),
    ]);
    expect(await screen.findByText('LuPay cambió tu alias')).toBeOnTheScreen();
    await events.send('event: ready\ndata: {}\n\n');
    await waitFor(() => {
      expect(bodiesOf('GET /v1/conversations/latest')).toHaveLength(2);
    });
    expect(screen.getAllByText('LuPay cambió tu alias')).toHaveLength(1);
  });

  test('a session that LuPay closed goes back to the sign in screen', async () => {
    const { api } = await open({ 'GET /v1/events': () => failure(401, 'UNAUTHENTICATED') });
    await waitFor(() => {
      expect(api.session.status()).toBe('signedOut');
    });
  });
});
