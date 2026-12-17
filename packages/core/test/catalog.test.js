import test from 'node:test';
import assert from 'node:assert/strict';
import builtIn, { gmail, kakao } from '@gorihq/integrations';
import {
  CONTRACT,
  checkIntegrations,
  useIntegrations,
  tools,
  integrations,
  integrationInfo,
  oauthProviders,
  providers,
  publicIntegrations,
  RATE_PROVIDERS,
} from '../src/catalog.js';
import { parseRateLimits } from '../src/rate.js';
import { parseScope } from '../src/scope.js';

const run = async () => ({ status: 200, data: {}, providerAttempts: 1 });
const tool = (over) => ({
  access: 'read',
  id: 'acme.get_thing',
  title: 'Acme thing',
  summary: 'Read one thing.',
  description: '물건',
  input: {
    type: 'object',
    properties: { id: { type: 'string' } },
    required: ['id'],
    additionalProperties: false,
  },
  output: { type: 'object', properties: { id: { type: 'string' } } },
  parse: (input) => input,
  run,
  ...over,
});
const keyed = (over = {}, toolOver = {}) => ({
  id: 'acme',
  kind: 'platform_key',
  name: { en: 'Acme', ko: '애크미' },
  credentials: ['apiKey'],
  tools: [tool(toolOver)],
  ...over,
});
const oauth = {
  title: 'Acme',
  authUrl: 'https://acme.test/authorize',
  tokenUrl: 'https://acme.test/token',
  allowedScopes: ['read', 'write'],
};
const refused = (list, pattern) =>
  assert.throws(() => useIntegrations(list), pattern);

test('the built-in list installs the catalog core reads', () => {
  useIntegrations(builtIn);
  assert.deepEqual(Object.keys(integrations), [
    'kakao_search',
    'dart',
    'datagokr',
    'nts',
    'krx',
    'law',
    'ecos',
    'kis',
    'gmail',
    'youtube',
    'google_calendar',
    'google_drive',
    'instagram',
    'kakao',
    'naver',
    'naverworks',
    'cafe24',
    'solapi',
    'popbill',
    'delivery_tracker',
    'hwp',
    'mcp',
  ]);
  assert.deepEqual(integrations.gmail, {
    kind: 'oauth',
    name: { en: 'Gmail', ko: '지메일' },
    provider: 'google',
  });
  assert.deepEqual(Object.keys(oauthProviders), [
    'google',
    'instagram',
    'kakao',
    'naver',
    'naverworks',
    'cafe24',
  ]);
  assert.equal(oauthProviders.google.id, undefined);
  assert.deepEqual(providers, {
    kakao_search: { fields: ['restApiKey'] },
    dart: { fields: ['apiKey'] },
    datagokr: { fields: ['serviceKey'] },
    nts: { fields: ['serviceKey'] },
    krx: { fields: ['serviceKey'] },
    ecos: { fields: ['apiKey'] },
    kis: {
      fields: ['appKey', 'appSecret', 'accountNumber', 'productCode', 'mode'],
    },
    solapi: { fields: ['apiKey', 'apiSecret', 'sender'] },
    popbill: { fields: ['linkId', 'secretKey', 'corpNum', 'mode'] },
    delivery_tracker: { fields: ['clientId', 'clientSecret'] },
  });
  assert.deepEqual(RATE_PROVIDERS, [
    'cafe24',
    'dart',
    'datagokr',
    'delivery_tracker',
    'ecos',
    'gmail',
    'google_calendar',
    'google_drive',
    'hwp',
    'instagram',
    'kakao',
    'kakao_search',
    'kis',
    'krx',
    'law',
    'naver',
    'naverworks',
    'nts',
    'popbill',
    'solapi',
    'youtube',
  ]);
  assert.ok(
    tools.every(
      (entry) =>
        !('run' in entry) &&
        !('parse' in entry) &&
        (['law', 'hwp'].includes(entry.provider) ||
          entry.inputSchema.properties.connection),
    ),
  );
});

test('a tool id must be <integration id>.<action>', () => {
  refused([keyed({}, { id: 'other.get_thing' })], /acme\.<action>/);
  refused([keyed({}, { id: 'acme.Get-Thing' })], /acme\.<action>/);
  refused([keyed({}, { id: 'acme' })], /acme\.<action>/);
});

test('duplicate integration and tool ids, and MCP name clashes, are refused', () => {
  refused([keyed(), keyed()], /duplicate integration id/);
  refused([keyed({ tools: [tool(), tool()] })], /duplicate tool id/);
  refused(
    [
      keyed({ id: 'a_b', tools: [tool({ id: 'a_b.c' })] }),
      keyed({ id: 'a', tools: [tool({ id: 'a.b_c' })] }),
    ],
    /MCP name/,
  );
  refused([keyed({ id: 'mcp', tools: [tool({ id: 'mcp.x' })] })], /not mcp/);
});

test('the kind, names and credentials or OAuth provider are checked', () => {
  refused([keyed({ kind: 'custom_mcp' })], /kind/);
  refused([keyed({ name: { en: 'Acme' } })], /en and ko/);
  refused([keyed({ credentials: [] })], /credentials/);
  refused(
    [keyed({ kind: 'oauth', credentials: undefined })],
    /oauth provider object/,
  );
  refused(
    [
      keyed({
        kind: 'oauth',
        credentials: undefined,
        oauth: { ...oauth, tokenUrl: 'http://acme.test/token' },
      }),
    ],
    /tokenUrl/,
  );
  refused(
    [
      keyed({
        kind: 'oauth',
        credentials: undefined,
        oauth: { ...oauth, style: 'custom' },
      }),
    ],
    /style/,
  );
  refused(
    [
      keyed({
        kind: 'oauth',
        credentials: undefined,
        oauth: { ...oauth, issuer: 'http://acme.test' },
      }),
    ],
    /issuer/,
  );
  refused([keyed({ oauth })], /takes no oauth/);
});

test('a shop provider keeps {shop} as the first label of its https hosts and a bounded pattern', () => {
  const shop = {
    pattern: '^[a-z0-9]{2,30}$',
    label: { en: 'ID', ko: '아이디' },
  };
  const shopped = (over) =>
    refused(
      [
        keyed({
          kind: 'oauth',
          credentials: undefined,
          oauth: { ...oauth, style: 'cafe24', shop, ...over },
        }),
      ],
      /oauth\.|shop/,
    );
  shopped({}); // a plain URL has no {shop}
  shopped({
    authUrl: 'https://{shop}.acme.test/a',
    tokenUrl: 'https://{shop}.acme.test/t',
    style: undefined, // the account comes from the token answer, which only the cafe24 style reads
  });
  shopped({
    authUrl: 'https://acme.test/{shop}/authorize',
    tokenUrl: 'https://{shop}.acme.test/token',
  });
  shopped({
    authUrl: 'https://{shop}.acme.test/a',
    tokenUrl: 'https://{shop}.acme.test/t/{shop}',
  });
  shopped({
    authUrl: 'https://{shop}.acme.test/a',
    tokenUrl: 'https://{shop}.acme.test/t',
    shop: { ...shop, pattern: '[a-z]+' },
  });
  shopped({
    authUrl: 'https://{shop}.acme.test/a',
    tokenUrl: 'https://{shop}.acme.test/t',
    revokeUrl: 'https://acme.test/revoke',
  });
});

test('an integration declaring another contract major is refused by name; one declaring none or the current one is accepted', () => {
  refused(
    [keyed({ contract: CONTRACT + 1 })],
    new RegExp(
      `^TypeError: Integration acme: written for integration contract ${CONTRACT + 1}; this core supports contract ${CONTRACT}$`,
    ),
  );
  refused(
    [keyed({ contract: '1' })],
    /Integration acme: written for integration contract 1;/,
  );
  checkIntegrations([keyed({ contract: CONTRACT })]);
  checkIntegrations([keyed()]);
  assert.equal(CONTRACT, 1);
  // Checking installs nothing.
  assert.ok(!Object.hasOwn(integrations, 'acme'));
});

test('the optional display texts are { en, ko } and reach integrationInfo; credential fields may carry a label and hint', () => {
  refused([keyed({ description: 'Acme' })], /description needs en and ko/);
  refused([keyed({ hint: { en: 'x' } })], /hint needs en and ko/);
  refused(
    [keyed({ credentials: [{ label: { en: 'Key', ko: '키' } }] })],
    /credentials/,
  );
  refused(
    [keyed({ credentials: [{ name: 'apiKey', hint: 'x' }] })],
    /credentials/,
  );
  refused(
    [
      keyed({
        kind: 'oauth',
        credentials: undefined,
        oauth: { ...oauth, name: 'Acme' },
      }),
    ],
    /oauth.name needs en and ko/,
  );
  const field = {
    name: 'apiKey',
    label: { en: 'API key', ko: 'API 키' },
    hint: { en: 'From the console.', ko: '콘솔에서.' },
    secret: 'never shown',
  };
  useIntegrations([
    keyed({
      description: { en: 'Things.', ko: '물건.' },
      credentials: [field, 'region'],
    }),
    keyed({
      id: 'acme_id',
      kind: 'oauth',
      credentials: undefined,
      oauth: {
        ...oauth,
        reauthParams: { prompt: 'login' },
        hint: { en: 'Note.', ko: '참고.' },
      },
      tools: [tool({ id: 'acme_id.get_thing' })],
    }),
  ]);
  assert.deepEqual(providers.acme, { fields: ['apiKey', 'region'] });
  assert.deepEqual(integrationInfo.integrations.acme, {
    kind: 'platform_key',
    name: { en: 'Acme', ko: '애크미' },
    description: { en: 'Things.', ko: '물건.' },
    credentials: [
      { name: 'apiKey', label: field.label, hint: field.hint },
      { name: 'region' },
    ],
    scopes: [],
  });
  // The OAuth provider is named after its integration unless it says otherwise.
  assert.deepEqual(integrationInfo.oauth_providers.acme_id, {
    name: { en: 'Acme', ko: '애크미' },
    reauth: true,
    hint: { en: 'Note.', ko: '참고.' },
  });
  useIntegrations(builtIn);
});

test('input and output schemas must be valid', () => {
  refused(
    [keyed({}, { input: { type: 'object', properties: {} } })],
    /additionalProperties false/,
  );
  refused(
    [
      keyed(
        {},
        {
          input: {
            type: 'object',
            properties: { connection: { type: 'string' } },
            additionalProperties: false,
          },
        },
      ),
    ],
    /connection/,
  );
  refused(
    [
      keyed(
        {},
        {
          input: {
            type: 'object',
            properties: {},
            required: ['id'],
            additionalProperties: false,
          },
        },
      ),
    ],
    /required/,
  );
  refused(
    [keyed({}, { output: { type: 'object', properties: {} } })],
    /output/,
  );
  refused(
    [
      keyed(
        {},
        {
          output: {
            type: 'object',
            properties: { id: { type: 'string' } },
            required: ['id'],
          },
        },
      ),
    ],
    /open/,
  );
  refused([keyed({}, { summary: 'no sentence' })], /summary/);
  refused([keyed({}, { run: undefined })], /functions/);
});

test('a write declares its approval, and required only where someone can approve it', () => {
  refused([keyed({}, { access: 'write' })], /approval/);
  refused([keyed({}, { approval: 'none' })], /approval/);
  // Saved keys: workspace members approve.
  useIntegrations([keyed({}, { access: 'write', approval: 'required' })]);
  // OAuth without a forced sign-in or account picker: nobody can.
  refused(
    [
      keyed(
        { kind: 'oauth', credentials: undefined, oauth },
        { access: 'write', approval: 'required' },
      ),
    ],
    /reauthParams or approvalParams/,
  );
  useIntegrations([
    keyed(
      {
        kind: 'oauth',
        credentials: undefined,
        oauth: { ...oauth, reauthParams: { prompt: 'login' } },
      },
      { access: 'write', approval: 'required', scope: 'write' },
    ),
  ]);
  refused(
    [
      keyed(
        { kind: 'oauth', credentials: undefined, oauth },
        { scope: 'admin' },
      ),
    ],
    /scope/,
  );
  useIntegrations(builtIn);
});

test('integrations share an OAuth provider by passing the same object', () => {
  const borrowed = {
    ...gmail,
    id: 'gmail_copy',
    tools: [tool({ id: 'gmail_copy.x' })],
  };
  useIntegrations([gmail, borrowed]);
  assert.deepEqual(integrations.gmail_copy, {
    kind: 'oauth',
    name: gmail.name,
    provider: 'google',
  });
  refused(
    [gmail, { ...borrowed, oauth: { ...gmail.oauth } }],
    /google is defined twice/,
  );
  refused(
    [
      kakao,
      {
        ...kakao,
        id: 'kakao_copy',
        oauth: { ...kakao.oauth, id: 'kakao' },
        tools: [tool({ id: 'kakao_copy.x' })],
      },
    ],
    /kakao is defined twice/,
  );
  useIntegrations(builtIn);
});

test('the startup config sets each integration public or private: defaultAccess, an entry override, and mcp', () => {
  const [kakaoSearch, dart] = builtIn;
  useIntegrations(builtIn);
  assert.deepEqual(
    publicIntegrations,
    [
      'cafe24',
      'dart',
      'datagokr',
      'delivery_tracker',
      'ecos',
      'gmail',
      'google_calendar',
      'google_drive',
      'hwp',
      'instagram',
      'kakao',
      'kakao_search',
      'kis',
      'krx',
      'law',
      'mcp',
      'naver',
      'naverworks',
      'nts',
      'popbill',
      'solapi',
      'youtube',
    ],
    'a bare list is all public',
  );
  useIntegrations({
    integrations: [kakaoSearch, { integration: dart, access: 'private' }],
  });
  assert.deepEqual(
    [Object.keys(integrations), publicIntegrations],
    [
      ['kakao_search', 'dart', 'mcp'],
      ['kakao_search', 'mcp'],
    ],
  );
  useIntegrations({
    defaultAccess: 'private',
    integrations: [kakaoSearch, { integration: dart, access: 'public' }],
  });
  assert.deepEqual(publicIntegrations, ['dart'], 'mcp follows defaultAccess');
  useIntegrations({
    defaultAccess: 'private',
    mcp: 'public',
    integrations: [kakaoSearch],
  });
  assert.deepEqual(publicIntegrations, ['mcp']);
  for (const [config, pattern] of [
    [
      { defaultAccess: 'restricted', integrations: [] },
      /defaultAccess must be public or private/,
    ],
    [{ mcp: 'off', integrations: [] }, /mcp must be public or private/],
    [
      { dynamicIntegrations: 'yes', integrations: [] },
      /dynamicIntegrations must be true or false/,
    ],
    [
      { integrations: [{ integration: dart, access: 'restricted' }] },
      /access must be public or private/,
    ],
    [
      { integrations: [{ integration: dart }] },
      /access must be public or private/,
    ],
    [
      { integrations: [{ integration: dart, access: 'public', extra: 1 }] },
      /access must be public or private/,
    ],
    [{ integration: [dart] }, /unknown key integration/],
    [{}, /must be an array/],
  ])
    refused(config, pattern);
  useIntegrations(builtIn);
});

test('an integration id with a digit can be rate-limited and scoped like any other', () => {
  useIntegrations([keyed({ id: 'acme2' }, { id: 'acme2.get_thing' })]);
  try {
    assert.deepEqual(parseRateLimits('acme2:10'), { acme2: 10 });
    assert.deepEqual(parseScope(['acme2.*']), ['acme2.*']);
  } finally {
    useIntegrations(builtIn);
  }
});

test('a keyless integration takes no credentials or oauth, and its tools get no connection input', () => {
  const keyless = (over = {}) => ({
    id: 'open',
    kind: 'keyless',
    name: { en: 'Open', ko: '오픈' },
    tools: [tool({ id: 'open.get_thing' })],
    ...over,
  });
  refused(
    [keyless({ credentials: ['apiKey'] })],
    /no oauth and no credentials/,
  );
  refused([keyless({ oauth })], /no oauth and no credentials/);
  useIntegrations([keyless()]);
  assert.deepEqual(providers, {});
  assert.equal(integrations.open.kind, 'keyless');
  assert.equal(integrationInfo.integrations.open.credentials, undefined);
  assert.equal(tools[0].connection, undefined);
  assert.equal(tools[0].inputSchema.properties.connection, undefined);
  useIntegrations(builtIn);
});
