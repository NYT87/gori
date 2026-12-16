-- Chat destinations of a workspace (@gorihq/chat-notify). The secrets (a webhook URL, a bot token) are sealed with the key ring;
-- `preview` is the masked form shown in listings. Named chat_ so D1's single migrations folder sorts it after core's.
CREATE TABLE chat_destinations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  app TEXT NOT NULL,
  label TEXT NOT NULL,
  preview TEXT NOT NULL,
  key_id TEXT NOT NULL,
  secrets_ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX chat_destinations_workspace ON chat_destinations (workspace_id, created_at);
-- Messages whose first send failed, retried until the approval expires. No secrets and no tool input: ids, the tool id, the key's label
-- and the review link.
CREATE TABLE chat_outbox (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  destination_id TEXT NOT NULL REFERENCES chat_destinations(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  connection_label TEXT,
  url TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  claimed_until TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX chat_outbox_due ON chat_outbox (next_attempt_at);
