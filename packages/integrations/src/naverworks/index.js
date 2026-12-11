// Naver Works (LINE WORKS API 2.0) calendar and task reads on a connected Naver Works account (#6).
import { connected, nullable, object, output } from '../schema.js';
import { parseNaverWorksInput, runNaverWorks } from './api.js';

const tool = (fields, scope, properties, out, required = []) => ({
  access: 'read',
  ...fields,
  scope,
  input: object(properties, required),
  output: out,
  ...connected(fields.id, parseNaverWorksInput, runNaverWorks),
});
const time = (description) => ({
  type: 'string',
  format: 'date-time',
  maxLength: 40,
  description,
});
const event = output({
  id: nullable,
  summary: nullable,
  description: nullable,
  location: nullable,
  start: nullable,
  end: nullable,
  all_day: { type: 'boolean' },
  time_zone: nullable,
  organizer: nullable,
  view_url: nullable,
  recurrence: { type: 'array', items: { type: 'string' } },
  attendees: {
    type: 'array',
    items: output({ email: nullable, response_status: nullable }),
  },
});
const task = output({
  id: nullable,
  title: nullable,
  content: nullable,
  status: nullable,
  due_date: nullable,
  assignor_name: nullable,
  assignees: {
    type: 'array',
    items: output({ name: nullable, status: nullable }),
  },
  completion_condition: nullable,
  created_time: nullable,
  modified_time: nullable,
});

export default {
  id: 'naverworks',
  contract: 1,
  kind: 'oauth',
  name: { en: 'Naver Works', ko: '네이버 웍스' },
  description: {
    en: 'Read the calendar events and tasks of the Naver Works accounts people connect.',
    ko: '연결한 네이버 웍스 계정의 캘린더 일정과 할 일을 읽습니다.',
  },
  // The account comes from the id_token (no user-info endpoint). PKCE is not in the docs: off until tested live.
  oauth: {
    title: 'Naver Works',
    authUrl: 'https://auth.worksmobile.com/oauth2/v2.0/authorize',
    tokenUrl: 'https://auth.worksmobile.com/oauth2/v2.0/token',
    revokeUrl: 'https://auth.worksmobile.com/oauth2/v2.0/revoke',
    // The id_token's `iss`, from the OIDC guide's openid-configuration example (confirm live).
    issuer: 'https://auth.worksmobile.com',
    allowedScopes: ['openid', 'email', 'calendar.read', 'task.read'],
    baseScopes: ['openid', 'email'],
    pkce: false,
    // Rotation-aware refresh: the refresh token rotates when the console's setting is on.
    style: 'naverworks',
  },
  tools: [
    tool(
      {
        id: 'naverworks.list_calendar_events',
        title: 'Naver Works calendar events',
        summary:
          'Events of the default calendar (or one calendar by id) between two times, at most 31 days apart.',
        description: '네이버 웍스 캘린더 일정',
      },
      'calendar.read',
      {
        calendar_id: {
          type: 'string',
          minLength: 1,
          maxLength: 255,
          description: 'Calendar id; omit for the default calendar.',
        },
        from: time(
          'Start, RFC 3339 with an offset, 2026-05-01T00:00:00+09:00.',
        ),
        until: time('End, RFC 3339, after from and within 31 days of it.'),
      },
      output({ events: { type: 'array', items: event } }),
      ['from', 'until'],
    ),
    tool(
      {
        id: 'naverworks.list_tasks',
        title: 'Naver Works tasks',
        summary:
          'Tasks in one task category (the default one unless given): open ones, or all, a page at a time.',
        description: '네이버 웍스 할 일 목록',
      },
      'task.read',
      {
        category_id: {
          type: 'string',
          minLength: 1,
          maxLength: 255,
          default: 'default',
        },
        status: { type: 'string', enum: ['TODO', 'ALL'], default: 'TODO' },
        max_results: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
        cursor: {
          type: 'string',
          maxLength: 2048,
          description: 'next_cursor of the previous page.',
        },
      },
      output({ tasks: { type: 'array', items: task }, next_cursor: nullable }),
    ),
  ],
};
