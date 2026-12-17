// GET /v1/tools and MCP tools/list list only what the workspace can run now (ready.js), on a real SQLite store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteStore } from '@gorihq/storage/sqlite';
import { generateKey, parseKeyRing } from '@gorihq/storage/crypto';
import { handleRequest } from '../src/app.js';
import { tools as catalog } from '../src/catalog.js';

const TOKENS = { operator: 'operator-key' };
const ORIGIN = 'https://gori.test';

async function setup(t, scope) {
  const dir = mkdtempSync(join(tmpdir(), 'gori-listing-'));
  const store = openSqliteStore(join(dir, 'gori.sqlite'), {
    keyRing: await parseKeyRing(`k1:${generateKey()}`),
  });
  t.after(async () => {
    await store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const workspace = await store.createWorkspace('W');
  const googleApp = (enabled) =>
    store.setOAuthProvider('google', {
      clientId: 'c',
      clientSecret: 's',
      scopes: [],
      enabled,
    });
  await googleApp(true);
  const { token } = await store.createApiKey(workspace.id, 'k', { scope });
  const send = (path, { key = token, user, body } = {}) =>
    handleRequest(
      new Request(`${ORIGIN}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          authorization: `Bearer ${key}`,
          ...(user ? { 'gori-user-id': user } : {}),
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      { GORI_API_KEY: TOKENS.operator, GORI_PUBLIC_URL: ORIGIN },
      { store, log: () => {} },
    );
  const providers = async (path = '/v1/tools', options) =>
    [
      ...new Set(
        (await (await send(path, options)).json()).tools.map(
          (tool) => tool.provider,
        ),
      ),
    ].sort();
  const mcpNames = async (options) =>
    (
      await (
        await send('/mcp', {
          ...options,
          body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        })
      ).json()
    ).result.tools.map((tool) => tool.name);
  // An OAuth account of `integration` for `userId` ('' is the workspace's), active, or left pending with `{ pending: true }`.
  const connect = async (
    integration,
    userId = '',
    { pending = false, oauthApp = null } = {},
  ) => {
    const { id } = await store.createPendingConnection({
      workspaceId: workspace.id,
      userId,
      provider: 'google',
      integration,
      requestedLabel: 'a',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      oauthApp,
      oauthClientId: oauthApp ? 'c' : null,
    });
    if (pending) return id;
    await store.activateConnection({
      workspaceId: workspace.id,
      connectionId: id,
      accountRef: `${userId}@example.com`,
      scopes: [],
      tokens: { accessToken: 'x', refreshToken: 'r' },
      label: 'a',
    });
    return id;
  };
  return { store, workspace, send, providers, mcpNames, connect, googleApp };
}

test('a key integration is listed only with a platform key or a saved key of the workspace', async (t) => {
  const { store, workspace, providers, mcpNames } = await setup(t);
  assert.deepEqual(await providers(), ['hwp', 'law']);
  await store.setPlatformCredentials('kakao_search', { restApiKey: 'p' });
  assert.deepEqual(await providers(), ['hwp', 'kakao_search', 'law']);
  await store.addProviderCredentials(workspace.id, 'dart', 'main', {
    apiKey: 'd',
  });
  assert.deepEqual(await providers(), ['dart', 'hwp', 'kakao_search', 'law']);
  assert.ok((await mcpNames()).includes('dart_get_company'));
  assert.ok(!(await mcpNames()).includes('gmail_search_messages'));
});

test('a workspace pinned to the platform key or to its own key follows that source only', async (t) => {
  const { store, workspace, providers } = await setup(t);
  await store.setPlatformCredentials('kakao_search', { restApiKey: 'p' });
  await store.addProviderCredentials(workspace.id, 'dart', 'main', {
    apiKey: 'd',
  });
  await store.setWorkspaceKeySource(workspace.id, 'kakao_search', 'own');
  await store.setWorkspaceKeySource(workspace.id, 'dart', 'platform');
  assert.deepEqual(await providers(), ['hwp', 'law']);
});

test('an OAuth integration is listed for the end user who has an account, also one that needs reconnecting', async (t) => {
  const { store, workspace, providers, mcpNames, connect } = await setup(t);
  assert.ok(!(await providers()).includes('gmail'));
  const id = await connect('gmail');
  assert.deepEqual(await providers(), ['gmail', 'hwp', 'law']);
  assert.ok((await mcpNames()).includes('gmail_search_messages'));
  // Another end user's account does not count, and neither does the workspace's for an end user.
  assert.deepEqual(await providers('/v1/tools', { user: 'u1' }), [
    'hwp',
    'law',
  ]);
  await connect('gmail', 'u1');
  assert.deepEqual(await providers('/v1/tools', { user: 'u1' }), [
    'gmail',
    'hwp',
    'law',
  ]);
  assert.deepEqual(await providers('/v1/tools', { user: 'u2' }), [
    'hwp',
    'law',
  ]);
  assert.ok((await mcpNames({ user: 'u1' })).includes('gmail_search_messages'));
  assert.ok(
    !(await mcpNames({ user: 'u2' })).includes('gmail_search_messages'),
  );
  // Needs reconnecting still counts: the call says so.
  assert.ok(await store.markConnectionAppChanged(workspace.id, id));
  assert.deepEqual(await providers(), ['gmail', 'hwp', 'law']);
});

test('?all=true lists every tool the key may use', async (t) => {
  const { providers, send } = await setup(t);
  assert.deepEqual(await providers(), ['hwp', 'law']);
  const all = (await (await send('/v1/tools?all=true')).json()).tools;
  assert.equal(all.length, catalog.length);
});

test('a key scope still narrows the listing', async (t) => {
  const { store, providers, mcpNames, send } = await setup(t, ['dart.*']);
  await store.setPlatformCredentials('kakao_search', { restApiKey: 'p' });
  assert.deepEqual(await providers(), []);
  await store.setPlatformCredentials('dart', { apiKey: 'd' });
  assert.deepEqual(await providers(), ['dart']);
  assert.ok((await mcpNames()).every((name) => name.startsWith('dart_')));
  const all = (await (await send('/v1/tools?all=true')).json()).tools;
  assert.ok(all.every((tool) => tool.provider === 'dart'));
});

test('custom MCP tools stay listed', async (t) => {
  const { store, send, mcpNames } = await setup(t);
  store.listCustomMcpServers = async () => [
    {
      id: 's1',
      slug: 'acme',
      name: 'Acme',
      tools: [{ name: 'look', inputSchema: { type: 'object' } }],
    },
  ];
  const listed = (await (await send('/v1/tools')).json()).tools;
  assert.deepEqual(
    listed.map((tool) => tool.id),
    [
      ...listed
        .filter((tool) => ['law', 'hwp'].includes(tool.provider))
        .map((tool) => tool.id),
      'mcp.acme.look',
    ],
  );
  assert.ok((await mcpNames()).includes('mcp_acme_look'));
});

test('the operator key keeps the full list', async (t) => {
  const { send } = await setup(t);
  const response = await send('/v1/tools', { key: TOKENS.operator });
  assert.equal((await response.json()).tools.length, catalog.length);
});

test('a store failure fails the listing instead of showing a wrong one', async (t) => {
  const { store, send } = await setup(t);
  store.listProviderCredentials = async () => {
    throw new Error('down');
  };
  // handleRequest rethrows; createHandler turns it into a 500.
  await assert.rejects(() => send('/v1/tools'), /down/);
  assert.equal((await send('/v1/tools?all=true')).status, 200);
});

test('a sign-in that never finished, or an account on a turned-off Gori app, does not list the tools', async (t) => {
  const { providers, connect, googleApp } = await setup(t);
  await connect('gmail', '', { pending: true });
  assert.deepEqual(await providers(), ['hwp', 'law']);
  await connect('gmail');
  assert.deepEqual(await providers(), ['gmail', 'hwp', 'law']);
  await googleApp(false);
  assert.deepEqual(await providers(), ['hwp', 'law']);
  // An account made through the workspace's own app does not depend on the Gori app.
  await connect('youtube', '', { oauthApp: 'workspace' });
  assert.deepEqual(await providers(), ['hwp', 'law', 'youtube']);
});
