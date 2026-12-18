import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setUpPlaceSearch } from '../src/place-search.ts';
import type { Place } from '../src/places.ts';

type Listener = (event: Record<string, unknown>) => void;

class FakeElement {
  id = '';
  hidden = false;
  textContent = '';
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, Listener[]>();

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ preventDefault() {}, ...event });
    }
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [...nodes];
  }

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  scrollIntoView(): void {}
}

class FakeInput extends FakeElement {
  value = '';
  focused = false;

  focus(): void {
    this.focused = true;
  }
}

const samplePlaces: Place[] = [
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [77.896, 29.865] },
    properties: {
      id: 'new-lecture-hall-complex',
      name: 'New Lecture Hall Complex',
      category: 'academic',
      aliases: ['LHC'],
    },
  },
];

function createSearchFixture() {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: () => new FakeElement(),
  } as unknown as Document;

  const input = new FakeInput();
  const clearButton = new FakeElement();
  const list = new FakeElement();
  list.hidden = true;
  const status = new FakeElement();
  const chosen: Place[] = [];

  setUpPlaceSearch(
    input as unknown as HTMLInputElement,
    clearButton as unknown as HTMLButtonElement,
    list as unknown as HTMLUListElement,
    status as unknown as HTMLParagraphElement,
    samplePlaces,
    (place) => chosen.push(place),
  );

  return {
    input,
    clearButton,
    list,
    status,
    chosen,
    cleanup() {
      globalThis.document = previousDocument;
    },
  };
}

test('clear button shows only when the search box has text', () => {
  const { input, clearButton, cleanup } = createSearchFixture();
  try {
    assert.equal(clearButton.hidden, true);

    input.value = 'LHC';
    input.dispatch('input');
    assert.equal(clearButton.hidden, false);

    input.value = '';
    input.dispatch('input');
    assert.equal(clearButton.hidden, true);
  } finally {
    cleanup();
  }
});

test('pressing clear empties the box, closes results, hides itself, and focuses the input', () => {
  const { input, clearButton, list, status, chosen, cleanup } = createSearchFixture();
  try {
    input.value = 'LHC';
    input.dispatch('input');
    assert.equal(list.hidden, false);
    assert.equal(list.children.length, 1);

    input.focused = false;
    clearButton.dispatch('click');

    assert.equal(input.value, '');
    assert.equal(clearButton.hidden, true);
    assert.equal(list.hidden, true);
    assert.equal(list.children.length, 0);
    assert.equal(input.attributes.get('aria-expanded'), 'false');
    assert.equal(status.textContent, '');
    assert.equal(input.focused, true);
    assert.equal(chosen.length, 0);
  } finally {
    cleanup();
  }
});

test('pressing clear removes the "No matching places." message and stays visible after choosing a place', () => {
  const { input, clearButton, list, status, chosen, cleanup } = createSearchFixture();
  try {
    input.value = 'nowhere';
    input.dispatch('input');
    assert.equal(status.textContent, 'No matching places.');
    assert.equal(clearButton.hidden, false);

    clearButton.dispatch('click');
    assert.equal(input.value, '');
    assert.equal(status.textContent, '');
    assert.equal(clearButton.hidden, true);
    assert.equal(input.focused, true);

    input.value = 'LHC';
    input.dispatch('input');
    list.children[0]!.dispatch('click');
    assert.equal(chosen.length, 1);
    assert.equal(input.value, 'New Lecture Hall Complex');
    assert.equal(clearButton.hidden, false);
  } finally {
    cleanup();
  }
});
