// The chat-notify plugin's screen (apps/dashboard/public/js/chat-notify.js), loaded the way config.json `modules` loads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boot, fill, json, submit, waitFor } from './helpers.js';

const URL_MASK = '••••1234';
const apps = [
  {
    id: 'slack',
    name: { en: 'Slack', ko: '슬랙' },
    credentials: [
      {
        name: 'url',
        label: { en: 'Incoming webhook URL', ko: '수신 웹훅 URL' },
        hint: { en: 'From a Slack app', ko: '슬랙 앱' },
      },
    ],
  },
  {
    id: 'telegram',
    name: { en: 'Telegram', ko: '텔레그램' },
    credentials: [
      { name: 'botToken', label: { en: 'Bot token', ko: '봇 토큰' } },
      { name: 'chatId', label: { en: 'Chat id', ko: '채팅 ID' } },
    ],
  },
];

function setup({ language, hash = '#/chat/w1', workspaces } = {}) {
  const state = {
    calls: [],
    destinations: [
      {
        id: 'd1',
        app: 'slack',
        label: '<b>#approvals</b>',
        secrets: { url: URL_MASK },
        created_at: '2026-12-09T10:00:00.000Z',
      },
    ],
  };
  const routes = {
    'GET config.json': () => ({
      name: 'Gori',
      modules: ['/dashboard/js/chat-notify.js'],
    }),
    'GET me': () => ({
      user: { id: 'u1', email: 'ana@example.com' },
      workspaces: workspaces ?? [{ id: 'w1', name: 'Acme' }],
    }),
    'GET workspaces/w1/chat': () => ({
      apps,
      limit: 10,
      destinations: state.destinations,
    }),
    'POST workspaces/w1/chat/destinations': (url, options) => {
      const body = JSON.parse(options.body);
      state.calls.push(['POST', body]);
      if (body.label === 'full')
        return json({ error: 'destination_limit_reached' }, 409);
      state.destinations.push({
        id: 'd2',
        app: body.app,
        label: body.label,
        secrets: Object.fromEntries(
          Object.keys(body.secrets).map((name) => [name, '••••']),
        ),
        created_at: '2026-12-09T11:00:00.000Z',
      });
      return { id: 'd2' };
    },
    'POST workspaces/w1/chat/destinations/d1/test': () => {
      state.calls.push(['TEST']);
      return { ok: false, error: 'http_404' };
    },
    'DELETE workspaces/w1/chat/destinations/d1': () => {
      state.calls.push(['DELETE']);
      state.destinations = [];
      return new Response(null, { status: 204 });
    },
  };
  return {
    state,
    ...boot({
      mode: 'member',
      language,
      routes,
      hash,
      load: () => import('../public/js/chat-notify.js'),
    }),
  };
}

test('the screen lists destinations masked, as text, and tests and removes one', async () => {
  const { app, document, state } = setup();
  await app.start();
  const row = await waitFor(
    () => document.querySelector('[data-destination=d1]'),
    'destination',
  );
  assert.match(row.textContent, /<b>#approvals<\/b>/);
  assert.equal(row.querySelector('b'), null);
  assert.match(row.textContent, /Slack/);
  assert.ok(row.textContent.includes(URL_MASK));
  assert.equal(
    document.querySelector('.ds-nav__link[href="#/chat"]').textContent,
    'Chat alerts',
  );
  row.querySelector('[data-action=test-chat]').click();
  await waitFor(
    () => /did not accept it \(http_404\)/.test(row.textContent),
    'test result',
  );
  row.querySelector('[data-action=remove-chat]').click();
  (
    await waitFor(
      () => document.querySelector('dialog[open] [data-action=confirm]'),
      'confirm',
    )
  ).click();
  await waitFor(
    () => document.querySelector('[data-empty]'),
    'list emptied after delete',
  );
  assert.deepEqual(state.calls, [['TEST'], ['DELETE']]);
});

test('adding sends the app, label and that app’s fields, then clears the secrets; an error shows its code', async () => {
  const { app, document, window, state } = setup();
  await app.start();
  const form = await waitFor(
    () => document.querySelector('[data-section=chat] form'),
    'form',
  );
  const choose = form.querySelector('select[name=app]');
  choose.value = 'telegram';
  choose.dispatchEvent(new window.Event('change'));
  const fields = [...form.querySelectorAll('input[type=password]')];
  assert.deepEqual(
    fields.map((input) => input.name),
    ['botToken', 'chatId'],
  );
  fill(window, form.querySelector('input[name=label]'), 'ops');
  fill(window, fields[0], '123456:ABC');
  fill(window, fields[1], '42');
  submit(window, form);
  await waitFor(() => document.querySelector('[data-destination=d2]'), 'added');
  assert.deepEqual(state.calls[0], [
    'POST',
    {
      app: 'telegram',
      label: 'ops',
      secrets: { botToken: '123456:ABC', chatId: '42' },
    },
  ]);
  assert.ok(!document.documentElement.outerHTML.includes('123456:ABC'));
  // A refusal shows the code and a translated sentence.
  const again = document.querySelector('[data-section=chat] form');
  fill(window, again.querySelector('input[name=label]'), 'full');
  for (const input of again.querySelectorAll('input[type=password]'))
    fill(window, input, 'x');
  submit(window, again);
  await waitFor(
    () =>
      /most chat destinations/.test(
        document.querySelector('.form-error').textContent,
      ),
    'error',
  );
  assert.match(
    document.querySelector('.form-error').textContent,
    /destination_limit_reached/,
  );
});

test('a blank field is not sent, and Korean text comes from the plugin messages', async () => {
  const { app, document, window, state } = setup({ language: 'ko-KR' });
  await app.start();
  const form = await waitFor(
    () => document.querySelector('[data-section=chat] form'),
    'form',
  );
  assert.equal(
    document.querySelector('.ds-nav__link[href="#/chat"]').textContent,
    '채팅 알림',
  );
  submit(window, form);
  assert.match(form.textContent, /모든 항목을 입력하세요/);
  assert.deepEqual(state.calls, []);
});

test('#/chat opens the only workspace, or lists several', async () => {
  const one = setup({ hash: '#/chat' });
  await one.app.start();
  await waitFor(
    () => one.document.querySelector('[data-destination=d1]'),
    'one',
  );
  const many = setup({
    hash: '#/chat',
    workspaces: [
      { id: 'w1', name: 'Acme' },
      { id: 'w2', name: 'Other' },
    ],
  });
  await many.app.start();
  const link = await waitFor(
    () => many.document.querySelector('#main a[href="#/chat/w2"]'),
    'list',
  );
  assert.equal(link.textContent, 'Other');
});

test('the plugin messages have the same keys in both languages and cover every key the screen uses', async () => {
  const { messages } = (await import('../public/js/chat-notify.js')).default;
  assert.deepEqual(
    Object.keys(messages.en).sort(),
    Object.keys(messages.ko).sort(),
  );
  const source = readFileSync(
    new URL('../public/js/chat-notify.js', import.meta.url),
    'utf8',
  );
  const { default: core } = await import('../public/js/locales/en.js');
  for (const [, key] of source.matchAll(/\bt\(\s*['"]([\w.-]+)['"]/g))
    assert.ok(key in messages.en || key in core, key);
});
