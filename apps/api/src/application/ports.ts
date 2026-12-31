import type {
  AccountIdentifier,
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
  RestrictionScope,
  Result,
  TransferNote,
} from '@lupay/domain';

/** Who acts, taken from the authenticated session and never from the model (INV-7). */
export type Actor = { readonly userId: string; readonly channel: 'app' | 'agent' };

export type Identifier = Pick<AccountIdentifier, 'kind' | 'value'>;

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
  readonly identifier: Identifier | null;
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
    | 'identifier_change'
    | 'restriction'
    | 'restriction_lift'
    | 'pin_change'
    | 'device_registration';
  /** Null only for the PIN and the phone of the superuser, who has no account. */
  readonly accountId: string | null;
  readonly previousValue: Readonly<Record<string, string>> | null;
  readonly newValue: Readonly<Record<string, string>>;
};

/** A row of the audit, with the names of who did it and of who it was done to. */
export type AuditEntry = AuditRecord & {
  readonly id: bigint;
  readonly actorName: string | null;
  readonly targetName: string | null;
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

/** Who the superuser acts on, and why. The name is part of what they confirm. */
type AdminTarget = {
  readonly targetUserId: string;
  readonly targetAccountId: string;
  readonly targetName: string;
  readonly reason: string;
};

export type AdminOperationContent = AdminTarget &
  (
    | {
        readonly kind: 'balance_adjustment';
        /** Negative to remove. What is applied depends on the balance when it is confirmed. */
        readonly requestedMinor: string;
      }
    | {
        readonly kind: 'admin_alias_change';
        readonly currentAlias: string;
        readonly nextAlias: string;
      }
    | {
        readonly kind: 'identifier_change';
        /** Empty when the account has none. */
        readonly currentIdentifier: string;
        readonly nextIdentifier: string;
      }
    | {
        readonly kind: 'restriction';
        readonly scope: RestrictionScope;
        /** In ISO format. Empty when it has no end. */
        readonly expiresAt: string;
      }
    | {
        readonly kind: 'restriction_lift';
        readonly restrictionId: string;
        readonly scope: RestrictionScope;
      }
  );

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
  | { readonly kind: 'alias_change'; readonly currentAlias: string; readonly nextAlias: string }
  | AdminOperationContent;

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

/** What the chip of a phone says about it and about the app that asks. */
export type PhoneAttestation = {
  readonly challenge: string;
  readonly certificates: readonly string[];
};

export type PhoneTrust = {
  /** What the next attestation of this person has to include. */
  challengeFor(userId: string): string;
  /** Whether it is our app on a phone with its original system. */
  isGenuine(userId: string, attestation: PhoneAttestation | null): Promise<boolean>;
};

export type DomainEvent = {
  readonly id: bigint;
  readonly type:
    | 'alias_changed'
    | 'identifier_changed'
    | 'balance_adjusted'
    | 'restriction_added'
    | 'restriction_lifted';
  readonly accountId: string;
  /** When it was not the owner of the account, the owner gets a notice. */
  readonly causedBy: string | null;
  /** The transaction or the restriction it is about. */
  readonly subjectId: string | null;
};

/** What changed in the account of a person, with what they may know about it. */
export type AccountNews =
  | { readonly type: 'alias_changed'; readonly alias: string }
  | { readonly type: 'identifier_changed'; readonly identifier: Identifier }
  | { readonly type: 'balance_adjusted'; readonly amount: Money }
  | {
      readonly type: 'restriction_added';
      readonly scope: RestrictionScope;
      readonly expiresAt: Instant | null;
    }
  | { readonly type: 'restriction_lifted'; readonly scope: RestrictionScope };

/** What an open session of the affected person receives. */
export type Notification = { readonly userId: string; readonly news: AccountNews };

export type Store = {
  readonly accounts: {
    ofUser(userId: string): Promise<Account | null>;
    byId(id: string): Promise<Account | null>;
    /** Always locks in ascending id order, whatever the order received, to avoid deadlocks. */
    lock(ids: readonly string[]): Promise<void>;
    findByAlias(alias: string): Promise<{ accountId: string; isActive: boolean } | null>;
    findByIdentifier(value: string): Promise<{ accountId: string; isActive: boolean } | null>;
    /** The ones of people, by name. Without words, everyone. */
    people(page: {
      /** Each one must start some word of the name. In lowercase and without accents. */
      readonly words: readonly string[];
      /** The user of the last account of the previous page. */
      readonly after: string | null;
      readonly limit: number;
    }): Promise<readonly Account[]>;
  };
  readonly users: { roleOf(userId: string): Promise<'user' | 'superuser' | null> };
  readonly sessions: { closeAll(userId: string): Promise<void> };
  readonly identifiers: {
    /** Retires the current one forever. False when someone already had the next one. */
    replace(change: {
      readonly accountId: string;
      readonly next: Identifier;
      readonly at: Instant;
    }): Promise<boolean>;
  };
  readonly aliases: {
    /** Only the ones that person made: the changes of the superuser do not use up their limit. */
    changesBy(accountId: string, userId: string): Promise<readonly Instant[]>;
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
  readonly restrictions: {
    ofUser(userId: string): Promise<readonly Restriction[]>;
    add(userId: string, restriction: Restriction): Promise<void>;
    /** Saves that it was lifted. */
    lift(restriction: Restriction): Promise<void>;
  };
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
    /** The ones that were waiting to send money to an alias, CVU or CBU that is no longer theirs. */
    supersedePendingTo(
      accountId: string,
      current: { readonly alias: string | null; readonly identifier: string | null },
    ): Promise<void>;
    /** The ones that were waiting and need something that was blocked. */
    cancelBlocked(ownerId: string, scope: RestrictionScope): Promise<void>;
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
    addSystemMessage(userId: string, content: unknown, at: Instant): Promise<void>;
  };
  readonly agentUsage: {
    add(userId: string, date: CalendarDate, usage: AgentUsage): Promise<void>;
    /** In micros of a dollar. */
    costOn(
      date: CalendarDate,
      userId: string,
    ): Promise<{ readonly own: bigint; readonly everyone: bigint }>;
  };
  /** Append last: it serializes every writer until the transaction ends. */
  readonly audit: {
    append(record: AuditRecord): Promise<void>;
    /** From the newest to the oldest. */
    list(page: {
      /** Null for everyone. */
      readonly accountId: string | null;
      readonly before: bigint | null;
      readonly limit: number;
    }): Promise<readonly AuditEntry[]>;
  };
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
  /** For new account numbers. */
  readonly randomDigits: (length: number) => string;
  /** The same for the same data, whatever the order of its fields. */
  readonly fingerprint: (content: OperationContent) => string;
  /** For reads. */
  readonly store: Store;
  /** Commits only if the work succeeds; an error result undoes every write. */
  readonly atomically: <T>(
    work: (store: Store) => Promise<Result<T, DomainError>>,
  ) => Promise<Result<T, DomainError>>;
};
