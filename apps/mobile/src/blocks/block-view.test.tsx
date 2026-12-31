import { uiBlockSchema, type BlockAction, type BlockType, type Picture } from '@lupay/contracts';
import { render, screen, userEvent } from '@testing-library/react-native';
import { GALLERY_NOW, samplesOf, unknownSample } from '../gallery/samples';
import { ThemeOverrides } from '../ui/theme/theme';
import { Avatar } from './avatar';
import { BlockView, type BlockViewProps } from './block-view';
import { BlockEnvironmentProvider } from './environment';

jest.useFakeTimers();

const types: readonly BlockType[] = uiBlockSchema.options.map((option) => option.shape.type.value);
const all = types.flatMap((type) => samplesOf(type).map((sample) => ({ type, ...sample })));

function setUp(view: BlockViewProps, hidesAmounts = false) {
  const actions: BlockAction[] = [];
  let now = GALLERY_NOW;
  const environment = {
    now: () => now,
    hidesAmounts,
    onToggleAmounts: jest.fn(),
    onAction: (action: BlockAction) => actions.push(action),
    statusOf: () => null,
    photoOf: () => null,
  };
  return {
    actions,
    onToggleAmounts: environment.onToggleAmounts,
    advance: (ms: number) => {
      now += ms;
    },
    element: (
      <BlockEnvironmentProvider value={environment}>
        <BlockView {...view} />
      </BlockEnvironmentProvider>
    ),
  };
}

const sample = (type: BlockType, name: string) => {
  const found = samplesOf(type).find((one) => one.name === name);
  if (!found) {
    throw new Error(`There is no sample "${name}" of ${type}`);
  }
  return found.view;
};

describe('every block', () => {
  test.each(all)('$type, $name: matches the contract and draws', async ({ view }) => {
    if (view.status === 'ready') {
      expect(uiBlockSchema.safeParse(view.block).error).toBeUndefined();
    }
    for (const scheme of ['light', 'dark'] as const) {
      for (const textScale of [1, 2]) {
        const { unmount } = await render(
          <ThemeOverrides scheme={scheme} textScale={textScale}>
            {setUp(view).element}
          </ThemeOverrides>,
        );
        expect(screen.queryByText('Esta versión no puede mostrar esto')).not.toBeOnTheScreen();
        expect(screen.toJSON()).not.toBeNull();
        await unmount();
      }
    }
  });

  test('an unknown block asks to update instead of breaking', async () => {
    await render(setUp(unknownSample.view).element);
    expect(screen.getByText('Esta versión no puede mostrar esto')).toBeOnTheScreen();
  });

  test('old data says so and can be asked for again', async () => {
    const { element, actions } = setUp(sample('balance', 'Datos de hace un rato'));
    await render(element);
    expect(screen.getByText('Datos de hoy, 12:05')).toBeOnTheScreen();
    await userEvent.press(screen.getByRole('button', { name: 'Actualizar' }));
    expect(actions).toEqual([{ type: 'run_shortcut', shortcut: 'balance' }]);
  });
});

describe('a confirmation', () => {
  test('shows everything the rules ask for and sends only the intent id', async () => {
    const { element, actions } = setUp(sample('intent_confirmation', 'Envío'));
    await render(element);
    for (const text of [
      'a Julieta Ferreyra',
      'julieta.mate.sol',
      '0009999000000000001010',
      'Cuenta de pago',
      '000000000101',
      'LuPay',
      '•••• 1-0',
    ]) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    expect(screen.getAllByLabelText('15000 pesos').length).toBeGreaterThan(0);
    await userEvent.press(screen.getByRole('button', { name: 'Enviar $ 15.000' }));
    await userEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    expect(actions).toEqual([
      { type: 'confirm_intent', intentId: 'intent-1' },
      { type: 'cancel_intent', intentId: 'intent-1' },
    ]);
  });

  test.each([
    'Vencida sin que avise el servidor',
    'Confirmada',
    'Hecha',
    'Fallida',
    'Vencida',
    'Cancelada',
    'Reemplazada',
  ])('has no buttons once it is closed: %s', async (name) => {
    await render(setUp(sample('intent_confirmation', name)).element);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  test('loses its buttons when the time runs out', async () => {
    const { element, advance } = setUp(sample('intent_confirmation', 'Envío'));
    await render(element);
    expect(screen.getByText('Tenés 5 min 0 s para confirmar.')).toBeOnTheScreen();
    advance(5 * 60 * 1000);
    expect(await screen.findByText('Se venció sin confirmar')).toBeOnTheScreen();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  test('warns about a new recipient and a recent alias', async () => {
    await render(setUp(sample('intent_confirmation', 'Envío a alguien nuevo')).element);
    expect(screen.getByText('Es la primera vez que le enviás')).toBeOnTheScreen();
    expect(screen.getByText('Cambió su alias hace poco')).toBeOnTheScreen();
  });
});

describe('covering the amounts', () => {
  test('is one press away from the balance', async () => {
    const { element, onToggleAmounts } = setUp(sample('balance', 'Con datos'));
    await render(element);
    expect(screen.getByLabelText('320500 pesos con 50 centavos')).toBeOnTheScreen();
    await userEvent.press(screen.getByRole('button', { name: 'Ocultar montos' }));
    expect(onToggleAmounts).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['balance', 'Con datos', /320[.]?500/],
    ['movement_list', 'Con datos', /8[.]?200|42[.]?000|48[.]?320/],
    ['intent_confirmation', 'Envío', /320[.]?500|305[.]?500/],
    ['intent_confirmation', 'Pago de servicio', /320[.]?500|297[.]?505/],
    ['admin_user', 'Con bloqueo', /850[.]?000/],
  ] as const)('covers %s, %s, also for the screen reader', async (type, name, secret) => {
    const shown = await render(setUp(sample(type, name)).element);
    expect(JSON.stringify(screen.toJSON())).toMatch(secret);
    await shown.unmount();
    await render(setUp(sample(type, name), true).element);
    expect(JSON.stringify(screen.toJSON())).not.toMatch(secret);
  });

  test('keeps the sign, so the direction does not depend on the color', async () => {
    await render(setUp(sample('movement_list', 'Con datos'), true).element);
    expect(screen.getAllByText('− $ ••••')).toHaveLength(3);
    expect(screen.getAllByText('+ $ ••••')).toHaveLength(3);
  });

  test('never covers what a person is about to send', async () => {
    await render(setUp(sample('intent_confirmation', 'Envío'), true).element);
    expect(screen.getByRole('button', { name: 'Enviar $ 15.000' })).toBeOnTheScreen();
    expect(screen.getByText('$ 15.000')).toBeOnTheScreen();
  });
});

test('a movement says its direction without relying on the icon or the color', async () => {
  await render(setUp(sample('movement_list', 'Con datos')).element);
  expect(
    screen.getByRole('button', {
      name: 'Tomás Quiroga. Enviaste 8200 pesos. Entradas, hoy',
    }),
  ).toBeOnTheScreen();
  expect(screen.getByText('− $ 8.200')).toBeOnTheScreen();
  expect(screen.getByText('+ $ 42.000')).toBeOnTheScreen();
});

test('a receipt does not reveal the balance', async () => {
  await render(setUp(sample('receipt', 'Envío')).element);
  expect(screen.queryByText('Te van a quedar')).not.toBeOnTheScreen();
});

describe('the picture of a party', () => {
  const draw = async (picture: Picture, direction: 'sent' | 'received', hasPhoto = true) => {
    const environment = {
      now: () => GALLERY_NOW,
      hidesAmounts: false,
      onToggleAmounts: () => undefined,
      onAction: () => undefined,
      statusOf: () => null,
      photoOf: () => (hasPhoto ? 7 : null),
    };
    await render(
      <BlockEnvironmentProvider value={environment}>
        <Avatar picture={picture} direction={direction} />
      </BlockEnvironmentProvider>,
    );
    return JSON.stringify(screen.toJSON());
  };

  test('is the logo for a company, the photo for a person and a banknote without one', async () => {
    const sent = await draw(null, 'sent');
    const received = await draw(null, 'received');
    const logo = await draw({ kind: 'brand', brand: 'gas-pampero' }, 'sent');
    const photo = await draw({ kind: 'photo', photoId: 'mate' }, 'sent');
    expect(new Set([sent, received, logo, photo]).size).toBe(4);
  });

  test('falls back to the banknote when there is nothing to show', async () => {
    const banknote = await draw(null, 'sent');
    expect(await draw({ kind: 'brand', brand: 'added-later' }, 'sent')).toBe(banknote);
    expect(await draw({ kind: 'photo', photoId: 'gone' }, 'sent', false)).toBe(banknote);
  });
});
