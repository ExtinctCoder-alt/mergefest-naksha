import { CARD, cardUrl, fitLink, fitName, paintQr, type FittedText, type Measure, type TextBox } from './qr-card.ts';
import type { Place } from './places.ts';

/** Pixels per millimetre for downloads: about 400 dots per inch. */
export const PRINT_SCALE = 16;

// The device's own Devanagari font is used for Hindi.
const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans Devanagari', sans-serif";

// A folded map with a pin, in a 24x24 box. Made for Naksha.
const MAP_ICON = [
  'M8 5 3 7v13l6-2 6 2 6-2V5l-3 1',
  'M9 13v5',
  'M15 15v5',
  'M13 12.5c2.4-2.7 3.6-4.6 3.6-6.2a3.6 3.6 0 0 0-7.2 0c0 1.6 1.2 3.5 3.6 6.2z',
];

/** Waits for the Devanagari font to load before drawing Hindi cards, avoiding a fallback flash. */
let devanagariFontReady: Promise<void> | undefined;

export function waitForDevanagariFont(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  devanagariFontReady ??= Promise.allSettled([
    document.fonts.load('700 16px "Noto Sans Devanagari"', 'नक्शा'),
    document.fonts.ready,
  ]).then(() => undefined);
  return devanagariFontReady;
}

/** Draws one card. Everything is black on white, so it prints the same on any printer. */
export function drawCard(
  place: Place,
  scale: number,
  getPlaceName: (place: Place) => string = (p) => p.properties.name,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CARD.width * scale;
  canvas.height = CARD.height * scale;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('This browser could not make a canvas.');

  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  context.strokeStyle = '#000';

  const url = cardUrl(place.properties.id);
  const { qr, name, link } = CARD;
  paintQr(url, qr.x * scale, qr.y * scale, qr.size * scale, (x, y, w, h) => context.fillRect(x, y, w, h));
  drawText(context, fitName(getPlaceName(place), measureWith(context, 700)), name, 700, scale);
  drawText(context, fitLink(url, measureWith(context, 400)), link, 400, scale);
  drawBrand(context, scale);
  return canvas;
}

// Measured at a large size, because browsers round the widths of very small text.
function measureWith(context: CanvasRenderingContext2D, weight: number): Measure {
  return (text, font) => {
    context.font = `${weight} 100px ${FONT}`;
    return (context.measureText(text).width * font) / 100;
  };
}

/** Writes the lines centred in their box, both ways. */
function drawText(
  context: CanvasRenderingContext2D,
  { font, lines }: FittedText,
  box: TextBox & { x: number; y: number },
  weight: number,
  scale: number,
): void {
  context.font = `${weight} ${font * scale}px ${FONT}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const step = font * box.lineHeight;
  const top = box.y + (box.height - lines.length * step) / 2;
  lines.forEach((line, i) => {
    context.fillText(line, (box.x + box.width / 2) * scale, (top + (i + 0.5) * step) * scale);
  });
}

function drawBrand(context: CanvasRenderingContext2D, scale: number): void {
  const { y, height, font } = CARD.brand;
  context.font = `700 ${font * scale}px ${FONT}`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  const gap = 1;
  const width = height + gap + context.measureText('Naksha').width / scale;
  const left = (CARD.width - width) / 2;
  context.fillText('Naksha', (left + height + gap) * scale, (y + height / 2) * scale);

  context.save();
  context.translate(left * scale, y * scale);
  context.scale((height * scale) / 24, (height * scale) / 24);
  context.lineWidth = 2;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const path of MAP_ICON) context.stroke(new Path2D(path));
  context.restore();
}
