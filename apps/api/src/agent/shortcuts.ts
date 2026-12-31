import type { ShortcutRequest } from '@lupay/contracts';
import type { AdminFinder } from './admin-findings.ts';
import type { Finding } from './find.ts';
import type { Finder } from './findings.ts';
import type { ToolName } from './progress.ts';

/** What the agent would have done, decided without it. */
type ShortcutPlan = {
  /** What the person would have written. */
  readonly text: string;
  readonly toolName: ToolName;
  readonly input: object;
  readonly find: () => Promise<Finding>;
};

const FIRST_PAGE = { limit: 10, before: null };
const CURSOR = /^[1-9][0-9]{0,17}$/;

/** Null when it is not something a person can ask for. */
export function planShortcut(
  finder: Finder,
  { shortcut, ...request }: ShortcutRequest,
): ShortcutPlan | null {
  switch (shortcut) {
    case 'balance':
      return {
        text: 'Mostrame mi saldo',
        toolName: 'getBalance',
        input: {},
        find: finder.getBalance,
      };
    case 'movements':
      return {
        text: 'Mostrame mis movimientos',
        toolName: 'listMovements',
        input: FIRST_PAGE,
        find: () => finder.listMovements(FIRST_PAGE),
      };
    case 'bills':
      return {
        text: 'Mostrame mis facturas',
        toolName: 'listBills',
        input: {},
        find: finder.listBills,
      };
    case 'account':
      return {
        text: 'Mostrame los datos de mi cuenta',
        toolName: 'getAccountData',
        input: {},
        find: finder.getAccountData,
      };
    case 'limits':
      return {
        text: 'Mostrame mis límites',
        toolName: 'getLimits',
        input: {},
        find: finder.getLimits,
      };
    case 'activity': {
      const before = request.before ?? null;
      if (before !== null && !CURSOR.test(before)) {
        return null;
      }
      const input = { limit: FIRST_PAGE.limit, before };
      return {
        text:
          before === null
            ? 'Mostrame la actividad de mi cuenta'
            : 'Mostrame más actividad de mi cuenta',
        toolName: 'listActivity',
        input,
        find: () => finder.listActivity(input),
      };
    }
    default:
      return null;
  }
}

/** Null when it is not something the superuser can ask for, or when it does not say about whom. */
export function planAdminShortcut(
  finder: AdminFinder,
  { shortcut, userId, ...request }: ShortcutRequest,
): ShortcutPlan | null {
  const query = request.query ?? null;
  const before = request.before ?? null;
  const more = before === null ? '' : 'más ';
  const page = { limit: FIRST_PAGE.limit, before };
  const hasValidCursor = before === null || CURSOR.test(before);
  switch (shortcut) {
    case 'admin_people': {
      const input = { ...page, query };
      return {
        text:
          query === null ? `Mostrame ${more}personas` : `Mostrame ${more}personas para «${query}»`,
        toolName: 'adminSearchUsers',
        input,
        find: () => finder.adminSearchUsers(input),
      };
    }
    case 'admin_person':
      return userId === undefined
        ? null
        : {
            text: 'Mostrame su cuenta',
            toolName: 'adminGetUser',
            input: { userId },
            find: () => finder.adminGetUser({ userId }),
          };
    case 'admin_movements': {
      if (userId === undefined || !hasValidCursor) {
        return null;
      }
      const input = { ...page, userId };
      return {
        text: `Mostrame ${more}movimientos suyos`,
        toolName: 'adminListMovements',
        input,
        find: () => finder.adminListMovements(input),
      };
    }
    case 'admin_activity': {
      if (!hasValidCursor) {
        return null;
      }
      const input = { ...page, userId: userId ?? null };
      return {
        text:
          userId === undefined
            ? `Mostrame ${more}actividad de LuPay`
            : `Mostrame ${more}actividad de su cuenta`,
        toolName: 'adminListActivity',
        input,
        find: () => finder.adminListActivity(input),
      };
    }
    default:
      return null;
  }
}
