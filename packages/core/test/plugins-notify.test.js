// The plugin `notify` hook (plugins.js), called when a write is held for approval (#49).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteStore } from '@gorihq/storage/sqlite';
import { generateKey, parseKeyRing } from '@gorihq/storage/crypto';
import { workspaceDeps } from '../src/app.js';
import { usePlugins } from '../src/plugins.js';
import { hasOlderPendingApproval } from '../src/approvals.js';
import { useIntegrations } from '../src/catalog.js';
import { checkPublicHttpsUrl } from '../src/webhooks.js';

const ORIGIN = 'https://gori.test';
const INPUT = { corp_code: '00126380' };

async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gori-notify-'));
  const store = openSqliteStore(join(dir, 'gori.sqlite'), {
    keyRing: await parseKeyRing(`k1:${generateKey()}`),
  });
  t.after(async () => {
    usePlugins([]);
    await store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const ws = await store.createWorkspace('Acme');
  const key = await store.addProviderCredentials(ws.id, 'dart', 'Main', {
    apiKey: 'k',
  });
  const apiKey = await store.createApiKey(ws.id, 'agent');
  const logs = [];
  const pending = [];
  const deps = async (mailer) =>
    workspaceDeps({
      principal: {
        kind: 'workspace',
        workspaceId: ws.id,
        apiKeyId: apiKey.id,
        integrations: new Set(['dart']),
      },
      store,
      env: { GORI_PUBLIC_URL: ORIGIN },
      userId: '',
      log: (line) => logs.push(line),
      mailer,
      waitUntil: (promise) => pending.push(promise),
    });
  let n = 0;
  const hold = async (args = {}, mailer) => {
    // Two writes held in the same millisecond are ordered by random id.
    await new Promise((resolve) => setTimeout(resolve, 5));
    return (await deps(mailer)).approvals.create({
      toolId: 'dart.get_company',
      connectionId: key.id,
      input: INPUT,
      idempotencyKey: `k-${(n += 1)}`,
      fingerprint: 'f',
      approver: 'members',
      ...args,
    });
  };
  return { store, ws, key, hold, logs, pending };
}

test('notify gets the event for every plugin, with the member link and the key label, never the input', async (t) => {
  const { hold, ws, pending } = await setup(t);
  const events = [];
  const spy = (name) => ({
    name,
    notify: (event) => {
      events.push([name, event]);
    },
  });
  usePlugins([spy('one'), { name: 'quiet' }, spy('two')]);
  const created = await hold();
  await Promise.all(pending);
  assert.deepEqual(
    events.map(([name]) => name),
    ['one', 'two'],
  );
  const [, event] = events[0];
  assert.deepEqual(
    Object.keys(event).sort(),
    [
      'approvalId',
      'approver',
      'connectionLabel',
      'env',
      'expiresAt',
      'fetch',
      'log',
      'store',
      'toolId',
      'type',
      'url',
      'waitUntil',
      'workspaceId',
    ].sort(),
  );
  assert.equal(event.type, 'approval.requested');
  assert.equal(event.workspaceId, ws.id);
  assert.equal(event.approvalId, created.id);
  assert.equal(event.toolId, 'dart.get_company');
  assert.equal(event.connectionLabel, 'Main');
  assert.equal(event.approver, 'members');
  assert.equal(event.expiresAt, created.expiresAt);
  assert.equal(
    event.url,
    `${ORIGIN}/dashboard/#/workspaces/${ws.id}?tab=approvals&approval=${created.id}`,
  );
  assert.ok(
    !JSON.stringify({ ...event, store: 0, env: 0 }).includes('00126380'),
  );
});

test('an owner approval reaches notify without a url, so its bearer link never leaves core', async (t) => {
  const { hold, store, ws, pending } = await setup(t);
  const events = [];
  usePlugins([{ name: 'spy', notify: (event) => events.push(event) }]);
  await store.upsertConnection({
    workspaceId: ws.id,
    provider: 'kakao',
    integration: 'kakao',
    label: 'me',
    accountRef: 'k-1',
    scopes: [],
    tokens: {
      accessToken: 'a',
      refreshToken: 'r',
      expiresAt: '2030-01-01T00:00:00.000Z',
    },
  });
  const [connection] = await store.listConnections(ws.id);
  await hold({
    toolId: 'kakao.list_calendars',
    connectionId: connection.id,
    approver: 'owner',
  });
  await Promise.all(pending);
  assert.equal(events.length, 1);
  assert.equal(events[0].approver, 'owner');
  assert.equal(events[0].url, undefined);
  assert.equal(events[0].connectionLabel, null);
});

test('a plugin that throws is logged by name and error name only; the others and the call go on', async (t) => {
  const { hold, logs, pending } = await setup(t);
  const seen = [];
  usePlugins([
    {
      name: 'broken',
      notify: async () => {
        throw new RangeError('https://secret.example/hook leaked');
      },
    },
    { name: 'sync', notify: () => assert.fail('x') },
    { name: 'fine', notify: (event) => seen.push(event.approvalId) },
  ]);
  const created = await hold();
  assert.ok(created.id);
  await Promise.all(pending);
  assert.deepEqual(seen, [created.id]);
  assert.deepEqual(logs.sort(), [
    'plugin_notify_failed plugin=broken error=RangeError',
    'plugin_notify_failed plugin=sync error=AssertionError',
  ]);
});

test('notify runs without a mailer, after the call returns, and never delays it', async (t) => {
  const { hold, pending } = await setup(t);
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  let finished = false;
  usePlugins([
    {
      name: 'slow',
      notify: async () => {
        await gate;
        finished = true;
      },
    },
  ]);
  const created = await hold({}, undefined);
  assert.ok(created.id);
  assert.equal(finished, false);
  release();
  await Promise.all(pending);
  assert.equal(finished, true);
});

test('with no plugin that notifies, a held write behaves as before', async (t) => {
  const { hold, pending } = await setup(t);
  usePlugins([{ name: 'plain' }]);
  assert.ok((await hold()).id);
  assert.deepEqual(pending, []);
});

test('hasOlderPendingApproval: true only while an older member approval waits', async (t) => {
  const { hold, store, ws } = await setup(t);
  const first = await hold();
  const second = await hold();
  assert.equal(await hasOlderPendingApproval(store, ws.id, first.id), false);
  assert.equal(await hasOlderPendingApproval(store, ws.id, second.id), true);
  await store.settleApproval(ws.id, first.id, {
    from: 'pending',
    to: 'denied',
  });
  assert.equal(await hasOlderPendingApproval(store, ws.id, second.id), false);
});

test('checkPublicHttpsUrl returns the URL and refuses local or non-https ones without echoing them', () => {
  assert.equal(
    checkPublicHttpsUrl(' https://hooks.example.com/a ').hostname,
    'hooks.example.com',
  );
  for (const bad of [
    'http://hooks.example.com/',
    'https://localhost/',
    'https://u:p@hooks.example.com/',
    'https://[::1]/',
    '',
    7,
  ])
    assert.throws(
      () => checkPublicHttpsUrl(bad),
      (error) =>
        error instanceof RangeError &&
        !(bad && error.message.includes(`${bad}`)),
    );
});

test('the startup config may list plugins: the catalog accepts the key and checks it', () => {
  assert.doesNotThrow(() => useIntegrations({ integrations: [], plugins: [] }));
  assert.throws(
    () => useIntegrations({ integrations: [], plugins: 'chat' }),
    /plugins must be an array/,
  );
  useIntegrations({ integrations: [] });
});
