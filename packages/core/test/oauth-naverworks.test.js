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
const ISS = 'https://auth.worksmobile.com';
const valid = () => ({
  iss: ISS,
  aud: 'wid',
  exp: Math.floor(Date.now() / 1000) + 3600,
  sub: 'u1',
});
// A token with the claims every check needs; `claims` overrides them (an undefined value drops one).
const jwt = (claims) =>
  `${btoa('{"alg":"RS256"}')}.${btoa(JSON.stringify({ ...valid(), ...claims }))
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
    token({ id_token: jwt({ email: 'me@example.com' }) }),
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
    scriptedFetcher(() => token({ id_token: jwt({}) })),
  );
  assert.equal([...store.connections.values()][0].accountRef, 'u1');
});

test('an id_token that is missing, malformed or fails a claim check fails the connection', async () => {
  const good = jwt({});
  const [head, body] = good.split('.');
  const refused = {
    missing: undefined,
    garbage: 'garbage',
    'bad base64': 'a.!!!.c',
    'two segments': `${head}.${body}`,
    'four segments': `${good}.x`,
    'wrong issuer': jwt({ iss: 'https://evil.example' }),
    'no issuer': jwt({ iss: undefined }),
    'wrong audience': jwt({ aud: 'other' }),
    'audience list without us': jwt({ aud: ['a', 'b'] }),
    'no audience': jwt({ aud: undefined }),
    expired: jwt({ exp: Math.floor(Date.now() / 1000) - 3600 }),
    'no expiry': jwt({ exp: undefined }),
    'expiry as text': jwt({ exp: '9999999999' }),
    'no subject': jwt({ sub: undefined }),
    'empty subject': jwt({ sub: '' }),
  };
  for (const [name, id_token] of Object.entries(refused)) {
    const { store, out } = await connect(
      scriptedFetcher(() => token({ id_token })),
    );
    assert.equal(out.result, 'failed', name);
    assert.deepEqual(
      [...store.connections.values()].filter((c) => c.status === 'active'),
      [],
      name,
    );
  }
});

test('an audience list holding the client id, and a small clock skew, are accepted', async () => {
  for (const claims of [
    { aud: ['other', 'wid'] },
    { exp: Math.floor(Date.now() / 1000) - 30 },
  ]) {
    const { out } = await connect(
      scriptedFetcher(() => token({ id_token: jwt(claims) })),
    );
    assert.equal(out.result, 'connected');
  }
});

test('a forged token cannot replace an existing connection on reconnect', async () => {
  const store = fakeStore({ app: APP });
  const flow = async (id_token) => {
    const { authorizeUrl } = await startAuthorization({
      store,
      env,
      workspaceId: 'w1',
      provider: 'naverworks',
    });
    return completeAuthorization({
      store,
      env,
      code: 'c',
      state: new URL(authorizeUrl).searchParams.get('state'),
      fetcher: scriptedFetcher(() => token({ id_token })),
      log: () => {},
    });
  };
  assert.equal(
    (await flow(jwt({ email: 'me@example.com' }))).result,
    'connected',
  );
  const forged = jwt({ email: 'me@example.com', iss: 'https://evil.example' });
  assert.equal((await flow(forged)).result, 'failed');
  assert.deepEqual(
    [...store.connections.values()]
      .filter((c) => c.accountRef)
      .map((c) => [c.accountRef, c.status]),
    [['me@example.com', 'active']],
  );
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

test('two refreshers on one rotating connection: the loser waits, then uses the winner tokens instead of marking it', async () => {
  const store = fakeStore({ app: APP });
  const id = await expired(store);
  const connection = await store.getConnection('w1', id);
  let calls = 0;
  const fetcher = scriptedFetcher(() =>
    ++calls === 1
      ? jsonResponse({
          access_token: 'winner',
          refresh_token: 'r2',
          expires_in: 3600,
        })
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
  assert.deepEqual(await Promise.all([run(), run()]), [
    { accessToken: 'winner' },
    { accessToken: 'winner' },
  ]);
  assert.equal((await store.getConnection('w1', id)).status, 'active');
});
