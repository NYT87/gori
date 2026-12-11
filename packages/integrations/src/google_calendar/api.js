import { googleCall } from '../google.js';
import { isDate } from '../schema.js';

// Google Calendar tools. The access token comes from a resolved connection; nothing here stores, caches or logs it or a reply.
// Event text (titles, descriptions, locations) is written by third parties: untrusted text for the agent, as with Gmail.
const BASE = 'https://www.googleapis.com/calendar/v3';
const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const MAX_TEXT = 8000;

// Calendar ids are `primary`, email addresses or ids like `…#holiday@group.v.calendar.google.com`: no space or control character.
const CALENDAR = /^[^\s\p{Cc}]{1,256}$/u;
// `.` and `..` would be resolved out of the path by URL.
const calendarOk = (id) => CALENDAR.test(id) && id !== '.' && id !== '..';
const EVENT = /^[A-Za-z0-9_-]{1,256}$/;
const PAGE = /^[A-Za-z0-9_.~+/=-]{1,2048}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const ADDRESS = /^[^\s<>",;@\p{Cc}]+@[^\s<>",;@\p{Cc}]+$/u;
const ZONE = /^[A-Za-z0-9_+/-]{1,64}$/;

const valid = (pattern, value) =>
  typeof value === 'string' &&
  pattern.test(value) &&
  isDate(value.slice(0, 10)) &&
  value.slice(11, 13) !== '24' &&
  !Number.isNaN(Date.parse(value));
const isTime = (value) => valid(DATE_TIME, value);
// An event's start or end: a date (all day) or a date-time with an offset.
const isWhen = (value) => isTime(value) || valid(DATE, value);
const text = (value, max) =>
  value === undefined || (typeof value === 'string' && value.length <= max);
const optional = (value, pattern) =>
  value === undefined || (typeof value === 'string' && pattern.test(value));
const attendeesOk = (value) =>
  value === undefined ||
  (Array.isArray(value) &&
    value.length <= 100 &&
    value.every(
      (item) =>
        typeof item === 'string' && item.length <= 320 && ADDRESS.test(item),
    ));
const pick = (object) =>
  Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined));

// An event's fields as create and update take them; null when any is invalid.
function eventFields({
  summary,
  description,
  location,
  start,
  end,
  time_zone,
  attendees,
}) {
  if (
    !text(summary, 1000) ||
    !text(description, MAX_TEXT) ||
    !text(location, 1000) ||
    (start !== undefined && !isWhen(start)) ||
    (end !== undefined && !isWhen(end)) ||
    !optional(time_zone, ZONE) ||
    !attendeesOk(attendees)
  )
    return null;
  // An all-day start needs an all-day end, and a timed one a timed end; the end comes after the start.
  if (start !== undefined && end !== undefined) {
    if (
      DATE.test(start) !== DATE.test(end) ||
      (DATE.test(start)
        ? Date.parse(end) <= Date.parse(start)
        : Date.parse(end) < Date.parse(start))
    )
      return null;
  }
  return pick({
    summary,
    description,
    location,
    start,
    end,
    time_zone,
    attendees,
  });
}

const EVENT_FIELDS = [
  'summary',
  'description',
  'location',
  'start',
  'end',
  'time_zone',
  'attendees',
];

const PARSERS = {
  'google_calendar.list_calendars': ({
    max_results = 50,
    page_token,
    ...extra
  }) =>
    Object.keys(extra).length ||
    !Number.isInteger(max_results) ||
    max_results < 1 ||
    max_results > 250 ||
    !optional(page_token, PAGE)
      ? null
      : pick({ max_results, page_token }),
  'google_calendar.list_events': ({
    calendar_id = 'primary',
    time_min,
    time_max,
    query,
    max_results = 25,
    page_token,
    ...extra
  }) =>
    Object.keys(extra).length ||
    typeof calendar_id !== 'string' ||
    !calendarOk(calendar_id) ||
    (time_min !== undefined && !isTime(time_min)) ||
    (time_max !== undefined && !isTime(time_max)) ||
    (time_min && time_max && Date.parse(time_max) <= Date.parse(time_min)) ||
    !(
      query === undefined ||
      (typeof query === 'string' && query.trim() && query.length <= 200)
    ) ||
    !Number.isInteger(max_results) ||
    max_results < 1 ||
    max_results > 250 ||
    !optional(page_token, PAGE)
      ? null
      : pick({
          calendar_id,
          time_min,
          time_max,
          query: query?.trim(),
          max_results,
          page_token,
        }),
  'google_calendar.get_event': ({
    calendar_id = 'primary',
    event_id,
    ...extra
  }) =>
    Object.keys(extra).length ||
    typeof calendar_id !== 'string' ||
    !calendarOk(calendar_id) ||
    typeof event_id !== 'string' ||
    !EVENT.test(event_id)
      ? null
      : { calendar_id, event_id },
  'google_calendar.free_busy': ({
    time_min,
    time_max,
    calendar_ids = ['primary'],
    time_zone,
    ...extra
  }) =>
    Object.keys(extra).length ||
    !isTime(time_min) ||
    !isTime(time_max) ||
    Date.parse(time_max) <= Date.parse(time_min) ||
    !Array.isArray(calendar_ids) ||
    calendar_ids.length < 1 ||
    calendar_ids.length > 50 ||
    !calendar_ids.every((id) => typeof id === 'string' && calendarOk(id)) ||
    !optional(time_zone, ZONE)
      ? null
      : pick({ time_min, time_max, calendar_ids, time_zone }),
  'google_calendar.create_event': ({
    calendar_id = 'primary',
    send_updates = false,
    ...rest
  }) => {
    if (
      Object.keys(rest).some((key) => !EVENT_FIELDS.includes(key)) ||
      typeof calendar_id !== 'string' ||
      !calendarOk(calendar_id) ||
      typeof send_updates !== 'boolean' ||
      typeof rest.summary !== 'string' ||
      !rest.summary.trim() ||
      rest.start === undefined ||
      rest.end === undefined
    )
      return null;
    const fields = eventFields(rest);
    return fields && { calendar_id, send_updates, ...fields };
  },
  'google_calendar.update_event': ({
    calendar_id = 'primary',
    event_id,
    send_updates = false,
    ...rest
  }) => {
    if (
      Object.keys(rest).some((key) => !EVENT_FIELDS.includes(key)) ||
      typeof calendar_id !== 'string' ||
      !calendarOk(calendar_id) ||
      typeof event_id !== 'string' ||
      !EVENT.test(event_id) ||
      typeof send_updates !== 'boolean' ||
      // A time zone alone changes nothing: it applies to a start or end given with it.
      !Object.keys(rest).some((key) => key !== 'time_zone') ||
      (rest.time_zone !== undefined &&
        rest.start === undefined &&
        rest.end === undefined)
    )
      return null;
    const fields = eventFields(rest);
    return fields && { calendar_id, event_id, send_updates, ...fields };
  },
  'google_calendar.delete_event': ({
    calendar_id = 'primary',
    event_id,
    send_updates = false,
    ...extra
  }) =>
    Object.keys(extra).length ||
    typeof calendar_id !== 'string' ||
    !calendarOk(calendar_id) ||
    typeof event_id !== 'string' ||
    !EVENT.test(event_id) ||
    typeof send_updates !== 'boolean'
      ? null
      : { calendar_id, event_id, send_updates },
};

// Validates a Calendar tool call's input. Returns { input } or null when invalid.
export function parseCalendarInput(toolId, input) {
  if (!isObject(input)) return null;
  const parsed = PARSERS[toolId]?.(input);
  return parsed ? { input: parsed } : null;
}

const whenOf = (value) =>
  isObject(value) ? (value.dateTime ?? value.date ?? null) : null;
const str = (value, max = MAX_TEXT) =>
  typeof value === 'string' ? value.slice(0, max) : null;
const eventOf = (event) => ({
  id: event.id,
  status: str(event.status),
  summary: str(event.summary, 1000),
  description: str(event.description),
  location: str(event.location, 1000),
  start: whenOf(event.start),
  end: whenOf(event.end),
  all_day: isObject(event.start) && typeof event.start.date === 'string',
  html_link: str(event.htmlLink),
  organizer: str(event.organizer?.email),
  attendees: (Array.isArray(event.attendees) ? event.attendees : [])
    .filter(isObject)
    .map((attendee) => ({
      email: str(attendee.email),
      response_status: str(attendee.responseStatus),
    })),
});
// On an update the other form is nulled, or a timed event made all-day (or the reverse) would keep its old field.
const when = (value, zone, clear) =>
  DATE.test(value)
    ? { date: value, ...(clear && { dateTime: null, timeZone: null }) }
    : {
        ...pick({ dateTime: value, timeZone: zone }),
        ...(clear && { date: null }),
      };
// The request body of a create or update: only the fields given.
const eventBody = (input, clear = false) =>
  pick({
    summary: input.summary,
    description: input.description,
    location: input.location,
    start: input.start && when(input.start, input.time_zone, clear),
    end: input.end && when(input.end, input.time_zone, clear),
    attendees: input.attendees?.map((email) => ({ email })),
  });
const eventUrl = ({ calendar_id, event_id }) =>
  new URL(
    `${BASE}/calendars/${encodeURIComponent(calendar_id)}/events${event_id ? `/${event_id}` : ''}`,
  );
const ok = (data) => ({ status: 200, providerAttempts: 1, data });

// `input` is already validated by parseCalendarInput. Result: { status, data | error, providerAttempts }.
export async function runCalendar(toolId, input, token, fetcher = fetch) {
  const call = (url, options = {}) => googleCall(url, token, fetcher, options);
  if (toolId === 'google_calendar.list_calendars') {
    const url = new URL(`${BASE}/users/me/calendarList`);
    url.searchParams.set('maxResults', String(input.max_results));
    if (input.page_token) url.searchParams.set('pageToken', input.page_token);
    const { body, failure } = await call(url);
    return (
      failure ??
      ok({
        calendars: (Array.isArray(body.items) ? body.items : [])
          .filter(isObject)
          .map((item) => ({
            id: item.id,
            summary: str(item.summaryOverride ?? item.summary, 1000),
            primary: item.primary === true,
            access_role: str(item.accessRole),
            time_zone: str(item.timeZone),
          })),
        next_page_token: str(body.nextPageToken, 2048),
      })
    );
  }
  if (toolId === 'google_calendar.list_events') {
    const url = eventUrl(input);
    // Recurring events come as their instances, in start order.
    url.searchParams.set('singleEvents', 'true');
    url.searchParams.set('orderBy', 'startTime');
    url.searchParams.set('maxResults', String(input.max_results));
    for (const [name, value] of [
      ['timeMin', input.time_min],
      ['timeMax', input.time_max],
      ['q', input.query],
      ['pageToken', input.page_token],
    ])
      if (value) url.searchParams.set(name, value);
    const { body, failure } = await call(url, {
      notFound: true,
      badRequest: true,
    });
    return (
      failure ??
      ok({
        events: (Array.isArray(body.items) ? body.items : [])
          .filter(isObject)
          .map(eventOf),
        next_page_token: str(body.nextPageToken, 2048),
      })
    );
  }
  if (toolId === 'google_calendar.get_event') {
    const { body, failure } = await call(eventUrl(input), { notFound: true });
    return failure ?? ok(eventOf(body));
  }
  if (toolId === 'google_calendar.free_busy') {
    const { body, failure } = await call(`${BASE}/freeBusy`, {
      method: 'POST',
      badRequest: true,
      json: pick({
        timeMin: input.time_min,
        timeMax: input.time_max,
        timeZone: input.time_zone,
        items: input.calendar_ids.map((id) => ({ id })),
      }),
    });
    if (failure) return failure;
    const calendars = isObject(body.calendars) ? body.calendars : {};
    return ok({
      calendars: input.calendar_ids.map((id) => {
        const entry = isObject(calendars[id]) ? calendars[id] : {};
        return {
          id,
          busy: (Array.isArray(entry.busy) ? entry.busy : [])
            .filter(isObject)
            .map((range) => ({ start: str(range.start), end: str(range.end) })),
          // Google names a calendar it could not read (notFound, not shared) instead of failing the whole query.
          error:
            Array.isArray(entry.errors) && entry.errors.length
              ? (str(entry.errors[0]?.reason, 100) ?? 'unavailable')
              : null,
        };
      }),
    });
  }
  // Writes. Guests are emailed only when the call asks for it.
  const url = eventUrl(input);
  url.searchParams.set('sendUpdates', input.send_updates ? 'all' : 'none');
  if (toolId === 'google_calendar.create_event') {
    const { body, failure } = await call(url, {
      method: 'POST',
      json: eventBody(input),
      badRequest: true,
    });
    return failure ?? ok(eventOf(body));
  }
  if (toolId === 'google_calendar.update_event') {
    const { body, failure } = await call(url, {
      method: 'PATCH',
      json: eventBody(input, true),
      badRequest: true,
      notFound: true,
    });
    return failure ?? ok(eventOf(body));
  }
  const { failure } = await call(url, { method: 'DELETE', notFound: true });
  return failure ?? ok({ deleted: true });
}
