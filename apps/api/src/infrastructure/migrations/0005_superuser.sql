-- The superuser has no account, but their PIN and their phone leave a trace too.
ALTER TABLE audit_log
  ALTER COLUMN account_id DROP NOT NULL,
  ADD CONSTRAINT audit_log_account_required
    CHECK (account_id IS NOT NULL OR action IN ('pin_change', 'device_registration'));

ALTER TABLE outbox
  -- Who made the change. When it was not the owner of the account, the owner gets a notice.
  ADD COLUMN caused_by text REFERENCES users (id),
  -- The transaction or the restriction the event is about.
  ADD COLUMN subject_id text;

-- The superuser searches people by name, one page at a time.
CREATE INDEX accounts_people ON accounts (holder_name, user_id) WHERE kind = 'user';

-- A CVU or CBU that was replaced never works again.
CREATE FUNCTION reject_identifier_reuse() RETURNS trigger LANGUAGE plpgsql
  SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.retired_at IS NOT NULL OR NEW.retired_at IS NULL
    OR (NEW.value, NEW.kind, NEW.account_id, NEW.assigned_at)
      IS DISTINCT FROM (OLD.value, OLD.kind, OLD.account_id, OLD.assigned_at) THEN
    RAISE EXCEPTION 'an identifier can only be retired, and only once'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER account_identifiers_retire_only BEFORE UPDATE ON account_identifiers
  FOR EACH ROW EXECUTE FUNCTION reject_identifier_reuse();
CREATE TRIGGER account_identifiers_keep BEFORE DELETE OR TRUNCATE ON account_identifiers
  FOR EACH STATEMENT EXECUTE FUNCTION reject_change();
