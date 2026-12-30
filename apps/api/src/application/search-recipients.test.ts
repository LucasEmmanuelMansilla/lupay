import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestWallet, type Person, type TestWallet } from '../test-support.ts';

let wallet: TestWallet;
let ana: Person;
let known: Person;
let stranger: Person;
beforeAll(async () => {
  wallet = await createTestWallet();
  ana = await wallet.createPerson({ balanceMinor: 100n });
  known = await wallet.createPerson();
  stranger = await wallet.createPerson();
  await wallet.send(ana, known, 1n);
});
afterAll(() => wallet.connection.close());

const search = async (query: string) => {
  const result = await wallet.queries.searchRecipients(ana.actor, { query });
  return result.ok
    ? result.value.map(({ account, isNew }) => ({ id: account.id, isNew }))
    : result.error.code;
};

it('finds by name only among the people who already got money from this account', async () => {
  const contact = [{ id: known.accountId, isNew: false }];
  expect(await search(known.name)).toEqual(contact);
  expect(await search('PERSÓNA')).toEqual(contact); // Neither accents nor capitals matter.
  expect(await search(known.name.slice(0, 4))).toEqual(contact);
  expect(await search(stranger.name)).toEqual([]);
});

it('finds anyone by their exact alias or CVU', async () => {
  const found = [{ id: stranger.accountId, isNew: true }];
  expect(await search(stranger.alias)).toEqual(found);
  const account = await wallet.queries.getAccountData(stranger.actor);
  expect(await search((account.ok && account.value.identifier?.value) || '')).toEqual(found);
  const almost = await search(`${stranger.alias}0`);
  expect(almost).toEqual([]);
});

it('says when the account is their own or the alias stopped working', async () => {
  expect(await search(ana.alias)).toBe('ACCOUNT_IS_OWN');
  await wallet.commands.changeAlias(stranger.actor, { alias: 'otro.alias.nuevo' });
  expect(await search(stranger.alias)).toBe('ALIAS_NOT_ACTIVE');
});
