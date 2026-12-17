import type { StyleSpecification } from 'maplibre-gl';
import { CATEGORIES } from './categories.ts';
import type { Place } from './places.ts';
import { numberPlaces, type NumberedGroup } from './print-index.ts';
import { drawMap } from './print-map.ts';
import './print.css';

// The sheet's min-height in print.css (272mm), in CSS pixels.
const PAGE_HEIGHT = (272 * 96) / 25.4;

export function setUpPrint(button: HTMLButtonElement, places: Place[], style: StyleSpecification): void {
  const groups = numberPlaces(places);
  const sheet = buildSheet(groups);
  document.body.append(sheet);
  const mapBox = sheet.querySelector<HTMLElement>('.print-map')!;
  const footer = sheet.querySelector<HTMLElement>('.print-footer')!;

  // The index is too long to share a page with the map, so it gets its own.
  // The footer goes above it, to keep the OpenStreetMap credit on the page with the map.
  if (sheet.offsetHeight > PAGE_HEIGHT + 1) {
    sheet.classList.add('two-pages');
    footer.after(sheet.querySelector('.print-index')!);
  }

  let busy = false;
  async function printPage(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      // Drawn the first time, then reused.
      if (!mapBox.querySelector('img')) {
        button.textContent = 'Preparing…';
        const numbered = groups.flatMap((group) => group.places);
        mapBox.replaceChildren(...(await drawMap(numbered, mapBox.clientWidth, mapBox.clientHeight, style)));
      }
      button.textContent = 'Print';
      window.print();
    } catch (error) {
      console.error(error);
      button.textContent = 'Print failed, try again';
    } finally {
      busy = false;
    }
  }

  button.addEventListener('click', () => void printPage());

  // The browser's own printing can't wait for map tiles, so Ctrl+P (⌘P on a Mac) does what the button does.
  window.addEventListener('keydown', (event) => {
    const isPrint = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
    if (!isPrint || event.key.toLowerCase() !== 'p') return;
    event.preventDefault();
    void printPage();
  });

  // A tab can stay open for days, so the date is set again for every print.
  window.addEventListener('beforeprint', () => (footer.textContent = footerText()));
}

function footerText(): string {
  const today = new Date().toLocaleDateString('en-GB', { dateStyle: 'long' });
  return `Map data © OpenStreetMap contributors · ${today} · ${location.origin}${location.pathname}`;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function buildSheet(groups: NumberedGroup[]): HTMLElement {
  const title = element('h2', 'print-title', 'Naksha · IIT Roorkee campus map');
  const map = element('div', 'print-map');
  // Replaced by the map. Seen only if someone uses the browser's menu to print before that.
  map.append(element('p', 'print-note', 'To get the map here, close this and press the Print button.'));

  const index = element('div', 'print-index');
  for (const group of groups) {
    const items = group.places.map(({ number, place }) => element('p', '', `${number}. ${place.properties.name}`));
    // Keeps a heading from being left alone at the bottom of a column.
    const start = element('div', 'print-keep');
    start.append(element('h3', '', CATEGORIES[group.category].label), items[0]!);
    index.append(start, ...items.slice(1));
  }

  const footer = element('p', 'print-footer', footerText());

  const sheet = element('div', 'print-sheet');
  sheet.append(title, map, index, footer);
  return sheet;
}