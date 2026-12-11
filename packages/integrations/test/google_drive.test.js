import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDriveInput, runDrive } from '../src/google_drive/api.js';
import { tools } from '@gorihq/core/tools';
import {
  scriptedFetcher,
  jsonResponse,
  assertMatchesSchema,
} from './helpers.js';

const READ = 'https://www.googleapis.com/auth/drive.readonly';
const WRITE = 'https://www.googleapis.com/auth/drive.file';
const secret = 'SECRET-PROVIDER-BODY';
const run = async (toolId, input, ...handlers) => {
  const fetcher = scriptedFetcher(...handlers);
  const parsed = parseDriveInput(toolId, input);
  assert.ok(parsed, `${toolId} input should be valid`);
  return {
    result: await runDrive(toolId, parsed.input, 'tok', fetcher),
    fetcher,
  };
};
const schemaOf = (id) => tools.find((tool) => tool.id === id).outputSchema;
const meta = (over = {}) => ({
  id: 'f1',
  name: 'notes.txt',
  mimeType: 'text/plain',
  modifiedTime: '2026-05-01T00:00:00.000Z',
  size: '5',
  webViewLink: 'https://drive.google.com/file/d/f1/view',
  parents: ['root1'],
  ...over,
});
const bytes = (text) =>
  new Response(text, { headers: { 'content-type': 'text/plain' } });
// Metadata first, then the content.
const reading = (file, content) => [() => jsonResponse(file), () => content];

// One valid input per tool, the replies that make it succeed, and whether a 404 is no_data (create_file: a folder the app cannot see).
const CASES = {
  'google_drive.search_files': [
    {},
    [() => jsonResponse({ files: [meta()] })],
    false,
  ],
  'google_drive.get_file': [
    { file_id: 'f1' },
    [() => jsonResponse(meta())],
    true,
  ],
  'google_drive.read_file': [
    { file_id: 'f1' },
    reading(meta(), bytes('hello')),
    true,
  ],
  'google_drive.create_file': [
    { name: 'a.txt', content: 'hi' },
    [() => jsonResponse(meta())],
    true,
  ],
};

test('every tool succeeds and its result matches the output schema', async () => {
  for (const [id, [input, replies]] of Object.entries(CASES)) {
    const { result } = await run(id, input, ...replies);
    assert.equal(result.status, 200, id);
    assertMatchesSchema(schemaOf(id), result.data);
  }
});

test('every tool maps expiry, quota, not found and provider failure without leaking the provider body', async () => {
  const quota = (reason) =>
    jsonResponse({ error: { message: secret, errors: [{ reason }] } }, 403);
  const failures = [
    [() => jsonResponse({ error: secret }, 401), 409, 'connection_expired'],
    [() => quota('quotaExceeded'), 429, 'provider_rate_limited'],
    [() => quota('rateLimitExceeded'), 429, 'provider_rate_limited'],
    [() => jsonResponse({ error: secret }, 429), 429, 'provider_rate_limited'],
    [() => quota('forbidden'), 502, 'provider_error'],
    [() => new Error(secret), 502, 'provider_unavailable'],
    [() => jsonResponse({ error: secret }, 500), 502, 'provider_error'],
  ];
  for (const [id, [input, , hasNotFound]] of Object.entries(CASES)) {
    for (const [answer, status, error] of failures) {
      const { result } = await run(id, input, answer);
      assert.deepEqual([result.status, result.error], [status, error], id);
      assert.ok(!JSON.stringify(result).includes(secret));
    }
    const { result } = await run(id, input, () => jsonResponse({}, 404));
    assert.deepEqual(
      [result.status, result.error],
      hasNotFound ? [404, 'no_data'] : [502, 'provider_error'],
      id,
    );
  }
  // The content request of read_file fails the same way.
  const { result } = await run(
    'google_drive.read_file',
    { file_id: 'f1' },
    () => jsonResponse(meta()),
    () => jsonResponse({ error: secret }, 401),
  );
  assert.equal(result.error, 'connection_expired');
});

test('invalid input is rejected for every tool', () => {
  const bad = {
    'google_drive.search_files': [
      { query: ' ' },
      { page_size: 101 },
      { include_trashed: 'no' },
      { x: 1 },
    ],
    'google_drive.get_file': [{}, { file_id: 'a/b' }, { file_id: 'f1', x: 1 }],
    'google_drive.read_file': [{}, { file_id: '../x' }],
    'google_drive.create_file': [
      { content: 'x' },
      { name: 'a' },
      { name: ' ', content: 'x' },
      { name: 'a', content: 'x', format: 'pdf' },
      { name: 'a', content: 'x', folder_id: 'a b' },
      { name: 'a', content: 'x'.repeat(1_000_001) },
    ],
  };
  assert.deepEqual(Object.keys(bad).sort(), Object.keys(CASES).sort());
  for (const [id, inputs] of Object.entries(bad))
    for (const input of inputs)
      assert.equal(
        parseDriveInput(id, input),
        null,
        `${id} ${JSON.stringify(input)}`,
      );
  assert.equal(parseDriveInput('google_drive.get_file', null), null);
});

test('search_files excludes trashed files by default and sends the caller query and page', async () => {
  const { result, fetcher } = await run(
    'google_drive.search_files',
    { query: "name contains 'x'", page_size: 5, page_token: 'p1' },
    () =>
      jsonResponse({ files: [meta({ size: undefined })], nextPageToken: 'n' }),
  );
  const sent = new URL(fetcher.calls[0].url);
  assert.equal(sent.pathname, '/drive/v3/files');
  assert.equal(
    sent.searchParams.get('q'),
    "(name contains 'x') and (trashed = false)",
  );
  assert.equal(sent.searchParams.get('pageSize'), '5');
  assert.equal(sent.searchParams.get('pageToken'), 'p1');
  assert.equal(result.data.next_page_token, 'n');
  assert.equal(result.data.files[0].size, null);
  const all = await run(
    'google_drive.search_files',
    { include_trashed: true },
    () => jsonResponse({ files: [] }),
  );
  assert.equal(new URL(all.fetcher.calls[0].url).searchParams.get('q'), null);
});

test('read_file exports Google files as text and downloads text files', async () => {
  for (const [mimeType, exported] of [
    ['application/vnd.google-apps.document', 'text/plain'],
    ['application/vnd.google-apps.spreadsheet', 'text/csv'],
    ['application/vnd.google-apps.presentation', 'text/plain'],
  ]) {
    const { result, fetcher } = await run(
      'google_drive.read_file',
      { file_id: 'f1' },
      ...reading(meta({ mimeType, size: undefined }), bytes('한글 text')),
    );
    const sent = new URL(fetcher.calls[1].url);
    assert.equal(sent.pathname, '/drive/v3/files/f1/export');
    assert.equal(sent.searchParams.get('mimeType'), exported);
    assert.equal(result.data.content, '한글 text');
  }
  const { fetcher } = await run(
    'google_drive.read_file',
    { file_id: 'f1' },
    ...reading(meta({ mimeType: 'application/json' }), bytes('{}')),
  );
  assert.equal(new URL(fetcher.calls[1].url).searchParams.get('alt'), 'media');
});

test('read_file refuses a file over the cap or a binary one with a code and no content', async () => {
  const big = 'x'.repeat(1_000_001);
  const cases = [
    // Too big by its metadata: the content is never requested.
    [reading(meta({ size: '1000001' }), bytes('')), 413, 'file_too_large', 1],
    // An export has no size: the bytes are counted.
    [
      reading(
        meta({
          mimeType: 'application/vnd.google-apps.document',
          size: undefined,
        }),
        bytes(big),
      ),
      413,
      'file_too_large',
      2,
    ],
    [
      reading(meta({ mimeType: 'image/png' }), bytes('')),
      422,
      'file_not_text',
      1,
    ],
    [
      reading(
        meta({ mimeType: 'application/vnd.google-apps.folder' }),
        bytes(''),
      ),
      422,
      'file_not_text',
      1,
    ],
    // Labelled text but not UTF-8.
    [
      reading(meta(), new Response(new Uint8Array([0xff, 0xfe, 0x00]))),
      422,
      'file_not_text',
      2,
    ],
  ];
  for (const [replies, status, error, requests] of cases) {
    const { result, fetcher } = await run(
      'google_drive.read_file',
      { file_id: 'f1' },
      ...replies,
    );
    assert.deepEqual([result.status, result.error], [status, error]);
    assert.equal(result.data, undefined);
    assert.equal(fetcher.calls.length, requests);
  }
});

test('create_file uploads multipart text or a Google Doc into a folder', async () => {
  for (const [format, mimeType] of [
    ['text', 'text/plain'],
    ['google_doc', 'application/vnd.google-apps.document'],
  ]) {
    const { result, fetcher } = await run(
      'google_drive.create_file',
      { name: 'a', content: 'hello', format, folder_id: 'dir1' },
      () => jsonResponse(meta({ id: 'new1' })),
    );
    const call = fetcher.calls[0];
    assert.equal(call.init.method, 'POST');
    assert.equal(
      call.url.split('?')[0],
      'https://www.googleapis.com/upload/drive/v3/files',
    );
    assert.equal(new URL(call.url).searchParams.get('uploadType'), 'multipart');
    assert.match(
      call.init.headers['content-type'],
      /^multipart\/related; boundary=/,
    );
    const boundary = call.init.headers['content-type'].split('boundary=')[1];
    const [, head, tail] = call.init.body.split(`--${boundary}`);
    assert.deepEqual(JSON.parse(head.split('\r\n\r\n')[1]), {
      name: 'a',
      mimeType,
      parents: ['dir1'],
    });
    assert.equal(tail.split('\r\n\r\n')[1], 'hello\r\n');
    assert.equal(result.data.id, 'new1');
  }
});

test('each tool asks for its own scope, and only create_file writes, with approval', () => {
  const drive = tools.filter((tool) => tool.provider === 'google_drive');
  assert.deepEqual(
    drive.map((tool) => tool.id).sort(),
    Object.keys(CASES).sort(),
  );
  for (const tool of drive) {
    const write = tool.access === 'write';
    assert.equal(write, tool.id === 'google_drive.create_file');
    assert.deepEqual(tool.connection, {
      provider: 'google',
      scope: write ? WRITE : READ,
    });
    assert.equal(tool.approval, write ? 'required' : undefined);
    if (write) assert.equal(tool.destructive, false);
    assert.match(tool.description, /드라이브/);
  }
});

test('read_file stops reading a download as soon as it passes the cap', async () => {
  let cancelled = false;
  let pulled = 0;
  const stream = new ReadableStream({
    pull(controller) {
      pulled += 1;
      controller.enqueue(new Uint8Array(400_000));
    },
    cancel() {
      cancelled = true;
    },
  });
  const { result } = await run(
    'google_drive.read_file',
    { file_id: 'f1' },
    ...reading(meta({ size: undefined }), new Response(stream)),
  );
  assert.deepEqual([result.status, result.error], [413, 'file_too_large']);
  assert.equal(cancelled, true);
  assert.ok(pulled <= 5, `pulled ${pulled} chunks of an endless body`);
});

test('a bad Drive query is invalid_input, a folder the app cannot see is no_data, and read_file reports two attempts', async () => {
  const bad = await run(
    'google_drive.search_files',
    { query: 'nonsense' },
    () => jsonResponse({ error: secret }, 400),
  );
  assert.deepEqual(
    [bad.result.status, bad.result.error],
    [400, 'invalid_input'],
  );
  assert.ok(!JSON.stringify(bad.result).includes(secret));
  const folder = await run(
    'google_drive.create_file',
    { name: 'a', content: 'x', folder_id: 'dir1' },
    () => jsonResponse({}, 404),
  );
  assert.deepEqual(
    [folder.result.status, folder.result.error],
    [404, 'no_data'],
  );
  const ok = await run(
    'google_drive.read_file',
    { file_id: 'f1' },
    ...reading(meta(), bytes('hi')),
  );
  const failed = await run(
    'google_drive.read_file',
    { file_id: 'f1' },
    () => jsonResponse(meta()),
    () => new Error('down'),
  );
  const refused = await run('google_drive.read_file', { file_id: 'f1' }, () =>
    jsonResponse(meta({ mimeType: 'image/png' })),
  );
  assert.deepEqual(
    [ok, failed, refused].map(({ result }) => result.providerAttempts),
    [2, 2, 1],
  );
});

test('a query with unbalanced parentheses is refused, parentheses in a quoted string are not', () => {
  const parse = (query) =>
    parseDriveInput('google_drive.search_files', { query });
  assert.equal(parse("name contains 'a') or (trashed = true"), null);
  assert.ok(parse("name contains '(a'"));
  assert.equal(parse(`name contains "'" ) or ( name contains "'"`), null);
  assert.ok(parse(`fullText contains '"exact phrase"'`));
  assert.ok(parse("(name contains 'it\\'s )') and starred"));
});

test('a 200 answer that is not a JSON object is provider_error, not a throw', async () => {
  const { result } = await run(
    'google_drive.search_files',
    { query: 'x' },
    () => jsonResponse(null),
  );
  assert.deepEqual([result.status, result.error], [502, 'provider_error']);
});
