// The QR cards page (cards.html). It is separate from the map, so nothing here slows the map down.
import placesText from '../data/places.geojson?raw';
import { cardPng, cardsPdf, cardsZip } from './card-files.ts';
import { CATEGORIES, isCategory } from './categories.ts';
import { drawCard, waitForDevanagariFont } from './draw-card.ts';
import { displayPlaceName, readLanguage, saveLanguage, type Language } from './i18n.ts';
import { registerOfflineSw } from './offline.ts';
import type { Place, PlaceCollection } from './places.ts';
import { bulkDownloadState, filterCardPlaces } from './qr-card.ts';
import './cards.css';

/** Pixels per millimetre for the cards shown on the page. Smaller than the downloads, to save memory on phones. */
const PREVIEW_SCALE = 8;

const places = (JSON.parse(placesText) as PlaceCollection).features.sort((a, b) =>
  a.properties.name.localeCompare(b.properties.name, 'en', { numeric: true, sensitivity: 'base' }),
);

const list = document.querySelector<HTMLUListElement>('#cards')!;
const search = document.querySelector<HTMLInputElement>('#card-search')!;
const categorySelect = document.querySelector<HTMLSelectElement>('#card-category')!;
const langToggle = document.querySelector<HTMLButtonElement>('#lang-toggle')!;
const count = document.querySelector<HTMLElement>('#card-count')!;
const status = document.querySelector<HTMLElement>('#download-status')!;
const allPng = document.querySelector<HTMLButtonElement>('#all-png')!;
const allPdf = document.querySelector<HTMLButtonElement>('#all-pdf')!;

for (const [key, { label }] of Object.entries(CATEGORIES)) {
  const option = document.createElement('option');
  option.value = key;
  option.textContent = label;
  categorySelect.append(option);
}

let currentLang: Language = readLanguage();
let visiblePlaces: Place[] = [];
let busy = false;
let renderToken = 0;

function nameFor(lang: Language): (place: Place) => string {
  return (place) => displayPlaceName(place, lang);
}

function syncLanguageUi(lang: Language, persist = false): void {
  currentLang = lang;
  document.documentElement.lang = lang;
  langToggle.textContent = lang === 'hi' ? 'English' : 'हिन्दी';
  langToggle.setAttribute('aria-label', lang === 'hi' ? 'Switch language to English' : 'भाषा हिन्दी में बदलें');
  if (persist) saveLanguage(lang);
}

function makeCardCanvas(place: Place, displayName: string, getName: (place: Place) => string): HTMLCanvasElement {
  const card = drawCard(place, PREVIEW_SCALE, getName);
  card.setAttribute('role', 'img');
  card.setAttribute('aria-label', `QR card for ${displayName}`);
  return card;
}

/** Makes a file and saves it. Only one at a time, so a double click doesn't make it twice. */
async function download(name: string, make: () => Blob | Promise<Blob>): Promise<void> {
  if (busy) return;
  busy = true;
  status.textContent = `Making ${name}…`;
  // Lets the message appear before drawing keeps the page busy.
  await new Promise((resolve) => setTimeout(resolve, 50));
  try {
    const url = URL.createObjectURL(await make());
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    status.textContent = `${name} is ready.`;
  } catch (error) {
    console.error(error);
    status.textContent = `Couldn't make ${name}. Check your connection and try again.`;
  } finally {
    busy = false;
  }
}

function downloadButton(text: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', onClick);
  return button;
}

interface CardItem {
  item: HTMLLIElement;
  canvas: HTMLCanvasElement;
  pngButton: HTMLButtonElement;
  pdfButton: HTMLButtonElement;
}

const items = new Map<string, CardItem>();
for (const place of places) {
  const { id } = place.properties;
  const displayName = displayPlaceName(place, currentLang);
  const item = document.createElement('li');
  const canvas =
    currentLang === 'hi'
      ? document.createElement('canvas')
      : makeCardCanvas(place, displayName, nameFor(currentLang));
  if (currentLang === 'hi') {
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `QR card for ${displayName}`);
  }
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const pngButton = downloadButton('PNG', `PNG of the card for ${displayName}`, () => {
    const lang = currentLang;
    void download(`naksha-${id}.png`, async () => {
      if (lang === 'hi') await waitForDevanagariFont();
      return cardPng(place, nameFor(lang));
    });
  });
  const pdfButton = downloadButton('PDF', `PDF of the card for ${displayName}`, () => {
    const lang = currentLang;
    void download(`naksha-${id}.pdf`, async () => {
      if (lang === 'hi') await waitForDevanagariFont();
      return cardsPdf([place], nameFor(lang));
    });
  });
  actions.append(pngButton, pdfButton);
  item.append(canvas, actions);
  items.set(id, { item, canvas, pngButton, pdfButton });
  list.append(item);
}

async function renderCards(lang: Language): Promise<void> {
  const token = ++renderToken;
  if (lang === 'hi') await waitForDevanagariFont();
  if (token !== renderToken) return;
  const getName = nameFor(lang);
  for (const place of places) {
    const entry = items.get(place.properties.id)!;
    const displayName = getName(place);
    const nextCanvas = makeCardCanvas(place, displayName, getName);
    entry.canvas.replaceWith(nextCanvas);
    entry.canvas = nextCanvas;
    entry.pngButton.setAttribute('aria-label', `PNG of the card for ${displayName}`);
    entry.pdfButton.setAttribute('aria-label', `PDF of the card for ${displayName}`);
  }
}

function showMatches(): void {
  const category = isCategory(categorySelect.value) ? categorySelect.value : '';
  visiblePlaces = filterCardPlaces(places, search.value, category);
  const matches = new Set(visiblePlaces);
  for (const place of places) items.get(place.properties.id)!.item.hidden = !matches.has(place);
  count.textContent = visiblePlaces.length === 1 ? '1 card' : `${visiblePlaces.length} cards`;
  const bulk = bulkDownloadState(visiblePlaces.length, places.length);
  allPng.textContent = bulk.pngLabel;
  allPdf.textContent = bulk.pdfLabel;
  allPng.disabled = bulk.disabled;
  allPdf.disabled = bulk.disabled;
}

search.addEventListener('input', showMatches);
categorySelect.addEventListener('change', showMatches);
langToggle.addEventListener('click', () => {
  const next: Language = currentLang === 'en' ? 'hi' : 'en';
  syncLanguageUi(next, true);
  void renderCards(next);
});
allPng.addEventListener('click', () => {
  if (visiblePlaces.length === 0) return;
  const batch = [...visiblePlaces];
  const lang = currentLang;
  void download('naksha-cards.zip', async () => {
    if (lang === 'hi') await waitForDevanagariFont();
    return cardsZip(batch, nameFor(lang));
  });
});
allPdf.addEventListener('click', () => {
  if (visiblePlaces.length === 0) return;
  const batch = [...visiblePlaces];
  const lang = currentLang;
  void download('naksha-cards.pdf', async () => {
    if (lang === 'hi') await waitForDevanagariFont();
    return cardsPdf(batch, nameFor(lang));
  });
});

syncLanguageUi(currentLang);
showMatches();
if (currentLang === 'hi') void renderCards('hi');

registerOfflineSw();
