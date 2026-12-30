-- The logo of a company, by name. The app ships the drawings, so this is never an address.
ALTER TABLE accounts ADD COLUMN brand text CHECK (brand ~ '^[a-z0-9-]{1,40}$');

-- What the agent spent, by person and day in Argentina. One dollar is 1,000,000 micros.
CREATE TABLE agent_usage (
  user_id text NOT NULL REFERENCES users (id),
  used_on date NOT NULL,
  turns integer NOT NULL,
  input_tokens bigint NOT NULL,
  cached_input_tokens bigint NOT NULL,
  output_tokens bigint NOT NULL,
  cost_micros bigint NOT NULL,
  PRIMARY KEY (user_id, used_on)
);
CREATE INDEX agent_usage_used_on ON agent_usage (used_on) INCLUDE (cost_micros);
