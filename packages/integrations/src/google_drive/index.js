// Google Drive (#80) on a connected Google account: file search, metadata and text reads under drive.readonly, and creating a text
// file or Google Doc under drive.file. Creating waits for the account owner's approval. No sharing, permission changes or deletes.
import { google } from '../google.js';
import {
  accessOf,
  connected,
  object,
  output,
  str,
  nullable,
} from '../schema.js';
import { parseDriveInput, runDrive } from './api.js';

const READ = 'https://www.googleapis.com/auth/drive.readonly';
const WRITE = 'https://www.googleapis.com/auth/drive.file';
const tool = (
  id,
  title,
  summary,
  description,
  properties,
  required,
  out,
  write = false,
) => ({
  ...accessOf(write),
  ...(write ? { approval: 'required' } : {}),
  id,
  title,
  summary,
  description,
  scope: write ? WRITE : READ,
  input: object(properties, required),
  output: out,
  ...connected(id, parseDriveInput, runDrive),
});
const fileId = {
  type: 'string',
  pattern: '^[A-Za-z0-9_-]{1,256}$',
  description: 'Drive file id.',
};
const meta = {
  id: str,
  name: nullable,
  mime_type: nullable,
  modified_time: nullable,
  size: { type: ['integer', 'null'] },
  web_view_link: nullable,
  parents: { type: 'array', items: str },
};
const file = output(meta);

export default {
  id: 'google_drive',
  contract: 1,
  kind: 'oauth',
  name: { en: 'Google Drive', ko: '구글 드라이브' },
  description: {
    en: 'Search and read the files of the Google accounts people connect (Docs, Sheets and Slides as text, plain-text files), and create a text file or Google Doc with the account owner’s approval.',
    ko: '연결한 구글 계정의 드라이브 파일을 검색하고 읽으며(문서, 스프레드시트, 슬라이드는 텍스트로), 계정 주인의 승인을 받아 텍스트 파일이나 구글 문서를 만듭니다.',
  },
  oauth: google,
  tools: [
    tool(
      'google_drive.search_files',
      'Google Drive search files',
      'Search files by a Drive query (name, type, folder, text), metadata only, paged. Trashed files are left out unless asked for.',
      '구글 드라이브 파일 검색',
      {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 1000,
          description:
            "Drive search query, such as `name contains 'report'` or `'<folder id>' in parents`.",
        },
        page_size: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        page_token: {
          type: 'string',
          maxLength: 2048,
          description: 'next_page_token of the previous page.',
        },
        include_trashed: { type: 'boolean', default: false },
      },
      [],
      output({
        files: { type: 'array', items: file },
        next_page_token: nullable,
      }),
    ),
    tool(
      'google_drive.get_file',
      'Google Drive file',
      'Metadata of one file by id (name, type, modified time, size, link, parent folders).',
      '구글 드라이브 파일 정보',
      { file_id: fileId },
      ['file_id'],
      file,
    ),
    tool(
      'google_drive.read_file',
      'Google Drive read file',
      'The text of a file: Google Docs and Slides as plain text, Sheets as CSV (the first sheet only), text files as they are. Files over 1 MB fail with file_too_large and other types with file_not_text.',
      '구글 드라이브 파일 내용 읽기',
      { file_id: fileId },
      ['file_id'],
      output({ ...meta, content: str }),
    ),
    tool(
      'google_drive.create_file',
      'Google Drive create file',
      'Create a text file, or a Google Doc made from the text, optionally in a folder, which must be one the app can write to (created by it or picked by the person). Returns the new file.',
      '구글 드라이브 파일 만들기',
      {
        name: { type: 'string', minLength: 1, maxLength: 255 },
        content: {
          type: 'string',
          maxLength: 1000000,
          description: 'The text.',
        },
        format: {
          type: 'string',
          enum: ['text', 'google_doc'],
          default: 'text',
        },
        folder_id: {
          ...fileId,
          description: 'Folder id; the Drive root when left out.',
        },
      },
      ['name', 'content'],
      file,
      'soft',
    ),
  ],
};
