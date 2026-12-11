-- Provider token cache (#81): the short-lived token an own-key integration got for a saved key, one row per saved key, shared by every
-- process and isolate. The token is encrypted like the key. secrets_version counts replacements of the saved key's secrets: a token,
-- lease or save made for an older version is refused, and updateProviderCredentials bumps it in the same statement as the replacement.
-- The cascade drops the token when the key is deleted. issuing_id and issuing_until are the lease of the one caller issuing a token
-- now; the others wait for its result.
ALTER TABLE provider_credentials ADD COLUMN secrets_version INTEGER NOT NULL DEFAULT 0;
CREATE TABLE provider_tokens (
  credential_id TEXT PRIMARY KEY NOT NULL REFERENCES provider_credentials(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL,
  secrets_version INTEGER NOT NULL,
  key_id TEXT,
  ciphertext TEXT,
  expires_at TEXT,
  issuing_id TEXT,
  issuing_until TEXT,
  updated_at TEXT NOT NULL
);
