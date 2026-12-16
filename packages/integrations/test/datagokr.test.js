import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDatagokrInput,
  parseXml,
  runDatagokr,
} from '../src/datagokr/api.js';
import datagokr from '../src/datagokr/index.js';
import { assertMatchesSchema, scriptedFetcher } from './helpers.js';

const COMPANIES = 'datagokr.search_companies';
const TRADES = 'datagokr.list_apartment_trades';
// A decoded key has + / =, which must reach data.go.kr encoded exactly once.
const KEY = 'ab+cd/ef==';
const xml = (body) => new Response(body, { status: 200 });
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status });
const okJson = (items, extra = {}) => ({
  response: {
    header: { resultCode: '00', resultMsg: 'NORMAL SERVICE.' },
    body: { numOfRows: 10, pageNo: 1, totalCount: 1, items, ...extra },
  },
});
const gateway = (code, message) =>
  xml(
    `<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>${message}</returnAuthMsg><returnReasonCode>${code}</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`,
  );
const gwJson = (code, status) =>
  json(
    {
      OpenAPI_ServiceResponse: {
        cmmMsgHeader: { errMsg: 'SECRET', returnReasonCode: String(code) },
      },
    },
    status,
  );
const TRADES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>
<body><items>
<item><aptNm>경희궁의아침2단지</aptNm><dealAmount>   82,500</dealAmount><excluUseAr>84.9</excluUseAr><floor>5</floor><umdNm>내수동</umdNm><aptDong/><jibun>&amp;71</jibun></item>
<item><aptNm>광화문스페이스본</aptNm><dealAmount>120,000</dealAmount></item>
</items><numOfRows>10</numOfRows><pageNo>1</pageNo><totalCount>2</totalCount></body></response>`;

test('parses search_companies input', () => {
  assert.deepEqual(parseDatagokrInput(COMPANIES, { name: ' 삼성전자 ' }), {
    pageNo: 1,
    numOfRows: 10,
    corpNm: '삼성전자',
  });
  assert.deepEqual(
    parseDatagokrInput(COMPANIES, {
      crno: '1301110006246',
      page: 2,
      page_size: 100,
    }),
    { pageNo: 2, numOfRows: 100, crno: '1301110006246' },
  );
});

test('rejects invalid search_companies input', () => {
  for (const bad of [
    null,
    [],
    {},
    { page: 1 },
    { name: '' },
    { name: '  ' },
    { name: 'x'.repeat(101) },
    { crno: '130111000624' },
    { crno: 1301110006246 },
    { name: 'a', page_size: 101 },
    { name: 'a', page: 0 },
    { name: 'a', extra: 1 },
  ])
    assert.equal(parseDatagokrInput(COMPANIES, bad), null, JSON.stringify(bad));
});

test('parses list_apartment_trades input', () => {
  assert.deepEqual(
    parseDatagokrInput(
      TRADES,
      { region_code: '11110', deal_month: '2026-11', page_size: 1000 },
      '2026-12',
    ),
    { pageNo: 1, numOfRows: 1000, LAWD_CD: '11110', DEAL_YMD: '202611' },
  );
  for (const bad of [
    { region_code: '11110' },
    { deal_month: '2026-11' },
    { region_code: '1111', deal_month: '2026-11' },
    { region_code: '11110', deal_month: '202611' },
    { region_code: '11110', deal_month: '2026-13' },
    { region_code: '11110', deal_month: '2005-12' },
    { region_code: '11110', deal_month: '2027-01' },
    { region_code: '11110', deal_month: '2026-11', page_size: 1001 },
    { region_code: '11110', deal_month: '2026-11', x: 1 },
  ])
    assert.equal(
      parseDatagokrInput(TRADES, bad, '2026-12'),
      null,
      JSON.stringify(bad),
    );
  assert.equal(parseDatagokrInput('datagokr.nope', { name: 'a' }), null);
});

test('search_companies asks for JSON and encodes the decoded key once', async () => {
  const fetcher = scriptedFetcher(() =>
    json(okJson({ item: { crno: '1301110006246', corpNm: '삼성전자' } })),
  );
  const result = await runDatagokr(
    COMPANIES,
    { pageNo: 1, numOfRows: 10, corpNm: '삼성전자' },
    { serviceKey: KEY },
    fetcher,
  );
  const url = new URL(fetcher.calls[0].url);
  assert.equal(
    url.origin + url.pathname,
    'https://apis.data.go.kr/1160100/service/GetCorpBasicInfoService_V2/getCorpOutline_V2',
  );
  assert.match(fetcher.calls[0].url, /serviceKey=ab%2Bcd%2Fef%3D%3D&/);
  assert.equal(url.searchParams.get('serviceKey'), KEY);
  assert.equal(url.searchParams.get('resultType'), 'json');
  assert.equal(url.searchParams.get('corpNm'), '삼성전자');
  assert.equal(fetcher.calls[0].init.redirect, 'error');
  assert.ok(fetcher.calls[0].init.signal);
  assert.deepEqual(result, {
    status: 200,
    data: {
      total_count: 1,
      page: 1,
      page_size: 10,
      items: [{ crno: '1301110006246', corpNm: '삼성전자' }],
      source: '금융위원회_기업기본정보 (data.go.kr 15043184)',
    },
    providerAttempts: 1,
  });
  assertMatchesSchema(datagokr.tools[0].output, result.data);
});

test('a pasted URL-encoded key is decoded before it is encoded again', async () => {
  const fetcher = scriptedFetcher(() => json(okJson('')));
  await runDatagokr(
    COMPANIES,
    { pageNo: 1, numOfRows: 10, corpNm: 'a' },
    { serviceKey: 'ab%2Bcd%2Fef%3D%3D' },
    fetcher,
  );
  assert.equal(
    new URL(fetcher.calls[0].url).searchParams.get('serviceKey'),
    KEY,
  );
});

test('an empty JSON result is an empty page', async () => {
  const result = await runDatagokr(
    COMPANIES,
    { pageNo: 1, numOfRows: 10, corpNm: 'a' },
    { serviceKey: KEY },
    async () => json(okJson('', { totalCount: 0 })),
  );
  assert.deepEqual(result.data.items, []);
  assert.equal(result.data.total_count, 0);
});

test('a gateway no-data code 03 is an empty page', async () => {
  const result = await runDatagokr(
    TRADES,
    { pageNo: 1, numOfRows: 10, LAWD_CD: '11110', DEAL_YMD: '202611' },
    { serviceKey: KEY },
    async () => gateway('03', 'NODATA_ERROR'),
  );
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.items, []);
  assert.equal(result.data.total_count, 0);
});

test('list_apartment_trades reads the XML items', async () => {
  const fetcher = scriptedFetcher(() => xml(TRADES_XML));
  const result = await runDatagokr(
    TRADES,
    { pageNo: 1, numOfRows: 10, LAWD_CD: '11110', DEAL_YMD: '202611' },
    { serviceKey: KEY },
    fetcher,
  );
  const url = new URL(fetcher.calls[0].url);
  assert.equal(
    url.pathname,
    '/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade',
  );
  assert.equal(url.searchParams.get('LAWD_CD'), '11110');
  assert.equal(url.searchParams.get('DEAL_YMD'), '202611');
  assert.equal(url.searchParams.get('resultType'), null);
  assert.equal(result.status, 200);
  assert.equal(result.data.total_count, 2);
  assert.deepEqual(result.data.items, [
    {
      aptNm: '경희궁의아침2단지',
      dealAmount: '82,500',
      excluUseAr: '84.9',
      floor: '5',
      umdNm: '내수동',
      aptDong: '',
      jibun: '&71',
    },
    { aptNm: '광화문스페이스본', dealAmount: '120,000' },
  ]);
  assertMatchesSchema(datagokr.tools[1].output, result.data);
});

test('no-data code 03 is an empty page', async () => {
  const result = await runDatagokr(
    TRADES,
    { pageNo: 1, numOfRows: 10, LAWD_CD: '11110', DEAL_YMD: '202611' },
    { serviceKey: KEY },
    async () =>
      xml(
        '<response><header><resultCode>03</resultCode><resultMsg>NODATA_ERROR</resultMsg></header><body></body></response>',
      ),
  );
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.items, []);
  assert.equal(result.data.total_count, 0);
});

test('maps data.go.kr errors, also on HTTP 200, without forwarding the body', async () => {
  const params = { pageNo: 1, numOfRows: 10, corpNm: 'a' };
  const cases = [
    [
      gateway(30, 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR'),
      403,
      'provider_key_not_approved',
    ],
    [
      gateway(20, 'SERVICE_ACCESS_DENIED_ERROR'),
      403,
      'provider_key_not_approved',
    ],
    [
      gateway(31, 'DEADLINE_HAS_EXPIRED_ERROR'),
      403,
      'provider_key_not_approved',
    ],
    [
      gateway(22, 'LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR'),
      429,
      'provider_rate_limited',
    ],
    [gateway(29, 'BLACKLIST_IP_ACCESS_ERROR'), 403, 'provider_ip_blocked'],
    [gateway(32, 'UNREGISTERED_IP_ERROR'), 403, 'provider_ip_blocked'],
    [gwJson(29, 403), 403, 'provider_ip_blocked'],
    [gwJson(32, 401), 403, 'provider_ip_blocked'],
    [gwJson(20, 401), 403, 'provider_key_not_approved'],
    [gwJson(22, 401), 429, 'provider_rate_limited'],
    [gwJson(22, 400), 429, 'provider_rate_limited'],
    [gwJson(12, 400), 502, 'provider_error'],
    [gwJson(0, 401), 403, 'provider_key_not_approved'],
    [gwJson(0, 500), 502, 'provider_error'],
    [gwJson(3, 400), 502, 'provider_error'],
    [
      new Response(
        '<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>29</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>',
        { status: 401 },
      ),
      403,
      'provider_ip_blocked',
    ],
    [new Response('', { status: 401 }), 403, 'provider_key_not_approved'],
    [
      new Response(
        new ReadableStream({
          start: (controller) => controller.error(new Error('reset')),
        }),
        { status: 401 },
      ),
      403,
      'provider_key_not_approved',
    ],
    [gateway(99, 'UNKNOWN_ERROR'), 502, 'provider_error'],
    [gateway('00', 'NORMAL'), 502, 'provider_error'],
    [
      json({ response: { header: { resultCode: '30', resultMsg: 'x' } } }),
      403,
      'provider_key_not_approved',
    ],
    [
      json({ response: { header: { resultCode: '10', resultMsg: KEY } } }),
      502,
      'provider_error',
    ],
    [
      new Response('Unauthorized', { status: 401 }),
      403,
      'provider_key_not_approved',
    ],
    [
      new Response('API rate limit exceeded', { status: 429 }),
      429,
      'provider_rate_limited',
    ],
    [new Response('oops', { status: 500 }), 502, 'provider_error'],
    [new Error('network'), 502, 'provider_unavailable'],
  ];
  for (const [response, status, error] of cases) {
    const result = await runDatagokr(
      COMPANIES,
      params,
      { serviceKey: KEY },
      scriptedFetcher(() => response),
    );
    assert.deepEqual(result, { status, error, providerAttempts: 1 });
    assert.ok(!JSON.stringify(result).includes(KEY));
  }
});

test('malformed XML or JSON is a provider error', async () => {
  for (const body of [
    '{not json',
    '[]',
    JSON.stringify({ response: {} }),
    JSON.stringify(okJson({ item: ['x'] })),
    JSON.stringify({ response: { header: { resultCode: '00' } } }),
    JSON.stringify({
      header: { resultCode: '00' },
      error: 'upstream unavailable',
    }),
    '<response><header></header></response>',
    '<html><body>Bad gateway</body></html>',
    '<OpenAPI_ServiceResponse><cmmMsgHeader></cmmMsgHeader></OpenAPI_ServiceResponse>',
    '',
    '<response><header><resultCode>00</resultCode></header></response>',
    '<response><header><resultCode>00</resultCode></header><body><items><item><aptNm>A</aptNm></items></body></response>',
    '<response><header><resultCode>00</resultCode></header><body><items><item><aptNm>A</aptNm><item><aptNm>B</aptNm></item></items></body></response>',
    '<response><header><resultCode>00</resultCode></header><body><items><item><aptNm><value>A</value></aptNm></item></items></body></response>',
    '<response><header><resultCode>00</resultCode></header><body><items><item><a>&#x110000;</a></item></items></body></response>',
  ]) {
    const result = await runDatagokr(
      TRADES,
      { pageNo: 1, numOfRows: 10, LAWD_CD: '11110', DEAL_YMD: '202611' },
      { serviceKey: KEY },
      async () => xml(body),
    );
    assert.deepEqual(
      result,
      { status: 502, error: 'provider_error', providerAttempts: 1 },
      body,
    );
  }
});

test('parseXml decodes entities and reads the gateway error code', () => {
  assert.deepEqual(
    parseXml(
      '<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>',
    ),
    { code: '30' },
  );
  assert.equal(
    parseXml(
      '<response><header><resultCode>00</resultCode></header><body><items><item><a>&lt;&#65;&#x42;&gt;</a></item></items></body></response>',
    ).body.items[0].a,
    '<AB>',
  );
  assert.equal(
    parseXml(
      '<response><header><resultCode>00</resultCode></header><body><items><item><a> <![CDATA[A & <B>]]>&amp;C </a></item></items></body></response>',
    ).body.items[0].a,
    'A & <B>&C',
  );
});

const LIST = 'datagokr.list_holidays';
const BUSINESS = 'datagokr.is_business_day';
const holidayItem = (locdate, dateName, isHoliday = 'Y') =>
  `<item><dateKind>01</dateKind><dateName>${dateName}</dateName><isHoliday>${isHoliday}</isHoliday><locdate>${locdate}</locdate><seq>1</seq></item>`;
const holidays = (...items) =>
  xml(
    `<response><header><resultCode>00</resultCode><resultMsg>NORMAL SERVICE.</resultMsg></header><body><items>${items.join('')}</items><numOfRows>100</numOfRows><pageNo>1</pageNo><totalCount>${items.length}</totalCount></body></response>`,
  );
const YEAR_2026 = () =>
  holidays(
    holidayItem('20260101', '1월1일'),
    holidayItem('20260302', '대체공휴일(삼일절)'),
    holidayItem('20260603', '전국동시지방선거'),
  );
const business = async (date, respond = YEAR_2026) => {
  const fetcher = scriptedFetcher(respond);
  const parsed = parseDatagokrInput(BUSINESS, { date });
  return [
    await runDatagokr(BUSINESS, parsed, { serviceKey: KEY }, fetcher),
    fetcher,
  ];
};

test('parses list_holidays and is_business_day input', () => {
  assert.deepEqual(parseDatagokrInput(LIST, { year: 2026, month: 3 }), {
    pageNo: 1,
    numOfRows: 100,
    solYear: '2026',
    solMonth: '03',
  });
  assert.equal(parseDatagokrInput(LIST, { year: 2026 }).solMonth, undefined);
  assert.deepEqual(parseDatagokrInput(BUSINESS, { date: '2026-03-02' }), {
    pageNo: 1,
    numOfRows: 100,
    date: '2026-03-02',
    solYear: '2026',
  });
  for (const bad of [
    null,
    {},
    { year: '2026' },
    { year: 1800 },
    { year: 2026, month: 0 },
    { year: 2026, month: 13 },
    { year: 2026, page: 1 },
  ])
    assert.equal(parseDatagokrInput(LIST, bad), null, JSON.stringify(bad));
  for (const bad of [
    null,
    {},
    { date: '2026-02-30' },
    { date: '2026-13-01' },
    { date: '20260302' },
    { date: 20260302 },
    { date: '1800-01-01' },
    { date: '2026-03-02', x: 1 },
  ])
    assert.equal(parseDatagokrInput(BUSINESS, bad), null, JSON.stringify(bad));
});

test('list_holidays reads the month items', async () => {
  const fetcher = scriptedFetcher(() => YEAR_2026());
  const result = await runDatagokr(
    LIST,
    parseDatagokrInput(LIST, { year: 2026, month: 3 }),
    { serviceKey: KEY },
    fetcher,
  );
  const url = new URL(fetcher.calls[0].url);
  assert.equal(
    url.pathname,
    '/B090041/openapi/service/SpcdeInfoService/getRestDeInfo',
  );
  assert.equal(url.searchParams.get('solYear'), '2026');
  assert.equal(url.searchParams.get('solMonth'), '03');
  assert.equal(result.data.items[1].dateName, '대체공휴일(삼일절)');
  assertMatchesSchema(datagokr.tools[2].output, result.data);
});

test('is_business_day: weekday, weekend, holiday and substitute holiday', async () => {
  const [weekday] = await business('2026-03-03');
  assert.deepEqual(weekday.data, {
    date: '2026-03-03',
    is_business_day: true,
    reason: 'weekday',
    source: '한국천문연구원_특일 정보 (data.go.kr 15012690)',
  });
  const [holiday, fetcher] = await business('2026-01-01');
  assert.equal(holiday.data.is_business_day, false);
  assert.equal(holiday.data.reason, 'holiday');
  assert.equal(holiday.data.holiday_name, '1월1일');
  assert.equal(
    new URL(fetcher.calls[0].url).searchParams.get('solMonth'),
    null,
  );
  const [substitute] = await business('2026-03-02');
  assert.equal(substitute.data.holiday_name, '대체공휴일(삼일절)');
  assert.equal(substitute.data.is_business_day, false);
  // An election day is listed with isHoliday Y like any holiday.
  assert.equal((await business('2026-06-03'))[0].data.is_business_day, false);
  assertMatchesSchema(datagokr.tools[3].output, holiday.data);
  // An item that is listed but not a holiday does not count.
  const [notHoliday] = await business('2026-03-03', () =>
    holidays(holidayItem('20260303', '기념일', 'N')),
  );
  assert.equal(notHoliday.data.is_business_day, true);
});

test('is_business_day: a weekend is not a business day and needs no call', async () => {
  for (const date of ['2026-03-07', '2026-03-08']) {
    const [result, fetcher] = await business(date, () => {
      throw new Error('no call expected');
    });
    assert.equal(result.data.is_business_day, false);
    assert.equal(result.data.reason, 'weekend');
    assert.equal(fetcher.calls.length, 0);
  }
});

test('is_business_day: a year with no data yet is an error, not a business day', async () => {
  for (const respond of [
    () => holidays(),
    () =>
      xml(
        '<response><header><resultCode>03</resultCode><resultMsg>NODATA_ERROR</resultMsg></header></response>',
      ),
  ])
    assert.deepEqual((await business('2031-03-03', respond))[0], {
      status: 422,
      error: 'holiday_data_unavailable',
      providerAttempts: 1,
    });
});

test('holiday tools map key errors, 5xx and non-XML replies', async () => {
  const cases = [
    [() => gateway(30, 'x'), 403, 'provider_key_not_approved'],
    [() => gateway(22, 'x'), 429, 'provider_rate_limited'],
    [() => new Response('down', { status: 500 }), 502, 'provider_error'],
    [() => new Response('<html>Bad gateway</html>'), 502, 'provider_error'],
    [() => new Response('not json {'), 502, 'provider_error'],
    [() => new Error('network'), 502, 'provider_unavailable'],
  ];
  for (const [response, status, error] of cases)
    for (const [tool, input] of [
      [LIST, { year: 2026 }],
      [BUSINESS, { date: '2026-03-03' }],
    ])
      assert.deepEqual(
        await runDatagokr(
          tool,
          parseDatagokrInput(tool, input),
          { serviceKey: KEY },
          scriptedFetcher(response),
        ),
        { status, error, providerAttempts: 1 },
      );
});

test('is_business_day refuses to answer from an incomplete holiday list', async () => {
  // totalCount says 2 but one item came back, and the missing one could be the date.
  const [result] = await business('2026-03-02', () =>
    xml(
      `<response><header><resultCode>00</resultCode></header><body><items>${holidayItem('20260101', '1월1일')}</items><totalCount>2</totalCount></body></response>`,
    ),
  );
  assert.deepEqual(result, {
    status: 502,
    error: 'provider_error',
    providerAttempts: 1,
  });
});

test('a reply over the size cap is a provider_error and the read stops', async () => {
  let pulls = 0;
  const chunk = new Uint8Array(1_000_000).fill(32);
  const body = new ReadableStream({
    pull(controller) {
      pulls += 1;
      controller.enqueue(chunk);
    },
  });
  const fetcher = scriptedFetcher(() => new Response(body, { status: 200 }));
  const result = await runDatagokr(
    COMPANIES,
    parseDatagokrInput(COMPANIES, { name: '삼성' }),
    { serviceKey: KEY },
    fetcher,
  );
  assert.equal(result.error, 'provider_error');
  assert.ok(pulls < 20, `read ${pulls} chunks`);
});
