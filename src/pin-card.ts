import { formatDigipin } from './digipin.ts';
import { describeNearestPlace, formatCoordinates, PIN_NAME_LENGTH, type DroppedPin } from './dropped-pin.ts';
import { nameForm } from './named-lists.ts';
import type { Place } from './places.ts';

/** What a dropped pin's card says, in its popup on the map or above the list of places. */
export function pinCardContent(
  pin: DroppedPin,
  places: readonly Place[],
  linkControl: HTMLElement,
  { onRename, onRemove, onResize }: { onRename: (name: string) => void; onRemove: () => void; onResize?: () => void },
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
): HTMLElement {
  const content = document.createElement('div');
  content.className = 'place dropped-pin-card';
  content.tabIndex = -1;
  const title = document.createElement('h2');
  title.dir = 'auto';
  title.textContent = pin.name ?? 'Dropped pin';
  content.append(title);
  const nearest = describeNearestPlace(places, pin.point, getPlaceName);
  if (nearest) {
    const line = document.createElement('p');
    line.className = 'dropped-pin-nearest';
    line.textContent = nearest;
    content.append(line);
  }
  const facts = document.createElement('dl');
  facts.className = 'dropped-pin-facts';
  for (const [term, value] of [
    ['DIGIPIN', formatDigipin(pin.code)],
    ['Coordinates', formatCoordinates(pin.point)],
  ] as const) {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = value;
    facts.append(dt, dd);
  }
  content.append(facts);
  const actions = document.createElement('div');
  actions.className = 'dropped-pin-actions';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'place-share-button';
  remove.textContent = 'Remove pin';
  remove.addEventListener('click', onRemove);
  const rename = document.createElement('button');
  rename.type = 'button';
  rename.className = 'place-share-button';
  rename.textContent = pin.name ? 'Change name' : 'Add a name';
  rename.addEventListener('click', () => {
    const close = () => {
      form.remove();
      actions.hidden = false;
      onResize?.();
      rename.focus();
    };
    const form = nameForm(pin.name ?? '', (name) => {
      onRename(name);
      return undefined;
    }, close, { label: 'Pin name (optional)', save: 'Save name' });
    form.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      // Escape anywhere else on the card removes the pin.
      event.preventDefault();
      event.stopPropagation();
      close();
    });
    const input = form.querySelector('input')!;
    input.maxLength = PIN_NAME_LENGTH;
    input.dir = 'auto';
    input.autocomplete = 'off';
    actions.after(form);
    actions.hidden = true;
    onResize?.();
    input.focus();
    input.select();
  });
  actions.append(linkControl, rename, remove);
  content.append(actions);
  return content;
}
