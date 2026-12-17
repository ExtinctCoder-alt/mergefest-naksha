// The list of events in a place's popup.
import { formatEventTime, isOnNow, type CampusEvent } from './events.ts';

/** Lists events under a heading. `now` is null when previewing another day, so nothing is marked "On now". */
export function eventList(events: CampusEvent[], heading: string, now: number | null): HTMLElement {
  const section = document.createElement('section');
  section.className = 'place-events';

  const title = document.createElement('h3');
  title.textContent = heading;

  const list = document.createElement('ul');
  for (const event of events) {
    const item = document.createElement('li');

    const time = document.createElement('span');
    time.className = 'place-event-time';
    time.textContent = formatEventTime(event);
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

    list.append(item);
  }

  section.append(title, list);
  return section;
}
