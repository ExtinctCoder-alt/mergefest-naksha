import { campusSegmentParts, distanceToCampusBoundary, type LngLat } from './campus.ts';
import { byTime, formatDay, formatEventTime, formatTime, isHttpsLink, isRealDateTime, istDay, istMidnight, type CampusEvent } from './events.ts';
import type { Place } from './places.ts';

type Notice = Omit<CampusEvent, 'id' | 'place'> & { reason: string };
export type RoadClosure = Notice & { line: LngLat[]; place?: never };
export type Closure = RoadClosure | (Notice & { place: string; line?: never });

const KNOWN_PROPERTIES = new Set(['title', 'place', 'line', 'start', 'end', 'reason', 'url']);

// Allow one millimetre of rounding error for points exactly on the boundary.
const boundaryTolerance = 0.001;

function checkLine(line: unknown): string | undefined {
  if (!Array.isArray(line) || line.length < 2) return 'expected at least two points';
  let previous: LngLat | undefined;
  for (const [i, point] of line.entries()) {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)
      || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) {
      return `point ${i + 1} must be a [longitude, latitude] pair`;
    }
    const current: LngLat = [point[0], point[1]];
    if (distanceToCampusBoundary(current) > boundaryTolerance) return `point ${i + 1} is outside campus`;
    if (previous) {
      if (previous[0] === current[0] && previous[1] === current[1]) return `point ${i + 1} repeats the previous point`;
      for (const { midpoint } of campusSegmentParts(previous, current)) {
        if (distanceToCampusBoundary(midpoint) > boundaryTolerance) return `segment ${i} leaves campus`;
      }
    }
    previous = current;
  }
}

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
      errors.push(`${where}: must be an object with a title, place or line, start, end and reason.`);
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
    if (Object.hasOwn(closure, 'place') === Object.hasOwn(closure, 'line')) {
      errors.push(`${where}: specify exactly one of "place" or "line".`);
    } else if ('line' in closure) {
      const error = checkLine(closure.line);
      if (error) errors.push(`${where}: "line" ${error}.`);
    } else if (typeof closure.place !== 'string' || !placeIds.has(closure.place)) {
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

/** Unlike an evening event, a closure after midnight affects both days. */
export function closuresOnDay(closures: Closure[], day: string): Closure[] {
  const start = istMidnight(day);
  return closures.filter(c => Date.parse(c.start) < start + 86_400_000 && Date.parse(c.end) > start).sort(byTime);
}

export function closureRows(
  closures: Closure[],
  places: Place[],
  now: number | null,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  openRoad?: (road: RoadClosure) => void,
) {
  const names = new Map(places.map((place) => [place.properties.id, getPlaceName(place)]));
  return closures.map((closure) => ({
    title: closure.title,
    url: closure.url,
    time: closedNote(closure, now),
    placeId: closure.place,
    placeName: closure.line ? closure.reason : names.get(closure.place),
    choose: closure.line && openRoad ? () => openRoad(closure) : undefined,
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
export const closedText = { label: 'Closed', heading: closedHeading, rows: closureRows, onDay: closuresOnDay };
