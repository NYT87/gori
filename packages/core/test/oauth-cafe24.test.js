import test from 'node:test';
import assert from 'node:assert/strict';
import {
  startAuthorization,
  completeAuthorization,
  createTokenRefresher,
} from '../src/oauth/flow.js';
import { createConnectionResolver } from '../src/connections.js';
import { startVerification } from '../src/oauth/verify.js';
import { fakeStore, scriptedFetcher, jsonResponse } from './oauth-helpers.js';

// Cafe24 (#72): authorize and token URLs on the shop's own host, so the connect request carries a shop (the mall id).
const env = { GORI_PUBLIC_URL: 'https://gori.example' };
const APP = {
  provider: 'cafe24',
  clientId: 'cid',
  clientSecret: 'csecret',
  scopes: ['mall.read_order', 'mall.read_product'],
  enabled: true,
};
const start = (store, shop) =>
  startAuthorization({
    store,
    env,
    workspaceId: 'w1',
    provider: 'cafe24',
    shop,
  });
const tokenBody = (extra = {}) => ({
  access_token: 'acc',
  refresh_token: 'ref',
  expires_at: '2026-12-11T12:00:00.000',
  mall_id: 'myshop',
  scopes: ['mall.read_order'],
  ...extra,
});

test('a Cafe24 flow uses the shop host, Basic auth, space scopes and no PKCE', async () => {
  const store = fakeStore({ app: APP });
  const started = await start(store, 'myshop');
  const url = new URL(started.authorizeUrl);
  assert.equal(
    url.origin + url.pathname,
    'https://myshop.cafe24api.com/api/v2/oauth/authorize',
  );
  assert.equal(
    url.searchParams.get('scope'),
    'mall.read_order mall.read_product',
  );
  assert.equal(url.searchParams.get('code_challenge'), null);
  const state = url.searchParams.get('state');
  assert.match(state, /^[^.]+\.myshop$/);
  const fetcher = scriptedFetcher(() => jsonResponse(tokenBody()));
  const out = await completeAuthorization({
    store,
    env,
    code: 'c',
    state,
    fetcher,
  });
  assert.equal(out.result, 'connected');
  assert.equal(fetcher.calls.length, 1);
  assert.equal(
    fetcher.calls[0].url,
    'https://myshop.cafe24api.com/api/v2/oauth/token',
  );
  assert.equal(
    fetcher.calls[0].init.headers.authorization,
    `Basic ${btoa('cid:csecret')}`,
  );
  const [connection] = [...store.connections.values()];
  assert.equal(connection.accountRef, 'myshop');
  assert.equal(connection.status, 'active');
});

test('the shop is required, checked as a plain mall id, and refused elsewhere', async () => {
  const store = fakeStore({ app: APP });
  for (const shop of [
    undefined,
    '',
    'My Shop',
    'a.evil.com',
    'evil.com/x',
    'x@evil.com',
    'UPPER',
    'a'.repeat(64),
    'a',
    42,
  ])
    await assert.rejects(
      start(store, shop),
      { code: 'invalid_input' },
      String(shop),
    );
  assert.equal(store.states.size, 0);
  const gmail = fakeStore();
  await assert.rejects(
    startAuthorization({
      store: gmail,
      env,
      workspaceId: 'w1',
      provider: 'gmail',
      shop: 'myshop',
    }),
    { code: 'invalid_input' },
  );
});

test('a token answered for another mall fails the flow', async () => {
  const store = fakeStore({ app: APP });
  const { authorizeUrl } = await start(store, 'myshop');
  const out = await completeAuthorization({
    store,
    env,
    code: 'c',
    state: new URL(authorizeUrl).searchParams.get('state'),
    fetcher: scriptedFetcher(() =>
      jsonResponse(tokenBody({ mall_id: 'other' })),
    ),
    log: () => {},
  });
  assert.equal(out.result, 'failed');
  assert.equal([...store.connections.values()][0].status, 'failed');
});

test('a changed state is unknown, so the shop cannot be swapped', async () => {
  const store = fakeStore({ app: APP });
  const { authorizeUrl } = await start(store, 'myshop');
  const state = new URL(authorizeUrl).searchParams.get('state');
  const forged = state.replace(/\.myshop$/, '.evilshop');
  const fetcher = scriptedFetcher(() => jsonResponse(tokenBody()));
  const out = await completeAuthorization({
    store,
    env,
    code: 'c',
    state: forged,
    fetcher,
  });
  assert.equal(out.result, 'invalid_state');
  assert.equal(fetcher.calls.length, 0);
});

async function connectedShop(store, expiresIn = -1000) {
  const { id } = await store.upsertConnection({
    workspaceId: 'w1',
    provider: 'cafe24',
    integration: 'cafe24',
    label: 'myshop',
    accountRef: 'myshop',
    scopes: ['mall.read_order'],
    tokens: {
      accessToken: 'old',
      refreshToken: 'old-ref',
      expiresAt: new Date(Date.now() + expiresIn).toISOString(),
    },
  });
  return id;
}
const refresh = async (store, id, fetcher) =>
  createTokenRefresher().freshAccessToken({
    store,
    workspaceId: 'w1',
    connection: await store.getConnection('w1', id),
    fetcher,
    log: () => {},
  });

test('an expired Cafe24 token refreshes on the connection shop host and keeps the rotated refresh token', async () => {
  const store = fakeStore({ app: APP });
  const id = await connectedShop(store);
  const fetcher = scriptedFetcher(() =>
    jsonResponse(tokenBody({ access_token: 'new', refresh_token: 'new-ref' })),
  );
  assert.deepEqual(await refresh(store, id, fetcher), { accessToken: 'new' });
  assert.equal(
    fetcher.calls[0].url,
    'https://myshop.cafe24api.com/api/v2/oauth/token',
  );
  const stored = await store.getConnection('w1', id);
  assert.equal(stored.tokens.refreshToken, 'new-ref');
});

test('a refused Cafe24 refresh token marks the connection as needing reconnecting', async () => {
  const store = fakeStore({ app: APP });
  const id = await connectedShop(store);
  const fetcher = scriptedFetcher(() =>
    jsonResponse({ error: 'invalid_grant' }, 400),
  );
  assert.deepEqual(await refresh(store, id, fetcher), {
    error: 'connection_expired',
  });
  assert.equal((await store.getConnection('w1', id)).status, 'needs_reauth');
});

test('Cafe24 cannot verify an approval sign-in', async () => {
  const store = fakeStore({ app: APP });
  const id = await connectedShop(store);
  store.approvals.set('a1', {
    id: 'a1',
    status: 'pending',
    connectionId: id,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  await assert.rejects(
    startVerification({
      store,
      env,
      workspaceId: 'w1',
      connectionId: id,
      approvalId: 'a1',
    }),
    { code: 'invalid_input' },
  );
});

const resolver = (store, fetcher = scriptedFetcher(() => jsonResponse({}))) =>
  createConnectionResolver({
    store,
    env,
    workspaceId: 'w1',
    fetcher,
    log: () => {},
    refresher: createTokenRefresher(),
  });
const want = {
  provider: 'cafe24',
  integration: 'cafe24',
  scope: 'mall.read_order',
};

test('a tool call resolves to the shop connection and hands over its mall id', async () => {
  const store = fakeStore({ app: APP });
  assert.deepEqual(await resolver(store).resolve(want), {
    ok: false,
    status: 409,
    error: 'connection_required',
    connections: [],
  });
  await connectedShop(store, 3_600_000);
  const ready = await resolver(store).resolve(want);
  assert.equal(ready.ok, true);
  assert.equal(ready.accountRef, 'myshop');
  assert.equal(ready.accessToken, 'old');
  // An expired one refreshes first, on the shop's host.
  const expired = fakeStore({ app: APP });
  await connectedShop(expired);
  const fetcher = scriptedFetcher(() => jsonResponse(tokenBody()));
  const again = await resolver(expired, fetcher).resolve(want);
  assert.equal(again.accessToken, 'acc');
  assert.equal(
    fetcher.calls[0].url,
    'https://myshop.cafe24api.com/api/v2/oauth/token',
  );
});

test('a revoked Cafe24 connection and a missing scope are refused', async () => {
  const store = fakeStore({ app: APP });
  const id = await connectedShop(store);
  await store.markConnection('w1', id, 'needs_reauth', 'invalid_grant');
  assert.deepEqual(await resolver(store).resolve(want), {
    ok: false,
    status: 409,
    error: 'connection_expired',
  });
  const other = fakeStore({ app: APP });
  await connectedShop(other);
  assert.equal(
    (await resolver(other).resolve({ ...want, scope: 'mall.read_product' }))
      .error,
    'connection_scope_missing',
  );
});

test('a refresh answered for another mall stores nothing', async () => {
  const store = fakeStore({ app: APP });
  const id = await connectedShop(store);
  const fetcher = scriptedFetcher(() =>
    jsonResponse(tokenBody({ access_token: 'theirs', mall_id: 'other' })),
  );
  assert.deepEqual(await refresh(store, id, fetcher), {
    error: 'provider_unavailable',
  });
  const stored = await store.getConnection('w1', id);
  assert.equal(stored.tokens.accessToken, 'old');
  assert.equal(stored.status, 'active');
});

test('the granted scopes array is what counts: read_order alone refuses product tools', async () => {
  const store = fakeStore({ app: APP });
  const { authorizeUrl } = await start(store, 'myshop');
  const out = await completeAuthorization({
    store,
    env,
    code: 'c',
    state: new URL(authorizeUrl).searchParams.get('state'),
    fetcher: scriptedFetcher(() =>
      jsonResponse(tokenBody({ scopes: ['mall.read_order'] })),
    ),
  });
  assert.equal(out.result, 'connected');
  const [connection] = [...store.connections.values()];
  assert.deepEqual(connection.scopes, ['mall.read_order']);
  const found = await resolver(store);
  assert.equal(
    (await found.resolve({ ...want, scope: 'mall.read_product' }))?.error,
    'connection_scope_missing',
  );
});

test('a Cafe24 token without expires_in lives its documented two hours, on connect and refresh', async () => {
  const store = fakeStore({ app: APP });
  const { authorizeUrl } = await start(store, 'myshop');
  await completeAuthorization({
    store,
    env,
    code: 'c',
    state: new URL(authorizeUrl).searchParams.get('state'),
    fetcher: scriptedFetcher(() => jsonResponse(tokenBody())),
  });
  const left = (connection) =>
    Date.parse(connection.tokens.expiresAt) - Date.now();
  const [connection] = [...store.connections.values()];
  assert.ok(Math.abs(left(connection) - 7_200_000) < 60_000);
  const other = fakeStore({ app: APP });
  const id = await connectedShop(other);
  await refresh(
    other,
    id,
    scriptedFetcher(() => jsonResponse(tokenBody())),
  );
  assert.ok(
    Math.abs(left(await other.getConnection('w1', id)) - 7_200_000) < 60_000,
  );
});

test('a refresh answer without mall_id is accepted; one naming another mall is refused', async () => {
  const store = fakeStore({ app: APP });
  const id = await connectedShop(store);
  const { mall_id: _omitted, ...bare } = tokenBody({ access_token: 'bare' });
  assert.deepEqual(
    await refresh(
      store,
      id,
      scriptedFetcher(() => jsonResponse(bare)),
    ),
    { accessToken: 'bare' },
  );
});

test('two refreshers on one rotating connection: the loser waits, then uses the winner tokens instead of marking it', async () => {
  const store = fakeStore({ app: APP });
  const id = await connectedShop(store);
  const connection = await store.getConnection('w1', id);
  let calls = 0;
  const fetcher = scriptedFetcher(() =>
    ++calls === 1
      ? jsonResponse(tokenBody({ access_token: 'winner', refresh_token: 'r2' }))
      : jsonResponse({ error: 'invalid_grant' }, 400),
  );
  const run = () =>
    createTokenRefresher().freshAccessToken({
      store,
      workspaceId: 'w1',
      connection,
      fetcher,
      log: () => {},
    });
  const results = await Promise.all([run(), run()]);
  assert.deepEqual(results, [
    { accessToken: 'winner' },
    { accessToken: 'winner' },
  ]);
  assert.equal((await store.getConnection('w1', id)).status, 'active');
});

test('a Cafe24 reconnect without a shop uses the connection shop', async () => {
  const store = fakeStore({ app: APP });
  const id = await connectedShop(store);
  const out = await startAuthorization({
    store,
    env,
    workspaceId: 'w1',
    provider: 'cafe24',
    reconnectId: id,
  });
  assert.match(out.authorizeUrl, /^https:\/\/myshop\.cafe24api\.com\//);
  await assert.rejects(
    startAuthorization({
      store,
      env,
      workspaceId: 'w1',
      provider: 'cafe24',
      reconnectId: 'nope',
    }),
    { code: 'invalid_input' },
  );
});
