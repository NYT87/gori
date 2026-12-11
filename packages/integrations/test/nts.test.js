import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTool, tools } from '@gorihq/core/tools';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const STATUS = 'nts.business_status';
const missing = { status: 503, error: 'provider_not_configured' };
const withKey = (serviceKey = 'svc/key+1==') => ({
  get: async () => ({ secrets: { serviceKey } }),
  missing,
});
const noKey = { get: async () => null, missing };
const BODY = {
  request_cnt: 2,
  match_cnt: 1,
  status_code: 'OK',
  data: [
    {
      b_no: '1234567890',
      b_stt: '계속사업자',
      b_stt_cd: '01',
      tax_type: '부가가치세 일반과세자',
      tax_type_cd: '01',
      end_dt: '',
      utcc_yn: 'N',
      tax_type_change_dt: '',
      invoice_apply_dt: '',
      rbf_tax_type: '해당없음',
      rbf_tax_type_cd: '99',
    },
    {
      b_no: '0000000000',
      b_stt: '',
      b_stt_cd: '',
      tax_type: '국세청에 등록되지 않은 사업자등록번호입니다.',
      tax_type_cd: '',
    },
  ],
};

test('business_status posts hyphen-free numbers with the service key', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(BODY));
  const result = await executeTool(
    STATUS,
    { business_numbers: ['123-45-67890', '0000000000'] },
    withKey(),
    fetcher,
  );
  assert.deepEqual(result, { status: 200, data: BODY, providerAttempts: 1 });
  assertMatchesSchema(
    tools.find((tool) => tool.id === STATUS).outputSchema,
    result.data,
  );
  const [{ url, init }] = fetcher.calls;
  const sent = new URL(url);
  assert.equal(
    sent.origin + sent.pathname,
    'https://api.odcloud.kr/api/nts-businessman/v1/status',
  );
  assert.equal(sent.searchParams.get('serviceKey'), 'svc/key+1==');
  assert.equal(init.method, 'POST');
  assert.deepEqual(JSON.parse(init.body), {
    b_no: ['1234567890', '0000000000'],
  });
});

test('business_status accepts the URL-encoded form of the key', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(BODY));
  await executeTool(
    STATUS,
    { business_numbers: ['1234567890'] },
    withKey('svc%2Fkey%2B1%3D%3D'),
    fetcher,
  );
  assert.equal(
    new URL(fetcher.calls[0].url).searchParams.get('serviceKey'),
    'svc/key+1==',
  );
});

test('business_status rejects invalid input before calling NTS', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(BODY));
  for (const bad of [
    {},
    { business_numbers: [] },
    { business_numbers: Array(101).fill('1234567890') },
    { business_numbers: ['123456789'] },
    { business_numbers: ['12345678901'] },
    { business_numbers: ['12-345-67890'] },
    { business_numbers: ['abcdefghij'] },
    { business_numbers: [1234567890] },
    { business_numbers: '1234567890' },
    { business_numbers: ['1234567890'], extra: 1 },
  ]) {
    const result = await executeTool(STATUS, bad, withKey(), fetcher);
    assert.equal(result.status, 400, JSON.stringify(bad).slice(0, 80));
    assert.equal(result.error, 'invalid_input');
  }
  assert.equal(fetcher.calls.length, 0);
  // 100 is the provider's limit and still allowed.
  const ok = await executeTool(
    STATUS,
    { business_numbers: Array(100).fill('1234567890') },
    withKey(),
    fetcher,
  );
  assert.equal(ok.status, 200);
});

test('business_status without a key answers the missing response', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(BODY));
  assert.deepEqual(
    await executeTool(
      STATUS,
      { business_numbers: ['1234567890'] },
      noKey,
      fetcher,
    ),
    { status: 503, error: 'provider_not_configured', providerAttempts: 0 },
  );
  assert.equal(fetcher.calls.length, 0);
});

test("business_status hides NTS's errors behind stable codes", async () => {
  const run = (handler) =>
    executeTool(
      STATUS,
      { business_numbers: ['1234567890'] },
      withKey(),
      scriptedFetcher(handler),
    );
  const failed = { status: 502, error: 'provider_error', providerAttempts: 1 };
  for (const [status, code] of [
    [400, 'BAD_JSON_REQUEST'],
    [401, 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR'],
    [411, 'REQUEST_DATA_MALFORMED'],
    [413, 'TOO_LARGE_REQUEST'],
    [500, 'INTERNAL_ERROR'],
  ]) {
    const result = await run(() =>
      jsonResponse({ status_code: code, message: 'secret detail' }, status),
    );
    assert.deepEqual(result, failed);
    assert.ok(!JSON.stringify(result).includes('secret'));
  }
  for (const body of ['<html>x</html>', '[]', 'null', '{"status_code":"OK"}'])
    assert.deepEqual(
      await run(() => new Response(body, { status: 200 })),
      failed,
      body,
    );
  assert.deepEqual(await run(() => new Response('', { status: 429 })), {
    status: 429,
    error: 'provider_rate_limited',
    providerAttempts: 1,
  });
  assert.deepEqual(await run(() => new Error('down')), {
    status: 502,
    error: 'provider_unavailable',
    providerAttempts: 1,
  });
});
