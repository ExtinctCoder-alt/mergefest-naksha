import { findRooms, roomQuery, type RoomMatch } from './rooms.ts';
import { CATEGORIES } from './categories.ts';
import type { Place } from './places.ts';
import type { PlaceStatus } from './place-status.ts';
import { parseMapSearch, unlistedResults, type MapResult } from './map-search.ts';
import { formatEventTime, type CampusEvent } from './events.ts';
import { findByMapName, findBuildings, findEvents, findPlaces, normalizePlaceQuery } from './search.ts';
import { buildingRows, type MappedBuilding } from './buildings.ts';
import { formatDigipin, parseDigipin } from './digipin.ts';
import { canShowAll, showAllLabel } from './search-results.ts';

const EVENT_ROW = 'event-result-';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface BuildingSearch {
  load: () => Promise<MappedBuilding[]>;
  choose: (building: MappedBuilding) => void;
}

/** One row in the results: a place, an event, a mapped feature, a spot typed as a DIGIPIN, or "Show all". */
type Choice = { id: string; label: string; detail: string; choose: () => void; showAll?: boolean; group?: string; end?: number; status?: () => PlaceStatus | undefined };

/** For the map: show every match at once, and hear when that should stop. */
export interface ShowAllOnMap {
  /** False while the map can't show them, e.g. when only the list of places is on screen. */
  available(): boolean;
  show(places: Place[], query: string): void;
  /** A new search, a chosen place or Clear: the map goes back to normal. */
  reset(): void;
}

export function setUpPlaceSearch(
  input: HTMLInputElement,
  clearButton: HTMLButtonElement,
  list: HTMLUListElement,
  status: HTMLParagraphElement,
  places: readonly Place[],
  onChoose: (place: Place) => void,
  onChooseDigipin?: (code: string) => void,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  showAllOnMap?: ShowAllOnMap,
  isPlaceVisible?: (place: Place) => boolean,
  buildings?: BuildingSearch,
  rooms?: { load: () => Promise<RoomMatch[]>; choose: (room: RoomMatch) => void },
  mapSearch?: { load: () => Promise<unknown>; choose: (row: MapResult) => void },
  events?: { all: readonly CampusEvent[]; choose: (event: CampusEvent) => void },
  getStatus?: (place: Place) => PlaceStatus | undefined,
): { refresh: () => void } {
  let matches: Choice[] = [];
  let index: MappedBuilding[] | undefined;
  let loading = false;
  let mapIndex: MapResult[] | undefined;
  let loadingMap = false;
  let roomIndex: RoomMatch[] | undefined;
  let loadingRooms = false;
  let roomLoadFailed = false;
  let options: HTMLElement[] = [];
  let activeIndex = -1;
  let eventTimer: ReturnType<typeof setTimeout> | undefined;
  let statusTimer: ReturnType<typeof setInterval> | undefined;

  function syncClearButton(): void {
    clearButton.hidden = input.value.length === 0;
  }

  // An active search with no matches still has a status message.
  function searchIsActive(): boolean {
    return !list.hidden || !!status.textContent;
  }

  function closeResults(): void {
    clearTimeout(eventTimer);
    clearInterval(statusTimer);
    matches = [];
    options = [];
    activeIndex = -1;
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    status.textContent = '';
  }

  function clear(): void {
    input.value = '';
    syncClearButton();
    closeResults();
    showAllOnMap?.reset();
    input.focus();
  }

  function choose(match: Choice): void {
    if (match.showAll) return match.choose();
    input.value = match.label;
    syncClearButton();
    closeResults();
    showAllOnMap?.reset();
    match.choose();
  }

  function chooseAll(found: Place[]): void {
    const query = input.value;
    closeResults();
    showAllOnMap!.show(found, query);
  }

  function eventChoices(allowTypos: boolean, keep?: string): Choice[] {
    if (!events) return [];
    return findEvents(events.all, input.value, Date.now(), { allowTypos, keepId: keep?.replace(EVENT_ROW, '') })
      .map((event) => {
        const venue = places.find((place) => place.properties.id === event.place);
        return {
          id: EVENT_ROW + event.id,
          label: event.title,
          detail: [formatEventTime(event, true), ...(venue ? [getPlaceName(venue)] : [])].join(' · '),
          group: 'Events',
          end: Date.parse(event.end),
          choose: () => events.choose(event),
        };
      });
  }

  /** Redraws when the next event in the results ends. */
  function watchEventEnds(): void {
    const now = Date.now();
    const ends = matches.flatMap(({ end }) => (end && end > now ? [end - now] : []));
    // A timer can't wait for more than 24 days, so look again after one.
    if (ends.length) eventTimer = setTimeout(refreshMatches, Math.min(...ends, DAY_MS));
  }

  /** Redraws when a place in the results opens or closes. */
  function watchStatuses(shown: (string | undefined)[]): void {
    if (shown.every((text) => text === undefined)) return;
    statusTimer = setInterval(() => {
      if (matches.some((match, i) => match.status?.()?.text !== shown[i])) refreshMatches();
    }, 15_000);
  }

  function choices(keep?: string): Choice[] {
    const code = onChooseDigipin ? parseDigipin(input.value) : undefined;
    const digipin: Choice[] = code
      ? [{ id: 'place-result-digipin', label: formatDigipin(code), detail: 'DIGIPIN', choose: () => onChooseDigipin!(code) }]
      : [];
    const pool = isPlaceVisible ? places.filter(isPlaceVisible) : places;
    const found = findPlaces(pool, input.value);
    const features = findByMapName(mapIndex ?? [], input.value);
    const mapped = findBuildings(index ?? [], places, input.value);
    const showAll: Choice[] = showAllOnMap?.available() && canShowAll(found)
      ? [{ id: 'place-result-show-all', label: showAllLabel(found.length), detail: '', choose: () => chooseAll(found), showAll: true }]
      : [];
    return [
      ...showAll,
      ...digipin,
      ...found.map((place) => ({
        id: `place-result-${place.properties.id}`,
        label: getPlaceName(place),
        detail: CATEGORIES[place.properties.category].label,
        choose: () => onChoose(place),
        status: getStatus && (() => getStatus(place)),
      })),
      ...findRooms(roomIndex ?? [], input.value).map(room => ({
        id: `room-result-${room.building}-${room.id}`,
        label: room.label,
        detail: `${room.name} · ${room.floorLabel}`,
        choose: () => rooms!.choose(room),
      })),
      // An event a typo away is only a guess, so leave it out when a place matches.
      ...eventChoices(found.length === 0, keep),
      ...buildingRows(mapped).map(({ building, detail }) => ({
        id: `building-result-${building.osm.replace('/', '-')}`,
        label: building.name,
        detail,
        group: 'Other mapped buildings',
        choose: () => buildings!.choose(building),
      })),
      ...features.map(row => {
        const peers = features.filter(other => other.kind === row.kind && other.name === row.name);
        return {
          id: `map-result-${row.osm.replace('/', '-')}`,
          label: row.name,
          detail: peers.length === 1 ? row.kind : `${row.kind} ${peers.indexOf(row) + 1} of ${peers.length}`,
          group: 'Roads, paths and landmarks',
          choose: () => mapSearch!.choose(row),
        };
      }),
    ];
  }

  // Optional indexes can arrive after a user has highlighted a result.
  function refreshMatches(): void {
    if (list.hidden && !status.textContent) return;
    const active = matches[activeIndex]?.id;
    const scroll = list.scrollTop;
    showResults(false, active);
    const next = matches.findIndex(match => match.id === active);
    if (next >= 0) activate(next);
    list.scrollTop = scroll;
  }

  async function loadBuildingIndex(): Promise<void> {
    if (!buildings || index || loading) return;
    loading = true;
    try {
      index = await buildings.load();
    } catch {
      // Retry on the next focus or search.
    }
    loading = false;
    // A failure adds no rows, so leave any results on screen alone.
    if (index || matches.length === 0) refreshMatches();
  }

  function showResults(loadIndexes = false, keep?: string): void {
    if (loadIndexes && normalizePlaceQuery(input.value)) void loadBuildingIndex();
    if (loadIndexes && mapSearch && !mapIndex && !loadingMap && normalizePlaceQuery(input.value)) {
      loadingMap = true;
      void mapSearch.load().then(data => {
        mapIndex = unlistedResults(parseMapSearch(data), places);
      }).catch(() => {
        // Older cached maps may have no index. Retry on the next query.
      }).finally(() => {
        loadingMap = false;
        refreshMatches();
      });
    }
    if (loadIndexes && rooms && !roomIndex && !loadingRooms && roomQuery(input.value)) {
      loadingRooms = true;
      roomLoadFailed = false;
      void rooms.load().then(index => {
        roomIndex = index;
      }).catch(() => {
        // A failed request says nothing about which rooms exist. Retry on the next search.
        roomLoadFailed = true;
      }).finally(() => {
        loadingRooms = false;
        if (roomQuery(input.value)) refreshMatches();
      });
    }
    syncClearButton();
    closeResults();
    matches = choices(keep);
    watchEventEnds();
    if (matches.length === 0) {
      if (normalizePlaceQuery(input.value)) {
        if (loadingRooms && roomQuery(input.value)) status.textContent = 'Searching rooms…';
        else if (roomLoadFailed && roomQuery(input.value)) status.textContent = 'Room search unavailable. Please try again.';
        else if (loadingMap) status.textContent = 'Searching the map...';
        else status.textContent = loading ? 'Searching mapped buildings…' : 'No matching places.';
      }
      return;
    }

    const count = matches.filter((match) => !match.showAll).length;
    status.textContent = count === 1 ? '1 match' : `${count} matches`;
    let group: HTMLElement | undefined;
    let currentGroup: string | undefined;
    const shownStatuses: (string | undefined)[] = [];
    for (const match of matches) {
      const current = match.status?.();
      shownStatuses.push(current?.text);
      if (match.group && match.group !== currentGroup) {
        currentGroup = match.group;
        group = document.createElement('li');
        group.setAttribute('role', 'group');
        const heading = document.createElement('div');
        heading.textContent = match.group;
        heading.setAttribute('aria-hidden', 'true');
        group.setAttribute('aria-label', heading.textContent);
        group.append(heading);
        list.append(group);
      }
      const option = document.createElement(match.group ? 'div' : 'li');
      option.id = match.id;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = match.label;
      if (match.showAll) {
        option.className = 'place-result-show-all';
      } else {
        const detail = document.createElement('span');
        detail.textContent = match.detail;
        if (current) {
          detail.textContent += ' · ';
          const open = document.createElement('em');
          open.className = 'place-result-status';
          open.setAttribute('data-state', current.state);
          open.textContent = current.text;
          detail.append(open);
        }
        option.append(detail);
      }
      option.addEventListener('click', () => choose(match));
      options.push(option);
      (group ?? list).append(option);
    }
    watchStatuses(shownStatuses);
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
  }

  syncClearButton();

  input.addEventListener('focus', () => void loadBuildingIndex());

  function activate(index: number): void {
    options[activeIndex]?.setAttribute('aria-selected', 'false');
    activeIndex = index;
    const option = options[index]!;
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  }

  // Keep focus on the combobox while a pointer interacts with results or the clear button.
  list.addEventListener('mousedown', (event) => event.preventDefault());
  clearButton.addEventListener('mousedown', (event) => event.preventDefault());
  clearButton.addEventListener('click', clear);
  input.addEventListener('input', () => {
    showAllOnMap?.reset();
    showResults(true);
  });
  input.addEventListener('blur', closeResults);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;

    if (event.key === 'Escape' && searchIsActive()) {
      event.preventDefault();
      closeResults();
      return;
    }
    if (event.key === 'Enter' && !list.hidden) {
      // Enter without picking a row still opens the first place, as it did
      // before "Show all" was added above it.
      const match = activeIndex >= 0 ? matches[activeIndex] : matches.find((choice) => !choice.showAll);
      if (match) {
        event.preventDefault();
        choose(match);
      }
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (list.hidden) showResults(true);
    if (matches.length === 0) return;

    event.preventDefault();
    if (event.key === 'ArrowDown') {
      activate((activeIndex + 1) % matches.length);
    } else {
      activate((Math.max(activeIndex, 0) + matches.length - 1) % matches.length);
    }
  });

  return { refresh: refreshMatches };
}
