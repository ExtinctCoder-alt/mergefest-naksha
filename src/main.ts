import {
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSourceSpecification,
  type LayerSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import placesText from '../data/places.geojson?raw';
import retiredPlaceIds from '../data/retired-place-ids.json';
import { highlightBuilding } from './building-highlight.ts';
import { basemap } from './basemap.ts';
import { CAMPUS_CENTER, MAP_BOUNDS } from './campus.ts';
import { CATEGORIES } from './categories.ts';
import { moveMap } from './move-map.ts';
import { getOpeningStatus, parseOpeningHours } from './opening-hours.ts';
import { osmUrl } from './osm.ts';
import { resolvePlaceId } from './place-ids.ts';
import { setUpPlaceList } from './place-list.ts';
import type { Place, PlaceCollection } from './places.ts';
import { ResetNorthControl } from './reset-north-control.ts';
import {
  BASEMAP_TIMEOUT,
  BasemapLoader,
  ensurePlaceLayers,
  FALLBACK_STYLE,
  fallbackPlaceNames,
  supportsWebGL2,
} from './map-fallback.ts';

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let isDark = darkQuery.matches;
const places = JSON.parse(placesText) as PlaceCollection;
const activePlaceIds = new Set(places.features.map((place) => place.properties.id));

// MapLibre looks for its worker next to its own file, which isn't where Vite puts it.
setWorkerUrl(workerUrl);

const mapRoot = new URL(import.meta.env.VITE_MAP_BASE || import.meta.env.BASE_URL + 'map/', location.href);
const placeRefs = places.features.map((p) => p.properties.osm).filter((ref) => ref !== undefined);

const mapElement = document.querySelector<HTMLDivElement>('#map')!;
const titleCard = document.querySelector<HTMLElement>('.title-card')!;
const status = document.querySelector<HTMLDivElement>('#map-status')!;
const noWebgl = document.querySelector<HTMLElement>('#no-webgl')!;
const placesList = document.querySelector<HTMLUListElement>('#places-list')!;
const placeDetails = document.querySelector<HTMLDivElement>('#no-webgl-place-details')!;
const listButton = document.querySelector<HTMLButtonElement>('#place-list-button')!;
const listDialog = document.querySelector<HTMLDialogElement>('#place-list')!;

function positionBelowTitleCard(): void {
  const top = `${titleCard.getBoundingClientRect().bottom + 8}px`;
  status.style.top = top;
  noWebgl.style.top = top;
  noWebgl.style.maxHeight = `calc(100dvh - ${top} - 8px)`;
}

const titleObserver = new ResizeObserver(positionBelowTitleCard);
titleObserver.observe(titleCard);
window.addEventListener('resize', positionBelowTitleCard);
positionBelowTitleCard();

if (!supportsWebGL2(() => document.createElement('canvas'))) {
  mapElement.hidden = true;
  listButton.hidden = true;
  noWebgl.hidden = false;
  positionBelowTitleCard();

  fallbackPlaceNames(places).forEach((name, index) => {
    const place = places.features[index]!;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.addEventListener('click', () => showPlaceDetails(place));
    const item = document.createElement('li');
    item.append(button);
    placesList.append(item);
  });
} else {
  const map = new MapLibreMap({
    container: 'map',
    style: FALLBACK_STYLE,
    center: CAMPUS_CENTER,
    zoom: 15.5,
    minZoom: 14,
    maxBounds: MAP_BOUNDS,
  });

  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
  map.addControl(new ResetNorthControl(), 'bottom-right');
  renderLegend();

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
        if (map.hasImage(id)) map.removeImage(id);
        map.addImage(id, image, { pixelRatio: 3 });
      };
      image.onerror = () => {
        // Places still render as plain dots if an icon fails to load.
      };
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(categoryIconSvg(icon, stroke))}`;
    }
  }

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
        minzoom: 15,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Medium'],
          'text-size': 12,
          'text-offset': [0, 1.1],
          'text-anchor': 'top',
          'text-max-width': 9,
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
      { type: 'geojson', data: places } satisfies GeoJSONSourceSpecification,
      layers,
    );
  }

  const labels = places.features.map(({ properties, geometry }) => {
    const element = document.createElement('span');
    element.className = 'fallback-label';
    element.textContent = properties.name;
    return new Marker({ element, anchor: 'top', offset: [0, 10] }).setLngLat(geometry.coordinates);
  });
  function syncFallbackLabels(): void {
    labels.forEach((label) => {
      if (usingRemoteStyle) label.remove();
      else label.addTo(map);
    });
  }

  map.on('load', () => {
    addPlaces();
    syncFallbackLabels();
    void basemapLoader.load();
  });
  map.on('style.load', () => {
    if (!usingRemoteStyle && map.getLayer('background')) {
      map.setPaintProperty('background', 'background-color', isDark ? '#1b222a' : '#e9e6df');
    }
    addPlaces();
    syncFallbackLabels();
  });

  const retryButton = document.querySelector<HTMLButtonElement>('#try-again')!;
  const basemapLoader = new BasemapLoader({
    async fetchStyle() {
      return basemap(mapRoot, isDark, placeRefs);
    },
    applyStyle(style) {
      usingRemoteStyle = true;
      return new Promise<void>((resolve, reject) => {
        const onLoad = () => {
          if (!usingRemoteStyle || !map.getSource('openmaptiles')) return;
          map.off('idle', onLoad);
          clearTimeout(timer);
          const hasData = ['road', 'building', 'path', 'gate', 'landcover', 'poi'].some(
            (sourceLayer) => map.querySourceFeatures('openmaptiles', { sourceLayer }).length > 0,
          );
          if (hasData) resolve();
          else reject(new Error('No campus tiles loaded'));
        };
        const timer = setTimeout(() => {
          map.off('idle', onLoad);
          reject(new Error('Background style application timed out'));
        }, BASEMAP_TIMEOUT);
        map.on('idle', onLoad);
        try {
          map.setStyle(style, { diff: false });
        } catch (error) {
          clearTimeout(timer);
          map.off('idle', onLoad);
          reject(error);
        }
      });
    },
    restoreFallback() {
      if (usingRemoteStyle) {
        usingRemoteStyle = false;
        map.setStyle(FALLBACK_STYLE, { diff: false });
      }
    },
    setError(visible) {
      positionBelowTitleCard();
      status.hidden = !visible;
    },
    setBusy(busy) {
      retryButton.disabled = busy;
    },
  });
  retryButton.addEventListener('click', () => void basemapLoader.load());

  map.on('click', 'places', (event) => {
    const id = event.features?.[0]?.properties.id;
    const currentId = typeof id === 'string' ? resolvePlaceId(id, activePlaceIds, retiredPlaceIds) : undefined;
    const place = places.features.find((candidate) => candidate.properties.id === currentId);
    if (place) openPopup(place, map.getCanvas());
  });
  map.on('mouseenter', 'places', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'places', () => (map.getCanvas().style.cursor = ''));

  let openedPopup: Popup | undefined;
  let cancelMove: (() => void) | undefined;
  setUpPlaceList(listButton, listDialog, places.features, (place) => {
    cancelMove?.();
    openedPopup?.remove();
    cancelMove = moveMap(
      map,
      { center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) },
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      () => openPopup(place, listButton),
    );
  });

  darkQuery.addEventListener('change', (event) => {
    isDark = event.matches;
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
    void basemapLoader.load();
  });

  const GAP = 8;

  /** How far the popup must move to be on screen and not covered by the card or a map button. */
  function popupShift(popup: Popup): [number, number] {
    const box = popup.getElement().getBoundingClientRect();
    const { clientWidth: width, clientHeight: height } = map.getContainer();

    // Find the shortest move that keeps it on screen and clear of everything drawn over it.
    const covers = [titleCard, ...map.getContainer().querySelectorAll<HTMLElement>('.maplibregl-ctrl')]
      .map((element) => element.getBoundingClientRect())
      .filter((c) => c.width && c.height); // skips hidden ones, like the north button
    const xs = [0, GAP - box.left, width - GAP - box.right, ...covers.flatMap((c) => [c.right + GAP - box.left, c.left - GAP - box.right])];
    const ys = [0, GAP - box.top, height - GAP - box.bottom, ...covers.flatMap((c) => [c.bottom + GAP - box.top, c.top - GAP - box.bottom])];

    let best: [number, number] | undefined;
    for (const x of xs) {
      for (const y of ys) {
        const left = box.left + x;
        const right = box.right + x;
        const top = box.top + y;
        const bottom = box.bottom + y;
        // One pixel of slack, because MapLibre rounds the popup's position.
        if (left < GAP - 1 || right > width - GAP + 1 || top < GAP - 1 || bottom > height - GAP + 1) continue;
        if (covers.some((c) => right > c.left && left < c.right && bottom > c.top && top < c.bottom)) continue;
        if (!best || Math.abs(x) + Math.abs(y) < Math.abs(best[0]) + Math.abs(best[1])) best = [x, y];
      }
    }
    return best ?? [0, 0];
  }

  /** Moves the map just enough to show the whole popup. */
  function keepPopupClear(popup: Popup): void {
    const top = Math.ceil(titleCard.getBoundingClientRect().bottom) + GAP;
    popup.setPadding({ top, bottom: 0, left: 0, right: 0 });

    // The popup can flip to another side of its dot as the map moves, so measure again after each step.
    const from = map.getCenter();

    // Bring the dot out from under the card too.
    const card = titleCard.getBoundingClientRect();
    const dot = map.project(popup.getLngLat());
    if (dot.x < card.right + GAP && dot.y < top) map.panBy([0, dot.y - top], { duration: 0 });
    for (let step = 0; step < 6; step++) {
      const [x, y] = popupShift(popup);
      if (Math.abs(x) < 1 && Math.abs(y) < 1) break;
      map.panBy([-x, -y], { duration: 0 });
    }

    // Go back and glide there, so the move is easy to follow.
    const to = map.getCenter();
    if (from.lng === to.lng && from.lat === to.lat) return;
    map.jumpTo({ center: from });
    map.easeTo({ center: to, duration: 300 });
  }

  function openPopup(place: Place, returnFocusTo: HTMLElement): void {
    openedPopup?.remove();
    const { element: content, cleanup } = popupContent(place);
    // MapLibre would focus the close button, skipping the place details for screen readers.
    const popup = new Popup({ offset: 12, maxWidth: '260px', focusAfterOpen: false })
      .setLngLat(place.geometry.coordinates)
      .setDOMContent(content)
      .addTo(map);
    openedPopup = popup;

    keepPopupClear(popup);
    // Turning the phone changes the card's size, so check again.
    const onResize = () => keepPopupClear(popup);
    map.on('resize', onResize);
    popup.on('close', () => map.off('resize', onResize));

    popup.getElement().addEventListener('keydown', (event) => {
      if (event.key === 'Escape') popup.remove();
    });
    popup.on('close', () => {
      cleanup?.();
      // Focus falls back to body when popup content was focused.
      if (document.activeElement === document.body) returnFocusTo.focus();
    });
    // The local fallback style has no building tiles to highlight.
    if (usingRemoteStyle && map.getSource('openmaptiles')) {
      popup.on('close', highlightBuilding(map, place.geometry.coordinates));
    }
    // Scrolling to an off-screen popup would move the map, so focus without scrolling.
    content.focus({ preventScroll: true });
  }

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
    const schedule = opening_hours ? parseOpeningHours(opening_hours) : null;
    if (!schedule) return { element: root };

    const hours = document.createElement('p');
    hours.className = 'place-hours';
    const updateStatus = () => {
      const status = getOpeningStatus(schedule, new Date());
      hours.textContent = status.text;
      hours.dataset.state = status.isOpen ? 'open' : 'closed';
    };
    updateStatus();
    root.append(hours);

    const intervalId = window.setInterval(updateStatus, 15_000);
    return { element: root, cleanup: () => window.clearInterval(intervalId) };
  }
}

let fallbackHoursTimer: number | undefined;

function showPlaceDetails(place: Place): void {
  const { label } = CATEGORIES[place.properties.category];
  placeDetails.replaceChildren();
  if (fallbackHoursTimer !== undefined) {
    window.clearInterval(fallbackHoursTimer);
    fallbackHoursTimer = undefined;
  }
  const title = document.createElement('h2');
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
  const openingHours = place.properties.opening_hours;
  const schedule = openingHours ? parseOpeningHours(openingHours) : null;
  if (schedule) {
    const hours = document.createElement('p');
    hours.className = 'place-hours';
    const updateStatus = () => {
      const status = getOpeningStatus(schedule, new Date());
      hours.textContent = status.text;
      hours.dataset.state = status.isOpen ? 'open' : 'closed';
    };
    updateStatus();
    placeDetails.append(hours);
    fallbackHoursTimer = window.setInterval(updateStatus, 15_000);
  }
  placeDetails.hidden = false;
}

function renderLegend(): void {
  const aside = document.createElement('aside');
  aside.className = 'legend-card';
  aside.setAttribute('aria-label', 'Map legend');

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'legend-toggle';
  toggle.textContent = 'Legend';

  const narrowQuery = window.matchMedia('(max-width: 640px)');
  const titleCard = document.querySelector<HTMLElement>('.title-card');

  const setOpen = (next: boolean): void => {
    toggle.setAttribute('aria-expanded', String(next));
    aside.dataset.open = String(next);
  };

  const syncLayout = (): void => {
    setOpen(!narrowQuery.matches);
    if (narrowQuery.matches && titleCard) {
      aside.style.top = `${titleCard.offsetTop + titleCard.offsetHeight + 8}px`;
    } else {
      aside.style.top = '';
    }
  };

  syncLayout();
  narrowQuery.addEventListener('change', syncLayout);
  window.addEventListener('resize', () => {
    if (narrowQuery.matches && titleCard) {
      aside.style.top = `${titleCard.offsetTop + titleCard.offsetHeight + 8}px`;
    }
  });

  toggle.addEventListener('click', () => {
    setOpen(aside.dataset.open !== 'true');
  });

  const list = document.createElement('ul');
  list.className = 'legend-list';

  for (const { label, color, darkColor } of Object.values(CATEGORIES)) {
    const item = document.createElement('li');
    item.className = 'legend-item';
    item.style.setProperty('--dot-light', color);
    item.style.setProperty('--dot-dark', darkColor);
    item.textContent = label;
    list.append(item);
  }


  aside.append(toggle, list);
  document.body.append(aside);
}
