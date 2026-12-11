import { googleCall } from '../google.js';

// Google Drive tools. The access token comes from a resolved connection; nothing here stores, caches or logs it or a file's content.
// File names and contents are written by third parties: untrusted text for the agent, as with Gmail.
const BASE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const MAX_READ_BYTES = 1_000_000;
const MAX_CONTENT = 1_000_000;
const DOC = 'application/vnd.google-apps.document';
// Google-native types read_file exports, and what it exports them as.
const EXPORTS = {
  [DOC]: 'text/plain',
  'application/vnd.google-apps.spreadsheet': 'text/csv',
  'application/vnd.google-apps.presentation': 'text/plain',
};
const TEXT_TYPE =
  /^(text\/|application\/(json|xml|x-ndjson|x-yaml|yaml|csv|javascript|x-sh)$|application\/[\w.+-]+\+(json|xml)$)/;
const FIELDS = 'id,name,mimeType,modifiedTime,size,webViewLink,parents';

const ID = /^[A-Za-z0-9_-]{1,256}$/;
const PAGE = /^[A-Za-z0-9_.~+/=-]{1,2048}$/;
const optional = (value, pattern) =>
  value === undefined || (typeof value === 'string' && pattern.test(value));
const pick = (object) =>
  Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined));
const size = (value) =>
  value === undefined
    ? true
    : Number.isInteger(value) && value >= 1 && value <= 100;

// Parentheses outside single-quoted strings (Drive escapes a quote inside one as \') must balance, or the caller could close the wrapper
// that adds `trashed = false`. A double quote outside them is refused: it could hide parentheses from this count.
const balanced = (query) => {
  let depth = 0;
  for (const [, paren] of query.matchAll(/'(?:\\.|[^'\\])*'|([()"])/g)) {
    if (paren === '"') return false;
    if (paren === '(') depth++;
    else if (paren === ')' && --depth < 0) return false;
  }
  return depth === 0;
};

const PARSERS = {
  'google_drive.search_files': ({
    query,
    page_size = 25,
    page_token,
    include_trashed = false,
    ...extra
  }) =>
    Object.keys(extra).length ||
    !(
      query === undefined ||
      (typeof query === 'string' &&
        query.trim() &&
        query.length <= 1000 &&
        balanced(query))
    ) ||
    !size(page_size) ||
    typeof include_trashed !== 'boolean' ||
    !optional(page_token, PAGE)
      ? null
      : pick({ query: query?.trim(), page_size, page_token, include_trashed }),
  'google_drive.get_file': ({ file_id, ...extra }) =>
    Object.keys(extra).length ||
    typeof file_id !== 'string' ||
    !ID.test(file_id)
      ? null
      : { file_id },
  'google_drive.read_file': ({ file_id, ...extra }) =>
    Object.keys(extra).length ||
    typeof file_id !== 'string' ||
    !ID.test(file_id)
      ? null
      : { file_id },
  'google_drive.create_file': ({
    name,
    content,
    folder_id,
    format = 'text',
    ...extra
  }) =>
    Object.keys(extra).length ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 255 ||
    typeof content !== 'string' ||
    content.length > MAX_CONTENT ||
    !['text', 'google_doc'].includes(format) ||
    !optional(folder_id, ID)
      ? null
      : pick({ name: name.trim(), content, folder_id, format }),
};

// Validates a Drive tool call's input. Returns { input } or null when invalid.
export function parseDriveInput(toolId, input) {
  if (!isObject(input)) return null;
  const parsed = PARSERS[toolId]?.(input);
  return parsed ? { input: parsed } : null;
}

const str = (value, max = 2048) =>
  typeof value === 'string' ? value.slice(0, max) : null;
const fileOf = (file) => ({
  id: file.id,
  name: str(file.name, 1000),
  mime_type: str(file.mimeType, 200),
  modified_time: str(file.modifiedTime, 100),
  size: file.size === undefined ? null : Number(file.size) || 0,
  web_view_link: str(file.webViewLink),
  parents: (Array.isArray(file.parents) ? file.parents : [])
    .filter((id) => typeof id === 'string')
    .slice(0, 10),
});
const ok = (data) => ({ status: 200, providerAttempts: 1, data });
const fail = (status, error) => ({ status, error, providerAttempts: 1 });

// `input` is already validated by parseDriveInput. Result: { status, data | error, providerAttempts }.
export async function runDrive(toolId, input, token, fetcher = fetch) {
  const call = (url, options = {}) => googleCall(url, token, fetcher, options);
  const fileUrl = (path = '') => {
    const url = new URL(`${BASE}/files/${input.file_id ?? ''}${path}`);
    url.searchParams.set('supportsAllDrives', 'true');
    return url;
  };
  if (toolId === 'google_drive.search_files') {
    const url = new URL(`${BASE}/files`);
    // A query of the caller's own: Drive's `q` syntax. Trashed files are left out unless asked for.
    const parts = [
      input.query,
      input.include_trashed ? null : 'trashed = false',
    ].filter(Boolean);
    if (parts.length)
      url.searchParams.set('q', parts.map((part) => `(${part})`).join(' and '));
    url.searchParams.set('pageSize', String(input.page_size));
    url.searchParams.set('fields', `nextPageToken,files(${FIELDS})`);
    url.searchParams.set('supportsAllDrives', 'true');
    url.searchParams.set('includeItemsFromAllDrives', 'true');
    if (input.page_token) url.searchParams.set('pageToken', input.page_token);
    const { body, failure } = await call(url, { badRequest: true });
    return (
      failure ??
      ok({
        files: (Array.isArray(body.files) ? body.files : [])
          .filter(isObject)
          .map(fileOf),
        next_page_token: str(body.nextPageToken),
      })
    );
  }
  if (toolId === 'google_drive.create_file') {
    const boundary = `gori${crypto.randomUUID().replaceAll('-', '')}`;
    const metadata = pick({
      name: input.name,
      mimeType: input.format === 'google_doc' ? DOC : 'text/plain',
      parents: input.folder_id && [input.folder_id],
    });
    // A Google Doc is made by uploading text/plain with the Doc type set: Drive converts it.
    const url = new URL(UPLOAD);
    url.searchParams.set('uploadType', 'multipart');
    url.searchParams.set('supportsAllDrives', 'true');
    url.searchParams.set('fields', FIELDS);
    const { body, failure } = await call(url, {
      method: 'POST',
      type: `multipart/related; boundary=${boundary}`,
      notFound: true, // a folder the app cannot see
      body: `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${input.content}\r\n--${boundary}--`,
    });
    return failure ?? ok(fileOf(body));
  }
  const meta = fileUrl();
  meta.searchParams.set('fields', FIELDS);
  const { body: file, failure } = await call(meta, { notFound: true });
  if (failure) return failure;
  if (toolId === 'google_drive.get_file') return ok(fileOf(file));
  {
    const exportType = EXPORTS[file.mimeType];
    if (!exportType && !TEXT_TYPE.test(file.mimeType ?? ''))
      return fail(422, 'file_not_text');
    if (Number(file.size) > MAX_READ_BYTES) return fail(413, 'file_too_large');
    const url = fileUrl(exportType ? '/export' : '');
    if (exportType) url.searchParams.set('mimeType', exportType);
    else url.searchParams.set('alt', 'media');
    // Both requests were made from here on.
    const second = (result) => ({ ...result, providerAttempts: 2 });
    const { body, failure: bad } = await call(url, {
      raw: true,
      maxBytes: MAX_READ_BYTES,
      notFound: true,
    });
    if (bad) return second(bad);
    try {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(body);
      return second(ok({ ...fileOf(file), content }));
    } catch {
      return second(fail(422, 'file_not_text'));
    }
  }
}
