import type { ChatProgress } from '@lupay/contracts';
import { tool } from 'ai';
import { z } from 'zod';
import type { Finder, Finding, ToolName } from './findings.ts';

const define = <Schema extends z.ZodType>(
  description: string,
  inputSchema: Schema,
  execute: (input: z.infer<Schema>) => Promise<Finding>,
) =>
  tool({
    description,
    inputSchema,
    strict: true,
    execute: (input: z.infer<Schema>) => execute(input),
    toModelOutput: ({ output }) => ({ type: 'json', value: output.forModel }),
  });

const noInput = z.strictObject({});

/**
 * The first ones read. The last ones leave an operation ready and nothing else: there is no tool to
 * confirm, and there must never be one (INV-6). Their order and texts are part of the cached prompt.
 */
export const createTools = (finder: Finder) => ({
  getBalance: define(
    'Saldo disponible en este momento. Usala cuando pregunten cuánto dinero tienen o si les alcanza para algo.',
    noInput,
    finder.getBalance,
  ),
  listMovements: define(
    'Movimientos de la cuenta, del más nuevo al más viejo: envíos, cobros, pagos y ajustes. Usala cuando pregunten qué pagaron, qué enviaron o qué recibieron, y para encontrar el movementId de uno en particular.',
    z.strictObject({
      limit: z.int().min(1).max(50).describe('Cuántos traer. 10 si no piden una cantidad.'),
      before: z
        .string()
        .regex(/^[1-9][0-9]{0,17}$/)
        .nullable()
        .describe('El valor next de la página anterior, o null para empezar por el más nuevo.'),
    }),
    finder.listMovements,
  ),
  getMovement: define(
    'El detalle de un solo movimiento. Usala cuando pregunten por uno en particular y ya tengas su movementId.',
    z.strictObject({
      movementId: z.string().max(64).describe('El movementId que devolvió listMovements.'),
    }),
    finder.getMovement,
  ),
  getAccountData: define(
    'Alias, CVU o CBU y titular de la cuenta propia. Usala cuando pidan sus datos para cobrar o compartirlos. La tarjeta muestra el número completo; vos ves solo el final.',
    noInput,
    finder.getAccountData,
  ),
  listBills: define(
    'Facturas de servicios e impuestos, pagas e impagas, con su vencimiento y lo que se pagaría hoy. Usala cuando pregunten qué deben, qué vence o cuánto es una factura.',
    noInput,
    finder.listBills,
  ),
  searchRecipient: define(
    'Busca a una persona por nombre, entre quienes ya recibieron dinero de esta cuenta, o a cualquiera por su alias, CVU o CBU exacto. Usala cuando nombren a alguien y haga falta saber de quién hablan.',
    z.strictObject({
      query: z.string().trim().min(2).max(60).describe('El nombre, alias, CVU o CBU.'),
    }),
    finder.searchRecipient,
  ),
  getLimits: define(
    'Cuánto se puede enviar por transferencia, por día y lo que queda disponible hoy. Usala cuando pregunten por límites o si pueden enviar un importe grande.',
    noInput,
    finder.getLimits,
  ),
  prepareTransfer: define(
    'Prepara un envío de dinero para que la persona lo confirme en la tarjeta. No envía nada. Usala cuando la persona pida enviar o transferir y ya sepas a quién y cuánto. Si nombró a alguien, buscalo antes con searchRecipient.',
    z.strictObject({
      to: z
        .string()
        .trim()
        .min(6)
        .max(30)
        .describe(
          'El alias que devolvió searchRecipient, o el alias, CVU o CBU que escribió la persona.',
        ),
      amount: z
        .string()
        .regex(/^[0-9]{1,12}(?:\.[0-9]{1,2})?$/)
        .describe('En pesos, con punto decimal y sin separador de miles: "50000.00".'),
      note: z
        .string()
        .max(100)
        .nullable()
        .describe('El concepto, solo si la persona lo dijo. Si no, null.'),
      replaces: z
        .string()
        .max(64)
        .nullable()
        .describe(
          'El intentId de un envío que todavía espera y que este corrige, por ejemplo porque era para otra persona. Si es un envío más, null.',
        ),
    }),
    finder.prepareTransfer,
  ),
  prepareBillPayment: define(
    'Prepara el pago de una factura para que la persona lo confirme en la tarjeta. No paga nada. Usala cuando la persona pida pagar una factura y ya tengas su billId. Se paga siempre el total que corresponde hoy.',
    z.strictObject({ billId: z.string().max(64).describe('El billId que devolvió listBills.') }),
    finder.prepareBillPayment,
  ),
  prepareAliasChange: define(
    'Prepara el cambio del alias propio para que la persona lo confirme en la tarjeta. No cambia nada. Usala cuando la persona diga qué alias quiere.',
    z.strictObject({
      alias: z
        .string()
        .trim()
        .min(1)
        .max(40)
        .describe(
          'El alias nuevo tal como lo escribió: de 6 a 20 letras, números, puntos o guiones.',
        ),
    }),
    finder.prepareAliasChange,
  ),
});

const BLOCK_OF: Readonly<Record<ToolName, ChatProgress['type']>> = {
  getBalance: 'balance',
  listMovements: 'movement_list',
  getMovement: 'movement_detail',
  getAccountData: 'account_data',
  listBills: 'bill_list',
  searchRecipient: 'recipient_picker',
  getLimits: 'limits',
  prepareTransfer: 'intent_confirmation',
  prepareBillPayment: 'intent_confirmation',
  prepareAliasChange: 'intent_confirmation',
};

const searchInput = z.object({ query: z.string() });

/** What the app says while the tool works. */
export function progressOf(toolName: ToolName, input: unknown): ChatProgress {
  const search = searchInput.safeParse(input);
  return { type: BLOCK_OF[toolName], subject: search.success ? search.data.query : null };
}
