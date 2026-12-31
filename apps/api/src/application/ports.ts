import type {
  Bill,
  CalendarDate,
  DomainError,
  Instant,
  Intent,
  IntentStatus,
  LedgerTransaction,
  Money,
  Pin,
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
  readonly action:
    | 'alias_change'
    | 'transfer'
    | 'bill_payment'
    | 'balance_adjustment'
    | 'pin_change'
    | 'device_registration';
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

/** What an intent will do, and nothing else: its fingerprint is what the person confirms. */
export type OperationContent =
  | {
      readonly kind: 'transfer';
      readonly toAccountId: string;
      readonly toHolderName: string;
      readonly toAlias: string;
      /** Empty when the account has none. */
      readonly toIdentifier: string;
      readonly amountMinor: string;
      readonly note: string;
    }
  | {
      readonly kind: 'bill_payment';
      readonly billId: string;
      readonly billerAccountId: string;
      readonly amountMinor: string;
    }
  | { readonly kind: 'alias_change'; readonly currentAlias: string; readonly nextAlias: string };

export type StoredIntent = {
  readonly intent: Intent;
  readonly content: OperationContent;
  readonly subject: string;
  readonly targetAccountId: string | null;
  readonly conversationId: string;
  readonly nonce: string;
  readonly createdAt: Instant;
  /** The message that told how it ended. */
  readonly outcomeMessageId: bigint | null;
};

/** The exact thing a phone signs, or a PIN approves. */
export type Confirmation = {
  readonly intentId: string;
  readonly contentHash: string;
  readonly nonce: string;
};

/**
 * What proves who is there. Every attempt counts before it is checked, so that trying many at the
 * same time does not help.
 */
export type Security = {
  checkPassword(userId: string, password: string): Promise<Result<void, DomainError>>;
  hashPin(pin: Pin): Promise<string>;
  checkPin(userId: string, pin: string, hash: string): Promise<Result<void, DomainError>>;
  /** For whoever just proved with the password that they are the owner. */
  forgetPinAttempts(userId: string): Promise<void>;
  secretOf(deviceId: string): string;
  isSignedBy(deviceId: string, confirmation: Confirmation, signature: string): boolean;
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
  readonly intents: {
    add(intent: StoredIntent): Promise<void>;
    /** Only among the ones of that person. */
    find(id: string, ownerId: string): Promise<StoredIntent | null>;
    /** The same, and nobody else can change it until the transaction ends. */
    lock(id: string, ownerId: string): Promise<StoredIntent | null>;
    ofConversation(conversationId: string): Promise<readonly StoredIntent[]>;
    close(id: string, status: IntentStatus, outcomeMessageId: bigint | null): Promise<void>;
    /** The ones that were waiting about the same, or that the new one says it replaces. */
    supersedeOwn(replaced: {
      readonly ownerId: string;
      readonly subject: string;
      readonly intentId: string | null;
      readonly at: Instant;
    }): Promise<void>;
    /** The ones that were waiting to send money to an alias this account no longer has. */
    supersedePendingTo(accountId: string, currentAlias: string | null): Promise<void>;
  };
  readonly pins: {
    hashOf(userId: string): Promise<string | null>;
    /** The same, and nobody changes it until the transaction ends. */
    lockHash(userId: string): Promise<string | null>;
    save(userId: string, hash: string, at: Instant): Promise<void>;
  };
  readonly devices: {
    isActive(id: string, userId: string): Promise<boolean>;
    /** A person has one at a time. */
    add(device: {
      readonly id: string;
      readonly userId: string;
      readonly at: Instant;
    }): Promise<void>;
    revokeAll(userId: string, at: Instant): Promise<void>;
  };
  readonly conversations: {
    create(conversation: {
      readonly id: string;
      readonly userId: string;
      readonly at: Instant;
    }): Promise<void>;
    latestOf(userId: string): Promise<string | null>;
    ownerOf(id: string): Promise<string | null>;
    messagesOf(id: string): Promise<readonly StoredMessage[]>;
    messageOf(id: bigint): Promise<StoredMessage | null>;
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
  /** Impossible to guess: it also serves as a nonce. */
  readonly newId: () => string;
  /** The same for the same data, whatever the order of its fields. */
  readonly fingerprint: (content: OperationContent) => string;
  /** For reads. */
  readonly store: Store;
  /** Commits only if the work succeeds; an error result undoes every write. */
  readonly atomically: <T>(
    work: (store: Store) => Promise<Result<T, DomainError>>,
  ) => Promise<Result<T, DomainError>>;
};
