import {
  ADJUSTMENTS_ACCOUNT_ID,
  Alias,
  Cbu,
  Cvu,
  LedgerTransaction,
  Money,
  ok,
  TransferNote,
} from '@lupay/domain';
import { hashPassword } from 'better-auth/crypto';
import type { Dependencies } from '../application/ports.ts';
import type { Database } from '../infrastructure/database.ts';
import {
  accountAliases,
  accountIdentifiers,
  accounts,
  credentials,
  users,
} from '../infrastructure/schema.ts';

const PSP_CODE = '9999';
const BANK = { entity: '999', branch: '0001' };

function orThrow<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) {
    throw new Error(`Invalid seed data: ${result.error.code}`);
  }
  return result.value;
}

export async function createUser(
  db: Database,
  user: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly role: 'user' | 'superuser';
    readonly password: string;
    readonly now: number;
  },
): Promise<void> {
  const { id, name, email, role } = user;
  const at = new Date(user.now);
  await db
    .insert(users)
    .values({ id, name, email, role, emailVerified: true, createdAt: at, updatedAt: at });
  await db.insert(credentials).values({
    id: `credential-${id}`,
    accountId: id,
    providerId: 'credential',
    userId: id,
    password: await hashPassword(user.password),
    createdAt: at,
    updatedAt: at,
  });
}

type NewAccount = {
  readonly id: string;
  readonly holderName: string;
  readonly taxId: string;
  readonly alias: string;
  readonly now: number;
} & (
  | { readonly kind: 'user'; readonly userId: string; readonly customer: string }
  | {
      readonly kind: 'external';
      readonly entityName: string;
      readonly bankAccount: string;
      readonly brand: string | null;
    }
);

export async function openAccount(db: Database, account: NewAccount): Promise<void> {
  const { id, kind, holderName, taxId } = account;
  const at = new Date(account.now);
  const identifier =
    kind === 'user'
      ? orThrow(Cvu.create({ pspCode: PSP_CODE, customer: account.customer }))
      : orThrow(Cbu.create({ ...BANK, account: account.bankAccount }));
  await db.insert(accounts).values({
    id,
    kind,
    userId: kind === 'user' ? account.userId : null,
    holderName,
    taxId,
    entityName: kind === 'user' ? 'LuPay' : account.entityName,
    accountType: kind === 'user' ? 'Cuenta de pago' : 'Caja de ahorro',
    accountNumber: kind === 'user' ? account.customer : account.bankAccount,
    brand: kind === 'user' ? null : account.brand,
    createdAt: at,
  });
  await db
    .insert(accountIdentifiers)
    .values({ value: identifier.value, kind: identifier.kind, accountId: id, assignedAt: at });
  await db.insert(accountAliases).values({
    value: orThrow(Alias.parse(account.alias)).value,
    accountId: id,
    isActive: true,
  });
}

/** Adds money the same way as everything else: a balanced and audited transaction (INV-3). */
export async function fund(
  deps: Dependencies,
  accountId: string,
  amountMinor: bigint,
): Promise<void> {
  const amount = Money.ofMinor(amountMinor);
  const now = deps.now();
  const id = deps.newId();
  const transaction = orThrow(
    LedgerTransaction.create({
      id,
      idempotencyKey: `opening:${accountId}`,
      kind: 'adjustment',
      occurredAt: now,
      entries: [
        { accountId: ADJUSTMENTS_ACCOUNT_ID, amount: amount.negated() },
        { accountId, amount },
      ],
    }),
  );
  const note = orThrow(TransferNote.parse('Saldo inicial'));
  await deps.atomically(async (store) => {
    await store.accounts.lock([accountId, ADJUSTMENTS_ACCOUNT_ID]);
    await store.ledger.append(transaction, note);
    await store.audit.append({
      occurredAt: now,
      actorUserId: null,
      channel: 'system',
      action: 'balance_adjustment',
      accountId,
      previousValue: null,
      newValue: { transactionId: id, amountMinor: amountMinor.toString() },
    });
    return ok(undefined);
  });
}
