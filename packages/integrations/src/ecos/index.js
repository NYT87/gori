// Korean economic statistics from the Bank of Korea's ECOS Open API (한국은행 경제통계시스템), on the workspace's own ECOS key.
// own_key_only because the terms (reuse through a hosted service, one key for several workspaces) are unconfirmed.
import { int, list, object, output, str } from '../schema.js';
import { parseEcosInput, runEcos } from './api.js';

const page = {
  page: {
    type: 'integer',
    minimum: 1,
    maximum: 100000,
    default: 1,
    description: 'Result page.',
  },
  page_size: {
    type: 'integer',
    minimum: 1,
    maximum: 1000,
    default: 100,
    description: 'Results per page.',
  },
};
const table = {
  type: 'string',
  pattern: '^[0-9A-Za-z_*]{1,30}$',
  description:
    'Statistic table code (통계표코드, STAT_CODE), e.g. 722Y001 for the base rate; find it with ecos.search_tables.',
};
const result = output({
  total_count: int,
  page: int,
  page_size: int,
  items: list,
  source: str,
});
const tool = (id, title, summary, description, properties, required) => ({
  access: 'read',
  id: `ecos.${id}`,
  title,
  summary,
  description,
  input: object({ ...properties, ...page }, required),
  output: result,
  parse: (value) => parseEcosInput(`ecos.${id}`, value),
  run: ({ input: parsed, secrets, fetch }) => runEcos(parsed, secrets, fetch),
});

export default {
  id: 'ecos',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'Bank of Korea ECOS', ko: '한국은행 ECOS' },
  description: {
    en: 'Korean economic statistics from the Bank of Korea Economic Statistics System (ECOS): base rate, market rates, exchange rates, prices, money supply, GDP. Source: 한국은행 경제통계시스템.',
    ko: '한국은행 경제통계시스템(ECOS)의 기준금리, 시장금리, 환율, 물가, 통화량, GDP 등 경제통계를 조회합니다. 출처: 한국은행 경제통계시스템.',
  },
  hint: {
    en: 'Each workspace enters its own ECOS key on the Bank of Korea ECOS page of its Integrations tab.',
    ko: '각 워크스페이스가 연동 탭의 한국은행 ECOS 페이지에서 자체 ECOS 인증키를 입력합니다.',
  },
  credentials: [
    {
      name: 'apiKey',
      label: { en: 'ECOS API key', ko: 'ECOS 인증키' },
      hint: {
        en: 'Apply for a free key at ecos.bok.or.kr/api (인증키 신청) after agreeing to the terms, then copy it.',
        ko: 'ecos.bok.or.kr/api에서 약관에 동의하고 인증키를 무료로 신청한 뒤 복사하세요.',
      },
    },
  ],
  tools: [
    tool(
      'list_key_statistics',
      'ECOS key statistics',
      'The 100 headline indicators (exchange rates, interest rates, prices, GDP and more) with their latest values.',
      '100대 통계지표',
      {},
    ),
    tool(
      'search_tables',
      'ECOS statistic tables',
      'Find statistic tables by part of their name (e.g. 기준금리, 소비자물가); each has a code for list_items and get_series. Only tables with data are returned.',
      '통계표 검색',
      {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 100,
          description: 'Part of the table name (통계표명), case-insensitive.',
        },
      },
      ['query'],
    ),
    tool(
      'list_items',
      'ECOS table items',
      "The item codes of a statistic table, with each item's unit, frequency and first and last period.",
      '통계 세부항목',
      { table },
      ['table'],
    ),
    tool(
      'get_series',
      'ECOS series',
      "A statistic table's values over a period at one frequency, for all items or the chosen ones.",
      '통계 조회',
      {
        table,
        frequency: {
          type: 'string',
          enum: ['A', 'Q', 'M', 'D'],
          description:
            'Frequency (주기): A annual, Q quarterly, M monthly, D daily.',
        },
        start: {
          type: 'string',
          description:
            'First period, in the frequency format: A 2023, Q 2023Q1, M 202301, D 20230101.',
        },
        end: {
          type: 'string',
          description: 'Last period, same format as start.',
        },
        items: {
          type: 'array',
          maxItems: 4,
          items: { type: 'string', pattern: '^[0-9A-Za-z_*]{1,30}$' },
          description:
            'Item codes (up to four, in the table order) from list_items; omit for every item.',
        },
      },
      ['table', 'frequency', 'start', 'end'],
    ),
  ],
};
