-- Gori's schema at 1.0.0. New migrations number from 0002; never edit one that has been applied.
-- Portable SQL: it runs unchanged on SQLite, D1 and PostgreSQL. Dates are ISO 8601 text.
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  monthly_call_limit INTEGER
);
-- Tokens are stored as SHA-256 hashes; token_last4 is shown masked so a key can be told apart.
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  scope TEXT,
  expires_at TEXT,
  token_last4 TEXT
);
CREATE INDEX api_keys_workspace ON api_keys(workspace_id);
-- A workspace's saved provider keys, several labelled keys per provider, encrypted.
CREATE TABLE provider_credentials (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  label TEXT NOT NULL,
  key_id TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (workspace_id, provider, label)
);
-- One row per tool call. client is the caller's User-Agent, trimmed and capped: untrusted display text, never auth.
CREATE TABLE executions (
  id TEXT PRIMARY KEY NOT NULL,
  schema_version INTEGER NOT NULL,
  principal TEXT NOT NULL,
  workspace_id TEXT,
  api_key_id TEXT,
  tool_id TEXT NOT NULL,
  outcome TEXT NOT NULL,
  error_code TEXT,
  http_status INTEGER NOT NULL,
  provider_attempts INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'http',
  connection_id TEXT,
  client TEXT
);
CREATE INDEX executions_workspace_started ON executions(workspace_id, started_at);
CREATE INDEX executions_started ON executions(started_at);
CREATE TABLE audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT,
  action TEXT NOT NULL,
  target_id TEXT,
  actor TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX audit_events_workspace_created ON audit_events(workspace_id, created_at);
CREATE INDEX audit_events_created ON audit_events(created_at);
CREATE TABLE workspace_usage (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  used INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, period)
);
CREATE TABLE workspace_rate (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  minute TEXT NOT NULL,
  used INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, provider)
);
-- The platform OAuth app per provider, entered on the dashboard.
CREATE TABLE oauth_providers (
  provider TEXT PRIMARY KEY NOT NULL,
  client_id TEXT NOT NULL,
  key_id TEXT NOT NULL,
  client_secret_ciphertext TEXT NOT NULL,
  scopes TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- OAuth accounts: the workspace's own (user_id '') and its app's end users'. oauth_app and oauth_client_id say which app made it.
CREATE TABLE oauth_connections (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  label TEXT,
  requested_label TEXT,
  account_ref TEXT,
  status TEXT NOT NULL,
  status_reason TEXT,
  scopes TEXT NOT NULL,
  key_id TEXT,
  tokens_ciphertext TEXT,
  access_expires_at TEXT,
  token_version INTEGER NOT NULL DEFAULT 0,
  last_error_code TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  oauth_app TEXT,
  oauth_client_id TEXT,
  approval_signin TEXT NOT NULL DEFAULT 'restricted' CHECK (approval_signin IN ('restricted', 'quick')),
  UNIQUE (workspace_id, user_id, provider, label),
  UNIQUE (workspace_id, user_id, provider, account_ref)
);
CREATE TABLE oauth_states (
  state_hash TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  label TEXT NOT NULL,
  source TEXT NOT NULL,
  key_id TEXT NOT NULL,
  verifier_ciphertext TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  connection_id TEXT,
  oauth_app TEXT,
  oauth_client_id TEXT,
  purpose TEXT,
  approval_id TEXT
);
-- Platform keys per integration, encrypted. Who may use an integration comes from gori.config.js, not from here.
CREATE TABLE integrations (
  provider TEXT PRIMARY KEY NOT NULL,
  key_id TEXT,
  secrets_ciphertext TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- Whether a workspace uses the platform key or its own for an integration.
CREATE TABLE workspace_integrations (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  key_source TEXT NOT NULL CHECK (key_source IN ('platform', 'own')),
  PRIMARY KEY (workspace_id, provider)
);
-- A workspace's own OAuth app per provider, used instead of the platform app for that workspace's connections.
CREATE TABLE workspace_oauth_apps (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  client_id TEXT NOT NULL,
  key_id TEXT NOT NULL,
  client_secret_ciphertext TEXT NOT NULL,
  scopes TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, provider)
);
-- A workspace's own remote MCP servers. Their tools are cached when saved; an API key or OAuth client secret is encrypted.
-- `auth` is checked in code, not here, so later methods need no table rebuild. `oauth` holds the DCR OAuth settings as JSON.
CREATE TABLE custom_mcp_servers (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  auth TEXT NOT NULL,
  header_name TEXT,
  header_prefix TEXT,
  key_id TEXT,
  secret_ciphertext TEXT,
  tools TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  oauth TEXT,
  UNIQUE (workspace_id, slug),
  UNIQUE (workspace_id, name)
);
-- People who sign in to the member dashboard, identified by a trimmed, lowercased email. name is an optional display name.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_sign_in_at TEXT,
  name TEXT
);
CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_user ON workspace_members (user_id);
-- Tokens are stored as SHA-256 hashes, and also encrypted so an operator can show the link again.
-- name is the inviter's name for the person, applied on acceptance only to a user who has none.
CREATE TABLE workspace_invites (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  key_id TEXT NOT NULL,
  token_ciphertext TEXT NOT NULL,
  invited_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  name TEXT
);
CREATE INDEX workspace_invites_workspace ON workspace_invites (workspace_id);
CREATE INDEX workspace_invites_email ON workspace_invites (email);
-- At most one unused, unrevoked invite per workspace and email, even when two creations race.
CREATE UNIQUE INDEX workspace_invites_open ON workspace_invites (workspace_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL;
-- One code per email, replaced on every request. Hashed for checking, encrypted so an operator can show it.
CREATE TABLE sign_in_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  key_id TEXT NOT NULL,
  code_ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
-- Request counter per email and window, kept apart from the code row because that row is replaced on every request.
CREATE TABLE sign_in_requests (
  email TEXT NOT NULL,
  window_start TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (email, window_start)
);
CREATE TABLE user_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
-- Write idempotency keys: a SHA-256 fingerprint and the outcome's ids only, never a request or response body. Keys live 24 hours.
CREATE TABLE idempotency_keys (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  execution_id TEXT,
  http_status INTEGER,
  error_code TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  approval_id TEXT,
  PRIMARY KEY (workspace_id, key)
);
CREATE INDEX idempotency_keys_created ON idempotency_keys(workspace_id, created_at);
-- Write approvals: a pending write waits for a person's decision. The input is sealed and erased once the approval settles;
-- only ids and outcomes stay. `approver` says who decides (the account owner or the workspace's members); `decided_by` is a member's user id.
CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  api_key_id TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  account_ref TEXT,
  key_id TEXT,
  input_ciphertext TEXT,
  idempotency_key TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'expired', 'failed')),
  execution_id TEXT,
  http_status INTEGER,
  error_code TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  settled_at TEXT,
  approver TEXT NOT NULL DEFAULT 'owner' CHECK (approver IN ('owner', 'members')),
  decided_by TEXT
);
CREATE INDEX approvals_workspace_created ON approvals(workspace_id, created_at);
CREATE TABLE workspace_tool_policies (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  tool_id TEXT NOT NULL,
  approval TEXT NOT NULL CHECK (approval IN ('required', 'none')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, tool_id)
);
-- Signed outgoing webhooks: one subscription per workspace and an outbox drained by the background job.
-- The signing secret is sealed with the key ring; deliveries carry ids and statuses only, never tokens or provider bodies.
CREATE TABLE webhook_subscriptions (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  events TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  key_id TEXT NOT NULL,
  secret_ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE webhook_deliveries (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  claimed_until TEXT,
  last_status INTEGER,
  last_error TEXT,
  created_at TEXT NOT NULL,
  delivered_at TEXT
);
CREATE INDEX webhook_deliveries_due ON webhook_deliveries (status, next_attempt_at);
CREATE INDEX webhook_deliveries_workspace ON webhook_deliveries (workspace_id, created_at);
-- When each daily background task last ran, so a missed minute never skips a day and two instances run it once.
CREATE TABLE background_runs (
  name TEXT PRIMARY KEY,
  last_run_at TEXT NOT NULL
);
