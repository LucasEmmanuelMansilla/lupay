import type { ServerEvent } from '@lupay/contracts';
import { expect, it } from 'vitest';
import { createEventHub } from './event-hub.ts';

const EVENT: ServerEvent = { type: 'alias_changed', alias: 'ana.nueva' };

it('keeps five connections for each person: the oldest one leaves', () => {
  const hub = createEventHub();
  const received: string[] = [];
  const replaced: string[] = [];
  const connect = (userId: string, name: string) =>
    hub.subscribe(userId, {
      receive: () => received.push(name),
      replaced: () => replaced.push(name),
    });
  connect('beto', 'other');
  const [first] = Array.from({ length: 6 }, (_, at) => connect('ana', String(at + 1)));
  expect(replaced).toEqual(['1']);
  first?.(); // The one that already left does not take anyone else with it.
  hub.notify('ana', EVENT);
  expect(received).toEqual(['2', '3', '4', '5', '6']);
});
