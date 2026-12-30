import { expect, it } from 'vitest';
import { createTurnLock } from './turn-lock.ts';

it('lets one in, makes the second wait and turns the third away', async () => {
  const lock = createTurnLock();
  const order: string[] = [];
  const leaveFirst = await lock.enter('ana');
  const second = lock.enter('ana').then((leave) => {
    order.push('second in');
    return leave;
  });
  expect(await lock.enter('ana')).toBeNull();
  expect(await lock.enter('beto')).not.toBeNull(); // Each person has their own turn.
  order.push('first out');
  leaveFirst?.();
  const leaveSecond = await second;
  expect(order).toEqual(['first out', 'second in']);
  leaveSecond?.();
  expect(await lock.enter('ana')).not.toBeNull();
});
