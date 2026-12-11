import test from 'node:test';
import assert from 'node:assert/strict';
import {
  startAuthorization,
  completeAuthorization,
  createTokenRefresher,
} from '../src/oauth/flow.js';
import { fakeStore, scriptedFetcher, jsonResponse } from './oauth-helpers.js';

// Naver Works: no user-info endpoint, so the account is named by the token answer's id_token.
const env = { GORI_PUBLIC_URL: 'https://gori.example' };
const APP = {
  provider: 'naverworks',
  clientId: 'wid',
  clientSecret: 'wsecret',
  scopes: ['openid', 'email', 'calendar.read', 'task.read'],
  enabled: true,
};
const jwt = (claims) =>
  `${btoa('{"alg":"RS256"}')}.${btoa(JSON.stringify(claims))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')}.sig`;
const token = (extra = {}) =>
  jsonResponse({
    access_token: 'w-acc',
    refresh_token: 'w-ref',
    expires_in: 3600,
    scope: 'openid,email,calendar.read,task.read',
    ...extra,
  });
const connect = async (fetcher) => {
  const store = fakeStore({ app: APP });
  const { authorizeUrl } = await startAuthorization({
    store,
    env,
    workspaceId: 'w1',
    provider: 'naverworks',
  });
  const state = new URL(authorizeUrl).searchParams.get('state');
  const out = await completeAuthorization({
    store,
    env,
    code: 'the-code',
    state,
    fetcher,
    log: () => {},
  });
  return { store, out, authorizeUrl };
};

test('the id_token email names the account and no user-info call is made', async () => {
  const fetcher = scriptedFetcher(() =>
    token({ id_token: jwt({ sub: 'u1', email: 'me@example.com' }) }),
  );
  const { store, out, authorizeUrl } = await connect(fetcher);
  assert.equal(out.result, 'connected');
  assert.equal(fetcher.calls.length, 1);
  assert.equal(
    fetcher.calls[0].url,
    'https://auth.worksmobile.com/oauth2/v2.0/token',
  );
  assert.equal(new URL(authorizeUrl).searchParams.has('code_challenge'), false);
  const [conn] = [...store.connections.values()];
  assert.deepEqual(
    [conn.accountRef, conn.scopes],
    ['me@example.com', ['openid', 'email', 'calendar.read', 'task.read']],
  );
});

test('the id_token sub names the account when there is no email', async () => {
  const { store } = await connect(
    scriptedFetcher(() => token({ id_token: jwt({ sub: 'u1' }) })),
  );
  assert.equal([...store.connections.values()][0].accountRef, 'u1');
});

test('a missing or malformed id_token fails the connection', async () => {
  for (const id_token of [undefined, 'garbage', 'a.!!!.c', jwt({ aud: 'x' })]) {
    const { store, out } = await connect(
      scriptedFetcher(() => token({ id_token })),
    );
    assert.equal(out.result, 'failed', String(id_token));
    assert.deepEqual(
      [...store.connections.values()].filter((c) => c.status === 'active'),
      [],
    );
  }
});

const expired = async (store) =>
  (
    await store.upsertConnection({
      workspaceId: 'w1',
      provider: 'naverworks',
      integration: 'naverworks',
      label: 'me',
      accountRef: 'me@example.com',
      scopes: [],
      tokens: {
        accessToken: 'old',
        refreshToken: 'old-ref',
        expiresAt: new Date(Date.now() - 10).toISOString(),
      },
    })
  ).id;
const refresh = async (store, id, fetcher) =>
  createTokenRefresher().freshAccessToken({
    store,
    workspaceId: 'w1',
    connection: await store.getConnection('w1', id),
    fetcher,
    log: () => {},
  });

test('a refresh uses the token endpoint and a rejected one needs reauth', async () => {
  const store = fakeStore({ app: APP });
  const ok = scriptedFetcher(() =>
    jsonResponse({ access_token: 'new', expires_in: 3600 }),
  );
  assert.deepEqual(await refresh(store, await expired(store), ok), {
    accessToken: 'new',
  });
  assert.equal(
    ok.calls[0].url,
    'https://auth.worksmobile.com/oauth2/v2.0/token',
  );
  assert.equal(
    new URLSearchParams(String(ok.calls[0].init.body)).get('grant_type'),
    'refresh_token',
  );
  const id = await expired(store);
  const bad = scriptedFetcher(() =>
    jsonResponse({ error: 'invalid_grant' }, 400),
  );
  assert.deepEqual(await refresh(store, id, bad), {
    error: 'connection_expired',
  });
});
