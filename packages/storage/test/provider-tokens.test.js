import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteStore } from '../src/sqlite.js';
import { createD1Store } from '../src/d1.js';
import { openPostgresStore } from '../src/postgres.js';
import { d1Binding } from './d1-double.js';
import { generateKey, parseKeyRing } from '../src/crypto.js';

// The same contract runs on SQLite, the D1 API double and, with GORI_TEST_POSTGRES_URL, live PostgreSQL. A fixture gives the store, a
// `peer` store on the same database (an independent connection, as another process or isolate would have), `raw` SQL on the same
// database, and reopen(ring) for key rotation.
async function d1Fixture(keyRing) {
  const binding = d1Binding();
  return {
    store: createD1Store(binding, { keyRing }),
    peer: createD1Store(binding, { keyRing }),
    raw: (sql, values = []) => binding.db.prepare(sql).all(...values),
    reopen: (ring) => createD1Store(binding, { keyRing: ring }),
  };
}
async function sqliteFixture(keyRing) {
  const path = join(mkdtempSync(join(tmpdir(), 'gori-ptok-')), 'gori.sqlite');
  const side = new DatabaseSync(path);
  const store = openSqliteStore(path, { keyRing });
  return {
    store,
    peer: openSqliteStore(path, { keyRing }),
    raw: (sql, values = []) => side.prepare(sql).all(...values),
    reopen: (ring) => openSqliteStore(path, { keyRing: ring }),
  };
}
async function postgresFixture(keyRing, t) {
  const { default: pg } = await import('pg');
  const connectionString = process.env.GORI_TEST_POSTGRES_URL;
  const schema = `gori_test_${crypto.randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Pool({ connectionString });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const config = { connectionString, options: `-c search_path=${schema}` };
  const stores = [];
  const open = async (ring) => {
    const opened = await openPostgresStore(config, { keyRing: ring });
    stores.push(opened);
    return opened;
  };
  const inspector = new pg.Pool(config);
  t.after(async () => {
    for (const opened of stores) await opened.close();
    await inspector.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });
  return {
    store: await open(keyRing),
    peer: await open(keyRing),
    raw: async (sql, values = []) => {
      let n = 0;
      return (
        await inspector.query(
          sql.replace(/\?/g, () => `$${++n}`),
          values,
        )
      ).rows;
    },
    reopen: open,
  };
}
const SOON = () => Date.now() + 3600000;
const PAST = "'2000-01-01T00:00:00.000Z'";

const adapters = [
  ['SQLite', sqliteFixture],
  ['D1 contract', d1Fixture],
  [
    'PostgreSQL',
    postgresFixture,
    { skip: !process.env.GORI_TEST_POSTGRES_URL && 'GORI_TEST_POSTGRES_URL' },
  ],
];

for (const [name, open, options = {}] of adapters) {
  const fresh = async (t) => {
    const ring = await parseKeyRing(`k1:${generateKey()}`);
    const fixture = await open(ring, t);
    const ws = await fixture.store.createWorkspace('Acme');
    const saved = await fixture.store.addProviderCredentials(
      ws.id,
      'kis',
      'Main',
      { appKey: 'a' },
    );
    const resolved = await fixture.store.resolveCredentials(ws.id, 'kis');
    return { ...fixture, ring, ws, saved, v: resolved.version };
  };

  test(
    `${name}: a provider token is issued under one lease, stored encrypted, and read back until it expires`,
    options,
    async (t) => {
      const { store, raw, ws, saved, v } = await fresh(t);
      assert.equal(await store.getProviderToken(ws.id, saved.id, v), null);
      const first = await store.claimProviderTokenIssue(
        ws.id,
        saved.id,
        v,
        30000,
      );
      assert.ok(first.lease);
      assert.ok(first.leaseEnds > Date.now() + 20000);
      assert.deepEqual(
        await store.claimProviderTokenIssue(ws.id, saved.id, v, 30000),
        { wait: true },
        'a second caller waits while the lease is live',
      );
      assert.equal(
        await store.saveProviderToken(ws.id, saved.id, v, 'wrong', 'x', SOON()),
        false,
      );
      assert.equal(
        await store.saveProviderToken(
          ws.id,
          saved.id,
          v,
          first.lease,
          'tok-1',
          SOON(),
        ),
        true,
      );
      assert.equal(await store.getProviderToken(ws.id, saved.id, v), 'tok-1');
      assert.deepEqual(
        await store.claimProviderTokenIssue(ws.id, saved.id, v, 1),
        { token: 'tok-1' },
      );
      assert.ok(
        !JSON.stringify(await raw('SELECT * FROM provider_tokens')).includes(
          'tok-1',
        ),
      );
      assert.equal(await store.getProviderToken('other', saved.id, v), null);
      await raw(`UPDATE provider_tokens SET expires_at = ${PAST}`);
      assert.equal(await store.getProviderToken(ws.id, saved.id, v), null);
      assert.ok(
        (await store.claimProviderTokenIssue(ws.id, saved.id, v, 30000)).lease,
      );
    },
  );

  test(
    `${name}: concurrent claims from independent connections give exactly one lease; a released or expired lease can be taken`,
    options,
    async (t) => {
      const { store, peer, raw, ws, saved, v } = await fresh(t);
      const claims = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          (i % 2 ? peer : store).claimProviderTokenIssue(
            ws.id,
            saved.id,
            v,
            30000,
          ),
        ),
      );
      assert.equal(claims.filter((claim) => claim.lease).length, 1);
      assert.equal(claims.filter((claim) => claim.wait).length, 5);
      const { lease } = claims.find((claim) => claim.lease);
      await peer.releaseProviderTokenIssue(ws.id, saved.id, lease);
      const next = await store.claimProviderTokenIssue(
        ws.id,
        saved.id,
        v,
        30000,
      );
      assert.ok(next.lease);
      assert.equal(
        await store.saveProviderToken(
          ws.id,
          saved.id,
          v,
          lease,
          'late',
          SOON(),
        ),
        false,
        'a released lease cannot save',
      );
      await raw(`UPDATE provider_tokens SET issuing_until = ${PAST}`);
      const taken = await peer.claimProviderTokenIssue(
        ws.id,
        saved.id,
        v,
        30000,
      );
      assert.ok(taken.lease);
      // The caller whose lease expired and was taken over cannot save over the new issuer.
      assert.equal(
        await store.saveProviderToken(
          ws.id,
          saved.id,
          v,
          next.lease,
          'stale',
          SOON(),
        ),
        false,
      );
      assert.equal(
        await peer.saveProviderToken(
          ws.id,
          saved.id,
          v,
          taken.lease,
          'ok',
          SOON(),
        ),
        true,
      );
    },
  );

  test(
    `${name}: dropping removes the refused token only`,
    options,
    async (t) => {
      const { store, ws, saved, v } = await fresh(t);
      const { lease } = await store.claimProviderTokenIssue(
        ws.id,
        saved.id,
        v,
        30000,
      );
      await store.saveProviderToken(ws.id, saved.id, v, lease, 'tok-1', SOON());
      assert.equal(
        await store.dropProviderToken(ws.id, saved.id, v, 'other'),
        false,
      );
      assert.equal(await store.getProviderToken(ws.id, saved.id, v), 'tok-1');
      assert.equal(
        await store.dropProviderToken(ws.id, saved.id, v, 'tok-1'),
        true,
      );
      assert.equal(await store.getProviderToken(ws.id, saved.id, v), null);
      assert.equal(
        await store.dropProviderToken(ws.id, saved.id, v, 'tok-1'),
        false,
      );
    },
  );

  test(
    `${name}: replacing the secrets drops the token atomically and refuses every older caller; a rename keeps it`,
    options,
    async (t) => {
      const { store, peer, raw, ws, saved, v } = await fresh(t);
      const put = async (version, token) => {
        const { lease } = await store.claimProviderTokenIssue(
          ws.id,
          saved.id,
          version,
          30000,
        );
        return store.saveProviderToken(
          ws.id,
          saved.id,
          version,
          lease,
          token,
          SOON(),
        );
      };
      assert.equal(await put(v, 'tok'), true);
      await store.updateProviderCredentials(ws.id, saved.id, {
        label: 'Renamed',
      });
      assert.equal(await store.getProviderToken(ws.id, saved.id, v), 'tok');
      // An issue in flight when the secrets are replaced cannot save, and the old caller cannot read the old token either.
      await raw(`UPDATE provider_tokens SET expires_at = ${PAST}`);
      const inFlight = await store.claimProviderTokenIssue(
        ws.id,
        saved.id,
        v,
        30000,
      );
      await peer.updateProviderCredentials(ws.id, saved.id, {
        secrets: { appKey: 'b' },
      });
      const next = (await store.resolveCredentials(ws.id, 'kis')).version;
      assert.equal(next, v + 1);
      assert.equal(
        await store.saveProviderToken(
          ws.id,
          saved.id,
          v,
          inFlight.lease,
          'old',
          SOON(),
        ),
        false,
      );
      assert.deepEqual(await raw('SELECT * FROM provider_tokens'), []);
      // A caller that resolved the old secrets can no longer claim, and cannot re-create the row.
      assert.deepEqual(
        await store.claimProviderTokenIssue(ws.id, saved.id, v, 30000),
        { gone: true },
      );
      assert.deepEqual(await raw('SELECT * FROM provider_tokens'), []);
      // The new secrets get their own token.
      assert.equal(await put(next, 'new'), true);
      assert.equal(await store.getProviderToken(ws.id, saved.id, next), 'new');
      assert.equal(await store.getProviderToken(ws.id, saved.id, v), null);
      // A row left by older secrets starts over for the new version.
      await raw('UPDATE provider_tokens SET secrets_version = 0');
      await raw(`UPDATE provider_tokens SET expires_at = ${PAST}`);
      assert.ok(
        (await store.claimProviderTokenIssue(ws.id, saved.id, next, 30000))
          .lease,
      );
      await store.deleteProviderCredentials(ws.id, saved.id);
      assert.deepEqual(await raw('SELECT * FROM provider_tokens'), []);
      assert.deepEqual(
        await store.claimProviderTokenIssue(ws.id, saved.id, next, 1),
        { gone: true },
      );
    },
  );

  test(
    `${name}: a token sealed with a key that left the ring is cleared, not waited on`,
    options,
    async (t) => {
      const k1 = generateKey();
      const k2 = generateKey();
      const { store, reopen } = await open(await parseKeyRing(`k1:${k1}`), t);
      const w = await store.createWorkspace('Acme');
      const credential = await store.addProviderCredentials(
        w.id,
        'kis',
        'Main',
        {
          appKey: 'a',
        },
      );
      const { lease } = await store.claimProviderTokenIssue(
        w.id,
        credential.id,
        0,
        30000,
      );
      await store.saveProviderToken(
        w.id,
        credential.id,
        0,
        lease,
        'tok',
        SOON(),
      );
      // k1 is gone from the ring, so the unexpired token is unreadable.
      const other = await reopen(await parseKeyRing(`k2:${k2}`));
      assert.equal(await other.getProviderToken(w.id, credential.id, 0), null);
      const claim = await other.claimProviderTokenIssue(
        w.id,
        credential.id,
        0,
        30000,
      );
      assert.ok(
        claim.lease,
        'the next caller issues instead of waiting forever',
      );
    },
  );

  test(
    `${name}: rotation never writes back secrets that were replaced while it ran`,
    options,
    async (t) => {
      const k1 = generateKey();
      const k2 = generateKey();
      const { store, peer, reopen } = await open(
        await parseKeyRing(`k1:${k1}`),
        t,
      );
      const w = await store.createWorkspace('Acme');
      const credential = await store.addProviderCredentials(
        w.id,
        'kis',
        'Main',
        {
          appKey: 'old',
        },
      );
      const ring = await parseKeyRing(`k2:${k2},k1:${k1}`);
      let replaced = false;
      const rotating = await reopen({
        ...ring,
        // Another process replaces the secrets after rotation read them and before it writes.
        async encrypt(plaintext, aad) {
          if (!replaced) {
            replaced = true;
            await peer.updateProviderCredentials(w.id, credential.id, {
              secrets: { appKey: 'new' },
            });
          }
          return ring.encrypt(plaintext, aad);
        },
      });
      // The row replaced mid-rotation is read again and rotated with its new secrets.
      const result = await rotating.rotateCredentials();
      assert.deepEqual(
        [result.rotated, result.failed, result.skipped],
        [1, [], []],
      );
      assert.equal(replaced, true);
      assert.deepEqual(await rotating.resolveCredentials(w.id, 'kis'), {
        id: credential.id,
        version: 1,
        secrets: { appKey: 'new' },
      });
    },
  );

  test(
    `${name}: rotation reports rows that keep changing under it instead of counting them as done`,
    options,
    async (t) => {
      const k1 = generateKey();
      const k2 = generateKey();
      const { store, peer, reopen } = await open(
        await parseKeyRing(`k1:${k1}`),
        t,
      );
      const w = await store.createWorkspace('Acme');
      const credential = await store.addProviderCredentials(
        w.id,
        'kis',
        'Main',
        { appKey: 'v0' },
      );
      const ring = await parseKeyRing(`k2:${k2},k1:${k1}`);
      let n = 0;
      const rotating = await reopen({
        ...ring,
        async encrypt(plaintext, aad) {
          await peer.updateProviderCredentials(w.id, credential.id, {
            secrets: { appKey: `v${++n}` },
          });
          return ring.encrypt(plaintext, aad);
        },
      });
      const result = await rotating.rotateCredentials();
      assert.equal(result.rotated, 0);
      assert.deepEqual(
        result.skipped.map(({ kind, workspace_id, key_id }) => [
          kind,
          workspace_id,
          key_id,
        ]),
        [['credential', w.id, 'k1']],
      );
    },
  );

  test(
    `${name}: dropping a refused token still works when rotation re-encrypts it meanwhile`,
    options,
    async (t) => {
      const k1 = generateKey();
      const k2 = generateKey();
      const { store, reopen } = await open(await parseKeyRing(`k1:${k1}`), t);
      const w = await store.createWorkspace('Acme');
      const credential = await store.addProviderCredentials(
        w.id,
        'kis',
        'Main',
        { appKey: 'a' },
      );
      const { lease } = await store.claimProviderTokenIssue(
        w.id,
        credential.id,
        0,
        30000,
      );
      await store.saveProviderToken(
        w.id,
        credential.id,
        0,
        lease,
        'tok',
        SOON(),
      );
      const ring = await parseKeyRing(`k2:${k2},k1:${k1}`);
      const rotator = await reopen(ring);
      let rotated = false;
      const dropper = await reopen({
        ...ring,
        async decrypt(...args) {
          if (!rotated) {
            rotated = true;
            await rotator.rotateCredentials();
          }
          return ring.decrypt(...args);
        },
      });
      assert.equal(
        await dropper.dropProviderToken(w.id, credential.id, 0, 'tok'),
        true,
      );
      assert.equal(rotated, true);
      assert.equal(
        await rotator.getProviderToken(w.id, credential.id, 0),
        null,
      );
    },
  );

  test(
    `${name}: deleting the workspace removes its tokens, and key rotation re-encrypts them`,
    options,
    async (t) => {
      const k1 = generateKey();
      const k2 = generateKey();
      const { store, raw, reopen } = await open(
        await parseKeyRing(`k1:${k1}`),
        t,
      );
      const w = await store.createWorkspace('Acme');
      const credential = await store.addProviderCredentials(
        w.id,
        'kis',
        'Main',
        {
          appKey: 'a',
        },
      );
      const { lease } = await store.claimProviderTokenIssue(
        w.id,
        credential.id,
        0,
        30000,
      );
      await store.saveProviderToken(
        w.id,
        credential.id,
        0,
        lease,
        'tok',
        SOON(),
      );
      const next = await reopen(await parseKeyRing(`k2:${k2},k1:${k1}`));
      assert.deepEqual((await next.rotateCredentials()).failed, []);
      assert.deepEqual(
        (await raw('SELECT key_id FROM provider_tokens')).map(
          (row) => row.key_id,
        ),
        ['k2'],
      );
      assert.equal(await next.getProviderToken(w.id, credential.id, 0), 'tok');
      await next.deleteWorkspace(w.id);
      assert.deepEqual(await raw('SELECT * FROM provider_tokens'), []);
    },
  );
}
