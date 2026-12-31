-- Nothing created intents before this migration, so the new columns need no default.
ALTER TABLE intents
  -- What the operation is about. A new one about the same replaces the one that was waiting.
  ADD COLUMN subject text NOT NULL,
  ADD COLUMN conversation_id text NOT NULL REFERENCES conversations (id),
  -- Travels only to the app and is part of what the phone signs.
  ADD COLUMN nonce text NOT NULL UNIQUE,
  -- The message that told how it ended. Repeating the confirmation returns the same one.
  ADD COLUMN outcome_message_id bigint REFERENCES messages (id),
  ADD CONSTRAINT intents_settled_with_outcome
    CHECK (status <> 'settled' OR outcome_message_id IS NOT NULL);
CREATE UNIQUE INDEX intents_one_waiting_per_subject ON intents (owner_id, subject)
  WHERE status = 'awaiting_confirmation';
CREATE INDEX intents_conversation ON intents (conversation_id);

-- The PIN of each person, hashed with Argon2id. The failed attempts are in sign_in_attempts.
CREATE TABLE pins (
  user_id text PRIMARY KEY REFERENCES users (id),
  hash text NOT NULL,
  changed_at timestamptz NOT NULL
);
ALTER TABLE pins ENABLE ROW LEVEL SECURITY;

-- Phones that can sign confirmations. The secret of each one is derived, never stored.
CREATE TABLE devices (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX devices_one_active_per_person ON devices (user_id) WHERE revoked_at IS NULL;
ALTER TABLE devices ENABLE ROW LEVEL SECURITY;
