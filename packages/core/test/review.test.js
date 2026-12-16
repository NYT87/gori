import test from 'node:test';
import assert from 'node:assert/strict';
import { useIntegrations, tools } from '../src/catalog.js';
import {
  reviewOf,
  REVIEW_MAX_LABEL,
  REVIEW_MAX_ROWS,
  REVIEW_MAX_VALUE,
  REVIEW_CUT,
} from '../src/review.js';
import { renderApprovalPage } from '../src/approval-page.js';

// A tool's optional `review` (#117): the checked summary above a held write's exact input.
const row = (value) => ({ label: { en: 'Name', ko: '이름' }, value });
const make = (id, review, parse = (input) => (input.id ? input : null)) => ({
  access: 'write',
  approval: 'required',
  id,
  title: 'Acme write',
  summary: 'Write.',
  description: '쓰기',
  input: {
    type: 'object',
    properties: { id: { type: 'string' } },
    required: ['id'],
    additionalProperties: false,
  },
  output: { type: 'object', properties: { id: { type: 'string' } } },
  parse,
  run: async () => ({ status: 200, data: {}, providerAttempts: 1 }),
  ...(review ? { review } : {}),
});
const seen = [];
const acme = (list) => ({
  id: 'acme',
  kind: 'platform_key',
  name: { en: 'Acme', ko: '애크미' },
  credentials: ['apiKey'],
  tools: list,
});
const calls = [];
useIntegrations([
  acme([
    make('acme.ok', (input) => {
      seen.push(input);
      return [row(`id ${input.id}`)];
    }),
    make('acme.none'),
    make('acme.throws', () => {
      throw Object.assign(new Error('secret input 0101'), { name: 'Boom' });
    }),
    make('acme.string', () => 'nope'),
    make('acme.async', async () => {
      throw new Error('secret');
    }),
    make('acme.empty', () => []),
    make('acme.rows', () =>
      Array.from({ length: REVIEW_MAX_ROWS + 1 }, () => row('x')),
    ),
    make('acme.value', () => [row(42)]),
    make('acme.label', () => [{ label: { en: 'x' }, value: 'v' }]),
    make('acme.blank', () => [{ label: { en: 'x', ko: '' }, value: 'v' }]),
    make('acme.wide', () => [
      { label: { en: 'x'.repeat(REVIEW_MAX_LABEL + 1), ko: 'x' }, value: 'v' },
    ]),
    make('acme.long', () => [row('a'.repeat(REVIEW_MAX_VALUE + 500))]),
    make('acme.max', () => [row('b'.repeat(REVIEW_MAX_VALUE))]),
  ]),
]);
const log = (line) => calls.push(line);

test('a review gets the parsed input and its rows come back', () => {
  assert.deepEqual(reviewOf('acme.ok', { id: '7' }, log), [row('id 7')]);
  assert.deepEqual(seen.at(-1), { id: '7' });
});

test('no review, a custom tool and an unknown tool give no summary and no log', () => {
  calls.length = 0;
  assert.equal(reviewOf('acme.none', { id: '7' }, log), undefined);
  assert.equal(reviewOf('custom.tool', { id: '7' }, log), undefined);
  assert.deepEqual(calls, []);
});

test('a throwing, malformed or unparseable review logs the error name only', async () => {
  calls.length = 0;
  for (const [id, input] of [
    ['acme.throws', { id: '7' }],
    ['acme.string', { id: '7' }],
    ['acme.async', { id: '7' }],
    ['acme.empty', { id: '7' }],
    ['acme.rows', { id: '7' }],
    ['acme.value', { id: '7' }],
    ['acme.label', { id: '7' }],
    ['acme.blank', { id: '7' }],
    ['acme.wide', { id: '7' }],
    ['acme.ok', {}],
    ['acme.ok', null],
  ])
    assert.equal(reviewOf(id, input, log), undefined, id);
  assert.equal(calls.length, 11);
  assert.match(calls[0], /error=Boom$/);
  assert.ok(calls.every((line) => !/secret|0101/.test(line)));
  // An unhandled rejection would surface here and fail the test.
  await new Promise((resolve) => setImmediate(resolve));
});

test('a value over the limit is cut and says so; one at the limit is kept', () => {
  const [{ value }] = reviewOf('acme.long', { id: '7' }, log);
  assert.equal(value.length, REVIEW_MAX_VALUE);
  assert.ok(value.endsWith(REVIEW_CUT));
  assert.equal(
    reviewOf('acme.max', { id: '7' }, log)[0].value,
    'b'.repeat(REVIEW_MAX_VALUE),
  );
});

test('a connected tool: connection is split off before review sees the input', () => {
  useIntegrations([
    {
      id: 'acme',
      kind: 'oauth',
      name: { en: 'Acme', ko: '애크미' },
      oauth: {
        title: 'Acme',
        authUrl: 'https://acme.test/authorize',
        tokenUrl: 'https://acme.test/token',
        allowedScopes: ['write'],
      },
      tools: [make('acme.send', (input) => [row(JSON.stringify(input))])].map(
        (tool) => ({ ...tool, scope: 'write', approval: 'none' }),
      ),
    },
  ]);
  assert.deepEqual(
    reviewOf('acme.send', { id: '7', connection: 'Main' }, log),
    [row('{"id":"7"}')],
  );
  assert.equal(
    reviewOf('acme.send', { id: '7', connection: '' }, log),
    undefined,
  );
});

test('review is optional in the contract, a non-function is refused, and it stays out of the public tools', () => {
  assert.throws(
    () => useIntegrations([acme([make('acme.bad', 'text')])]),
    /review must be a function/,
  );
  useIntegrations([acme([make('acme.ok', () => [row('x')])])]);
  assert.ok(tools.length > 0);
  for (const tool of tools) {
    assert.equal('review' in tool, false);
    assert.equal(JSON.stringify(tool).includes('review'), false);
  }
});

const page = async (summary) =>
  (
    await renderApprovalPage('review', {
      approval: { id: 'apr_1', toolId: 'acme.ok', expiresAt: 'soon' },
      connection: { provider: 'google', label: 'Main' },
      input: { to: '0101', text: '<b>raw</b>' },
      summary,
      token: 't',
      review: 'r',
    })
  ).text();

test('the owner page without a summary shows the input as before', async () => {
  const html = await page(undefined);
  assert.match(html, /Input · 입력/);
  assert.doesNotMatch(html, /Summary/);
  assert.match(html, /&lt;b&gt;raw&lt;\/b&gt;/);
});

test('the owner page shows an escaped summary above the exact input, labelled as what runs', async () => {
  const html = await page([
    {
      label: { en: '<i>Who</i>', ko: '누구' },
      value: '<script>alert(1)</script>"\'&',
    },
  ]);
  assert.doesNotMatch(html, /<script>|<i>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.ok(
    html.indexOf('Summary · 요약') < html.indexOf('Exact input that will run'),
  );
  assert.ok(
    html.indexOf('Exact input that will run') < html.indexOf('&lt;b&gt;raw'),
  );
  assert.match(html, /<dt>0101|<dt>to<\/dt><dd>0101/);
});
