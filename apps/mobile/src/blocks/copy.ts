import type { BlockType, Money, RestrictionScope, Shortcut } from '@lupay/contracts';
import { formatMoney } from '../ui/format';

/** What each block says while it loads, when it fails, and how to ask for it again. */
export const blockCopy: Readonly<
  Record<BlockType, { readonly loading: string; readonly failed: string; readonly retry: string }>
> = {
  balance: {
    loading: 'Buscando tu saldo',
    failed: 'No pudimos ver tu saldo',
    retry: 'Mostrame mi saldo',
  },
  movement_list: {
    loading: 'Buscando tus movimientos',
    failed: 'No pudimos ver tus movimientos',
    retry: 'Mostrame mis movimientos',
  },
  movement_detail: {
    loading: 'Buscando el movimiento',
    failed: 'No pudimos ver ese movimiento',
    retry: 'Mostrame mis movimientos',
  },
  account_data: {
    loading: 'Buscando los datos de tu cuenta',
    failed: 'No pudimos ver los datos de tu cuenta',
    retry: 'Mostrame los datos de mi cuenta',
  },
  bill_list: {
    loading: 'Buscando tus facturas',
    failed: 'No pudimos ver tus facturas',
    retry: 'Mostrame mis facturas',
  },
  recipient_picker: {
    loading: 'Buscando a quién enviarle',
    failed: 'No pudimos buscar a esa persona',
    retry: 'Mostrame a quién le envié antes',
  },
  intent_confirmation: {
    loading: 'Preparando la operación',
    failed: 'No pudimos preparar la operación. No se movió dinero',
    retry: 'Prepará la operación de nuevo',
  },
  receipt: {
    loading: 'Preparando el comprobante',
    failed: 'No pudimos mostrar el comprobante. La operación figura en tus movimientos',
    retry: 'Mostrame mis movimientos',
  },
  limits: {
    loading: 'Buscando tus límites',
    failed: 'No pudimos ver tus límites',
    retry: 'Mostrame mis límites',
  },
  activity_list: {
    loading: 'Buscando la actividad de tu cuenta',
    failed: 'No pudimos ver la actividad de tu cuenta',
    retry: 'Mostrame la actividad de mi cuenta',
  },
  restriction_notice: {
    loading: 'Revisando tu cuenta',
    failed: 'No pudimos revisar tu cuenta',
    retry: '¿Qué puedo hacer con mi cuenta?',
  },
  error_notice: {
    loading: 'Revisando qué pasó',
    failed: 'Algo salió mal',
    retry: '¿Qué pasó?',
  },
  admin_user: {
    loading: 'Buscando a la persona',
    failed: 'No pudimos ver a esa persona',
    retry: 'Mostrame las personas',
  },
  admin_user_list: {
    loading: 'Buscando personas',
    failed: 'No pudimos ver las personas',
    retry: 'Mostrame las personas',
  },
  admin_activity: {
    loading: 'Buscando la actividad',
    failed: 'No pudimos ver la actividad',
    retry: 'Mostrame la actividad',
  },
  admin_movement_list: {
    loading: 'Buscando sus movimientos',
    failed: 'No pudimos ver sus movimientos',
    retry: 'Mostrame las personas',
  },
  account_notice: {
    loading: 'Revisando tu cuenta',
    failed: 'No pudimos revisar tu cuenta',
    retry: 'Mostrame los datos de mi cuenta',
  },
};

/** What is being looked for, in words. */
export const describeSearch = (type: BlockType, subject: string | null) =>
  subject === null ? blockCopy[type].loading : `Buscando a ${subject}`;

/** The blocks that can be asked for again without the agent. */
export const blockShortcuts: Readonly<Partial<Record<BlockType, Shortcut>>> = {
  balance: 'balance',
  movement_list: 'movements',
  movement_detail: 'movements',
  account_data: 'account',
  bill_list: 'bills',
  receipt: 'movements',
  limits: 'limits',
  activity_list: 'activity',
  admin_user: 'admin_people',
  admin_user_list: 'admin_people',
  admin_movement_list: 'admin_people',
  admin_activity: 'admin_activity',
};

const RECEIVING = 'Podés recibir dinero y ver tus movimientos.';

export const restrictionCopy: Readonly<
  Record<
    RestrictionScope,
    { readonly name: string; readonly title: string; readonly still: string }
  >
> = {
  transfers: {
    name: 'Envíos',
    title: 'Por ahora no podés enviar dinero',
    still: 'Podés recibir dinero, pagar servicios y ver tus movimientos.',
  },
  bill_payments: {
    name: 'Pago de servicios',
    title: 'Por ahora no podés pagar servicios',
    still: 'Podés recibir y enviar dinero, y ver tus movimientos.',
  },
  alias_change: {
    name: 'Cambio de alias',
    title: 'Por ahora no podés cambiar tu alias',
    still: 'Podés recibir y enviar dinero, y pagar servicios.',
  },
  login: { name: 'Ingreso', title: 'Por ahora no podés ingresar', still: 'Podés recibir dinero.' },
  all: { name: 'Toda la cuenta', title: 'Tu cuenta está bloqueada por ahora', still: RECEIVING },
};

type ErrorCopy = { readonly title: string; readonly help: string };

const errorCopy: ReadonlyMap<string, ErrorCopy | ((amount: string) => ErrorCopy)> = new Map<
  string,
  ErrorCopy | ((amount: string) => ErrorCopy)
>([
  [
    'INSUFFICIENT_FUNDS',
    (amount) => ({
      title: 'No te alcanza el saldo',
      help: `Te faltan ${amount}. Probá con un importe menor.`,
    }),
  ],
  [
    'TRANSFER_LIMIT_EXCEEDED',
    (amount) => ({
      title: 'El importe supera tu límite',
      help: `Podés enviar hasta ${amount}. El límite diario se renueva a la medianoche.`,
    }),
  ],
  [
    'RECIPIENT_NOT_FOUND',
    { title: 'No encontramos esa cuenta', help: 'Revisá el alias o pedile el CVU completo.' },
  ],
  [
    'ALIAS_NOT_ACTIVE',
    { title: 'Ese alias ya no se usa', help: 'Pedile a la persona su alias actual.' },
  ],
  [
    'IDENTIFIER_RETIRED',
    { title: 'Ese CVU o CBU ya no se usa', help: 'Pedile a la persona el actual.' },
  ],
  ['ALIAS_TAKEN', { title: 'Ese alias no está disponible', help: 'Probá con otro.' }],
  [
    'ALIAS_INVALID',
    {
      title: 'Ese alias no sirve',
      help: 'Usá de 6 a 20 letras sin tilde, números, puntos o guiones.',
    },
  ],
  ['ALIAS_NOT_ALLOWED', { title: 'Ese alias no está permitido', help: 'Probá con otro.' }],
  [
    'ALIAS_CHANGE_LIMIT',
    {
      title: 'Todavía no podés cambiar tu alias',
      help: 'Podés cambiarlo una vez por día y hasta diez por año.',
    },
  ],
  [
    'BILL_ALREADY_PAID',
    { title: 'Esa factura ya está paga', help: 'El pago figura en tus movimientos.' },
  ],
  [
    'ALIAS_UNCHANGED',
    { title: 'Ese ya es el alias actual', help: 'Si querés cambiarlo, elegí uno distinto.' },
  ],
  ['BILL_NOT_FOUND', { title: 'No encontramos esa factura', help: 'Mirá la lista de facturas.' }],
  [
    'INTENT_EXPIRED',
    { title: 'La operación se venció', help: 'No se movió dinero. Pedila de nuevo.' },
  ],
  [
    'INTENT_SUPERSEDED',
    {
      title: 'Cambió algún dato de la operación',
      help: 'No se movió dinero. Pedila de nuevo y revisá los datos.',
    },
  ],
  [
    'INTENT_NOT_PENDING',
    { title: 'Esa operación ya terminó', help: 'Mirá en la tarjeta cómo quedó.' },
  ],
  [
    'INTENT_CONTENT_MISMATCH',
    { title: 'No pudimos comprobar la operación', help: 'No se movió dinero. Pedila de nuevo.' },
  ],
  [
    'PIN_INCORRECT',
    { title: 'Ese no es tu PIN', help: 'Probá de nuevo. Si lo olvidaste, podés elegir otro.' },
  ],
  [
    'PIN_INVALID',
    {
      title: 'Ese PIN es fácil de adivinar',
      help: 'No uses números repetidos ni seguidos, como 111111 o 123456.',
    },
  ],
  [
    'PASSWORD_INCORRECT',
    { title: 'Esa no es tu contraseña', help: 'Es la que usás para ingresar a LuPay.' },
  ],
  ['TOO_MANY_ATTEMPTS', { title: 'Fueron muchos intentos', help: 'Esperá unos minutos.' }],
  [
    'DEVICE_NOT_TRUSTED',
    {
      title: 'No pudimos activar tu huella o tu rostro',
      help: 'No pudimos comprobar que esta app y este teléfono sean originales. Seguí confirmando con tu PIN.',
    },
  ],
  ['ACCOUNT_IS_OWN', { title: 'Esa cuenta es tuya', help: 'Elegí otra cuenta.' }],
  [
    'AGENT_UNAVAILABLE',
    {
      title: 'No podemos responder pedidos escritos',
      help: 'Mientras tanto, usá los accesos directos. Tu dinero está bien.',
    },
  ],
  [
    'AGENT_DECLINED',
    { title: 'No puedo ayudarte con eso', help: 'Probá con otra pregunta sobre tu cuenta.' },
  ],
  [
    'AGENT_INCOMPLETE',
    { title: 'La respuesta quedó por la mitad', help: 'Pedímelo de nuevo, por partes.' },
  ],
  [
    'AGENT_QUOTA_EXCEEDED',
    {
      title: 'Llegaste al máximo de pedidos escritos de hoy',
      help: 'Mañana se renueva. Los accesos directos siguen funcionando.',
    },
  ],
  [
    'AGENT_BUSY',
    {
      title: 'Todavía estoy con tu pedido anterior',
      help: 'Esperá unos segundos y probá de nuevo.',
    },
  ],
  [
    'TOO_MANY_REQUESTS',
    { title: 'Fueron muchos pedidos seguidos', help: 'Esperá un minuto y probá de nuevo.' },
  ],
  [
    'CONVERSATION_FULL',
    {
      title: 'Esta conversación ya es muy larga',
      help: 'Empezá una nueva. Tus movimientos y tus datos no cambian.',
    },
  ],
  ['ACCOUNT_EMPTY', { title: 'Esa cuenta ya está en cero', help: 'No hay dinero para quitar.' }],
  [
    'ADJUSTMENT_LIMIT_EXCEEDED',
    { title: 'El ajuste supera el límite', help: 'Podés ajustar hasta $ 10.000.000 por vez.' },
  ],
  [
    'REASON_REQUIRED',
    { title: 'Falta el motivo', help: 'Contá por qué hacés el cambio. Queda en la actividad.' },
  ],
  [
    'USER_NOT_FOUND',
    { title: 'No encontramos a esa persona', help: 'Buscala por su nombre, alias, CVU o CBU.' },
  ],
  [
    'IDENTIFIER_TAKEN',
    { title: 'Ese CVU o CBU ya lo usa otra cuenta', help: 'Ingresá otro o pedime que lo genere.' },
  ],
  [
    'IDENTIFIER_UNCHANGED',
    { title: 'Esa cuenta ya tiene ese CVU o CBU', help: 'Si querés cambiarlo, elegí otro.' },
  ],
  [
    'INVALID_IDENTIFIER',
    { title: 'Ese CVU o CBU no es válido', help: 'Revisá que los 22 números estén bien copiados.' },
  ],
  [
    'INVALID_EXPIRATION',
    { title: 'Esa fecha de fin no sirve', help: 'Elegí una fecha que todavía no haya pasado.' },
  ],
  [
    'RESTRICTION_NOT_ACTIVE',
    { title: 'Ese bloqueo ya terminó', help: 'No hace falta levantarlo.' },
  ],
  [
    'SUPERUSER_ONLY',
    { title: 'Tu cuenta no puede hacer eso', help: 'Es solo para quienes administran LuPay.' },
  ],
  ['NETWORK', { title: 'No hay conexión con LuPay', help: 'Revisá tu internet y probá de nuevo.' }],
]);

const UNKNOWN_ERROR: ErrorCopy = {
  title: 'No pudimos hacer lo que pediste',
  help: 'No se movió dinero. Probá de nuevo en un rato.',
};

export function describeError(
  code: string,
  amount: Money | null,
  unknown: ErrorCopy = UNKNOWN_ERROR,
): ErrorCopy {
  const copy = errorCopy.get(code);
  if (typeof copy === 'function') {
    return amount ? copy(formatMoney(amount)) : unknown;
  }
  return copy ?? unknown;
}
