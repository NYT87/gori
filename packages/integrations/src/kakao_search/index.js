// Kakao Local keyword search on a platform key (the admin's) or the workspace's own Kakao REST API key.
import { list, object, output } from '../schema.js';

const SEARCH_URL = 'https://dapi.kakao.com/v2/local/search/keyword.json';

export default {
  id: 'kakao_search',
  contract: 1,
  kind: 'platform_key',
  name: { en: 'Kakao Search', ko: '카카오 검색' },
  description: { en: 'Search places across Korea by keyword with Kakao Local.', ko: '카카오 로컬로 전국의 장소를 키워드로 검색합니다.' },
  credentials: [{ name: 'restApiKey', label: { en: 'REST API key', ko: 'REST API 키' },
    hint: { en: 'Kakao Developers (developers.kakao.com): My Application → App Keys → REST API key.', ko: '카카오 디벨로퍼스(developers.kakao.com): 내 애플리케이션 → 앱 키 → REST API 키.' } }],
  tools: [{
    access: 'read', id: 'kakao_search.search_places', title: 'Kakao place search', summary: 'Search places in Korea by keyword on Kakao.', description: '카카오 장소 검색',
    input: object({ query: { type: 'string', minLength: 1, maxLength: 200 } }, ['query']),
    output: output({ meta: { type: 'object' }, documents: list }),
    parse: input => (!input || typeof input.query !== 'string' || !input.query.trim() || input.query.length > 200 || Object.keys(input).some(key => key !== 'query') ? null : { query: input.query.trim() }),
    // Kakao's body is never forwarded: failures become stable codes.
    async run({ input, secrets, fetch }) {
      const url = new URL(SEARCH_URL);
      url.searchParams.set('query', input.query);
      try {
        const response = await fetch(url, { headers: { Authorization: `KakaoAK ${secrets.restApiKey}` }, redirect: 'error', signal: AbortSignal.timeout(10000) });
        if (!response.ok) return { status: response.status === 429 ? 429 : 502, error: 'provider_error', providerAttempts: 1 };
        return { status: 200, data: await response.json(), providerAttempts: 1 };
      } catch {
        return { status: 502, error: 'provider_unavailable', providerAttempts: 1 };
      }
    },
  }],
};
