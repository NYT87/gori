// Parcel tracking on Delivery Tracker's hosted GraphQL API (tracker.delivery), on the workspace's own key.
// own_key_only: the quota and plan belong to each customer's project, and the terms on a gateway holding keys are unconfirmed.
// Live calls only. The query never names sender, recipient, contact or carrierSpecificData, so that personal data never reaches Gori.
import { isObject, list, nullable, object, output, str } from '../schema.js';

const ENDPOINT = 'https://apis.tracker.delivery/graphql';
const MAX_EVENTS = 20;
const MAX_CARRIERS = 100;
const EVENT_FIELDS = 'time status { code name } description location { name }';
export const TRACK_QUERY = `query Track($carrierId: ID!, $trackingNumber: String!) { track(carrierId: $carrierId, trackingNumber: $trackingNumber) { trackingNumber lastEvent { ${EVENT_FIELDS} } events(last: ${MAX_EVENTS}) { edges { node { ${EVENT_FIELDS} } } } } }`;
export const CARRIERS_QUERY = `query Carriers($searchText: String, $first: Int) { carriers(searchText: $searchText, first: $first) { edges { node { id name } } pageInfo { hasNextPage } } }`;

const CARRIER = /^[a-z0-9][a-z0-9._-]{0,59}$/;
const NUMBER = /^[0-9A-Za-z-]{1,40}$/;
// A driver's phone can sit in an event description, in any format: 7 or more digits anywhere in it count as one.
// It also drops descriptions that only carry a long date or number, which is the safe side.
const hasPhone = (value) => value.replace(/\D/g, '').length >= 7;

const fail = (status, error) => ({ status, error, providerAttempts: 1 });
// Delivery Tracker's error text is never forwarded: only extensions.code picks a stable code.
const CODES = {
  UNAUTHENTICATED: [403, 'provider_key_invalid'],
  FORBIDDEN: [403, 'provider_key_invalid'],
  NOT_FOUND: [404, 'no_data'],
  BAD_REQUEST: [400, 'invalid_input'],
  INTERNAL: [502, 'provider_unavailable'],
};

const only = (input, keys) =>
  isObject(input) && Object.keys(input).every((key) => keys.includes(key));
const parseCarriers = (input) =>
  !only(input ?? {}, ['search']) ||
  (input?.search !== undefined &&
    (typeof input.search !== 'string' ||
      !input.search.trim() ||
      input.search.length > 100))
    ? null
    : { search: input?.search?.trim() };
const parseTrack = (input) =>
  !only(input, ['carrier', 'tracking_number']) ||
  typeof input.carrier !== 'string' ||
  !CARRIER.test(input.carrier.trim()) ||
  typeof input.tracking_number !== 'string' ||
  !NUMBER.test(input.tracking_number.trim())
    ? null
    : {
        carrier: input.carrier.trim(),
        tracking_number: input.tracking_number.trim(),
      };

// One GraphQL call; resolves to { data } or a failed tool result.
async function graphql(query, variables, secrets, fetch) {
  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `TRACKQL-API-KEY ${secrets.clientId}:${secrets.clientSecret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 429) return fail(429, 'provider_rate_limited');
    let body = null;
    try {
      body = await response.json();
    } catch (error) {
      // A timeout while reading the body is the provider being slow, not a bad answer.
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError')
        throw error;
    }
    if (Array.isArray(body?.errors) && body.errors.length) {
      const code = body.errors[0]?.extensions?.code;
      const [status, error] = Object.hasOwn(CODES, code)
        ? CODES[code]
        : [502, 'provider_error'];
      return fail(status, error);
    }
    if (response.status === 401 || response.status === 403)
      return fail(403, 'provider_key_invalid');
    if (!response.ok || !isObject(body?.data))
      return fail(502, 'provider_error');
    return { data: body.data };
  } catch {
    return fail(502, 'provider_unavailable');
  }
}

const text = (value) => (typeof value === 'string' ? value : null);
const event = (node) =>
  isObject(node)
    ? {
        time: text(node.time),
        status: isObject(node.status)
          ? { code: text(node.status.code), name: text(node.status.name) }
          : null,
        location: text(node.location?.name),
        // A phone number may name a driver: the status already says what happened, so the whole text goes.
        description:
          typeof node.description === 'string' && !hasPhone(node.description)
            ? node.description
            : null,
      }
    : null;

async function listCarriers({ input, secrets, fetch }) {
  const done = await graphql(
    CARRIERS_QUERY,
    { searchText: input.search ?? null, first: MAX_CARRIERS },
    secrets,
    fetch,
  );
  if (!done.data) return done;
  const connection = done.data.carriers;
  if (!isObject(connection) || !Array.isArray(connection.edges))
    return fail(502, 'provider_error');
  return {
    status: 200,
    data: {
      carriers: connection.edges
        .map((edge) => edge?.node)
        .filter(isObject)
        .map((node) => ({ id: text(node.id), name: text(node.name) })),
      // shortcut: one page of 100, narrow it with `search`; follow pageInfo.endCursor if a catalogue outgrows it.
      has_more: connection.pageInfo?.hasNextPage === true,
    },
    providerAttempts: 1,
  };
}

async function track({ input, secrets, fetch }) {
  const done = await graphql(
    TRACK_QUERY,
    { carrierId: input.carrier, trackingNumber: input.tracking_number },
    secrets,
    fetch,
  );
  if (!done.data) return done;
  const found = done.data.track;
  if (!isObject(found)) return fail(502, 'provider_error');
  const last = event(found.lastEvent);
  const events = (found.events?.edges ?? [])
    .map((edge) => event(edge?.node))
    .filter(Boolean);
  return {
    status: 200,
    data: {
      carrier: input.carrier,
      tracking_number: input.tracking_number,
      status: last?.status ?? null,
      delivered: last?.status?.code === 'DELIVERED',
      last_event: last,
      events,
    },
    providerAttempts: 1,
  };
}

const eventSchema = {
  type: ['object', 'null'],
  properties: {
    time: nullable,
    status: {
      type: ['object', 'null'],
      properties: { code: nullable, name: nullable },
    },
    location: nullable,
    description: nullable,
  },
};

export default {
  id: 'delivery_tracker',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'Delivery Tracker', ko: '배송 조회 (Delivery Tracker)' },
  description: {
    en: 'Track parcels from Korean carriers (CJ Logistics, Korea Post, Hanjin, Lotte, Logen and more) and major international ones through Delivery Tracker.',
    ko: 'Delivery Tracker로 국내 택배사(CJ대한통운, 우체국, 한진, 롯데, 로젠 등)와 주요 해외 배송사의 택배를 조회합니다.',
  },
  hint: {
    en: 'Each workspace enters its own Delivery Tracker credentials on the Delivery Tracker page of its Integrations tab.',
    ko: '각 워크스페이스가 연동 탭의 Delivery Tracker 페이지에서 자체 인증 정보를 입력합니다.',
  },
  credentials: [
    {
      name: 'clientId',
      label: { en: 'Client ID', ko: '클라이언트 ID' },
      hint: {
        en: 'console.tracker.delivery: Project → Credentials → Create. A free-plan key expires after 21 days and must be created again.',
        ko: 'console.tracker.delivery: 프로젝트 → Credentials → 생성. 무료 플랜의 키는 21일 후 만료되므로 다시 만들어야 합니다.',
      },
    },
    {
      name: 'clientSecret',
      label: { en: 'Client secret', ko: '클라이언트 시크릿' },
      hint: {
        en: 'Shown once when the credential is created. Free-plan keys expire after 21 days; paid keys do not.',
        ko: '인증 정보를 만들 때 한 번만 표시됩니다. 무료 플랜의 키는 21일 후 만료되며 유료 플랜의 키는 만료되지 않습니다.',
      },
    },
  ],
  tools: [
    {
      access: 'read',
      id: 'delivery_tracker.list_carriers',
      title: 'Delivery Tracker list carriers',
      summary:
        'List the carriers Delivery Tracker supports (id and name), optionally filtered by a search text. Use the id as `carrier` in delivery_tracker.track.',
      description: '배송사 목록 조회',
      input: object({
        search: {
          type: 'string',
          minLength: 1,
          maxLength: 100,
          description: 'Text in the carrier name, e.g. 한진 or fedex.',
        },
      }),
      output: output({ carriers: list, has_more: { type: 'boolean' } }),
      parse: parseCarriers,
      run: listCarriers,
    },
    {
      access: 'read',
      id: 'delivery_tracker.track',
      title: 'Delivery Tracker track parcel',
      summary:
        'Track a parcel: current status, whether it was delivered and the latest 20 events, oldest first (time, status, location, description). Sender, recipient and courier contact details are never returned. Find the carrier id with delivery_tracker.list_carriers (for example kr.cjlogistics).',
      description: '택배 배송 조회',
      input: object(
        {
          carrier: {
            type: 'string',
            pattern: CARRIER.source,
            description: 'Carrier id, e.g. kr.cjlogistics or kr.epost.',
          },
          tracking_number: {
            type: 'string',
            pattern: NUMBER.source,
            description: 'Tracking number (letters, digits and hyphens).',
          },
        },
        ['carrier', 'tracking_number'],
      ),
      output: output({
        carrier: str,
        tracking_number: str,
        status: eventSchema.properties.status,
        delivered: { type: 'boolean' },
        last_event: eventSchema,
        events: { type: 'array', items: eventSchema },
      }),
      parse: parseTrack,
      run: track,
    },
  ],
};
