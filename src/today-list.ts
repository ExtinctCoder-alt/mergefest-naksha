// The "What's on" button and its list of the day's events.
import { eventsOnDay, eventsToShow, nextChange, type CampusEvent } from './events.ts';
import { eventRows, eventsHeading } from './events-today.ts';
import type { Place } from './places.ts';

/** Keeps the button and list up to date. The button is hidden when nothing is on. */
export function setUpTodayList(
  button: HTMLButtonElement,
  dialog: HTMLDialogElement,
  events: CampusEvent[],
  places: Place[],
  previewDay: string | null,
  onChoose: (place: Place) => void,
): void {
  const title = document.createElement('h2');
  title.id = 'today-list-title';
  title.tabIndex = -1;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'place-list-close';
  close.textContent = 'Close';
  close.addEventListener('click', () => dialog.close());

  const header = document.createElement('div');
  header.className = 'place-list-header';
  header.append(title, close);

  const list = document.createElement('ul');
  list.setAttribute('role', 'list');
  const body = document.createElement('div');
  body.className = 'place-list-body';
  body.append(list);

  dialog.setAttribute('aria-labelledby', title.id);
  dialog.append(header, body);
  button.addEventListener('click', () => {
    dialog.showModal();
    body.scrollTop = 0;
    title.focus();
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  function refresh(): void {
    const now = Date.now();
    const shown = previewDay ? eventsOnDay(events, previewDay) : eventsToShow(events, now);
    // Rebuilding the list drops focus, so remember which row had it.
    const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;

    title.textContent = eventsHeading(previewDay);
    button.textContent = `What's on (${shown.length})`;
    list.replaceChildren(
      ...eventRows(shown, places, previewDay ? null : now).map((row) => {
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.dataset.key = `${row.placeId} ${row.time} ${row.title}`;
        choose.disabled = !row.placeName;
        const name = document.createElement('strong');
        name.textContent = row.title;
        // The place name is the part that gives way when the line is too long.
        const time = document.createElement('span');
        time.className = 'place-event-time';
        time.textContent = row.time;
        const place = document.createElement('span');
        place.className = 'today-row-place';
        place.textContent = row.placeName ? `· ${row.placeName}` : '';
        const details = document.createElement('span');
        details.className = 'today-row-details';
        details.append(time, place);
        choose.title = `${row.title}, ${row.time}${row.placeName ? `, ${row.placeName}` : ''}`;
        choose.append(name, details);
        if (row.onNow) {
          const badge = document.createElement('span');
          badge.className = 'place-event-now';
          badge.textContent = 'On now';
          choose.append(badge);
        }
        choose.addEventListener('click', () => {
          dialog.close();
          onChoose(places.find((place) => place.properties.id === row.placeId)!);
        });
        const item = document.createElement('li');
        item.append(choose);
        return item;
      }),
    );

    button.hidden = shown.length === 0;
    if (dialog.open && button.hidden) dialog.close();
    else if (focused) ([...list.querySelectorAll('button')].find((b) => b.dataset.key === focused) ?? title).focus();

    clearTimeout(timer);
    // A preview shows a whole day, so it never changes.
    if (!previewDay) timer = setTimeout(refresh, nextChange(events, now) - now);
  }

  refresh();
  // Timers are paused while a laptop sleeps, so check again when the page comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
}