import type { ExpressionSpecification, GeoJSONSourceSpecification, StyleSpecification } from 'maplibre-gl';
import { CAMPUS_BOUNDARY, CAMPUS_BOUNDS, CAMPUS_CENTER, TILE_BOUNDS, type LngLat } from './campus.ts';
import { backgroundPlaceFilters } from './place-filter.ts';
import type { Place } from './places.ts';

function signedArea(ring: LngLat[]): number {
  let area = 0;
  for (let i = 1; i < ring.length; i++) {
    area += ring[i - 1]![0] * ring[i]![1] - ring[i]![0] * ring[i - 1]![1];
  }
  return area / 2;
}

function outsideCampusMask(): GeoJSONSourceSpecification {
  // The map can pan beyond the campus bounds. Keep the mask extent much larger
  // than any reachable viewport so its outer edge never appears on screen.
  const padding = 2;
  const outer: LngLat[] = [
    [CAMPUS_BOUNDS.west - padding, CAMPUS_BOUNDS.south - padding],
    [CAMPUS_BOUNDS.east + padding, CAMPUS_BOUNDS.south - padding],
    [CAMPUS_BOUNDS.east + padding, CAMPUS_BOUNDS.north + padding],
    [CAMPUS_BOUNDS.west - padding, CAMPUS_BOUNDS.north + padding],
    [CAMPUS_BOUNDS.west - padding, CAMPUS_BOUNDS.south - padding],
  ];
  const campusHole = [...CAMPUS_BOUNDARY];
  if (Math.sign(signedArea(campusHole)) === Math.sign(signedArea(outer))) campusHole.reverse();
  return {
    type: 'geojson',
    data: {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [outer, campusHole] },
    },
  };
}
/** Sample real campus tiles regardless of the user's current viewport. */
export function campusTileUrls(root: URL): URL[] {
  const [lng, lat] = CAMPUS_CENTER;
  return [14, 15].map((zoom) => {
    const n = 2 ** zoom;
    const x = Math.floor((lng + 180) / 360 * n);
    const y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * n / 2);
    return new URL(`${zoom}/${x}/${y}.pbf`, root);
  });
}

export function basemap(root: URL, dark: boolean, places: readonly Place[]): StyleSpecification {
  const { unlisted, poi } = backgroundPlaceFilters(places);
  const color = (day: string, night: string) => dark ? night : day;
  const source = 'openmaptiles';
  const halo = color('#fffdf8', '#121e28');
  const roadWidth: ExpressionSpecification = [
    'interpolate', ['linear'], ['zoom'],
    14, ['match', ['get', 'kind'], 'major', 3, 'street', 1.6, 1],
    18, ['match', ['get', 'kind'], 'major', 24, 'street', 15, 7],
    20, ['match', ['get', 'kind'], 'major', 96, 'street', 60, 28],
  ];
  const label = {
    'text-color': color('#455865', '#d1e0ed'),
    'text-halo-color': halo,
    'text-halo-width': 1.4,
  };
  return {
    version: 8,
    glyphs: root.href + 'fonts/{fontstack}/{range}.pbf',
    sources: {
      'campus-mask': outsideCampusMask(),
      'campus-outline': {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: CAMPUS_BOUNDARY },
        },
      },
      [source]: {
        type: 'vector',
        tiles: [root.href + '{z}/{x}/{y}.pbf'],
        bounds: TILE_BOUNDS,
        minzoom: 14,
        maxzoom: 17,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      },
    },
    layers: [
      {
        id: 'land', type: 'background',
        paint: { 'background-color': color('#f5f3ed', '#17242e') },
      },
      {
        id: 'landcover', type: 'fill', source, 'source-layer': 'landcover',
        paint: {
          'fill-color': ['match', ['get', 'kind'],
            'water', color('#a2d4eb', '#214b69'),
            'hospital', color('#f6e0df', '#492f39'),
            'pitch', color('#b5dec2', '#245445'),
            'parking', color('#e9e5df', '#293743'),
            color('#d7e9cb', '#203f35')],
        },
      },
      {
        id: 'road-casing', type: 'line', source, 'source-layer': 'road',
        paint: { 'line-color': color('#d2ccc1', '#101a24'), 'line-width': 0.9, 'line-gap-width': roadWidth },
      },
      {
        id: 'road', type: 'line', source, 'source-layer': 'road',
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': ['match', ['get', 'kind'], 'major', color('#ffdb8a', '#ab7842'), color('#ffffff', '#435568')],
          'line-width': roadWidth,
        },
      },
      {
        id: 'walkways', type: 'line', source, 'source-layer': 'path',
        paint: {
          'line-color': ['match', ['get', 'kind'], 'steps', color('#984729', '#ffaa7f'), color('#a66542', '#e7bc91')],
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1, 17, 2, 20, 5],
          'line-dasharray': [2, 1.5],
        },
      },
      {
        id: 'buildings', type: 'fill', source, 'source-layer': 'building',
        paint: {
          'fill-color': color('#ded9d1', '#354555'),
          'fill-outline-color': color('#c0b9ad', '#526475'),
        },
      },
      {
        id: 'outside-campus', type: 'fill', source: 'campus-mask',
        paint: {
          'fill-color': color('#f5f3ed', '#17242e'),
          'fill-opacity': 0.38,
        },
      },
      {
        id: 'campus-outline', type: 'line', source: 'campus-outline',
        paint: {
          'line-color': color('#60736b', '#d8c69f'),
          'line-opacity': 0.8,
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1, 18, 2.5],
        },
      },
      {
        id: 'road-names', type: 'symbol', source, 'source-layer': 'road', minzoom: 15,
        filter: ['has', 'name'],
        layout: {
          'symbol-placement': 'line', 'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Medium'], 'text-size': 11, 'symbol-spacing': 350,
        },
        paint: label,
      },
      {
        id: 'path-names', type: 'symbol', source, 'source-layer': 'path', minzoom: 16,
        filter: ['has', 'name'],
        layout: {
          'symbol-placement': 'line', 'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Medium'], 'text-size': 11, 'symbol-spacing': 350,
        },
        paint: label,
      },
      {
        id: 'nearby-places', type: 'symbol', source, 'source-layer': 'poi', minzoom: 16,
        filter: poi,
        layout: {
          'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'],
          'text-size': 11, 'text-max-width': 9, 'text-padding': 16,
        },
        paint: label,
      },
      {
        id: 'building-names', type: 'symbol', source, 'source-layer': 'building', minzoom: 15,
        filter: ['all', ['has', 'name'], unlisted],
        layout: {
          'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10, 18, 13], 'text-max-width': 10,
        },
        paint: label,
      },
      {
        id: 'gates', type: 'circle', source, 'source-layer': 'gate',
        filter: unlisted,
        paint: {
          'circle-color': color('#83591c', '#f6c668'),
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2, 17, 4],
          'circle-stroke-color': halo, 'circle-stroke-width': 1.5,
        },
      },
      {
        id: 'gate-names', type: 'symbol', source, 'source-layer': 'gate',
        filter: unlisted,
        layout: {
          'text-field': ['step', ['zoom'], ['get', 'name'], 17, ['coalesce', ['get', 'name'], 'Gate']],
          'text-font': ['Noto Sans Medium'],
          'text-size': 12, 'text-anchor': 'bottom', 'text-offset': [0, -0.6],
        },
        paint: label,
      },
    ],
  };
}
