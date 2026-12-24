// Events that show on places for a limited time: see data/events.json.

export interface CampusEvent {
  id: string;
  title: string;
  place: string;
  start: string;
  end: string;
  url?: string;
}

/** Closures share event timing but may refer to a stretch instead of a place. */
export type Schedule = Pick<CampusEvent, 'start' | 'end'>;

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// An event that ends before 5 am belongs to the evening it started.
const LATE_NIGHT_MS = 5 * 60 * 60 * 1000;

/** The date in Roorkee at a moment, like "2026-12-20". */
export function istDay(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The moment a day starts in Roorkee. */
export function istMidnight(day: string): number {
  return Date.parse(`${day}T00:00:00+05:30`);
}

function nextDay(day: string): string {
  return istDay(istMidnight(day) + DAY_MS);
}

// Leaves out the part of a late-night event after midnight, so it stays on the evening it started.
function endForDay(start: number, end: number): number {
  const endDay = istDay(end);
  const midnight = istMidnight(endDay);
  if (endDay !== istDay(start) && end - midnight <= LATE_NIGHT_MS) return midnight;
  return end;
}

/** Whether an event is on during a day in Roorkee. Events can last several days. */
export function belongsToDay(event: Schedule, day: string): boolean {
  const start = Date.parse(event.start);
  const end = endForDay(start, Date.parse(event.end));
  return start < istMidnight(nextDay(day)) && end > istMidnight(day);
}

export function byTime(a: Schedule, b: Schedule): number {
  return Date.parse(a.start) - Date.parse(b.start) || Date.parse(a.end) - Date.parse(b.end);
}

/** What's on now and later today, sorted by time. */
export function eventsToShow<T extends Schedule>(events: T[], now: number): T[] {
  const today = istDay(now);
  return events
    .filter((event) => {
      if (Date.parse(event.end) <= now) return false;
      return Date.parse(event.start) <= now || belongsToDay(event, today);
    })
    .sort(byTime);
}

/** Everything on during a day, for previewing it. */
export function eventsOnDay<T extends Schedule>(events: T[], day: string): T[] {
  return events.filter((event) => belongsToDay(event, day)).sort(byTime);
}

/** The earliest day in Roorkee strictly after `afterDay` that has an event, or null if none. */
export function nextEventDay(events: readonly Schedule[], afterDay: string): string | null {
  const earliest = nextDay(afterDay);
  let best: string | null = null;
  for (const event of events) {
    const startDay = istDay(Date.parse(event.start));
    const candidate = startDay > earliest ? startDay : earliest;
    if (best !== null && candidate >= best) continue;
    if (belongsToDay(event, candidate)) best = candidate;
  }
  return best;
}

/** Events by place id, keeping their order. */
export function groupByPlace<T extends { place?: string }>(events: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const event of events) {
    if (!event.place) continue;
    const list = groups.get(event.place);
    if (list) list.push(event);
    else groups.set(event.place, [event]);
  }
  return groups;
}

/** The next start, end or midnight after `now`: the next time what's shown can change. */
export function nextChange(events: Schedule[], now: number): number {
  let next = istMidnight(nextDay(istDay(now)));
  for (const event of events) {
    for (const time of [Date.parse(event.start), Date.parse(event.end)]) {
      if (time > now && time < next) next = time;
    }
  }
  return next;
}

export function isOnNow(event: Schedule, now: number): boolean {
  return Date.parse(event.start) <= now && now < Date.parse(event.end);
}

const TIME = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
const DATE = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** "6:00 pm" */
export function formatTime(iso: string): string {
  // Newer browsers and Node versions write "PM" for en-IN, older ones "pm".
  return TIME.format(Date.parse(iso)).toLowerCase();
}

/** "Sun, 20 Dec" */
export function formatDay(day: string): string {
  return DATE.format(istMidnight(day));
}

/** Roorkee times, with dates for multi-day events or when showing a shared event. */
export function formatEventTime(event: Schedule, includeDate = false): string {
  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  const startDay = istDay(start);
  const endDay = istDay(end);
  // A late-night event that ends by 5 am the next day still reads as one evening.
  const lateNight = endDay === nextDay(startDay) && end - istMidnight(endDay) <= LATE_NIGHT_MS;
  if (startDay === endDay || (lateNight && !includeDate)) {
    const date = includeDate ? `${formatDay(startDay)}, ` : '';
    return `${date}${formatTime(event.start)} – ${formatTime(event.end)}`;
  }
  return `${formatDay(startDay)}, ${formatTime(event.start)} – ${formatDay(endDay)}, ${formatTime(event.end)}`;
}

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})$/;

/** Whether a value is a date and time that exists, with its offset, like "2026-12-20T18:00+05:30". */
export function isRealDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_TIME.exec(value);
  if (!match || Number.isNaN(Date.parse(value))) return false;
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = match
    .slice(1, 7)
    .map((part) => Number(part ?? 0));
  // Date.UTC quietly turns 30 February into 2 March, so check nothing moved.
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute
  );
}

export function isHttpsLink(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

const KNOWN_PROPERTIES = new Set(['id', 'title', 'place', 'start', 'end', 'url']);
const EVENT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Checks parsed events.json and returns one message per problem.
 * An empty list means the data is fine.
 */
export function checkEvents(data: unknown, placeIds: ReadonlySet<string>): string[] {
  if (!Array.isArray(data)) return ['The file must be a list of events. Use [] for no events.'];
  const errors: string[] = [];
  const seenIds = new Map<string, number>();
  const seen = new Map<string, number>();
  data.forEach((item: unknown, index: number) => {
    const where = `Event ${index + 1}`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      errors.push(`${where}: must be an object with an id, title, place, start and end.`);
      return;
    }
    const event = item as Record<string, unknown>;
    const before = errors.length;
    for (const key of Object.keys(event)) {
      if (!KNOWN_PROPERTIES.has(key)) errors.push(`${where}: unknown property "${key}".`);
    }
    if (typeof event.id !== 'string' || !EVENT_ID.test(event.id)) {
      errors.push(`${where}: "id" must contain lowercase letters or digits, with optional hyphens between groups.`);
    } else {
      const previous = seenIds.get(event.id);
      if (previous !== undefined) errors.push(`${where}: duplicate id "${event.id}" from Event ${previous}.`);
      else seenIds.set(event.id, index + 1);
    }
    if (typeof event.title !== 'string' || event.title.trim() === '') {
      errors.push(`${where}: "title" is missing.`);
    }
    if (typeof event.place !== 'string' || !placeIds.has(event.place)) {
      errors.push(`${where}: "place" must be the id of a place in data/places.geojson.`);
    }
    for (const key of ['start', 'end']) {
      if (!isRealDateTime(event[key])) {
        errors.push(`${where}: "${key}" must be a real date and time with its offset, like "2026-12-20T18:00+05:30".`);
      }
    }
    if (isRealDateTime(event.start) && isRealDateTime(event.end) && Date.parse(event.end) <= Date.parse(event.start)) {
      errors.push(`${where}: "end" must be after "start".`);
    }
    if (event.url !== undefined && !isHttpsLink(event.url)) {
      errors.push(`${where}: "url" must be a link that starts with https://.`);
    }
    if (errors.length !== before) return;
    const { title, place, start } = item as CampusEvent;
    const key = JSON.stringify([title.trim(), place, Date.parse(start)]);
    const previous = seen.get(key);
    if (previous) errors.push(`${where}: duplicate of Event ${previous} (same title, place and start).`);
    else seen.set(key, index + 1);
  });
  return errors;
}

/** The day to preview from a "?date=2026-12-20" query string, or null to show today. */
export function previewDayFrom(search: string): string | null {
  const day = new URLSearchParams(search).get('date');
  if (day === null || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return isRealDateTime(`${day}T00:00+05:30`) ? day : null;
}
