import { CalendarDate } from '@lupay/domain';
import type { Actor, AgentUsage, Dependencies } from './ports.ts';

/** What was spent today, in micros of a dollar, to cut the agent off before it costs too much. */
export const getAgentCostToday =
  ({ store, now }: Dependencies) =>
  (actor: Actor): Promise<{ readonly own: bigint; readonly everyone: bigint }> =>
    store.agentUsage.costOn(CalendarDate.inArgentina(now()), actor.userId);

export const recordAgentUsage =
  ({ store, now }: Dependencies) =>
  (actor: Actor, usage: AgentUsage): Promise<void> =>
    store.agentUsage.add(actor.userId, CalendarDate.inArgentina(now()), usage);
