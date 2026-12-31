import { and, asc, desc, eq, getTableColumns, inArray, isNull, max, sql } from 'drizzle-orm';
import type { Account, Contact, Store } from '../application/ports.ts';
import type { Database } from './database.ts';
import { accountAliases, accountIdentifiers, accounts, aliasChanges, contacts } from './schema.ts';

function selectAccounts(db: Database) {
  const lastChanges = db
    .select({ accountId: aliasChanges.accountId, at: max(aliasChanges.changedAt).as('at') })
    .from(aliasChanges)
    .groupBy(aliasChanges.accountId)
    .as('last_changes');
  return db
    .select({
      ...getTableColumns(accounts),
      alias: accountAliases.value,
      aliasChangedAt: lastChanges.at,
      identifierKind: accountIdentifiers.kind,
      identifierValue: accountIdentifiers.value,
    })
    .from(accounts)
    .leftJoin(
      accountAliases,
      and(eq(accountAliases.accountId, accounts.id), accountAliases.isActive),
    )
    .leftJoin(
      accountIdentifiers,
      and(eq(accountIdentifiers.accountId, accounts.id), isNull(accountIdentifiers.retiredAt)),
    )
    .leftJoin(lastChanges, eq(lastChanges.accountId, accounts.id));
}

type AccountRow = Awaited<ReturnType<typeof selectAccounts>>[number];

function toAccount(row: AccountRow): Account {
  const { identifierKind: kind, identifierValue: value } = row;
  return {
    id: row.id,
    kind: row.kind,
    userId: row.userId,
    holderName: row.holderName,
    taxId: row.taxId,
    entityName: row.entityName,
    accountType: row.accountType,
    accountNumber: row.accountNumber,
    brand: row.brand,
    alias: row.alias,
    aliasChangedAt: row.aliasChangedAt?.getTime() ?? null,
    identifier: kind && value ? { kind, value } : null,
  };
}

export function accountStore(db: Database): Store['accounts'] {
  return {
    async ofUser(userId) {
      const [row] = await selectAccounts(db).where(eq(accounts.userId, userId));
      return row ? toAccount(row) : null;
    },
    async byId(id) {
      const [row] = await selectAccounts(db).where(eq(accounts.id, id));
      return row ? toAccount(row) : null;
    },
    async lock(ids) {
      await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(inArray(accounts.id, [...ids]))
        .orderBy(asc(accounts.id))
        .for('update');
    },
    async findByAlias(alias) {
      const [row] = await db
        .select({ accountId: accountAliases.accountId, isActive: accountAliases.isActive })
        .from(accountAliases)
        .where(eq(accountAliases.value, alias));
      return row ?? null;
    },
    async findByIdentifier(value) {
      const [row] = await db
        .select()
        .from(accountIdentifiers)
        .where(eq(accountIdentifiers.value, value));
      return row ? { accountId: row.accountId, isActive: row.retiredAt === null } : null;
    },
    async people({ words, after, limit }) {
      const plainName = sql`translate(lower(${accounts.holderName}), 'áéíóúüñ', 'aeiouun')`;
      const previous = db
        .select({ holderName: accounts.holderName, userId: accounts.userId })
        .from(accounts)
        .where(eq(accounts.userId, after ?? ''));
      const rows = await selectAccounts(db)
        .where(
          and(
            eq(accounts.kind, 'user'),
            // `strpos` and not a pattern: nothing that is written here has a special meaning.
            ...words.map(
              (word) =>
                sql`strpos(' ' || regexp_replace(${plainName}, '[^a-z0-9]+', ' ', 'g'), ${` ${word}`}) > 0`,
            ),
            after === null
              ? undefined
              : sql`(${accounts.holderName}, ${accounts.userId}) > (${previous})`,
          ),
        )
        .orderBy(asc(accounts.holderName), asc(accounts.userId))
        .limit(limit);
      return rows.map(toAccount);
    },
  };
}

export function identifierStore(db: Database): Store['identifiers'] {
  return {
    async replace({ accountId, next, at }) {
      const instant = new Date(at);
      await db
        .update(accountIdentifiers)
        .set({ retiredAt: instant })
        .where(
          and(eq(accountIdentifiers.accountId, accountId), isNull(accountIdentifiers.retiredAt)),
        );
      const added = await db
        .insert(accountIdentifiers)
        .values({ value: next.value, kind: next.kind, accountId, assignedAt: instant })
        .onConflictDoNothing({ target: accountIdentifiers.value })
        .returning({ value: accountIdentifiers.value });
      return added.length === 1;
    },
  };
}

export function aliasStore(db: Database): Store['aliases'] {
  return {
    async changesBy(accountId, userId) {
      const rows = await db
        .select({ at: aliasChanges.changedAt })
        .from(aliasChanges)
        .where(and(eq(aliasChanges.accountId, accountId), eq(aliasChanges.changedBy, userId)));
      return rows.map(({ at }) => at.getTime());
    },
    async reserve(alias, accountId) {
      // Waits for anyone taking the same alias right now; the next query sees who got it.
      await db
        .insert(accountAliases)
        .values({ value: alias, accountId, isActive: false })
        .onConflictDoNothing();
      const [owner] = await db
        .select({ accountId: accountAliases.accountId })
        .from(accountAliases)
        .where(eq(accountAliases.value, alias));
      if (!owner) {
        throw new Error('A reserved alias must have an owner');
      }
      return owner.accountId;
    },
    async replace({ accountId, previous, next, changedBy, changedAt }) {
      await db
        .update(accountAliases)
        .set({ isActive: false })
        .where(and(eq(accountAliases.accountId, accountId), accountAliases.isActive));
      await db
        .update(accountAliases)
        .set({ isActive: true })
        .where(and(eq(accountAliases.accountId, accountId), eq(accountAliases.value, next)));
      await db.insert(aliasChanges).values({
        accountId,
        previousAlias: previous,
        newAlias: next,
        changedBy,
        changedAt: new Date(changedAt),
      });
    },
  };
}

export function contactStore(db: Database): Store['contacts'] {
  return {
    async ofAccount(accountId) {
      const rows = await db
        .select()
        .from(contacts)
        .where(eq(contacts.ownerAccountId, accountId))
        .orderBy(desc(contacts.transferCount), desc(contacts.lastTransferAt));
      if (rows.length === 0) {
        return [];
      }
      const found = await selectAccounts(db).where(
        inArray(
          accounts.id,
          rows.map((row) => row.contactAccountId),
        ),
      );
      const byId = new Map(found.map((row) => [row.id, toAccount(row)]));
      return rows.flatMap((row): Contact[] => {
        const account = byId.get(row.contactAccountId);
        return account
          ? [
              {
                account,
                knownAlias: row.knownAlias,
                transferCount: row.transferCount,
                lastTransferAt: row.lastTransferAt.getTime(),
              },
            ]
          : [];
      });
    },
    async recordTransfer({ ownerAccountId, contactAccountId, alias, at }) {
      const lastTransferAt = new Date(at);
      await db
        .insert(contacts)
        .values({
          ownerAccountId,
          contactAccountId,
          knownAlias: alias,
          transferCount: 1,
          lastTransferAt,
        })
        .onConflictDoUpdate({
          target: [contacts.ownerAccountId, contacts.contactAccountId],
          set: {
            knownAlias: alias,
            transferCount: sql`${contacts.transferCount} + 1`,
            lastTransferAt,
          },
        });
    },
  };
}
