import { z } from 'zod';
import type { AdminFinder } from './admin-findings.ts';
import { define } from './define-tool.ts';

const userId = z
  .string()
  .min(1)
  .max(64)
  .describe('El userId que devolvió adminSearchUsers. Nunca lo inventes.');
const reason = z
  .string()
  .max(100)
  .describe(
    'El motivo, tal como lo dijo el superusuario. Si no lo dijo, no uses la herramienta: preguntalo.',
  );
const limit = z.int().min(1).max(20).describe('Cuántos traer. 10 si no piden una cantidad.');
const before = z
  .string()
  .regex(/^[1-9][0-9]{0,17}$/)
  .nullable()
  .describe('El valor next de la página anterior, o null para empezar por lo más nuevo.');

/**
 * Only a session of the superuser gets them. The first ones read, and the rest leave an operation
 * ready: none confirms (INV-6). Their order and texts are part of the cached prompt.
 */
export const createAdminTools = (finder: AdminFinder) => ({
  adminSearchUsers: define(
    'Busca personas por nombre, alias, CVU, CBU o userId, también por un alias o CVU que ya no usan. Sin búsqueda, lista a todas. Usala siempre antes de consultar o cambiar algo, para saber el userId.',
    z.strictObject({
      query: z
        .string()
        .trim()
        .min(2)
        .max(60)
        .nullable()
        .describe('El nombre, alias, CVU, CBU o userId. Null para listar a todas.'),
      limit,
      before: z
        .string()
        .max(64)
        .nullable()
        .describe('El valor next de la página anterior, o null para la primera.'),
    }),
    finder.adminSearchUsers,
  ),
  adminGetUser: define(
    'Saldo, alias, CVU o CBU y bloqueos vigentes de una persona, con el restrictionId de cada bloqueo. Usala cuando pregunten por el estado de su cuenta y antes de levantar un bloqueo.',
    z.strictObject({ userId }),
    finder.adminGetUser,
  ),
  adminListMovements: define(
    'Movimientos de dinero de una persona, del más nuevo al más viejo. Usala cuando pregunten qué envió, pagó o recibió. Los conceptos se ven solo en la tarjeta.',
    z.strictObject({ userId, limit, before }),
    finder.adminListMovements,
  ),
  adminListActivity: define(
    'La auditoría: quién hizo qué, cuándo y desde dónde. De una persona o de todas. Usala cuando pregunten quién cambió algo o qué se hizo en una cuenta. Los motivos se ven solo en la tarjeta.',
    z.strictObject({
      userId: userId.nullable().describe('El userId, o null para ver la de todas las personas.'),
      limit,
      before,
    }),
    finder.adminListActivity,
  ),
  adminPrepareBalanceAdjustment: define(
    'Prepara agregar o quitar dinero de la cuenta de una persona, para confirmar en la tarjeta. No mueve nada. Si se quita más de lo que hay, la cuenta queda en cero.',
    z.strictObject({
      userId,
      direction: z.enum(['add', 'remove']).describe('add para agregar, remove para quitar.'),
      amount: z
        .string()
        .regex(/^[0-9]{1,12}(?:\.[0-9]{1,2})?$/)
        .describe('En pesos, con punto decimal y sin separador de miles: "50000.00".'),
      reason,
    }),
    finder.adminPrepareBalanceAdjustment,
  ),
  adminPrepareAliasChange: define(
    'Prepara el cambio del alias de una persona, para confirmar en la tarjeta. No cambia nada. No tiene límite de cambios por día.',
    z.strictObject({
      userId,
      alias: z
        .string()
        .trim()
        .min(1)
        .max(40)
        .describe('El alias nuevo: de 6 a 20 letras, números, puntos o guiones.'),
      reason,
    }),
    finder.adminPrepareAliasChange,
  ),
  adminPrepareIdentifierChange: define(
    'Prepara el cambio del CVU o CBU de una persona, para confirmar en la tarjeta. No cambia nada. El anterior queda retirado para siempre.',
    z.strictObject({
      userId,
      kind: z.enum(['cvu', 'cbu']).describe('cvu, salvo que pidan un CBU.'),
      identifier: z
        .string()
        .trim()
        .max(30)
        .nullable()
        .describe(
          'Los 22 dígitos, solo si el superusuario los escribió. Null para que LuPay genere uno.',
        ),
      reason,
    }),
    finder.adminPrepareIdentifierChange,
  ),
  adminPrepareRestriction: define(
    'Prepara un bloqueo para una persona, para confirmar en la tarjeta. No bloquea nada todavía. La cuenta bloqueada sigue recibiendo dinero.',
    z.strictObject({
      userId,
      scope: z
        .enum(['transfers', 'bill_payments', 'alias_change', 'login', 'all'])
        .describe(
          'transfers: enviar dinero. bill_payments: pagar servicios. alias_change: cambiar el alias. login: ingresar. all: todo.',
        ),
      until: z
        .string()
        .max(16)
        .nullable()
        .describe('Hasta cuándo, en hora de Argentina: "2027-01-05 18:00". Null si no tiene fin.'),
      reason,
    }),
    finder.adminPrepareRestriction,
  ),
  adminPrepareRestrictionLift: define(
    'Prepara levantar un bloqueo vigente, para confirmar en la tarjeta. No levanta nada todavía.',
    z.strictObject({
      userId,
      restrictionId: z.string().max(64).describe('El restrictionId que devolvió adminGetUser.'),
      reason,
    }),
    finder.adminPrepareRestrictionLift,
  ),
});
