import {
  getAccountData,
  getBalance,
  getLimits,
  getMovement,
  listBills,
  listContacts,
  listMovements,
} from './account-queries.ts';
import { changeAlias } from './change-alias.ts';
import { payBill } from './pay-bill.ts';
import type { Dependencies } from './ports.ts';
import { resolveRecipient } from './resolve-recipient.ts';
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
    },
    commands: {
      changeAlias: changeAlias(deps),
      payBill: payBill(deps),
      transfer: transfer(deps),
    },
  };
}

export type UseCases = ReturnType<typeof createUseCases>;
