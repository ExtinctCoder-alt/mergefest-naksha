// The list of events in a place's popup.
import { eventCalendar } from './calendar.ts';
import { eventShareUrl } from './event-link.ts';
import { venueClosedNote, type Closure } from './closures.ts';
import { formatEventTime, isOnNow, type CampusEvent } from './events.ts';
import { createLinkControl } from './share-place.ts';

/** Lists events under a heading. `now` is null when previewing another day, so nothing is marked "On now". */
export function eventList(
  events: CampusEvent[],
  heading: string,
  now: number | null,
  venue: string,
  placeUrl: string,
  includeDate = false,
  closures: readonly Closure[] = [],
): HTMLElement {
  const section = document.createElement('section');
  section.className = 'place-events';

  const title = document.createElement('h3');
  title.textContent = heading;

  const list = document.createElement('ul');
  for (const event of events) {
    const item = document.createElement('li');

    const time = document.createElement('span');
    time.className = 'place-event-time';
    time.textContent = formatEventTime(event, includeDate);
    item.append(time, ' ');

    if (event.url) {
      const link = document.createElement('a');
      link.href = event.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = event.title;
      item.append(link);
    } else {
      item.append(event.title);
    }

    if (now !== null && isOnNow(event, now)) {
      const badge = document.createElement('span');
      badge.className = 'place-event-now';
      badge.textContent = 'On now';
      item.append(' ', badge);
    }

    const closedNote = venueClosedNote(event, closures);
    if (closedNote) {
      const note = document.createElement('p');
      note.className = 'event-venue-closed';
      note.textContent = closedNote;
      item.append(note);
    }

    const calendar = document.createElement('button');
    calendar.type = 'button';
    calendar.className = 'place-event-calendar';
    calendar.textContent = 'Add to calendar';
    calendar.setAttribute('aria-label', 'Add to calendar: ' + event.title);
    calendar.addEventListener('click', () => {
      const file = eventCalendar(event, venue, placeUrl, new Date());
      const download = document.createElement('a');
      download.href = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }));
      download.download = event.place + '-' + event.start.slice(0, 10) + '.ics';
      download.click();
      setTimeout(() => URL.revokeObjectURL(download.href), 1000);
    });
    const actions = document.createElement('div');
    actions.className = 'place-event-actions';
    actions.append(calendar, createLinkControl({
      buttonText: 'Copy event link',
      buttonLabel: 'Copy event link: ' + event.title,
      title: event.title,
      url: () => eventShareUrl(location, event.id),
      copyOnly: true,
    }));
    item.append(actions);
    list.append(item);
  }

  section.append(title, list);
  return section;
}
