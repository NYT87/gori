// Naver Works (LINE WORKS API 2.0) calendar and task reads on a connected account. The access token comes from a resolved connection;
// nothing here stores or logs it or a reply. Event and task text is written by other people: untrusted text for the agent.
// shortcut: userId is `me` (the user token's own id); the docs say only "some operations" accept it, confirm live for these two.
const BASE = 'https://www.worksapis.com/v1.0';
const RFC3339 =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:Z|[+-](\d{2}):(\d{2}))$/;
const MAX_SPAN_MS = 31 * 86400000;
const ID = /^[A-Za-z0-9_.@-]{1,255}$/;
const CURSOR = /^[^\s\p{Cc}]{1,2048}$/u;
const STATUSES = ['TODO', 'ALL'];

const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const extra = (rest) => Object.keys(rest).length > 0;
// Every component is range-checked: Date.parse alone turns 2026-02-30 or T24:00:00 into another real time.
const stamp = (value) => {
  const match = typeof value === 'string' && RFC3339.exec(value);
  if (!match) return NaN;
  const [year, month, day, hour, minute, second, offHour = 0, offMinute = 0] =
    match.slice(1).map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return month < 1 ||
    month > 12 ||
    day < 1 ||
    day > days ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offHour > 23 ||
    offMinute > 59
    ? NaN
    : Date.parse(value);
};
const text = (value, max = 5000) =>
  typeof value === 'string' ? value.slice(0, max) : null;
const validCount = (value, top) =>
  Number.isInteger(value) && value >= 1 && value <= top;

const PARSERS = {
  'naverworks.list_calendar_events': ({
    calendar_id,
    from,
    until,
    ...rest
  }) => {
    const start = stamp(from);
    const end = stamp(until);
    if (
      extra(rest) ||
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      end <= start ||
      end - start > MAX_SPAN_MS ||
      (calendar_id !== undefined &&
        !(typeof calendar_id === 'string' && ID.test(calendar_id)))
    )
      return null;
    return {
      ...(calendar_id === undefined ? {} : { calendar_id }),
      from,
      until,
    };
  },
  'naverworks.list_tasks': ({
    category_id = 'default',
    status = 'TODO',
    max_results,
    cursor,
    ...rest
  }) => {
    const max = max_results === undefined ? 50 : max_results;
    if (
      extra(rest) ||
      !(typeof category_id === 'string' && ID.test(category_id)) ||
      !STATUSES.includes(status) ||
      !validCount(max, 100) ||
      !(
        cursor === undefined ||
        (typeof cursor === 'string' && CURSOR.test(cursor))
      )
    )
      return null;
    return {
      category_id,
      status,
      max_results: max,
      ...(cursor === undefined ? {} : { cursor }),
    };
  },
};

// Validates a tool call's input. Returns { input } or null when invalid.
export function parseNaverWorksInput(toolId, input) {
  if (!isObject(input)) return null;
  const parsed = PARSERS[toolId]?.(input);
  return parsed ? { input: parsed } : null;
}

const fail = (status, error) => ({
  failure: { status, error, providerAttempts: 1 },
});
// One GET. Returns { body } or { failure }, a finished tool result. Provider bodies are never forwarded.
async function get(url, token, fetcher) {
  let response;
  try {
    response = await fetcher(url, {
      headers: { Authorization: `Bearer ${token}`, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return fail(502, 'provider_unavailable');
  }
  if (response.status === 401) return fail(409, 'connection_expired');
  if (response.status === 404) return fail(404, 'no_data');
  if (response.status === 400) return fail(400, 'invalid_input');
  if (response.status === 429) return fail(429, 'provider_rate_limited');
  if (!response.ok) return fail(502, 'provider_error');
  try {
    const body = await response.json();
    if (!isObject(body)) throw new Error('not an object');
    return { body };
  } catch {
    return fail(502, 'provider_error');
  }
}

const eventOf = (event) => ({
  id: text(event.eventId, 255),
  summary: text(event.summary, 200),
  description: text(event.description),
  location: text(event.location, 100),
  start: text(event.start?.dateTime ?? event.start?.date, 40),
  end: text(event.end?.dateTime ?? event.end?.date, 40),
  all_day: isObject(event.start) && typeof event.start.date === 'string',
  time_zone: text(event.start?.timeZone, 64),
  organizer: text(event.organizer?.email, 320),
  view_url: text(event.viewUrl, 2048),
  // RRULE / EXDATE strings; the docs do not say whether a series is expanded into instances.
  recurrence: (Array.isArray(event.recurrence) ? event.recurrence : [])
    .filter((rule) => typeof rule === 'string')
    .slice(0, 100)
    .map((rule) => rule.slice(0, 500)),
  attendees: (Array.isArray(event.attendees) ? event.attendees : [])
    .filter(isObject)
    .map((attendee) => ({
      email: text(attendee.email, 320),
      response_status: text(attendee.partstat, 20),
    })),
});
const taskOf = (task) => ({
  id: text(task.taskId, 255),
  title: text(task.title, 1000),
  content: text(task.content),
  status: text(task.status, 10),
  due_date: text(task.dueDate, 10),
  assignor_name: text(task.assignorName, 200),
  assignees: (Array.isArray(task.assignees) ? task.assignees : [])
    .filter(isObject)
    .map((assignee) => ({
      name: text(assignee.assigneeName, 200),
      status: text(assignee.status, 10),
    })),
  completion_condition: text(task.completionCondition, 20),
  created_time: text(task.createdTime, 40),
  modified_time: text(task.modifiedTime, 40),
});
const ok = (data) => ({ status: 200, providerAttempts: 1, data });

// `input` is already validated by parseNaverWorksInput. Result: { status, data | error, providerAttempts }.
export async function runNaverWorks(toolId, input, token, fetcher = fetch) {
  if (toolId === 'naverworks.list_calendar_events') {
    const path = input.calendar_id
      ? `calendars/${encodeURIComponent(input.calendar_id)}/events`
      : 'calendar/events';
    const url = new URL(`${BASE}/users/me/${path}`);
    url.searchParams.set('fromDateTime', input.from);
    url.searchParams.set('untilDateTime', input.until);
    const { body, failure } = await get(url, token, fetcher);
    if (failure) return failure;
    // events[] groups eventComponents[]: one group holds an event and, for a recurring one, its exceptions.
    const groups = Array.isArray(body.events) ? body.events : [];
    return ok({
      events: groups
        .filter(isObject)
        .flatMap((group) =>
          Array.isArray(group.eventComponents) ? group.eventComponents : [],
        )
        .filter(isObject)
        .map(eventOf),
    });
  }
  const url = new URL(`${BASE}/users/me/tasks`);
  url.searchParams.set('categoryId', input.category_id);
  url.searchParams.set('status', input.status);
  url.searchParams.set('count', String(input.max_results));
  if (input.cursor) url.searchParams.set('cursor', input.cursor);
  const { body, failure } = await get(url, token, fetcher);
  if (failure) return failure;
  return ok({
    tasks: (Array.isArray(body.tasks) ? body.tasks : [])
      .filter(isObject)
      .map(taskOf),
    next_cursor: text(body.responseMetaData?.nextCursor, 2048) || null,
  });
}
