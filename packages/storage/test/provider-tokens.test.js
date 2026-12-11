import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteStore } from '../src/sqlite.js';
import { createD1Store } from '../src/d1.js';
import { d1Binding } from './d1-double.js';
import { generateKey, parseKeyRing } from '../src/crypto.js';

// The same contract runs on SQLite and on the D1 API double; `raw` reads the database directly.
function d1Fixture(keyRing) {
  const binding = d1Binding();
  return {
    store: createD1Store(binding, { keyRing }),
    raw: (sql, values = []) => binding.db.prepare(sql).all(...values),
    reopen: (ring) => createD1Store(binding, { keyRing: ring }),
  };
}
function sqliteFixture(keyRing) {
  const path = join(mkdtempSync(join(tmpdir(), 'gori-ptok-')), 'gori.sqlite');
  const side = new DatabaseSync(path);
  const store = openSqliteStore(path, { keyRing });
  return {
    store,
    raw: (sql, values = []) => side.prepare(sql).all(...values),
    reopen: (ring) => openSqliteStore(path, { keyRing: ring }),
  };
}
const SOON = () => Date.now() + 3600000;

for (const [name, open] of [
  ['SQLite', sqliteFixture],
  ['D1 contract', d1Fixture],
]) {
  const fresh = async () => {
    const ring = await parseKeyRing(`k1:${generateKey()}`);
    const fixture = open(ring);
    const ws = await fixture.store.createWorkspace('Acme');
    const saved = await fixture.store.addProviderCredentials(
      ws.id,
      'kis',
      'Main',
      { appKey: 'a' },
    );
    return { ...fixture, ring, ws, saved };
  };

  test(`${name}: a provider token is issued under one lease, stored encrypted, and read back until it expires`, async () => {
    const { store, raw, ws, saved } = await fresh();
    assert.equal(await store.getProviderToken(ws.id, saved.id), null);
    const first = await store.claimProviderTokenIssue(ws.id, saved.id, 30000);
    assert.ok(first.lease);
    assert.deepEqual(
      await store.claimProviderTokenIssue(ws.id, saved.id, 30000),
      { wait: true },
      'a second caller waits while the lease is live',
    );
    assert.equal(
      await store.saveProviderToken(ws.id, saved.id, 'wrong', 'x', SOON()),
      false,
    );
    assert.equal(
      await store.saveProviderToken(
        ws.id,
        saved.id,
        first.lease,
        'tok-1',
        SOON(),
      ),
      true,
    );
    assert.equal(await store.getProviderToken(ws.id, saved.id), 'tok-1');
    assert.deepEqual(await store.claimProviderTokenIssue(ws.id, saved.id, 1), {
      token: 'tok-1',
    });
    assert.ok(
      !JSON.stringify(raw('SELECT * FROM provider_tokens')).includes('tok-1'),
    );
    // Another workspace never reads it.
    assert.equal(await store.getProviderToken('other', saved.id), null);
    // An expired token is replaced.
    const second = await store.claimProviderTokenIssue(ws.id, saved.id, 30000);
    assert.equal(second.token, 'tok-1');
    raw("UPDATE provider_tokens SET expires_at = '2000-01-01T00:00:00.000Z'");
    assert.equal(await store.getProviderToken(ws.id, saved.id), null);
    assert.ok(
      (await store.claimProviderTokenIssue(ws.id, saved.id, 30000)).lease,
    );
  });

  test(`${name}: concurrent claims give exactly one lease, and a released or expired lease can be taken`, async () => {
    const { store, raw, ws, saved } = await fresh();
    const claims = await Promise.all(
      Array.from({ length: 5 }, () =>
        store.claimProviderTokenIssue(ws.id, saved.id, 30000),
      ),
    );
    assert.equal(claims.filter((claim) => claim.lease).length, 1);
    assert.equal(claims.filter((claim) => claim.wait).length, 4);
    const { lease } = claims.find((claim) => claim.lease);
    await store.releaseProviderTokenIssue(ws.id, saved.id, lease);
    const next = await store.claimProviderTokenIssue(ws.id, saved.id, 30000);
    assert.ok(next.lease);
    assert.equal(
      await store.saveProviderToken(ws.id, saved.id, lease, 'late', SOON()),
      false,
      'a released lease cannot save',
    );
    raw(
      "UPDATE provider_tokens SET issuing_until = '2000-01-01T00:00:00.000Z'",
    );
    assert.ok(
      (await store.claimProviderTokenIssue(ws.id, saved.id, 30000)).lease,
    );
  });

  test(`${name}: dropping removes the refused token only`, async () => {
    const { store, ws, saved } = await fresh();
    const { lease } = await store.claimProviderTokenIssue(
      ws.id,
      saved.id,
      30000,
    );
    await store.saveProviderToken(ws.id, saved.id, lease, 'tok-1', SOON());
    assert.equal(
      await store.dropProviderToken(ws.id, saved.id, 'other'),
      false,
    );
    assert.equal(await store.getProviderToken(ws.id, saved.id), 'tok-1');
    assert.equal(await store.dropProviderToken(ws.id, saved.id, 'tok-1'), true);
    assert.equal(await store.getProviderToken(ws.id, saved.id), null);
    assert.equal(
      await store.dropProviderToken(ws.id, saved.id, 'tok-1'),
      false,
    );
  });

  test(`${name}: replacing or deleting the saved key drops its token; a rename keeps it`, async () => {
    const { store, raw, ws, saved } = await fresh();
    const put = async () => {
      const { lease } = await store.claimProviderTokenIssue(
        ws.id,
        saved.id,
        30000,
      );
      await store.saveProviderToken(ws.id, saved.id, lease, 'tok', SOON());
    };
    await put();
    await store.updateProviderCredentials(ws.id, saved.id, {
      label: 'Renamed',
    });
    assert.equal(await store.getProviderToken(ws.id, saved.id), 'tok');
    await store.updateProviderCredentials(ws.id, saved.id, {
      secrets: { appKey: 'b' },
    });
    assert.equal(await store.getProviderToken(ws.id, saved.id), null);
    assert.equal(raw('SELECT * FROM provider_tokens').length, 0);
    // An issue in flight when the key was replaced cannot store its token.
    const claim = await store.claimProviderTokenIssue(ws.id, saved.id, 30000);
    await store.updateProviderCredentials(ws.id, saved.id, {
      secrets: { appKey: 'c' },
    });
    assert.equal(
      await store.saveProviderToken(
        ws.id,
        saved.id,
        claim.lease,
        'old',
        SOON(),
      ),
      false,
    );
    await put();
    await store.deleteProviderCredentials(ws.id, saved.id);
    assert.equal(raw('SELECT * FROM provider_tokens').length, 0);
    assert.deepEqual(await store.claimProviderTokenIssue(ws.id, saved.id, 1), {
      gone: true,
    });
  });

  test(`${name}: deleting the workspace removes its tokens, and key rotation re-encrypts them`, async () => {
    const k1 = generateKey();
    const k2 = generateKey();
    const { store, raw, reopen } = open(await parseKeyRing(`k1:${k1}`));
    const w = await store.createWorkspace('Acme');
    const credential = await store.addProviderCredentials(w.id, 'kis', 'Main', {
      appKey: 'a',
    });
    const { lease } = await store.claimProviderTokenIssue(
      w.id,
      credential.id,
      30000,
    );
    await store.saveProviderToken(w.id, credential.id, lease, 'tok', SOON());
    const next = await reopen(await parseKeyRing(`k2:${k2},k1:${k1}`));
    assert.deepEqual((await next.rotateCredentials()).failed, []);
    assert.deepEqual(
      raw('SELECT key_id FROM provider_tokens').map((row) => row.key_id),
      ['k2'],
    );
    assert.equal(await next.getProviderToken(w.id, credential.id), 'tok');
    await next.deleteWorkspace(w.id);
    assert.equal(raw('SELECT * FROM provider_tokens').length, 0);
  });
}
