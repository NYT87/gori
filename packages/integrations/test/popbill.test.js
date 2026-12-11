import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { executeTool, tools } from '@gorihq/core/tools';
import { authorization } from '../src/popbill/api.js';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const BALANCE = 'popbill.get_balance';
const SEARCH = 'popbill.search_invoices';
const INVOICE = 'popbill.get_invoice';
const REQUEST = 'popbill.request_hometax_job';
const JOB = 'popbill.get_hometax_job';
const JOBS = 'popbill.list_hometax_jobs';
const SECRET = 'cG9wYmlsbC10ZXN0LXNlY3JldC1rZXktMzItYnl0ZXMh';
const secrets = {
  linkId: 'GORITEST',
  secretKey: SECRET,
  corpNum: '123-45-67890',
  mode: 'test',
};
const withKey = {
  get: async () => ({ secrets }),
  missing: { status: 503, error: 'provider_not_configured' },
};
const noKey = { ...withKey, get: async () => null };
const providerError = {
  status: 502,
  error: 'provider_error',
  providerAttempts: 1,
};
const API = 'https://popbill-test.linkhub.co.kr';
const token = { session_token: 'session-abc', serviceID: 'POPBILL_TEST' };
const SIGNED_BODY = '{"access_id":"1234567890","scope":["member","110","111"]}';
const JOB_ID = '022010112000000001';

// A fake Popbill: the token call first, then each handler in order.
const popbill = (...handlers) =>
  scriptedFetcher(() => jsonResponse(token), ...handlers);

const item = {
  itemKey: '019010112000000001',
  taxType: '과세',
  writeDate: '20260105',
  issueType: '정발행',
  supplyCostTotal: '1000000',
  taxTotal: '100000',
  purposeType: '영수',
  issueDT: '20260105100000',
  stateCode: 300,
  stateMemo: 'private memo',
  ntsconfirmNum: '20260105410000001234567890123456'.slice(0, 24),
  ntsresult: '성공',
  invoicerCorpNum: '1234567890',
  invoicerCorpName: '공급자',
  invoicerMgtKey: 'S-001',
  invoicerContactName: 'Kim Contact',
  invoicerEmail: 'kim@example.com',
  invoicerHP: '010-9999-0000',
  invoiceeCorpNum: '9876543210',
  invoiceeCorpName: '공급받는자',
  invoiceeMgtKey: 'B-001',
  invoiceeEmail1: 'lee@example.com',
  invoiceeContactName1: 'Lee Contact',
  invoiceeCEOName: 'Lee CEO',
};
const personal = [
  'Kim Contact',
  'kim@example.com',
  '010-9999-0000',
  'Lee Contact',
  'lee@example.com',
  'Lee CEO',
  'private memo',
];

test('the token signature matches the algorithm of node-linkhub TokenBuilder.js', async () => {
  const date = '2026-01-02T03:04:05Z';
  // Computed independently the way TokenBuilder.newToken does: HMAC-SHA256 with the base64-decoded SecretKey over
  // POST \n base64(sha256(body)) \n date \n [forwarded \n] 2.0 \n /{serviceID}/Token.
  const digest = createHash('sha256').update(SIGNED_BODY).digest('base64');
  const expected = (forwarded) =>
    createHmac('sha256', Buffer.from(SECRET, 'base64'))
      .update(
        `POST\n${digest}\n${date}\n${forwarded ? `${forwarded}\n` : ''}2.0\n/POPBILL_TEST/Token`,
      )
      .digest('base64');
  assert.equal(
    await authorization('GORITEST', SECRET, 'POPBILL_TEST', SIGNED_BODY, date),
    `LINKHUB GORITEST ${expected('*')}`,
  );
  assert.equal(
    await authorization(
      'GORITEST',
      SECRET,
      'POPBILL_TEST',
      SIGNED_BODY,
      date,
      '',
    ),
    `LINKHUB GORITEST ${expected('')}`,
  );
  // And the value written down once from that computation.
  assert.equal(expected('*'), 'xEarJmQ1k3F52fI+NZnFkTn0vtY1vADC5sqdIa6Bay8=');
});

test('every call requests a token, signed over the exact body sent, then uses it', async () => {
  const fetcher = popbill(() =>
    jsonResponse({ remainPoint: '84923', defUsedPoint: '0' }),
  );
  const result = await executeTool(BALANCE, {}, withKey, fetcher);
  assert.deepEqual(result, {
    status: 200,
    data: { remain_points: 84923, postpaid_used_points: 0 },
    providerAttempts: 1,
  });
  const [tokenCall, pointCall] = fetcher.calls;
  assert.equal(tokenCall.url, 'https://auth.linkhub.co.kr/POPBILL_TEST/Token');
  assert.equal(tokenCall.init.method, 'POST');
  assert.equal(tokenCall.init.body, SIGNED_BODY);
  const headers = tokenCall.init.headers;
  assert.equal(headers['Content-Type'], 'application/json');
  assert.equal(headers['x-lh-version'], '2.0');
  assert.equal(headers['x-lh-forwarded'], '*');
  assert.equal(
    headers.Authorization,
    await authorization(
      'GORITEST',
      SECRET,
      'POPBILL_TEST',
      tokenCall.init.body,
      headers['x-lh-date'],
    ),
  );
  assert.equal(pointCall.url, 'https://auth.linkhub.co.kr/POPBILL_TEST/Point');
  assert.equal(pointCall.init.headers.Authorization, 'Bearer session-abc');
  assert.equal(pointCall.init.redirect, 'error');
  assertMatchesSchema(
    tools.find((tool) => tool.id === BALANCE).outputSchema,
    result.data,
  );
});

test('live mode uses the POPBILL service and host', async () => {
  const fetcher = scriptedFetcher(
    () => jsonResponse(token),
    () => jsonResponse({ total: 0, list: [] }),
  );
  await executeTool(
    SEARCH,
    { direction: 'sell', start_date: '2026-01-01', end_date: '2026-01-31' },
    {
      ...withKey,
      get: async () => ({ secrets: { ...secrets, mode: 'live' } }),
    },
    fetcher,
  );
  assert.equal(
    fetcher.calls[0].url,
    'https://auth.linkhub.co.kr/POPBILL/Token',
  );
  assert.match(fetcher.calls[1].url, /^https:\/\/popbill\.linkhub\.co\.kr\//);
});

test('search_invoices queries by direction, date range and page, and returns no personal fields', async () => {
  const fetcher = popbill(() =>
    jsonResponse({
      code: 1,
      total: 1,
      perPage: 50,
      pageNum: 1,
      pageCount: 1,
      list: [item],
    }),
  );
  const result = await executeTool(
    SEARCH,
    {
      direction: 'sell',
      date_type: 'issue',
      start_date: '2026-01-01',
      end_date: '2026-01-31',
      page: 2,
    },
    withKey,
    fetcher,
  );
  const url = new URL(fetcher.calls[1].url);
  assert.equal(url.origin + url.pathname, `${API}/Taxinvoice/SELL`);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    DType: 'I',
    SDate: '20260101',
    EDate: '20260131',
    Page: '2',
    PerPage: '50',
  });
  assert.equal(fetcher.calls[1].init.method, 'GET');
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.invoices[0].supplier, {
    corp_num: '1234567890',
    corp_name: '공급자',
    mgt_key: 'S-001',
  });
  assert.equal(result.data.invoices[0].buyer.corp_num, '9876543210');
  assert.equal(result.data.invoices[0].nts_confirm_number, item.ntsconfirmNum);
  assert.equal(result.data.invoices[0].supply_cost_total, '1000000');
  assert.equal(result.data.total, 1);
  const text = JSON.stringify(result);
  for (const value of personal) assert.ok(!text.includes(value), value);
  assertMatchesSchema(
    tools.find((tool) => tool.id === SEARCH).outputSchema,
    result.data,
  );
});

test('an individual buyer (resident number) is not passed through', async () => {
  const fetcher = popbill(() =>
    jsonResponse({
      total: 1,
      list: [
        {
          ...item,
          invoiceeCorpNum: '9001011234567',
          invoiceeCorpName: 'Hong Gildong',
        },
      ],
    }),
  );
  const result = await executeTool(
    SEARCH,
    { direction: 'sell', start_date: '2026-01-01', end_date: '2026-01-31' },
    withKey,
    fetcher,
  );
  assert.equal(result.data.invoices[0].buyer, null);
  assert.ok(!JSON.stringify(result).includes('9001011234567'));
  assert.ok(!JSON.stringify(result).includes('Hong Gildong'));
});

test('get_invoice reads one invoice by its document number', async () => {
  const fetcher = popbill(() => jsonResponse(item));
  const result = await executeTool(
    INVOICE,
    { direction: 'buy', mgt_key: 'B-001' },
    withKey,
    fetcher,
  );
  assert.equal(fetcher.calls[1].url, `${API}/Taxinvoice/BUY/B-001`);
  assert.equal(result.status, 200);
  assert.equal(result.data.state_code, 300);
  assert.equal(result.data.nts_result, '성공');
  assert.equal(result.data.tax_type, '과세');
  const text = JSON.stringify(result);
  for (const value of personal) assert.ok(!text.includes(value), value);
  assertMatchesSchema(
    tools.find((tool) => tool.id === INVOICE).outputSchema,
    result.data,
  );
});

test('get_invoice with the optional fields missing still matches its output schema', async () => {
  const fetcher = popbill(() => jsonResponse({ stateCode: 300 }));
  const result = await executeTool(
    INVOICE,
    { direction: 'buy', mgt_key: 'B-001' },
    withKey,
    fetcher,
  );
  assert.equal(result.data.item_key, null);
  assertMatchesSchema(
    tools.find((tool) => tool.id === INVOICE).outputSchema,
    result.data,
  );
});

test('job state reads errorCode sent as a string', async () => {
  for (const [errorCode, state] of [
    ['1', 'done'],
    ['-99', 'failed'],
  ]) {
    const one = await executeTool(
      JOB,
      { job_id: JOB_ID },
      withKey,
      popbill(() =>
        jsonResponse({ jobState: '3', errorCode, collectCount: 0 }),
      ),
    );
    assert.equal(one.data.state, state);
    const many = await executeTool(
      JOBS,
      {},
      withKey,
      popbill(() => jsonResponse([{ jobID: JOB_ID, jobState: 3, errorCode }])),
    );
    assert.equal(many.data.jobs[0].state, state);
  }
});

test('request_hometax_job starts a collection and returns the job id', async () => {
  const fetcher = popbill(() => jsonResponse({ code: 1, jobID: JOB_ID }));
  const result = await executeTool(
    REQUEST,
    { direction: 'buy', start_date: '2026-01-01', end_date: '2026-01-31' },
    withKey,
    fetcher,
  );
  assert.deepEqual(result, {
    status: 200,
    data: { job_id: JOB_ID },
    providerAttempts: 1,
  });
  const url = new URL(fetcher.calls[1].url);
  assert.equal(url.origin + url.pathname, `${API}/HomeTax/Taxinvoice/BUY`);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    DType: 'S',
    SDate: '20260101',
    EDate: '20260131',
  });
  assert.equal(fetcher.calls[1].init.method, 'POST');
});

const collected = {
  ntsconfirmNum: '2026010541000000123456789',
  writeDate: '20260105',
  issueDate: '20260105',
  sendDate: '20260106',
  invoiceType: '매입',
  taxType: '과세',
  purposeType: '영수',
  supplyCostTotal: '1000',
  taxTotal: '100',
  totalAmount: '1100',
  modifyYN: false,
  orgNTSConfirmNum: '',
  itemName: '부품 문의 Park Item 010-7777-8888 park@example.com',
  remark1: 'private memo',
  invoicerCorpNum: '1234567890',
  invoicerCorpName: '공급자',
  invoicerCEOName: 'Kim CEO',
  invoicerEmail: 'kim@example.com',
  invoiceeCorpNum: '9876543210',
  invoiceeCorpName: '공급받는자',
  invoiceeEmail1: 'lee@example.com',
};

test('get_hometax_job reports a running job without reading the list', async () => {
  const fetcher = popbill(() =>
    jsonResponse({
      jobID: JOB_ID,
      jobState: '2',
      errorCode: 1,
      collectCount: 0,
    }),
  );
  const result = await executeTool(JOB, { job_id: JOB_ID }, withKey, fetcher);
  assert.equal(
    fetcher.calls[1].url,
    `${API}/HomeTax/Taxinvoice/${JOB_ID}/State`,
  );
  assert.equal(fetcher.calls.length, 2);
  assert.deepEqual(result.data, {
    job_id: JOB_ID,
    state: 'running',
    collected_count: 0,
    error_code: 1,
    invoices: [],
  });
});

test('get_hometax_job returns the collected invoices once the job is done', async () => {
  const fetcher = popbill(
    () =>
      jsonResponse({
        jobID: JOB_ID,
        jobState: '3',
        errorCode: 1,
        collectCount: 1,
      }),
    () =>
      jsonResponse({
        code: 1,
        total: 1,
        perPage: 50,
        pageNum: 1,
        pageCount: 1,
        list: [collected],
      }),
  );
  const result = await executeTool(JOB, { job_id: JOB_ID }, withKey, fetcher);
  const url = new URL(fetcher.calls[2].url);
  assert.equal(
    url.origin + url.pathname,
    `${API}/HomeTax/Taxinvoice/${JOB_ID}`,
  );
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    Type: '',
    Page: '1',
    PerPage: '50',
  });
  assert.equal(result.data.state, 'done');
  assert.equal(result.data.total, 1);
  assert.equal(result.data.invoices[0].invoice_type, '매입');
  assert.equal(result.data.invoices[0].total_amount, '1100');
  assert.equal(result.data.invoices[0].original_nts_confirm_number, null);
  assert.equal(result.data.invoices[0].buyer.corp_name, '공급받는자');
  const text = JSON.stringify(result);
  for (const value of [
    'Kim CEO',
    'kim@example.com',
    'lee@example.com',
    'private memo',
    'Park Item',
    '010-7777-8888',
    'park@example.com',
  ])
    assert.ok(!text.includes(value), value);
  assertMatchesSchema(
    tools.find((tool) => tool.id === JOB).outputSchema,
    result.data,
  );
});

test('a finished job that failed is reported as failed with its code, not its message', async () => {
  const fetcher = popbill(() =>
    jsonResponse({
      jobState: '3',
      errorCode: -11100001,
      errorReason: 'secret detail',
      collectCount: 0,
    }),
  );
  const result = await executeTool(JOB, { job_id: JOB_ID }, withKey, fetcher);
  assert.equal(result.data.state, 'failed');
  assert.equal(result.data.error_code, -11100001);
  assert.ok(!JSON.stringify(result).includes('secret detail'));
});

test('only the billable collection request is a write, and it needs no approval so it returns the job_id', () => {
  for (const id of [BALANCE, SEARCH, INVOICE, REQUEST, JOB, JOBS]) {
    const tool = tools.find((candidate) => candidate.id === id);
    assert.equal(tool.access, id === REQUEST ? 'write' : 'read', id);
    assert.equal(tool.provider, 'popbill', id);
  }
  const request = tools.find((candidate) => candidate.id === REQUEST);
  assert.equal(request.approval, 'none');
  assert.equal(request.destructive, false);
});

const listed = (body, status = 200) =>
  executeTool(
    JOBS,
    {},
    withKey,
    popbill(() => jsonResponse(body, status)),
  );

test('list_hometax_jobs maps each recent job', async () => {
  const fetcher = popbill(() =>
    jsonResponse([
      {
        jobID: JOB_ID,
        jobState: 3,
        queryType: '매출',
        queryDateType: 'SendDate',
        queryStDate: '20260901',
        queryEnDate: '20260916',
        errorCode: 1,
        errorReason: 'private',
        collectCount: 1010,
        regDT: '20260916104324',
      },
      { jobID: '022010112000000002', jobState: 2, queryType: '매입' },
      { jobID: '022010112000000003', jobState: 3, errorCode: -11000001 },
    ]),
  );
  const result = await executeTool(JOBS, {}, withKey, fetcher);
  assert.equal(fetcher.calls[1].url, `${API}/HomeTax/Taxinvoice/JobList`);
  assert.equal(fetcher.calls[1].init.method, 'GET');
  assert.deepEqual(result.data.jobs, [
    {
      job_id: JOB_ID,
      state: 'done',
      direction: 'sell',
      date_type: 'send',
      start_date: '2026-09-01',
      end_date: '2026-09-16',
      collected_count: 1010,
      error_code: 1,
      requested_at: '2026-09-16T10:43:24+09:00',
    },
    {
      job_id: '022010112000000002',
      state: 'running',
      direction: 'buy',
      date_type: null,
      start_date: null,
      end_date: null,
      collected_count: null,
      error_code: null,
      requested_at: null,
    },
    {
      job_id: '022010112000000003',
      state: 'failed',
      direction: null,
      date_type: null,
      start_date: null,
      end_date: null,
      collected_count: null,
      error_code: -11000001,
      requested_at: null,
    },
  ]);
  assert.ok(!JSON.stringify(result).includes('private'));
  assertMatchesSchema(
    tools.find((candidate) => candidate.id === JOBS).outputSchema,
    result.data,
  );
});

test('list_hometax_jobs answers an empty list, and refuses a body that is not a list of jobs', async () => {
  assert.deepEqual((await listed([])).data, { jobs: [] });
  for (const body of [
    { list: [] },
    'x',
    [1],
    [{ jobState: 3 }],
    [{ jobID: 'x'.repeat(5000), jobState: 1 }],
    [{ jobID: JOB_ID, jobState: 'constructor' }],
  ])
    assert.deepEqual(await listed(body), providerError, JSON.stringify(body));
});

test('list_hometax_jobs gives null for a date that is not text, instead of throwing', async () => {
  const result = await listed([
    { jobID: JOB_ID, jobState: 1, queryStDate: 20260901, regDT: 20260901 },
  ]);
  assert.equal(result.status, 200);
  assert.equal(result.data.jobs[0].start_date, null);
  assert.equal(result.data.jobs[0].requested_at, null);
});

test('list_hometax_jobs takes no input', async () => {
  const fetcher = popbill();
  const result = await executeTool(JOBS, { job_id: 'x' }, withKey, fetcher);
  assert.equal(result.status, 400);
  assert.equal(fetcher.calls.length, 0);
});

test('other tools still refuse an array body', async () => {
  const fetcher = popbill(() => jsonResponse([]));
  assert.deepEqual(
    await executeTool(JOB, { job_id: JOB_ID }, withKey, fetcher),
    providerError,
  );
});

test('invalid input is refused before calling Popbill', async () => {
  const fetcher = popbill(() => jsonResponse({}));
  const range = { start_date: '2026-01-01', end_date: '2026-01-31' };
  const cases = [
    [SEARCH, {}],
    [SEARCH, { direction: 'sell' }],
    [SEARCH, { direction: 'all', ...range }],
    [SEARCH, { direction: 'sell', ...range, date_type: 'send' }],
    [
      SEARCH,
      { direction: 'sell', start_date: '2026-02-30', end_date: '2026-03-01' },
    ],
    [
      SEARCH,
      { direction: 'sell', start_date: '20260101', end_date: '2026-01-31' },
    ],
    [
      SEARCH,
      { direction: 'sell', start_date: '2026-02-01', end_date: '2026-01-31' },
    ],
    [SEARCH, { direction: 'sell', ...range, per_page: 201 }],
    [SEARCH, { direction: 'sell', ...range, page: 0 }],
    [SEARCH, { direction: 'sell', ...range, extra: 1 }],
    [INVOICE, { direction: 'sell' }],
    [INVOICE, { direction: 'sell', mgt_key: '../x' }],
    [INVOICE, { direction: 'sell', mgt_key: 'x'.repeat(25) }],
    [
      SEARCH,
      { direction: 'sell', start_date: '2026-13-01', end_date: '2026-13-02' },
    ],
    [
      SEARCH,
      { direction: 'sell', start_date: '2026-01-01', end_date: '2026-01-32' },
    ],
    [
      REQUEST,
      { direction: 'buy', start_date: '2026-13-01', end_date: '2026-12-31' },
    ],
    [
      REQUEST,
      { direction: 'buy', start_date: '2026-02-30', end_date: '2026-03-01' },
    ],
    [REQUEST, { direction: 'buy' }],
    [REQUEST, { direction: 'buy', ...range, date_type: 'register' }],
    [JOB, {}],
    [JOB, { job_id: 'short' }],
    [JOB, { job_id: `${JOB_ID}/../x` }],
    [BALANCE, { corpNum: '1234567890' }],
  ];
  for (const [id, input] of cases)
    assert.equal(
      (await executeTool(id, input, withKey, fetcher)).status,
      400,
      `${id} ${JSON.stringify(input)}`,
    );
  assert.equal(fetcher.calls.length, 0);
});

test("without a saved key the resolver's missing response is returned", async () => {
  const fetcher = popbill(() => jsonResponse({}));
  assert.deepEqual(await executeTool(BALANCE, {}, noKey, fetcher), {
    status: 503,
    error: 'provider_not_configured',
    providerAttempts: 0,
  });
  assert.equal(fetcher.calls.length, 0);
});

test('a malformed saved key is rejected without any request', async () => {
  const fetcher = popbill(() => jsonResponse({}));
  for (const bad of [
    { ...secrets, corpNum: '12345' },
    { ...secrets, mode: 'production' },
    { ...secrets, secretKey: 'not base64!' },
    { ...secrets, linkId: 'a b' },
    { ...secrets, linkId: undefined },
    { linkId: 'GORITEST' },
  ])
    assert.deepEqual(
      await executeTool(
        BALANCE,
        {},
        { ...withKey, get: async () => ({ secrets: bad }) },
        fetcher,
      ),
      { status: 403, error: 'provider_key_invalid', providerAttempts: 0 },
    );
  assert.equal(fetcher.calls.length, 0);
});

test("Popbill's errors become stable codes and its body is never forwarded", async () => {
  const balance = (...handlers) =>
    executeTool(BALANCE, {}, withKey, scriptedFetcher(...handlers));
  const refused =
    (code, status = 400) =>
    () =>
      jsonResponse({ code, message: 'secret detail' }, status);
  const stable = (status, error) => ({ status, error, providerAttempts: 1 });
  // A rejected signature or unknown LinkID at the token step: the key is wrong.
  for (const code of [-99010007, -99004021, -99003008])
    assert.deepEqual(
      await balance(refused(code)),
      stable(403, 'provider_key_invalid'),
      String(code),
    );
  // No agreed scope or API product, or a disallowed IP.
  for (const code of [-99910002, -99010016, -99010013])
    assert.deepEqual(
      await balance(refused(code)),
      stable(403, 'provider_key_not_approved'),
      String(code),
    );
  assert.deepEqual(
    await balance(() => new Response('', { status: 429 })),
    stable(429, 'provider_rate_limited'),
  );
  assert.deepEqual(
    await balance(refused(-10010032)),
    stable(429, 'provider_rate_limited'),
  );
  // An error after the token step.
  assert.deepEqual(
    await balance(() => jsonResponse(token), refused(-99010007, 401)),
    stable(403, 'provider_key_invalid'),
  );
  assert.deepEqual(await balance(refused(-10010040)), providerError);
  assert.deepEqual(await balance(() => jsonResponse({}, 500)), providerError);
  assert.deepEqual(
    await balance(() => jsonResponse({ no: 'token' })),
    providerError,
  );
  for (const body of ['<html>not json</html>', '[]', 'null'])
    assert.deepEqual(
      await balance(() => new Response(body, { status: 200 })),
      providerError,
      body,
    );
  assert.deepEqual(
    await balance(
      () => jsonResponse(token),
      () => jsonResponse({ remainPoint: 'x' }),
    ),
    providerError,
  );
  assert.deepEqual(
    await balance(() => new Error('down')),
    stable(502, 'provider_unavailable'),
  );
});

test('lookups that find nothing, or a range Popbill refuses, are told apart', async () => {
  const run = (id, input, code) =>
    executeTool(
      id,
      input,
      withKey,
      popbill(() => jsonResponse({ code, message: 'x' }, 400)),
    );
  assert.deepEqual(
    await run(INVOICE, { direction: 'sell', mgt_key: 'nope' }, -11000005),
    {
      status: 404,
      error: 'not_found',
      providerAttempts: 1,
    },
  );
  assert.deepEqual(await run(JOB, { job_id: JOB_ID }, -11101001), {
    status: 404,
    error: 'not_found',
    providerAttempts: 1,
  });
  assert.deepEqual(
    await run(
      SEARCH,
      { direction: 'sell', start_date: '2025-01-01', end_date: '2026-01-31' },
      -11001119,
    ),
    { status: 400, error: 'invalid_input', providerAttempts: 1 },
  );
});

test('a list that is not a list, or no job id, is a provider error', async () => {
  assert.deepEqual(
    await executeTool(
      SEARCH,
      { direction: 'sell', start_date: '2026-01-01', end_date: '2026-01-31' },
      withKey,
      popbill(() => jsonResponse({ list: 'x' })),
    ),
    providerError,
  );
  assert.deepEqual(
    await executeTool(
      REQUEST,
      { direction: 'buy', start_date: '2026-01-01', end_date: '2026-01-31' },
      withKey,
      popbill(() => jsonResponse({ jobID: '../x' })),
    ),
    providerError,
  );
  assert.deepEqual(
    await executeTool(
      JOB,
      { job_id: JOB_ID },
      withKey,
      popbill(() => jsonResponse({ jobState: '9' })),
    ),
    providerError,
  );
});
