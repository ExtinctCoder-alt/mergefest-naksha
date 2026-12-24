import { hasIndoorRooms, type RoomMatch } from './rooms.ts';
import type {
  ExpressionSpecification,
  GeoJSONSource,
  GeoJSONSourceSpecification,
  LayerSpecification,
  Map as MapLibreMap,
  Marker,
  Popup,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import eventsText from '../data/events.json?raw';
import photosText from '../data/photos.json?raw';
import closuresText from '../data/closures.json?raw';
import holidaysText from '../data/holidays.json?raw';
import placesText from '../data/places.geojson?raw';
// A separate file, not part of the bundle: the landmarks are plain 3D blocks until it arrives.
import landmarkModelsUrl from '../data/landmark-models.json?url';
import retiredPlaceIds from '../data/retired-place-ids.json';
import { buildingLabels, parseBuildings, polygons, type MappedBuilding } from './buildings.ts';
import { BUILDING_USES } from './building-use.ts';
import { buildingControl, initialPitch } from './building-mode.ts';
import { entranceMarkers } from './entrances.ts';
import { basemap, campusTileUrls } from './basemap.ts';
import { CAMPUS_CENTER, distanceMeters, MAP_BOUNDS, type LngLat as Coordinates } from './campus.ts';
import { CATEGORIES, type Category } from './categories.ts';
import { openCategoryFilters, type CategoryFilters } from './category-filters.ts';
import { fetchLandmarkModels, showLandmarkModels } from './landmark-layers.ts';
import { closureNote } from './closure-note.ts';
import { closedText, closureRows, isClosedAt, type Closure, type RoadClosure } from './closures.ts';
import { placeStatus } from './place-status.ts';
import { syncTextDirectory, type DirectoryRow } from './text-directory.ts';
import { locateErrorMessage, OFF_CAMPUS_MESSAGE } from './locate-messages.ts';
import { eventList } from './event-list.ts';
import { eventListText } from './events-today.ts';
import { formatEventHash, resolveEventLink } from './event-link.ts';
import { watchEvents } from './event-watch.ts';
import { isOnNow, formatDay, previewDayFrom, type CampusEvent } from './events.ts';
import { fallbackLabels } from './fallback-labels.ts';
import { formatHolidayNotice, type Holiday } from './holidays.ts';
import { moveMap } from './move-map.ts';
import {
  describeMapPlace,
  describeNearby,
  directionBetween,
  nearestPlace,
  nearbyPlaces,
} from './nearby.ts';

import { pathsInView, type PathDetails } from './path-details.ts';

import {
  formatChosenTimeLabel,
  formatIstInputValue,
  getOpenPlaceIds,
  openNowNoteText,
  parseIstInputValue,
} from './open-now.ts';
import { OpenedPlace } from './opened-place.ts';
import { dateInIst, formatWeeklyHours, parseOpeningHours } from './opening-hours.ts';
import { osmUrl } from './osm.ts';
import { fitPopupWidth, fullPopupShift, popupShift, POPUP_WIDTH } from './popup-placement.ts';
import type { Photo } from './photos.ts';
import { resolvePlaceId } from './place-ids.ts';
import { formatListHash, listLinkProblem, listNoteText, resolveListLink, type SharedList } from './list-link.ts';
import { buildingHash, clearedPlaceUrl, formatPlaceHash, placeShareUrl, resolveBuildingLink, resolveSavedSelection, savedBuildingId, selectedPlaceId } from './place-link.ts';
import { formatRoomHash, resolveRoomLink, roomShareUrl } from './room-link.ts';
import { setUpListPicker } from './named-lists.ts';
import { setUpPlaceList, showPlaceChoices } from './place-list.ts';
import { findNearestDot, type DotCandidate } from './place-hit-testing.ts';
import { buildReportIssueUrl } from './report-issue.ts';
import { createLinkControl, createShareControl } from './share-place.ts';
import { formatDigipin } from './digipin.ts';
import {
  describeNearestPlace,
  formatPinHash,
  lookUpPin,
  pinAt,
  namePin,
  pinFromHash,
  pinShareUrl,
  type DroppedPin,
  type PinLookup,
} from './dropped-pin.ts';
import { pinCardContent } from './pin-card.ts';
import { createLongPress, listenForLongPress, type ScreenPoint } from './long-press.ts';
import { highlightResult, type MapResult } from './map-search.ts';
import type { OverviewControls, OverviewSelection } from './campus-overview.ts';
import { setUpPlaceSearch } from './place-search.ts';
import { unlistedBuildings } from './search.ts';
import { eventInside, isEditableEscapeTarget, resolveGlobalEscape } from './global-escape.ts';
import {
  fitPadding,
  highlightOpacity,
  labelFilter,
  labelSortKey,
  matchBounds,
  searchNoteText,
  splitByFilters,
  type SearchHighlight,
} from './search-results.ts';
import { setUpOffline, type OfflineController, type OfflineStatus } from './offline.ts';
import { setUpPrint } from './print.ts';
import './print.css';
import { setUpTodayList } from './today-list.ts';
import type { MyRooms } from './my-rooms.ts';
import { openNamedPlaceLists, openSavedPlaces, openSavedRooms, setUpSavedPlaces, type SavedBuilding, type SavedPlacesUi } from './saved-places.ts';
import { countByCategory, rankPlaces, type Place, type PlaceCollection } from './places.ts';
import { ResetNorthControl } from './reset-north-control.ts';
import { browserStorage, satelliteSource, savedSatellite, saveSatellite, setSatellite } from './satellite.ts';
import { SolarLighting } from './solar-lighting.ts';
import { previewTimeFrom } from './solar.ts';
import {
  BasemapLoader,
  checkTileAvailability,
  ensurePlaceLayers,
  FALLBACK_STYLE,
  fallbackPlaceNames,
  supportsWebGL2,
  syncMapToolbar,
  watchMapContext,
  type MapToolbar,
} from './map-fallback.ts';
import { linksToSomething, readSavedView, saveView } from './saved-view.ts';
import { SelectionHold } from './selection-hold.ts';
import { displayPlaceName, placeLabelTextField, readLanguage, saveLanguage, type Language } from './i18n.ts';

const photos = JSON.parse(photosText) as Photo[];

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let isDark =
  document.documentElement.dataset.theme === 'dark' ||
  (!document.documentElement.dataset.theme && darkQuery.matches);

const themeToggle = document.querySelector<HTMLButtonElement>('#theme-toggle')!;
const satelliteToggle = document.querySelector<HTMLButtonElement>('#satellite-toggle')!;
let satelliteOn = savedSatellite(browserStorage());

function syncSatelliteUi(): void {
  satelliteToggle.setAttribute('aria-pressed', String(satelliteOn));
  satelliteToggle.textContent = satelliteOn ? '🗺️ Map' : '🛰️ Satellite';
  satelliteToggle.setAttribute('aria-label', satelliteOn ? 'Switch to the map' : 'Switch to satellite photos');
}
syncSatelliteUi();
const categoryFilters = openCategoryFilters(undefined, {
  read: () => new URLSearchParams(window.location.search).get('categories'),
  write(value) {
    const url = new URL(window.location.href);
    url.searchParams.set('categories', value);
    url.search = url.search.replace(/%2C/gi, ',');
    window.history.replaceState(window.history.state, '', url);
  },
});
// Back and Forward can return to an address written before the last change.
window.addEventListener('popstate', () => categoryFilters.syncLink());
let onThemeChange: (() => void) | undefined;

function hasSavedTheme(): boolean {
  try {
    const saved = localStorage.getItem('theme');
    return saved === 'dark' || saved === 'light';
  } catch {
    return false;
  }
}

function syncThemeUi(dark: boolean, persist = false): void {
  isDark = dark;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  themeToggle.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  themeToggle.textContent = dark ? '☀️ Light' : '🌙 Dark';
  if (persist) {
    try {
      localStorage.setItem('theme', dark ? 'dark' : 'light');
    } catch {}
  }
}

syncThemeUi(isDark);
themeToggle.addEventListener('click', () => {
  syncThemeUi(!isDark, true);
  onThemeChange?.();
});
darkQuery.addEventListener('change', (event) => {
  if (hasSavedTheme()) return;
  syncThemeUi(event.matches);
  onThemeChange?.();
});

let currentLang: Language = readLanguage();
const langToggle = document.querySelector<HTMLButtonElement>('#lang-toggle');
let onLanguageChange: (() => void) | undefined;

function syncLanguageUi(lang: Language, persist = false): void {
  currentLang = lang;
  document.documentElement.lang = lang;
  if (langToggle) {
    langToggle.textContent = lang === 'hi' ? 'English' : 'हिन्दी';
    langToggle.setAttribute(
      'aria-label',
      lang === 'hi' ? 'Switch language to English' : 'भाषा हिन्दी में बदलें',
    );
  }
  const subtitle = document.querySelector<HTMLParagraphElement>('#title-panel > p');
  if (subtitle) {
    subtitle.textContent =
      lang === 'hi'
        ? 'आईआईटी रुड़की परिसर मानचित्र · विवरण देखने के लिए बिंदु पर टैप करें'
        : 'IIT Roorkee campus map · tap a dot to see what it is';
  }
  if (persist) saveLanguage(lang);
}

syncLanguageUi(currentLang);
langToggle?.addEventListener('click', () => {
  syncLanguageUi(currentLang === 'en' ? 'hi' : 'en', true);
  savedPlacesUi?.refreshLabels();
  refreshEventLists?.(previewDay);
  for (const [id, { button }] of directoryRows) {
    const place = findPlace(id);
    if (place) button.textContent = displayPlaceName(place, currentLang);
  }
  if (!placeDetails.hidden && fallbackPlace) {
    showPlaceDetails(fallbackPlace);
  }
  if (!fallbackPin.hidden && fallbackDroppedPin) {
    const nearest = fallbackPin.querySelector('.dropped-pin-nearest');
    if (nearest) {
      nearest.textContent =
        describeNearestPlace(places.features, fallbackDroppedPin.point, (p) => displayPlaceName(p, currentLang)) ?? '';
    }
  }
  if (!fallbackPin.hidden && fallbackListButtons.length) {
    for (const { place, button } of fallbackListButtons) {
      button.textContent = displayPlaceName(place, currentLang);
    }
  }
  onLanguageChange?.();
});

const stressModules = import.meta.glob('../data/stress-places.geojson', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const useStress = new URLSearchParams(window.location.search).has('stress');
const stressText = stressModules['../data/stress-places.geojson'];
const rawPlacesText = useStress && stressText ? stressText : placesText;

const places = JSON.parse(rawPlacesText) as PlaceCollection;
const activePlaceIds = new Set(places.features.map((place) => place.properties.id));
const rankedPlaces = rankPlaces(places);
const events = JSON.parse(eventsText) as CampusEvent[];
const closures = JSON.parse(closuresText) as Closure[];
const holidays = JSON.parse(holidaysText) as Holiday[];
// ?date=2026-12-20 previews that day's events instead of today's.
let previewDay = previewDayFrom(location.search);
// Draws what's on again on the map, if there is one.
let redrawMapEvents: (() => void) | undefined;
const redrawEvents = () => {
  redrawMapEvents?.();
  refreshFallbackEvents();
};
const eventWatch = watchEvents(events, previewDay, redrawEvents);
let shownClosures: Closure[] = [];
let openRoad: { road: RoadClosure; close: () => void } | undefined;
let renderRoads: OverviewControls['roads'] | undefined;

function refreshRoads(): void {
  const selected = openRoad?.road;
  const now = effectiveTime().getTime();
  const roads = shownClosures.filter((c): c is RoadClosure =>
    !!c.line && ((previewDay !== null && !chosenTime) || c === selected || isOnNow(c, now)));
  renderRoads?.(roads, selected);
}

const resolveSavedId = (id: string) => resolvePlaceId(id, activePlaceIds, retiredPlaceIds);

function findPlace(id: string | undefined): Place | undefined {
  const currentId = id ? resolvePlaceId(id, activePlaceIds, retiredPlaceIds) : undefined;
  return currentId ? places.features.find((p) => p.properties.id === currentId) : undefined;
}

function placeFromLocation(): { place: Place | undefined; building?: string; notice?: string } {
  const { hash } = window.location;
  const building = resolveBuildingLink(hash, places.features);
  if (building) return building;
  const listLink = resolveListLink(hash, resolveSavedId);
  if (listLink) return { place: undefined, notice: listLinkProblem(listLink.list) };
  const eventLink = resolveEventLink(hash, events);
  if (eventLink) {
    const place = findPlace(eventLink.event?.place);
    return place ? { place } : { place, notice: 'This event could not be found. It may have been removed.' };
  }
  const roomLink = resolveRoomLink(hash, resolveSavedId);
  if (roomLink) return { place: undefined, notice: roomLink.notice };
  const id = selectedPlaceId(window.location.pathname, hash);
  const place = findPlace(id);
  return !place && id !== undefined ? { place, notice: `Place not found: "${id}"` } : { place };
}

/** The list in the address, if it has places to show. */
function listFromLocation(): SharedList | undefined {
  const list = resolveListLink(window.location.hash, resolveSavedId)?.list;
  return list?.placeIds.length ? list : undefined;
}

/** "Save to My lists" for a shared list. Undefined when it's already saved. */
function createSaveListButton(list: SharedList, onSaved: (message: string) => void): HTMLButtonElement | undefined {
  if (namedLists.findCopy(list.name, list.placeIds)) return undefined;
  const save = document.createElement('button');
  save.type = 'button';
  save.textContent = 'Save to My lists';
  save.addEventListener('click', () => {
    const { name } = namedLists.saveCopy(list.name, list.placeIds);
    save.remove();
    onSaved(name === list.name ? 'Saved to My lists' : `Saved to My lists as "${name}"`);
  });
  return save;
}

function createPrintListButton(list: Pick<SharedList, 'name' | 'placeIds'>): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Print this list';
  button.setAttribute('aria-label', `Print this list: ${list.name}`);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'print-picker');
  button.addEventListener('click', () => openListPrint(new Set(list.placeIds), button));
  return button;
}

const { place: initialPlace, building: initialBuilding, notice: initialNotice } = placeFromLocation();
const initialRoomPlace = initialPlace ? undefined : findPlace(resolveRoomLink(window.location.hash, resolveSavedId)?.room?.building);
// Set only while a place page's preview picture is taken.
const previewPlaceId = initialPlace && new URLSearchParams(window.location.search).get('preview-place') === initialPlace.properties.id
  ? initialPlace.properties.id
  : undefined;
const savedView = linksToSomething(window.location) ? undefined : readSavedView();

const indoorRoot = new URL(import.meta.env.BASE_URL + 'indoor/', location.href);
let roomsPromise: Promise<RoomMatch[]> | undefined;
let fallbackDetailsToken = 0;

function loadRooms(): Promise<RoomMatch[]> {
  if (!roomsPromise) {
    roomsPromise = fetch(new URL('rooms.json', indoorRoot))
      .then(async (response) => {
        if (!response.ok) throw new Error('Room index unavailable');
        return response.json() as Promise<RoomMatch[]>;
      })
      .catch((error) => {
        // Clear failed requests so a later search or popup open can retry.
        roomsPromise = undefined;
        throw error;
      });
  }
  return roomsPromise;
}

interface ActiveRoomPanel {
  building: string;
  abort: AbortController;
  returnUrl: string;
  select?: (roomId: string) => boolean;
}

let activeRoom: ActiveRoomPanel | undefined;

function closeActiveRoom(): void {
  const current = activeRoom;
  activeRoom = undefined;
  current?.abort.abort();
}

function openRoomPanel(
  target: { building: string; name: string; id?: string },
  trigger: Pick<HTMLElement, 'focus'>,
  { updateHistory = true, onStar, onError = (message) => { searchStatus.textContent = message; } }: {
    updateHistory?: boolean;
    onStar?: () => void;
    onError?: (message: string) => void;
  } = {},
): void {
  if (activeRoom && activeRoom.building === target.building && target.id !== undefined && activeRoom.select?.(target.id)) {
    if (updateHistory) rememberHash(formatRoomHash(target.building, target.id));
    return;
  }
  const returnUrl = activeRoom
    ? activeRoom.returnUrl
    : resolveRoomLink(window.location.hash, resolveSavedId)
      ? clearedPlaceUrl(window.location)
      : `${window.location.pathname}${window.location.search}${window.location.hash}`;
  closeActiveRoom();
  const abort = new AbortController();
  const session: ActiveRoomPanel = { building: target.building, abort, returnUrl };
  activeRoom = session;
  if (updateHistory && target.id !== undefined) rememberHash(formatRoomHash(target.building, target.id));
  void import('./room-panel.ts')
    .then(({ showRoom }) => {
      if (activeRoom !== session || abort.signal.aborted) return;
      return showRoom(target, indoorRoot, trigger, {
        signal: abort.signal,
        savedRooms,
        onStar,
        shareUrl: (roomId) => roomShareUrl(window.location, target.building, roomId),
        onReady: (handle) => {
          if (activeRoom === session) session.select = handle.select;
        },
        onSelect: (roomId) => {
          if (activeRoom !== session) return;
          if (roomId !== undefined) rememberHash(formatRoomHash(target.building, roomId));
          else if (resolveRoomLink(window.location.hash, resolveSavedId)) rememberUrl(session.returnUrl);
        },
        onClose: () => {
          if (activeRoom !== session) return;
          activeRoom = undefined;
          if (resolveRoomLink(window.location.hash, resolveSavedId)) rememberUrl(session.returnUrl);
        },
      });
    })
    .catch(() => {
      if (activeRoom !== session || abort.signal.aborted) return;
      activeRoom = undefined;
      onError('Room directions unavailable. Please try again.');
    });
}

function openLinkedRoom(hash: string, trigger: HTMLElement): boolean {
  const link = resolveRoomLink(hash, resolveSavedId);
  if (!link?.room) return false;
  const place = findPlace(link.room.building);
  if (!place) return false;
  openRoomPanel(
    { building: place.properties.id, name: displayPlaceName(place, currentLang), id: link.room.roomId },
    trigger,
    { updateHistory: false },
  );
  return true;
}

function openRoom(room: RoomMatch): void {
  showActions(false);
  openRoomPanel(room, searchInput, { updateHistory: true });
}

function openBuildingRooms(place: Place, trigger: HTMLButtonElement): void {
  showActions(false);
  openRoomPanel({ building: place.properties.id, name: displayPlaceName(place, currentLang) }, trigger, { updateHistory: true });
}

function attachRoomsAction(actions: HTMLElement, place: Place, isActive: () => boolean): void {
  void loadRooms()
    .then((index) => {
      if (!isActive() || !actions.isConnected || !hasIndoorRooms(index, place.properties.id)) return;
      if (actions.querySelector('.place-rooms-button')) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'place-share-button place-rooms-button';
      button.textContent = 'Rooms & floors';
      button.addEventListener('click', () => openBuildingRooms(place, button));
      const status = actions.querySelector('.place-share-status');
      if (status) actions.insertBefore(button, status);
      else actions.append(button);
    })
    .catch(() => {});
}

const mapRoot = new URL(import.meta.env.VITE_MAP_BASE || import.meta.env.BASE_URL + 'map/', location.href);

const mapElement = document.querySelector<HTMLDivElement>('#map')!;
const mapTools = document.querySelector<HTMLElement>('.map-tools')!;
const titleCard = document.querySelector<HTMLElement>('.title-card')!;
const moreButton = document.querySelector<HTMLButtonElement>('#more-button')!;
const titlePanel = document.querySelector<HTMLElement>('#title-panel')!;
const offlineStatus = document.querySelector<HTMLElement>('#offline-status')!;
const offlineStatusText = document.querySelector<HTMLSpanElement>('#offline-status-text')!;
const offlineStatusCount = document.querySelector<HTMLSpanElement>('#offline-status-count')!;
const offlineRetry = document.querySelector<HTMLButtonElement>('#offline-retry')!;
let offlineController: OfflineController | undefined;

function renderOfflineStatus(state: OfflineStatus): void {
  const wasHidden = offlineStatus.hidden;
  offlineStatus.hidden = false;
  offlineStatus.dataset.state = state.state;
  let message: string;
  let count = '';
  if (state.state === 'downloading') {
    message = 'Saving campus map for offline use…';
    count = state.total > 0 ? ` (${state.cached}/${state.total})` : '';
    offlineRetry.hidden = true;
  } else if (state.state === 'ready') {
    message = 'Campus map: Ready offline';
    offlineRetry.hidden = true;
  } else if (state.state === 'incomplete') {
    message = 'Campus map offline download incomplete';
    count = ` (${state.missing} missing)`;
    offlineRetry.hidden = false;
    offlineRetry.disabled = false;
  } else {
    message = "Offline readiness couldn't be confirmed (cache blocked)";
    offlineRetry.hidden = true;
  }
  if (offlineStatusText.textContent !== message) offlineStatusText.textContent = message;
  offlineStatusCount.textContent = count;
  if (wasHidden) positionBelowTitleCard();
}

offlineRetry.addEventListener('click', () => {
  offlineRetry.disabled = true;
  offlineController?.retry();
});
const compact = window.matchMedia('(max-width: 640px), (max-width: 1024px) and (max-height: 500px)');
const status = document.querySelector<HTMLDivElement>('#map-status')!;
const noWebgl = document.querySelector<HTMLElement>('#no-webgl')!;
const placesList = document.querySelector<HTMLUListElement>('#places-list')!;
const placeDetails = document.querySelector<HTMLDivElement>('#no-webgl-place-details')!;
const openNowButton = document.querySelector<HTMLButtonElement>('#open-now-toggle')!;
const openAtButton = document.querySelector<HTMLButtonElement>('#open-at-button')!;
const openAtPicker = document.querySelector<HTMLDivElement>('#open-at-picker')!;
const openAtInput = document.querySelector<HTMLInputElement>('#open-at-input')!;
const openAtApply = document.querySelector<HTMLButtonElement>('#open-at-apply')!;
const openAtCancel = document.querySelector<HTMLButtonElement>('#open-at-cancel')!;
const openAtBanner = document.querySelector<HTMLDivElement>('#open-at-banner')!;
const openAtBannerText = document.querySelector<HTMLSpanElement>('#open-at-banner-text')!;
const openAtReset = document.querySelector<HTMLButtonElement>('#open-at-reset')!;
const openNowNote = document.querySelector<HTMLParagraphElement>('#open-now-note')!;
const listButton = document.querySelector<HTMLButtonElement>('#place-list-button')!;
const listDialog = document.querySelector<HTMLDialogElement>('#place-list')!;
const listPicker = document.querySelector<HTMLDialogElement>('#list-picker')!;
const holidayNotice = document.querySelector<HTMLElement>('#holiday-notice')!;
const noWebglHolidayNotice = document.querySelector<HTMLElement>('#no-webgl-holiday-notice')!;
const placeNotice = document.querySelector<HTMLElement>('#place-notice')!;
const printButton = document.querySelector<HTMLButtonElement>('#print-button')!;
const todayButton = document.querySelector<HTMLButtonElement>('#today-button')!;
const todayDialog = document.querySelector<HTMLDialogElement>('#today-list')!;
const closedButton = document.querySelector<HTMLButtonElement>('#closed-button')!;
const closedDialog = document.querySelector<HTMLDialogElement>('#closed-list')!;
const pinButton = document.querySelector<HTMLButtonElement>('#drop-pin-button')!;
const searchInput = document.querySelector<HTMLInputElement>('#place-search')!;
const searchClear = document.querySelector<HTMLButtonElement>('#place-search-clear')!;
const searchResults = document.querySelector<HTMLUListElement>('#place-search-results')!;
const searchStatus = document.querySelector<HTMLParagraphElement>('#place-search-status')!;
const mapCrosshair = document.querySelector<HTMLElement>('#map-crosshair')!;
const mapAnnouncement = document.querySelector<HTMLElement>('#map-announcement')!;
const keyboardHelp = document.querySelector<HTMLDialogElement>(
  '#keyboard-help',
)!;


document.addEventListener('keydown', (event) => {
  const target = event.target;

  const isTypingInField =
    target instanceof Element &&
    !!target.closest(
      'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"], [role="textbox"]',
    );

  const isDialogOpen = document.querySelector('dialog[open]') !== null;

  if (isTypingInField || isDialogOpen) {
    return;
  }

  // Handle ? before / because ? is Shift + / on most keyboards.
  if (event.key === '?' || (event.shiftKey && event.code === 'Slash')) {
    event.preventDefault();

    if (!keyboardHelp.open) {
      keyboardHelp.showModal();
    }

    return;
  }

  if (
    (event.key === '/' && !event.shiftKey) ||
    ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')
  ) {
    event.preventDefault();
    document.querySelector<HTMLInputElement>('#place-search')?.focus();
    return;
  }
});



const savedContainer = document.querySelector<HTMLDivElement>('#saved-places')!;
const fallbackPin = document.querySelector<HTMLDivElement>('#no-webgl-pin')!;
let fallbackDroppedPin: DroppedPin | undefined;
let fallbackListButtons: Array<{ place: Place; button: HTMLButtonElement }> = [];
let activeFallbackList: { list: SharedList; note: HTMLParagraphElement; savedMessage?: string } | undefined;
let fallbackHours: ReturnType<typeof appendHours>;
// The place whose details are open in the list, so refreshFallbackEvents() can update them.
let fallbackPlace: Place | undefined;

// By OSM id, for the buildings that aren't in the directory. Undefined until the list has loaded.
let mappedLabels: ReadonlyMap<string, string> | undefined;
const savedPlaces = openSavedPlaces((id) => resolveSavedSelection(id, places.features, resolveSavedId, mappedLabels));
const namedLists = openNamedPlaceLists(resolveSavedId);
// Undefined when localStorage is blocked: then rooms have no star and there's no My rooms.
const savedRooms = openSavedRooms(resolveSavedId);
const myRooms: MyRooms | undefined = savedRooms && {
  saved: savedRooms,
  loadIndex: loadRooms,
  buildingName({ building, name }) {
    const place = findPlace(building);
    return place ? displayPlaceName(place, currentLang) : name;
  },
  open: openRoomPanel,
};
const createAddToListButton = setUpListPicker(listPicker, namedLists);
// Stays undefined when localStorage is blocked: then there are no stars or chips.
let savedPlacesUi: SavedPlacesUi | undefined;

const DESKTOP_COMPACT_KEY = 'naksha:desktop-compact';

function readDesktopCompact(): boolean {
  try {
    return localStorage.getItem(DESKTOP_COMPACT_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveDesktopCompact(value: boolean): void {
  document.documentElement.dataset.desktopCompact = value ? 'true' : '';
  try {
    if (value) localStorage.setItem(DESKTOP_COMPACT_KEY, 'true');
    else localStorage.removeItem(DESKTOP_COMPACT_KEY);
  } catch {}
}

let desktopCompact = readDesktopCompact();

function isCompact(): boolean {
  return compact.matches || desktopCompact;
}

/** Where focus goes when the last chip is removed. On phones, the search box would open the keyboard. */
function focusWhenNoChips(): HTMLElement {
  return compact.matches || titlePanel.hidden ? moreButton : searchInput;
}

function showActions(open: boolean): void {
  titlePanel.hidden = isCompact() && !open;
  moreButton.setAttribute('aria-expanded', String(!titlePanel.hidden));
  positionBelowTitleCard();
}

function syncTitleCard(): void {
  mapTools.classList.toggle('compact', isCompact());
  moreButton.hidden = false;
  searchInput.placeholder = compact.matches ? 'Search places' : 'Name or nickname';
  showActions(titlePanel.contains(document.activeElement));
}

syncTitleCard();
compact.addEventListener('change', syncTitleCard);
moreButton.addEventListener('click', () => {
  if (compact.matches) {
    showActions(titlePanel.hidden === true);
    return;
  }
  desktopCompact = !desktopCompact;
  saveDesktopCompact(desktopCompact);
  if (!desktopCompact && document.activeElement === moreButton) {
    syncTitleCard();
    return;
  }
  if (desktopCompact && titlePanel.contains(document.activeElement)) {
    moreButton.focus();
  }
  syncTitleCard();
});
searchInput.addEventListener('focus', () => {
  if (compact.matches) showActions(false);
});
titleCard.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && compact.matches && !titlePanel.hidden) {
    // Handled: the same press shouldn't also clear the map.
    event.preventDefault();
    showActions(false);
    moreButton.focus();
  }
});

const DISMISSED_HOLIDAY_KEY = 'naksha:dismissed-holiday-date';

function readDismissedHolidayDate(): string | null {
  try {
    return sessionStorage.getItem(DISMISSED_HOLIDAY_KEY);
  } catch {
    return null;
  }
}

function writeDismissedHolidayDate(date: string): void {
  try {
    sessionStorage.setItem(DISMISSED_HOLIDAY_KEY, date);
  } catch {}
}

let dismissedHolidayDate: string | null = readDismissedHolidayDate();
let renderedHolidayKey: string | null = null;

function syncHolidayNotice(): void {
  const activeDate = previewDay ?? dateInIst(new Date());
  const isDismissed = dismissedHolidayDate === activeDate;
  const message = isDismissed ? null : formatHolidayNotice(activeDate, holidays);
  const nextKey = `${activeDate}:${isDismissed ? 'dismissed' : (message ?? 'none')}`;
  if (nextKey === renderedHolidayKey) return;
  renderedHolidayKey = nextKey;

  if (!message) {
    holidayNotice.hidden = true;
    noWebglHolidayNotice.hidden = true;
    positionBelowTitleCard();
    return;
  }

  holidayNotice.replaceChildren();
  const text = document.createElement('span');
  text.textContent = message;
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', 'Dismiss holiday notice');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => {
    dismissedHolidayDate = activeDate;
    writeDismissedHolidayDate(activeDate);
    syncHolidayNotice();
  });
  holidayNotice.append(text, dismiss);
  holidayNotice.hidden = false;

  noWebglHolidayNotice.textContent = message;
  noWebglHolidayNotice.hidden = false;
  positionBelowTitleCard();
}

function showNotice(message: string): void {
  placeNotice.replaceChildren();
  const text = document.createElement('span');
  text.textContent = message;
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', 'Dismiss notice');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', hidePlaceNotFound);
  placeNotice.append(text, dismiss);
  placeNotice.hidden = false;
  positionBelowTitleCard();
}

function hidePlaceNotFound(): void {
  if (placeNotice.hidden) return;
  placeNotice.hidden = true;
  positionBelowTitleCard();
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function positionBelowTitleCard(): void {
  if (document.body.classList.contains('has-overview')) return;
  const top = `${mapTools.getBoundingClientRect().bottom + 8}px`;
  document.body.style.setProperty('--below-tools', top);
}

const titleObserver = new ResizeObserver(positionBelowTitleCard);
titleObserver.observe(mapTools);
window.addEventListener('resize', positionBelowTitleCard);
positionBelowTitleCard();
syncHolidayNotice();
window.setInterval(syncHolidayNotice, 60_000);

const directoryRows = new Map<string, DirectoryRow>();
const textFilterContainer = document.querySelector<HTMLElement>('#text-category-filters')!;
const emptyDirectory = document.querySelector<HTMLElement>('#text-filter-empty')!;
const filteredSelection = document.querySelector<HTMLElement>('#text-filter-selection')!;
const filteredSelectionNote = document.createElement('p');
filteredSelectionNote.hidden = true;
let textLegend: ReturnType<typeof renderLegend> | undefined;
let syncOverview: OverviewControls['select'] | undefined;
let syncOverviewList: OverviewControls['highlight'] | undefined;
let lastHandledHash = window.location.hash;

function rememberPlace(place: Place): void {
  rememberHash(formatPlaceHash(place.properties.id));
}

function rememberHash(nextHash: string): void {
  if (window.location.hash !== nextHash) {
    history.pushState(null, '', nextHash);
    lastHandledHash = window.location.hash;
  }
}

function rememberUrl(nextUrl: string): void {
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (currentUrl !== nextUrl) {
    history.pushState(null, '', nextUrl);
    lastHandledHash = window.location.hash;
  }
}

function openFallbackPlace(place: Place, updateHistory = true): void {
  hidePlaceNotFound();
  clearFallbackPin();
  if (updateHistory) rememberPlace(place);
  savedPlacesUi?.opened(place);
  syncOverview?.(place);
  showPlaceDetails(place);
}

async function loadMapIndex(file: string) {
  const response = await fetch(new URL(file, mapRoot));
  if (!response.ok) throw new Error('Map index unavailable');
  return response.json();
}

let buildingIndex: Promise<MappedBuilding[]> | undefined;
// A new selection can start moving the map before it changes the URL.
let buildingRequest = 0;

function loadBuildings() {
  return buildingIndex ??= loadMapIndex('buildings.json').then(data => {
    const buildings = parseBuildings(data);
    const labels = mappedLabels = buildingLabels(unlistedBuildings(buildings, places.features));
    savedPlaces?.updateNames(id => labels.get(savedBuildingOsm(id)));
    savedPlacesUi?.refreshLabels();
    return buildings;
  }).catch(error => {
    buildingIndex = undefined;
    throw error;
  });
}

function savedBuildingOsm(id: string): string {
  return id.slice(savedBuildingId('').length);
}

function savedBuilding({ osm, name }: MappedBuilding): SavedBuilding {
  return { id: savedBuildingId(osm), label: mappedLabels?.get(osm) ?? name };
}

/** Brings the names of saved buildings up to date. Their chips are already there and stay if this fails. */
function refreshSavedBuildings(): void {
  const { starred = [], recent = [] } = savedPlaces?.list() ?? {};
  if ([...starred, ...recent].some(id => id.startsWith(savedBuildingId('')))) void loadBuildings().catch(() => {});
}

async function openLinkedBuilding(osm: string, open: (building: MappedBuilding) => void) {
  const request = ++buildingRequest;
  const buildings = await loadBuildings().catch(() => undefined);
  if (request !== buildingRequest || location.hash !== buildingHash(osm)) return;
  if (!buildings) return showNotice('Could not load the building list. Try again later.');
  const building = buildings.find(b => b.osm === osm);
  if (!building) return showNotice('This building could not be found on the map.');
  open(building);
}

function mappedContent(feature: MappedBuilding | MapResult | PathDetails | RoadClosure): HTMLElement {
  const name = 'name' in feature ? feature.name : feature.title;
  const root = document.createElement('div');
  root.className = 'place';
  root.tabIndex = -1;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', name);
  const title = document.createElement('h2');
  title.textContent = name;
  root.append(title);
  if ('line' in feature) {
    root.append(closureNote([feature], null));
    return root;
  }
  if ('steps' in feature) {
    const details = document.createElement('dl');
    details.className = 'path-details';
    for (const [label, value] of [['Steps', feature.steps], ['Ramp', feature.ramp], ['Handrail', feature.handrail]] as const) {
      const term = document.createElement('dt');
      term.textContent = label;
      const description = document.createElement('dd');
      description.textContent = value;
      details.append(term, description);
    }
    root.append(details);
  }
  appendOsmLink(root, feature.osm);
  if ('name' in feature && !('kind' in feature)) {
    const actions = createLinkControl({
      buttonText: 'Share',
      buttonLabel: `Share a link to ${name}`,
      title: name,
      url: () => new URL(buildingHash(feature.osm), location.href).href,
    });
    if (!noWebgl.hidden) {
      const close = fallbackCloseButton();
      close.className = 'place-share-button';
      actions.append(close);
    }
    const star = savedPlacesUi?.createStarButton(savedBuilding(feature));
    if (star) actions.prepend(star);
    root.append(actions);
  }
  return root;
}

function openFallbackFeature(feature: MappedBuilding | MapResult | RoadClosure): void {
  hidePlaceNotFound();
  clearFallbackPin();
  clearFallbackPlace(feature);
  if (!('kind' in feature) && !('line' in feature)) {
    rememberHash(buildingHash(feature.osm));
    savedPlacesUi?.opened(savedBuilding(feature));
  } else if (location.hash) rememberHash(clearedPlaceUrl(location));
  const content = mappedContent(feature);
  if ('line' in feature) {
    openRoad = { road: feature, close: () => { clearFallbackPin(); syncOverview?.(); } };
    refreshRoads();
  }
  if ('kind' in feature || 'line' in feature) {
    const close = fallbackCloseButton();
    close.className = 'place-share-button';
    content.append(close);
  }
  fallbackPin.append(content);
  fallbackPin.hidden = false;
  noWebgl.scrollTop = 0;
  content.focus({ preventScroll: true });
}

function clearFallbackPlace(next?: MappedBuilding | MapResult | RoadClosure): void {
  fallbackDetailsToken++;
  syncOverview?.(next);
  window.clearInterval(fallbackHours?.timer);
  fallbackHours = undefined;
  placeDetails.hidden = true;
  filteredSelectionNote.hidden = true;
  fallbackPlace = undefined;
}

/** Shows a pin from a link or a typed DIGIPIN above the list, or says why it can't. */
function openFallbackPin(found: PinLookup, updateHistory = true): void {
  clearFallbackPlace();
  clearFallbackPin();
  if ('error' in found) return showNotice(found.error);
  hidePlaceNotFound();
  if (updateHistory) rememberHash(formatPinHash(found.pin));
  fallbackDroppedPin = found.pin;
  const content = pinCardContent(
    found.pin,
    places.features,
    createPinLinkControl(found.pin),
    {
      onRename: (name) => openFallbackPin({ pin: renamePin(found.pin, name) }, false),
      onRemove() {
        clearFallbackPin();
        history.pushState(null, '', clearedPlaceUrl(window.location));
        lastHandledHash = window.location.hash;
        focusWhenNoChips().focus();
      },
    },
    (p) => displayPlaceName(p, currentLang),
  );
  fallbackPin.append(content);
  fallbackPin.hidden = false;
  noWebgl.scrollTop = 0;
  content.focus({ preventScroll: true });
}

function fallbackCloseButton(): HTMLButtonElement {
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  close.addEventListener('click', () => {
    clearFallbackPin();
    syncOverview?.();
    rememberHash(clearedPlaceUrl(window.location));
    focusWhenNoChips().focus();
  });
  return close;
}

function updateFallbackListNote(): void {
  if (!activeFallbackList) return;
  const { list, note, savedMessage } = activeFallbackList;
  const found = list.placeIds.map((id) => findPlace(id)!);
  const { shown } = splitByFilters(found, (place) => categoryFilters.isEnabled(place.properties.category));
  const base = listNoteText(list, shown.length);
  note.textContent = savedMessage ? `${base} · ${savedMessage}` : base;
}

/** Without the map, a shared list is a card with a button for each place. */
function openFallbackList(list: SharedList): void {
  const title = document.createElement('h2');
  title.tabIndex = -1;
  title.textContent = list.name;
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  activeFallbackList = { list, note };
  updateFallbackListNote();
  const items = document.createElement('ul');
  items.setAttribute('role', 'list');
  for (const id of list.placeIds) {
    const place = findPlace(id)!;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = displayPlaceName(place, currentLang);
    button.addEventListener('click', () => openFallbackPlace(place));
    fallbackListButtons.push({ place, button });
    const item = document.createElement('li');
    item.append(button);
    items.append(item);
  }
  const close = fallbackCloseButton();
  const save = createSaveListButton(list, (message) => {
    if (activeFallbackList) {
      activeFallbackList.savedMessage = message;
      updateFallbackListNote();
    }
    close.focus();
  });
  const print = list.placeIds.length ? createPrintListButton(list) : undefined;
  const actions = document.createElement('div');
  actions.className = 'list-management';
  actions.append(...(print ? [print] : []), ...(save ? [save] : []), close);
  fallbackPin.append(title, note, items, actions);
  fallbackPin.hidden = false;
  noWebgl.scrollTop = 0;
  syncOverviewList?.(list.placeIds);
  title.focus({ preventScroll: true });
}

function clearFallbackPin(): void {
  buildingRequest++;
  if (openRoad && !fallbackPin.hidden) {
    openRoad = undefined;
    refreshRoads();
  }
  fallbackDroppedPin = undefined;
  fallbackListButtons = [];
  activeFallbackList = undefined;
  syncOverviewList?.(undefined);
  fallbackPin.hidden = true;
  fallbackPin.replaceChildren();
}

/** Names the pin in the address too. It is still the same pin, so Back doesn't step through its names. */
function renamePin(pin: DroppedPin, name: string): DroppedPin {
  const named = namePin(pin, name);
  history.replaceState(null, '', formatPinHash(named));
  lastHandledHash = window.location.hash;
  return named;
}

function createPinLinkControl(pin: DroppedPin): HTMLElement {
  return createLinkControl({
    buttonText: 'Copy link',
    buttonLabel: 'Copy a link to this pin',
    title: pin.name ?? 'Dropped pin',
    url: () => pinShareUrl(window.location, pin),
    copyOnly: true,
  });
}

const initialPreviewMs = previewTimeFrom(location.search);
let chosenTime: Date | undefined = initialPreviewMs !== null ? new Date(initialPreviewMs) : undefined;
function effectiveTime(): Date {
  return chosenTime ?? new Date();
}
let openNowOnly = chosenTime !== undefined;
let onMapTimeChange: (() => void) | undefined;
const mapToolbar: MapToolbar = { buttons: [openNowButton, pinButton], openNowNote };

function syncChosenTimeUi(): void {
  openAtBanner.hidden = !chosenTime;
  openAtButton.dataset.active = String(Boolean(chosenTime));
  openAtBannerText.textContent = chosenTime ? `Previewing ${formatChosenTimeLabel(chosenTime)}` : '';
  openNowButton.setAttribute('aria-pressed', String(openNowOnly && !chosenTime && openAtPicker.hidden));
}

// A history entry can change the time without changing the selected place.
function restoreTimeFromLocation(): void {
  const preview = previewTimeFrom(location.search);
  if (preview === (chosenTime?.getTime() ?? null)) return;
  setChosenTime(preview === null ? undefined : new Date(preview), { updateUrl: false });
}

function setChosenTime(next: Date | undefined, { openOnly = next !== undefined, updateUrl = true } = {}): void {
  chosenTime = next;
  openNowOnly = openOnly;
  if (updateUrl) {
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('time', formatIstInputValue(next));
    else url.searchParams.delete('time');
    window.history.replaceState(window.history.state, '', url);
  }
  syncChosenTimeUi();
  refreshClosureTime?.(chosenTime?.getTime() ?? null);
  if (noWebgl.hidden) onMapTimeChange?.();
  else {
    refreshTextDirectory();
    if (fallbackPlace) {
      const title = placeDetails.querySelector('h2');
      if (title?.nextElementSibling) replaceClosed(placeDetails, fallbackPlace, title.nextElementSibling);
    }
    fallbackHours?.updateStatus();
  }
  positionBelowTitleCard();
}

function setPickerOpen(open: boolean): void {
  openAtPicker.hidden = !open;
  openAtButton.setAttribute('aria-expanded', String(open));
  openNowButton.setAttribute('aria-pressed', String(openNowOnly && !chosenTime && !open));
  if (open) {
    const now = new Date();
    const maxDate = new Date(now.getTime() + 365 * 86_400_000);
    openAtInput.min = formatIstInputValue(now);
    openAtInput.max = formatIstInputValue(maxDate);
    openAtInput.value = formatIstInputValue(chosenTime ?? now);
    openAtInput.focus();
  }
  positionBelowTitleCard();
}

function focusOpenAt(): void {
  (titlePanel.hidden ? moreButton : openAtButton).focus();
}

openNowButton.addEventListener('click', () => {
  if (!openAtPicker.hidden) setPickerOpen(false);
  if (chosenTime) setChosenTime(undefined, { openOnly: true });
  else {
    openNowOnly = !openNowOnly;
    syncChosenTimeUi();
    onMapTimeChange?.();
  }
});
openAtButton.addEventListener('click', () => setPickerOpen(Boolean(openAtPicker.hidden)));
openAtCancel.addEventListener('click', () => {
  setPickerOpen(false);
  focusOpenAt();
});
openAtApply.addEventListener('click', () => {
  if (!openAtInput.reportValidity()) return;
  const parsed = parseIstInputValue(openAtInput.value);
  if (!parsed) return;
  setPickerOpen(false);
  setChosenTime(parsed);
  focusOpenAt();
});
openAtReset.addEventListener('click', () => {
  setPickerOpen(false);
  setChosenTime(undefined);
  if (openNowButton.hidden || titlePanel.hidden) focusOpenAt();
  else openNowButton.focus();
});
syncChosenTimeUi();

function showTextView(): void {
  syncMapToolbar(mapToolbar, false, false);
  noWebgl.hidden = false;
  noWebgl.scrollTop = 0;
  positionBelowTitleCard();
  if (!textLegend) {
    textLegend = renderLegend(places.features, refreshTextDirectory);
    textFilterContainer.append(textLegend.element);
    buildDirectoryRows();
  }
  textLegend.refresh();
  refreshTextDirectory();
}

function buildDirectoryRows(): void {
  fallbackPlaceNames(places).forEach((name, index) => {
    const place = places.features[index]!;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = currentLang === 'en' ? name : displayPlaceName(place, currentLang);
    button.addEventListener('click', () => openFallbackPlace(place));
    const item = document.createElement('li');
    item.append(button);
    placesList.append(item);
    const { id, category } = place.properties;
    directoryRows.set(id, { id, category, item, button });
  });
}

let updateOverviewFilters: ((filters: CategoryFilters) => void) | undefined;

function refreshTextDirectory(): void {
  updateOverviewFilters?.(categoryFilters);
  updateFallbackListNote();
  const row = fallbackPlace && directoryRows.get(fallbackPlace.properties.id);
  syncTextDirectory(categoryFilters, directoryRows.values(), emptyDirectory, row && {
    row,
    details: placeDetails,
    outsideList: filteredSelection,
    note: filteredSelectionNote,
  }, chosenTime && new Set(openPlaceIds(chosenTime)));
}

function syncFallbackFromLocation(): void {
  if (openLinkedRoom(window.location.hash, searchInput)) {
    hidePlaceNotFound();
    return;
  }
  closeActiveRoom();
  const linkedPin = pinFromHash(window.location.hash);
  if (linkedPin) return openFallbackPin(linkedPin, false);
  clearFallbackPin();
  const { place, building, notice } = placeFromLocation();
  if (place) {
    openFallbackPlace(place, false);
  } else {
    clearFallbackPlace();
    if (notice) showNotice(notice);
    else hidePlaceNotFound();
    if (building) return void openLinkedBuilding(building, openFallbackFeature);
    const list = listFromLocation();
    if (list) openFallbackList(list);
  }
}

// Timers are paused while a laptop sleeps, so check again when the page comes back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    eventWatch.refresh();
  }
});

const previewNote = document.createElement('p');
previewNote.className = 'preview-note';
const previewLabel = document.createElement('span');
previewLabel.setAttribute('role', 'status');
const backToToday = document.createElement('button');
backToToday.type = 'button';
backToToday.textContent = 'Back to today';
backToToday.addEventListener('click', () => chooseEventDay(null));
previewNote.append(previewLabel, backToToday);
titleCard.after(previewNote);

function syncEventPreviewNote(): void {
  previewLabel.textContent = previewDay ? `Previewing events for ${formatDay(previewDay)}. ` : '';
  if (!previewDay && document.activeElement === backToToday) {
    const target = titlePanel.hidden || todayButton.disabled ? focusWhenNoChips() : todayButton;
    target.focus();
  }
  previewNote.hidden = previewDay === null;
}

function setUpEventLists(select: (place: Place, trigger: HTMLElement) => void, selectRoad: (road: RoadClosure) => void): void {
  const getPlaceName = (p: Place) => displayPlaceName(p, currentLang);
  const eventList = setUpTodayList(
    todayButton, todayDialog, events, places.features, previewDay,
    (place) => select(place, todayButton), eventListText(closures), chooseEventDay, getPlaceName,
  );
  const closureList = setUpTodayList(
    closedButton, closedDialog, closures, places.features, previewDay,
    (place) => select(place, closedButton), {
      ...closedText,
      rows: (shown, places, now) => closureRows(shown, places, now, getPlaceName, selectRoad),
      onRefresh(shown) {
        shownClosures = shown;
        if (openRoad && !shown.includes(openRoad.road)) openRoad.close();
        refreshRoads();
        redrawEvents();
      },
    }, undefined, getPlaceName, chosenTime?.getTime() ?? null,
  );
  refreshEventLists = (day) => {
    eventList.setDay(day);
    closureList.setDay(day);
  };
  refreshClosureTime = (time) => {
    closureList.setTime(time);
  };
  todayButton.disabled = false;
}

let refreshEventLists: ((day: string | null) => void) | undefined;
let refreshClosureTime: ((time: number | null) => void) | undefined;

function syncEventDayFromLocation(): void {
  const day = previewDayFrom(location.search);
  if (day === previewDay) return;
  previewDay = day;
  eventWatch.setPreviewDay(day);
  // The list is initialized with the current date once the map has loaded.
  refreshEventLists?.(day);
  syncEventPreviewNote();
  syncHolidayNotice();
  redrawEvents();
}

function chooseEventDay(day: string | null): void {
  const url = new URL(window.location.href);
  if (day) url.searchParams.set('date', day);
  else url.searchParams.delete('date');
  if (url.href === window.location.href) return;
  history.pushState(history.state, '', url);
  syncEventDayFromLocation();
}

syncEventPreviewNote();
// Date-only history entries can have the same place hash.
window.addEventListener('popstate', syncEventDayFromLocation);

let mapStarted = false;
function getVisiblePrintPlaceIds(): ReadonlySet<string> | undefined {
  const openIds = mapStarted && noWebgl.hidden
    ? (openNowOnly ? new Set(openPlaceIds(effectiveTime())) : undefined)
    : (chosenTime ? new Set(openPlaceIds(chosenTime)) : undefined);
  const filtered = places.features.filter(
    (place) => categoryFilters.isEnabled(place.properties.category)
      && (!openIds || openIds.has(place.properties.id)),
  );
  if (filtered.length === places.features.length) return undefined;
  return new Set(filtered.map((place) => place.properties.id));
}

const openListPrint = setUpPrint(printButton, places.features, async (numbered, box, showOutline) => {
  if (mapStarted && noWebgl.hidden) {
    const { drawWebglPrintMap } = await import('./print-map.ts');
    // Paper is white, so the printed map is always the light one.
    return drawWebglPrintMap(numbered, box, basemap(mapRoot, false, places.features), showOutline);
  }
  const { drawOverviewPrintMap } = await import('./print-map-2d.ts');
  return drawOverviewPrintMap(numbered, box, mapRoot, showOutline);
}, (p) => displayPlaceName(p, currentLang), getVisiblePrintPlaceIds);

if (!supportsWebGL2(() => document.createElement('canvas'))) {
  mapElement.hidden = true;
  let highlight: OverviewControls['select'] | undefined;
  let overviewHighlight: OverviewControls['highlight'] | undefined;
  let highlightedList: readonly string[] | undefined;
  let refreshOverviewLabels: OverviewControls['refreshLabels'] | undefined;
  let selection: OverviewSelection | undefined;
  const visited = new Map<string, MapResult>();
  syncOverview = next => {
    selection = next;
    searchInput.value = !next ? '' : 'properties' in next ? displayPlaceName(next, currentLang) : 'line' in next ? next.title : next.name;
    searchClear.hidden = !next;
    highlight?.(next);
  };
  syncOverviewList = placeIds => {
    highlightedList = placeIds;
    overviewHighlight?.(placeIds);
  };
  onLanguageChange = () => {
    if (selection && 'properties' in selection) {
      searchInput.value = displayPlaceName(selection, currentLang);
    }
    refreshOverviewLabels?.();
  };
  showTextView();
  setUpPlaceList(listButton, listDialog, places.features, namedLists, openFallbackPlace,
    {
      available: () => overviewHighlight !== undefined,
      show({ name, placeIds }) {
        showActions(false);
        rememberHash(formatListHash(name, placeIds));
        syncFallbackFromLocation();
      },
    },
    (list, opener) => openListPrint(new Set(list.placeIds), opener),
    (p) => displayPlaceName(p, currentLang), undefined, myRooms);
  setUpPlaceSearch(
    searchInput, searchClear, searchResults, searchStatus, places.features,
    (place) => openFallbackPlace(place), (code) => openFallbackPin(lookUpPin(code)), (p) => displayPlaceName(p, currentLang),
    undefined, undefined, { load: loadBuildings, choose: openFallbackFeature },
    { load: loadRooms, choose: openRoom },
    {
      load: () => loadMapIndex('map-search.json'),
      choose(feature) {
        visited.set(feature.osm, feature);
        if (history.state?.overviewOsm !== feature.osm) {
          history.pushState({ overviewOsm: feature.osm }, '', clearedPlaceUrl(location));
          lastHandledHash = location.hash;
        }
        openFallbackFeature(feature);
      },
    },
    { all: events, choose(event) {
      rememberHash(formatEventHash(event.id));
      syncFallbackFromLocation();
    } },
    placeSearchStatus,
  );
  searchClear.addEventListener('click', () => {
    if (!selection) return;
    clearFallbackPlace();
    clearFallbackPin();
    rememberHash(clearedPlaceUrl(location));
  });
  setUpEventLists((place) => openFallbackPlace(place), road => {
    showActions(false);
    openFallbackFeature(road);
  });
  savedPlacesUi = setUpSavedPlaces(
    savedPlaces,
    savedContainer,
    places.features,
    (place) => openFallbackPlace(place),
    focusWhenNoChips,
    (p) => displayPlaceName(p, currentLang),
    (id) => {
      rememberHash(buildingHash(savedBuildingOsm(id)));
      syncFallbackFromLocation();
    },
  );
  refreshSavedBuildings();
  syncFallbackFromLocation();

  // Older basemap releases have no SVG. Search and the list work independently.
  void import('./campus-overview.ts')
    .then(({ mountOverview }) =>
      mountOverview(mapRoot, places.features, openFallbackPlace, categoryFilters, (p) => displayPlaceName(p, currentLang)),
    )
    .then(overview => {
      if (!overview) return;
      highlight = overview.select;
      overviewHighlight = overview.highlight;
      refreshOverviewLabels = overview.refreshLabels;
      overview.refreshLabels();
      updateOverviewFilters = overview.filter;
      // Re-apply current filters in case categories changed while campus.svg was loading.
      overview.filter(categoryFilters);
      overview.select(selection);
      renderRoads = overview.roads;
      refreshRoads();
      if (highlightedList) overview.highlight(highlightedList);
      // Keep a visible card in view across rotation without losing the user's
      // place if they have already scrolled away to browse other rows.
      new ResizeObserver(() => {
        if (placeDetails.hidden) return;
        const card = placeDetails.getBoundingClientRect();
        const list = noWebgl.getBoundingClientRect();
        if (placeDetails.contains(document.activeElement) ||
            (card.top < list.bottom && card.bottom > list.top)) scrollToDetails();
      }).observe(noWebgl);
      if (!placeDetails.hidden) scrollToDetails();
    })
    .catch(() => { /* Keep the text view if the optional module or map cannot load. */ });

  const onLocationChange = (): void => {
    restoreTimeFromLocation();
    const feature = location.hash ? undefined : visited.get(history.state?.overviewOsm);
    const current = selection && 'kind' in selection ? selection : undefined;
    if (location.hash === lastHandledHash && feature === current) return;
    lastHandledHash = window.location.hash;
    if (feature) {
      closeActiveRoom();
      return openFallbackFeature(feature);
    }
    syncFallbackFromLocation();
  };
  window.addEventListener('popstate', onLocationChange);
  window.addEventListener('hashchange', onLocationChange);
  offlineController = setUpOffline(mapRoot, places.features, undefined, renderOfflineStatus);
} else {
  const loading = document.querySelector<HTMLElement>('#map-loading')!;
  const loadError = document.querySelector<HTMLElement>('#map-load-error')!;
  const retryLoad = document.querySelector<HTMLButtonElement>('#retry-map-load')!;
  const load = async () => {
    loadError.hidden = true;
    loading.hidden = false;
    mapElement.setAttribute('aria-busy', 'true');
    const maplibre = await import('./maplibre.ts').catch(() => undefined);
    loading.hidden = true;
    mapElement.removeAttribute('aria-busy');
    if (maplibre) startMap(maplibre);
    else loadError.hidden = false;
    positionBelowTitleCard();
  };
  retryLoad.addEventListener('click', () => void load());
  void load();
}

/** Runs once MapLibre has been downloaded. */
function startMap({
  FullscreenControl, GeolocateControl, LngLat, LngLatBounds, Map: MapLibreMap, Marker, NavigationControl, Popup, ScaleControl,
  setWorkerUrl, workerUrl, drawClosedRoads, roadGeometry,
  highlightBuilding, highlightOutline, updateBuildingHighlightTheme,
}: typeof import('./maplibre.ts')): void {
  // MapLibre looks for its worker next to its own file, which isn't where Vite puts it.
  setWorkerUrl(workerUrl);

  // Fetched alongside the tiles. Resolves to undefined if it fails, and the landmarks stay plain blocks.
  const landmarkModels = fetchLandmarkModels(landmarkModelsUrl);
  const map = new MapLibreMap({
    container: 'map',
    style: FALLBACK_STYLE,
    center: (initialPlace ?? initialRoomPlace) ? (initialPlace ?? initialRoomPlace)!.geometry.coordinates : savedView?.center ?? CAMPUS_CENTER,
    zoom: (initialPlace ?? initialRoomPlace) ? 17 : savedView?.zoom ?? 15.5,
    bearing: savedView?.bearing ?? 0,
    minZoom: 14,
    // At higher pitches MapLibre can show the horizon and its sky.
    maxPitch: 80,
    maxBounds: MAP_BOUNDS,
  });
  mapStarted = true;

  const mapCanvas = map.getCanvas();
  let lastAnnouncement = '';
  let lastAnnouncementTime = 0;
  let announcementTimer: ReturnType<typeof setTimeout> | undefined;
  let mapHasKeyboardFocus = false;
  function getVisibleMapPlaces(): Place[] {
    const openIds = openNowOnly
      ? new Set(openPlaceIds(effectiveTime()))
      : undefined;

    return places.features.filter((place) =>
      passesFilters(place, openIds),
    );
  }

  function announceNearestPlace(): void {
    if (!mapHasKeyboardFocus) return;
    if (announcementTimer) {
      clearTimeout(announcementTimer);
    }

    const elapsed = Date.now() - lastAnnouncementTime;
    const delay = Math.max(350, 1200 - elapsed);

    announcementTimer = setTimeout(() => {
      const center = map.getCenter();
      const nearest = nearestPlace(
        [center.lng, center.lat],
        getVisibleMapPlaces(),
      );

      const message = nearest
        ? describeMapPlace(
            nearest,
            displayPlaceName(nearest.place, currentLang),
          )
        : 'No place nearby.';

      if (message !== lastAnnouncement) {
        mapAnnouncement.textContent = message;
        lastAnnouncement = message;
      }

      lastAnnouncementTime = Date.now();
    }, delay);
  }

  mapCanvas.addEventListener('focus', () => {
    mapHasKeyboardFocus = mapCanvas.matches(':focus-visible');
    mapCrosshair.hidden = !mapHasKeyboardFocus;

    if (mapHasKeyboardFocus) {
      announceNearestPlace();
    }
  });

  mapCanvas.addEventListener('blur', () => {
    mapHasKeyboardFocus = false;
    mapCrosshair.hidden = true;

    if (announcementTimer) {
      clearTimeout(announcementTimer);
      announcementTimer = undefined;
    }
  });

  mapCanvas.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;

    event.preventDefault();

    const center = map.getCenter();
    const nearest = nearestPlace(
      [center.lng, center.lat],
      getVisibleMapPlaces(),
    );

    if (nearest) {
      selectPlace(nearest.place, mapCanvas);
    } else {
      mapAnnouncement.textContent = 'No visible place nearby to select.';
    }
  });
  map.on('moveend', announceNearestPlace);

  offlineController = setUpOffline(mapRoot, places.features, (run) => {
    if (!map.isMoving() && map.areTilesLoaded()) run();
    else map.once('idle', run);
  }, renderOfflineStatus);

  let buildingPitch = initialPitch(savedView?.pitch);

  map.on('moveend', () => {
    const { lng, lat } = map.getCenter();
    if (map.getLayer('buildings-3d')) buildingPitch = map.getPitch();
    saveView({ center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: buildingPitch });
  });

  const solarMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const lighting = new SolarLighting(
    map,
    () => ({ dark: isDark, reducedMotion: solarMotion.matches }),
    initialPreviewMs,
  );
  const refreshLighting = () => lighting.refresh();
  const onLightingVisibility = () => {
    if (!document.hidden) refreshLighting();
  };
  map.on('pitch', () => lighting.pitchChanged());
  solarMotion.addEventListener('change', refreshLighting);
  document.addEventListener('visibilitychange', onLightingVisibility);
  map.on('remove', () => {
    lighting.styleChanging();
    solarMotion.removeEventListener('change', refreshLighting);
    document.removeEventListener('visibilitychange', onLightingVisibility);
  });

  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
  map.addControl(buildingControl(), 'bottom-right');
  map.addControl(new ResetNorthControl(), 'bottom-right');

  // "Locate me" shows where you are. It sits in the same stack as the zoom buttons.
  const locateStatus = document.querySelector<HTMLElement>('#locate-status')!;
  let hideLocateStatus: number | undefined;

  function showLocateStatus(text: string): void {
    window.clearTimeout(hideLocateStatus);
    locateStatus.textContent = text;
    locateStatus.hidden = false;
    hideLocateStatus = window.setTimeout(() => (locateStatus.hidden = true), 8000);
  }

  const locate = new GeolocateControl({
    positionOptions: { enableHighAccuracy: true, timeout: 10000 },
    fitBoundsOptions: { maxZoom: 17 },
  });

  locate.on('error', (error) =>
    showLocateStatus(locateErrorMessage(error.code, window.isSecureContext))
  );
  locate.on('outofmaxbounds', () => showLocateStatus(OFF_CAMPUS_MESSAGE));
  locate.on('geolocate', () => {
    window.clearTimeout(hideLocateStatus);
    locateStatus.hidden = true;
  });

  map.addControl(locate, 'bottom-right');

   // MapLibre switches the button off when location is blocked, and again after a refusal. A tap on it
  // still reaches the browser, which answers straight away, and the message above then tells the person
  // what to do. So the button is kept usable, and nothing is shown until it is tapped.
  const locateButton = map.getContainer().querySelector<HTMLButtonElement>('.maplibregl-ctrl-geolocate');
  if (locateButton && 'geolocation' in navigator) {
    const FIND_MY_LOCATION = 'Find my location';
    const keepLocateButtonUsable = (): void => {
      if (locateButton.disabled) locateButton.disabled = false;
      if (locateButton.title !== FIND_MY_LOCATION) locateButton.title = FIND_MY_LOCATION;
      if (locateButton.getAttribute('aria-label') !== FIND_MY_LOCATION) {
        locateButton.setAttribute('aria-label', FIND_MY_LOCATION);
      }
    };
    new MutationObserver(keepLocateButtonUsable).observe(locateButton, {
      attributes: true,
      attributeFilter: ['disabled', 'title', 'aria-label'],
    });
  }

  if (document.fullscreenEnabled) {
    map.addControl(
      new FullscreenControl({ container: document.documentElement }),
      'bottom-right'
    );
  }

  function categoryColor(dark: boolean): ExpressionSpecification {
    return [
      'match',
      ['get', 'category'],
      ...Object.entries(CATEGORIES).flatMap(([key, entry]) => [key, dark ? entry.darkColor : entry.color]),
      dark ? '#a0aab4' : '#555555',
    ] as unknown as ExpressionSpecification;
  }

  function categoryIconSvg(iconMarkup: string, stroke: string, size = 48): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${iconMarkup}</svg>`;
  }

  let usingRemoteStyle = false;
  const previewReadiness = document.documentElement.dataset;

  function updatePreviewReadiness(): void {
    if (!previewPlaceId || !usingRemoteStyle) return;

    const styleLoaded = map.isStyleLoaded();
    const tilesLoaded = map.areTilesLoaded();
    const sourceLoaded = Boolean(map.getSource('openmaptiles')) && map.isSourceLoaded('openmaptiles');
    const roadFeatures = map.getLayer('road')
      ? map.queryRenderedFeatures({ layers: ['road'] }).length
      : 0;
    const buildingFeatures = map.getLayer('buildings')
      ? map.queryRenderedFeatures({ layers: ['buildings'] }).length
      : 0;

    previewReadiness.mapStyleLoaded = String(styleLoaded);
    previewReadiness.mapTilesLoaded = String(tilesLoaded);
    previewReadiness.mapSourceLoaded = String(sourceLoaded);
    previewReadiness.mapRoadFeatures = String(roadFeatures);
    previewReadiness.mapBuildingFeatures = String(buildingFeatures);
    if (styleLoaded && tilesLoaded && sourceLoaded && roadFeatures > 0 && buildingFeatures > 0) {
      previewReadiness.mapIdle = 'true';
    } else {
      delete previewReadiness.mapIdle;
    }
  }

  map.on('idle', () => {
    updatePreviewReadiness();
  });
  map.on('sourcedataloading', (event) => {
    if (previewPlaceId && usingRemoteStyle && event.sourceId === 'openmaptiles') {
      delete previewReadiness.mapIdle;
      previewReadiness.mapSourceLoaded = 'false';
    }
  });
  if (previewPlaceId) {
    map.on('error', (event) => {
      if (!usingRemoteStyle) return;
      previewReadiness.mapError = event.error.message;
      delete previewReadiness.mapIdle;
    });
  }

  function loadCategoryIcons(): void {
    const stroke = isDark ? '#0c0c0c' : '#ffffff';
    for (const [key, { icon }] of Object.entries(CATEGORIES)) {
      const id = `icon-${key}`;
      const image = new Image(48, 48);
      image.onload = () => {
        if (!map.getSource('places')) return;
        if (map.hasImage(id)) map.removeImage(id);
        map.addImage(id, image, { pixelRatio: 3 });
      };
      image.onerror = () => {
        // Places still render as plain dots if an icon fails to load.
      };
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(categoryIconSvg(icon, stroke))}`;
    }
  }

  const LABEL_ZOOM_FILTER: ExpressionSpecification = ['<=', ['get', '_importance'], ['step', ['zoom'], 1, 15, 3]];
  let openNowTimer: number | undefined;
  // The places from "Show all N on the map" or a list, until it's cleared.
  let searchHighlight: SearchHighlight | undefined;
  let notedHighlight: SearchHighlight | undefined;
  const searchNote = document.querySelector<HTMLElement>('#search-note')!;

  function applyMapFilters(): void {
    const enabled = categoryFilters.enabled();

    const categoryFilter: ExpressionSpecification = [
      'in',
      ['get', 'category'],
      ['literal', enabled],
    ];

    const activeNow = effectiveTime();
    const noteText = openNowNoteText(activeNow, holidays, Boolean(chosenTime));
    if (openNowNote.textContent !== noteText) openNowNote.textContent = noteText;
    const openIds = openNowOnly
      ? openPlaceIds(activeNow)
      : undefined;

    const openNowFilter: ExpressionSpecification | undefined = openIds
      ? ['in', ['get', 'id'], ['literal', openIds]]
      : undefined;

    const previewFilter: ExpressionSpecification | undefined = previewPlaceId
      ? ['!=', ['get', 'id'], previewPlaceId]
      : undefined;

    const filters: ExpressionSpecification[] = [categoryFilter];
    if (openNowFilter) filters.push(openNowFilter);
    if (previewFilter) filters.push(previewFilter);

    const combinedFilter: ExpressionSpecification =
      filters.length === 1 ? filters[0]! : ['all', ...filters];

    for (const layerId of ['places', 'place-icons', 'event-rings']) {
      if (map.getLayer(layerId)) {
        map.setFilter(layerId, combinedFilter);
      }
    }

    if (map.getLayer('closed-rings')) {
      const closedRingFilter: ExpressionSpecification = previewFilter
        ? ['all', categoryFilter, previewFilter]
        : categoryFilter;
      map.setFilter('closed-rings', closedRingFilter);
    }

    if (map.getLayer('place-labels')) {
      map.setFilter('place-labels', labelFilter(LABEL_ZOOM_FILTER, combinedFilter, searchHighlight));
    }
    applySearchHighlight();

    const openSet = openIds ? new Set(openIds) : undefined;
    syncFallbackLabels(openSet);
    syncSearchNote(openSet);
  }

  /** Fades the places a "Show all" search didn't find. Runs again when style.load re-adds the layers. */
  function applySearchHighlight(): void {
    const opacity = highlightOpacity(searchHighlight);
    if (map.getLayer('places')) {
      map.setPaintProperty('places', 'circle-opacity', opacity);
      map.setPaintProperty('places', 'circle-stroke-opacity', opacity);
    }
    if (map.getLayer('place-icons')) map.setPaintProperty('place-icons', 'icon-opacity', opacity);
    if (map.getLayer('event-rings')) map.setPaintProperty('event-rings', 'circle-stroke-opacity', opacity);
    if (map.getLayer('place-labels')) {
      map.setPaintProperty('place-labels', 'text-opacity', highlightOpacity(searchHighlight, 0.4));
      map.setLayoutProperty('place-labels', 'symbol-sort-key', labelSortKey(searchHighlight));
    }
  }

  /** Whether the legend and Open now let the map show this place. */
  function passesFilters(place: Place, openIds?: Set<string>): boolean {
    return categoryFilters.isEnabled(place.properties.category)
      && (!openIds || openIds.has(place.properties.id));
  }

  function syncSearchNote(openIds?: Set<string>): void {
    if (!searchHighlight) {
      searchNote.hidden = true;
      notedHighlight = undefined;
      return;
    }
    const { places: found, query, list } = searchHighlight;
    const { shown } = splitByFilters(found, (place) => passesFilters(place, openIds));
    const text = list ? listNoteText(list, shown.length) : searchNoteText(query, found.length, shown.length);
    const label = searchNote.querySelector('span');
    if (notedHighlight !== searchHighlight || !label) {
      notedHighlight = searchHighlight;
      searchNote.hidden = false;
      const span = document.createElement('span');
      span.textContent = text;
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.textContent = list ? 'Close' : 'Clear';
      clear.setAttribute('aria-label', list ? `Close ${list.name}` : 'Clear the places shown on the map');
      clear.addEventListener('click', () => {
        clearSearchHighlight();
        focusWhenNoChips().focus();
      });
      searchNote.replaceChildren(span, clear);
      const print = list
        ? (list.placeIds.length ? createPrintListButton(list) : undefined)
        : (() => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'search-print-results';
            button.textContent = 'Print results';
            button.setAttribute('aria-haspopup', 'dialog');
            button.setAttribute('aria-controls', 'print-picker');
            button.hidden = shown.length === 0;
            button.addEventListener('click', () => {
              const { shown: visible } = splitByFilters(found, (place) => passesFilters(place, currentOpenIds()));
              if (visible.length) openListPrint(new Set(visible.map((place) => place.properties.id)), button);
            });
            return button;
          })();
      if (print) clear.before(print);
      const save = list && createSaveListButton(list, (message) => {
        const saved = document.createElement('span');
        saved.textContent = message;
        clear.before(saved);
        clear.focus();
        positionBelowTitleCard();
      });
      if (save) clear.before(save);
    } else {
      if (label.textContent !== text) label.textContent = text;
      const printResults = searchNote.querySelector<HTMLButtonElement>('.search-print-results');
      if (printResults) printResults.hidden = shown.length === 0;
    }
  }

  function currentOpenIds(): Set<string> | undefined {
    return openNowOnly ? new Set(openPlaceIds(effectiveTime())) : undefined;
  }
  function isOpenUnderActiveFilter(place: Place): boolean {
    const openIds = currentOpenIds();
    return !openIds || openIds.has(place.properties.id);
  }

  /** The title card, legend and map buttons: the parts of the map that are covered. */
  function mapCovers(): DOMRect[] {
    return [mapTools, legend, ...map.getContainer().querySelectorAll<HTMLElement>('.maplibregl-ctrl')]
      .map((element) => element.getBoundingClientRect())
      .filter((c) => c.width && c.height); // skips hidden ones, like the north button
  }

  function showSearchResults(found: Place[], query: string): void {
    buildingRequest++;
    searchHighlight = { query, places: found };
    // An open popup would cover some of the matches. Close it with history,
    // so the address drops the old place too.
    opened.popup?.remove();
    leaveListLink();
    showHighlight(found);
  }

  /** Shows a list the way "Show all" shows a search. The address keeps its link, for Back and refresh. */
  function showList(list: SharedList, hash: string): void {
    hidePlaceNotFound();
    cancelMove?.();
    closePopupWithoutHistory();
    removePin({ updateHistory: false });
    rememberHash(hash);
    const found = list.placeIds.map((id) => findPlace(id)!);
    searchHighlight = { query: list.name, places: found, list: { ...list, hash } };
    showHighlight(found);
  }

  /** The address once a popup or pin closes: back to the list on the map, if there is one. */
  function closedUrl(): string {
    return searchHighlight?.list?.hash ?? clearedPlaceUrl(window.location);
  }

  function leaveListLink(): void {
    if (resolveListLink(window.location.hash, resolveSavedId)) rememberHash(clearedPlaceUrl(window.location));
  }

  function showHighlight(found: Place[]): void {
    applyMapFilters();
    positionBelowTitleCard();
    // On a phone, put the keyboard away so the map can be seen.
    if (lastInputWasTouch) map.getCanvas().focus({ preventScroll: true });

    const { shown } = splitByFilters(found, (place) => passesFilters(place, currentOpenIds()));
    const bounds = matchBounds(shown);
    if (!bounds) return;
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const camera = map.cameraForBounds(bounds, {
      padding: fitPadding(mapCovers(), { width, height }),
      maxZoom: 17,
      bearing: map.getBearing(),
    });
    if (!camera?.center || camera.zoom === undefined) return;
    const { lng, lat } = LngLat.convert(camera.center);
    cancelMove?.();
    cancelMove = moveMap(map, { center: [lng, lat], zoom: camera.zoom }, prefersReducedMotion(), () => {
      cancelMove = undefined;
    });
  }

  function clearSearchHighlight({ updateHistory = true } = {}): void {
    if (!searchHighlight) return;
    searchHighlight = undefined;
    if (updateHistory) leaveListLink();
    applyMapFilters();
    positionBelowTitleCard();
  }

  const { element: legend, refresh: refreshMapLegend } = renderLegend(places.features, applyMapFilters, { buildings: true });
  document.body.append(legend);

  let placeListController: { refresh: () => void } | undefined;
  let placeSearchController: { refresh: () => void } | undefined;

  function startOpenNowTimer(): number {
    let previous = openPlaceIds(effectiveTime());
    return window.setInterval(() => {
      applyMapFilters();
      const current = openPlaceIds(effectiveTime());
      if (current.length === previous.length && current.every((id, i) => id === previous[i])) return;
      previous = current;
      // The popup has its own status timer. Reopening it would interrupt keyboard users.
      placeListController?.refresh();
      if (document.activeElement === searchInput) placeSearchController?.refresh();
    }, 15_000);
  }

  function refreshOpenViews(): void {
    applyMapFilters();
    placeListController?.refresh();
    placeSearchController?.refresh();
    refreshPlacePopup();
    positionBelowTitleCard();
  }

  function syncMapTime(): void {
    lighting.setPreviewTime(chosenTime?.getTime() ?? null);
    syncMapToolbar(mapToolbar, true, openNowOnly);
    window.clearInterval(openNowTimer);
    openNowTimer = openNowOnly && !chosenTime ? startOpenNowTimer() : undefined;
    map.getSource<GeoJSONSource>('closed-places')?.setData(closedPlaces());
    refreshOpenViews();
  }

  syncMapToolbar(mapToolbar, true, openNowOnly);
  onMapTimeChange = syncMapTime;

  function addPlaces(): void {
    if (map.getSource('places')) return;
    loadCategoryIcons();
    const layers: LayerSpecification[] = [
      {
        id: 'places',
        type: 'circle',
        source: 'places',
        ...(previewPlaceId ? { filter: ['!=', ['get', 'id'], previewPlaceId] } : {}),
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 5, 18, 10],
          'circle-color': categoryColor(isDark),
          'circle-stroke-width': 2,
          'circle-stroke-color': isDark ? '#14181d' : '#ffffff',
        },
      },
      {
        id: 'place-icons',
        type: 'symbol',
        source: 'places',
        minzoom: 15.5,
        ...(previewPlaceId ? { filter: ['!=', ['get', 'id'], previewPlaceId] } : {}),
        layout: {
          'icon-image': ['concat', 'icon-', ['get', 'category']],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 15.5, 0.65, 18, 0.95],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
    ];
    if (usingRemoteStyle) {
      layers.push({
        id: 'place-labels',
        type: 'symbol',
        source: 'places',
        minzoom: 14,
        filter: previewPlaceId
          ? [
              'all',
              ['<=', ['get', '_importance'], ['step', ['zoom'], 1, 15, 3]],
              ['!=', ['get', 'id'], previewPlaceId],
            ]
          : ['<=', ['get', '_importance'], ['step', ['zoom'], 1, 15, 3]],
        layout: {
          'text-field': placeLabelTextField(currentLang),
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11, 16, 12],
          'text-variable-anchor': ['bottom', 'top', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
          'text-radial-offset': ['interpolate', ['linear'], ['zoom'], 14, 0.7, 16, 0.7, 18, 1.4],
          'text-justify': 'auto',
          'text-max-width': 10,
          'text-padding': 0,
          'text-optional': true,
          'symbol-sort-key': ['get', '_sortKey'],
        },
        paint: {
          'text-color': isDark ? '#e6edf3' : '#1f2a33',
          'text-halo-color': isDark ? '#0c0c0c' : '#ffffff',
          'text-halo-width': 1.5,
        },
      });
    }

    ensurePlaceLayers(
      () => Boolean(map.getSource('places')),
      (source) => map.addSource('places', source),
      (id) => Boolean(map.getLayer(id)),
      (layer) => map.addLayer(layer),
      { type: 'geojson', data: rankedPlaces } satisfies GeoJSONSourceSpecification,
      layers,
    );

    // A ring around each place with something on, drawn under its dot.
    map.addSource('event-places', { type: 'geojson', data: eventPlaces() });
    map.addLayer(
      {
        id: 'event-rings',
        type: 'circle',
        source: 'event-places',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 9, 18, 14],
          'circle-opacity': 0,
          'circle-stroke-width': 3,
          'circle-stroke-color': isDark ? '#ffa94d' : '#c2410c',
        },
      },
      'places',
    );

    // A red ring, a little bigger, around each closed place.
    map.addSource('closed-places', { type: 'geojson', data: closedPlaces() });
    refreshRoads();
    map.addLayer(
      {
        id: 'closed-rings',
        type: 'circle',
        source: 'closed-places',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 13, 18, 19],
          'circle-color': isDark ? '#f87171' : '#b91c1c',
          'circle-opacity': 0.2,
          'circle-stroke-width': 3,
          'circle-stroke-color': isDark ? '#f87171' : '#b91c1c',
        },
      },
      'places',
    );
  }

  const labels = rankedPlaces.features.map(place => {
    const element = document.createElement('span');
    element.className = 'fallback-label';
    element.dataset.category = place.properties.category;
    element.textContent = displayPlaceName(place, currentLang);
    return { place, element };
  });
  const fallback = fallbackLabels(map, labels, [mapTools, legend, searchResults]);

  onLanguageChange = () => {
    if (map.getLayer('place-labels')) {
      map.setLayoutProperty('place-labels', 'text-field', placeLabelTextField(currentLang));
    }
    savedPlacesUi?.refreshLabels();
    for (const { place, element } of labels) element.textContent = displayPlaceName(place, currentLang);
    for (const [id, { button }] of directoryRows) {
      const place = findPlace(id);
      if (place) button.textContent = displayPlaceName(place, currentLang);
    }
    // Only if its popup is open, not one that was closed or replaced by a pin.
    refreshPlacePopup();
    if (pin && pinCard) {
      const nearest = pinCard.getElement().querySelector('.dropped-pin-nearest');
      if (nearest) {
        nearest.textContent =
          describeNearestPlace(places.features, pin.point, (p) => displayPlaceName(p, currentLang)) ?? '';
      }
    }
    if (!placeDetails.hidden && fallbackPlace) {
      showPlaceDetails(fallbackPlace);
    }
  };

  function syncFallbackLabels(openIds?: Set<string>): void {
    if (usingRemoteStyle) return fallback.clear();
    const highlighted = searchHighlight && new Set(searchHighlight.places.map((place) => place.properties.id));
    fallback.show((place) => passesFilters(place, openIds), highlighted);
  }

  map.on('load', () => {
    addPlaces();
    applyMapFilters();
    void basemapLoader.load();
  });
  map.on('style.load', () => {
    pathButton.hidden = !noWebgl.hidden || !map.getLayer('walkways');
    const pitch = map.getLayer('buildings-3d') ? buildingPitch : 0;
    if (map.getPitch() !== pitch) map.setPitch(pitch);
    if (!usingRemoteStyle && map.getLayer('background')) {
      map.setPaintProperty('background', 'background-color', isDark ? '#1b222a' : '#e9e6df');
    }
    addPlaces();
    applyMapFilters();
    if (usingRemoteStyle) updateBasemapTheme();
    if (satelliteOn) showSatellite();
    lighting.styleLoaded(usingRemoteStyle);
    // Every new style starts with plain landmark blocks, so add the models to each one.
    if (usingRemoteStyle) void landmarkModels.then((pieces) => pieces && showLandmarkModels(map, pieces));
  });

  // Built once: with VITE_ESRI_KEY set at build time it's Esri, else Sentinel-2.
  const imagery = satelliteSource(import.meta.env.VITE_ESRI_KEY);
  // A new style drops the photos, so they are added again on every style.load.
  function showSatellite(): void {
    setSatellite(map, satelliteOn, isDark, () => {
      satelliteOn = false;
      saveSatellite(browserStorage(), false);
      syncSatelliteUi();
      showNotice('Satellite photos couldn\'t load, so this is the map instead.');
    }, imagery);
  }
  satelliteToggle.addEventListener('click', () => {
    satelliteOn = !satelliteOn;
    saveSatellite(browserStorage(), satelliteOn);
    syncSatelliteUi();
    if (map.getStyle()) showSatellite();
  });

  const retryButton = document.querySelector<HTMLButtonElement>('#try-again')!;
  const basemapLoader = new BasemapLoader({
    async fetchStyle(signal) {
      await checkTileAvailability(campusTileUrls(mapRoot), signal);
      return basemap(mapRoot, isDark, places.features);
    },
    async applyStyle(style) {
      delete previewReadiness.mapIdle;
      delete previewReadiness.mapError;
      delete previewReadiness.mapLoadError;
      usingRemoteStyle = true;
      fallback.clear();
      // The tile requests have already proved the service is available. Do
      // not wait for a render frame (which can pause in a background tab).
      // The style.load listener installs the places when MapLibre is ready.
      lighting.styleChanging();
      map.setStyle(style, { diff: false });
    },
    restoreFallback() {
      if (usingRemoteStyle) {
        usingRemoteStyle = false;
        delete previewReadiness.mapIdle;
        lighting.styleChanging();
        map.setStyle(FALLBACK_STYLE, { diff: false });
      }
    },
    setError(visible) {
      if (previewPlaceId) {
        if (visible) previewReadiness.mapLoadError = 'The basemap tile availability check failed';
        else delete previewReadiness.mapLoadError;
      }
      if (status.hidden === !visible) return;
      status.hidden = !visible;
    },
    setBusy(busy) {
      retryButton.disabled = busy;
    },
  });
  retryButton.addEventListener('click', () => void basemapLoader.load());

  const pathButton = document.querySelector<HTMLButtonElement>('#path-list-button')!;
  const pathDialog = document.querySelector<HTMLDialogElement>('#path-list')!;

  function selectPath(path: PathDetails, point: Coordinates, returnFocusTo: HTMLElement): void {
    showActions(false);
    cancelMove?.();
    closePopupWithoutHistory();
    removePin({ updateHistory: false });
    if (location.hash) rememberHash(closedUrl());
    if (returnFocusTo === pathButton || map.getZoom() < 18) {
      map.jumpTo({ center: point, zoom: Math.max(map.getZoom(), 18) });
    }
    showPopup(path, point, returnFocusTo);
  }

  function visiblePaths(from: ScreenPoint, radius?: number) {
    if (!map.getLayer('walkways')) return [];
    const options = { layers: ['walkways'] };
    const paths = radius ? map.queryRenderedFeatures([
      [from.x - radius, from.y - radius], [from.x + radius, from.y + radius],
    ], options) : map.queryRenderedFeatures(options);
    return pathsInView(paths, p => map.project([p[0]!, p[1]!]), from, radius)
      .map(({ point, ...path }) => ({ path, point: map.unproject([point.x, point.y]).toArray() }));
  }

  pathButton.addEventListener('click', () => {
    const list = pathDialog.querySelector('ul')!;
    list.replaceChildren();
    const paths = visiblePaths(map.project(map.getCenter()));
    for (const { path, point } of paths) {
      const nearest = places.features.reduce((a, b) =>
        distanceMeters(a.geometry.coordinates, point) <= distanceMeters(b.geometry.coordinates, point) ? a : b);
      const direction = directionBetween(nearest.geometry.coordinates, point);
      const button = document.createElement('button');
      button.type = 'button';
      const name = document.createElement('strong');
      name.textContent = path.steps === 'Unknown' ? path.title : path.steps === '1' ? '1 step' : path.steps + ' steps';
      button.append(name, ' ' + direction + ' of ' + displayPlaceName(nearest, currentLang));
      button.addEventListener('click', () => {
        pathDialog.close();
        selectPath(path, point, pathButton);
      });
      const item = document.createElement('li');
      item.append(button);
      list.append(item);
    }
    if (!paths.length) {
      const empty = document.createElement('li');
      empty.textContent = 'No path details in view. Try zooming out.';
      list.append(empty);
    }
    pathDialog.showModal();
  });

  function inspectPath(point: ScreenPoint, radius: number): void {
    const [hit] = visiblePaths(point, radius);
    if (hit) selectPath(hit.path, hit.point, map.getCanvas());
  }

  // Mouse clicks stay precise; nearby overlapping dots get a chooser.
  map.on('click', 'places', (event) => {
    if (lastInputWasTouch) return;
    if (mapTools.hidden || mapGestureMoved) {
      mapGestureMoved = false;
      return;
    }

    const clickedFeature = event.features?.[0];
    const clickedId = clickedFeature?.properties.id;
    const clickedPlace = findPlace(
      typeof clickedId === 'string' ? clickedId : undefined,
    );

    if (!clickedPlace || clickedFeature?.geometry.type !== 'Point') return;

    const clickedPoint = map.project(
      clickedFeature.geometry.coordinates as [number, number],
    );
    const overlapRadius = 12;

    const features = map.queryRenderedFeatures(
      [
        [clickedPoint.x - overlapRadius, clickedPoint.y - overlapRadius],
        [clickedPoint.x + overlapRadius, clickedPoint.y + overlapRadius],
      ],
      { layers: ['places'] },
    );

    const seen = new Set<string>();
    const dots: DotCandidate<Place>[] = [];

    for (const feature of features) {
      const id = feature.properties.id;
      if (
        typeof id !== 'string' ||
        seen.has(id) ||
        feature.geometry.type !== 'Point'
      ) continue;

      seen.add(id);
      const place = findPlace(id);
      if (!place) continue;

      const screen = map.project(
        feature.geometry.coordinates as [number, number],
      );
      dots.push({ value: place, point: { x: screen.x, y: screen.y } });
    }

    const result = findNearestDot(
      clickedPoint,
      dots,
      overlapRadius,
      overlapRadius,
    );
    const choices = result?.overlaps.map((dot) => dot.value) ?? [];

    if (choices.length > 1) {
      showPlaceChoices(
        choices,
        (place) => openPopup(place, map.getCanvas()),
        map.getCanvas(),
        (place) => displayPlaceName(place, currentLang),
      );
    } else {
      openPopup(clickedPlace, map.getCanvas());
    }
  });

  map.on('click', (event) => {
    if (mapTools.hidden || mapGestureMoved || !map.getLayer('places')) {
      mapGestureMoved = false;
      return;
    }
    if (!lastInputWasTouch) {
      if (!map.queryRenderedFeatures(event.point, { layers: ['places'] }).length) inspectPath(event.point, 6);
      return;
    }

    const hitRadius = 22;
    const features = map.queryRenderedFeatures(
      [
        [event.point.x - hitRadius, event.point.y - hitRadius],
        [event.point.x + hitRadius, event.point.y + hitRadius],
      ],
      { layers: ['places'] },
    );

    const seen = new Set<string>();
    const dots: DotCandidate<Place>[] = [];
    for (const feature of features) {
      const id = feature.properties.id;
      if (typeof id !== 'string' || seen.has(id) || feature.geometry.type !== 'Point') continue;
      seen.add(id);
      const place = findPlace(id);
      if (!place) continue;
      const screen = map.project(feature.geometry.coordinates as [number, number]);
      dots.push({ value: place, point: { x: screen.x, y: screen.y } });
    }

    const result = findNearestDot(event.point, dots, hitRadius);
    if (!result) return inspectPath(event.point, hitRadius);

    const choices = result.overlaps.map((dot) => dot.value);
    if (choices.length > 1) {
      showPlaceChoices(
        choices,
        (place) => openPopup(place, map.getCanvas()),
        map.getCanvas(),
        (place) => displayPlaceName(place, currentLang),
      );
    } else {
      openPopup(result.nearest.value, map.getCanvas());
    }
  });
  map.on('mouseenter', 'places', () => (map.getCanvas().style.cursor = 'pointer'));
  // A press close to a place's dot is meant for the dot, not for a pin.
  const DOT_HIT_PX = 12;
  function isOnPlaceDot({ x, y }: ScreenPoint, radius = DOT_HIT_PX): boolean {
    if (!map.getLayer('places')) return false;
    return map.queryRenderedFeatures(
      [[x - radius, y - radius], [x + radius, y + radius]],
      { layers: ['places'] },
    ).length > 0;
  }
  map.on('mouseleave', 'places', () => (map.getCanvas().style.cursor = ''));

  const opened = new OpenedPlace<Popup>();
  let cancelMove: (() => void) | undefined;
  let suppressCloseHistory = false;

  function closePopupWithoutHistory(): void {
    buildingRequest++;
    const previous = opened.popup;
    if (!previous) return;
    suppressCloseHistory = true;
    previous.remove();
    suppressCloseHistory = false;
  }

  function selectPlace(place: Place, returnFocusTo: HTMLElement): void {
    showActions(false);
    if (!noWebgl.hidden) return openFallbackPlace(place);
    cancelMove?.();
    closePopupWithoutHistory();
    cancelMove = moveMap(
      map,
      { center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) },
      prefersReducedMotion(),
      () => openPopup(place, returnFocusTo),
    );
  }
  placeListController = setUpPlaceList(
    listButton,
    listDialog,
    places.features,
    namedLists,
    (place) => selectPlace(place, listButton),
    {
      // While the map is interrupted only the list of places is on screen.
      available: () => noWebgl.hidden === true,
      show({ name, placeIds }) {
        showActions(false);
        showList({ name, placeIds: [...placeIds], skipped: 0 }, formatListHash(name, placeIds));
        map.getCanvas().focus({ preventScroll: true });
      },
    },
    (list, opener) => openListPrint(new Set(list.placeIds), opener),
    (p) => displayPlaceName(p, currentLang),
    isOpenUnderActiveFilter,
    myRooms,
  );
  renderRoads = (roads, selected) => drawClosedRoads(map, roads, selected, isDark);
  setUpEventLists(selectPlace, road => selectMapped(road, closedButton));

  const addButton = document.querySelector<HTMLButtonElement>('#add-place-button')!;
  const contextStatus = document.querySelector<HTMLElement>('#context-status')!;
  watchMapContext(map, (visible) => {
    mapElement.inert = visible;
    pathButton.hidden = visible || !map.getLayer('walkways');
    if (visible) pathDialog.close();
    legend.hidden = addButton.hidden = visible;
    // Keep unsaved edits even when browser storage is blocked.
    const editor = document.getElementById('place-editor');
    if (editor) {
      editor.inert = visible;
      mapTools.hidden = !visible;
    }
    if (visible) {
      cancelMove?.();
      listPicker.close();
      // The address keeps a list's link, so the text view and the recovered map can show it.
      clearSearchHighlight({ updateHistory: false });
      closePopupWithoutHistory();
      listDialog.close();
      showActions(false);
      window.clearInterval(openNowTimer);
      contextStatus.textContent = 'Map interrupted. Search or choose a place below while the map recovers.';
      showTextView();
      syncFallbackFromLocation();
    } else {
      const focusedList = listPicker.open || noWebgl.contains(document.activeElement);
      listPicker.close();
      contextStatus.textContent = '';
      clearFallbackPlace();
      clearFallbackPin();
      noWebgl.hidden = true;
      refreshMapLegend();
      syncMapTime();
      if (editor) editor.querySelector<HTMLButtonElement>('#close-editor')?.focus();
      else {
        restoreSelection(focusedList);
        restorePin();
      }
    }
  });

  function restoreSelection(focusedList: boolean): void {
    const { place, building } = placeFromLocation();
    if (building) return void openLinkedBuilding(building, selectMapped);
    if (place) {
      map.jumpTo({ center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) });
      openPopup(place, map.getCanvas(), { updateHistory: false, focus: document.activeElement !== searchInput });
      return;
    }
    const list = listFromLocation();
    if (list) showList(list, window.location.hash);
    if (focusedList) map.getCanvas().focus();
  }

  /** The pin can be removed or changed in the list while the map is away. */
  function restorePin(): void {
    const found = pinFromHash(window.location.hash);
    if (!found) return removePin({ updateHistory: false });
    if ('error' in found || !pin || formatPinHash(found.pin) !== formatPinHash(pin)) showFoundPin(found, map.getCanvas(), { updateHistory: false });
  }

  const selectionHold = new SelectionHold(() => {
    buildingRequest++;
    cancelMove?.();
    opened.popup?.remove();
    // The address keeps the pin, so that it comes back when the editor closes.
    removePin({ updateHistory: false });
  }, showLocation);

  addButton.hidden = false;
  addButton.addEventListener('click', async () => {
    addButton.disabled = true;
    try {
      const { openPlaceEditor } = await import('./place-editor.ts');
      if (!noWebgl.hidden) return;
      mapTools.hidden = true;
      selectionHold.start();
      openPlaceEditor(map, places.features, () => {
        mapTools.hidden = false;
        showActions(true);
        addButton.focus();
        selectionHold.end();
      });
    } catch {
      selectionHold.end();
      mapTools.hidden = false;
      addButton.textContent = 'Retry loading place editor';
    } finally {
      addButton.disabled = false;
    }
  });

  let lastInputWasTouch = false;
  let mapGestureMoved = false;
  const mapPointers = new Map<number, { x: number; y: number }>();
  const mapCanvasContainer = map.getCanvasContainer();

  mapCanvasContainer.addEventListener('pointerdown', (event) => {
    if (mapPointers.size === 0) mapGestureMoved = false;
    mapPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (mapPointers.size > 1) mapGestureMoved = true;
  });

  document.addEventListener('pointermove', (event) => {
    const start = mapPointers.get(event.pointerId);
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
      mapGestureMoved = true;
    }
  }, true);

  const finishMapPointer = (event: PointerEvent) => mapPointers.delete(event.pointerId);
  document.addEventListener('pointerup', finishMapPointer, true);
  document.addEventListener('pointercancel', finishMapPointer, true);

  // Track input before the popup handles a tap or Escape.
  document.addEventListener(
    'pointerdown',
    (event) => {
      lastInputWasTouch = event.pointerType === 'touch';
    },
    { capture: true },
  );
  document.addEventListener(
    'keydown',
    () => {
      lastInputWasTouch = false;
    },
    { capture: true },
  );

  function selectMapped(feature: MappedBuilding | MapResult | RoadClosure, returnFocusTo: HTMLElement = searchInput): void {
    showActions(false);
    if (!noWebgl.hidden) return openFallbackFeature(feature);
    cancelMove?.();
    hidePlaceNotFound();
    closePopupWithoutHistory();
    removePin({ updateHistory: false });
    if (!('kind' in feature) && !('line' in feature)) {
      rememberHash(buildingHash(feature.osm));
      // Before the map moves, as the chips can make the title card taller.
      savedPlacesUi?.opened(savedBuilding(feature));
    } else if (location.hash) rememberHash(closedUrl());

    const bounds = new LngLatBounds();
    const geometry = 'line' in feature ? roadGeometry(feature) : feature.geometry;
    if (geometry.type === 'Point') {
      map.jumpTo({ center: geometry.coordinates, zoom: 18 });
      showPopup(feature, geometry.coordinates, returnFocusTo);
      return;
    }
    const lines = geometry.type === 'MultiLineString' ? geometry.coordinates : polygons(geometry).map(part => part[0]!);
    for (const line of lines) for (const point of line) bounds.extend(point);
    const controls = isCompact() ? mapTools.getBoundingClientRect().bottom + legend.offsetHeight : 0;
    const top = Math.max(190, controls + 120);
    map.fitBounds(bounds, {
      maxZoom: 17, duration: 0, pitch: 0,
      padding: { top: Math.min(top, mapElement.clientHeight * 0.55), bottom: 80, left: 48, right: 48 },
    });
    const point: Coordinates = geometry.type === 'MultiLineString'
      ? lines.flat().reduce((a, b) => b[1] > a[1] ? b : a)
      : [bounds.getCenter().lng, bounds.getNorth()];
    showPopup(feature, point, returnFocusTo);
  }

  function openSavedBuilding(id: string, chip: HTMLButtonElement): void {
    const osm = savedBuildingOsm(id);
    showActions(false);
    rememberHash(buildingHash(osm));
    if (!noWebgl.hidden) return syncFallbackFromLocation();
    // Loading can take a while or fail, so don't leave the last selection open meanwhile.
    hidePlaceNotFound();
    cancelMove?.();
    closePopupWithoutHistory();
    removePin({ updateHistory: false });
    void openLinkedBuilding(osm, (building) => selectMapped(building, chip));
  }

  placeSearchController = setUpPlaceSearch(
    searchInput,
    searchClear,
    searchResults,
    searchStatus,
    places.features,
    (place) => selectPlace(place, searchInput),
    (code) => {
      showActions(false);
      showFoundPin(lookUpPin(code), searchInput);
    },
    (p) => displayPlaceName(p, currentLang),
    {
      // While the map is interrupted only the list of places is on screen.
      available: () => noWebgl.hidden === true,
      show: showSearchResults,
      reset: () => clearSearchHighlight(),
    },
    isOpenUnderActiveFilter,
    { load: loadBuildings, choose: selectMapped },
    { load: loadRooms, choose(room) {
      cancelMove?.();
      closePopupWithoutHistory();
      closePinCard();
      openRoom(room);
    } },
    { load: () => loadMapIndex('map-search.json'), choose: selectMapped },
    { all: events, choose(event) {
      showActions(false);
      rememberHash(formatEventHash(event.id));
      if (noWebgl.hidden) showLocation(searchInput);
      else syncFallbackFromLocation();
    } },
    placeSearchStatus,
  );
  savedPlacesUi = setUpSavedPlaces(
    savedPlaces, savedContainer, places.features, selectPlace, focusWhenNoChips,
    (p) => displayPlaceName(p, currentLang), openSavedBuilding,
  );
  refreshSavedBuildings();

  // Repaint the existing style instead of replacing the vector source on every theme change.
  function updateBasemapTheme(): void {
    for (const layer of basemap(mapRoot, isDark, places.features).layers) {
      if (!map.getLayer(layer.id) || !('paint' in layer) || !layer.paint) continue;
      for (const [name, value] of Object.entries(layer.paint)) {
        map.setPaintProperty(layer.id, name as Parameters<MapLibreMap['setPaintProperty']>[1], value);
      }
    }
  }

  onThemeChange = () => {
    if (!map.getSource('places')) {
      map.once('style.load', () => onThemeChange?.());
      return;
    }
    if (satelliteOn) showSatellite();
    if (map.getLayer('background')) {
      map.setPaintProperty('background', 'background-color', isDark ? '#1b222a' : '#e9e6df');
    }
    if (map.getLayer('places')) {
      map.setPaintProperty('places', 'circle-color', categoryColor(isDark));
      map.setPaintProperty('places', 'circle-stroke-color', isDark ? '#14181d' : '#ffffff');
    }
    if (map.getLayer('place-labels')) {
      map.setPaintProperty('place-labels', 'text-color', isDark ? '#e6edf3' : '#1f2a33');
      map.setPaintProperty('place-labels', 'text-halo-color', isDark ? '#0c0c0c' : '#ffffff');
    }
    if (map.getLayer('event-rings')) {
      map.setPaintProperty('event-rings', 'circle-stroke-color', isDark ? '#ffa94d' : '#c2410c');
    }
    if (map.getLayer('closed-rings')) {
      map.setPaintProperty('closed-rings', 'circle-stroke-color', isDark ? '#f87171' : '#b91c1c');
      map.setPaintProperty('closed-rings', 'circle-color', isDark ? '#f87171' : '#b91c1c');
    }
    refreshRoads();
    updateBuildingHighlightTheme(map, isDark);
    loadCategoryIcons();
    if (usingRemoteStyle) updateBasemapTheme();
    lighting.refresh();
  };

  /** The places that have something on. */
  function eventPlaces(): PlaceCollection {
    return { ...places, features: places.features.filter((place) => eventWatch.at(place.properties.id)) };
  }

  /** The places with a red ring: closed at the effective time, or closed on the previewed day. A closure that hasn't started has none. */
  function closedPlaces(): PlaceCollection {
    const now = effectiveTime().getTime();
    const ids = new Set(shownClosures.filter(c => (previewDay && !chosenTime) || isOnNow(c, now)).map(c => c.place));
    return { ...places, features: places.features.filter(place => ids.has(place.properties.id)) };
  }

  redrawMapEvents = () => {
    map.getSource<GeoJSONSource>('event-places')?.setData(eventPlaces());
    map.getSource<GeoJSONSource>('closed-places')?.setData(closedPlaces());
    if (openNowOnly) applyMapFilters();
    const { popup, place } = opened;
    const root = popup?.isOpen() ? popup.getElement().querySelector<HTMLElement>('.place') : undefined;
    if (!root || !popup || !place) return;
    replaceClosed(root, place, root.querySelector('.place-category')!);
    replaceEvents(root, place, root.querySelector('.place-category')!, root);
    keepPopupClear(popup);
  };

  const GAP = 8;

  /** What a popup that can't clear everything still has to stay clear of. The small map controls may overlap it. */
  function wholeOnScreenCovers(): DOMRect[][] {
    const card = mapTools.getBoundingClientRect();
    return [[card, legend.getBoundingClientRect()], [card]].map((covers) => covers.filter((c) => c.width && c.height));
  }

  /** How far the popup must move to be on screen and clear of the map overlays. */
  function measurePopupShift(popup: Popup, fullOnly = false): [number, number] | undefined {
    const element = popup.getElement();
    const box = element.getBoundingClientRect();
    const title = element.querySelector('.place h2')!.getBoundingClientRect();
    const close = element.querySelector('.maplibregl-popup-close-button')!.getBoundingClientRect();
    const essential = {
      left: Math.min(title.left, close.left),
      top: Math.min(title.top, close.top),
      right: Math.max(title.right, close.right),
      bottom: Math.max(title.bottom, close.bottom),
    };
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const covers = mapCovers();
    // Panning moves the popup and doors together. Prefer keeping both visible.
    const entrances = [...map.getContainer().querySelectorAll('.maplibregl-marker.entrance-badge')]
      .map(marker => marker.getBoundingClientRect());
    if (entrances.length) {
      const shift = fullPopupShift(box, covers, { width, height }, GAP, entrances);
      if (shift) return shift;
    }
    return fullOnly
      ? fullPopupShift(box, covers, { width, height }, GAP)
      : popupShift(box, essential, covers, { width, height }, GAP, wholeOnScreenCovers());
  }

  /** Moves the map just enough to show the whole popup. */
  function keepPopupClear(popup: Popup): void {
    // The Categories card follows the title card a frame late. Place it now, or the popup is measured against its old spot.
    positionBelowTitleCard();
    // An already clear full-width popup needs no camera or anchor adjustment.
    // A narrower popup must recheck the normal width when the overlays change.
    if (popup.getMaxWidth() === `${POPUP_WIDTH}px`) {
      const shift = measurePopupShift(popup, true);
      if (shift && Math.abs(shift[0]) < 1 && Math.abs(shift[1]) < 1) return;
    }

    const card = mapTools.getBoundingClientRect();
    const top = Math.ceil(card.bottom) + GAP;
    popup.setPadding({ top, bottom: 0, left: 0, right: 0 });
    // Start from the popup's natural height.
    const content = popup.getElement().querySelector<HTMLElement>('.maplibregl-popup-content');
    if (content) content.style.maxHeight = '';

    const fit = () =>
      fitPopupWidth(
        (width) => {
          const maxWidth = `${width}px`;
          if (popup.getMaxWidth() !== maxWidth) popup.setMaxWidth(maxWidth);
        },
        (fullOnly) => measurePopupShift(popup, fullOnly),
      );
    let shift = fit();
    if (content && !measurePopupShift(popup, true)) {
      // If the whole popup can't clear everything, it scrolls inside so that it fits below the title card.
      // On landscape phones, compact tools sit to the left of the popup rather than above it.
      // The 12 px is the popup's tip.
      const landscapePhone = window.matchMedia('(max-width: 800px) and (max-height: 500px) and (orientation: landscape)').matches;
      // In portrait, stay below the closed Categories card too, or it covers the close button.
      // An open one is too tall to make room for.
      const categories = legend.getBoundingClientRect().bottom;
      const belowCategories = categories < map.getContainer().clientHeight / 3 ? Math.ceil(categories) + GAP : top;
      const clearance = landscapePhone ? 56 : Math.max(top, belowCategories);
      const room = map.getContainer().clientHeight - clearance - GAP - 12;
      content.style.maxHeight = `${Math.max(room, 100)}px`;
      shift = fit();
    }
    if (!shift || (Math.abs(shift[0]) < 1 && Math.abs(shift[1]) < 1)) return;

    // The popup can flip to another side of its dot as the map moves, so measure again after each step.
    const from = map.getCenter();

    // Bring the dot out from under the card too.
    const dot = map.project(popup.getLngLat());
    if (dot.x < card.right + GAP && dot.y < top) map.panBy([0, dot.y - top], { duration: 0 });
    for (let step = 0; step < 6; step++) {
      const shift = measurePopupShift(popup);
      if (!shift) break;
      const [x, y] = shift;
      if (Math.abs(x) < 1 && Math.abs(y) < 1) break;
      map.panBy([-x, -y], { duration: 0 });
      // MapLibre redraws the popup later, so place it now, or the next step measures where it was.
      popup.setLngLat(popup.getLngLat());
    }

    // Go back and glide there, so the move is easy to follow.
    const to = map.getCenter();
    if (from.lng === to.lng && from.lat === to.lat) return;
    map.jumpTo({ center: from });
    map.easeTo({ center: to, duration: 300 });
  }

  // Pin state comes before openPopup, which closes the pin card: a place
  // link opened on load calls it before the pin code below has run.
  let pin: DroppedPin | undefined;
  let pinMarker: Marker | undefined;
  let pinCard: Popup | undefined;

  // Redrawing the current place is not a new visit, even after recents were cleared.
  function refreshPlacePopup(): void {
    const place = opened.place;
    if (!place) return;
    closePopupWithoutHistory();
    showPopup(place, place.geometry.coordinates, map.getCanvas(), false);
  }

  function openPopup(
    place: Place,
    returnFocusTo: HTMLElement,
    { updateHistory = true, focus = true }: { updateHistory?: boolean; focus?: boolean } = {},
  ): void {
    hidePlaceNotFound();
    closePopupWithoutHistory();
    closePinCard();

    if (updateHistory) rememberPlace(place);

    // Before the popup is placed, as the chips can make the title card taller.
    savedPlacesUi?.opened(place);
    showPopup(place, place.geometry.coordinates, returnFocusTo, focus);
  }

  function showPopup(
    target: Place | MappedBuilding | MapResult | PathDetails | RoadClosure,
    point: Coordinates,
    returnFocusTo: HTMLElement,
    focus = true,
  ): void {
    const place = 'properties' in target ? target : undefined;
    const { element: content, cleanup } = 'properties' in target
      ? popupContent(target)
      : { element: mappedContent(target), cleanup: undefined };
    // MapLibre would focus the close button, skipping the place details for screen readers.
    const popup = new Popup({
      offset: 12, maxWidth: `${POPUP_WIDTH}px`, focusAfterOpen: false,
      anchor: 'name' in target || 'line' in target ? 'bottom' : undefined,
    })
      .setLngLat(point)
      .setDOMContent(content)
      .addTo(map);
    opened.opened(popup, place);
    fallback.select(place?.properties.id);

    keepPopupClear(popup);
    // Opening the legend or changing the title card can move either overlay
    // without a map resize. Recheck after their new layout has been applied.
    let frame: number | undefined;
    const onResize = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (opened.popup === popup) keepPopupClear(popup);
      });
    };
    const watched = [legend, mapTools, popup.getElement()];
    const dimensions = () => watched.map((element) => {
      const box = element.getBoundingClientRect();
      return `${box.width}/${box.height}`;
    }).join(';');
    let previousDimensions = dimensions();
    const overlayObserver = new ResizeObserver(() => {
      const next = dimensions();
      if (previousDimensions === next) return;
      previousDimensions = next;
      onResize();
    });
    for (const element of watched) overlayObserver.observe(element);
    // Opening "Weekly hours" or "Nearby" makes the popup taller.
    const disclosures = content.querySelectorAll('.weekly-hours, .place-nearby');
    disclosures.forEach((details) => details.addEventListener('toggle', onResize));
    map.on('resize', onResize);
    map.on('pitchend', onResize);
    popup.on('close', () => {
      overlayObserver.disconnect();
      disclosures.forEach((details) => details.removeEventListener('toggle', onResize));
      map.off('resize', onResize);
      map.off('pitchend', onResize);
      if (frame !== undefined) cancelAnimationFrame(frame);
    });

    const showEntrances = place && entranceMarkers(map, popup, content, onResize, Marker);

    // The local fallback style has no building tiles to highlight; wait for it if still loading.
    let clearHighlight = 'kind' in target ? highlightResult(map, target)
      : 'name' in target ? highlightOutline(map, target) : undefined;
    if ('line' in target) {
      openRoad = { road: target, close: () => popup.remove() };
      refreshRoads();
      clearHighlight = () => {
        openRoad = undefined;
        refreshRoads();
      };
    }
    if ('steps' in target) {
      map.setGlobalStateProperty('selectedPath', target.osm);
      clearHighlight = () => {
        if (map.getLayer('selected-path')) map.setGlobalStateProperty('selectedPath', '');
      };
    }
    const startHighlight = (): void => {
      if (!place || !showEntrances) return;
      if (clearHighlight || opened.popup !== popup || !usingRemoteStyle || !map.getSource('openmaptiles')) return;
      map.off('idle', startHighlight);
      clearHighlight = highlightBuilding(map, place.geometry.coordinates, showEntrances, place.properties.buildings);
    };
    startHighlight();
    if (!clearHighlight) map.on('idle', startHighlight);

    popup.on('close', () => {
      cleanup?.();
      map.off('idle', startHighlight);
      clearHighlight?.();
      if (opened.closed(popup)) {
        fallback.select();
        const selection = placeFromLocation();
        if (!suppressCloseHistory && window.location.hash && (selection.place || selection.building)) {
          history.pushState(null, '', closedUrl());
          lastHandledHash = window.location.hash;
        }
      }
      // Focus falls back to body when popup content was focused.
      if (document.activeElement !== document.body) return;
      // Refocusing the search input after a tap can cover the map with the on-screen keyboard.
      const target = lastInputWasTouch && returnFocusTo === searchInput ? map.getCanvas() : returnFocusTo;
      if ((target === listButton || target === pathButton || target === closedButton) && titlePanel.hidden) moreButton.focus();
      // A chip can be gone by now, cleared or pushed out by newer places.
      else if (!target.isConnected) focusWhenNoChips().focus();
      else target.focus();
    });
    // Scrolling to an off-screen popup would move the map, so focus without scrolling.
    if (focus) content.focus({ preventScroll: true });
  }

  if (initialPlace) {
    openPopup(initialPlace, map.getCanvas(), { updateHistory: false });
  } else if (initialNotice) {
    showNotice(initialNotice);
  }
  const initialList = listFromLocation();
  if (initialList) showList(initialList, window.location.hash);

  function syncFromLocation(): void {
    restoreTimeFromLocation();
    if (window.location.hash === lastHandledHash) return;
    lastHandledHash = window.location.hash;
    if (!noWebgl.hidden) return syncFallbackFromLocation();
    selectionHold.addressChanged();
  }

  /** Shows the selection in the address and clears the previous selection. */
  function showLocation(returnFocusTo: HTMLElement = map.getCanvas()): void {
    if (openLinkedRoom(window.location.hash, returnFocusTo)) {
      hidePlaceNotFound();
      return;
    }
    closeActiveRoom();
    const linkedPin = pinFromHash(window.location.hash);
    if (linkedPin) {
      showFoundPin(linkedPin, map.getCanvas(), { updateHistory: false });
      return;
    }
    removePin({ updateHistory: false });

    const list = listFromLocation();
    if (list) return showList(list, window.location.hash);

    const { place, building, notice } = placeFromLocation();
    if (!place) {
      cancelMove?.();
      closePopupWithoutHistory();
      // Back to before the list was opened. A search stays until it's cleared.
      if (searchHighlight?.list) clearSearchHighlight({ updateHistory: false });
      if (notice) showNotice(notice);
      else hidePlaceNotFound();
      if (building) void openLinkedBuilding(building, selectMapped);
      return;
    }

    hidePlaceNotFound();
    cancelMove?.();
    closePopupWithoutHistory();
    cancelMove = moveMap(
      map,
      { center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) },
      prefersReducedMotion(),
      () => openPopup(place, returnFocusTo, { updateHistory: false }),
    );
  }

  window.addEventListener('popstate', syncFromLocation);
  window.addEventListener('hashchange', syncFromLocation);

  // Dropped pin: one at a time, at the centre of its DIGIPIN cell.
  // The marker is a 41 px tall teardrop with its tip on the spot, so the card
  // opens clear of it on whichever side MapLibre puts the card.
  const PIN_CARD_OFFSET = {
    top: [0, 4],
    'top-left': [4, 4],
    'top-right': [-4, 4],
    bottom: [0, -44],
    'bottom-left': [4, -44],
    'bottom-right': [-4, -44],
    left: [16, -22],
    right: [-16, -22],
    center: [0, 0],
  } satisfies Record<string, [number, number]>;
  function closePinCard(): void {
    const card = pinCard;
    pinCard = undefined;
    card?.remove();
  }

  function removePin({ updateHistory = true }: { updateHistory?: boolean } = {}): void {
    if (!pin) return;
    closePinCard();
    pinMarker?.remove();
    pinMarker = undefined;
    pin = undefined;
    if (updateHistory && pinFromHash(window.location.hash)) {
      history.pushState(null, '', closedUrl());
      lastHandledHash = window.location.hash;
    }
  }

  function dropPin(
    next: DroppedPin,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    hidePlaceNotFound();
    cancelMove?.();
    closePopupWithoutHistory();
    removePin({ updateHistory: false });
    pin = next;
    const marker = new Marker({ color: '#c62828' }).setLngLat(next.point).addTo(map);
    const markerElement = marker.getElement();
    markerElement.setAttribute('role', 'button');
    markerElement.setAttribute('aria-label', `${next.name ? `${next.name}, dropped` : 'Dropped'} pin, DIGIPIN ${formatDigipin(next.code)}`);
    markerElement.tabIndex = 0;
    const reopen = (event: Event) => {
      event.stopPropagation();
      if (pin === next && !pinCard) openPinCard(next, markerElement);
    };
    markerElement.addEventListener('click', reopen);
    markerElement.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') reopen(event);
      if (event.key === 'Escape') removePin();
    });
    pinMarker = marker;
    openPinCard(next, returnFocusTo, { updateHistory });
  }

  function openPinCard(
    shown: DroppedPin,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    closePopupWithoutHistory();
    closePinCard();
    if (updateHistory) {
      const nextHash = formatPinHash(shown);
      if (window.location.hash !== nextHash) history.pushState(null, '', nextHash);
      lastHandledHash = window.location.hash;
    }

    const content = pinCardContent(
      shown,
      places.features,
      createPinLinkControl(shown),
      {
        onRename: (name) => dropPin(renamePin(shown, name), returnFocusTo, { updateHistory: false }),
        onRemove: () => removePin(),
        onResize: () => keepPopupClear(card),
      },
      (p) => displayPlaceName(p, currentLang),
    );

    const card = new Popup({ offset: PIN_CARD_OFFSET, maxWidth: `${POPUP_WIDTH}px`, focusAfterOpen: false, closeOnClick: false })
      .setLngLat(shown.point)
      .setDOMContent(content)
      .addTo(map);
    pinCard = card;
    keepPopupClear(card);
    card.getElement().addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        removePin();
      }
    });
    card.on('close', () => {
      if (pinCard === card) pinCard = undefined;
      if (!content.contains(document.activeElement) && document.activeElement !== document.body) return;
      // Removing the pin also removes its marker, so fall back to the map.
      const target = returnFocusTo.isConnected ? returnFocusTo : map.getCanvas();
      const touchTarget = lastInputWasTouch && target === searchInput ? map.getCanvas() : target;
      touchTarget.focus({ preventScroll: true });
    });
    content.focus({ preventScroll: true });
  }

  function showPin(
    next: DroppedPin,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    cancelMove?.();
    closePopupWithoutHistory();
    cancelMove = moveMap(
      map,
      { center: next.point, zoom: Math.max(map.getZoom(), 18) },
      prefersReducedMotion(),
      () => dropPin(next, returnFocusTo, { updateHistory }),
    );
  }

  /** Shows a pin from a link or a typed DIGIPIN, or says why it can't. */
  function showFoundPin(
    found: PinLookup,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    if (!noWebgl.hidden) return openFallbackPin(found, updateHistory);
    if ('error' in found) {
      cancelMove?.();
      closePopupWithoutHistory();
      removePin({ updateHistory: false });
      showNotice(found.error);
      return;
    }
    showPin(found.pin, returnFocusTo, { updateHistory });
  }

  function dropPinAt(point: ScreenPoint): void {
    if (mapTools.hidden) return;
    const { lng, lat } = map.unproject([point.x, point.y]);
    const next = pinAt([lng, lat]);
    if (next) dropPin(next, map.getCanvas());
  }

  const longPress = createLongPress({
    canStart: (point) => !mapTools.hidden && !isOnPlaceDot(point, lastInputWasTouch ? 22 : DOT_HIT_PX),
    onLongPress: (point) => {
      navigator.vibrate?.(15);
      dropPinAt(point);
    },
  });
  listenForLongPress(map.getCanvasContainer(), longPress);
  map.on('movestart', () => longPress.cancel());
  map.on('contextmenu', (event) => {
    event.preventDefault();
    // A long press on a phone can also send contextmenu; the long press handles it.
    if (lastInputWasTouch || isOnPlaceDot(event.point)) return;
    dropPinAt(event.point);
  });
  // One global Escape handler closes the topmost open overlay from anywhere
  // on the map or page, while leaving typing inside search or the place editor alone.
  document.addEventListener('keydown', (event) => {
    const openDialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
    const otherDialogOpen = [...openDialogs].some((dialog) => dialog !== listDialog);
    const inSearchBox = event.target === searchInput || event.composedPath().includes(searchInput);
    const action = resolveGlobalEscape({
      key: event.key,
      defaultPrevented: event.defaultPrevented,
      isComposing: event.isComposing,
      inSearchBox,
      inPlaceEditor: eventInside(event, '#place-editor'),
      inEditable: isEditableEscapeTarget(event),
      otherDialogOpen,
      listDialogOpen: listDialog.open,
      mapVisible: noWebgl.hidden === true,
      popupOpen: Boolean(opened.popup),
      searchHighlightOpen: Boolean(searchHighlight),
      pinOpen: Boolean(pin),
    });
    if (action === 'none') return;
    event.preventDefault();
    if (action === 'close-list') {
      listDialog.close();
      (titlePanel.hidden ? moreButton : listButton).focus();
    } else if (action === 'close-popup') {
      opened.popup?.remove();
    } else if (action === 'clear-search-highlight') {
      clearSearchHighlight();
    } else if (action === 'remove-pin') {
      removePin();
    }
  });

  pinButton.hidden = false;
  pinButton.addEventListener('click', () => {
    showActions(false);
    const center = map.getCenter();
    const next = pinAt([center.lng, center.lat]);
    if (next) dropPin(next, pinButton);
  });

  const initialPin = pinFromHash(window.location.hash);
  if (initialPin) showFoundPin(initialPin, map.getCanvas(), { updateHistory: false });

  function popupContent(place: Place): { element: HTMLElement; cleanup?: () => void } {
    const { category, opening_hours, osm } = place.properties;
    const shownName = displayPlaceName(place, currentLang);
    const { label, color, darkColor, icon } = CATEGORIES[category];
    const root = document.createElement('div');
    root.className = 'place';
    root.tabIndex = -1;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', `${shownName}, ${label}`);

    const title = document.createElement('h2');
    title.textContent = shownName;
    const tag = document.createElement('p');
    tag.className = 'place-category';
    tag.style.setProperty('--dot-light', color);
    tag.style.setProperty('--dot-dark', darkColor);

    const badge = document.createElement('span');
    badge.className = 'place-icon';
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = categoryIconSvg(icon, 'currentColor', 12);
    tag.append(badge, label);
    root.append(title, tag);
    const photo = placePhoto(place.properties.id);
    if (photo) root.append(photo);

    const closed = placeClosedNote(place);
    if (closed) root.append(closed);

    const list = placeEvents(place);
    if (list) root.append(list);

    let popupClosed = false;
    appendOsmLink(root, osm);
    const actions = createPlaceActions(place);
    root.append(actions);
    attachRoomsAction(actions, place, () => !popupClosed);
    const hours = appendHours(root, place.properties.id, opening_hours);
    const nearby = createNearbyList(place, (next) => selectPlace(next, map.getCanvas()));
    if (nearby) root.append(nearby);
    root.append(createReportLink(place));

    return {
      element: root,
      cleanup: () => {
        popupClosed = true;
        window.clearInterval(hours?.timer);
      },
    };
  }

  // Follow a link or Back pressed while MapLibre was still downloading. Does nothing if the address is the same.
  if (initialBuilding && location.hash === lastHandledHash) showLocation();
  else if (initialRoomPlace && location.hash === lastHandledHash) openLinkedRoom(window.location.hash, map.getCanvas());
  else syncFromLocation();
}

/** Whether a closure is active at this place at the given time. */
function isClosedNow(placeId: string, at = Date.now()): boolean {
  return isClosedAt(closures.filter((c) => c.place === placeId), at);
}

/** Whether a search result is open, by the same rules as its popup. */
function placeSearchStatus(place: Place) {
  return placeStatus(
    place.properties.opening_hours,
    closures.filter((closure) => closure.place === place.properties.id),
    effectiveTime(),
    holidays,
    chosenTime !== undefined,
  );
}

/** Places open according to their hours, excluding places closed at the same time. */
function openPlaceIds(at: Date): string[] {
  return getOpenPlaceIds(places.features, at, holidays)
    .filter((id) => !isClosedNow(id, at.getTime()));
}

/** The note that a place is closed, or nothing when it isn't closed at the effective time (or on the previewed day). */
function placeClosedNote(place: Place): HTMLElement | undefined {
  const here = shownClosures.filter(c => c.place === place.properties.id);
  return here.length ? closureNote(here, previewDay && !chosenTime ? null : effectiveTime().getTime()) : undefined;
}

/** Swaps a place's closed note for an up-to-date one, so an ended closure goes. */
function replaceClosed(root: HTMLElement, place: Place, category: Element): void {
  const old = root.querySelector('.place-closed');
  const fresh = placeClosedNote(place);
  if (old && fresh) old.replaceWith(fresh);
  else if (old) old.remove();
  else if (fresh) (root.querySelector('.place-closed') ?? category).after(fresh);
}

/** Shows a linked event, or the place's schedule for today or the previewed day. */
function placeEvents(place: Place): HTMLElement | undefined {
  const linked = resolveEventLink(location.hash, events)?.event;
  const selected = linked && findPlace(linked.place) === place ? linked : undefined;
  const here = selected ? [selected] : eventWatch.at(place.properties.id);
  if (!here) return undefined;
  const heading = selected ? 'Shared event' : previewDay ? formatDay(previewDay) : 'Today';
  const link = placeShareUrl(location, place.properties.id);
  return eventList(here, heading, previewDay && !selected ? null : Date.now(), place.properties.name, link, selected !== undefined, closures);
}

/** Swaps a place's event list for an up-to-date one, so ended events go and "On now" moves on. */
function replaceEvents(root: HTMLElement, place: Place, category: Element, focusTarget: HTMLElement): void {
  const old = root.querySelector('.place-events');
  const fresh = placeEvents(place);
  // Removing a focused link would send focus to the page, so keep it with the place.
  const hadFocus = old?.contains(document.activeElement) ?? false;
  if (old && fresh) old.replaceWith(fresh);
  else if (old) old.remove();
  else if (fresh) category.after(fresh);
  if (hadFocus) focusTarget.focus({ preventScroll: true });
}

function refreshFallbackEvents(): void {
  if (!fallbackPlace) return;
  const title = placeDetails.querySelector('h2')!;
  replaceClosed(placeDetails, fallbackPlace, title.nextElementSibling!);
  replaceEvents(placeDetails, fallbackPlace, title.nextElementSibling!, title);
}

function appendOsmLink(root: HTMLElement, osm?: string): void {
  const url = osmUrl(osm);
  if (url === undefined) return;
  const link = document.createElement('a');
  link.className = 'place-osm';
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'View on OpenStreetMap';
  root.append(link);
}

/** The saved-place and share actions for the open place. */
function createPlaceActions(place: Place): HTMLElement {
  const actions = createShareControl(place);
  actions.prepend(createAddToListButton(place));
  const star = savedPlacesUi?.createStarButton(place);
  if (star) actions.prepend(star);
  return actions;
}

function appendHours(
  root: HTMLElement,
  placeId: string,
  raw?: string,
) {
  const schedule = raw && parseOpeningHours(raw);
  if (!schedule) return;

  const placeClosures = closures.filter((closure) => closure.place === placeId);
  const hours = document.createElement('p');
  hours.className = 'place-hours';
  root.append(hours);

  const details = document.createElement('details');
  details.className = 'weekly-hours';
  const summary = document.createElement('summary');
  summary.textContent = 'Weekly hours';
  if (root === placeDetails) {
    details.addEventListener('toggle', () => {
      if (details.open) {
        const target = root.offsetHeight <= noWebgl.clientHeight ? root : details;
        target.scrollIntoView({ block: 'nearest' });
      }
    });
  }
  const table = document.createElement('table');
  table.setAttribute('aria-label', 'Next seven days in Indian Standard Time');
  details.append(summary, table);

  let displayedDate = '';
  const updateStatus = () => {
    const isCustom = chosenTime !== undefined;
    const now = effectiveTime();
    const status = placeStatus(raw, placeClosures, now, holidays, isCustom)!;

    if (hours.textContent !== status.text) hours.textContent = status.text;
    hours.dataset.state = status.state;

    const today = dateInIst(now);
    if (today === displayedDate) return;
    displayedDate = today;
    const week = formatWeeklyHours(schedule, now, holidays, placeClosures);
    if (!week.length) {
      details.remove();
      return;
    }

    // Keep the disclosure open and focused when the dates roll over at midnight.
    if (!details.parentElement) hours.after(details);
    table.replaceChildren();
    for (const { day, hours, closureHours, note } of week) {
      const row = table.insertRow();
      if (row.rowIndex === 0) row.setAttribute('aria-current', 'date');
      const label = document.createElement('th');
      label.scope = 'row';
      label.textContent = day;
      row.append(label);
      const cell = row.insertCell();
      cell.textContent = hours;
      if (closureHours !== undefined) {
        const small = document.createElement('small');
        small.textContent = `Closed ${closureHours}`;
        cell.append(small);
      }
      if (note !== undefined) {
        const small = document.createElement('small');
        small.textContent = note;
        cell.append(small);
      }
    }
  };
  updateStatus();
  return { timer: window.setInterval(updateStatus, 15_000), updateStatus };
}

/**
 * "Nearby" with up to three places close to this one. Collapsed in the popup
 * so it stays small on phones, and open in the card shown without WebGL.
 */
function createNearbyList(
  place: Place,
  choose: (place: Place) => void,
  { open = false }: { open?: boolean } = {},
): HTMLDetailsElement | undefined {
  const nearby = nearbyPlaces(place, places.features);
  if (!nearby.length) return undefined;

  const details = document.createElement('details');
  details.className = 'place-nearby';
  details.open = open;
  const summary = document.createElement('summary');
  summary.textContent = 'Nearby';
  const list = document.createElement('ul');
  for (const item of nearby) {
    const shownName = displayPlaceName(item.place, currentLang);
    const where = describeNearby(item);
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', `${shownName}, ${where}`);
    const label = document.createElement('span');
    label.className = 'place-nearby-name';
    label.textContent = shownName;
    const distance = document.createElement('span');
    distance.className = 'place-nearby-distance';
    distance.textContent = ` · ${where}`;
    button.append(label, distance);
    button.addEventListener('click', () => choose(item.place));
    const row = document.createElement('li');
    row.append(button);
    list.append(row);
  }
  details.append(summary, list);
  return details;
}

function createReportLink(place: Place): HTMLAnchorElement {
  const link = document.createElement('a');
  link.className = 'place-report';
  link.href = buildReportIssueUrl(place);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Something wrong here? (GitHub ↗)';
  return link;
}

/** The place's photo with its credit. It downloads only now, and disappears if it can't load. */
function placePhoto(id: string): HTMLElement | null {
  const photo = photos.find((p) => p.place === id);
  if (!photo) return null;

  const figure = document.createElement('figure');
  figure.className = 'place-photo';
  const image = document.createElement('img');
  image.alt = photo.alt;
  image.width = photo.width;
  image.height = photo.height;
  image.addEventListener('error', () => figure.remove());
  image.src = `${import.meta.env.BASE_URL}photos/${photo.place}.jpg`;
  const credit = document.createElement('figcaption');
  credit.textContent = `Photo: ${photo.by}, CC BY-SA 4.0`;
  figure.append(image, credit);
  return figure;
}

function showPlaceDetails(place: Place): void {
  const { label } = CATEGORIES[place.properties.category];
  placeDetails.replaceChildren();
  window.clearInterval(fallbackHours?.timer);
  const title = document.createElement('h2');
  title.tabIndex = -1;
  title.textContent = displayPlaceName(place, currentLang);
  const category = document.createElement('p');
  category.textContent = label;
  placeDetails.append(title, category, filteredSelectionNote);
  fallbackPlace = place;
  const closedHere = placeClosedNote(place);
  if (closedHere) placeDetails.append(closedHere);
  refreshTextDirectory();
  const eventsHere = placeEvents(place);
  if (eventsHere) placeDetails.append(eventsHere);

  const token = ++fallbackDetailsToken;
  appendOsmLink(placeDetails, place.properties.osm);
  const actions = createPlaceActions(place);
  placeDetails.append(actions);
  attachRoomsAction(actions, place, () => token === fallbackDetailsToken && fallbackPlace?.properties.id === place.properties.id);
  fallbackHours = appendHours(placeDetails, place.properties.id, place.properties.opening_hours);
  const nearby = createNearbyList(place, (next) => openFallbackPlace(next), { open: true });
  if (nearby) placeDetails.append(nearby);
  placeDetails.append(createReportLink(place));

  placeDetails.hidden = false;
  title.focus({ preventScroll: true });
  scrollToDetails();
}

function scrollToDetails(): void {
  placeDetails.scrollIntoView({ block: placeDetails.offsetHeight > noWebgl.clientHeight ? 'start' : 'nearest' });
}

function legendHeading(title: string): HTMLElement {
  const heading = document.createElement('h2');
  heading.className = 'legend-heading';
  heading.id = `legend-${title.toLowerCase()}`;
  heading.textContent = title;
  return heading;
}

function buildingsLegend(): [HTMLElement, HTMLElement] {
  const heading = legendHeading('Buildings');

  const list = document.createElement('ul');
  list.className = 'legend-list legend-buildings';
  // Safari stops calling it a list once CSS removes the bullets, unless the role is explicit.
  list.setAttribute('role', 'list');
  list.setAttribute('aria-labelledby', heading.id);
  for (const { label, color, darkColor } of Object.values(BUILDING_USES)) {
    const item = document.createElement('li');
    item.className = 'legend-item';
    item.style.setProperty('--dot-light', color);
    item.style.setProperty('--dot-dark', darkColor);
    item.textContent = label;
    list.append(item);
  }
  return [heading, list];
}

/** The category filters. The map's own legend also explains the building colours. */
function renderLegend(places: readonly Place[], onChange: () => void, { buildings = false } = {}) {
  const aside = document.createElement('aside');
  aside.className = 'legend-card';
  aside.setAttribute('aria-label', buildings ? 'Map legend' : 'Category filters');

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'legend-toggle';
  toggle.textContent = 'Categories';

  const setOpen = (next: boolean): void => {
    toggle.setAttribute('aria-expanded', String(next));
    aside.dataset.open = String(next);
  };

  setOpen(!compact.matches);
  compact.addEventListener('change', () => setOpen(!compact.matches));

  toggle.addEventListener('click', () => {
    setOpen(aside.dataset.open !== 'true');
  });

  const checkboxes = new Map<Category, HTMLInputElement>();
  const list = document.createElement('ul');
  list.className = 'legend-list';
  list.setAttribute('role', 'list');
  const counts = countByCategory(places);

  const emptyMessage = document.createElement('p');
  emptyMessage.className = 'legend-empty';
  emptyMessage.textContent = 'No categories shown';
  emptyMessage.setAttribute('role', 'status');

  for (const [category, { label, color, darkColor }] of Object.entries(CATEGORIES) as [
    Category,
    (typeof CATEGORIES)[Category],
  ][]) {
    const count = counts[category];
    const item = document.createElement('li');

    const categoryLabel = document.createElement('label');
    categoryLabel.className = 'legend-item';
    categoryLabel.style.setProperty('--dot-light', color);
    categoryLabel.style.setProperty('--dot-dark', darkColor);

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'category-filter-checkbox';
    checkbox.setAttribute('aria-label', `${label}, ${count} ${count === 1 ? 'place' : 'places'}`);
    checkboxes.set(category, checkbox);

    const text = document.createElement('span');
    text.textContent = label;

    const badge = document.createElement('span');
    badge.className = 'legend-count';
    badge.setAttribute('aria-hidden', 'true');
    badge.textContent = String(count);

    checkbox.addEventListener('change', () => {
      categoryFilters.setEnabled(category, checkbox.checked);

      changed();
    });

    categoryLabel.append(checkbox, text, badge);
    item.append(categoryLabel);
    list.append(item);
  }

  const actions = document.createElement('div');
  actions.className = 'legend-actions';

  const showAllButton = document.createElement('button');
  showAllButton.type = 'button';
  showAllButton.className = 'legend-show-all';
  showAllButton.textContent = 'Show all';

  showAllButton.addEventListener('click', () => {
    categoryFilters.showAll();

    changed();
  });

  const clearButton = document.createElement('button');
  clearButton.type = 'button';
  clearButton.className = 'legend-show-all legend-clear';
  clearButton.textContent = 'Clear';

  clearButton.addEventListener('click', () => {
    const moveFocus = document.activeElement === clearButton;
    categoryFilters.clearAll();

    changed();
    if (moveFocus) showAllButton.focus();
  });

  actions.append(showAllButton, clearButton);

  function refresh(): void {
    for (const [category, checkbox] of checkboxes) {
      checkbox.checked = categoryFilters.isEnabled(category);
    }
    const enabledCount = categoryFilters.enabled().length;
    clearButton.disabled = enabledCount === 0;
    emptyMessage.hidden = enabledCount !== 0;
  }

  function changed(): void {
    refresh();
    onChange();
  }

  refresh();
  const body = document.createElement('div');
  body.className = 'legend-body';
  body.append(list, actions, emptyMessage);
  if (buildings) {
    const heading = legendHeading('Places');
    list.setAttribute('aria-labelledby', heading.id);
    body.prepend(heading);
    body.append(...buildingsLegend());
  }
  aside.append(toggle, body);

  return { element: aside, refresh };
}
