import {
  confirmationText,
  uiBlockSchema,
  type ChatMessage,
  type IntentStatus,
} from '@lupay/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createApi } from '../api/api';
import { ApiProvider } from '../api/api-context';
import { samplesOf } from '../gallery/samples';
import { HomeScreen } from './home-screen';

/** The protected storage of the phone, with what the person does when it asks for a fingerprint. */
const mockPhone = {
  saved: new Map<string, string>(),
  hasBiometrics: true,
  isCancelled: false,
  prompts: 0,
};
const mockProtect = (options?: { readonly requireAuthentication?: boolean }) => {
  if (options?.requireAuthentication) {
    mockPhone.prompts += 1;
    if (mockPhone.isCancelled) {
      throw new Error('User canceled the authentication');
    }
  }
};
jest.mock('expo-secure-store', () => ({
  canUseBiometricAuthentication: () => mockPhone.hasBiometrics,
  getItemAsync: (key: string, options?: SecureStore.SecureStoreOptions) =>
    Promise.resolve().then(() => {
      mockProtect(options);
      return mockPhone.saved.get(key) ?? null;
    }),
  setItemAsync: (key: string, value: string, options?: SecureStore.SecureStoreOptions) =>
    Promise.resolve().then(() => {
      mockProtect(options);
      mockPhone.saved.set(key, value);
    }),
  deleteItemAsync: (key: string) => Promise.resolve(void mockPhone.saved.delete(key)),
}));

/** The chip of the phone. Without challenge, it cannot vouch for anything. */
const mockChip = { challenge: '', isBroken: false };
jest.mock('@expo/app-integrity', () => ({
  generateHardwareAttestedKeyAsync: (_alias: string, challenge: string) => {
    mockChip.challenge = challenge;
    return mockChip.isBroken ? Promise.reject(new Error('No keystore')) : Promise.resolve();
  },
  getAttestationCertificateChainAsync: () =>
    Promise.resolve([btoa(`phone:${mockChip.challenge}`), btoa('maker')]),
}));

const CONVERSATION = '6b1f6f5e-3a55-4c7e-9f0a-2f4a4c2f9d10';
const DEVICE = '1c9d6a54-7e0b-4a7e-8f51-3b1d2f6a9c33';
const SECRET = 'ab'.repeat(32);
const PIN = '274951';
const CHALLENGE = '1790000000000.abc';
const INTENT = { intentId: 'intent-1', contentHash: 'c'.repeat(64), nonce: DEVICE };
const CONFIRM = 'POST /v1/intents/intent-1/confirm';
const user = userEvent.setup();

const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const failure = (status: number, code: string) => json({ error: { code } }, status);
const nothing = () => new Response(null, { status: 204 });

function sample(type: 'intent_confirmation' | 'receipt') {
  const view = samplesOf(type)
    .map((item) => item.view)
    .find(({ status }) => status === 'ready');
  if (view?.status !== 'ready') {
    throw new Error(`There is no ready sample of ${type}`);
  }
  return uiBlockSchema.parse(view.block);
}

function message(id: string, type: 'intent_confirmation' | 'receipt'): ChatMessage {
  const block = sample(type);
  const data =
    block.type === 'intent_confirmation'
      ? {
          ...block,
          data: {
            ...block.data,
            ...INTENT,
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
          },
        }
      : block;
  return { id, role: 'assistant', parts: [{ type: 'data-block', id, data }] };
}

type Handler = (body: unknown) => Response;

/** A conversation with one operation waiting. */
async function open(overrides: Record<string, Handler> = {}, hasPin = true) {
  let status: IntentStatus = 'awaiting_confirmation';
  const calls: { readonly route: string; readonly body: unknown }[] = [];
  const handlers: Record<string, Handler> = {
    'GET /v1/me': () => json({ userId: 'ana', role: 'user', hasPin }),
    'GET /v1/conversations/latest': () =>
      json({ conversationId: CONVERSATION, messages: [message('1', 'intent_confirmation')] }),
    [`GET /v1/conversations/${CONVERSATION}/intents`]: () =>
      json({ intents: [{ intentId: 'intent-1', status }] }),
    [CONFIRM]: () => {
      status = 'settled';
      return json({ status, messages: [message('2', 'receipt')] });
    },
    'POST /v1/intents/intent-1/cancel': () => {
      status = 'cancelled';
      return nothing();
    },
    'PUT /v1/pin': nothing,
    'POST /v1/devices/challenge': () => json({ challenge: CHALLENGE }),
    'POST /v1/devices': () => json({ deviceId: DEVICE, secret: SECRET }, 201),
    ...overrides,
  };
  const api = createApi({
    baseUrl: 'https://api.test',
    fetch: (url, init) => {
      const route = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
      const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null;
      calls.push({ route, body });
      return Promise.resolve(handlers[route]?.(body) ?? failure(404, 'NOT_FOUND'));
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
  return {
    bodiesOf: (route: string) =>
      calls.filter((call) => call.route === route).map(({ body }) => body),
  };
}

/** The one of the card, or the one of the sheet when it is open. */
const pressCommand = async () => {
  const command = (await screen.findAllByRole('button', { name: /^Enviar \$/ })).at(-1);
  if (!command) {
    throw new Error('There is nothing to confirm');
  }
  await user.press(command);
};
const press = async (name: string) => user.press(await screen.findByRole('button', { name }));
const write = async (label: string, text: string) =>
  user.paste(await screen.findByLabelText(label), text);

const signature = bytesToHex(
  hmac(sha256, hexToBytes(SECRET), utf8ToBytes(confirmationText(INTENT))),
);
const signed = {
  contentHash: INTENT.contentHash,
  nonce: INTENT.nonce,
  proof: { method: 'device', deviceId: DEVICE, signature },
};
const withPin = { ...signed, proof: { method: 'pin', pin: PIN } };

function registerPhone(owner = 'ana') {
  mockPhone.saved.set('lupay.device', `${DEVICE} ${owner}`);
  mockPhone.saved.set('lupay.device-secret', SECRET);
}

beforeEach(() => {
  mockPhone.saved.clear();
  mockPhone.hasBiometrics = true;
  mockPhone.isCancelled = false;
  mockPhone.prompts = 0;
  mockChip.isBroken = false;
  jest.replaceProperty(Platform, 'OS', 'android');
});
afterEach(() => {
  jest.restoreAllMocks();
});

// The first render compiles React Native when there is no cache: it must not count as a test.
beforeAll(async () => {
  await open();
  await pressCommand();
  await screen.unmount();
}, 60_000);

test('confirms with the PIN, shows the receipt and closes the card', async () => {
  const { bodiesOf } = await open();
  await pressCommand();
  expect(bodiesOf(CONFIRM)).toEqual([]); // Touching the card is not enough.
  await write('PIN', PIN);
  await pressCommand();
  expect(await screen.findByText('Envío realizado')).toBeOnTheScreen();
  expect(await screen.findByText('Listo, ya se hizo')).toBeOnTheScreen();
  expect(screen.queryByLabelText('PIN')).not.toBeOnTheScreen();
  expect(bodiesOf(CONFIRM)).toEqual([withPin]);
});

test('with a registered phone, the fingerprint is enough', async () => {
  registerPhone();
  const { bodiesOf } = await open();
  await pressCommand();
  expect(await screen.findByText('Envío realizado')).toBeOnTheScreen();
  expect(mockPhone.prompts).toBe(1);
  expect(bodiesOf(CONFIRM)).toEqual([signed]);
});

test('without the fingerprint there is always the PIN', async () => {
  registerPhone();
  mockPhone.isCancelled = true;
  const { bodiesOf } = await open();
  await pressCommand();
  await write('PIN', PIN);
  await pressCommand();
  expect(await screen.findByText('Envío realizado')).toBeOnTheScreen();
  expect(bodiesOf(CONFIRM)).toEqual([withPin]);
  expect(mockPhone.saved.size).toBe(2); // The key is still good for the next time.
});

test('a key that the system destroyed, or of another person, is not used', async () => {
  registerPhone('beto');
  const { bodiesOf } = await open();
  await pressCommand();
  expect(await screen.findByLabelText('PIN')).toBeOnTheScreen();
  expect(mockPhone.prompts).toBe(0);
  await press('Cerrar');
  registerPhone();
  mockPhone.saved.delete('lupay.device-secret');
  await pressCommand();
  expect(await screen.findByLabelText('PIN')).toBeOnTheScreen();
  expect(mockPhone.saved.size).toBe(0);
  expect(bodiesOf(CONFIRM)).toEqual([]);
});

test('a phone that the server no longer knows goes back to the PIN', async () => {
  registerPhone();
  await open({ [CONFIRM]: () => failure(403, 'DEVICE_NOT_RECOGNIZED') });
  await pressCommand();
  expect(await screen.findByLabelText('PIN')).toBeOnTheScreen();
  expect(mockPhone.saved.size).toBe(0);
});

test('activates the fingerprint while confirming', async () => {
  const { bodiesOf } = await open();
  await pressCommand();
  await write('PIN', PIN);
  await press('Confirmar y activar huella o rostro');
  expect(await screen.findByText('Envío realizado')).toBeOnTheScreen();
  expect(bodiesOf('POST /v1/devices')).toEqual([
    {
      pin: PIN,
      attestation: {
        challenge: CHALLENGE,
        certificates: [btoa(`phone:${CHALLENGE}`), btoa('maker')],
      },
    },
  ]);
  expect(bodiesOf(CONFIRM)).toEqual([signed]);
  expect(mockPhone.saved.get('lupay.device')).toBe(`${DEVICE} ana`);
});

test('a phone that the server does not trust confirms with the PIN, and says so', async () => {
  mockChip.isBroken = true;
  const { bodiesOf } = await open({
    'POST /v1/devices': () => failure(403, 'DEVICE_NOT_TRUSTED'),
  });
  await pressCommand();
  await write('PIN', PIN);
  await press('Confirmar y activar huella o rostro');
  expect(await screen.findByText('Envío realizado')).toBeOnTheScreen();
  expect(screen.getByText('No pudimos activar tu huella o tu rostro')).toBeOnTheScreen();
  expect(bodiesOf('POST /v1/devices')).toEqual([{ pin: PIN, attestation: null }]);
  expect(bodiesOf(CONFIRM)).toEqual([withPin]);
  expect(mockPhone.saved.size).toBe(0);
});

test('when the operation fails, that is what it says, and it does not offer the phone again', async () => {
  await open({
    'POST /v1/devices': () => failure(403, 'DEVICE_NOT_TRUSTED'),
    [CONFIRM]: () => failure(409, 'INTENT_SUPERSEDED'),
  });
  await pressCommand();
  await write('PIN', PIN);
  await press('Confirmar y activar huella o rostro');
  expect(await screen.findByText('Cambió algún dato de la operación')).toBeOnTheScreen();
  await pressCommand();
  expect(await screen.findByLabelText('PIN')).toBeOnTheScreen();
  expect(
    screen.queryByRole('button', { name: 'Confirmar y activar huella o rostro' }),
  ).not.toBeOnTheScreen();
});

test('explains a wrong PIN and lets the person try again', async () => {
  let isWrong = true;
  await open({
    [CONFIRM]: () =>
      isWrong
        ? failure(403, 'PIN_INCORRECT')
        : json({ status: 'settled', messages: [message('2', 'receipt')] }),
  });
  await pressCommand();
  await pressCommand();
  expect(screen.getByText('Falta tu PIN')).toBeOnTheScreen();
  await write('PIN', '000000');
  await pressCommand();
  expect(await screen.findByText('Ese no es tu PIN')).toBeOnTheScreen();
  expect(screen.getByLabelText('PIN')).toHaveDisplayValue('');
  isWrong = false;
  await write('PIN', PIN);
  await pressCommand();
  expect(await screen.findByText('Envío realizado')).toBeOnTheScreen();
});

test('without a PIN, it asks to choose one first', async () => {
  const { bodiesOf } = await open({}, false);
  await pressCommand();
  await write('Tu contraseña de LuPay', 'una-de-prueba');
  await write('PIN nuevo, de 6 números', PIN);
  await write('Repetí el PIN', '274952');
  await press('Guardar PIN');
  expect(screen.getByText('Los PIN no coinciden')).toBeOnTheScreen();
  expect(bodiesOf('PUT /v1/pin')).toEqual([]);
  await user.clear(screen.getByLabelText('Repetí el PIN'));
  await write('Repetí el PIN', PIN);
  await press('Guardar PIN');
  expect(await screen.findByLabelText('PIN')).toBeOnTheScreen();
  expect(bodiesOf('PUT /v1/pin')).toEqual([{ password: 'una-de-prueba', pin: PIN }]);
  expect(bodiesOf(CONFIRM)).toEqual([]);
});

test('says why an operation can no longer be done', async () => {
  await open({ [CONFIRM]: () => failure(409, 'INTENT_SUPERSEDED') });
  await pressCommand();
  await write('PIN', PIN);
  await pressCommand();
  expect(await screen.findByText('Cambió algún dato de la operación')).toBeOnTheScreen();
  expect(screen.queryByLabelText('PIN')).not.toBeOnTheScreen();
});

test('closes the card with the answer of the server, without waiting for the list', async () => {
  const { bodiesOf } = await open({
    // It still has the status of a moment before.
    [`GET /v1/conversations/${CONVERSATION}/intents`]: () =>
      json({ intents: [{ intentId: 'intent-1', status: 'awaiting_confirmation' }] }),
  });
  await press('Cancelar');
  expect(await screen.findByText('Operación cancelada')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /^Enviar \$/ })).not.toBeOnTheScreen();
  expect(bodiesOf(CONFIRM)).toEqual([]);
});

test('cancels without asking for anything', async () => {
  const { bodiesOf } = await open();
  await press('Cancelar');
  expect(await screen.findByText('Operación cancelada')).toBeOnTheScreen();
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: /^Enviar \$/ })).not.toBeOnTheScreen();
  });
  expect(bodiesOf(CONFIRM)).toEqual([]);
});
