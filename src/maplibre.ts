// MapLibre is most of the site's JavaScript. main.ts downloads this file on its own, so the page works
// while it arrives. Code that runs from the start may only import MapLibre's types.
export {
  FullscreenControl, GeolocateControl, LngLat, LngLatBounds, Map, Marker, NavigationControl, Popup, ScaleControl, setWorkerUrl,
} from 'maplibre-gl';
export { default as workerUrl } from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
export { drawClosedRoads, roadGeometry } from './closed-roads.ts';
export { highlightBuilding, highlightOutline, updateBuildingHighlightTheme } from './building-highlight.ts';
