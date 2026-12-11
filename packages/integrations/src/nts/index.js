// National Tax Service (국세청) business registration status, through data.go.kr's odcloud API, on the workspace's own
// data.go.kr service key. The key goes only into the request URL, which is never logged or returned. Provider bodies and
// messages are never forwarded: failures become stable error codes.
import { int, list, object, output, str } from '../schema.js';

const API = 'https://api.odcloud.kr/api/nts-businessman/v1/';
// 10 digits, optionally written 123-45-67890.
const NUMBER = '^(\\d{10}|\\d{3}-\\d{2}-\\d{5})$';

// The business number's check digit: weights 1,3,7,1,3,7,1,3,5 on the first nine digits, plus floor(d9 * 5 / 10).
function checksumOk(number) {
  const d = [...number].map(Number);
  const weights = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  const sum =
    weights.reduce((total, w, i) => total + w * d[i], 0) +
    Math.floor((d[8] * 5) / 10);
  return (10 - (sum % 10)) % 10 === d[9];
}
const validNumber = (n) =>
  typeof n === 'string' &&
  new RegExp(NUMBER).test(n) &&
  checksumOk(n.replaceAll('-', ''));

// Returns { b_no } for the provider, hyphens stripped, or null when invalid. NTS takes at most 100 numbers per call.
export function parse(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { business_numbers: numbers, ...extra } = input;
  if (Object.keys(extra).length || !Array.isArray(numbers)) return null;
  if (numbers.length < 1 || numbers.length > 100) return null;
  if (!numbers.every(validNumber)) return null;
  return { b_no: numbers.map((n) => n.replaceAll('-', '')) };
}

const text = (v, max) =>
  typeof v === 'string' && v.length >= 1 && v.length <= max;
// Returns the /validate body, or null when invalid. The representative's name only ever goes into this body.
export function parseVerify(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const {
    business_number: number,
    representative_name: name,
    opening_date: date,
    representative_name2: name2,
    company_name: company,
    corporate_number: corp,
    ...extra
  } = input;
  if (Object.keys(extra).length || !validNumber(number)) return null;
  if (!text(name, 50) || typeof date !== 'string') return null;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    new Date(date).toJSON()?.slice(0, 10) !== date
  )
    return null;
  if (name2 !== undefined && !text(name2, 50)) return null;
  if (company !== undefined && !text(company, 100)) return null;
  if (
    corp !== undefined &&
    !(typeof corp === 'string' && /^\d{13}$/.test(corp))
  )
    return null;
  const business = {
    b_no: number.replaceAll('-', ''),
    start_dt: date.replaceAll('-', ''),
    p_nm: name,
    ...(name2 !== undefined ? { p_nm2: name2 } : {}),
    ...(company !== undefined ? { b_nm: company } : {}),
    ...(corp !== undefined ? { corp_no: corp } : {}),
  };
  return { businesses: [business] };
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

// The service answers 400, 411, 413 and 500 with a JSON `status_code`, and a success with status_code "OK". A rejected
// key is odcloud's `code: -401` (missing) or `-4` (unregistered) and a service not applied for on the key is `code: -3`, on any HTTP status.
// shortcut: the spec documents no quota or rate-limit response, so only HTTP 429 maps to provider_rate_limited; map
// odcloud's real over-quota answer once one is observed.
async function call(path, input, secrets, fetch) {
  const url = new URL(API + path);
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
  let data;
  try {
    data = await response.json();
  } catch {
    // A 429 needs no body.
    return response.status === 429
      ? { status: 429, error: 'provider_rate_limited', providerAttempts: 1 }
      : failed;
  }
  if (data?.code === -401 || data?.code === -4)
    return { status: 403, error: 'provider_key_invalid', providerAttempts: 1 };
  if (data?.code === -3)
    return {
      status: 403,
      error: 'provider_key_not_approved',
      providerAttempts: 1,
    };
  if (response.status === 429)
    return { status: 429, error: 'provider_rate_limited', providerAttempts: 1 };
  return response.ok && data?.status_code === 'OK' && Array.isArray(data.data)
    ? { status: 200, data, providerAttempts: 1 }
    : failed;
}

export const run = ({ input, secrets, fetch }) =>
  call('status', input, secrets, fetch);

// valid is true only for NTS's "01". request_param echoes the input, so only valid and status are kept.
export async function runVerify({ input, secrets, fetch }) {
  const result = await call('validate', input, secrets, fetch);
  if (result.status !== 200) return result;
  const [row] = result.data.data;
  if (!row || typeof row !== 'object') return failed;
  return {
    status: 200,
    data: {
      valid: row.valid === '01',
      ...(row.status && typeof row.status === 'object'
        ? { status: row.status }
        : {}),
    },
    providerAttempts: 1,
  };
}

export default {
  id: 'nts',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'NTS business status', ko: '국세청 사업자등록 상태조회' },
  description: {
    en: 'Check Korean business registration numbers with the National Tax Service: active, suspended or closed, the tax type, and whether a number matches its representative and opening date.',
    ko: '국세청에서 사업자등록번호의 상태(계속사업자, 휴업자, 폐업자)와 과세유형을 조회하고, 대표자명과 개업일자가 일치하는지 진위를 확인합니다.',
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
              'Business registration numbers (사업자등록번호), 10 digits, hyphens allowed (123-45-67890). The check digit must be correct.',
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
    {
      access: 'read',
      id: 'nts.verify_business',
      title: 'NTS verify business',
      summary:
        'Checks one business registration number together with the representative name and opening date against the NTS register (진위확인). valid is true only when they match; status is the same record business_status returns, when NTS includes it. Costs one call; the name is sent to NTS only.',
      description: '국세청 사업자등록 진위확인',
      input: object(
        {
          business_number: {
            type: 'string',
            pattern: NUMBER,
            description:
              'Business registration number (사업자등록번호), 10 digits, hyphens allowed. The check digit must be correct.',
          },
          representative_name: {
            type: 'string',
            minLength: 1,
            maxLength: 50,
            description: 'Representative name (대표자 성명).',
          },
          opening_date: {
            type: 'string',
            pattern: '^\\d{4}-\\d{2}-\\d{2}$',
            description: 'Opening date (개업일자), YYYY-MM-DD.',
          },
          representative_name2: {
            type: 'string',
            minLength: 1,
            maxLength: 50,
            description: 'Second representative, for a foreign one (optional).',
          },
          company_name: {
            type: 'string',
            minLength: 1,
            maxLength: 100,
            description: 'Company name (상호), also checked when given.',
          },
          corporate_number: {
            type: 'string',
            pattern: '^\\d{13}$',
            description:
              'Corporate registration number (법인등록번호), 13 digits, also checked when given.',
          },
        },
        ['business_number', 'representative_name', 'opening_date'],
      ),
      output: output({
        valid: { type: 'boolean' },
        status: { type: 'object' },
      }),
      parse: parseVerify,
      run: runVerify,
    },
  ],
};
