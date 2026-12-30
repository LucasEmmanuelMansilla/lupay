import {
  getAccountData,
  getBalance,
  getLimits,
  getMovement,
  listBills,
  listContacts,
  listMovements,
} from './account-queries.ts';
import { getAgentCostToday, recordAgentUsage } from './agent-usage.ts';
import { changeAlias } from './change-alias.ts';
import {
  findLatestConversation,
  readConversation,
  saveMessage,
  startConversation,
} from './conversations.ts';
import { payBill } from './pay-bill.ts';
import type { Dependencies } from './ports.ts';
import { resolveRecipient } from './resolve-recipient.ts';
import { searchRecipients } from './search-recipients.ts';
import { transfer } from './transfer.ts';

/** The only way into the business rules, shared by HTTP, the agent, seeds and tests. */
export function createUseCases(deps: Dependencies) {
  return {
    queries: {
      getAccountData: getAccountData(deps),
      getBalance: getBalance(deps),
      getLimits: getLimits(deps),
      getMovement: getMovement(deps),
      listBills: listBills(deps),
      listContacts: listContacts(deps),
      listMovements: listMovements(deps),
      resolveRecipient: resolveRecipient(deps),
      searchRecipients: searchRecipients(deps),
    },
    /** They write, but only what was said and what it cost: never money nor identity. */
    conversations: {
      findLatest: findLatestConversation(deps),
      getCostToday: getAgentCostToday(deps),
      read: readConversation(deps),
      recordUsage: recordAgentUsage(deps),
      save: saveMessage(deps),
      start: startConversation(deps),
    },
    commands: {
      changeAlias: changeAlias(deps),
      payBill: payBill(deps),
      transfer: transfer(deps),
    },
  };
}

export type UseCases = ReturnType<typeof createUseCases>;
