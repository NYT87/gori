import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTool, tools } from '@gorihq/core/tools';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const STATUS = 'nts.business_status';
const VERIFY = 'nts.verify_business';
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
      b_no: '2208162517',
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
    { business_numbers: ['220-81-62517', '0000000000'] },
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
    b_no: ['2208162517', '0000000000'],
  });
});

test('business_status accepts the URL-encoded form of the key', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(BODY));
  await executeTool(
    STATUS,
    { business_numbers: ['2208162517'] },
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
    { business_numbers: Array(101).fill('2208162517') },
    { business_numbers: ['123456789'] },
    { business_numbers: ['22081625171'] },
    { business_numbers: ['2208162518'] },
    { business_numbers: ['220-81-62518'] },
    { business_numbers: ['2208162517', '1234567890'] },
    { business_numbers: ['12-345-67890'] },
    { business_numbers: ['abcdefghij'] },
    { business_numbers: [2208162517] },
    { business_numbers: '2208162517' },
    { business_numbers: ['2208162517'], extra: 1 },
  ]) {
    const result = await executeTool(STATUS, bad, withKey(), fetcher);
    assert.equal(result.status, 400, JSON.stringify(bad).slice(0, 80));
    assert.equal(result.error, 'invalid_input');
  }
  assert.equal(fetcher.calls.length, 0);
  // 100 is the provider's limit and still allowed.
  const ok = await executeTool(
    STATUS,
    { business_numbers: Array(100).fill('2208162517') },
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
      { business_numbers: ['2208162517'] },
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
      { business_numbers: ['2208162517'] },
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

test('business_status maps the key errors to stable codes', async () => {
  for (const [code, error] of [
    [-401, 'provider_key_invalid'],
    [-3, 'provider_key_not_approved'],
  ])
    for (const http of [200, 401, 429]) {
      const result = await executeTool(
        STATUS,
        { business_numbers: ['2208162517'] },
        withKey(),
        scriptedFetcher(() => jsonResponse({ code, msg: 'secret' }, http)),
      );
      assert.deepEqual(result, { status: 403, error, providerAttempts: 1 });
    }
});

const VERIFY_INPUT = {
  business_number: '220-81-62517',
  representative_name: '홍길동',
  opening_date: '2020-03-01',
};
const verifyBody = (valid, status) => ({
  status_code: 'OK',
  request_cnt: 1,
  valid_cnt: valid === '01' ? 1 : 0,
  data: [
    {
      b_no: '2208162517',
      valid,
      valid_msg: valid === '01' ? '' : '확인할 수 없습니다.',
      request_param: {
        b_no: '2208162517',
        start_dt: '20200301',
        p_nm: '홍길동',
      },
      ...(status ? { status } : {}),
    },
  ],
});

test('verify_business sends the name only in the body and drops request_param', async () => {
  const status = BODY.data[0];
  const fetcher = scriptedFetcher(() => jsonResponse(verifyBody('01', status)));
  const result = await executeTool(
    VERIFY,
    {
      ...VERIFY_INPUT,
      company_name: '고리',
      corporate_number: '1101111234567',
    },
    withKey(),
    fetcher,
  );
  assert.deepEqual(result, {
    status: 200,
    data: { valid: true, status },
    providerAttempts: 1,
  });
  assertMatchesSchema(
    tools.find((tool) => tool.id === VERIFY).outputSchema,
    result.data,
  );
  assert.ok(!JSON.stringify(result).includes('홍길동'));
  const [{ url, init }] = fetcher.calls;
  const sent = new URL(url);
  assert.equal(sent.pathname, '/api/nts-businessman/v1/validate');
  assert.ok(!sent.search.includes(encodeURIComponent('홍길동')));
  assert.deepEqual(JSON.parse(init.body), {
    businesses: [
      {
        b_no: '2208162517',
        start_dt: '20200301',
        p_nm: '홍길동',
        b_nm: '고리',
        corp_no: '1101111234567',
      },
    ],
  });
});

test('verify_business answers valid false for no match, with or without status', async () => {
  for (const body of [verifyBody('02'), verifyBody('02', BODY.data[0])]) {
    const result = await executeTool(
      VERIFY,
      VERIFY_INPUT,
      withKey(),
      scriptedFetcher(() => jsonResponse(body)),
    );
    assert.equal(result.status, 200);
    assert.equal(result.data.valid, false);
    assert.equal('status' in result.data, Boolean(body.data[0].status));
  }
});

test('verify_business rejects invalid input before calling NTS', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(verifyBody('01')));
  for (const bad of [
    {},
    { ...VERIFY_INPUT, business_number: '1234567890' },
    { ...VERIFY_INPUT, business_number: '123456789' },
    { ...VERIFY_INPUT, opening_date: '20200301' },
    { ...VERIFY_INPUT, opening_date: '2020-02-30' },
    { ...VERIFY_INPUT, opening_date: '2020-13-01' },
    { ...VERIFY_INPUT, representative_name: '' },
    { ...VERIFY_INPUT, representative_name: 'a'.repeat(51) },
    { ...VERIFY_INPUT, corporate_number: '123' },
    { ...VERIFY_INPUT, company_name: '' },
    { ...VERIFY_INPUT, extra: 1 },
  ]) {
    const result = await executeTool(VERIFY, bad, withKey(), fetcher);
    assert.equal(result.status, 400, JSON.stringify(bad));
    assert.equal(result.error, 'invalid_input');
  }
  assert.equal(fetcher.calls.length, 0);
});

test('verify_business without a key answers the missing response', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(verifyBody('01')));
  assert.deepEqual(await executeTool(VERIFY, VERIFY_INPUT, noKey, fetcher), {
    status: 503,
    error: 'provider_not_configured',
    providerAttempts: 0,
  });
  assert.equal(fetcher.calls.length, 0);
});

test('verify_business maps key errors and failures without echoing the name', async () => {
  const run = (handler) =>
    executeTool(VERIFY, VERIFY_INPUT, withKey(), scriptedFetcher(handler));
  assert.deepEqual(await run(() => jsonResponse({ code: -401, msg: 'x' })), {
    status: 403,
    error: 'provider_key_invalid',
    providerAttempts: 1,
  });
  assert.deepEqual(await run(() => jsonResponse({ code: -3, msg: 'x' })), {
    status: 403,
    error: 'provider_key_not_approved',
    providerAttempts: 1,
  });
  for (const [code, error] of [
    [-401, 'provider_key_invalid'],
    [-3, 'provider_key_not_approved'],
  ])
    assert.deepEqual(await run(() => jsonResponse({ code }, 429)), {
      status: 403,
      error,
      providerAttempts: 1,
    });
  const failed = { status: 502, error: 'provider_error', providerAttempts: 1 };
  for (const handler of [
    () => jsonResponse({ status_code: 'INTERNAL_ERROR' }, 500),
    () => new Response('<html>홍길동</html>', { status: 200 }),
    () => jsonResponse({ status_code: 'OK', data: [] }),
  ])
    assert.deepEqual(await run(handler), failed);
  const down = await run(() => new Error('down 홍길동'));
  assert.deepEqual(down, {
    status: 502,
    error: 'provider_unavailable',
    providerAttempts: 1,
  });
});
