import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_KEY, boot, fill, submit, waitFor } from './helpers.js';

const signedIn = { 'gori-admin-key': ADMIN_KEY };
const connection = over => ({ id: 'c1', provider: 'google', label: 'work', account_ref: 'work@example.com', status: 'active', scopes: ['openid'], last_error_code: null, created_at: '2026-11-20T10:00:00.000Z', ...over });

function setup({ connections = [connection()], googleAllowed = true, uses = 'platform', hash = '#/workspaces/w1/integrations/google', startUrl = 'https://accounts.google.com/o/oauth2/v2/auth?state=abc', failRename } = {}) {
  const state = { connections, starts: [], renames: [], deletes: [], redirects: [] };
  const routes = {
    'GET workspaces/w1': () => ({ id: 'w1', name: 'Acme', created_at: '2026-11-20T10:00:00.000Z', integrations: [{ id: 'google', kind: 'oauth', allowed: googleAllowed, key_source: null, uses, platform_available: uses === 'platform' }] }),
    'GET workspaces/w1/connections': () => state.connections,
    'GET workspaces/w1/oauth-apps': () => [{ id: 'google', title: 'Google', configured: false, client_id: null, scopes: [], allowed_scopes: ['openid'], redirect_uri: 'https://gori.example/v1/oauth/callback', connections: 0 }],
    'GET tools': () => [], 'GET workspaces/w1/tool-policies': () => ({ policies: [] }),
    'POST workspaces/w1/connections/start': (url, options) => { state.starts.push(JSON.parse(options.body)); return { authorize_url: startUrl }; },
    'PATCH workspaces/w1/connections/c1': (url, options) => {
      const body = JSON.parse(options.body);
      state.renames.push(body);
      if (failRename) return new Response(JSON.stringify({ error: 'label_taken', message: 'x' }), { status: 409, headers: { 'content-type': 'application/json' } });
      state.connections = state.connections.map(c => (c.id === 'c1' ? { ...c, label: body.label } : c));
      return { id: 'c1', label: body.label };
    },
    'DELETE workspaces/w1/connections/c1': () => { state.deletes.push('c1'); state.connections = []; return { id: 'c1' }; },
    'GET workspaces': () => ({ items: [], next_cursor: null }),
  };
  return { state, ...boot({ routes, session: signedIn, hash, redirect: url => state.redirects.push(url) }) };
}
const panel = document => document.querySelector('[data-section=connections]');
const row = (document, id = 'c1') => panel(document).querySelector(`[data-connection=${id}]`);
const act = (document, action, id = 'c1') => { row(document, id).querySelector('button[data-action=connection-menu]').click(); row(document, id).querySelector(`[data-action=${action}]`).click(); };

test('the integration page lists this provider accounts with label, account status and no Connections tab', async () => {
  const { app, document } = setup({ connections: [connection(), connection({ id: 'c2', label: 'home', status: 'needs_reauth', account_ref: 'home@example.com' })] });
  await app.start();
  assert.equal(document.querySelector('[data-tab=connections]'), null);
  const text = panel(document).textContent;
  for (const expected of ['work', 'home', 'Needs reconnecting']) assert.ok(text.includes(expected), expected);
  assert.equal(row(document, 'c1').querySelector('.ds-badge'), null, 'a healthy account carries no status chip');
});

test('pending, failed and expired accounts get a status badge and never print null', async () => {
  const { app, document } = setup({ connections: [
    connection({ id: 'c2', label: null, account_ref: null, status: 'pending' }),
    connection({ id: 'c3', label: null, account_ref: null, status: 'failed', status_reason: 'denied' }),
    connection({ id: 'c4', label: null, account_ref: null, status: 'expired' }),
  ] });
  await app.start();
  const text = panel(document).textContent;
  for (const expected of ['Waiting for approval', 'Failed', 'Expired']) assert.ok(text.includes(expected), expected);
  assert.ok(!text.includes('null'));
});

test('labels and accounts are rendered as text, never as HTML', async () => {
  const { app, document } = setup({ connections: [connection({ label: '<img src=x onerror=alert(1)>', account_ref: '<b>bold</b>' })] });
  await app.start();
  assert.equal(panel(document).querySelector('img'), null);
  assert.equal(panel(document).querySelector('b'), null);
  assert.ok(panel(document).textContent.includes('<img src=x onerror=alert(1)>'));
});

test('Connect starts the flow for this provider and sends the browser to the provider', async () => {
  const { app, document, state } = setup();
  await app.start();
  document.querySelector('[data-section=header] [data-action=connect]').click();
  await waitFor(() => state.redirects.length === 1, 'redirect');
  assert.deepEqual(state.starts, [{ provider: 'google', oauth_app: 'platform' }], 'the header connects with the Gori app');
  assert.equal(state.redirects[0], 'https://accounts.google.com/o/oauth2/v2/auth?state=abc');
});

test('an authorize URL that is not https is never followed', async () => {
  const { app, document, state } = setup({ startUrl: 'javascript:alert(1)' });
  await app.start();
  document.querySelector('[data-section=header] [data-action=connect]').click();
  await waitFor(() => panel(document).querySelector('.form-error').textContent.length > 0, 'error');
  assert.deepEqual(state.redirects, []);
});

test('the header Connect (Gori app) is offered only when the provider is allowed and the Gori app is ready', async () => {
  const off = setup({ googleAllowed: false });
  await off.app.start();
  assert.equal(off.document.querySelector('[data-section=header] [data-action=connect]'), null);
  const unconfigured = setup({ uses: 'none', connections: [] });
  await unconfigured.app.start();
  assert.equal(unconfigured.document.querySelector('[data-section=header] [data-action=connect]'), null);
  assert.match(panel(unconfigured.document).textContent, /No accounts connected yet/);
  const own = setup({ uses: 'own', connections: [] });
  await own.app.start();
  assert.equal(own.document.querySelector('[data-section=header] [data-action=connect]'), null, 'no Gori app: the header has no +');
  assert.ok(own.document.querySelector('[data-section=workspace-key] [data-action=configure]'), 'the own-app row is always offered');
});

test('Rename sends the new label and shows the updated list; a taken label is reported in the dialog', async () => {
  const { app, document, window, state } = setup();
  await app.start();
  act(document, 'rename');
  const form = await waitFor(() => document.querySelector('dialog form'), 'dialog');
  assert.equal(form.querySelector('[name=label]').value, 'work');
  fill(window, form.querySelector('[name=label]'), 'office');
  submit(window, form);
  await waitFor(() => state.renames.length === 1, 'patch');
  assert.deepEqual(state.renames, [{ label: 'office' }]);
  await waitFor(() => panel(document).textContent.includes('office'), 'refreshed list');
  const taken = setup({ failRename: true });
  await taken.app.start();
  act(taken.document, 'rename');
  const dialog = await waitFor(() => taken.document.querySelector('dialog form'), 'dialog');
  submit(taken.window, dialog);
  await waitFor(() => dialog.querySelector('.form-error').textContent.includes('label_taken'), 'error');
  assert.ok(taken.document.querySelector('dialog[open]'));
});

test('Disconnect asks first, then deletes and refreshes', async () => {
  const { app, document, state } = setup();
  await app.start();
  act(document, 'disconnect');
  const confirm = await waitFor(() => document.querySelector('dialog [data-action=confirm-disconnect]'), 'confirm');
  assert.deepEqual(state.deletes, []);
  confirm.click();
  await waitFor(() => state.deletes.length === 1, 'delete');
  await waitFor(() => /No accounts connected yet/.test(panel(document).textContent), 'refreshed list');
});

test('the result of the provider redirect is shown once, and cleared after an action', async () => {
  for (const [value, pattern] of [['connected', /Account connected/], ['reconnected', /Account reconnected/], ['denied', /access was denied/], ['failed', /Connecting failed/]]) {
    const { app, document } = setup({ hash: `#/workspaces/w1/integrations/google?oauth=${value}` });
    await app.start();
    assert.match(panel(document).querySelector('[data-notice=oauth]').textContent, pattern, value);
  }
  const none = setup({ hash: '#/workspaces/w1/integrations/google?oauth=<script>' });
  await none.app.start();
  assert.equal(panel(none.document).querySelector('[data-notice=oauth]'), null);

  const { app, document, window, state } = setup({ hash: '#/workspaces/w1/integrations/google?oauth=connected' });
  await app.start();
  assert.ok(panel(document).querySelector('[data-notice=oauth]'));
  act(document, 'rename');
  const form = await waitFor(() => document.querySelector('dialog form'), 'dialog');
  fill(window, form.querySelector('[name=label]'), 'office');
  submit(window, form);
  await waitFor(() => state.renames.length === 1 && panel(document).textContent.includes('office'), 'refreshed list');
  assert.equal(panel(document).querySelector('[data-notice=oauth]'), null);
  assert.ok(!window.location.hash.includes('oauth='), window.location.hash);
});
