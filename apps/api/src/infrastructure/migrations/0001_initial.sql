-- Identity. Columns required by better-auth.
CREATE TABLE users (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  email_verified boolean NOT NULL,
  image text,
  role text NOT NULL CHECK (role IN ('user', 'superuser')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE sessions (
  id text PRIMARY KEY,
  token text NOT NULL UNIQUE,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE credentials (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (provider_id, account_id)
);
CREATE INDEX credentials_user_id ON credentials (user_id);

CREATE TABLE verifications (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX verifications_identifier ON verifications (identifier);

CREATE TABLE sign_in_attempts (
  email_hash text PRIMARY KEY,
  failures integer NOT NULL CHECK (failures >= 0),
  last_attempt_at timestamptz NOT NULL,
  blocked_until timestamptz
);

-- Accounts. Everything else points to accounts.id, never to an alias or identifier (INV-13).
CREATE TABLE accounts (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('user', 'external', 'biller', 'system')),
  user_id text UNIQUE REFERENCES users (id),
  holder_name text NOT NULL,
  tax_id text NOT NULL,
  entity_name text NOT NULL,
  account_type text NOT NULL,
  account_number text NOT NULL,
  created_at timestamptz NOT NULL,
  CHECK ((kind = 'user') = (user_id IS NOT NULL)),
  CHECK ((kind = 'system') = (id LIKE 'system:%'))
);

-- The primary key keeps a retired identifier from ever being assigned again.
CREATE TABLE account_identifiers (
  value text PRIMARY KEY CHECK (value ~ '^[0-9]{22}$'),
  kind text NOT NULL CHECK (kind IN ('cvu', 'cbu')),
  account_id text NOT NULL REFERENCES accounts (id),
  assigned_at timestamptz NOT NULL,
  retired_at timestamptz
);
CREATE UNIQUE INDEX account_identifiers_active ON account_identifiers (account_id)
  WHERE retired_at IS NULL;

-- The primary key ties an alias to its first owner, even after it is replaced.
CREATE TABLE account_aliases (
  value text PRIMARY KEY CHECK (value ~ '^[a-z0-9.-]{6,20}$'),
  account_id text NOT NULL REFERENCES accounts (id),
  is_active boolean NOT NULL
);
CREATE UNIQUE INDEX account_aliases_active ON account_aliases (account_id) WHERE is_active;

CREATE TABLE alias_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts (id),
  previous_alias text NOT NULL,
  new_alias text NOT NULL REFERENCES account_aliases (value),
  changed_by text NOT NULL REFERENCES users (id),
  changed_at timestamptz NOT NULL
);
CREATE INDEX alias_changes_account_id ON alias_changes (account_id, changed_at);

-- Ledger.
CREATE TABLE ledger_transactions (
  id text PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('transfer', 'bill_payment', 'adjustment', 'reversal')),
  note text NOT NULL,
  reverses text UNIQUE REFERENCES ledger_transactions (id),
  occurred_at timestamptz NOT NULL,
  CHECK ((kind = 'reversal') = (reverses IS NOT NULL))
);

-- Name, alias and identifier are copies: history does not change when the account does.
CREATE TABLE ledger_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_id text NOT NULL REFERENCES ledger_transactions (id),
  account_id text NOT NULL REFERENCES accounts (id),
  amount_minor bigint NOT NULL CHECK (amount_minor <> 0),
  holder_name text NOT NULL,
  alias text,
  identifier text,
  UNIQUE (transaction_id, account_id)
);
CREATE INDEX ledger_entries_account_id ON ledger_entries (account_id, id) INCLUDE (amount_minor);

-- Second line of defense for INV-2 and INV-4: checked when the transaction commits.
CREATE FUNCTION check_ledger_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT count(*) < 2 OR sum(amount_minor) <> 0
      FROM ledger_entries WHERE transaction_id = NEW.transaction_id) THEN
    RAISE EXCEPTION 'ledger transaction % is not balanced', NEW.transaction_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.amount_minor < 0 AND NEW.account_id NOT LIKE 'system:%'
     AND (SELECT sum(amount_minor) < 0 FROM ledger_entries WHERE account_id = NEW.account_id) THEN
    RAISE EXCEPTION 'account % would become negative', NEW.account_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_entries_check AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_ledger_entry();

-- Bills.
CREATE TABLE bills (
  id text PRIMARY KEY,
  biller_account_id text NOT NULL REFERENCES accounts (id),
  account_id text NOT NULL REFERENCES accounts (id),
  service text NOT NULL
    CHECK (service IN ('electricity', 'gas', 'water', 'internet', 'phone', 'taxes')),
  period text NOT NULL,
  amount_minor bigint NOT NULL,
  due_on date NOT NULL,
  late_amount_minor bigint NOT NULL,
  second_due_on date NOT NULL,
  paid_transaction_id text UNIQUE REFERENCES ledger_transactions (id),
  paid_amount_minor bigint,
  UNIQUE (biller_account_id, account_id, period),
  CHECK ((paid_transaction_id IS NULL) = (paid_amount_minor IS NULL))
);
CREATE INDEX bills_account_id ON bills (account_id);

-- Controls.
CREATE TABLE restrictions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id),
  scope text NOT NULL CHECK (scope IN ('transfers', 'bill_payments', 'alias_change', 'login', 'all')),
  reason text NOT NULL,
  author_id text NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL,
  expires_at timestamptz,
  lifted_by text REFERENCES users (id),
  lifted_at timestamptz,
  CHECK ((lifted_by IS NULL) = (lifted_at IS NULL))
);
CREATE INDEX restrictions_user_id ON restrictions (user_id);

CREATE TABLE contacts (
  owner_account_id text NOT NULL REFERENCES accounts (id),
  contact_account_id text NOT NULL REFERENCES accounts (id),
  known_alias text NOT NULL,
  transfer_count integer NOT NULL,
  last_transfer_at timestamptz NOT NULL,
  PRIMARY KEY (owner_account_id, contact_account_id)
);

-- Agent.
CREATE TABLE intents (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users (id),
  capability text,
  target_account_id text REFERENCES accounts (id),
  content jsonb NOT NULL,
  content_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('drafted', 'awaiting_confirmation', 'confirmed', 'settled',
    'failed', 'expired', 'cancelled', 'superseded')),
  created_at timestamptz NOT NULL,
  expires_at timestamptz
);
CREATE INDEX intents_pending ON intents (target_account_id) WHERE status = 'awaiting_confirmation';

CREATE TABLE conversations (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL
);
CREATE INDEX conversations_user_id ON conversations (user_id);

CREATE TABLE messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id text NOT NULL REFERENCES conversations (id),
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content jsonb NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX messages_conversation_id ON messages (conversation_id, id);

-- Traceability.
CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL,
  actor_user_id text REFERENCES users (id),
  channel text NOT NULL CHECK (channel IN ('app', 'agent', 'system')),
  action text NOT NULL,
  account_id text NOT NULL REFERENCES accounts (id),
  previous_value jsonb,
  new_value jsonb NOT NULL,
  previous_hash text NOT NULL,
  hash text NOT NULL UNIQUE
);
CREATE INDEX audit_log_account_id ON audit_log (account_id, id);

CREATE TABLE outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type text NOT NULL,
  account_id text NOT NULL REFERENCES accounts (id),
  created_at timestamptz NOT NULL,
  next_attempt_at timestamptz NOT NULL,
  attempts integer NOT NULL,
  processed_at timestamptz
);
CREATE INDEX outbox_pending ON outbox (next_attempt_at, id) WHERE processed_at IS NULL;

-- Append-only tables (INV-2, INV-12).
CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;
CREATE TRIGGER ledger_transactions_append_only BEFORE UPDATE OR DELETE OR TRUNCATE
  ON ledger_transactions FOR EACH STATEMENT EXECUTE FUNCTION reject_change();
CREATE TRIGGER ledger_entries_append_only BEFORE UPDATE OR DELETE OR TRUNCATE
  ON ledger_entries FOR EACH STATEMENT EXECUTE FUNCTION reject_change();
CREATE TRIGGER alias_changes_append_only BEFORE UPDATE OR DELETE OR TRUNCATE
  ON alias_changes FOR EACH STATEMENT EXECUTE FUNCTION reject_change();
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE OR TRUNCATE
  ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION reject_change();

INSERT INTO accounts (id, kind, holder_name, tax_id, entity_name, account_type, account_number, created_at)
VALUES ('system:adjustments', 'system', 'Ajustes de LuPay', '', 'LuPay', 'internal', '', now());
