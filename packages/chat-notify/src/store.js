// The plugin's store methods (core plugins.js `store.extend`), over the adapter's run/first/all with the store's key ring. Web APIs
// only. Plain SQL that SQLite, PostgreSQL and D1 all run; core's `workspaces` rows cascade into both tables on delete.
export const MAX_DESTINATIONS = 10;
export const RETRY_MS = 60 * 1000;
// A claim outlives the slowest batch of sends (10 s each, side by side) with room to spare.
export const CLAIM_MS = 2 * 60 * 1000;
export const BATCH_SIZE = 20;

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
// The secrets are bound to their row and workspace, so a copied ciphertext opens nowhere else.
const aad = (workspaceId, destinationId) =>
  `gori:chat_destinations:v1:${workspaceId}:${destinationId}`;
const COLUMNS = 'id, app, label, preview, created_at';
const viewOf = (row) => ({ ...row, preview: JSON.parse(row.preview) });

export function extend(adapter, { keyRing }) {
  const ring = () => {
    if (!keyRing) throw new TypeError('Encryption keys are not configured');
    return keyRing;
  };
  return {
    async chatListDestinations(workspaceId) {
      const rows = await adapter.all(
        `SELECT ${COLUMNS} FROM chat_destinations WHERE workspace_id = ? ORDER BY created_at, id`,
        [workspaceId],
      );
      return rows.map(viewOf);
    },
    // Null when the workspace is at MAX_DESTINATIONS. (Two adds at once may pass the check together: a bound, not a quota.)
    async chatAddDestination(workspaceId, { app, label, secrets, preview }) {
      const keys = ring();
      const row = await adapter.first(
        'SELECT COUNT(*) AS n FROM chat_destinations WHERE workspace_id = ?',
        [workspaceId],
      );
      if (Number(row.n) >= MAX_DESTINATIONS) return null;
      const destinationId = id();
      const sealed = await keys.encrypt(
        JSON.stringify(secrets),
        aad(workspaceId, destinationId),
      );
      const created = {
        id: destinationId,
        app,
        label,
        preview,
        created_at: now(),
      };
      await adapter.run(
        'INSERT INTO chat_destinations (id, workspace_id, app, label, preview, key_id, secrets_ciphertext, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          destinationId,
          workspaceId,
          app,
          label,
          JSON.stringify(preview),
          sealed.keyId,
          sealed.ciphertext,
          created.created_at,
        ],
      );
      return created;
    },
    // { id, app, label, secrets } or null. Throws CredentialUnavailableError when the key is gone.
    async chatGetDestination(workspaceId, destinationId) {
      const row = await adapter.first(
        'SELECT id, app, label, key_id, secrets_ciphertext FROM chat_destinations WHERE workspace_id = ? AND id = ?',
        [workspaceId, destinationId],
      );
      if (!row) return null;
      const secrets = JSON.parse(
        await ring().decrypt(
          { keyId: row.key_id, ciphertext: row.secrets_ciphertext },
          aad(workspaceId, row.id),
        ),
      );
      return { id: row.id, app: row.app, label: row.label, secrets };
    },
    // The outbox rows go with it (ON DELETE CASCADE). The removed row's { app, label }, or null.
    async chatDeleteDestination(workspaceId, destinationId) {
      const row = await adapter.first(
        'SELECT app, label FROM chat_destinations WHERE workspace_id = ? AND id = ?',
        [workspaceId, destinationId],
      );
      if (!row) return null;
      await adapter.run(
        'DELETE FROM chat_destinations WHERE workspace_id = ? AND id = ?',
        [workspaceId, destinationId],
      );
      return row;
    },
    async chatEnqueue({
      workspaceId,
      destinationId,
      approvalId,
      toolId,
      connectionLabel,
      url,
      expiresAt,
    }) {
      await adapter.run(
        'INSERT INTO chat_outbox (id, workspace_id, destination_id, approval_id, tool_id, connection_label, url, expires_at, next_attempt_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          id(),
          workspaceId,
          destinationId,
          approvalId,
          toolId,
          connectionLabel ?? null,
          url,
          expiresAt,
          new Date(Date.now() + RETRY_MS).toISOString(),
        ],
      );
    },
    // Rows a retry can no longer help: the approval expired, was decided or is gone. (A removed destination takes its rows with it.)
    async chatDropStale(nowIso) {
      await adapter.run(
        "DELETE FROM chat_outbox WHERE expires_at <= ? OR NOT EXISTS (SELECT 1 FROM approvals WHERE approvals.workspace_id = chat_outbox.workspace_id AND approvals.id = chat_outbox.approval_id AND approvals.status = 'pending')",
        [nowIso],
      );
    },
    // Claims due rows, so two instances never send one twice (the same compare-and-set as webhook deliveries).
    async chatClaim({ nowIso, untilIso, limit = BATCH_SIZE }) {
      const due =
        'next_attempt_at <= ? AND (claimed_until IS NULL OR claimed_until < ?)';
      return adapter.all(
        `UPDATE chat_outbox SET claimed_until = ? WHERE id IN (SELECT id FROM chat_outbox WHERE ${due} ORDER BY next_attempt_at, id LIMIT ?${adapter.skipLocked ?? ''}) AND ${due} RETURNING id, workspace_id, destination_id, tool_id, connection_label, url`,
        [untilIso, nowIso, nowIso, limit, nowIso, nowIso],
      );
    },
    async chatSent(outboxId) {
      await adapter.run('DELETE FROM chat_outbox WHERE id = ?', [outboxId]);
    },
    async chatRetryLater(outboxId, nextAttemptAt) {
      await adapter.run(
        'UPDATE chat_outbox SET next_attempt_at = ?, claimed_until = NULL WHERE id = ?',
        [nextAttemptAt, outboxId],
      );
    },
    // Core's `credential rotate` seals core's tables only: this seals the destinations still under an older key with the primary one,
    // so an operator can remove that key. Returns { resealed, failed } (failed: no key left to read it).
    // shortcut: reads every destination on each run; index key_id in a new migration when a deployment has thousands.
    async chatReseal() {
      const keys = ring();
      const rows = await adapter.all(
        'SELECT id, workspace_id, key_id, secrets_ciphertext FROM chat_destinations WHERE key_id <> ?',
        [keys.primaryKeyId],
      );
      let resealed = 0;
      let failed = 0;
      for (const row of rows) {
        const where = aad(row.workspace_id, row.id);
        let plaintext;
        try {
          plaintext = await keys.decrypt(
            { keyId: row.key_id, ciphertext: row.secrets_ciphertext },
            where,
          );
        } catch {
          failed += 1;
          continue;
        }
        const sealed = await keys.encrypt(plaintext, where);
        // Matches nothing when the row changed since it was read: the next run takes it.
        const result = await adapter.run(
          'UPDATE chat_destinations SET key_id = ?, secrets_ciphertext = ? WHERE id = ? AND key_id = ?',
          [sealed.keyId, sealed.ciphertext, row.id, row.key_id],
        );
        const changes =
          result?.changes ?? result?.rowCount ?? result?.meta?.changes ?? 0;
        if (Number(changes) > 0) resealed += 1;
      }
      return { resealed, failed };
    },
  };
}
