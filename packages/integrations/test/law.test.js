import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTool, tools } from '@gorihq/core/tools';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';
import snapshot from '../src/law/tools.js';

const answer = (result) => () =>
  jsonResponse({ jsonrpc: '2.0', id: 1, result });
const noKeys = { get: async () => assert.fail('no key is read'), missing: {} };
const run = (input, fetcher, id = 'law.search_law_name') =>
  executeTool(id, input, noKeys, fetcher);
const REPLY = {
  content: [{ type: 'text', text: '민법' }],
  structuredContent: { total: 1 },
};

test('the catalog carries all 24 snapshot tools as keyless reads', () => {
  const law = tools.filter((tool) => tool.provider === 'law');
  assert.equal(law.length, 24);
  assert.deepEqual(
    law.map((tool) => tool.id),
    snapshot.tools.map((tool) => `law.${tool.name}`),
  );
  for (const tool of law) {
    assert.equal(tool.access, 'read');
    assert.equal(tool.connection, undefined);
    assert.equal(tool.inputSchema.properties.connection, undefined);
    assert.match(tool.description, /Not legal advice/);
  }
});

test('a call forwards to tools/call on the law server with no key', async () => {
  const fetcher = scriptedFetcher(answer(REPLY));
  const result = await run({ query: '민법', page: 2 }, fetcher);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, REPLY);
  assert.equal(result.providerAttempts, 1);
  assert.equal(fetcher.calls.length, 1); // stateless: no handshake
  assert.equal(fetcher.calls[0].url, 'https://www.law.go.kr/lawmcp');
  const sent = JSON.parse(fetcher.calls[0].init.body);
  assert.equal(sent.method, 'tools/call');
  assert.deepEqual(sent.params, {
    name: 'search_law_name',
    arguments: { query: '민법', page: 2 },
  });
  const tool = tools.find((entry) => entry.id === 'law.search_law_name');
  assertMatchesSchema(tool.outputSchema, result.data);
  for (const header of Object.values(fetcher.calls[0].init.headers))
    assert.doesNotMatch(String(header), /key|bearer/i);
});

test('invalid input is refused before any request', async () => {
  for (const input of [
    {},
    { query: '' },
    { query: 5 },
    { query: '민법', page: 0 },
    { query: '민법', page: 1.5 },
    { query: '민법', include_history: 'yes' },
    { query: '민법', extra: true },
    { query: '민법', connection: 'x' },
    null,
    [],
  ]) {
    const fetcher = scriptedFetcher(answer(REPLY));
    const result = await run(input, fetcher);
    assert.deepEqual(result, {
      status: 400,
      error: 'invalid_input',
      providerAttempts: 0,
    });
    assert.equal(fetcher.calls.length, 0);
  }
});

test('an unreachable server is provider_unavailable', async () => {
  const fetcher = scriptedFetcher(() => new TypeError('fetch failed'));
  const result = await run({ query: '민법' }, fetcher);
  assert.deepEqual(result, {
    status: 502,
    error: 'provider_unavailable',
    providerAttempts: 1,
  });
});

test('an upstream error is provider_error and its body is not forwarded', async () => {
  const secret = 'internal stack trace at law.go.kr';
  for (const handler of [
    () => new Response(secret, { status: 500 }),
    () =>
      jsonResponse({
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32603, message: secret },
      }),
  ]) {
    const result = await run({ query: '민법' }, scriptedFetcher(handler));
    assert.deepEqual(result, {
      status: 502,
      error: 'provider_error',
      providerAttempts: 1,
    });
  }
  const failedCall = await run(
    { query: '민법' },
    scriptedFetcher(
      answer({ isError: true, content: [{ type: 'text', text: secret }] }),
    ),
  );
  assert.deepEqual(failedCall, {
    status: 502,
    error: 'provider_error',
    providerAttempts: 1,
  });
  assert.doesNotMatch(JSON.stringify(failedCall), /stack trace/);
});

test('an oversized response is provider_error', async () => {
  const big = answer({
    content: [{ type: 'text', text: 'x'.repeat(1024 * 1024 + 1) }],
  });
  const result = await run({ query: '민법' }, scriptedFetcher(big));
  assert.deepEqual(result, {
    status: 502,
    error: 'provider_error',
    providerAttempts: 1,
  });
});

test("the server's not-found and bad-argument codes map to 404 and 400, never its text", async () => {
  const secret = 'no such law: 존재하지않는법';
  const rejected = (code) => () =>
    jsonResponse({ jsonrpc: '2.0', id: 1, error: { code, message: secret } });
  for (const [code, expected] of [
    [-32001, { status: 404, error: 'no_data', providerAttempts: 1 }],
    [-32602, { status: 400, error: 'invalid_input', providerAttempts: 1 }],
  ]) {
    const result = await run(
      { query: '존재하지않는법' },
      scriptedFetcher(rejected(code)),
    );
    assert.deepEqual(result, expected);
    assert.doesNotMatch(JSON.stringify(result), /no such law/);
  }
});

test('an optional string may be empty, a required one may not', async () => {
  const id = 'law.get_law_info';
  const input = { law_name: '' };
  assert.equal(
    (await run(input, scriptedFetcher(answer(REPLY)), id)).status,
    200,
  );
  const result = await run({ query: '' }, scriptedFetcher(answer(REPLY)));
  assert.equal(result.status, 400);
});

test('an object argument must be a plain object: null and arrays are invalid_input', async () => {
  // No snapshot tool takes an object today, so give one a temporary object property.
  const { properties } = snapshot.tools.find(
    (tool) => tool.name === 'search_law_name',
  ).inputSchema;
  properties.extra = { type: 'object' };
  try {
    for (const extra of [null, []]) {
      const fetcher = scriptedFetcher(answer(REPLY));
      const result = await run({ query: '민법', extra }, fetcher);
      assert.equal(result.error, 'invalid_input');
      assert.equal(fetcher.calls.length, 0);
    }
    const fetcher = scriptedFetcher(answer(REPLY));
    const result = await run({ query: '민법', extra: { a: 1 } }, fetcher);
    assert.equal(result.status, 200);
  } finally {
    delete properties.extra;
  }
});
