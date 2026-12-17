import type { Place } from './places.ts';
import { findPlaces, normalizePlaceQuery } from './search.ts';

export function setUpPlaceSearch(
  input: HTMLInputElement,
  list: HTMLUListElement,
  status: HTMLParagraphElement,
  places: readonly Place[],
  onChoose: (place: Place) => void,
): void {
  let matches: Place[] = [];
  let activeIndex = -1;

  function closeResults(): void {
    matches = [];
    activeIndex = -1;
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    status.textContent = '';
  }

  function choose(place: Place): void {
    input.value = place.properties.name;
    closeResults();
    onChoose(place);
  }

  function showResults(): void {
    closeResults();
    matches = findPlaces(places, input.value);
    if (matches.length === 0) {
      if (normalizePlaceQuery(input.value)) status.textContent = 'No matching places.';
      return;
    }

    for (const place of matches) {
      const option = document.createElement('li');
      option.id = `place-result-${place.properties.id}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = place.properties.name;
      option.addEventListener('click', () => choose(place));
      list.append(option);
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  // Keep focus on the combobox while a pointer selects a result.
  list.addEventListener('mousedown', (event) => event.preventDefault());
  input.addEventListener('input', showResults);
  input.addEventListener('blur', closeResults);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;

    if (event.key === 'Escape' && (!list.hidden || status.textContent)) {
      event.preventDefault();
      closeResults();
      return;
    }
    if (event.key === 'Enter' && !list.hidden) {
      const place = matches[Math.max(0, activeIndex)];
      if (place) {
        event.preventDefault();
        choose(place);
      }
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (list.hidden) showResults();
    if (matches.length === 0) return;

    event.preventDefault();
    list.children[activeIndex]?.setAttribute('aria-selected', 'false');
    if (event.key === 'ArrowDown') {
      activeIndex = (activeIndex + 1) % matches.length;
    } else {
      activeIndex = (Math.max(activeIndex, 0) + matches.length - 1) % matches.length;
    }
    const option = list.children[activeIndex]!;
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  });
}
