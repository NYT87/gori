-- Provider token cache (#81): the short-lived token an own-key integration got for a saved key, one row per saved key, shared by every
-- process and isolate. The token is encrypted like the key. A replaced or deleted key drops it (the cascade, and updateProviderCredentials).
-- issuing_id and issuing_until are the lease of the one caller issuing a token now; the others wait for its result.
CREATE TABLE provider_tokens (
  credential_id TEXT PRIMARY KEY NOT NULL REFERENCES provider_credentials(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL,
  key_id TEXT,
  ciphertext TEXT,
  expires_at TEXT,
  issuing_id TEXT,
  issuing_until TEXT,
  updated_at TEXT NOT NULL
);
