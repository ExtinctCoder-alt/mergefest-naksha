import assert from 'node:assert/strict';
import test from 'node:test';
import type { CampusEvent } from '../src/events.ts';
import { eventListText, eventRows, eventsHeading } from '../src/events-today.ts';
import { displayPlaceName } from '../src/i18n.ts';
import type { Place } from '../src/places.ts';
import { setUpTodayList } from '../src/today-list.ts';

function place(id: string, name: string, name_hi?: string): Place {
  return {
    type: 'Feature',
    properties: { id, name, ...(name_hi ? { name_hi } : {}), category: 'academic' },
    geometry: { type: 'Point', coordinates: [77.896, 29.866] },
  };
}

const PLACES = [
  place('central-library', 'Mahatma Gandhi Central Library', 'महात्मा गाँधी केन्द्रीय पुस्तकालय'),
  place('main-building', 'Main Building'),
];

const talk: CampusEvent = {
  id: 'talk',
  title: 'Guest talk',
  place: 'main-building',
  start: '2026-12-20T18:00:00+05:30',
  end: '2026-12-20T20:00:00+05:30',
};
const exhibition: CampusEvent = {
  id: 'exhibition',
  title: 'Exhibition',
  place: 'central-library',
  start: '2026-12-19T09:00:00+05:30',
  end: '2026-12-21T18:00:00+05:30',
  url: 'https://example.com/exhibition',
};

test('gives each event its place name, time and link, in the order given', () => {
  const rows = eventRows([exhibition, talk], PLACES, null);
  assert.deepEqual(
    rows.map((row) => [row.title, row.placeName, row.time, row.url]),
    [
      ['Exhibition', 'Mahatma Gandhi Central Library', 'Sat, 19 Dec, 9:00 am – Mon, 21 Dec, 6:00 pm', 'https://example.com/exhibition'],
      ['Guest talk', 'Main Building', '6:00 pm – 8:00 pm', undefined],
    ],
  );
});

test('marks only the events on now, and nothing when previewing another day', () => {
  const during = Date.parse('2026-12-20T19:00:00+05:30');
  assert.deepEqual(eventRows([exhibition, talk], PLACES, during).map((row) => row.onNow), [true, true]);
  assert.deepEqual(eventRows([exhibition, talk], PLACES, Date.parse('2026-12-20T12:00:00+05:30')).map((row) => row.onNow), [true, false]);
  assert.deepEqual(eventRows([exhibition, talk], PLACES, null).map((row) => row.onNow), [false, false]);
});

test('keeps an event whose place is no longer on the map, without a name', () => {
  const [row] = eventRows([{ ...talk, place: 'old-place' }], PLACES, null);
  assert.equal(row!.placeName, undefined);
  assert.equal(row!.placeId, 'old-place');
});

test('the heading says which day it shows', () => {
  assert.equal(eventsHeading(null), "What's on today");
  assert.equal(eventsHeading('2026-12-20'), "What's on Sun, 20 Dec");
});

test('uses getPlaceName when provided and falls back to English when name_hi is absent', () => {
  const rows = eventRows([exhibition, talk], PLACES, null, [], (p) => displayPlaceName(p, 'hi'));
  assert.deepEqual(
    rows.map((row) => row.placeName),
    ['महात्मा गाँधी केन्द्रीय पुस्तकालय', 'Main Building'],
  );
});

test('setUpTodayList refreshes place names live via getPlaceName while preserving row focus', () => {
  class FakeEl {
    id = '';
    type = '';
    tabIndex = 0;
    textContent = '';
    title = '';
    className = '';
    hidden = false;
    disabled = false;
    open = false;
    scrollTop = 0;
    dataset: Record<string, string> = {};
    attrs = new Map<string, string>();
    children: FakeEl[] = [];
    listeners = new Map<string, () => void>();
    parent?: FakeEl;
    setAttribute(k: string, v: string) { this.attrs.set(k, v); }
    append(...nodes: FakeEl[]) {
      for (const n of nodes) {
        n.parent = this;
        this.children.push(n);
      }
    }
    replaceChildren(...nodes: FakeEl[]) {
      this.children = [];
      this.append(...nodes);
    }
    addEventListener(type: string, fn: () => void) { this.listeners.set(type, fn); }
    contains(target: FakeEl | undefined): boolean {
      if (!target) return false;
      return target === this || this.children.some((c) => c.contains(target));
    }
    querySelectorAll(selector: string): FakeEl[] {
      const out: FakeEl[] = [];
      for (const c of this.children) {
        if (selector === 'button:not(:disabled)' && c.className === '' && c.type === 'button' && !c.disabled) {
          out.push(c);
        }
        out.push(...c.querySelectorAll(selector));
      }
      return out;
    }
    focus() { fakeDoc.activeElement = this; }
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const fakeDoc = {
    activeElement: undefined as FakeEl | undefined,
    visibilityState: 'visible',
    createElement: () => new FakeEl(),
    addEventListener: () => {},
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDoc });
  try {
    let lang: 'en' | 'hi' = 'en';
    const button = new FakeEl();
    const dialog = new FakeEl();
    dialog.id = 'today-list';
    const { setDay } = setUpTodayList(
      button as unknown as HTMLButtonElement,
      dialog as unknown as HTMLDialogElement,
      [exhibition, talk],
      PLACES,
      '2026-12-20',
      () => {},
      eventListText([]),
      undefined,
      (p) => displayPlaceName(p, lang),
    );
    const list = dialog.children[1]!.children[0]!;
    const firstRow = list.children[0]!.children[0]!;
    assert.equal(firstRow.children[1]!.children[1]!.textContent, '· Mahatma Gandhi Central Library');
    assert.equal(firstRow.title, 'Exhibition, Sat, 19 Dec, 9:00 am – Mon, 21 Dec, 6:00 pm, Mahatma Gandhi Central Library');
    firstRow.focus();
    const focusedKey = firstRow.dataset.key;

    lang = 'hi';
    setDay('2026-12-20');
    const updatedRow = list.children[0]!.children[0]!;
    assert.equal(updatedRow.children[1]!.children[1]!.textContent, '· महात्मा गाँधी केन्द्रीय पुस्तकालय');
    assert.equal(updatedRow.title, 'Exhibition, Sat, 19 Dec, 9:00 am – Mon, 21 Dec, 6:00 pm, महात्मा गाँधी केन्द्रीय पुस्तकालय');
    assert.equal(list.children[1]!.children[0]!.children[1]!.children[1]!.textContent, '· Main Building');
    assert.equal(fakeDoc.activeElement?.dataset.key, focusedKey);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
