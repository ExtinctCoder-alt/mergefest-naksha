import { CARD, CARDS_PER_PAGE, cardPosition } from './qr-card.ts';
import { drawCard, PRINT_SCALE } from './draw-card.ts';
import type { Place } from './places.ts';

// toBlob would be the usual way, but Chrome can wait a second before each one, which adds up to
// half a minute for a zip of every card.
function pngBytes(place: Place, getPlaceName?: (place: Place) => string): Uint8Array<ArrayBuffer> {
  const dataUrl = drawCard(place, PRINT_SCALE, getPlaceName).toDataURL('image/png');
  return Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (character) => character.charCodeAt(0));
}

export function cardPng(place: Place, getPlaceName?: (place: Place) => string): Blob {
  return new Blob([pngBytes(place, getPlaceName)], { type: 'image/png' });
}

/** Every card as its own PNG, in one zip. */
export async function cardsZip(places: Place[], getPlaceName?: (place: Place) => string): Promise<Blob> {
  const { zipSync } = await import('fflate');
  const files: Record<string, Uint8Array> = {};
  for (const place of places) {
    files[`${place.properties.id}.png`] = pngBytes(place, getPlaceName);
  }
  // PNGs are already compressed, so level 0 only packs them together.
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' });
}

/** The cards on A4 pages, with light lines to cut along. Uses the same pictures as the PNGs, so Hindi works too. */
export async function cardsPdf(places: Place[], getPlaceName?: (place: Place) => string): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({ title: 'Naksha QR cards' });
  for (const [index, place] of places.entries()) {
    const { x, y } = cardPosition(index);
    if (index > 0 && index % CARDS_PER_PAGE === 0) pdf.addPage('a4');
    pdf.addImage(pngBytes(place, getPlaceName), 'PNG', x, y, CARD.width, CARD.height, place.properties.id, 'FAST');
    pdf.setDrawColor(170);
    pdf.setLineWidth(0.15);
    pdf.rect(x, y, CARD.width, CARD.height);
  }
  return pdf.output('blob');
}
