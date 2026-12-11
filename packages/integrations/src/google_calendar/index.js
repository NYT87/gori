// Google Calendar (#80) on a connected Google account: calendars, events and free/busy reads under calendar.readonly, and event
// writes under calendar.events. Writes wait for the account owner's approval and email no guests unless asked to.
import { google } from '../google.js';
import {
  accessOf,
  connected,
  object,
  output,
  str,
  nullable,
} from '../schema.js';
import { parseCalendarInput, runCalendar } from './api.js';

const READ = 'https://www.googleapis.com/auth/calendar.readonly';
const WRITE = 'https://www.googleapis.com/auth/calendar.events';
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
  ...connected(id, parseCalendarInput, runCalendar),
});
const calendarId = {
  type: 'string',
  minLength: 1,
  maxLength: 256,
  default: 'primary',
  description:
    'Calendar id from google_calendar.list_calendars; `primary` is the account’s main calendar.',
};
const eventId = {
  type: 'string',
  pattern: '^[A-Za-z0-9_-]{1,256}$',
  description: 'Event id.',
};
const time = (description) => ({
  type: 'string',
  format: 'date-time',
  maxLength: 40,
  description,
});
const when = (description) => ({
  type: 'string',
  maxLength: 40,
  description: `${description} RFC 3339 date-time with an offset (2026-05-01T10:00:00+09:00), or a date (2026-05-01) for an all-day event, whose end is the day after it.`,
});
const pageToken = {
  type: 'string',
  maxLength: 2048,
  description: 'next_page_token of the previous page.',
};
const max = (top, value) => ({
  type: 'integer',
  minimum: 1,
  maximum: top,
  default: value,
});
const fields = {
  summary: { type: 'string', maxLength: 1000, description: 'Title.' },
  description: { type: 'string', maxLength: 8000 },
  location: { type: 'string', maxLength: 1000 },
  start: when('Start.'),
  end: when('End.'),
  time_zone: {
    type: 'string',
    maxLength: 64,
    description:
      'IANA time zone for a timed start and end, such as Asia/Seoul.',
  },
  attendees: {
    type: 'array',
    maxItems: 100,
    items: { type: 'string', maxLength: 320 },
    description: 'Guest email addresses (on an update, the full new list).',
  },
};
const sendUpdates = {
  type: 'boolean',
  default: false,
  description: 'Email the guests about the change. Off unless asked for.',
};
const event = output({
  id: str,
  status: nullable,
  summary: nullable,
  description: nullable,
  location: nullable,
  start: nullable,
  end: nullable,
  all_day: { type: 'boolean' },
  html_link: nullable,
  organizer: nullable,
  attendees: {
    type: 'array',
    items: output({ email: nullable, response_status: nullable }),
  },
});

export default {
  id: 'google_calendar',
  contract: 1,
  kind: 'oauth',
  name: { en: 'Google Calendar', ko: '구글 캘린더' },
  description: {
    en: 'Read the calendars, events and free/busy times of the Google accounts people connect, and create, change and delete events with the account owner’s approval.',
    ko: '연결한 구글 계정의 캘린더, 일정, 바쁜 시간을 읽고, 계정 주인의 승인을 받아 일정을 만들고 바꾸고 삭제합니다.',
  },
  oauth: google,
  tools: [
    tool(
      'google_calendar.list_calendars',
      'Google Calendar calendars',
      'The calendars the connected account has in its list (id, name, access role, time zone).',
      '구글 캘린더 목록',
      { max_results: max(250, 50), page_token: pageToken },
      [],
      output({
        calendars: {
          type: 'array',
          items: output({
            id: str,
            summary: nullable,
            primary: { type: 'boolean' },
            access_role: nullable,
            time_zone: nullable,
          }),
        },
        next_page_token: nullable,
      }),
    ),
    tool(
      'google_calendar.list_events',
      'Google Calendar events',
      'Events of one calendar in start order, recurring events as their instances, optionally in a time range or matching a text query.',
      '구글 캘린더 일정 목록',
      {
        calendar_id: calendarId,
        time_min: time('Events ending after this RFC 3339 time.'),
        time_max: time('Events starting before this RFC 3339 time.'),
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          description: 'Free text to match.',
        },
        max_results: max(250, 25),
        page_token: pageToken,
      },
      [],
      output({
        events: { type: 'array', items: event },
        next_page_token: nullable,
      }),
    ),
    tool(
      'google_calendar.get_event',
      'Google Calendar event',
      'One event by id.',
      '구글 캘린더 일정 보기',
      { calendar_id: calendarId, event_id: eventId },
      ['event_id'],
      event,
    ),
    tool(
      'google_calendar.free_busy',
      'Google Calendar free/busy',
      'Busy time ranges of up to 50 calendars between two times.',
      '구글 캘린더 바쁜 시간 조회',
      {
        time_min: time('Start, RFC 3339.'),
        time_max: time('End, RFC 3339.'),
        calendar_ids: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: { type: 'string', minLength: 1, maxLength: 256 },
          default: ['primary'],
        },
        time_zone: fields.time_zone,
      },
      ['time_min', 'time_max'],
      output({
        calendars: {
          type: 'array',
          items: output({
            id: str,
            busy: {
              type: 'array',
              items: output({ start: nullable, end: nullable }),
            },
            error: nullable,
          }),
        },
      }),
    ),
    tool(
      'google_calendar.create_event',
      'Google Calendar create event',
      'Create an event. Guests are not emailed unless send_updates is true.',
      '구글 캘린더 일정 만들기',
      { calendar_id: calendarId, ...fields, send_updates: sendUpdates },
      ['summary', 'start', 'end'],
      event,
      'soft',
    ),
    tool(
      'google_calendar.update_event',
      'Google Calendar update event',
      'Change the given fields of an event; the others stay. Guests are not emailed unless send_updates is true.',
      '구글 캘린더 일정 수정',
      {
        calendar_id: calendarId,
        event_id: eventId,
        ...fields,
        send_updates: sendUpdates,
      },
      ['event_id'],
      event,
      'soft',
    ),
    tool(
      'google_calendar.delete_event',
      'Google Calendar delete event',
      'Delete an event. Guests are not emailed unless send_updates is true.',
      '구글 캘린더 일정 삭제',
      { calendar_id: calendarId, event_id: eventId, send_updates: sendUpdates },
      ['event_id'],
      output({ deleted: { type: 'boolean' } }),
      true,
    ),
  ],
};
