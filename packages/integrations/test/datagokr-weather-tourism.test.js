import test from 'node:test';
import assert from 'node:assert/strict';
import {
  kmaBaseTime,
  parseDatagokrInput,
  runDatagokr,
  toKmaGrid,
} from '../src/datagokr/api.js';
import datagokr from '../src/datagokr/index.js';
import { assertMatchesSchema, scriptedFetcher } from './helpers.js';

const WEATHER = 'datagokr.get_weather_forecast';
const SEARCH = 'datagokr.search_tourism';
const DETAIL = 'datagokr.get_tourism_detail';
const KEY = 'ab+cd/ef==';
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status });
const reply = (items, code = '00', extra = {}) => ({
  response: {
    header: { resultCode: code, resultMsg: 'X' },
    body: {
      totalCount: [items].flat().length,
      items: { item: items },
      ...extra,
    },
  },
});
const tool = (id) => datagokr.tools.find((t) => t.id === id);
// KST wall clock as a Date.
const kst = (text) => new Date(`${text}:00+09:00`);

test('grid conversion matches known KMA grid points', () => {
  // Seoul and the cities below are the 동네예보 grid values KMA publishes (Seoul 60,127; Busan 98,76; Gwangju 58,74;
  // Daejeon 67,100; Jeju 52,38).
  for (const [lat, lon, nx, ny] of [
    [37.5665, 126.978, 60, 127],
    [35.1796, 129.0756, 98, 76],
    [35.1595, 126.8526, 58, 74],
    [36.3504, 127.3845, 67, 100],
    [33.489, 126.4983, 52, 38],
  ])
    assert.deepEqual(toKmaGrid(lat, lon), { nx, ny }, `${lat},${lon}`);
  assert.equal(toKmaGrid(30, 127), null);
  assert.equal(toKmaGrid(37.5, 140), null);
});

test('base_date and base_time follow the release schedule', () => {
  const at = (kind, text) => kmaBaseTime(kind, kst(text));
  // 단기예보: releases 02..23 every 3 h, out 10 minutes later; before 02:10 it is the previous day's 2300.
  assert.deepEqual(at('forecast', '2026-12-12T02:10'), {
    base_date: '20261212',
    base_time: '0200',
  });
  assert.deepEqual(at('forecast', '2026-12-12T02:09'), {
    base_date: '20261211',
    base_time: '2300',
  });
  assert.deepEqual(at('forecast', '2026-12-12T00:05'), {
    base_date: '20261211',
    base_time: '2300',
  });
  assert.deepEqual(at('forecast', '2026-12-12T23:09'), {
    base_date: '20261212',
    base_time: '2000',
  });
  assert.deepEqual(at('forecast', '2026-12-12T14:30'), {
    base_date: '20261212',
    base_time: '1400',
  });
  assert.deepEqual(at('forecast', '2026-12-12T13:59'), {
    base_date: '20261212',
    base_time: '1100',
  });
  // 초단기실황: HH00, out after HH10.
  assert.deepEqual(at('now', '2026-12-12T10:10'), {
    base_date: '20261212',
    base_time: '1000',
  });
  assert.deepEqual(at('now', '2026-12-12T10:09'), {
    base_date: '20261212',
    base_time: '0900',
  });
  assert.deepEqual(at('now', '2027-01-01T00:10'), {
    base_date: '20270101',
    base_time: '0000',
  });
  assert.deepEqual(at('now', '2027-01-01T00:09'), {
    base_date: '20261231',
    base_time: '2300',
  });
  // 초단기예보: HH30, out after HH45.
  assert.deepEqual(at('short', '2026-12-12T10:45'), {
    base_date: '20261212',
    base_time: '1030',
  });
  assert.deepEqual(at('short', '2026-12-12T10:44'), {
    base_date: '20261212',
    base_time: '0930',
  });
  assert.deepEqual(at('short', '2026-12-12T00:10'), {
    base_date: '20261211',
    base_time: '2330',
  });
  // A UTC clock just before midnight KST is already the next KST day.
  assert.deepEqual(kmaBaseTime('now', new Date('2026-12-12T15:50:00Z')), {
    base_date: '20261213',
    base_time: '0000',
  });
});

test('parses weather input and rejects bad input', () => {
  const now = kst('2026-12-12T09:00');
  assert.deepEqual(
    parseDatagokrInput(
      WEATHER,
      { latitude: 37.5665, longitude: 126.978 },
      undefined,
      now,
    ),
    {
      kind: 'forecast',
      pageNo: 1,
      numOfRows: 2000,
      base_date: '20261212',
      base_time: '0800',
      nx: 60,
      ny: 127,
    },
  );
  assert.equal(
    parseDatagokrInput(
      WEATHER,
      { latitude: 37.5665, longitude: 126.978, kind: 'now' },
      undefined,
      now,
    ).numOfRows,
    100,
  );
  for (const bad of [
    {},
    { latitude: 37.5 },
    { latitude: '37.5', longitude: 127 },
    { latitude: 48.85, longitude: 2.35 },
    { latitude: 37.5, longitude: 127, kind: 'week' },
    ...['toString', 'constructor', '__proto__'].map((kind) => ({
      latitude: 37.5,
      longitude: 127,
      kind,
    })),
    { latitude: 37.5, longitude: 127, extra: 1 },
    { latitude: Number.NaN, longitude: 127 },
  ])
    assert.equal(
      parseDatagokrInput(WEATHER, bad, undefined, now),
      null,
      JSON.stringify(bad),
    );
});

const params = (kind, now) =>
  parseDatagokrInput(
    WEATHER,
    { latitude: 37.5665, longitude: 126.978, kind },
    undefined,
    now,
  );
const row = (
  category,
  fcstValue,
  fcstDate = '20261212',
  fcstTime = '0900',
) => ({
  baseDate: '20261212',
  baseTime: '0800',
  category,
  fcstDate,
  fcstTime,
  fcstValue,
  nx: 60,
  ny: 127,
});

test('forecast groups rows per time slot with plain words', async () => {
  const fetcher = scriptedFetcher(() =>
    json(
      reply([
        row('TMP', '3'),
        row('SKY', '3'),
        row('PTY', '1'),
        row('POP', '60'),
        row('PCP', '1.0mm'),
        row('REH', '70'),
        row('WSD', '2.5'),
        row('VEC', '270'),
        row('UUU', '1'),
        row('SNO', '적설없음'),
        row('TMP', '-2', '20261212', '0000'),
        row('PCP', '강수없음', '20261212', '0000'),
        row('TMX', '7.0', '20261212', '1500'),
      ]),
    ),
  );
  const result = await runDatagokr(
    WEATHER,
    params('forecast', kst('2026-12-12T09:00')),
    { serviceKey: KEY },
    fetcher,
  );
  const url = new URL(fetcher.calls[0].url);
  assert.equal(
    url.origin + url.pathname,
    'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst',
  );
  assert.equal(url.searchParams.get('dataType'), 'JSON');
  assert.equal(url.searchParams.get('base_date'), '20261212');
  assert.equal(url.searchParams.get('base_time'), '0800');
  assert.equal(url.searchParams.get('nx'), '60');
  assert.equal(url.searchParams.get('ny'), '127');
  assert.deepEqual(result.data.grid, { nx: 60, ny: 127 });
  assert.equal(result.data.base_time, '2026-12-12T08:00:00+09:00');
  assert.deepEqual(result.data.items, [
    {
      time: '2026-12-12T00:00:00+09:00',
      temperature: -2,
      precipitation: 'none',
    },
    {
      time: '2026-12-12T09:00:00+09:00',
      temperature: 3,
      sky: 'mostly_cloudy',
      precipitation_type: 'rain',
      precipitation_probability: 60,
      precipitation: '1.0mm',
      snowfall: 'none',
      humidity: 70,
      wind_speed: 2.5,
      wind_direction: 270,
    },
    { time: '2026-12-12T15:00:00+09:00', max_temperature: 7 },
  ]);
  assert.match(result.data.source, /15084084/);
  assertMatchesSchema(tool(WEATHER).output, result.data);
});

test('now is one observation and short is the hourly forecast', async () => {
  const obs = (category, obsrValue) => ({
    baseDate: '20261212',
    baseTime: '0900',
    nx: 60,
    ny: 127,
    category,
    obsrValue,
  });
  const fetcher = scriptedFetcher(() =>
    json(
      reply([
        obs('T1H', '4.5'),
        obs('RN1', '0'),
        obs('PTY', '0'),
        obs('REH', '55'),
      ]),
    ),
  );
  const now = await runDatagokr(
    WEATHER,
    params('now', kst('2026-12-12T09:41')),
    { serviceKey: KEY },
    fetcher,
  );
  assert.match(new URL(fetcher.calls[0].url).pathname, /getUltraSrtNcst$/);
  assert.deepEqual(now.data.items, [
    {
      time: '2026-12-12T09:00:00+09:00',
      temperature: 4.5,
      precipitation: 'none',
      precipitation_type: 'none',
      humidity: 55,
    },
  ]);
  const shortFetcher = scriptedFetcher(() =>
    json(
      reply([
        row('T1H', '5', '20261212', '1000'),
        row('SKY', '1', '20261212', '1000'),
      ]),
    ),
  );
  const short = await runDatagokr(
    WEATHER,
    params('short', kst('2026-12-12T09:50')),
    { serviceKey: KEY },
    shortFetcher,
  );
  const url = new URL(shortFetcher.calls[0].url);
  assert.match(url.pathname, /getUltraSrtFcst$/);
  assert.equal(url.searchParams.get('base_time'), '0930');
  assert.deepEqual(short.data.items, [
    { time: '2026-12-12T10:00:00+09:00', temperature: 5, sky: 'clear' },
  ]);
});

const run = (toolId, input, response, now = kst('2026-12-12T09:00')) => {
  const fetcher = scriptedFetcher(response);
  return runDatagokr(
    toolId,
    parseDatagokrInput(toolId, input, undefined, now),
    { serviceKey: KEY },
    fetcher,
  ).then((result) => [result, fetcher]);
};
const gateway = (code) =>
  new Response(
    `<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnReasonCode>${code}</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`,
  );

test('weather and tourism map errors, also on HTTP 200, and no data', async () => {
  const cases = [
    [() => gateway('30'), 403, 'provider_key_not_approved'],
    [() => gateway('22'), 429, 'provider_rate_limited'],
    [() => gateway('29'), 403, 'provider_ip_blocked'],
    [() => gateway('32'), 403, 'provider_ip_blocked'],
    [
      () =>
        json(
          {
            OpenAPI_ServiceResponse: {
              cmmMsgHeader: { returnReasonCode: '32' },
            },
          },
          401,
        ),
      403,
      'provider_ip_blocked',
    ],
    [() => json(reply([], '29')), 403, 'provider_ip_blocked'],
    [() => json(reply([], '30')), 403, 'provider_key_not_approved'],
    [() => json(reply([], '22')), 429, 'provider_rate_limited'],
    [() => json(reply([], '99')), 502, 'provider_error'],
    [() => json(reply([], '0010')), 502, 'provider_error'],
    [() => new Response('nope', { status: 500 }), 502, 'provider_error'],
    [() => new Response('<html/>'), 502, 'provider_error'],
  ];
  const weather = { latitude: 37.5665, longitude: 126.978 };
  for (const [response, status, error] of cases) {
    for (const [id, input] of [
      [WEATHER, weather],
      [SEARCH, { keyword: '경복궁' }],
      [DETAIL, { content_id: '126508' }],
    ]) {
      const [result] = await run(id, input, response);
      assert.equal(result.status, status, id);
      assert.equal(result.error, error, id);
      assert.ok(!JSON.stringify(result).includes('SERVICE ERROR'));
    }
  }
  // No weather rows (03) means the release is not out yet: retry, never "no weather".
  const [empty] = await run(WEATHER, weather, () =>
    json({
      response: { header: { resultCode: '03', resultMsg: 'NODATA_ERROR' } },
    }),
  );
  assert.equal(empty.status, 502);
  assert.equal(empty.error, 'provider_unavailable');
  // For a search it is an empty page, and so is an empty items string.
  const [none] = await run(SEARCH, { keyword: 'zzz' }, () =>
    json({
      response: {
        header: { resultCode: '0000', resultMsg: 'OK' },
        body: { items: '', numOfRows: 10, pageNo: 1, totalCount: 0 },
      },
    }),
  );
  assert.equal(none.data.total_count, 0);
  assert.deepEqual(none.data.items, []);
  const [missing] = await run(DETAIL, { content_id: '1' }, () =>
    json({
      response: {
        header: { resultCode: '0000', resultMsg: 'OK' },
        body: { items: '', totalCount: 0 },
      },
    }),
  );
  assert.equal(missing.status, 404);
  assert.equal(missing.error, 'not_found');
});

test('parses tourism input: exactly one of keyword or location', () => {
  assert.deepEqual(parseDatagokrInput(SEARCH, { keyword: ' 경복궁 ' }), {
    language: 'ko',
    pageNo: 1,
    numOfRows: 10,
    keyword: '경복궁',
  });
  assert.deepEqual(
    parseDatagokrInput(SEARCH, {
      latitude: 37.57,
      longitude: 126.98,
      radius: 20000,
      content_type: 'food',
      language: 'en',
      page: 2,
      page_size: 100,
    }),
    {
      language: 'en',
      pageNo: 2,
      numOfRows: 100,
      contentTypeId: '82',
      mapX: 126.98,
      mapY: 37.57,
      radius: 20000,
      arrange: 'E',
    },
  );
  assert.equal(
    parseDatagokrInput(SEARCH, {
      latitude: 37,
      longitude: 127,
      content_type: 'festival',
    }).contentTypeId,
    '15',
  );
  for (const bad of [
    {},
    { keyword: 'a', latitude: 37, longitude: 127 },
    { latitude: 37 },
    { longitude: 127 },
    { keyword: '' },
    { keyword: '  ' },
    { keyword: 'x'.repeat(101) },
    { latitude: 37, longitude: 127, radius: 20001 },
    { latitude: 37, longitude: 127, radius: 0 },
    { latitude: 95, longitude: 127 },
    { keyword: 'a', content_type: 'food' },
    { latitude: 37, longitude: 127, content_type: 'moon' },
    ...['toString', 'constructor', '__proto__'].flatMap((name) => [
      { latitude: 37, longitude: 127, content_type: name },
      { keyword: 'x', language: name, content_type: 'food' },
      { keyword: 'x', language: name },
    ]),
    { keyword: 'a', language: 'fr' },
    { keyword: 'a', page_size: 101 },
    { keyword: 'a', extra: 1 },
  ])
    assert.equal(parseDatagokrInput(SEARCH, bad), null, JSON.stringify(bad));
  assert.deepEqual(parseDatagokrInput(DETAIL, { content_id: '126508' }), {
    language: 'ko',
    pageNo: 1,
    numOfRows: 1,
    contentId: '126508',
  });
  for (const bad of [
    ...['toString', 'constructor', '__proto__'].map((language) => ({
      content_id: '1',
      language,
    })),
    {},
    { content_id: 126508 },
    { content_id: 'a1' },
    { content_id: '1', language: 'x' },
  ])
    assert.equal(parseDatagokrInput(DETAIL, bad), null, JSON.stringify(bad));
});

const place = {
  contentid: '126508',
  contenttypeid: '12',
  title: '경복궁',
  addr1: '서울특별시 종로구 사직로 161',
  addr2: '(세종로)',
  mapx: '126.9769930325',
  mapy: '37.5788222356',
  firstimage: 'http://tong.visitkorea.or.kr/a.jpg',
  dist: '320.5',
};

test('search_tourism by keyword and by location', async () => {
  const [keyword, fetcher] = await run(SEARCH, { keyword: '경복궁' }, () =>
    json(
      reply([{ ...place, cpyrhtDivCd: 'Type3' }], '0000', {
        numOfRows: 10,
        pageNo: 1,
        totalCount: 7,
      }),
    ),
  );
  const url = new URL(fetcher.calls[0].url);
  assert.equal(
    url.origin + url.pathname,
    'https://apis.data.go.kr/B551011/KorService2/searchKeyword2',
  );
  for (const [name, value] of [
    ['MobileOS', 'ETC'],
    ['MobileApp', 'Gori'],
    ['_type', 'json'],
    ['keyword', '경복궁'],
    ['contentTypeId', null],
  ])
    assert.equal(url.searchParams.get(name), value, name);
  assert.deepEqual(keyword.data, {
    total_count: 7,
    page: 1,
    page_size: 10,
    items: [
      {
        content_id: '126508',
        content_type: 'attraction',
        title: '경복궁',
        address: '서울특별시 종로구 사직로 161 (세종로)',
        latitude: 37.5788222356,
        longitude: 126.9769930325,
        image: 'http://tong.visitkorea.or.kr/a.jpg',
        image_license: 'Type3',
        distance: 320.5,
      },
    ],
    source: '한국관광공사_국문 관광정보 서비스_GW (data.go.kr 15101578)',
  });
  assertMatchesSchema(tool(SEARCH).output, keyword.data);

  const [near, nearFetcher] = await run(
    SEARCH,
    {
      latitude: 37.57,
      longitude: 126.98,
      radius: 500,
      language: 'en',
      content_type: 'attraction',
    },
    () => json(reply({ ...place, contenttypeid: '76', dist: '' })),
  );
  const nearUrl = new URL(nearFetcher.calls[0].url);
  assert.equal(nearUrl.pathname, '/B551011/EngService2/locationBasedList2');
  assert.equal(nearUrl.searchParams.get('mapX'), '126.98');
  assert.equal(nearUrl.searchParams.get('mapY'), '37.57');
  assert.equal(nearUrl.searchParams.get('radius'), '500');
  assert.equal(nearUrl.searchParams.get('contentTypeId'), '76');
  assert.equal(near.data.items[0].content_type, 'attraction');
  assert.equal(near.data.items[0].distance, undefined);
  assert.match(near.data.source, /15101753/);
});

test('get_tourism_detail returns plain text and the image license', async () => {
  const [result, fetcher] = await run(DETAIL, { content_id: '126508' }, () =>
    json(
      reply({
        ...place,
        overview: '조선의 <b>법궁</b>.<br />정문은 광화문&amp;',
        homepage:
          '<a href="http://royalpalace.go.kr" target="_blank">royalpalace</a>',
        tel: '02-3700-3900',
        firstimage2: 'http://tong.visitkorea.or.kr/b.jpg',
        cpyrhtDivCd: 'Type1',
      }),
    ),
  );
  const url = new URL(fetcher.calls[0].url);
  assert.equal(url.pathname, '/B551011/KorService2/detailCommon2');
  assert.equal(url.searchParams.get('contentId'), '126508');
  assert.deepEqual(result.data, {
    content_id: '126508',
    content_type: 'attraction',
    title: '경복궁',
    address: '서울특별시 종로구 사직로 161 (세종로)',
    latitude: 37.5788222356,
    longitude: 126.9769930325,
    image: 'http://tong.visitkorea.or.kr/a.jpg',
    overview: '조선의 법궁.\n정문은 광화문&',
    homepage: 'http://royalpalace.go.kr',
    tel: '02-3700-3900',
    images: [
      'http://tong.visitkorea.or.kr/a.jpg',
      'http://tong.visitkorea.or.kr/b.jpg',
    ],
    image_license: 'Type1',
    source: '한국관광공사_국문 관광정보 서비스_GW (data.go.kr 15101578)',
  });
  assertMatchesSchema(tool(DETAIL).output, result.data);
});

test('the tools are read-only and parse through the integration', () => {
  for (const id of [WEATHER, SEARCH, DETAIL]) {
    assert.equal(tool(id).access, 'read');
  }
  assert.equal(
    tool(WEATHER).parse({ latitude: 37.5, longitude: 127 }).kind,
    'forecast',
  );
  assert.equal(tool(SEARCH).parse({}), null);
});

test('a forecast cut short by the row limit fails closed', async () => {
  const [result] = await run(
    WEATHER,
    { latitude: 37.5665, longitude: 126.978 },
    () => json(reply([row('TMP', '3')], '00', { totalCount: 2001 })),
  );
  assert.equal(result.status, 502);
  assert.equal(result.error, 'provider_error');
});

test('tourism text is decoded before tags are stripped', async () => {
  const [result] = await run(DETAIL, { content_id: '126508' }, () =>
    json(
      reply({
        ...place,
        overview: '&lt;b&gt;hello&lt;/b&gt;&nbsp;',
        homepage: '<a href="http://x.kr/?a=1&amp;b=2">x</a>',
      }),
    ),
  );
  assert.equal(result.data.overview, 'hello');
  assert.equal(result.data.homepage, 'http://x.kr/?a=1&b=2');
  const [numeric] = await run(DETAIL, { content_id: '126508' }, () =>
    json(reply({ ...place, overview: 'a&#39;s &quot;b&quot; &#x41; &gt;' })),
  );
  assert.equal(numeric.data.overview, 'a\'s "b" A >');
  const [odd] = await run(DETAIL, { content_id: '126508' }, () =>
    json(
      reply({
        ...place,
        overview: 'Children &lt;12 years&gt; free',
        homepage:
          '&lt;a href=&quot;https://example.org&quot;&gt;Visit us&lt;/a&gt;',
        mapx: 'unknown',
      }),
    ),
  );
  assert.equal(odd.data.overview, 'Children <12 years> free');
  assert.equal(odd.data.homepage, 'https://example.org');
  assert.ok(!('longitude' in odd.data));
  const [quoted] = await run(DETAIL, { content_id: '126508' }, () =>
    json(
      reply({
        ...place,
        homepage: '<a href="https://example.org/?q=O&#39;Brien&amp;l=en">x</a>',
      }),
    ),
  );
  assert.equal(quoted.data.homepage, "https://example.org/?q=O'Brien&l=en");
  const [inner] = await run(DETAIL, { content_id: '126508' }, () =>
    json(
      reply({
        ...place,
        homepage:
          '<a href="https://example.org/?q=&quot;palace&quot;&amp;l=en">x</a>',
      }),
    ),
  );
  assert.equal(inner.data.homepage, 'https://example.org/?q="palace"&l=en');
  const [bad] = await run(DETAIL, { content_id: '126508' }, () =>
    json(reply({ ...place, overview: '<b>a</b> &#99999999;' })),
  );
  assert.equal(bad.data.overview, 'a &#99999999;');
});

test('odd weather rows never throw, and amounts are in English', async () => {
  const input = { latitude: 37.5665, longitude: 126.978, kind: 'short' };
  const row = (category, fcstValue) => ({
    category,
    fcstDate: '20261212',
    fcstTime: '0900',
    fcstValue,
  });
  for (const stamps of [
    {},
    { baseDate: '20261212', baseTime: '0830' }, // the release time is not the forecast time
    { fcstDate: '', fcstTime: '' },
    { fcstDate: '20260231', fcstTime: '1200' },
    { fcstDate: '20261212', fcstTime: '2960' },
  ]) {
    const [broken] = await run(WEATHER, input, () =>
      json(reply([{ category: 'T1H', fcstValue: '3', ...stamps }])),
    );
    assert.equal(broken.error, 'provider_error');
  }
  const [observed] = await run(WEATHER, { ...input, kind: 'now' }, () =>
    json(reply([{ category: 'T1H', obsrValue: '3', baseDate: '20261212' }])),
  );
  assert.equal(observed.error, 'provider_error');
  const [numeric] = await run(WEATHER, input, () =>
    json(reply([{ ...row('T1H', 3), fcstDate: 20261212 }])),
  );
  assert.deepEqual(numeric.data.items, [
    { time: '2026-12-12T09:00:00+09:00', temperature: 3 },
  ]);
  for (const [value, expected] of [
    ['1mm 미만', 'under 1mm'],
    ['50.0mm 이상', '50.0mm or more'],
    ['30.0~50.0mm', '30.0~50.0mm'],
    ['null', 'none'],
  ]) {
    const [result] = await run(WEATHER, input, () =>
      json(reply([row('constructor', '1'), row('RN1', value)])),
    );
    assert.deepEqual(result.data.items, [
      { time: '2026-12-12T09:00:00+09:00', precipitation: expected },
    ]);
  }
});

test('a keyword search rejects a radius, and a null radius is invalid', () => {
  assert.equal(
    parseDatagokrInput(SEARCH, { latitude: 37, longitude: 127, radius: null }),
    null,
  );
  assert.equal(parseDatagokrInput(SEARCH, { keyword: 'a', radius: 500 }), null);
});

// A forecast released at `base_time` on 2026-12-30 (so the days cross a month end), one value per category on `date`.
const forecastRows = (base_time, date, rows) =>
  rows.map(([category, fcstValue]) => ({
    ...row(category, fcstValue, date, '1200'),
    baseDate: '20261230',
    baseTime: base_time,
  }));
const slotsOf = async (base_time, rows) => {
  const [result] = await run(
    WEATHER,
    { latitude: 37.5665, longitude: 126.978 },
    () => json(reply(rows)),
    kst(`2026-12-30T${base_time.slice(0, 2)}:30`),
  );
  return result.data.items;
};

test('values of 900 or more in size are missing and left out', async () => {
  const rows = forecastRows('0200', '20261230', [
    ['TMP', '900'],
    ['REH', '-900'],
    ['VEC', '-999'],
    ['WSD', '999'],
    ['POP', '90'],
  ]);
  assert.deepEqual(await slotsOf('0200', rows), [
    { time: '2026-12-30T12:00:00+09:00', precipitation_probability: 90 },
  ]);
  const kept = forecastRows('0200', '20261230', [['TMP', '-12.3']]);
  assert.deepEqual(await slotsOf('0200', kept), [
    { time: '2026-12-30T12:00:00+09:00', temperature: -12.3 },
  ]);
  // A slot with nothing left does not appear at all.
  const none = forecastRows('0200', '20261230', [
    ['TMP', '-999'],
    ['SKY', '9'],
  ]);
  assert.deepEqual(await slotsOf('0200', none), []);
});

test('extended days give precipitation, snowfall and wind as codes', async () => {
  const codes = [
    ['PCP', '2'],
    ['SNO', '1'],
    ['WSD', '3'],
    ['TMP', '1'],
  ];
  // 02-14 h release: 글피 is base_date + 3 (2027-01-02 here). 17-23 h: 그글피 is base_date + 4 (2027-01-03).
  for (const [base_time, first, before] of [
    ['0200', '20270102', '20270101'],
    ['1400', '20270102', '20270101'],
    ['1700', '20270103', '20270102'],
    ['2300', '20270103', '20270102'],
  ]) {
    const [extended] = await slotsOf(
      base_time,
      forecastRows(base_time, first, codes),
    );
    assert.deepEqual(extended, {
      time: `${first.slice(0, 4)}-${first.slice(4, 6)}-${first.slice(6)}T12:00:00+09:00`,
      precipitation: 'moderate (3 to under 15mm/h)',
      snowfall: 'normal (under 1cm/h)',
      wind_strength: 'strong',
      temperature: 1,
    });
    const [plain] = await slotsOf(
      base_time,
      forecastRows(base_time, before, codes),
    );
    assert.equal(plain.precipitation, '2mm');
    assert.equal(plain.snowfall, '1cm');
    assert.equal(plain.wind_speed, 3);
    assert.equal(plain.wind_strength, undefined);
  }
  // Other codes and words in an extended slot.
  const day = '20270102';
  const [slot] = await slotsOf(
    '0200',
    forecastRows('0200', day, [
      ['PCP', '0'],
      ['SNO', '-'],
      ['WSD', '7'],
    ]),
  );
  assert.equal(slot.precipitation, 'none');
  assert.equal(slot.snowfall, 'none');
  assert.equal('wind_strength' in slot, false);
  const [text] = await slotsOf(
    '0200',
    forecastRows('0200', day, [
      ['PCP', '강수없음'],
      ['SNO', '적설없음'],
    ]),
  );
  assert.deepEqual([text.precipitation, text.snowfall], ['none', 'none']);
  const [amountText] = await slotsOf(
    '0200',
    forecastRows('0200', day, [['PCP', '1.0mm']]),
  );
  assert.equal(amountText.precipitation, '1.0mm');
  const unknown = await slotsOf(
    '0200',
    forecastRows('0200', day, [
      ['PCP', '9'],
      ['SNO', '1.5'],
    ]),
  );
  assert.deepEqual(unknown, []);
});

test('"0" and "-" mean none in every kind', async () => {
  const [result] = await run(
    WEATHER,
    { latitude: 37.5665, longitude: 126.978 },
    () =>
      json(
        reply([
          row('PCP', '0'),
          row('SNO', '0.0'),
          row('PCP', '-', '20261212', '1000'),
          row('SNO', '1', '20261212', '1000'),
        ]),
      ),
  );
  assert.deepEqual(result.data.items, [
    {
      time: '2026-12-12T09:00:00+09:00',
      precipitation: 'none',
      snowfall: 'none',
    },
    {
      time: '2026-12-12T10:00:00+09:00',
      precipitation: 'none',
      snowfall: '1cm',
    },
  ]);
});
