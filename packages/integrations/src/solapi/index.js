// Solapi SMS and Kakao Alimtalk on the workspace's own Solapi API key: messages go out from that account's registered sender number
// and are billed to it, so each workspace enters its own. Sends are writes on a saved key, so a workspace member approves each one.
import { int, isObject, list, nullable, object, output } from '../schema.js';

const API = 'https://api.solapi.com/';
const PHONE = /^0\d{8,10}$/; // a Korean number, digits only (Solapi rejects hyphens)
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const VARIABLE = /^#\{[^{}]{1,50}\}$/;
const STATUSES = ['PENDING', 'INSPECTING', 'APPROVED', 'REJECTED'];

const encoder = new TextEncoder();
const hex = (buffer) =>
  [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

// Solapi's API key auth (solapi.com/developers/api/authentication-api-key): HMAC-SHA256 of date + salt, keyed with the API secret,
// in hex. The date is ISO 8601 UTC within 15 minutes of Solapi's clock; the salt (12 to 64 bytes) must differ on every request.
export async function authorization(
  apiKey,
  apiSecret,
  date = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  salt = hex(crypto.getRandomValues(new Uint8Array(16))),
) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = hex(
    await crypto.subtle.sign('HMAC', key, encoder.encode(date + salt)),
  );
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

const failed = { status: 502, error: 'provider_error', providerAttempts: 1 };
const only = (input, keys) =>
  isObject(input) && Object.keys(input).every((key) => keys.includes(key));

// One Solapi request. Solapi's body is never forwarded: failures, a rejected key or signature included, become stable codes.
async function call(secrets, fetch, path, body) {
  try {
    const response = await fetch(new URL(path, API), {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: await authorization(secrets.apiKey, secrets.apiSecret),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 429)
      return {
        status: 429,
        error: 'provider_rate_limited',
        providerAttempts: 1,
      };
    if (!response.ok) return failed;
    const data = await response.json().catch(() => null);
    return isObject(data) ? { status: 200, data, providerAttempts: 1 } : failed;
  } catch {
    return {
      status: 502,
      error: 'provider_unavailable',
      providerAttempts: 1,
    };
  }
}

// One message per call; a message Solapi refused (failedMessageList) was not sent.
const send = (message) => async (params) => {
  const { input, secrets, fetch } = params;
  const result = await call(secrets, fetch, 'messages/v4/send-many/detail', {
    messages: [
      {
        to: input.to,
        from: secrets.sender.replace(/\D/g, ''),
        ...message(input),
      },
    ],
  });
  // A 200 without these fields may still have been sent; failing it would make the agent retry and send twice.
  const refused = isObject(result.data) && result.data.failedMessageList;
  return result.status === 200 && Array.isArray(refused) && refused.length > 0
    ? failed
    : result;
};

const to = {
  type: 'string',
  pattern: PHONE.source,
  description: 'Recipient: a Korean phone number, digits only (01012345678).',
};
const id = (description) => ({
  type: 'string',
  pattern: ID.source,
  description,
});
const sent = output({ groupInfo: { type: 'object' }, failedMessageList: list });

// Solapi counts message length in EUC-KR bytes: ASCII is 1 byte, Korean and other characters 2. An LMS holds 2,000.
const smsBytes = (text) =>
  [...text].reduce((n, c) => n + (c.codePointAt(0) <= 0x7f ? 1 : 2), 0);

const parseSms = (input) =>
  only(input, ['to', 'text']) &&
  typeof input.to === 'string' &&
  PHONE.test(input.to) &&
  typeof input.text === 'string' &&
  input.text.trim() &&
  smsBytes(input.text) <= 2000
    ? { to: input.to, text: input.text }
    : null;

const parseAlimtalk = (input) => {
  if (
    !only(input, ['to', 'pf_id', 'template_id', 'variables']) ||
    typeof input.to !== 'string' ||
    !PHONE.test(input.to) ||
    typeof input.pf_id !== 'string' ||
    !ID.test(input.pf_id) ||
    typeof input.template_id !== 'string' ||
    !ID.test(input.template_id)
  )
    return null;
  const variables = input.variables ?? {};
  if (
    !isObject(variables) ||
    Object.keys(variables).length > 50 ||
    !Object.entries(variables).every(
      ([key, value]) =>
        VARIABLE.test(key) && typeof value === 'string' && value.length <= 1000,
    )
  )
    return null;
  return {
    to: input.to,
    pf_id: input.pf_id,
    template_id: input.template_id,
    variables,
  };
};

// What a member reads before approving a send (review.js): only what the input holds. The sender is the saved key's and is not in the input.
const reviewSms = (input) => [
  { label: { en: 'Recipient', ko: '수신자' }, value: input.to },
  { label: { en: 'Message text', ko: '메시지 내용' }, value: input.text },
];
const reviewAlimtalk = (input) => [
  { label: { en: 'Recipient', ko: '수신자' }, value: input.to },
  {
    label: { en: 'Kakao channel id', ko: '카카오 채널 ID' },
    value: input.pf_id,
  },
  { label: { en: 'Template id', ko: '템플릿 ID' }, value: input.template_id },
  ...Object.entries(input.variables).map(([name, value]) => ({
    label: { en: `Variable ${name}`, ko: `변수 ${name}` },
    value,
  })),
];

const parseTemplates = (input) => {
  const { status, limit = 20, start_key } = input ?? {};
  return only(input, ['status', 'limit', 'start_key']) &&
    (status === undefined || STATUSES.includes(status)) &&
    Number.isInteger(limit) &&
    limit >= 1 &&
    limit <= 100 &&
    (start_key === undefined ||
      (typeof start_key === 'string' && ID.test(start_key)))
    ? {
        limit,
        ...(status ? { status } : {}),
        ...(start_key ? { startKey: start_key } : {}),
      }
    : null;
};

export default {
  id: 'solapi',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'Solapi', ko: '솔라피' },
  description: {
    en: 'Send SMS and Kakao Alimtalk messages from your Solapi account, and list its Alimtalk templates.',
    ko: '솔라피 계정으로 문자와 카카오 알림톡을 보내고 알림톡 템플릿을 조회합니다.',
  },
  hint: {
    en: 'Messages are sent from, and billed to, the Solapi account of the key, so each workspace enters its own on the Solapi page of its Integrations tab.',
    ko: '메시지는 키의 솔라피 계정에서 발송되고 그 계정에 과금되므로, 각 워크스페이스가 연동 탭의 솔라피 페이지에서 자체 키를 입력합니다.',
  },
  credentials: [
    {
      name: 'apiKey',
      label: { en: 'API key', ko: 'API 키' },
      hint: {
        en: 'Solapi console (console.solapi.com): Development → API Keys.',
        ko: '솔라피 콘솔(console.solapi.com): 개발 → API Key 관리.',
      },
    },
    {
      name: 'apiSecret',
      label: { en: 'API secret', ko: 'API 시크릿' },
      hint: {
        en: 'Shown with the API key when it is created.',
        ko: 'API 키를 만들 때 함께 표시됩니다.',
      },
    },
    {
      name: 'sender',
      label: { en: 'Sender number', ko: '발신번호' },
      hint: {
        en: 'A sender number registered on the Solapi account, for example 0212345678.',
        ko: '솔라피 계정에 등록된 발신번호입니다. 예: 0212345678',
      },
    },
  ],
  tools: [
    {
      access: 'write',
      approval: 'required',
      destructive: false,
      id: 'solapi.send_sms',
      title: 'Solapi send SMS',
      summary:
        "Send a text message to a Korean phone number from the workspace's Solapi sender number (an LMS when over 90 bytes).",
      description: '솔라피 문자 보내기',
      input: object(
        {
          to,
          text: {
            type: 'string',
            minLength: 1,
            maxLength: 2000,
            description:
              'Message text. Up to 90 bytes is an SMS, longer an LMS (up to 2,000 bytes; a Korean character counts 2).',
          },
        },
        ['to', 'text'],
      ),
      output: sent,
      parse: parseSms,
      review: reviewSms,
      run: send((input) => ({ text: input.text })),
    },
    {
      access: 'write',
      approval: 'required',
      destructive: false,
      id: 'solapi.send_alimtalk',
      title: 'Solapi send Alimtalk',
      summary:
        'Send a Kakao Alimtalk message from a Kakao-approved template, filling in its variables.',
      description: '솔라피 카카오 알림톡 보내기',
      input: object(
        {
          to,
          pf_id: id(
            'Kakao channel id (pfId) the template belongs to; channelId in solapi.list_templates.',
          ),
          template_id: id('Approved Alimtalk template id.'),
          variables: {
            type: 'object',
            maxProperties: 50,
            propertyNames: { pattern: VARIABLE.source },
            additionalProperties: { type: 'string', maxLength: 1000 },
            description:
              'Template variables, keyed as written in the template: { "#{name}": "value" }.',
          },
        },
        ['to', 'pf_id', 'template_id'],
      ),
      output: sent,
      parse: parseAlimtalk,
      review: reviewAlimtalk,
      run: send((input) => ({
        kakaoOptions: {
          pfId: input.pf_id,
          templateId: input.template_id,
          variables: input.variables,
          // The member approved an Alimtalk: no paid SMS fallback when it can't be delivered.
          disableSms: true,
        },
      })),
    },
    {
      access: 'read',
      id: 'solapi.list_templates',
      title: 'Solapi Alimtalk templates',
      summary:
        "List the Solapi account's Kakao Alimtalk templates, with their ids, channel, text and review status.",
      description: '솔라피 알림톡 템플릿 목록',
      input: object({
        status: {
          type: 'string',
          enum: STATUSES,
          description: 'Only templates in this review status.',
        },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        start_key: id('nextKey of the previous page.'),
      }),
      output: output({ templateList: list, nextKey: nullable, limit: int }),
      parse: parseTemplates,
      run: async ({ input, secrets, fetch }) => {
        const path = new URL('kakao/v2/templates', API);
        for (const [name, value] of Object.entries(input))
          path.searchParams.set(name, String(value));
        const result = await call(secrets, fetch, path);
        return result.status === 200 && !Array.isArray(result.data.templateList)
          ? failed
          : result;
      },
    },
  ],
};
