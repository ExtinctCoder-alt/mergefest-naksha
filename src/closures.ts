// Places that are closed for a limited time: see data/closures.json.
import { byTime, formatDay, formatEventTime, formatTime, isHttpsLink, isRealDateTime, istDay, type CampusEvent } from './events.ts';
import type { Place } from './places.ts';

/** A closure has the same dates as an event, plus the reason it is closed. */
export interface Closure extends CampusEvent {
  reason: string;
}

const KNOWN_PROPERTIES = new Set(['title', 'place', 'start', 'end', 'reason', 'url']);

/**
 * Checks parsed closures.json and returns one message per problem.
 * An empty list means the data is fine.
 */
export function checkClosures(data: unknown, placeIds: ReadonlySet<string>): string[] {
  if (!Array.isArray(data)) return ['The file must be a list of closures. Use [] for no closures.'];
  const errors: string[] = [];
  data.forEach((item: unknown, index: number) => {
    const where = `Closure ${index + 1}`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      errors.push(`${where}: must be an object with a title, place, start, end and reason.`);
      return;
    }
    const closure = item as Record<string, unknown>;
    for (const key of Object.keys(closure)) {
      if (!KNOWN_PROPERTIES.has(key)) errors.push(`${where}: unknown property "${key}".`);
    }
    for (const key of ['title', 'reason']) {
      const value = closure[key];
      if (typeof value !== 'string' || value.trim() === '') errors.push(`${where}: "${key}" is missing.`);
    }
    if (typeof closure.place !== 'string' || !placeIds.has(closure.place)) {
      errors.push(`${where}: "place" must be the id of a place in data/places.geojson.`);
    }
    for (const key of ['start', 'end']) {
      if (!isRealDateTime(closure[key])) {
        errors.push(`${where}: "${key}" must be a real date and time with its offset, like "2026-12-20T18:00+05:30".`);
      }
    }
    if (isRealDateTime(closure.start) && isRealDateTime(closure.end) && Date.parse(closure.end) <= Date.parse(closure.start)) {
      errors.push(`${where}: "end" must be after "start".`);
    }
    if (closure.url !== undefined && !isHttpsLink(closure.url)) {
      errors.push(`${where}: "url" must be a link that starts with https://.`);
    }
  });
  return errors;
}

/** "6:00 pm" on the day shown, or "Mon, 21 Dec, 6:00 pm" on another day. */
function timeOnDay(iso: string, day: string): string {
  return istDay(Date.parse(iso)) === day ? formatTime(iso) : `${formatDay(istDay(Date.parse(iso)))}, ${formatTime(iso)}`;
}

/** "Closed until 6:00 pm", "Closed from 6:00 pm" before it starts, or the whole time when previewing another day (`now` null). */
export function closedNote(closure: Closure, now: number | null): string {
  if (now === null) return `Closed ${formatEventTime(closure)}`;
  const today = istDay(now);
  return Date.parse(closure.start) > now ? `Closed from ${timeOnDay(closure.start, today)}` : `Closed until ${timeOnDay(closure.end, today)}`;
}

/** The heading of the list, which says which day it shows. */
export function closedHeading(previewDay: string | null): string {
  return previewDay ? `Closed ${formatDay(previewDay)}` : 'Closed today';
}

/** One row for each closure, for the same list the events use. The reason is in the place's popup. */
export function closureRows(
  closures: Closure[],
  places: Place[],
  now: number | null,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
) {
  const names = new Map(places.map((place) => [place.properties.id, getPlaceName(place)]));
  return closures.map((closure) => ({
    title: closure.title,
    url: closure.url,
    time: closedNote(closure, now),
    placeId: closure.place,
    placeName: names.get(closure.place),
    onNow: false,
  }));
}

/** Whether one of these closures is on at this time, so the place is closed. */
export function isClosedAt(closures: Closure[], now: number): boolean {
  return closures.some((closure) => Date.parse(closure.start) <= now && now < Date.parse(closure.end));
}

/** A time when an event's venue is closed. Closures that overlap or follow on from each other are one. */
export interface VenueClosure {
  start: string;
  end: string;
  closures: Closure[];
}

/** When an event's venue is closed during the event, in order. A closure that only touches it doesn't count. */
export function closedDuring(event: CampusEvent, closures: readonly Closure[]): VenueClosure[] {
  const found: VenueClosure[] = [];
  for (const closure of closures.filter((item) => item.place === event.place).sort(byTime)) {
    const last = found.at(-1);
    if (last && Date.parse(closure.start) <= Date.parse(last.end)) {
      if (Date.parse(closure.end) > Date.parse(last.end)) last.end = closure.end;
      last.closures.push(closure);
    } else {
      found.push({ start: closure.start, end: closure.end, closures: [closure] });
    }
  }
  return found.filter(({ start, end }) =>
    Date.parse(start) < Date.parse(event.end) && Date.parse(end) > Date.parse(event.start));
}

/** "Venue closed until 8:00 pm. Check with the organisers.", or which part of the event is affected. */
export function venueClosedNote(event: CampusEvent, closures: readonly Closure[]): string | undefined {
  const during = closedDuring(event, closures);
  const [first] = during;
  if (!first) return undefined;
  const eventStart = Date.parse(event.start);
  const eventEnd = Date.parse(event.end);
  if (Date.parse(first.start) <= eventStart && Date.parse(first.end) >= eventEnd) {
    return `Venue closed until ${timeOnDay(first.end, istDay(eventStart))}. Check with the organisers.`;
  }
  // A time alone could be on more than one day of a longer event.
  const includeDate = eventEnd - eventStart > 24 * 60 * 60 * 1000;
  const parts = during.map(({ start, end }) => formatEventTime({
    ...event,
    start: Date.parse(start) > eventStart ? start : event.start,
    end: Date.parse(end) < eventEnd ? end : event.end,
  }, includeDate));
  return `Venue closed for part of this event: ${parts.join(' and ')}. Check with the organisers.`;
}

/** One warning for each event with a closed venue, for `npm run check-data`. */
export function venueClosedWarnings(events: readonly CampusEvent[], closures: readonly Closure[]): string[] {
  return events.flatMap((event) => {
    const during = closedDuring(event, closures).flatMap((time) => time.closures)
      // Joined closures can include one that is over before the event.
      .filter((closure) => closedDuring(event, [closure]).length);
    if (!during.length) return [];
    const names = during.map((closure) => `"${closure.title}" (${formatEventTime(closure, true)})`).join(' and ');
    return `Event "${event.title}" (${formatEventTime(event, true)}) is at ${event.place} during the closure ${names}.`;
  });
}

/** What the list of closures says: see `ListText` in today-list.ts. */
export const closedText = { label: 'Closed', heading: closedHeading, rows: closureRows };
