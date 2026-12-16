// Chat alerts end to end on a real SQLite store with a fake fetch: never the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import builtIn from '@gorihq/integrations';
import { openSqliteStore } from '@gorihq/storage/sqlite';
import { createAdmin } from '@gorihq/storage/admin';
import { createD1Store } from '@gorihq/storage/d1';
import { d1Binding } from '@gorihq/storage/test/d1-double';
import { generateKey, parseKeyRing } from '@gorihq/storage/crypto';
import { useIntegrations } from '@gorihq/core/catalog';
import { createHandler } from '@gorihq/core/handler';
import { storeOptions, usePlugins } from '@gorihq/core/plugins';
import { tools } from '@gorihq/core/tools';
import chatNotify, { discord, slack, telegram } from '../src/index.js';

useIntegrations(builtIn);
const ORIGIN = 'https://gori.test';
const KEYED = 'dart.get_company';
const catalog = tools.map((tool) =>
  tool.id === KEYED ? { ...tool, access: 'write', approval: 'required' } : tool,
);
const INPUT = { corp_code: '00126380' };
const HOOK = 'https://hooks.slack.com/services/T000/B000/SECRETSECRET1234';
const DISCORD = 'https://discord.com/api/webhooks/123/DISCORDTOKEN5678';
const BOT = '123456:ABC-DEF_botTOKENsecret';
const message = (over = {}) => ({
  workspaceName: 'Acme',
  toolId: KEYED,
  connectionLabel: 'Main',
  url: `${ORIGIN}/dashboard/#/workspaces/w?tab=approvals&approval=apr_1`,
  ...over,
});

async function setup(t, { ring, fetchStatus = () => 200 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gori-chat-'));
  const path = join(dir, 'gori.sqlite');
  const keyRing = ring ?? (await parseKeyRing(`k1:${generateKey()}`));
  const posts = [];
  const logs = [];
  // Core's own `log` is console.error; the plugin's failure lines must carry no secret.
  const original = console.error;
  console.error = (...args) => logs.push(args.join(' '));
  t.after(() => {
    console.error = original;
  });
  const fetcher = async (url, init) => {
    if (String(url).includes('opendart'))
      return Response.json({ status: '000', corp_name: 'Acme' });
    posts.push({ url: String(url), init, body: JSON.parse(init.body) });
    return new Response('provider body with secrets', {
      status: fetchStatus(String(url)),
    });
  };
  const plugin = chatNotify({
    channels: [slack, discord, telegram],
    fetch: fetcher,
  });
  const open = (ringToUse = keyRing) =>
    openSqliteStore(path, { keyRing: ringToUse, ...storeOptions([plugin]) });
  const store = open();
  t.after(async () => {
    usePlugins([]);
    await store.close().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  });
  const handle = createHandler(
    { GORI_PUBLIC_URL: ORIGIN },
    {
      store,
      fetcher,
      catalog,
      plugins: [plugin],
      log: (line) => logs.push(line),
      createAudit: (actor) => createAdmin(store, { actor }),
    },
  );
  const ws = await store.createWorkspace('Acme');
  const other = await store.createWorkspace('Other');
  const { user } = await store.addMember(ws.id, 'me@acme.test', {
    addedBy: 'admin-key',
  });
  await store.addMember(other.id, 'stranger@other.test', {
    addedBy: 'admin-key',
  });
  const key = await store.addProviderCredentials(ws.id, 'dart', 'Main', {
    apiKey: 'dart-key',
  });
  const apiKey = await store.createApiKey(ws.id, 'agent');
  const cookieFor = async (email) =>
    `__Host-gori_session=${(await store.signIn(email)).token}`;
  const cookie = await cookieFor('me@acme.test');
  const strangerCookie = await cookieFor('stranger@other.test');
  const pending = [];
  const call = async (method, route, { body, as = cookie } = {}) => {
    const headers = { cookie: as };
    if (method !== 'GET') {
      headers.origin = ORIGIN;
      headers['content-type'] = 'application/json';
    }
    const response = await handle(
      new Request(`${ORIGIN}/v1/dashboard/${route}`, {
        method,
        headers,
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      }),
      { waitUntil: (promise) => pending.push(promise) },
    );
    await Promise.all(pending);
    return response;
  };
  // A write on the workspace's saved key, held for its members.
  let n = 0;
  const hold = async () => {
    // Two writes held in the same millisecond are ordered by random id.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const response = await handle(
      new Request(`${ORIGIN}/v1/tools/${KEYED}/execute`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey.token}`,
          'content-type': 'application/json',
          'idempotency-key': `held-${(n += 1)}`,
        },
        body: JSON.stringify({ input: INPUT }),
      }),
      { waitUntil: (promise) => pending.push(promise) },
    );
    await Promise.all(pending);
    return { http: response.status, ...(await response.json()) };
  };
  const add = (body, over = {}) =>
    call('POST', `workspaces/${ws.id}/chat/destinations`, {
      body,
      ...over,
    });
  return {
    store,
    open,
    plugin,
    ws,
    other,
    user,
    key,
    apiKey,
    call,
    hold,
    add,
    posts,
    logs,
    cookie,
    strangerCookie,
    dir,
  };
}
const slackBody = (label = '#approvals') => ({
  app: 'slack',
  label,
  secrets: { url: HOOK },
});

test('the apps shape their payload: Slack escapes, Discord allows no mention, Telegram sends plain text', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  };
  const nasty = message({
    workspaceName: '<!channel> & @everyone\nnew line',
    connectionLabel: '<@U1>'.repeat(60),
  });
  assert.deepEqual(
    await slack.send({ message: nasty, secrets: { url: HOOK }, fetch }),
    { ok: true },
  );
  const text = calls[0].body.text;
  assert.ok(!text.includes('<!channel>') && !text.includes('<@U1>'));
  assert.ok(text.includes('&lt;!channel&gt; &amp; @everyone new line'));
  assert.ok(text.includes(`<${nasty.url.replace(/&/g, '&amp;')}|`));
  assert.ok(!text.includes(INPUT.corp_code));
  // A label is bounded to 100 characters.
  assert.ok(text.length < 700);
  assert.equal(calls[0].init.redirect, 'manual');
  assert.ok(calls[0].init.signal);

  await discord.send({
    message: nasty,
    secrets: { url: DISCORD },
    fetch,
  });
  assert.deepEqual(calls[1].body.allowed_mentions, { parse: [] });
  assert.ok(calls[1].body.content.includes(nasty.url));
  assert.ok(calls[1].body.content.length <= 2000);
  // A label cannot become a Markdown link that hides its address.
  await discord.send({
    message: message({ connectionLabel: '[Approve](https://evil.test)' }),
    secrets: { url: DISCORD },
    fetch,
  });
  assert.ok(
    calls.pop().body.content.includes('\\[Approve\\]\\(https://evil.test\\)'),
  );

  await telegram.send({
    message: nasty,
    secrets: { botToken: BOT, chatId: '-1001' },
    fetch,
  });
  assert.equal(calls[2].url, `https://api.telegram.org/bot${BOT}/sendMessage`);
  assert.equal(calls[2].body.chat_id, '-1001');
  assert.equal(calls[2].body.parse_mode, undefined);
  assert.ok(calls[2].body.text.includes(nasty.url));
});

test('a send answers a short code and never the provider body; redirects and bad hosts are not followed', async () => {
  const answer = (status) => async () =>
    new Response('secret provider body', { status });
  for (const [fetch, error] of [
    [answer(500), 'http_500'],
    [answer(302), 'http_302'],
    [
      async () => {
        throw new TypeError(`connect to ${HOOK} failed`);
      },
      'network_error',
    ],
    [
      async () => {
        throw Object.assign(new Error('x'), { name: 'TimeoutError' });
      },
      'timeout',
    ],
  ])
    assert.deepEqual(
      await slack.send({
        message: message(),
        secrets: { url: HOOK },
        fetch,
      }),
      { ok: false, error },
    );
  let called = false;
  const spy = async () => {
    called = true;
    return new Response(null);
  };
  for (const url of [
    'http://hooks.slack.com/x',
    'https://localhost/x',
    'https://10.0.0.1/x',
    'https://intranet/x',
  ])
    assert.deepEqual(
      await slack.send({ message: message(), secrets: { url }, fetch: spy }),
      { ok: false, error: 'url_not_allowed' },
    );
  assert.equal(called, false);
});

test('a held write posts once to every destination with the tool, key label and review link, never the input', async (t) => {
  const { add, hold, posts } = await setup(t);
  assert.equal((await add(slackBody())).status, 200);
  assert.equal(
    (
      await add({
        app: 'telegram',
        label: 'ops',
        secrets: { botToken: BOT, chatId: '42' },
      })
    ).status,
    200,
  );
  const held = await hold();
  assert.equal(held.http, 202);
  assert.equal(posts.length, 2);
  const slackPost = posts.find((post) => post.url === HOOK);
  assert.ok(slackPost.body.text.includes(KEYED));
  assert.ok(slackPost.body.text.includes('(Main)'));
  assert.ok(slackPost.body.text.includes('Acme'));
  assert.ok(slackPost.body.text.includes(held.approval_id));
  for (const post of posts) assert.ok(!post.init.body.includes('00126380'));
  // A second write held while the first waits is not posted again; once nothing older waits, the next one is.
  assert.equal((await hold()).http, 202);
  assert.equal(posts.length, 2);
});

test('one message per batch: after the first is decided the next held write posts again', async (t) => {
  const { add, hold, posts, store, ws } = await setup(t);
  await add(slackBody());
  const first = await hold();
  const second = await hold();
  assert.equal(posts.length, 1);
  for (const row of [first, second])
    await store.settleApproval(ws.id, row.approval_id, {
      from: 'pending',
      to: 'denied',
    });
  await hold();
  assert.equal(posts.length, 2);
});

test('an owner approval carries no url and is never posted, even when a plugin is handed one', async (t) => {
  const { add, store, ws, plugin, posts } = await setup(t);
  await add(slackBody());
  await plugin.notify({
    type: 'approval.requested',
    workspaceId: ws.id,
    approvalId: 'apr_x',
    toolId: KEYED,
    connectionLabel: null,
    approver: 'owner',
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    url: undefined,
    store,
    fetch: async () => assert.fail('must not send'),
    log: () => {},
  });
  await plugin.notify({
    type: 'approval.requested',
    workspaceId: ws.id,
    approvalId: 'apr_x',
    toolId: KEYED,
    approver: 'owner',
    url: 'https://gori.test/approve?token=bearer',
    store,
    fetch: async () => assert.fail('must not send'),
    log: () => {},
  });
  assert.equal(posts.length, 0);
});

test('a failed send goes to the outbox, is retried by background, and is dropped at expiry', async (t) => {
  let status = 500;
  const { add, hold, posts, store, plugin, ws, logs } = await setup(t, {
    fetchStatus: () => status,
  });
  await add(slackBody());
  const held = await hold();
  assert.equal(posts.length, 1);
  const outbox = () =>
    store.chatClaim({
      nowIso: new Date(Date.now() + 3600000).toISOString(),
      untilIso: new Date(Date.now() + 7200000).toISOString(),
    });
  const run = (now, fetch) =>
    plugin.background({ store, fetch, now, log: (line) => logs.push(line) });
  const fetcher = async (url, init) => {
    posts.push({ url, body: JSON.parse(init.body) });
    return new Response(null, { status });
  };
  // Not due yet: nothing is sent.
  assert.deepEqual(await run(Date.now(), fetcher), {
    sent: 0,
    retried: 0,
    resealed: 0,
  });
  assert.equal(posts.length, 1);
  // Due and still failing: retried later, not lost.
  const due = Date.now() + 61000;
  assert.deepEqual(await run(due, fetcher), {
    sent: 0,
    retried: 1,
    resealed: 0,
  });
  assert.equal(posts.length, 2);
  // Due and the chat app is back: sent once and removed.
  status = 200;
  assert.equal((await run(due + 61000, fetcher)).sent, 1);
  assert.equal(posts.length, 3);
  assert.equal((await run(due + 200000, fetcher)).sent, 0);
  assert.equal(posts.length, 3);
  assert.equal((await outbox()).length, 0);

  // Failing until the approval expires: dropped, never sent after expiry.
  status = 500;
  const next = await hold().then(async () => {
    // hold() above settles nothing: the first approval is still pending, so no message; settle it and hold again.
    await store.settleApproval(ws.id, held.approval_id, {
      from: 'pending',
      to: 'denied',
    });
    return hold();
  });
  const count = posts.length;
  const expiry = Date.parse(next.expires_at);
  assert.equal((await run(expiry + 1000, fetcher)).sent, 0);
  assert.equal(posts.length, count);
  assert.equal((await outbox()).length, 0);
  // No log line has the webhook URL or its token.
  assert.ok(logs.every((line) => !line.includes('SECRETSECRET')));
  assert.ok(logs.some((line) => line.startsWith('chat_send_failed')));
});

test('a batch of retries is sent side by side, so it ends inside its claim', async (t) => {
  const { add, hold, store, plugin } = await setup(t, {
    fetchStatus: () => 500,
  });
  await add(slackBody('a'));
  await add(slackBody('b'));
  await hold();
  let open = 0;
  let most = 0;
  const { sent } = await plugin.background({
    store,
    now: Date.now() + 61000,
    log: () => {},
    fetch: async () => {
      most = Math.max(most, (open += 1));
      await new Promise((resolve) => setTimeout(resolve, 50));
      open -= 1;
      return new Response(null, { status: 200 });
    },
  });
  assert.equal(sent, 2);
  assert.equal(most, 2);
});

test('background drops rows whose approval was decided, and rows go with a removed destination or workspace', async (t) => {
  const { add, hold, posts, store, plugin, ws, call, other } = await setup(t, {
    fetchStatus: () => 500,
  });
  const first = (await (await add(slackBody('a'))).json()).id;
  await add(slackBody('b'));
  const held = await hold();
  assert.equal(posts.length, 2);
  const rows = () =>
    store.chatClaim({
      nowIso: new Date(Date.now() + 3600000).toISOString(),
      untilIso: new Date(Date.now() + 7200000).toISOString(),
    });
  // Removing a destination drops its outbox rows.
  assert.equal(
    (await call('DELETE', `workspaces/${ws.id}/chat/destinations/${first}`))
      .status,
    204,
  );
  const left = await rows();
  assert.equal(left.length, 1);
  assert.notEqual(left[0].destination_id, first);
  // A decided approval's row is dropped by the next background run.
  await store.settleApproval(ws.id, held.approval_id, {
    from: 'pending',
    to: 'approved',
  });
  const far = Date.now() + 120000;
  const sent = [];
  const result = await plugin.background({
    store,
    now: far,
    fetch: async (url) => {
      sent.push(url);
      return new Response(null);
    },
    log: () => {},
  });
  assert.deepEqual([result.sent, sent.length], [0, 0]);
  assert.equal(
    (
      await store.chatClaim({
        nowIso: new Date(far + 3600000).toISOString(),
        untilIso: new Date(far + 7200000).toISOString(),
      })
    ).length,
    0,
  );
  // Deleting a workspace cleans up both tables.
  await store.chatAddDestination(other.id, {
    app: 'slack',
    label: 'x',
    secrets: { url: HOOK },
    preview: { url: '••••' },
  });
  await store.chatEnqueue({
    workspaceId: other.id,
    destinationId: (await store.chatListDestinations(other.id))[0].id,
    approvalId: 'apr_z',
    toolId: KEYED,
    url: 'https://gori.test/x',
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  await store.deleteWorkspace(other.id);
  assert.deepEqual(await store.chatListDestinations(other.id), []);
  assert.deepEqual(
    await store.chatClaim({
      nowIso: new Date(Date.now() + 3600000).toISOString(),
      untilIso: new Date(Date.now() + 7200000).toISOString(),
    }),
    [],
  );
});

test('two claims never hand out one row', async (t) => {
  const { store, ws } = await setup(t);
  const { id } = await store.chatAddDestination(ws.id, {
    app: 'slack',
    label: 'x',
    secrets: { url: HOOK },
    preview: { url: '••••' },
  });
  await store.chatEnqueue({
    workspaceId: ws.id,
    destinationId: id,
    approvalId: 'apr_1',
    toolId: KEYED,
    url: 'https://gori.test/x',
    expiresAt: new Date(Date.now() + 900000).toISOString(),
  });
  const args = {
    nowIso: new Date(Date.now() + 61000).toISOString(),
    untilIso: new Date(Date.now() + 300000).toISOString(),
  };
  const [a, b] = await Promise.all([
    store.chatClaim(args),
    store.chatClaim(args),
  ]);
  assert.equal(a.length + b.length, 1);
});

test('destinations are saved masked: listings, audit and logs never show a secret', async (t) => {
  const { add, call, ws, store, logs } = await setup(t, {
    fetchStatus: () => 500,
  });
  const created = await (await add(slackBody())).json();
  assert.deepEqual(Object.keys(created).sort(), [
    'app',
    'created_at',
    'id',
    'label',
    'secrets',
  ]);
  const listed = await (await call('GET', `workspaces/${ws.id}/chat`)).json();
  assert.deepEqual(
    listed.apps.map((app) => app.id),
    ['slack', 'discord', 'telegram'],
  );
  assert.equal(listed.destinations.length, 1);
  assert.equal(listed.destinations[0].secrets.url, '••••1234');
  const tested = await call(
    'POST',
    `workspaces/${ws.id}/chat/destinations/${created.id}/test`,
  );
  assert.deepEqual(await tested.json(), { ok: false, error: 'http_500' });
  const audit = await store.listAuditEvents({ workspaceId: ws.id });
  assert.ok(audit.some((event) => event.action === 'chat.destination.create'));
  const everything = JSON.stringify([created, listed, audit, logs]);
  assert.ok(!everything.includes('SECRETSECRET'));
  assert.ok(!everything.includes(HOOK));
  // Stored sealed: the table never holds the URL.
  const raw = await store.chatGetDestination(ws.id, created.id);
  assert.equal(raw.secrets.url, HOOK);
  await call('DELETE', `workspaces/${ws.id}/chat/destinations/${created.id}`);
  assert.ok(
    (await store.listAuditEvents({ workspaceId: ws.id })).some(
      (event) => event.action === 'chat.destination.delete',
    ),
  );
});

test('save refuses bad input and local hosts, and bounds the destinations', async (t) => {
  const { add, ws, call } = await setup(t);
  for (const body of [
    { app: 'sms', label: 'x', secrets: { url: HOOK } },
    { app: 'slack', label: '', secrets: { url: HOOK } },
    { app: 'slack', label: 'x\n', secrets: { url: HOOK } },
    { app: 'slack', label: 'x', secrets: {} },
    { app: 'slack', label: 'x', secrets: { url: HOOK, extra: 'y' } },
    { app: 'slack', label: 'x', secrets: { url: 'http://hooks.slack.com/x' } },
    { app: 'slack', label: 'x', secrets: { url: 'https://localhost/x' } },
    { app: 'discord', label: 'x', secrets: { url: 'https://192.168.1.2/x' } },
    { app: 'slack', label: 'x', secrets: { url: HOOK }, extra: 1 },
    { app: 'telegram', label: 'x', secrets: { botToken: 'a/b', chatId: '1' } },
    { app: 'telegram', label: 'x', secrets: { botToken: BOT, chatId: 'x y' } },
  ]) {
    const response = await add(body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal((await response.json()).error, 'invalid_input');
  }
  for (let i = 0; i < 10; i += 1)
    assert.equal((await add(slackBody(`c${i}`))).status, 200);
  const over = await add(slackBody('one more'));
  assert.deepEqual(
    [over.status, (await over.json()).error],
    [409, 'destination_limit_reached'],
  );
  assert.equal(
    (await (await call('GET', `workspaces/${ws.id}/chat`)).json()).destinations
      .length,
    10,
  );
});

test("a member of one workspace cannot read, add, test or delete another's destinations", async (t) => {
  const { add, call, ws, other, strangerCookie, store } = await setup(t);
  const mine = await (await add(slackBody())).json();
  const theirs = await store.chatAddDestination(other.id, {
    app: 'slack',
    label: 'theirs',
    secrets: { url: HOOK },
    preview: { url: '••••1234' },
  });
  const refused = async (method, route, body) => {
    const response = await call(method, route, { body });
    assert.equal(response.status, 404, `${method} ${route}`);
    assert.equal((await response.json()).error, 'workspace_not_found');
  };
  await refused('GET', `workspaces/${other.id}/chat`);
  await refused(
    'POST',
    `workspaces/${other.id}/chat/destinations`,
    slackBody(),
  );
  await refused(
    'DELETE',
    `workspaces/${other.id}/chat/destinations/${theirs.id}`,
  );
  await refused(
    'POST',
    `workspaces/${other.id}/chat/destinations/${theirs.id}/test`,
  );
  // Another workspace's destination id under one's own workspace path is simply not there.
  const mixed = await call(
    'DELETE',
    `workspaces/${ws.id}/chat/destinations/${theirs.id}`,
  );
  assert.equal(mixed.status, 404);
  assert.equal((await mixed.json()).error, 'destination_not_found');
  assert.equal(
    (
      await call(
        'POST',
        `workspaces/${ws.id}/chat/destinations/${theirs.id}/test`,
      )
    ).status,
    404,
  );
  assert.equal((await store.chatListDestinations(other.id)).length, 1);
  // And the stranger cannot reach mine.
  const response = await call('GET', `workspaces/${ws.id}/chat`, {
    as: strangerCookie,
  });
  assert.equal(response.status, 404);
  assert.equal(
    (
      await call('DELETE', `workspaces/${ws.id}/chat/destinations/${mine.id}`, {
        as: strangerCookie,
      })
    ).status,
    404,
  );
  assert.equal(
    (await call('GET', `workspaces/${ws.id}/chat`, { as: 'nothing=1' })).status,
    401,
  );
});

test('rotating the key ring re-seals destinations so the old key can be removed', async (t) => {
  const old = `k1:${generateKey()}`;
  const fresh = `k2:${generateKey()}`;
  const { add, ws, store, plugin, open, dir } = await setup(t, {
    ring: await parseKeyRing(old),
  });
  const id = (await (await add(slackBody())).json()).id;
  const both = await parseKeyRing(`${fresh},${old}`);
  // The same database opened under a ring whose primary is the new key: still readable, still under k1.
  await store.close();
  const rotated = open(both);
  assert.equal((await rotated.chatGetDestination(ws.id, id)).secrets.url, HOOK);
  assert.deepEqual(
    await plugin.background({
      store: rotated,
      fetch: async () => new Response(null),
      now: Date.now(),
      log: () => {},
    }),
    { sent: 0, retried: 0, resealed: 1 },
  );
  await rotated.close();
  // The old key is removed: the row opens under k2 alone.
  const alone = open(await parseKeyRing(fresh));
  assert.equal((await alone.chatGetDestination(ws.id, id)).secrets.url, HOOK);
  await alone.close();
  assert.ok(dir);
});

test('a secret copied to another row or workspace does not open', async (t) => {
  const { store, ws, other } = await setup(t);
  const a = await store.chatAddDestination(ws.id, {
    app: 'slack',
    label: 'a',
    secrets: { url: HOOK },
    preview: { url: '••••' },
  });
  const b = await store.chatAddDestination(other.id, {
    app: 'slack',
    label: 'b',
    secrets: { url: DISCORD },
    preview: { url: '••••' },
  });
  assert.equal((await store.chatGetDestination(ws.id, a.id)).secrets.url, HOOK);
  assert.equal(await store.chatGetDestination(ws.id, b.id), null);
});

test('without the plugin nothing changes: no routes, no module, no posting', async (t) => {
  const { store } = await setup(t);
  usePlugins([]);
  const handle = createHandler(
    { GORI_PUBLIC_URL: ORIGIN },
    {
      store,
      fetcher: async () => new Response(null),
      memberDashboard: async () => null,
    },
  );
  const config = await (
    await handle(new Request(`${ORIGIN}/dashboard/config.json`))
  ).json();
  assert.equal(config.modules, undefined);
  const route = await handle(
    new Request(`${ORIGIN}/v1/dashboard/workspaces/w/chat`, {
      headers: { cookie: '__Host-gori_session=x' },
    }),
  );
  assert.equal(route.status, 404);
  const open = await handle(
    new Request(`${ORIGIN}/v1/dashboard/workspaces/w/chat`),
  );
  assert.equal(open.status, 404);
});

test('chatNotify checks its channels and lists its screen', () => {
  assert.throws(() => chatNotify(), TypeError);
  assert.throws(() => chatNotify({ channels: [] }), TypeError);
  assert.throws(() => chatNotify({ channels: [slack, slack] }), TypeError);
  assert.throws(() => chatNotify({ channels: [{ id: 'x' }] }), TypeError);
  const plugin = chatNotify({ channels: [slack] });
  assert.equal(plugin.name, 'chat');
  assert.deepEqual(plugin.dashboard, {
    member: ['/dashboard/js/chat-notify.js'],
  });
  assert.equal(plugin.store.migrations.length, 1);
});

test('the plugin runs on the D1 double with the assembled migrations: add, claim, re-seal, cascade', async () => {
  const plugin = chatNotify({ channels: [slack] });
  const old = `k1:${generateKey()}`;
  const db = d1Binding({ migrations: plugin.store.migrations });
  const asRing = async (spec) =>
    createD1Store(db, {
      keyRing: await parseKeyRing(spec),
      ...storeOptions([plugin]),
    });
  const before = await asRing(old);
  const ws = await before.createWorkspace('Acme');
  const { id } = await before.chatAddDestination(ws.id, {
    app: 'slack',
    label: 'x',
    secrets: { url: HOOK },
    preview: { url: '••••1234' },
  });
  await before.chatEnqueue({
    workspaceId: ws.id,
    destinationId: id,
    approvalId: 'apr_1',
    toolId: KEYED,
    url: 'https://gori.test/x',
    expiresAt: new Date(Date.now() + 900000).toISOString(),
  });
  const claimed = await before.chatClaim({
    nowIso: new Date(Date.now() + 61000).toISOString(),
    untilIso: new Date(Date.now() + 300000).toISOString(),
  });
  assert.equal(claimed.length, 1);
  const after = await asRing(`k2:${generateKey()},${old}`);
  assert.deepEqual(await after.chatReseal(), { resealed: 1, failed: 0 });
  assert.equal((await after.chatGetDestination(ws.id, id)).secrets.url, HOOK);
  await after.deleteWorkspace(ws.id);
  assert.deepEqual(await after.chatListDestinations(ws.id), []);
  assert.equal(
    db.db.prepare('SELECT COUNT(*) AS n FROM chat_outbox').get().n,
    0,
  );
});
