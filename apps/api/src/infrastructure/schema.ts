import {
  bigint,
  boolean,
  date,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// Mirrors migrations/*.sql, which own constraints, indexes and triggers. A test compares both.

const instant = (name: string) => timestamp(name, { withTimezone: true });
const serialId = () => bigint('id', { mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity();
const wholeNumber = (name: string) => bigint(name, { mode: 'bigint' });

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  emailVerified: boolean('email_verified').notNull(),
  image: text('image'),
  role: text('role', { enum: ['user', 'superuser'] }).notNull(),
  createdAt: instant('created_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
});

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  token: text('token').notNull(),
  userId: text('user_id').notNull(),
  expiresAt: instant('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: instant('created_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
});

export const credentials = pgTable('credentials', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: instant('access_token_expires_at'),
  refreshTokenExpiresAt: instant('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: instant('created_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
});

export const verifications = pgTable('verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: instant('expires_at').notNull(),
  createdAt: instant('created_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
});

/** Of passwords, and also of PINs: `email_hash` is the hash of whatever is being guessed. */
export const signInAttempts = pgTable('sign_in_attempts', {
  emailHash: text('email_hash').primaryKey(),
  failures: integer('failures').notNull(),
  lastAttemptAt: instant('last_attempt_at').notNull(),
  blockedUntil: instant('blocked_until'),
});

export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['user', 'external', 'biller', 'system'] }).notNull(),
  userId: text('user_id'),
  holderName: text('holder_name').notNull(),
  taxId: text('tax_id').notNull(),
  entityName: text('entity_name').notNull(),
  accountType: text('account_type').notNull(),
  accountNumber: text('account_number').notNull(),
  brand: text('brand'),
  createdAt: instant('created_at').notNull(),
});

export const accountIdentifiers = pgTable('account_identifiers', {
  value: text('value').primaryKey(),
  kind: text('kind', { enum: ['cvu', 'cbu'] }).notNull(),
  accountId: text('account_id').notNull(),
  assignedAt: instant('assigned_at').notNull(),
  retiredAt: instant('retired_at'),
});

export const accountAliases = pgTable('account_aliases', {
  value: text('value').primaryKey(),
  accountId: text('account_id').notNull(),
  isActive: boolean('is_active').notNull(),
});

export const aliasChanges = pgTable('alias_changes', {
  id: serialId(),
  accountId: text('account_id').notNull(),
  previousAlias: text('previous_alias').notNull(),
  newAlias: text('new_alias').notNull(),
  changedBy: text('changed_by').notNull(),
  changedAt: instant('changed_at').notNull(),
});

export const ledgerTransactions = pgTable('ledger_transactions', {
  id: text('id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull(),
  kind: text('kind', { enum: ['transfer', 'bill_payment', 'adjustment', 'reversal'] }).notNull(),
  note: text('note').notNull(),
  reverses: text('reverses'),
  occurredAt: instant('occurred_at').notNull(),
});

export const ledgerEntries = pgTable('ledger_entries', {
  id: serialId(),
  transactionId: text('transaction_id').notNull(),
  accountId: text('account_id').notNull(),
  amountMinor: wholeNumber('amount_minor').notNull(),
  holderName: text('holder_name').notNull(),
  alias: text('alias'),
  identifier: text('identifier'),
});

export const bills = pgTable('bills', {
  id: text('id').primaryKey(),
  billerAccountId: text('biller_account_id').notNull(),
  accountId: text('account_id').notNull(),
  service: text('service', {
    enum: ['electricity', 'gas', 'water', 'internet', 'phone', 'taxes'],
  }).notNull(),
  period: text('period').notNull(),
  amountMinor: wholeNumber('amount_minor').notNull(),
  dueOn: date('due_on', { mode: 'string' }).notNull(),
  lateAmountMinor: wholeNumber('late_amount_minor').notNull(),
  secondDueOn: date('second_due_on', { mode: 'string' }).notNull(),
  paidTransactionId: text('paid_transaction_id'),
  paidAmountMinor: wholeNumber('paid_amount_minor'),
});

export const restrictions = pgTable('restrictions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  scope: text('scope', {
    enum: ['transfers', 'bill_payments', 'alias_change', 'login', 'all'],
  }).notNull(),
  reason: text('reason').notNull(),
  authorId: text('author_id').notNull(),
  createdAt: instant('created_at').notNull(),
  expiresAt: instant('expires_at'),
  liftedBy: text('lifted_by'),
  liftedAt: instant('lifted_at'),
});

export const contacts = pgTable(
  'contacts',
  {
    ownerAccountId: text('owner_account_id').notNull(),
    contactAccountId: text('contact_account_id').notNull(),
    knownAlias: text('known_alias').notNull(),
    transferCount: integer('transfer_count').notNull(),
    lastTransferAt: instant('last_transfer_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.ownerAccountId, table.contactAccountId] })],
);

export const intents = pgTable('intents', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  capability: text('capability', {
    enum: ['transfers', 'bill_payments', 'alias_change', 'login'],
  }),
  targetAccountId: text('target_account_id'),
  content: jsonb('content').notNull(),
  contentHash: text('content_hash').notNull(),
  status: text('status', {
    enum: [
      'drafted',
      'awaiting_confirmation',
      'confirmed',
      'settled',
      'failed',
      'expired',
      'cancelled',
      'superseded',
    ],
  }).notNull(),
  createdAt: instant('created_at').notNull(),
  expiresAt: instant('expires_at'),
  subject: text('subject').notNull(),
  conversationId: text('conversation_id').notNull(),
  nonce: text('nonce').notNull(),
  outcomeMessageId: wholeNumber('outcome_message_id'),
});

export const pins = pgTable('pins', {
  userId: text('user_id').primaryKey(),
  hash: text('hash').notNull(),
  changedAt: instant('changed_at').notNull(),
});

export const devices = pgTable('devices', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  createdAt: instant('created_at').notNull(),
  revokedAt: instant('revoked_at'),
});

export const conversations = pgTable('conversations', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  createdAt: instant('created_at').notNull(),
});

export const messages = pgTable('messages', {
  id: serialId(),
  conversationId: text('conversation_id').notNull(),
  role: text('role', { enum: ['user', 'assistant', 'system'] }).notNull(),
  content: jsonb('content').notNull(),
  createdAt: instant('created_at').notNull(),
});

export const agentUsage = pgTable(
  'agent_usage',
  {
    userId: text('user_id').notNull(),
    usedOn: date('used_on', { mode: 'string' }).notNull(),
    turns: integer('turns').notNull(),
    inputTokens: wholeNumber('input_tokens').notNull(),
    cachedInputTokens: wholeNumber('cached_input_tokens').notNull(),
    outputTokens: wholeNumber('output_tokens').notNull(),
    costMicros: wholeNumber('cost_micros').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.usedOn] })],
);

export const auditLog = pgTable('audit_log', {
  id: serialId(),
  occurredAt: instant('occurred_at').notNull(),
  actorUserId: text('actor_user_id'),
  channel: text('channel', { enum: ['app', 'agent', 'system'] }).notNull(),
  action: text('action', {
    enum: [
      'alias_change',
      'transfer',
      'bill_payment',
      'balance_adjustment',
      'identifier_change',
      'restriction',
      'restriction_lift',
      'pin_change',
      'device_registration',
    ],
  }).notNull(),
  accountId: text('account_id'),
  previousValue: jsonb('previous_value').$type<Readonly<Record<string, string>>>(),
  newValue: jsonb('new_value').$type<Readonly<Record<string, string>>>().notNull(),
  previousHash: text('previous_hash').notNull(),
  hash: text('hash').notNull(),
});

export const outbox = pgTable('outbox', {
  id: serialId(),
  type: text('type', {
    enum: [
      'alias_changed',
      'identifier_changed',
      'balance_adjusted',
      'restriction_added',
      'restriction_lifted',
    ],
  }).notNull(),
  accountId: text('account_id').notNull(),
  createdAt: instant('created_at').notNull(),
  nextAttemptAt: instant('next_attempt_at').notNull(),
  attempts: integer('attempts').notNull(),
  processedAt: instant('processed_at'),
  causedBy: text('caused_by'),
  subjectId: text('subject_id'),
});
