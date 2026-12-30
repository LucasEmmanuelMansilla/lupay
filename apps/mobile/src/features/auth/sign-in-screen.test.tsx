import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createApi } from '../../api/api';
import { ApiProvider } from '../../api/api-context';
import { SignInScreen } from './sign-in-screen';

const user = userEvent.setup();

async function open(answers: Response[]) {
  const bodies: unknown[] = [];
  const api = createApi({
    baseUrl: 'https://api.test',
    fetch: (_url, { body }) => {
      bodies.push(typeof body === 'string' ? JSON.parse(body) : null);
      const answer = answers.shift();
      return answer ? Promise.resolve(answer) : Promise.reject(new TypeError('no network'));
    },
    storage: {
      read: () => Promise.resolve(null),
      write: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    },
  });
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ApiProvider value={api}>
        <SignInScreen />
      </ApiProvider>
    </SafeAreaProvider>,
  );
  return { api, bodies };
}

const press = () => user.press(screen.getByRole('button', { name: 'Ingresar' }));

// The first render compiles React Native when there is no cache: it must not count as a test.
beforeAll(async () => {
  await open([]);
  await screen.unmount();
}, 60_000);

test('explains each problem and then signs in', async () => {
  const { api, bodies } = await open([
    new Response('{"code":"INVALID_EMAIL_OR_PASSWORD"}', { status: 401 }),
    new Response('{"error":{"code":"TOO_MANY_REQUESTS"}}', { status: 429 }),
    new Response('{}', { headers: { 'set-cookie': 'token=x' } }),
  ]);
  await press();
  expect(screen.getByText('Faltan datos')).toBeOnTheScreen();
  expect(bodies).toEqual([]);
  await user.paste(screen.getByLabelText('Correo'), ' ana@lupay.test');
  await user.paste(screen.getByLabelText('Contraseña'), 'una-de-prueba');
  await press();
  expect(await screen.findByText('El correo o la contraseña no coinciden')).toBeOnTheScreen();
  await press();
  expect(await screen.findByText('Fueron muchos intentos')).toBeOnTheScreen();
  await press();
  await waitFor(() => {
    expect(api.session.status()).toBe('signedIn');
  });
  expect(bodies.at(-1)).toEqual({ email: 'ana@lupay.test', password: 'una-de-prueba' });
});

test('says when there is no network', async () => {
  await open([]);
  await user.paste(screen.getByLabelText('Correo'), 'ana@lupay.test');
  await user.paste(screen.getByLabelText('Contraseña'), 'x');
  await press();
  expect(await screen.findByText('No hay conexión con LuPay')).toBeOnTheScreen();
});
