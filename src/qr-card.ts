// What goes on a printed QR card and where. No canvas or page code here, so the tests can run all of it.
import { encode } from 'uqr';
import type { Category } from './categories.ts';
import { formatPlaceHash } from './place-link.ts';
import type { Place } from './places.ts';
import { findPlaces } from './search.ts';

/** Cards are printed and stay up for years, so they always use the live site, even when made from a PR preview. */
export const LIVE_SITE = 'https://imgiitroorkee.github.io/mergefest-naksha/';

export function cardUrl(id: string): string {
  return LIVE_SITE + formatPlaceHash(id);
}

// All sizes are in millimetres.
export const A4 = { width: 210, height: 297 };
/** Most printers can't print the outer few millimetres of a page. */
export const PAGE_MARGIN = 10;

export const CARD = {
  width: 63,
  height: 69,
  // The QR code without its white border. The border needs 4 modules, which is at most 4.2 mm here,
  // so the text above and below stays at least that far away.
  qr: { x: 16.5, y: 21, size: 30 },
  name: { x: 4, y: 4, width: 55, height: 12.8, maxFont: 5, minFont: 2.8, lineHeight: 1.22 },
  link: { x: 4, y: 55.4, width: 55, height: 6, maxFont: 2.5, minFont: 1.6, lineHeight: 1.2 },
  brand: { y: 62.8, height: 4, font: 3.4 },
};

export interface TextBox {
  width: number;
  height: number;
  maxFont: number;
  minFont: number;
  lineHeight: number;
}

/** Returns the width of `text` at the given font size, in the same unit as the size. */
export type Measure = (text: string, font: number) => number;

export interface FittedText {
  font: number;
  lines: string[];
}

/** Splits into what a reader sees as single characters, so a Hindi vowel sign stays with its letter. */
function characters(text: string): string[] {
  return Array.from(new Intl.Segmenter('hi', { granularity: 'grapheme' }).segment(text), (part) => part.segment);
}

/** Fills each line with as many pieces as fit. A piece wider than the box gets a line to itself. */
function wrap(pieces: string[], fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  let line = '';
  for (const piece of pieces) {
    if (line && !fits((line + piece).trim())) {
      lines.push(line.trim());
      line = '';
    }
    line += piece;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

/**
 * Finds the largest font size at which the pieces fit the box, breaking lines only between pieces.
 * If even the smallest size is too big, it breaks inside pieces, then cuts the end off with "…".
 */
export function fitText(pieces: string[], box: TextBox, measure: Measure): FittedText {
  const maxLines = (font: number) => Math.max(1, Math.floor(box.height / (font * box.lineHeight) + 1e-6));

  for (let tenths = Math.round(box.maxFont * 10); tenths >= Math.round(box.minFont * 10); tenths--) {
    const font = tenths / 10;
    const fits = (line: string) => measure(line, font) <= box.width;
    const lines = wrap(pieces, fits);
    if (lines.length <= maxLines(font) && lines.every(fits)) return { font, lines };
  }

  const font = box.minFont;
  const fits = (line: string) => measure(line, font) <= box.width;
  const lines = wrap(characters(pieces.join('')), fits);
  if (lines.length <= maxLines(font)) return { font, lines };
  const kept = lines.slice(0, maxLines(font));
  const last = characters(kept.at(-1)!);
  while (last.length > 0 && !fits(`${last.join('')}…`)) last.pop();
  kept[kept.length - 1] = `${last.join('')}…`;
  return { font, lines: kept };
}

export function fitName(name: string, measure: Measure): FittedText {
  return fitText(name.match(/\S+\s*/gu) ?? [], CARD.name, measure);
}

/** Breaks the link only after a "/", so a line never ends in a hyphen that could look added. */
export function fitLink(url: string, measure: Measure): FittedText {
  return fitText(url.match(/[^/]*\/+|[^/]+/gu) ?? [], CARD.link, measure);
}

/**
 * Draws a QR code `size` pixels wide, without its white border, through `fillRect`.
 * Edges land on whole pixels so that the modules stay sharp, with no thin gaps between them.
 */
export function paintQr(
  text: string,
  x: number,
  y: number,
  size: number,
  fillRect: (x: number, y: number, width: number, height: number) => void,
): void {
  // Level M still reads with about 15% of the code damaged, such as by a scuff or a fold.
  const { data } = encode(text, { ecc: 'M', border: 0 });
  const edge = (start: number, i: number) => Math.round(start + (i * size) / data.length);
  data.forEach((row, r) => {
    row.forEach((dark, c) => {
      if (!dark) return;
      const left = edge(x, c);
      const top = edge(y, r);
      fillRect(left, top, edge(x, c + 1) - left, edge(y, r + 1) - top);
    });
  });
}

export const COLUMNS = Math.floor((A4.width - 2 * PAGE_MARGIN) / CARD.width);
export const ROWS = Math.floor((A4.height - 2 * PAGE_MARGIN) / CARD.height);
export const CARDS_PER_PAGE = COLUMNS * ROWS;

/** Where card number `index` goes: its page, and its top left corner. The grid is centred on the page. */
export function cardPosition(index: number): { page: number; x: number; y: number } {
  const onPage = index % CARDS_PER_PAGE;
  return {
    page: Math.floor(index / CARDS_PER_PAGE),
    x: (A4.width - COLUMNS * CARD.width) / 2 + (onPage % COLUMNS) * CARD.width,
    y: (A4.height - ROWS * CARD.height) / 2 + Math.floor(onPage / COLUMNS) * CARD.height,
  };
}

/** Filters places by optional category and search query, preserving the input order. */
export function filterCardPlaces(places: readonly Place[], query: string, category: Category | '' = ''): Place[] {
  const inCategory = category ? places.filter((place) => place.properties.category === category) : [...places];
  const trimmed = query.trim();
  if (!trimmed) return inCategory;
  const matched = new Set(findPlaces(inCategory, trimmed));
  return inCategory.filter((place) => matched.has(place));
}

export interface BulkDownloadState {
  disabled: boolean;
  pages: number;
  pdfLabel: string;
  pngLabel: string;
}

/** Labels and enabled state for the bulk PDF and PNG zip download buttons. */
export function bulkDownloadState(matchCount: number, totalCount: number): BulkDownloadState {
  if (matchCount === 0) {
    return {
      disabled: true,
      pages: 0,
      pdfLabel: '0 matching as PDF',
      pngLabel: '0 matching as PNG (zip)',
    };
  }
  const pages = Math.ceil(matchCount / CARDS_PER_PAGE);
  const prefix = matchCount === totalCount ? `All ${matchCount}` : `${matchCount} matching`;
  const pageWord = pages === 1 ? 'page' : 'pages';
  return {
    disabled: false,
    pages,
    pdfLabel: `${prefix} as PDF (${pages} A4 ${pageWord})`,
    pngLabel: `${prefix} as PNG (zip)`,
  };
}
