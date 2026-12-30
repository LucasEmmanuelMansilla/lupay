import type {
  Bill,
  CalendarDate,
  DomainError,
  Instant,
  LedgerTransaction,
  Money,
  Restriction,
  Result,
  TransferNote,
} from '@lupay/domain';

/** Who acts, taken from the authenticated session and never from the model (INV-7). */
export type Actor = { readonly userId: string; readonly channel: 'app' | 'agent' };

export type Account = {
  readonly id: string;
  readonly kind: 'user' | 'external' | 'biller' | 'system';
  readonly userId: string | null;
  readonly holderName: string;
  readonly taxId: string;
  readonly entityName: string;
  readonly accountType: string;
  readonly accountNumber: string;
  /** Name of its logo inside the app. Only companies have one. */
  readonly brand: string | null;
  readonly alias: string | null;
  /** Null while the account keeps its first alias. */
  readonly aliasChangedAt: Instant | null;
  readonly identifier: { readonly kind: 'cvu' | 'cbu'; readonly value: string } | null;
};

export type Movement = {
  /** Position in the account history, used to ask for the next page. */
  readonly cursor: bigint;
  readonly transactionId: string;
  readonly kind: LedgerTransaction['kind'];
  /** Negative when the money left the account. */
  readonly amount: Money;
  readonly note: string;
  readonly occurredAt: Instant;
  /** As it was when the money moved. Null for LuPay's own internal accounts. */
  readonly counterparty: {
    readonly holderName: string;
    readonly alias: string | null;
    readonly identifier: string | null;
    /** The current one, not the one of that moment: it only helps to recognize the company. */
    readonly brand: string | null;
  } | null;
};

export type AccountBill = {
  readonly bill: Bill;
  readonly billerAccountId: string;
  readonly billerName: string;
  readonly billerBrand: string | null;
  readonly service: 'electricity' | 'gas' | 'water' | 'internet' | 'phone' | 'taxes';
};

export type Contact = {
  readonly account: Account;
  /** The alias used in the last transfer to this person. */
  readonly knownAlias: string;
  readonly transferCount: number;
  readonly lastTransferAt: Instant;
};

export type AuditRecord = {
  readonly occurredAt: Instant;
  readonly actorUserId: string | null;
  readonly channel: Actor['channel'] | 'system';
  readonly action: 'alias_change' | 'transfer' | 'bill_payment' | 'balance_adjustment';
  readonly accountId: string;
  readonly previousValue: Readonly<Record<string, string>> | null;
  readonly newValue: Readonly<Record<string, string>>;
};

/** One row of a conversation. The content belongs to whoever wrote it: here it is opaque. */
export type StoredMessage = {
  readonly id: bigint;
  readonly role: 'user' | 'assistant' | 'system';
  readonly content: unknown;
  readonly createdAt: Instant;
};

/** What the agent consumed. One dollar is 1,000,000 micros. */
export type AgentUsage = {
  readonly inputTokens: bigint;
  /** The part of the input that was read from the cache of the provider. */
  readonly cachedInputTokens: bigint;
  readonly outputTokens: bigint;
  readonly costMicros: bigint;
};

export type DomainEvent = {
  readonly id: bigint;
  readonly type: 'alias_changed';
  readonly accountId: string;
};

/** What an open session of the affected person receives. */
export type Notification = {
  readonly userId: string;
  readonly event: { readonly type: 'alias_changed'; readonly alias: string };
};

export type Store = {
  readonly accounts: {
    ofUser(userId: string): Promise<Account | null>;
    byId(id: string): Promise<Account | null>;
    /** Always locks in ascending id order, whatever the order received, to avoid deadlocks. */
    lock(ids: readonly string[]): Promise<void>;
    findByAlias(alias: string): Promise<{ accountId: string; isActive: boolean } | null>;
    findByIdentifier(value: string): Promise<{ accountId: string; isActive: boolean } | null>;
  };
  readonly aliases: {
    changesOf(accountId: string): Promise<readonly Instant[]>;
    /** Takes the alias if nobody had it. Returns who owns it, which may be someone else. */
    reserve(alias: string, accountId: string): Promise<string>;
    replace(change: {
      readonly accountId: string;
      readonly previous: string;
      readonly next: string;
      readonly changedBy: string;
      readonly changedAt: Instant;
    }): Promise<void>;
  };
  readonly ledger: {
    balanceOf(accountId: string): Promise<Money>;
    /** Transfers only: bill payments do not count toward the daily limit. */
    transferredOn(accountId: string, date: CalendarDate): Promise<Money>;
    findByKey(
      idempotencyKey: string,
    ): Promise<{ transaction: LedgerTransaction; note: string } | null>;
    append(transaction: LedgerTransaction, note: TransferNote): Promise<void>;
    movements(
      accountId: string,
      page: { readonly before: bigint | null; readonly limit: number },
    ): Promise<readonly Movement[]>;
    movement(accountId: string, transactionId: string): Promise<Movement | null>;
  };
  readonly bills: {
    ofAccount(accountId: string): Promise<readonly AccountBill[]>;
    lock(billId: string, accountId: string): Promise<AccountBill | null>;
    markPaid(bill: Bill): Promise<void>;
  };
  readonly contacts: {
    ofAccount(accountId: string): Promise<readonly Contact[]>;
    recordTransfer(transfer: {
      readonly ownerAccountId: string;
      readonly contactAccountId: string;
      readonly alias: string;
      readonly at: Instant;
    }): Promise<void>;
  };
  readonly restrictions: { ofUser(userId: string): Promise<readonly Restriction[]> };
  readonly intents: { supersedePendingTo(accountId: string): Promise<void> };
  readonly conversations: {
    create(conversation: {
      readonly id: string;
      readonly userId: string;
      readonly at: Instant;
    }): Promise<void>;
    latestOf(userId: string): Promise<string | null>;
    ownerOf(id: string): Promise<string | null>;
    messagesOf(id: string): Promise<readonly StoredMessage[]>;
    append(id: string, message: Omit<StoredMessage, 'id'>): Promise<bigint>;
    addSystemMessage(
      userId: string,
      content: Readonly<Record<string, string>>,
      at: Instant,
    ): Promise<void>;
  };
  readonly agentUsage: {
    add(userId: string, date: CalendarDate, usage: AgentUsage): Promise<void>;
    /** In micros of a dollar. */
    costOn(
      date: CalendarDate,
      userId: string,
    ): Promise<{ readonly own: bigint; readonly everyone: bigint }>;
  };
  /** Call it last: it serializes every writer until the transaction ends. */
  readonly audit: { append(record: AuditRecord): Promise<void> };
  readonly outbox: {
    append(event: Omit<DomainEvent, 'id'>, at: Instant): Promise<void>;
    claimNext(now: Instant): Promise<DomainEvent | null>;
    markProcessed(id: bigint, at: Instant): Promise<void>;
    postpone(id: bigint, now: Instant): Promise<void>;
  };
};

export type Dependencies = {
  readonly now: () => Instant;
  readonly newId: () => string;
  /** For reads. */
  readonly store: Store;
  /** Commits only if the work succeeds; an error result undoes every write. */
  readonly atomically: <T>(
    work: (store: Store) => Promise<Result<T, DomainError>>,
  ) => Promise<Result<T, DomainError>>;
};
