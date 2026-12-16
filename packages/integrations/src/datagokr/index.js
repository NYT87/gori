// 공공데이터포털 (data.go.kr) reads on the workspace's own service key: development quotas are small and each API needs its own
// usage approval, so one shared key would not scale. Each tool is one chosen API, not a generic "call any API" tool.
// The APIs here are published with no restriction on use (이용허락범위 제한 없음), except that the KMA forecast is KOGL Type 1
// (출처표시: credit the source) and TourAPI images carry their own type; results carry `source` for attribution.
import { int, list, object, output, str } from '../schema.js';
import {
  parseDatagokrInput,
  runDatagokr,
  TOURISM_CONTENT_TYPES,
} from './api.js';

const page = {
  type: 'integer',
  minimum: 1,
  maximum: 99999,
  default: 1,
  description: 'Result page.',
};
const pageSize = (maximum) => ({
  type: 'integer',
  minimum: 1,
  maximum,
  default: 10,
  description: 'Results per page.',
});
const language = {
  type: 'string',
  enum: ['ko', 'en'],
  default: 'ko',
  description:
    'ko uses the Korean tourism service, en the English one (fewer entries, English text).',
};
const num = { type: 'number' };
const tool = (
  name,
  title,
  summary,
  description,
  input,
  out = {
    total_count: int,
    page: int,
    page_size: int,
    items: list,
    source: str,
  },
) => ({
  access: 'read',
  id: `datagokr.${name}`,
  title,
  summary,
  description,
  input,
  output: output(out),
  parse: (value) => parseDatagokrInput(`datagokr.${name}`, value),
  run: ({ input: params, secrets, fetch }) =>
    runDatagokr(`datagokr.${name}`, params, secrets, fetch),
});

export default {
  id: 'datagokr',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'data.go.kr', ko: '공공데이터포털' },
  description: {
    en: 'Read chosen Korean public-sector APIs from data.go.kr: company registry data, apartment sale prices, Korean public holidays, KMA weather forecasts and Korea Tourism Organization (TourAPI) places.',
    ko: '공공데이터포털의 일부 공공 API(기업기본정보, 아파트 매매 실거래가, 특일 정보, 기상청 단기예보, 한국관광공사 관광정보)를 조회합니다.',
  },
  hint: {
    en: 'Each workspace enters its own service key, and applies on data.go.kr (활용신청) for every API its tools use: 금융위원회_기업기본정보, 국토교통부_아파트 매매 실거래가 자료, 한국천문연구원_특일 정보, 기상청_단기예보 조회서비스, and 한국관광공사 국문 or 영문 관광정보 서비스_GW.',
    ko: '각 워크스페이스가 자체 인증키를 입력하고, 도구가 쓰는 API마다 공공데이터포털에서 활용신청합니다: 금융위원회_기업기본정보, 국토교통부_아파트 매매 실거래가 자료, 한국천문연구원_특일 정보, 기상청_단기예보 조회서비스, 한국관광공사 국문 또는 영문 관광정보 서비스_GW.',
  },
  credentials: [
    {
      name: 'serviceKey',
      label: { en: 'Service key (Decoding)', ko: '일반 인증키 (Decoding)' },
      hint: {
        en: 'On data.go.kr, My page > 개발계정: copy the Decoding key, not the Encoding one.',
        ko: '공공데이터포털 마이페이지 > 개발계정에서 Encoding이 아닌 Decoding 키를 복사하세요.',
      },
    },
  ],
  tools: [
    tool(
      'search_companies',
      'data.go.kr company outline',
      'Company registry outline (English name, CEO, business registration number, address, founding date, listing) from the Financial Services Commission, by 13-digit corporate registration number or company name. Complements dart.get_company. Source: 금융위원회, data.go.kr.',
      '금융위원회_기업기본정보 기업개요조회',
      object({
        crno: {
          type: 'string',
          pattern: '^\\d{13}$',
          description:
            '13-digit corporate registration number (법인등록번호), digits only. Give it, name, or both.',
        },
        name: {
          type: 'string',
          minLength: 1,
          maxLength: 100,
          description: 'Company name (법인명), in Korean as registered.',
        },
        page,
        page_size: pageSize(100),
      }),
    ),
    tool(
      'list_apartment_trades',
      'data.go.kr apartment sale prices',
      'Apartment sale transactions (price in 10,000 won, area, floor, contract date) reported to the Ministry of Land, Infrastructure and Transport, for one district and contract month. Source: 국토교통부, data.go.kr.',
      '국토교통부_아파트 매매 실거래가 자료',
      object(
        {
          region_code: {
            type: 'string',
            pattern: '^\\d{5}$',
            description:
              'District code (시군구): the first 5 digits of the 10-digit 법정동코드, for example 11110 for 서울 종로구.',
          },
          deal_month: {
            type: 'string',
            pattern: '^\\d{4}-\\d{2}$',
            description:
              'Contract month, YYYY-MM, from 2006-01 to the current month.',
          },
          page,
          page_size: pageSize(1000),
        },
        ['region_code', 'deal_month'],
      ),
    ),
    tool(
      'list_holidays',
      'Korean public holidays',
      'Official Korean public holidays (공휴일) for a year or one month, as the Korea Astronomy and Space Science Institute lists them: date (locdate, YYYYMMDD), name (dateName) and isHoliday. Substitute and temporary holidays appear once officially announced, so a future year may be empty or incomplete. Source: 한국천문연구원, data.go.kr.',
      '한국천문연구원_특일 정보 공휴일 정보 조회',
      object(
        {
          year: {
            type: 'integer',
            minimum: 1900,
            maximum: 2100,
            description: 'Year, for example 2026.',
          },
          month: {
            type: 'integer',
            minimum: 1,
            maximum: 12,
            description: 'Month 1 to 12. Omit for the whole year.',
          },
        },
        ['year'],
      ),
    ),
    tool(
      'is_business_day',
      'Korean business day check',
      'Whether a date is a Korean business day: false on a Saturday, a Sunday or an official public holiday (substitute holidays included), otherwise true. Saturday counts as not a business day. A holiday announced later (temporary, election or newly legislated) is not known until the API lists it, so a true answer for a far-future date can change. If the year has no holiday data published yet it fails with 422 holiday_data_unavailable instead of guessing. Source: 한국천문연구원, data.go.kr.',
      '한국천문연구원_특일 정보 공휴일 정보 조회',
      object(
        {
          date: {
            type: 'string',
            pattern: '^\\d{4}-\\d{2}-\\d{2}$',
            description: 'Date, YYYY-MM-DD.',
          },
        },
        ['date'],
      ),
      {
        date: str,
        is_business_day: { type: 'boolean' },
        reason: { type: 'string', enum: ['weekday', 'weekend', 'holiday'] },
        holiday_name: str,
        source: str,
      },
    ),
    tool(
      'get_weather_forecast',
      'Korean weather forecast',
      'Weather for a point in South Korea from the Korea Meteorological Administration, by latitude and longitude (converted to the KMA 5 km grid), one entry per time slot with temperature (C), sky, precipitation type, precipitation probability (%), precipitation, humidity (%), wind speed (m/s, or wind_strength on the last forecast day) and wind direction (deg). kind: now (current observation), short (next ~6 hours, hourly) or forecast (default, ~5 days: hourly, then 3-hourly on the last day, where precipitation and snowfall are given as ranges and wind as wind_strength instead of wind_speed; also daily min/max temperature). A missing value is left out. The release time is chosen automatically; times are KST (+09:00). To go from an address to coordinates use kakao_search.search_address. Source: 기상청, data.go.kr (KOGL Type 1: credit the source).',
      '기상청_단기예보 조회서비스 초단기실황, 초단기예보, 단기예보 조회',
      object(
        {
          latitude: {
            type: 'number',
            minimum: 32,
            maximum: 39.5,
            description: 'Latitude in degrees, WGS84.',
          },
          longitude: {
            type: 'number',
            minimum: 124,
            maximum: 132.5,
            description: 'Longitude in degrees, WGS84.',
          },
          kind: {
            type: 'string',
            enum: ['now', 'short', 'forecast'],
            default: 'forecast',
            description:
              'now: current observation. short: hourly forecast for about 6 hours. forecast: about 5 days.',
          },
        },
        ['latitude', 'longitude'],
      ),
      {
        kind: str,
        grid: { type: 'object' },
        base_time: str,
        items: list,
        source: str,
      },
    ),
    tool(
      'search_tourism',
      'Korea tourism search',
      'Search Korea Tourism Organization (TourAPI) places: attractions, festivals, lodging, food and more, by keyword or by location (latitude, longitude and radius in meters, nearest first). Give exactly one of keyword or latitude with longitude. Each result has content_id (use get_tourism_detail), content_type, title, address, latitude, longitude, image and, for a location search, distance in meters, plus image_license (the copyright type of the image, for example Type1 or Type3: show it with the image). To go from an address to coordinates use kakao_search.search_address. Source: 한국관광공사, data.go.kr.',
      '한국관광공사 TourAPI 4.0 키워드조회, 위치기반 관광정보조회',
      object({
        keyword: {
          type: 'string',
          minLength: 1,
          maxLength: 100,
          description:
            'Search keyword (Korean for the ko service; the en service takes English).',
        },
        latitude: {
          type: 'number',
          description: 'Latitude for a location search.',
        },
        longitude: {
          type: 'number',
          description: 'Longitude for a location search.',
        },
        radius: {
          type: 'integer',
          minimum: 1,
          maximum: 20000,
          default: 1000,
          description:
            'Search radius in meters. Location searches only: combining it with keyword is invalid input.',
        },
        content_type: {
          type: 'string',
          enum: TOURISM_CONTENT_TYPES,
          description:
            'Only this kind of place. Location searches only: the keyword search cannot filter by type, so combining it with keyword is invalid input.',
        },
        language,
        page,
        page_size: pageSize(100),
      }),
    ),
    tool(
      'get_tourism_detail',
      'Korea tourism place detail',
      'One Korea Tourism Organization (TourAPI) place by content_id from search_tourism: title, overview, address, homepage, business phone, coordinates, images and the image copyright type. Fails with 404 not_found for an unknown id. Images carry their own copyright type: show the source. Source: 한국관광공사, data.go.kr.',
      '한국관광공사 TourAPI 4.0 공통정보조회',
      object(
        {
          content_id: {
            type: 'string',
            pattern: '^\\d{1,12}$',
            description: 'The content_id of a search_tourism result.',
          },
          language,
        },
        ['content_id'],
      ),
      {
        content_id: str,
        content_type: str,
        title: str,
        overview: str,
        address: str,
        homepage: str,
        tel: str,
        latitude: num,
        longitude: num,
        image: str,
        image_license: str,
        images: { type: 'array', items: str },
        source: str,
      },
    ),
  ],
};
