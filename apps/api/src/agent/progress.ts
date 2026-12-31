import type { ChatProgress } from '@lupay/contracts';
import { z } from 'zod';
import type { AdminFinder } from './admin-findings.ts';
import type { Finder } from './findings.ts';

export type ToolName = keyof Finder | keyof AdminFinder;

const BLOCK_OF: Readonly<Record<ToolName, ChatProgress['type']>> = {
  getBalance: 'balance',
  listMovements: 'movement_list',
  getMovement: 'movement_detail',
  getAccountData: 'account_data',
  listBills: 'bill_list',
  searchRecipient: 'recipient_picker',
  getLimits: 'limits',
  listActivity: 'activity_list',
  prepareTransfer: 'intent_confirmation',
  prepareBillPayment: 'intent_confirmation',
  prepareAliasChange: 'intent_confirmation',
  adminSearchUsers: 'admin_user_list',
  adminGetUser: 'admin_user',
  adminListMovements: 'admin_movement_list',
  adminListActivity: 'admin_activity',
  adminPrepareBalanceAdjustment: 'intent_confirmation',
  adminPrepareAliasChange: 'intent_confirmation',
  adminPrepareIdentifierChange: 'intent_confirmation',
  adminPrepareRestriction: 'intent_confirmation',
  adminPrepareRestrictionLift: 'intent_confirmation',
};

const searchInput = z.object({ query: z.string() });

/** What the app says while the tool works. */
export function progressOf(toolName: ToolName, input: unknown): ChatProgress {
  const search = searchInput.safeParse(input);
  return { type: BLOCK_OF[toolName], subject: search.success ? search.data.query : null };
}
