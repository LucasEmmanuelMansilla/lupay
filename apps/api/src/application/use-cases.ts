import {
  getAccountData,
  getBalance,
  getLimits,
  getMovement,
  listBills,
  listContacts,
  listMovements,
  listOwnActivity,
} from './account-queries.ts';
import { getPerson, listActivity, listPersonMovements, searchPeople } from './admin-queries.ts';
import { getAgentCostToday, recordAgentUsage } from './agent-usage.ts';
import { changeAlias } from './change-alias.ts';
import { cancelIntent, confirmIntent, type ConfirmationPorts } from './confirm-intent.ts';
import {
  findLatestConversation,
  readConversation,
  saveMessage,
  startConversation,
} from './conversations.ts';
import { listIntents } from './list-intents.ts';
import { payBill } from './pay-bill.ts';
import type { Actor, Dependencies } from './ports.ts';
import { prepareIntent } from './prepare-intent.ts';
import { resolveRecipient } from './resolve-recipient.ts';
import { searchRecipients } from './search-recipients.ts';
import { hasPin, registerDevice, setPin } from './step-up.ts';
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
      listOwnActivity: listOwnActivity(deps),
      resolveRecipient: resolveRecipient(deps),
      searchRecipients: searchRecipients(deps),
    },
    /** About anyone. Each one checks again that the session is the one of the superuser. */
    adminQueries: {
      getPerson: getPerson(deps),
      listActivity: listActivity(deps),
      listPersonMovements: listPersonMovements(deps),
      searchPeople: searchPeople(deps),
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
    /** All that the agent can do about writing: leave it ready and see how it ended (INV-6). */
    intents: {
      list: listIntents(deps),
      prepare: prepareIntent(deps),
    },
    /** For the seed and the tests. No route and no tool receives them. */
    commands: {
      changeAlias: changeAlias(deps),
      payBill: payBill(deps),
      transfer: transfer(deps),
    },
  };
}

export type UseCases = ReturnType<typeof createUseCases>;

/** What a person does by hand, outside the conversation. The agent never receives them (INV-6). */
export function createConfirmations(deps: Dependencies, ports: ConfirmationPorts) {
  return {
    cancel: cancelIntent(deps, ports),
    challengeDevice: (actor: Actor) => ports.phones.challengeFor(actor.userId),
    confirm: confirmIntent(deps, ports),
    hasPin: hasPin(deps),
    registerDevice: registerDevice(deps, ports),
    setPin: setPin(deps, ports),
  };
}

export type Confirmations = ReturnType<typeof createConfirmations>;
