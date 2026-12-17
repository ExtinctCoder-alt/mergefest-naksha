import { Map as MapLibreMap, type StyleSpecification } from 'maplibre-gl';
import { CAMPUS_BOUNDS, type LngLat } from './campus.ts';
import type { NumberedPlace } from './print-index.ts';
import { spreadDots } from './spread-dots.ts';

// CSS counts 96 pixels to the inch. Paper needs about 300.
const PIXEL_RATIO = 300 / 96;
// CAMPUS_BOUNDS has about 200 m of margin, which wastes paper. This takes most of it off.
const TRIM = 0.0015;
const DOT_RADIUS = 9;

/** Draws the campus on a second map that nobody sees. Returns a picture of it and the dots to lay over it. */
export async function drawMap(
  places: NumberedPlace[],
  width: number,
  height: number,
  style: StyleSpecification,
): Promise<[HTMLImageElement, SVGSVGElement]> {
  const holder = document.createElement('div');
  holder.className = 'print-holder';
  const container = document.createElement('div');
  container.style.width = `${width}px`;
  container.style.height = `${height}px`;
  holder.append(container);
  document.body.append(holder);

  const map = new MapLibreMap({
    container,
    style,
    bounds: printBounds(places),
    // Room for a dot whose place is right on the edge.
    fitBoundsOptions: { padding: DOT_RADIUS + 3 },
    pixelRatio: PIXEL_RATIO,
    interactive: false,
    attributionControl: false,
    fadeDuration: 0,
    // Without this the canvas can read back blank.
    canvasContextAttributes: { preserveDrawingBuffer: true },
  });

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The print map took too long to load.')), 30_000);
      map.once('idle', () => {
        clearTimeout(timer);
        resolve();
      });
      map.once('error', ({ error }) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    const image = new Image();
    image.alt = 'Map of the campus';
    image.src = map.getCanvas().toDataURL();
    await image.decode();

    const dots = places.map(({ number, place }) => {
      const { x, y } = map.project(place.geometry.coordinates);
      return { number, x, y };
    });
    return [image, drawDots(dots, width, height)];
  } finally {
    map.remove();
    holder.remove();
  }
}

/** The trimmed campus, stretched where needed so that no place falls off it. */
function printBounds(places: NumberedPlace[]): [LngLat, LngLat] {
  const lngs = places.map(({ place }) => place.geometry.coordinates[0]);
  const lats = places.map(({ place }) => place.geometry.coordinates[1]);
  const { west, south, east, north } = CAMPUS_BOUNDS;
  return [
    [Math.min(west + TRIM, ...lngs), Math.min(south + TRIM, ...lats)],
    [Math.max(east - TRIM, ...lngs), Math.max(north - TRIM, ...lats)],
  ];
}

/** The numbered dots. One that had to move gets a line back to its real spot. */
function drawDots(dots: { number: number; x: number; y: number }[], width: number, height: number): SVGSVGElement {
  const svg = shape('svg', { viewBox: `0 0 ${width} ${height}` });
  const moved = spreadDots(dots, 2 * DOT_RADIUS + 2, width, height);

  // All the lines first, so that none of them crosses over a number.
  dots.forEach(({ x, y }, i) => {
    const to = moved[i]!;
    if (Math.hypot(to.x - x, to.y - y) <= DOT_RADIUS / 2) return;
    svg.append(
      shape('line', { x1: x, y1: y, x2: to.x, y2: to.y, stroke: '#000', 'stroke-width': 1 }),
      shape('circle', { cx: x, cy: y, r: 2, fill: '#000' }),
    );
  });

  dots.forEach(({ number }, i) => {
    const { x, y } = moved[i]!;
    const circle = shape('circle', { cx: x, cy: y, r: DOT_RADIUS, fill: '#000', stroke: '#fff', 'stroke-width': 1.5 });
    const label = shape('text', {
      x,
      y,
      dy: '0.35em',
      fill: '#fff',
      'text-anchor': 'middle',
      'font-size': 10,
      'font-weight': 700,
    });
    label.textContent = String(number);
    svg.append(circle, label);
  });
  return svg;
}

/** createElement for SVG, which needs its namespace. */
function shape<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}