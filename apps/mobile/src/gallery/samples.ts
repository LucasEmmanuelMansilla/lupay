import type { BlockOf, BlockType, Money, Picture, UIBlock } from '@lupay/contracts';
import type { BlockViewProps } from '../blocks/block-view';

// Every block in every state, with invented data. The people and companies are the ones of the
// demo seed, written again here because the app only knows the contracts.

type Sample = { readonly name: string; readonly view: BlockViewProps };
type Account = BlockOf<'account_data'>['data'];
type Recipient = BlockOf<'recipient_picker'>['data']['candidates'][number];
type Movement = BlockOf<'movement_detail'>['data']['movement'];
type Bill = BlockOf<'bill_list'>['data']['bills'][number];
type Confirmation = BlockOf<'intent_confirmation'>['data'];
type Payload = { [Type in BlockType]: Pick<BlockOf<Type>, 'type' | 'data'> }[BlockType];

/** Tuesday, December 29, 2026, 18:40 in Argentina. */
export const GALLERY_NOW = Date.parse('2026-12-29T21:40:00.000Z');

const ars = (amountMinor: string): Money => ({ amountMinor, currency: 'ARS' });
const photo = (photoId: string): Picture => ({ kind: 'photo', photoId });
const brand = (name: string): Picture => ({ kind: 'brand', brand: name });

const ready = (name: string, payload: Payload, asOf = '2026-12-29T21:40:00.000Z'): Sample => {
  const block: UIBlock = { schemaVersion: 1, id: `sample-${name}`, asOf, ...payload };
  return { name, view: { status: 'ready', block } };
};
const stale = (payload: Payload) =>
  ready('Datos de hace un rato', payload, '2026-12-29T15:05:00.000Z');

const julietaAccount: Account = {
  holderName: 'Julieta Ferreyra',
  maskedTaxId: '•••• 1-0',
  entityName: 'LuPay',
  accountType: 'Cuenta de pago',
  accountNumber: '000000000101',
  alias: 'julieta.mate.sol',
  identifier: { kind: 'cvu', value: '0009999000000000001010' },
  picture: photo('mate'),
};
const tomasAccount: Account = {
  ...julietaAccount,
  holderName: 'Tomás Quiroga',
  maskedTaxId: '•••• 2-0',
  accountNumber: '000000000102',
  alias: 'tomas.rueda.norte',
  identifier: { kind: 'cvu', value: '0009999000000000001027' },
  picture: null,
};
const known = { isNew: false, hasRecentAlias: false };
const julieta: Recipient = { ...julietaAccount, ...known, accountId: 'account-julieta' };
const tomas: Recipient = { ...tomasAccount, ...known, accountId: 'account-tomas' };

const movement = (
  id: string,
  amountMinor: string,
  note: string,
  occurredAt: string,
  counterparty: Movement['counterparty'],
  kind: Movement['kind'] = 'transfer',
): Movement => ({ id, kind, amount: ars(amountMinor), note, occurredAt, counterparty });
const party = (holderName: string, picture: Picture, alias: string | null = null) => ({
  holderName,
  alias,
  identifier: null,
  picture,
});

const toTomas = movement('op-1042', '-820000', 'Entradas', '2026-12-29T20:12:00.000Z', {
  holderName: tomas.holderName,
  alias: tomas.alias,
  identifier: '0009999000000000001027',
  picture: null,
});
const movements: Movement[] = [
  toTomas,
  movement(
    'op-1041',
    '4200000',
    'Regalo de Sofi',
    '2026-12-28T14:30:00.000Z',
    party('Camila Sosa', photo('lake')),
  ),
  movement('op-1040', '1250000', '', '2026-12-27T19:00:00.000Z', party('Bruno Paz', null)),
  movement(
    'op-1039',
    '-4832075',
    '',
    '2026-12-26T12:00:00.000Z',
    party('Luz del Estuario', brand('luz-del-estuario')),
    'bill_payment',
  ),
  movement(
    'op-1038',
    '-2345000',
    'Verdulería',
    '2026-12-18T12:00:00.000Z',
    party('Almacén Don Hilario', brand('don-hilario')),
  ),
  movement('op-1037', '500000', '', '2025-12-04T12:00:00.000Z', null, 'adjustment'),
];

const bill = (
  id: string,
  billerName: string,
  name: string,
  service: Bill['service'],
  status: Bill['status'],
  amountMinor: string,
  dueOn: string,
): Bill => ({
  id,
  billerName,
  picture: brand(name),
  service,
  period: '2026-12',
  status,
  amount: ars(amountMinor),
  dueOn,
  lateAmount: ars('5073679'),
  secondDueOn: '2027-01-11',
});
const gas = bill('bill-1', 'Gas Pampero', 'gas-pampero', 'gas', 'overdue', '2299500', '2026-12-25');
const light = bill(
  'bill-2',
  'Luz del Estuario',
  'luz-del-estuario',
  'electricity',
  'pending',
  '4832075',
  '2027-01-01',
);
const bills: Bill[] = [
  gas,
  bill(
    'bill-3',
    'Tasas de Villa Ejemplo',
    'villa-ejemplo',
    'taxes',
    'pending',
    '2788000',
    '2026-12-30',
  ),
  light,
  bill(
    'bill-4',
    'Aguas del Litoral Sur',
    'aguas-del-litoral',
    'water',
    'pending',
    '1461040',
    '2027-01-07',
  ),
  bill('bill-5', 'Fibra Ñandú', 'fibra-nandu', 'internet', 'pending', '3549900', '2027-01-10'),
  bill(
    'bill-6',
    'Telefonía Calandria',
    'telefonia-calandria',
    'phone',
    'paid',
    '1875000',
    '2026-12-28',
  ),
];

const transfer: Extract<Confirmation['operation'], { kind: 'transfer' }> = {
  kind: 'transfer',
  amount: ars('1500000'),
  note: 'Asado del domingo',
  recipient: julieta,
  balanceBefore: ars('32050050'),
  balanceAfter: ars('30550050'),
};
const payment: Confirmation['operation'] = {
  kind: 'bill_payment',
  amount: ars('2299500'),
  bill: gas,
  balanceBefore: ars('32050050'),
  balanceAfter: ars('29750550'),
};
const aliasChange: Confirmation['operation'] = {
  kind: 'alias_change',
  currentAlias: 'tomas.rueda.norte',
  nextAlias: 'tomi.bici.azul',
  changesLeftThisYear: 9,
};
const confirmation = (
  name: string,
  operation: Confirmation['operation'],
  status: Confirmation['status'] = 'awaiting_confirmation',
  expiresAt = '2026-12-29T21:45:00.000Z',
) =>
  ready(name, {
    type: 'intent_confirmation',
    data: {
      intentId: 'intent-1',
      status,
      expiresAt,
      contentHash: 'sample',
      nonce: 'sample',
      operation,
    },
  });
const receipt = (name: string, operation: Confirmation['operation']) =>
  ready(name, {
    type: 'receipt',
    data: { transactionId: 'op-1043', occurredAt: '2026-12-29T21:40:00.000Z', operation },
  });

const balance: Payload = { type: 'balance', data: { balance: ars('32050050') } };
const movementList: Payload = { type: 'movement_list', data: { movements, next: 'cursor-2' } };
const account: Payload = { type: 'account_data', data: tomasAccount };
const billList: Payload = { type: 'bill_list', data: { bills } };
const picker: Payload = {
  type: 'recipient_picker',
  data: {
    query: 'Juli',
    candidates: [
      julieta,
      {
        ...tomas,
        accountId: 'account-julian',
        holderName: 'Julián Sosa Prueba',
        alias: 'julian.nube.sol',
        hasRecentAlias: true,
      },
    ],
  },
};
const limits: Payload = {
  type: 'limits',
  data: {
    perTransfer: ars('100000000'),
    daily: ars('300000000'),
    remainingToday: ars('214500000'),
  },
};
const targetPerson = {
  userId: 'user-julieta',
  holderName: 'Julieta Ferreyra',
  alias: 'julieta.mate.sol',
  picture: photo('mate'),
};
const user: Extract<Payload, { type: 'admin_user' }> = {
  type: 'admin_user',
  data: {
    ...targetPerson,
    balance: ars('85000000'),
    identifier: julieta.identifier,
    restrictions: [
      {
        id: 'restriction-1',
        scope: 'transfers',
        reason: 'Pidió pausar los envíos',
        expiresAt: '2027-01-05T15:00:00.000Z',
      },
    ],
  },
};
const userList: Payload = {
  type: 'admin_user_list',
  data: {
    query: null,
    people: [
      {
        ...targetPerson,
        isRestricted: true,
      },
      {
        userId: 'user-tomas',
        holderName: 'Tomás Quiroga',
        alias: 'tomas.rueda.norte',
        picture: null,
        isRestricted: false,
      },
    ],
    next: 'cursor-2',
  },
};
const activity: Payload = {
  type: 'admin_activity',
  data: {
    userId: null,
    entries: [
      {
        id: 'audit-5',
        occurredAt: '2026-12-29T20:20:00.000Z',
        action: 'restriction',
        channel: 'agent',
        actorName: 'Administración',
        targetName: 'Bruno Paz',
        previousValue: null,
        newValue: { kind: 'scope', scope: 'transfers', expiresAt: '2027-01-05T15:00:00.000Z' },
        reason: 'Pidió pausar los envíos',
      },
      {
        id: 'audit-4',
        occurredAt: '2026-12-29T19:20:00.000Z',
        action: 'transfer',
        channel: 'agent',
        actorName: 'Julieta Ferreyra',
        targetName: 'Julieta Ferreyra',
        previousValue: null,
        newValue: { kind: 'money', amount: ars('765400') },
        reason: null,
      },
      {
        id: 'audit-3',
        occurredAt: '2026-12-29T19:00:00.000Z',
        action: 'pin_change',
        channel: 'app',
        actorName: 'Julieta Ferreyra',
        targetName: 'Julieta Ferreyra',
        previousValue: null,
        newValue: null,
        reason: null,
      },
      {
        id: 'audit-2',
        occurredAt: '2026-12-29T18:20:00.000Z',
        action: 'alias_change',
        channel: 'agent',
        actorName: 'Administración',
        targetName: 'Julieta Ferreyra',
        previousValue: { kind: 'text', text: 'juli.vieja.luna' },
        newValue: { kind: 'text', text: 'julieta.mate.sol' },
        reason: 'Lo pidió por teléfono',
      },
      {
        id: 'audit-1',
        occurredAt: '2026-12-28T13:05:00.000Z',
        action: 'balance_adjustment',
        channel: 'system',
        actorName: null,
        targetName: 'Bruno Paz',
        previousValue: null,
        newValue: { kind: 'money', amount: ars('500000') },
        reason: 'Reintegro',
      },
    ],
    next: null,
  },
};
const ownActivity: Payload = {
  type: 'activity_list',
  data: {
    entries: [
      {
        id: 'audit-9',
        occurredAt: '2026-12-29T20:20:00.000Z',
        action: 'restriction_lift',
        origin: 'lupay',
        previousValue: { kind: 'scope', scope: 'transfers', expiresAt: null },
        newValue: null,
      },
      {
        id: 'audit-8',
        occurredAt: '2026-12-29T19:20:00.000Z',
        action: 'transfer',
        origin: 'agent',
        previousValue: null,
        newValue: { kind: 'money', amount: ars('765400') },
      },
      {
        id: 'audit-7',
        occurredAt: '2026-12-29T19:00:00.000Z',
        action: 'pin_change',
        origin: 'app',
        previousValue: null,
        newValue: null,
      },
      {
        id: 'audit-6',
        occurredAt: '2026-12-29T18:20:00.000Z',
        action: 'alias_change',
        origin: 'lupay',
        previousValue: { kind: 'text', text: 'juli.vieja.luna' },
        newValue: { kind: 'text', text: 'julieta.mate.sol' },
      },
    ],
    next: 'cursor-2',
  },
};
const otherMovements: Payload = {
  type: 'admin_movement_list',
  data: { person: targetPerson, movements, next: 'cursor-2' },
};
const change = { target: targetPerson, reason: 'Lo pidió por teléfono' };
const adding: Confirmation['operation'] = {
  ...change,
  kind: 'balance_adjustment',
  requested: ars('5000000'),
  applied: ars('5000000'),
  balanceBefore: ars('32050050'),
  balanceAfter: ars('37050050'),
};
const removing: Confirmation['operation'] = {
  ...change,
  kind: 'balance_adjustment',
  requested: ars('-40000000'),
  applied: ars('-32050050'),
  balanceBefore: ars('32050050'),
  balanceAfter: ars('0'),
};
const otherAlias: Confirmation['operation'] = {
  ...change,
  kind: 'admin_alias_change',
  currentAlias: 'julieta.mate.sol',
  nextAlias: 'juli.bici.azul',
};
const newIdentifier: Confirmation['operation'] = {
  ...change,
  kind: 'identifier_change',
  current: { kind: 'cvu', value: '0009999000000000001010' },
  next: { kind: 'cvu', value: '0009999000000000000420' },
};
const blocking: Confirmation['operation'] = {
  ...change,
  kind: 'restriction',
  scope: 'transfers',
  expiresAt: '2027-01-05T15:00:00.000Z',
};
const blockingAll: Confirmation['operation'] = { ...blocking, scope: 'all', expiresAt: null };
const lifting: Confirmation['operation'] = { ...blocking, kind: 'restriction_lift' };
const notice = (name: string, data: BlockOf<'account_notice'>['data']) =>
  ready(name, { type: 'account_notice', data });
const error = (name: string, code: string, amount: Money | null) =>
  ready(name, { type: 'error_notice', data: { code, amount } });

const own: Readonly<Record<BlockType, readonly Sample[]>> = {
  balance: [
    ready('Con datos', balance),
    ready('En cero', { type: 'balance', data: { balance: ars('0') } }),
    ready('Importe muy largo', { type: 'balance', data: { balance: ars('123456789012') } }),
    stale(balance),
  ],
  movement_list: [
    ready('Con datos', movementList),
    ready('Vacío', { type: 'movement_list', data: { movements: [], next: null } }),
    stale(movementList),
  ],
  movement_detail: [ready('Con datos', { type: 'movement_detail', data: { movement: toTomas } })],
  account_data: [
    ready('Con datos', account),
    ready('Sin alias', { type: 'account_data', data: { ...tomasAccount, alias: null } }),
    stale(account),
  ],
  bill_list: [
    ready('Con datos', billList),
    ready('Vacío', { type: 'bill_list', data: { bills: [] } }),
    stale(billList),
  ],
  recipient_picker: [
    ready('Con datos', picker),
    ready('Vacío', { type: 'recipient_picker', data: { query: 'Juli', candidates: [] } }),
    stale(picker),
  ],
  intent_confirmation: [
    confirmation('Envío', transfer),
    confirmation('Envío a alguien nuevo', {
      ...transfer,
      recipient: { ...tomas, isNew: true, hasRecentAlias: true },
    }),
    confirmation('Pago de servicio', payment),
    confirmation('Cambio de alias', aliasChange),
    confirmation(
      'Vencida sin que avise el servidor',
      transfer,
      'awaiting_confirmation',
      '2026-12-29T21:39:59.000Z',
    ),
    confirmation('Confirmada', transfer, 'confirmed'),
    confirmation('Hecha', transfer, 'settled'),
    confirmation('Fallida', payment, 'failed'),
    confirmation('Vencida', transfer, 'expired'),
    confirmation('Cancelada', aliasChange, 'cancelled'),
    confirmation('Reemplazada', transfer, 'superseded'),
    confirmation('Agregar dinero', adding),
    confirmation('Quitar más de lo que hay', removing),
    confirmation('Cambiar el alias de otra persona', otherAlias),
    confirmation('Cambiar un CVU', newIdentifier),
    confirmation('Bloquear envíos', blocking),
    confirmation('Bloquear toda la cuenta', blockingAll),
    confirmation('Levantar un bloqueo', lifting),
  ],
  receipt: [
    receipt('Envío', transfer),
    receipt('Pago de servicio', payment),
    receipt('Cambio de alias', aliasChange),
    receipt('Dinero agregado', adding),
    receipt('Dinero quitado', removing),
    receipt('Alias de otra persona', otherAlias),
    receipt('CVU cambiado', newIdentifier),
    receipt('Bloqueo', blocking),
    receipt('Bloqueo levantado', lifting),
  ],
  limits: [
    ready('Con datos', limits),
    ready('Usado por completo', {
      type: 'limits',
      data: {
        perTransfer: ars('100000000'),
        daily: ars('300000000'),
        remainingToday: ars('0'),
      },
    }),
    stale(limits),
  ],
  restriction_notice: [
    ready('Con fecha de fin', {
      type: 'restriction_notice',
      data: { scope: 'transfers', expiresAt: '2027-01-05T15:00:00.000Z' },
    }),
    ready('Sin fecha de fin', {
      type: 'restriction_notice',
      data: { scope: 'all', expiresAt: null },
    }),
    ready('Terminado', {
      type: 'restriction_notice',
      data: { scope: 'transfers', expiresAt: '2026-12-29T12:00:00.000Z' },
    }),
  ],
  error_notice: [
    error('Saldo insuficiente', 'INSUFFICIENT_FUNDS', ars('320000')),
    error('Alias viejo', 'ALIAS_NOT_ACTIVE', null),
    error('Agente sin servicio', 'AGENT_UNAVAILABLE', null),
    error('Código desconocido', 'ADDED_LATER', null),
  ],
  admin_user: [
    ready('Con bloqueo', user),
    ready('Sin bloqueos', { type: 'admin_user', data: { ...user.data, restrictions: [] } }),
    stale(user),
  ],
  activity_list: [
    ready('Con datos', ownActivity),
    ready('Vacío', { type: 'activity_list', data: { entries: [], next: null } }),
    stale(ownActivity),
  ],
  admin_user_list: [
    ready('Con datos', userList),
    ready('Vacío', { type: 'admin_user_list', data: { query: 'Juli', people: [], next: null } }),
    stale(userList),
  ],
  admin_activity: [
    ready('Con datos', activity),
    ready('Vacío', { type: 'admin_activity', data: { userId: null, entries: [], next: null } }),
    stale(activity),
  ],
  admin_movement_list: [
    ready('Con datos', otherMovements),
    ready('Vacío', {
      type: 'admin_movement_list',
      data: { person: targetPerson, movements: [], next: null },
    }),
    stale(otherMovements),
  ],
  account_notice: [
    notice('Alias cambiado', { kind: 'alias_change', alias: 'juli.bici.azul' }),
    notice('CVU cambiado', {
      kind: 'identifier_change',
      identifier: { kind: 'cvu', value: '0009999000000000000420' },
    }),
    notice('Dinero acreditado', { kind: 'balance_adjustment', amount: ars('5000000') }),
    notice('Dinero descontado', { kind: 'balance_adjustment', amount: ars('-5000000') }),
    notice('Bloqueo levantado', { kind: 'restriction_lift', scope: 'transfers' }),
  ],
};

export function samplesOf(type: BlockType): readonly Sample[] {
  return [
    ...own[type],
    { name: 'Cargando', view: { status: 'loading', type } },
    { name: 'Error', view: { status: 'failed', type } },
  ];
}

/** What an app that was not updated receives. */
export const unknownSample: Sample = {
  name: 'Un bloque que esta versión no conoce',
  view: { status: 'ready', block: { schemaVersion: 1, id: 'x', type: 'added_later', data: {} } },
};

export const blockNames: Readonly<Record<BlockType, string>> = {
  balance: 'Saldo',
  movement_list: 'Movimientos',
  movement_detail: 'Detalle de un movimiento',
  account_data: 'Datos de la cuenta',
  bill_list: 'Facturas',
  recipient_picker: 'Elegir a quién enviar',
  intent_confirmation: 'Confirmar una operación',
  receipt: 'Comprobante',
  limits: 'Límites',
  activity_list: 'Actividad',
  restriction_notice: 'Aviso de bloqueo',
  error_notice: 'Aviso de error',
  admin_user: 'Una persona, para administrar',
  admin_user_list: 'Personas, para administrar',
  admin_movement_list: 'Movimientos de una persona, para administrar',
  admin_activity: 'Actividad, para administrar',
  account_notice: 'Aviso de un cambio en la cuenta',
};
