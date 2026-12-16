import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTool, tools } from '@gorihq/core/tools';
import solapi, { authorization } from '../src/solapi/index.js';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const SMS = 'solapi.send_sms';
const ALIMTALK = 'solapi.send_alimtalk';
const TEMPLATES = 'solapi.list_templates';
const secrets = {
  apiKey: 'NCSAYU7YDBXYORXC',
  apiSecret: 'sol-secret',
  sender: '02-1234-5678',
};
const withKey = {
  get: async () => ({ secrets }),
  missing: { status: 503, error: 'provider_not_configured' },
};
const noKey = { ...withKey, get: async () => null };
const accepted = {
  groupInfo: { groupId: 'G4V1', count: { total: 1, registeredFailed: 0 } },
  failedMessageList: [],
};
const HEADER =
  /^HMAC-SHA256 apiKey=NCSAYU7YDBXYORXC, date=(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ), salt=([0-9a-f]{32}), signature=([0-9a-f]{64})$/;

test('authorization signs date + salt with the secret (HMAC-SHA256, hex)', async () => {
  // Expected value from node:crypto createHmac('sha256', 'secret-for-test').update(date + salt).digest('hex').
  assert.equal(
    await authorization(
      'NCSAYU7YDBXYORXC',
      'secret-for-test',
      '2019-07-01T00:41:48Z',
      'jqsba2jxjnrjor',
    ),
    'HMAC-SHA256 apiKey=NCSAYU7YDBXYORXC, date=2019-07-01T00:41:48Z, salt=jqsba2jxjnrjor, signature=c6d55f7d1a37a20951582f8c2aff25e8681c29106019dabbfbf4b93432309e10',
  );
});

test('the sends are member-approved writes, the template list a read', () => {
  const by = (id) => tools.find((tool) => tool.id === id);
  assert.deepEqual(
    [SMS, ALIMTALK, TEMPLATES].map((id) => [
      by(id).access,
      by(id).approval,
      by(id).provider,
    ]),
    [
      ['write', 'required', 'solapi'],
      ['write', 'required', 'solapi'],
      ['read', undefined, 'solapi'],
    ],
  );
});

test('send_sms posts one signed message from the sender number', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(accepted));
  const result = await executeTool(
    SMS,
    { to: '01012345678', text: '안녕하세요' },
    withKey,
    fetcher,
  );
  assert.deepEqual(result, {
    status: 200,
    data: accepted,
    providerAttempts: 1,
  });
  const { url, init } = fetcher.calls[0];
  assert.equal(url, 'https://api.solapi.com/messages/v4/send-many/detail');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.deepEqual(JSON.parse(init.body), {
    messages: [{ to: '01012345678', from: '0212345678', text: '안녕하세요' }],
  });
  const [, date, salt, signature] = init.headers.Authorization.match(HEADER);
  assert.equal(
    init.headers.Authorization,
    await authorization(secrets.apiKey, secrets.apiSecret, date, salt),
  );
  assert.ok(signature);
  assertMatchesSchema(
    tools.find((tool) => tool.id === SMS).outputSchema,
    result.data,
  );
});

test('each request gets a fresh salt', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(accepted));
  for (let i = 0; i < 2; i++)
    await executeTool(SMS, { to: '01012345678', text: 'x' }, withKey, fetcher);
  const salts = fetcher.calls.map(
    (call) => call.init.headers.Authorization.match(HEADER)[2],
  );
  assert.notEqual(salts[0], salts[1]);
});

test('send_alimtalk sends the template with its variables', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(accepted));
  const result = await executeTool(
    ALIMTALK,
    {
      to: '01012345678',
      pf_id: 'KA01PF2101',
      template_id: 'KA01TP2101',
      variables: { '#{name}': '홍길동' },
    },
    withKey,
    fetcher,
  );
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(fetcher.calls[0].init.body).messages[0], {
    to: '01012345678',
    from: '0212345678',
    kakaoOptions: {
      pfId: 'KA01PF2101',
      templateId: 'KA01TP2101',
      variables: { '#{name}': '홍길동' },
      disableSms: true,
    },
  });
});

test('list_templates reads one page of templates', async () => {
  const body = {
    limit: 5,
    templateList: [{ templateId: 'KA01TP2101', status: 'APPROVED' }],
    startKey: null,
    nextKey: 'KA01TP2102',
  };
  const fetcher = scriptedFetcher(() => jsonResponse(body));
  const result = await executeTool(
    TEMPLATES,
    { status: 'APPROVED', limit: 5, start_key: 'KA01TP2100' },
    withKey,
    fetcher,
  );
  assert.deepEqual(result, { status: 200, data: body, providerAttempts: 1 });
  const url = new URL(fetcher.calls[0].url);
  assert.equal(
    url.origin + url.pathname,
    'https://api.solapi.com/kakao/v2/templates',
  );
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    limit: '5',
    status: 'APPROVED',
    startKey: 'KA01TP2100',
  });
  assert.equal(fetcher.calls[0].init.method, 'GET');
  assert.match(fetcher.calls[0].init.headers.Authorization, HEADER);
  assertMatchesSchema(
    tools.find((tool) => tool.id === TEMPLATES).outputSchema,
    result.data,
  );
});

test('invalid input is refused before calling Solapi', async () => {
  const fetcher = scriptedFetcher(() => jsonResponse(accepted));
  const cases = [
    [SMS, {}],
    [SMS, { to: '01012345678' }],
    [SMS, { to: '01012345678', text: '' }],
    [SMS, { to: '01012345678', text: '  ' }],
    [SMS, { to: '01012345678', text: 'x'.repeat(2001) }],
    // 1,001 Korean characters are 2,002 bytes, over the LMS limit.
    [SMS, { to: '01012345678', text: '가'.repeat(1001) }],
    [SMS, { to: '010-1234-5678', text: 'x' }],
    [SMS, { to: '+821012345678', text: 'x' }],
    [SMS, { to: '0101', text: 'x' }],
    [SMS, { to: 1012345678, text: 'x' }],
    [SMS, { to: '01012345678', text: 'x', from: '0212345678' }],
    [ALIMTALK, { to: '01012345678', pf_id: 'KA01PF' }],
    [ALIMTALK, { to: '01012345678', template_id: 'KA01TP' }],
    [ALIMTALK, { to: 'abc', pf_id: 'KA01PF', template_id: 'KA01TP' }],
    [ALIMTALK, { to: '01012345678', pf_id: 'a/b', template_id: 'KA01TP' }],
    [
      ALIMTALK,
      {
        to: '01012345678',
        pf_id: 'KA01PF',
        template_id: 'KA01TP',
        variables: { name: 'x' },
      },
    ],
    [
      ALIMTALK,
      {
        to: '01012345678',
        pf_id: 'KA01PF',
        template_id: 'KA01TP',
        variables: { '#{name}': 1 },
      },
    ],
    [TEMPLATES, { limit: 0 }],
    [TEMPLATES, { limit: 101 }],
    [TEMPLATES, { status: 'approved' }],
    [TEMPLATES, { page: 2 }],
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
  const fetcher = scriptedFetcher(() => jsonResponse(accepted));
  assert.deepEqual(
    await executeTool(SMS, { to: '01012345678', text: 'x' }, noKey, fetcher),
    { status: 503, error: 'provider_not_configured', providerAttempts: 0 },
  );
  assert.equal(fetcher.calls.length, 0);
});

test("Solapi's errors become stable codes and its body is never forwarded", async () => {
  const sms = (handler) =>
    executeTool(
      SMS,
      { to: '01012345678', text: 'x' },
      withKey,
      scriptedFetcher(handler),
    );
  const providerError = {
    status: 502,
    error: 'provider_error',
    providerAttempts: 1,
  };
  // A rejected signature or key (Solapi answers 403 SignatureDoesNotMatch, InvalidAPIKey, ...).
  for (const errorCode of ['SignatureDoesNotMatch', 'InvalidAPIKey'])
    assert.deepEqual(
      await sms(() =>
        jsonResponse({ errorCode, errorMessage: 'secret detail' }, 403),
      ),
      providerError,
    );
  assert.deepEqual(
    await sms(() =>
      jsonResponse({ errorCode: 'ValidationError', errorMessage: 'x' }, 400),
    ),
    providerError,
  );
  // Accepted over HTTP but the message itself was refused.
  assert.deepEqual(
    await sms(() =>
      jsonResponse({
        groupInfo: { count: { total: 1, registeredFailed: 1 } },
        failedMessageList: [{ statusCode: '1062', statusMessage: 'secret' }],
      }),
    ),
    providerError,
  );
  for (const body of ['<html>not json</html>', '[]', 'null'])
    assert.deepEqual(
      await sms(() => new Response(body, { status: 200 })),
      providerError,
      body,
    );
  // A 200 that lacks the usual fields may still have been sent: not a failure, so the agent does not retry and double-send.
  for (const body of [{}, { groupInfo: {} }, { failedMessageList: null }])
    assert.equal((await sms(() => jsonResponse(body))).status, 200);
  assert.deepEqual(
    await executeTool(
      TEMPLATES,
      {},
      withKey,
      scriptedFetcher(() => jsonResponse({ templateList: 'x' })),
    ),
    providerError,
  );
  assert.deepEqual(await sms(() => new Response('', { status: 429 })), {
    status: 429,
    error: 'provider_rate_limited',
    providerAttempts: 1,
  });
  assert.deepEqual(await sms(() => new Error('down')), {
    status: 502,
    error: 'provider_unavailable',
    providerAttempts: 1,
  });
});

test('the sends summarize what a member approves, from the input alone; the read has none', () => {
  const by = (id) => solapi.tools.find((tool) => tool.id === id);
  const sms = by(SMS);
  const input = sms.parse({ to: '01012345678', text: '<b>Hi</b> 안녕' });
  assert.deepEqual(
    sms.review(input).map(({ label, value }) => [label.en, value]),
    [
      ['Recipient', '01012345678'],
      ['Message text', '<b>Hi</b> 안녕'],
    ],
  );
  const alimtalk = by(ALIMTALK);
  const variables = Object.fromEntries(
    Array.from({ length: 50 }, (_, n) => [`#{v${n}}`, `value ${n}`]),
  );
  const rows = alimtalk.review(
    alimtalk.parse({
      to: '01012345678',
      pf_id: 'KA01PF1',
      template_id: 'KA01TP1',
      variables,
    }),
  );
  assert.deepEqual(
    rows.slice(0, 3).map((row) => row.value),
    ['01012345678', 'KA01PF1', 'KA01TP1'],
  );
  assert.equal(rows.length, 53);
  assert.deepEqual(rows[3], {
    label: { en: 'Variable #{v0}', ko: '변수 #{v0}' },
    value: 'value 0',
  });
  assert.equal(
    alimtalk.review(
      alimtalk.parse({ to: '01012345678', pf_id: 'a', template_id: 'b' }),
    ).length,
    3,
  );
  assert.equal(by(TEMPLATES).review, undefined);
});
