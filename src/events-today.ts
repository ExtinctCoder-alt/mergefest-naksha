import { venueClosedNote, type Closure } from './closures.ts';
import { formatDay, formatEventTime, isOnNow, type CampusEvent } from './events.ts';
import type { Place } from './places.ts';

export interface EventRow {
  title: string;
  url?: string;
  time: string; // "6:00 pm – 8:00 pm"
  placeId?: string;
  choose?: () => void;
  placeName: string | undefined; // undefined if the place is no longer on the map
  onNow: boolean;
  note?: string; // "Venue closed until 8:00 pm. Check with the organisers."
}

/**
 * One row for each event, in the order given. `now` is null when previewing another day,
 * so nothing is marked "On now".
 */
export function eventRows(
  events: CampusEvent[],
  places: Place[],
  now: number | null,
  closures: readonly Closure[] = [],
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
): EventRow[] {
  const names = new Map(places.map((place) => [place.properties.id, getPlaceName(place)]));
  return events.map((event) => ({
    title: event.title,
    url: event.url,
    time: formatEventTime(event),
    placeId: event.place,
    placeName: names.get(event.place),
    onNow: now !== null && isOnNow(event, now),
    note: venueClosedNote(event, closures),
  }));
}

/** The heading of the list, which says which day it shows. */
export function eventsHeading(previewDay: string | null): string {
  return previewDay ? `What's on ${formatDay(previewDay)}` : "What's on today";
}

/** What the list of events says: see `ListText` in today-list.ts. */
export function eventListText(closures: readonly Closure[]) {
  return {
    label: 'Browse events',
    heading: eventsHeading,
    rows: (events: CampusEvent[], places: Place[], now: number | null, getPlaceName?: (place: Place) => string) =>
      eventRows(events, places, now, closures, getPlaceName),
  };
}
