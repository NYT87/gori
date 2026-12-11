// National Tax Service (국세청) business registration status, through data.go.kr's odcloud API, on the workspace's own
// data.go.kr service key. The key goes only into the request URL, which is never logged or returned. Provider bodies and
// messages are never forwarded: failures become stable error codes.
import { int, list, object, output, str } from '../schema.js';

const API = 'https://api.odcloud.kr/api/nts-businessman/v1/status';
// 10 digits, optionally written 123-45-67890.
const NUMBER = '^(\\d{10}|\\d{3}-\\d{2}-\\d{5})$';

// Returns { b_no } for the provider, hyphens stripped, or null when invalid. NTS takes at most 100 numbers per call.
export function parse(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { business_numbers: numbers, ...extra } = input;
  if (Object.keys(extra).length || !Array.isArray(numbers)) return null;
  if (numbers.length < 1 || numbers.length > 100) return null;
  const pattern = new RegExp(NUMBER);
  if (!numbers.every((n) => typeof n === 'string' && pattern.test(n)))
    return null;
  return { b_no: numbers.map((n) => n.replaceAll('-', '')) };
}

// data.go.kr shows each key twice, URL-encoded and decoded; the decoded one is what URLSearchParams expects.
function decodedKey(key) {
  try {
    return key.includes('%') ? decodeURIComponent(key) : key;
  } catch {
    return key;
  }
}

const failed = { status: 502, error: 'provider_error', providerAttempts: 1 };

// The service answers 400, 411, 413 and 500 with a JSON `status_code`, and a success with status_code "OK".
// shortcut: the spec documents no quota or rate-limit response, so only HTTP 429 maps to provider_rate_limited; map
// odcloud's real over-quota answer once one is observed.
export async function run({ input, secrets, fetch }) {
  const url = new URL(API);
  url.searchParams.set('serviceKey', decodedKey(secrets.serviceKey));
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(input),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return { status: 502, error: 'provider_unavailable', providerAttempts: 1 };
  }
  if (response.status === 429)
    return { status: 429, error: 'provider_rate_limited', providerAttempts: 1 };
  if (!response.ok) return failed;
  try {
    const data = await response.json();
    return data?.status_code === 'OK' && Array.isArray(data.data)
      ? { status: 200, data, providerAttempts: 1 }
      : failed;
  } catch {
    return failed;
  }
}

export default {
  id: 'nts',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'NTS business status', ko: '국세청 사업자등록 상태조회' },
  description: {
    en: 'Check Korean business registration numbers with the National Tax Service: active, suspended or closed, and the tax type.',
    ko: '국세청에서 사업자등록번호의 상태(계속사업자, 휴업자, 폐업자)와 과세유형을 조회합니다.',
  },
  hint: {
    en: 'Each workspace enters its own data.go.kr service key on the NTS page of its Integrations tab.',
    ko: '각 워크스페이스가 연동 탭의 국세청 페이지에서 자체 공공데이터포털 서비스 키를 입력합니다.',
  },
  credentials: [
    {
      name: 'serviceKey',
      label: { en: 'data.go.kr service key', ko: '공공데이터포털 서비스 키' },
      hint: {
        en: 'Apply for 국세청_사업자등록정보 진위확인 및 상태조회 서비스 at data.go.kr (approved automatically), then copy the service key from My Page.',
        ko: '공공데이터포털(data.go.kr)에서 국세청_사업자등록정보 진위확인 및 상태조회 서비스를 활용신청(자동승인)한 뒤 마이페이지에서 서비스 키를 복사하세요.',
      },
    },
  ],
  tools: [
    {
      access: 'read',
      id: 'nts.business_status',
      title: 'NTS business status',
      summary:
        'Registration status (b_stt_cd 01 active, 02 suspended, 03 closed), tax type and closing date for 1 to 100 Korean business registration numbers. A number NTS does not know comes back with tax_type saying it is not registered.',
      description: '국세청 사업자등록 상태조회',
      input: object(
        {
          business_numbers: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: { type: 'string', pattern: NUMBER },
            description:
              'Business registration numbers (사업자등록번호), 10 digits, hyphens allowed (123-45-67890).',
          },
        },
        ['business_numbers'],
      ),
      output: output({
        status_code: str,
        request_cnt: int,
        match_cnt: int,
        data: list,
      }),
      parse,
      run,
    },
  ],
};
