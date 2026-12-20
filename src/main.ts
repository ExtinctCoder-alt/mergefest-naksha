import {
  FullscreenControl,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type GeoJSONSourceSpecification,
  type LayerSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import eventsText from '../data/events.json?raw';
import holidaysText from '../data/holidays.json?raw';
import placesText from '../data/places.geojson?raw';
import retiredPlaceIds from '../data/retired-place-ids.json';
import { highlightBuilding } from './building-highlight.ts';
import { entranceMarkers } from './entrances.ts';
import { basemap, campusTileUrls } from './basemap.ts';
import { CAMPUS_CENTER, MAP_BOUNDS } from './campus.ts';
import { CATEGORIES, type Category } from './categories.ts';
import { openCategoryFilters } from './category-filters.ts';
import { eventList } from './event-list.ts';
import {
  eventsOnDay,
  eventsToShow,
  formatDay,
  groupByPlace,
  nextChange,
  previewDayFrom,
  type CampusEvent,
} from './events.ts';
import { formatHolidayNotice, type Holiday } from './holidays.ts';
import { moveMap } from './move-map.ts';
import { getOpenPlaceIds } from './open-now.ts';
import { dateInIst, formatWeeklyHours, getOpeningStatus, parseOpeningHours } from './opening-hours.ts';
import { osmUrl } from './osm.ts';
import { fitPopupWidth, fullPopupShift, popupShift, POPUP_WIDTH } from './popup-placement.ts';
import { resolvePlaceId } from './place-ids.ts';
import { clearedPlaceUrl, formatPlaceHash, parsePlaceId, placeShareUrl } from './place-link.ts';
import { setUpPlaceList } from './place-list.ts';
import { buildReportIssueUrl } from './report-issue.ts';
import { createLinkControl, createShareControl } from './share-place.ts';
import { formatDigipin } from './digipin.ts';
import {
  describeNearestPlace,
  formatCoordinates,
  formatPinHash,
  lookUpPin,
  pinAt,
  pinHashCode,
  pinShareUrl,
  type DroppedPin,
} from './dropped-pin.ts';
import { createLongPress, listenForLongPress, type ScreenPoint } from './long-press.ts';
import { setUpPlaceSearch } from './place-search.ts';
import { setUpPrint } from './print.ts';
import { setUpTodayList } from './today-list.ts';
import { openSavedPlaces, setUpSavedPlaces, type SavedPlacesUi } from './saved-places.ts';
import { countByCategory, rankPlaces, type Place, type PlaceCollection } from './places.ts';
import { ResetNorthControl } from './reset-north-control.ts';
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

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let isDark =
  document.documentElement.dataset.theme === 'dark' ||
  (!document.documentElement.dataset.theme && darkQuery.matches);

const themeToggle = document.querySelector<HTMLButtonElement>('#theme-toggle')!;
const categoryFilters = openCategoryFilters();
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
const holidays = JSON.parse(holidaysText) as Holiday[];
// ?date=2026-12-20 previews that day's events instead of today's.
const previewDay = previewDayFrom(location.search);
// What's on, by place id. refreshEvents() keeps it up to date.
let eventsByPlace = new Map<string, CampusEvent[]>();
let eventTimer: ReturnType<typeof setTimeout> | undefined;

function findPlace(id: string | undefined): Place | undefined {
  const currentId = id ? resolvePlaceId(id, activePlaceIds, retiredPlaceIds) : undefined;
  return currentId ? places.features.find((p) => p.properties.id === currentId) : undefined;
}

const initialId = parsePlaceId(window.location.hash);
const initialPlace = findPlace(initialId);
const savedView = linksToSomething(window.location) ? undefined : readSavedView();

// MapLibre looks for its worker next to its own file, which isn't where Vite puts it.
setWorkerUrl(workerUrl);

const mapRoot = new URL(import.meta.env.VITE_MAP_BASE || import.meta.env.BASE_URL + 'map/', location.href);

const mapElement = document.querySelector<HTMLDivElement>('#map')!;
const mapTools = document.querySelector<HTMLElement>('.map-tools')!;
const titleCard = document.querySelector<HTMLElement>('.title-card')!;
const moreButton = document.querySelector<HTMLButtonElement>('#more-button')!;
const titlePanel = document.querySelector<HTMLElement>('#title-panel')!;
const compact = window.matchMedia('(max-width: 640px), (max-width: 1024px) and (max-height: 500px)');
const status = document.querySelector<HTMLDivElement>('#map-status')!;
const noWebgl = document.querySelector<HTMLElement>('#no-webgl')!;
const placesList = document.querySelector<HTMLUListElement>('#places-list')!;
const placeDetails = document.querySelector<HTMLDivElement>('#no-webgl-place-details')!;
const openNowButton = document.querySelector<HTMLButtonElement>('#open-now-toggle')!;
const openNowNote = document.querySelector<HTMLParagraphElement>('#open-now-note')!;
const listButton = document.querySelector<HTMLButtonElement>('#place-list-button')!;
const listDialog = document.querySelector<HTMLDialogElement>('#place-list')!;
const holidayNotice = document.querySelector<HTMLElement>('#holiday-notice')!;
const noWebglHolidayNotice = document.querySelector<HTMLElement>('#no-webgl-holiday-notice')!;
const placeNotice = document.querySelector<HTMLElement>('#place-notice')!;
const printButton = document.querySelector<HTMLButtonElement>('#print-button')!;
const todayButton = document.querySelector<HTMLButtonElement>('#today-button')!;
const todayDialog = document.querySelector<HTMLDialogElement>('#today-list')!;
const pinButton = document.querySelector<HTMLButtonElement>('#drop-pin-button')!;
const searchInput = document.querySelector<HTMLInputElement>('#place-search')!;
const searchClear = document.querySelector<HTMLButtonElement>('#place-search-clear')!;
const searchResults = document.querySelector<HTMLUListElement>('#place-search-results')!;
const searchStatus = document.querySelector<HTMLParagraphElement>('#place-search-status')!;
const savedContainer = document.querySelector<HTMLDivElement>('#saved-places')!;
let fallbackHoursTimer: number | undefined;

const savedPlaces = openSavedPlaces((id) => resolvePlaceId(id, activePlaceIds, retiredPlaceIds));
// Stays undefined when localStorage is blocked: then there are no stars or chips.
let savedPlacesUi: SavedPlacesUi | undefined;

/** Where focus goes when the last chip is removed. On phones, the search box would open the keyboard. */
function focusWhenNoChips(): HTMLElement {
  return moreButton.hidden ? searchInput : moreButton;
}

function showActions(open: boolean): void {
  titlePanel.hidden = compact.matches && !open;
  moreButton.setAttribute('aria-expanded', String(!titlePanel.hidden));
}

function syncTitleCard(): void {
  if (!compact.matches && document.activeElement === moreButton) searchInput.focus();
  mapTools.classList.toggle('compact', compact.matches);
  moreButton.hidden = !compact.matches;
  searchInput.placeholder = compact.matches ? 'Search places' : 'Name or nickname';
  showActions(titlePanel.contains(document.activeElement));
}

syncTitleCard();
compact.addEventListener('change', syncTitleCard);
moreButton.addEventListener('click', () => showActions(titlePanel.hidden === true));
searchInput.addEventListener('focus', () => showActions(false));
titleCard.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && compact.matches && !titlePanel.hidden) {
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

function showPlaceNotFound(id: string): void {
  showNotice(`Place not found: "${id}"`);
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
  const top = `${mapTools.getBoundingClientRect().bottom + 8}px`;
  document.body.style.setProperty('--below-tools', top);
}

const titleObserver = new ResizeObserver(positionBelowTitleCard);
titleObserver.observe(mapTools);
window.addEventListener('resize', positionBelowTitleCard);
positionBelowTitleCard();
syncHolidayNotice();
window.setInterval(syncHolidayNotice, 60_000);

const placeButtons = new Map<string, HTMLButtonElement>();
let lastHandledHash = window.location.hash;

function rememberPlace(place: Place): void {
  const nextHash = formatPlaceHash(place.properties.id);
  if (window.location.hash !== nextHash) {
    history.pushState(null, '', nextHash);
    lastHandledHash = window.location.hash;
  }
}

function openFallbackPlace(place: Place, updateHistory = true): void {
  hidePlaceNotFound();
  if (updateHistory) rememberPlace(place);
  savedPlacesUi?.opened(place);
  placeButtons.get(place.properties.id)!.after(placeDetails);
  showPlaceDetails(place);
}

function clearFallbackPlace(): void {
  window.clearInterval(fallbackHoursTimer);
  placeDetails.hidden = true;
}

const mapToolbar: MapToolbar = { buttons: [listButton, printButton, openNowButton], openNowNote };

function showTextView(): void {
  syncMapToolbar(mapToolbar, false, false);
  noWebgl.hidden = false;
  noWebgl.scrollTop = 0;
  positionBelowTitleCard();
  if (placeButtons.size) return;

  fallbackPlaceNames(places).forEach((name, index) => {
    const place = places.features[index]!;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    placeButtons.set(place.properties.id, button);
    button.addEventListener('click', () => openFallbackPlace(place));
    const item = document.createElement('li');
    item.append(button);
    placesList.append(item);
  });
}

function syncFallbackFromLocation(): void {
  const id = parsePlaceId(window.location.hash);
  const place = findPlace(id);
  if (place) {
    openFallbackPlace(place, false);
  } else {
    clearFallbackPlace();
    if (id === undefined) hidePlaceNotFound();
    else showPlaceNotFound(id);
  }
}

if (!supportsWebGL2(() => document.createElement('canvas'))) {
  mapElement.hidden = true;
  showTextView();
  setUpPlaceSearch(searchInput, searchClear, searchResults, searchStatus, places.features, (place) => openFallbackPlace(place));
  setUpTodayList(todayButton, todayDialog, events, places.features, previewDay, (place) => openFallbackPlace(place));
  savedPlacesUi = setUpSavedPlaces(
    savedPlaces,
    savedContainer,
    places.features,
    (place) => openFallbackPlace(place),
    focusWhenNoChips,
  );
  syncFallbackFromLocation();

  const onLocationChange = (): void => {
    if (window.location.hash === lastHandledHash) return;
    lastHandledHash = window.location.hash;
    syncFallbackFromLocation();
  };
  window.addEventListener('popstate', onLocationChange);
  window.addEventListener('hashchange', onLocationChange);
} else {
  const map = new MapLibreMap({
    container: 'map',
    style: FALLBACK_STYLE,
    center: initialPlace ? initialPlace.geometry.coordinates : savedView?.center ?? CAMPUS_CENTER,
    zoom: initialPlace ? 17 : savedView?.zoom ?? 15.5,
    bearing: savedView?.bearing ?? 0,
    pitch: savedView?.pitch ?? 0,
    minZoom: 14,
    // At higher pitches MapLibre can show the horizon and its sky.
    maxPitch: 80,
    maxBounds: MAP_BOUNDS,
  });

  map.on('moveend', () => {
    const { lng, lat } = map.getCenter();
    saveView({ center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() });
  });

  const solarMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const lighting = new SolarLighting(
    map,
    () => ({ dark: isDark, reducedMotion: solarMotion.matches }),
    previewTimeFrom(location.search),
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
  map.addControl(new ResetNorthControl(), 'bottom-right');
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
  let openNowOnly = false;
  let openNowTimer: number | undefined;

  function applyMapFilters(): void {
    const enabled = categoryFilters.enabled();

    const categoryFilter: ExpressionSpecification = [
      'in',
      ['get', 'category'],
      ['literal', enabled],
    ];

    const openIds = openNowOnly
      ? getOpenPlaceIds(places.features, new Date(), holidays)
      : undefined;

    const openNowFilter: ExpressionSpecification | undefined = openIds
      ? ['in', ['get', 'id'], ['literal', openIds]]
      : undefined;

    const combinedFilter: ExpressionSpecification = openNowFilter
      ? ['all', categoryFilter, openNowFilter]
      : categoryFilter;

    for (const layerId of ['places', 'place-icons', 'event-rings']) {
      if (map.getLayer(layerId)) {
        map.setFilter(layerId, combinedFilter);
      }
    }

    if (map.getLayer('place-labels')) {
      map.setFilter('place-labels', [
        'all',
        LABEL_ZOOM_FILTER,
        combinedFilter,
      ]);
    }

    syncFallbackLabels(openIds ? new Set(openIds) : undefined);
  }

  const legend = renderLegend(places.features, applyMapFilters);

  function setOpenNow(enabled: boolean): void {
    openNowOnly = enabled;
    openNowButton.setAttribute('aria-pressed', String(enabled));
    syncMapToolbar(mapToolbar, true, enabled);
    positionBelowTitleCard();
    window.clearInterval(openNowTimer);
    openNowTimer = undefined;
    if (enabled) {
      openNowTimer = window.setInterval(applyMapFilters, 15_000);
    }
    applyMapFilters();
  }

  openNowButton.addEventListener('click', () => setOpenNow(!openNowOnly));

  function addPlaces(): void {
    if (map.getSource('places')) return;
    loadCategoryIcons();
    const layers: LayerSpecification[] = [
      {
        id: 'places',
        type: 'circle',
        source: 'places',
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
        filter: ['<=', ['get', '_importance'], ['step', ['zoom'], 1, 15, 3]],
        layout: {
          'text-field': ['get', 'name'],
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
  }

  const labels = places.features.map(({ properties, geometry }) => {
    const element = document.createElement('span');
    element.className = 'fallback-label';
    element.dataset.category = properties.category;
    element.textContent = properties.name;

    return new Marker({ element, anchor: 'top', offset: [0, 10] }).setLngLat(geometry.coordinates);
  });

  function syncFallbackLabels(openIds?: Set<string>): void {
    labels.forEach((label, index) => {
      const element = label.getElement();
      const category = element.dataset.category as keyof typeof CATEGORIES;
      const id = places.features[index]?.properties.id;

      const categoryEnabled = categoryFilters.isEnabled(category);
      element.hidden = !categoryEnabled;

      const isVisible =
        !usingRemoteStyle &&
        categoryEnabled &&
        (!openIds || (id !== undefined && openIds.has(id)));

      if (isVisible) label.addTo(map);
      else label.remove();
    });
  }

  map.on('load', () => {
    addPlaces();
    applyMapFilters();
    void basemapLoader.load();
  });
  map.on('style.load', () => {
    if (!usingRemoteStyle && map.getLayer('background')) {
      map.setPaintProperty('background', 'background-color', isDark ? '#1b222a' : '#e9e6df');
    }
    addPlaces();
    applyMapFilters();
    if (usingRemoteStyle) updateBasemapTheme();
    lighting.styleLoaded(usingRemoteStyle);
  });

  const retryButton = document.querySelector<HTMLButtonElement>('#try-again')!;
  const basemapLoader = new BasemapLoader({
    async fetchStyle(signal) {
      await checkTileAvailability(campusTileUrls(mapRoot), signal);
      return basemap(mapRoot, isDark, places.features);
    },
    async applyStyle(style) {
      usingRemoteStyle = true;
      // The tile requests have already proved the service is available. Do
      // not wait for a render frame (which can pause in a background tab).
      // The style.load listener installs the places when MapLibre is ready.
      lighting.styleChanging();
      map.setStyle(style, { diff: false });
    },
    restoreFallback() {
      if (usingRemoteStyle) {
        usingRemoteStyle = false;
        lighting.styleChanging();
        map.setStyle(FALLBACK_STYLE, { diff: false });
      }
    },
    setError(visible) {
      if (status.hidden === !visible) return;
      status.hidden = !visible;
    },
    setBusy(busy) {
      retryButton.disabled = busy;
    },
  });
  retryButton.addEventListener('click', () => void basemapLoader.load());

  map.on('click', 'places', (event) => {
    if (mapTools.hidden) return;
    const id = event.features?.[0]?.properties.id;
    const place = findPlace(typeof id === 'string' ? id : undefined);
    if (place) openPopup(place, map.getCanvas());
  });
  map.on('mouseenter', 'places', () => (map.getCanvas().style.cursor = 'pointer'));
  // A press this close to a place's dot is meant for the dot, not for a pin.
  const DOT_HIT_PX = 12;
  function isOnPlaceDot({ x, y }: ScreenPoint): boolean {
    if (!map.getLayer('places')) return false;
    return map.queryRenderedFeatures(
      [[x - DOT_HIT_PX, y - DOT_HIT_PX], [x + DOT_HIT_PX, y + DOT_HIT_PX]],
      { layers: ['places'] },
    ).length > 0;
  }
  map.on('mouseleave', 'places', () => (map.getCanvas().style.cursor = ''));

  let openedPopup: Popup | undefined;
  // The place whose popup is open, so refreshEvents() can update its list.
  let openedPlace: Place | undefined;
  let cancelMove: (() => void) | undefined;
  let suppressCloseHistory = false;

  function closePopupWithoutHistory(): void {
    const previous = openedPopup;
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
  setUpPlaceList(listButton, listDialog, places.features, (place) => selectPlace(place, listButton));
  setUpTodayList(todayButton, todayDialog, events, places.features, previewDay, (place) => selectPlace(place, todayButton));
  // Paper is white, so the printed map is always the light one.
  setUpPrint(printButton, places.features, basemap(mapRoot, false, places.features));

  const addButton = document.querySelector<HTMLButtonElement>('#add-place-button')!;
  const contextStatus = document.querySelector<HTMLElement>('#context-status')!;
  watchMapContext(map, (visible) => {
    mapElement.inert = visible;
    legend.hidden = addButton.hidden = visible;
    // Keep unsaved edits even when browser storage is blocked.
    const editor = document.getElementById('place-editor');
    if (editor) {
      editor.inert = visible;
      mapTools.hidden = !visible;
    }
    if (visible) {
      cancelMove?.();
      closePopupWithoutHistory();
      listDialog.close();
      showActions(false);
      contextStatus.textContent = 'Map interrupted. Search or choose a place below while the map recovers.';
      showTextView();
      syncFallbackFromLocation();
    } else {
      const focusedList = noWebgl.contains(document.activeElement);
      contextStatus.textContent = '';
      clearFallbackPlace();
      noWebgl.hidden = true;
      syncMapToolbar(mapToolbar, true, openNowOnly);
      if (editor) editor.querySelector<HTMLButtonElement>('#close-editor')?.focus();
      else restoreSelection(focusedList);
    }
  });

  function restoreSelection(focusedList: boolean): void {
    const place = findPlace(parsePlaceId(window.location.hash));
    if (place) {
      map.jumpTo({ center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) });
      openPopup(place, map.getCanvas(), { updateHistory: false, focus: document.activeElement !== searchInput });
    } else if (focusedList) map.getCanvas().focus();
  }

  addButton.hidden = false;
  addButton.addEventListener('click', async () => {
    addButton.disabled = true;
    try {
      const { openPlaceEditor } = await import('./place-editor.ts');
      if (!noWebgl.hidden) return;
      cancelMove?.();
      openedPopup?.remove();
      mapTools.hidden = true;
      openPlaceEditor(map, places.features, () => {
        mapTools.hidden = false;
        showActions(true);
        addButton.focus();
        restoreSelection(false);
      });
    } catch {
      mapTools.hidden = false;
      addButton.textContent = 'Retry loading place editor';
    } finally {
      addButton.disabled = false;
    }
  });

  let lastInputWasTouch = false;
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

  setUpPlaceSearch(
    searchInput,
    searchClear,
    searchResults,
    searchStatus,
    places.features,
    (place) => selectPlace(place, searchInput),
    (code) => {
      showActions(false);
      showPinFromCode(code, searchInput);
    },
  );
  savedPlacesUi = setUpSavedPlaces(savedPlaces, savedContainer, places.features, selectPlace, focusWhenNoChips);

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
    loadCategoryIcons();
    if (usingRemoteStyle) updateBasemapTheme();
    lighting.refresh();
  };

  /** The places that have something on. */
  function eventPlaces(): PlaceCollection {
    return { ...places, features: places.features.filter((place) => eventsByPlace.has(place.properties.id)) };
  }

  /** Works out what's on, redraws the rings and waits for the next time that changes. */
  function refreshEvents(): void {
    const now = Date.now();
    const shown = previewDay ? eventsOnDay(events, previewDay) : eventsToShow(events, now);
    eventsByPlace = groupByPlace(shown);
    map.getSource<GeoJSONSource>('event-places')?.setData(eventPlaces());
    if (openedPopup?.isOpen() && openedPlace) refreshPopupEvents(openedPopup, openedPlace);

    clearTimeout(eventTimer);
    // A preview shows a whole day, so it never changes.
    if (!previewDay) eventTimer = setTimeout(refreshEvents, nextChange(events, now) - now);
  }

  /** Swaps the list in an open popup for an up-to-date one, so ended events go and "On now" moves on. */
  function refreshPopupEvents(popup: Popup, place: Place): void {
    const root = popup.getElement().querySelector<HTMLElement>('.place');
    if (!root) return;
    const old = root.querySelector('.place-events');
    const fresh = placeEvents(place);
    // Removing a focused link would send focus to the page, so keep it in the popup.
    const hadFocus = old?.contains(document.activeElement) ?? false;
    if (old && fresh) old.replaceWith(fresh);
    else if (old) old.remove();
    else if (fresh) root.querySelector('.place-category')?.after(fresh);
    if (hadFocus) root.focus({ preventScroll: true });
    keepPopupClear(popup);
  }

  /** What's on at a place today, or on the previewed day. Nothing when nothing is on there. */
  function placeEvents(place: Place): HTMLElement | undefined {
    const here = eventsByPlace.get(place.properties.id);
    if (!here) return undefined;
    const heading = previewDay ? formatDay(previewDay) : 'Today';
    const link = placeShareUrl(location, place.properties.id);
    return eventList(here, heading, previewDay ? null : Date.now(), place.properties.name, link);
  }

  refreshEvents();

  // Timers are paused while a laptop sleeps, so check again when the page comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshEvents();
  });

  // Says which day is being previewed, with a way back to today.
  if (previewDay) {
    const note = document.createElement('p');
    note.className = 'preview-note';
    note.append(`Previewing events for ${formatDay(previewDay)}. `);
    const back = document.createElement('a');
    back.href = location.pathname;
    back.textContent = 'Back to today';
    note.append(back);
    titleCard.after(note);
  }

  const GAP = 8;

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
    const covers = [mapTools, legend, ...map.getContainer().querySelectorAll<HTMLElement>('.maplibregl-ctrl')]
      .map((element) => element.getBoundingClientRect())
      .filter((c) => c.width && c.height); // skips hidden ones, like the north button
    // Panning moves the popup and doors together. Prefer keeping both visible.
    const entrances = [...map.getContainer().querySelectorAll('.maplibregl-marker.entrance-badge')]
      .map(marker => marker.getBoundingClientRect());
    if (entrances.length) {
      const shift = fullPopupShift(box, covers, { width, height }, GAP, entrances);
      if (shift) return shift;
    }
    return fullOnly
      ? fullPopupShift(box, covers, { width, height }, GAP)
      : popupShift(box, essential, covers, { width, height }, GAP);
  }

  /** Moves the map just enough to show the whole popup. */
  function keepPopupClear(popup: Popup): void {
    // An already clear full-width popup needs no camera or anchor adjustment.
    // A narrower popup must recheck the normal width when the overlays change.
    if (popup.getMaxWidth() === `${POPUP_WIDTH}px`) {
      const shift = measurePopupShift(popup, true);
      if (shift && Math.abs(shift[0]) < 1 && Math.abs(shift[1]) < 1) return;
    }

    const card = mapTools.getBoundingClientRect();
    const top = Math.ceil(card.bottom) + GAP;
    popup.setPadding({ top, bottom: 0, left: 0, right: 0 });

    const shift = fitPopupWidth(
      (width) => {
        const maxWidth = `${width}px`;
        if (popup.getMaxWidth() !== maxWidth) popup.setMaxWidth(maxWidth);
      },
      (fullOnly) => measurePopupShift(popup, fullOnly),
    );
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
    const { element: content, cleanup } = popupContent(place);
    // MapLibre would focus the close button, skipping the place details for screen readers.
    const popup = new Popup({ offset: 12, maxWidth: `${POPUP_WIDTH}px`, focusAfterOpen: false })
      .setLngLat(place.geometry.coordinates)
      .setDOMContent(content)
      .addTo(map);
    openedPopup = popup;
    openedPlace = place;

    keepPopupClear(popup);
    // Opening the legend or changing the title card can move either overlay
    // without a map resize. Recheck after their new layout has been applied.
    let frame: number | undefined;
    const onResize = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (openedPopup === popup) keepPopupClear(popup);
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
    const weeklyHours = content.querySelector('.weekly-hours');
    weeklyHours?.addEventListener('toggle', onResize);
    map.on('resize', onResize);
    popup.on('close', () => {
      overlayObserver.disconnect();
      weeklyHours?.removeEventListener('toggle', onResize);
      map.off('resize', onResize);
      if (frame !== undefined) cancelAnimationFrame(frame);
    });

    popup.getElement().addEventListener('keydown', (event) => {
      if (event.key === 'Escape') popup.remove();
    });
    const showEntrances = entranceMarkers(map, popup, content, onResize);

    // The local fallback style has no building tiles to highlight; wait for it if still loading.
    let clearHighlight: (() => void) | undefined;
    const startHighlight = (): void => {
      if (clearHighlight || openedPopup !== popup || !usingRemoteStyle || !map.getSource('openmaptiles')) return;
      map.off('idle', startHighlight);
      clearHighlight = highlightBuilding(map, place.geometry.coordinates, showEntrances);
    };
    startHighlight();
    if (!clearHighlight) map.on('idle', startHighlight);

    popup.on('close', () => {
      cleanup?.();
      map.off('idle', startHighlight);
      clearHighlight?.();
      if (openedPopup === popup) {
        openedPopup = undefined;
        if (!suppressCloseHistory && parsePlaceId(window.location.hash) !== undefined) {
          history.pushState(null, '', clearedPlaceUrl(window.location));
          lastHandledHash = window.location.hash;
        }
      }
      // Focus falls back to body when popup content was focused.
      if (document.activeElement !== document.body) return;
      // Refocusing the search input after a tap can cover the map with the on-screen keyboard.
      const target = lastInputWasTouch && returnFocusTo === searchInput ? map.getCanvas() : returnFocusTo;
      if (target === listButton && titlePanel.hidden) moreButton.focus();
      // A chip can be gone by now, cleared or pushed out by newer places.
      else if (!target.isConnected) focusWhenNoChips().focus();
      else target.focus();
    });
    // Scrolling to an off-screen popup would move the map, so focus without scrolling.
    if (focus) content.focus({ preventScroll: true });
  }

  if (initialPlace) {
    openPopup(initialPlace, map.getCanvas(), { updateHistory: false });
  } else if (initialId !== undefined) {
    showPlaceNotFound(initialId);
  }

  function syncFromLocation(): void {
    if (window.location.hash === lastHandledHash) return;
    lastHandledHash = window.location.hash;
    if (!noWebgl.hidden) return syncFallbackFromLocation();

    const pinCode = pinHashCode(window.location.hash);
    if (pinCode !== undefined) {
      showPinFromCode(pinCode, map.getCanvas(), { updateHistory: false });
      return;
    }
    removePin({ updateHistory: false });

    const id = parsePlaceId(window.location.hash);
    if (id === undefined) {
      hidePlaceNotFound();
      cancelMove?.();
      closePopupWithoutHistory();
      return;
    }

    const place = findPlace(id);
    if (!place) {
      cancelMove?.();
      closePopupWithoutHistory();
      showPlaceNotFound(id);
      return;
    }

    hidePlaceNotFound();
    cancelMove?.();
    closePopupWithoutHistory();
    cancelMove = moveMap(
      map,
      { center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) },
      prefersReducedMotion(),
      () => openPopup(place, map.getCanvas(), { updateHistory: false }),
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
    if (updateHistory && pinHashCode(window.location.hash) !== undefined) {
      history.pushState(null, '', clearedPlaceUrl(window.location));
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
    markerElement.setAttribute('aria-label', `Dropped pin, DIGIPIN ${formatDigipin(next.code)}`);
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

    const content = document.createElement('div');
    content.className = 'place dropped-pin-card';
    content.tabIndex = -1;
    const title = document.createElement('h2');
    title.textContent = 'Dropped pin';
    content.append(title);
    const nearest = describeNearestPlace(places.features, shown.point);
    if (nearest) {
      const line = document.createElement('p');
      line.className = 'dropped-pin-nearest';
      line.textContent = nearest;
      content.append(line);
    }
    const facts = document.createElement('dl');
    facts.className = 'dropped-pin-facts';
    for (const [term, value] of [
      ['DIGIPIN', formatDigipin(shown.code)],
      ['Coordinates', formatCoordinates(shown.point)],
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
    remove.addEventListener('click', () => removePin());
    actions.append(
      createLinkControl({
        buttonText: 'Copy link',
        buttonLabel: 'Copy a link to this pin',
        title: 'Dropped pin',
        url: () => pinShareUrl(window.location, shown),
        copyOnly: true,
      }),
      remove,
    );
    content.append(actions);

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
  function showPinFromCode(
    code: string,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    const found = lookUpPin(code);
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
    canStart: (point) => !mapTools.hidden && !isOnPlaceDot(point),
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
  // Escape removes the pin wherever focus is, e.g. back on the toolbar after
  // closing the card with ×, unless a popup, form field or dialog has it.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !pin || event.defaultPrevented) return;
    const target = event.target instanceof Element ? event.target : undefined;
    if (target?.closest('.maplibregl-popup, input, textarea, select, dialog, [contenteditable="true"]')) return;
    removePin();
  });

  pinButton.hidden = false;
  pinButton.addEventListener('click', () => {
    showActions(false);
    const center = map.getCenter();
    const next = pinAt([center.lng, center.lat]);
    if (next) dropPin(next, pinButton);
  });

  const initialPinCode = pinHashCode(window.location.hash);
  if (initialPinCode !== undefined) showPinFromCode(initialPinCode, map.getCanvas(), { updateHistory: false });

  function popupContent(place: Place): { element: HTMLElement; cleanup?: () => void } {
    const { name, category, opening_hours, osm } = place.properties;
    const { label, color, darkColor, icon } = CATEGORIES[category];
    const root = document.createElement('div');
    root.className = 'place';
    root.tabIndex = -1;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', `${name}, ${label}`);

    const title = document.createElement('h2');
    title.textContent = name;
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

    const list = placeEvents(place);
    if (list) root.append(list);

    const url = osmUrl(osm);
    if (url !== undefined) {
      const link = document.createElement('a');
      link.className = 'place-osm';
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'View on OpenStreetMap';
      root.append(link);
    }
    root.append(createPlaceActions(place));
    const timer = appendHours(root, opening_hours);
    root.append(createReportLink(place));

    return { element: root, cleanup: () => window.clearInterval(timer) };
  }
}

/** The star and "Share" buttons. */
function createPlaceActions(place: Place): HTMLElement {
  const actions = createShareControl(place);
  const star = savedPlacesUi?.createStarButton(place);
  if (star) actions.prepend(star);
  return actions;
}

function appendHours(root: HTMLElement, raw?: string): number | undefined {
  const schedule = raw && parseOpeningHours(raw);
  if (!schedule) return;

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
    const now = new Date();
    const status = getOpeningStatus(schedule, now, holidays);
    if (hours.textContent !== status.text) hours.textContent = status.text;
    hours.dataset.state = status.isOpen ? 'open' : 'closed';

    const today = dateInIst(now);
    if (today === displayedDate) return;
    displayedDate = today;
    const week = formatWeeklyHours(schedule, now, holidays);
    if (!week.length) {
      details.remove();
      return;
    }

    // Keep the disclosure open and focused when the dates roll over at midnight.
    if (!details.parentElement) hours.after(details);
    table.replaceChildren();
    for (const { day, hours } of week) {
      const row = table.insertRow();
      if (row.rowIndex === 0) row.setAttribute('aria-current', 'date');
      const label = document.createElement('th');
      label.scope = 'row';
      label.textContent = day;
      row.append(label);
      row.insertCell().textContent = hours;
    }
  };
  updateStatus();
  return window.setInterval(updateStatus, 15_000);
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

function showPlaceDetails(place: Place): void {
  const { label } = CATEGORIES[place.properties.category];
  placeDetails.replaceChildren();
  window.clearInterval(fallbackHoursTimer);
  const title = document.createElement('h2');
  title.tabIndex = -1;
  title.textContent = place.properties.name;
  const category = document.createElement('p');
  category.textContent = label;
  placeDetails.append(title, category);

  const url = osmUrl(place.properties.osm);
  if (url !== undefined) {
    const link = document.createElement('a');
    link.className = 'place-osm';
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'View on OpenStreetMap';
    placeDetails.append(link);
  }
  placeDetails.append(createPlaceActions(place));
  fallbackHoursTimer = appendHours(placeDetails, place.properties.opening_hours);
  placeDetails.append(createReportLink(place));

  placeDetails.hidden = false;
  title.focus({ preventScroll: true });
  placeDetails.scrollIntoView({ block: placeDetails.offsetHeight > noWebgl.clientHeight ? 'start' : 'nearest' });
}

function renderLegend(places: readonly Place[], applyMapFilters: () => void): HTMLElement {
  const aside = document.createElement('aside');
  aside.className = 'legend-card';
  aside.setAttribute('aria-label', 'Category filters');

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

  const checkboxes: HTMLInputElement[] = [];
  const list = document.createElement('ul');
  list.className = 'legend-list';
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
    checkbox.checked = categoryFilters.isEnabled(category);
    checkbox.setAttribute('aria-label', `${label}, ${count} ${count === 1 ? 'place' : 'places'}`);
    checkboxes.push(checkbox);

    const text = document.createElement('span');
    text.textContent = label;

    const badge = document.createElement('span');
    badge.className = 'legend-count';
    badge.setAttribute('aria-hidden', 'true');
    badge.textContent = String(count);

    checkbox.addEventListener('change', () => {
      categoryFilters.setEnabled(category, checkbox.checked);

      applyMapFilters();
      emptyMessage.hidden = categoryFilters.enabled().length !== 0;
    });

    categoryLabel.append(checkbox, text, badge);
    item.append(categoryLabel);
    list.append(item);
  }

  const showAllButton = document.createElement('button');
  showAllButton.type = 'button';
  showAllButton.className = 'legend-show-all';
  showAllButton.textContent = 'Show all';

  showAllButton.addEventListener('click', () => {
    categoryFilters.showAll();

    checkboxes.forEach((checkbox) => {
      checkbox.checked = true;
    });

    applyMapFilters();
    emptyMessage.hidden = true;
  });

  emptyMessage.hidden = categoryFilters.enabled().length !== 0;

  aside.append(toggle, list, showAllButton, emptyMessage);
  document.body.append(aside);

  return aside;
}
