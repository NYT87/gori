import test from 'node:test';
import assert from 'node:assert/strict';
import { useIntegrations } from '../src/catalog.js';
import {
  startAuthorization,
  completeAuthorization,
} from '../src/oauth/flow.js';
import { fakeStore, scriptedFetcher, jsonResponse } from './oauth-helpers.js';

// Granted scopes are split on spaces; only Naver Works' style also splits on commas.
const env = { GORI_PUBLIC_URL: 'https://gori.example' };
const acme = {
  id: 'acme',
  kind: 'oauth',
  name: { en: 'Acme', ko: '애크미' },
  oauth: {
    title: 'Acme',
    authUrl: 'https://acme.test/authorize',
    tokenUrl: 'https://acme.test/token',
    userinfoUrl: 'https://acme.test/me',
    allowedScopes: ['read,detail', 'other'],
  },
  tools: [
    {
      access: 'read',
      id: 'acme.get_thing',
      title: 'Acme thing',
      summary: 'Read one thing.',
      description: '물건',
      scope: 'read,detail',
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: { type: 'object', properties: { id: { type: 'string' } } },
      parse: (input) => input,
      run: async () => ({ status: 200, data: {}, providerAttempts: 1 }),
    },
  ],
};

test('a plugin scope that contains a comma is kept whole when granted', async () => {
  useIntegrations([acme]);
  const store = fakeStore({
    app: {
      provider: 'acme',
      clientId: 'cid',
      clientSecret: 'cs',
      scopes: ['read,detail', 'other'],
      enabled: true,
    },
  });
  const { authorizeUrl } = await startAuthorization({
    store,
    env,
    workspaceId: 'w1',
    provider: 'acme',
  });
  const out = await completeAuthorization({
    store,
    env,
    code: 'c',
    state: new URL(authorizeUrl).searchParams.get('state'),
    fetcher: scriptedFetcher(
      () =>
        jsonResponse({
          access_token: 'a',
          refresh_token: 'r',
          expires_in: 3600,
          scope: 'read,detail other',
        }),
      () => jsonResponse({ email: 'me@example.com' }),
    ),
    log: () => {},
  });
  assert.equal(out.result, 'connected');
  const [conn] = [...store.connections.values()].filter(
    (c) => c.status === 'active',
  );
  assert.deepEqual(conn.scopes, ['read,detail', 'other']);
});
