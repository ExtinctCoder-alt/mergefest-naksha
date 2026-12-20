import { formatDay, formatEventTime, isOnNow, type CampusEvent } from './events.ts';
import type { Place } from './places.ts';

export interface EventRow {
  title: string;
  url?: string;
  time: string; // "6:00 pm – 8:00 pm"
  placeId: string;
  placeName: string | undefined; // undefined if the place is no longer on the map
  onNow: boolean;
}

/**
 * One row for each event, in the order given. `now` is null when previewing another day,
 * so nothing is marked "On now".
 */
export function eventRows(events: CampusEvent[], places: Place[], now: number | null): EventRow[] {
  const names = new Map(places.map((place) => [place.properties.id, place.properties.name]));
  return events.map((event) => ({
    title: event.title,
    url: event.url,
    time: formatEventTime(event),
    placeId: event.place,
    placeName: names.get(event.place),
    onNow: now !== null && isOnNow(event, now),
  }));
}

/** The heading of the list, which says which day it shows. */
export function eventsHeading(previewDay: string | null): string {
  return previewDay ? `What's on ${formatDay(previewDay)}` : "What's on today";
}
