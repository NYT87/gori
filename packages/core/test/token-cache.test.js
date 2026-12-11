import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteStore } from '@gorihq/storage/sqlite';
import { generateKey, parseKeyRing } from '@gorihq/storage/crypto';
import { createHandler } from '../src/handler.js';
import { tokenCache } from '../src/token-cache.js';

const ORIGIN = 'https://gori.test';
const KIS = {
  appKey: 'PSkey',
  appSecret: 'secret-value',
  accountNumber: '12345678',
  productCode: '01',
  mode: 'real',
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gori-core-token-'));
  const store = openSqliteStore(join(dir, 'gori.sqlite'), {
    keyRing: await parseKeyRing(`k1:${generateKey()}`),
  });
  t.after(async () => {
    await store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const ws = await store.createWorkspace('Acme');
  const key = await store.createApiKey(ws.id, 'agent');
  const saved = await store.addProviderCredentials(ws.id, 'kis', 'Main', KIS);
  return { store, ws, key, saved };
}

test('two handler instances on one store issue one KIS token for concurrent first calls', async (t) => {
  const { store, key } = await setup(t);
  let issues = 0;
  const fetcher = async (url) => {
    if (String(url).includes('/oauth2/tokenP')) {
      issues += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return json({ access_token: `tok-${issues}`, expires_in: 86400 });
    }
    return json({ rt_cd: '0', msg_cd: 'MCA00000', output: {} });
  };
  // Two isolates: nothing shared between the handlers but the store.
  const handlers = [1, 2].map(() =>
    createHandler(
      { GORI_PUBLIC_URL: ORIGIN },
      { store, fetcher, log: () => {} },
    ),
  );
  const call = (handler) =>
    handler(
      new Request(`${ORIGIN}/v1/tools/kis.get_price/execute`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${key.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ ticker: '005930' }),
      }),
    );
  const responses = await Promise.all([
    call(handlers[0]),
    call(handlers[1]),
    call(handlers[0]),
    call(handlers[1]),
  ]);
  for (const response of responses)
    assert.equal(
      response.status,
      200,
      JSON.stringify(await response.clone().json()),
    );
  assert.equal(issues, 1);
});

test('the handle reads, drops and re-issues, and a failed issue lets the next caller try', async (t) => {
  const { store, ws, saved } = await setup(t);
  const cache = tokenCache(store, ws.id, saved.id, 0);
  assert.equal(await cache.get(), null);
  await assert.rejects(
    () =>
      cache.issue(async () => {
        throw new Error('provider down');
      }),
    /provider down/,
  );
  const expires = Date.now() + 60000;
  assert.equal(await cache.issue(async () => ({ token: 't1', expires })), 't1');
  assert.equal(await cache.get(), 't1');
  assert.equal(await cache.issue(async () => assert.fail('cached')), 't1');
  await cache.drop('other');
  assert.equal(await cache.get(), 't1', 'a newer token is not dropped');
  await cache.drop('t1');
  assert.equal(await cache.get(), null);
  assert.equal(await cache.issue(async () => ({ token: 't2', expires })), 't2');
});

test('a caller holding replaced or deleted secrets never issues a token', async (t) => {
  const { store, ws, saved } = await setup(t);
  const stale = tokenCache(store, ws.id, saved.id, 0);
  const fail = async () => assert.fail('a stale caller must not issue');
  await store.updateProviderCredentials(ws.id, saved.id, {
    secrets: { ...KIS, appKey: 'PSkey2' },
  });
  await assert.rejects(() => stale.issue(fail), {
    status: 502,
    error: 'provider_unavailable',
    providerAttempts: 0,
  });
  await store.deleteProviderCredentials(ws.id, saved.id);
  await assert.rejects(() => stale.issue(fail), {
    error: 'provider_unavailable',
  });
});
