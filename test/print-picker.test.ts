import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import type { PlaceCollection } from '../src/places.ts';
import { createPrintPicker } from '../src/print-picker.ts';

class FakeText {
  data: string;
  constructor(data: string) {
    this.data = data;
  }
  get textContent() {
    return this.data;
  }
}

class FakeElement {
  tagName: string;
  className = '';
  type = '';
  value = '';
  checked = false;
  indeterminate = false;
  disabled = false;
  hidden = false;
  open = false;
  scrollTop = 0;
  style = { setProperty() {} };
  children: (FakeElement | FakeText)[] = [];
  parentElement: FakeElement | null = null;
  listeners = new Map<string, ((event: { target?: unknown }) => void)[]>();
  private ownText = '';

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }

  get textContent(): string {
    if (this.ownText) return this.ownText;
    return this.children.map((c) => c.textContent).join('');
  }

  set textContent(v: string) {
    this.ownText = v;
    this.children = [];
  }

  append(...nodes: (FakeElement | FakeText | string)[]): void {
    for (const node of nodes) {
      const item = typeof node === 'string' ? new FakeText(node) : node;
      if (item instanceof FakeElement) item.parentElement = this;
      this.children.push(item);
    }
  }

  addEventListener(type: string, fn: (event: { target?: unknown }) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: { target?: unknown } = {}): void {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
    this.parentElement?.dispatch(type, event);
  }

  click(): void {
    if (this.disabled) return;
    this.dispatch('click', { target: this });
  }

  showModal(): void {
    this.open = true;
  }

  close(): void {
    this.open = false;
  }

  private matches(selector: string): boolean {
    if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1));
    return this.tagName === selector.toLowerCase();
  }

  querySelector<T extends FakeElement = FakeElement>(selector: string): T | null {
    return this.querySelectorAll<T>(selector)[0] ?? null;
  }

  querySelectorAll<T extends FakeElement = FakeElement>(selector: string): T[] {
    const parts = selector.trim().split(/\s+/);
    const out: T[] = [];
    const walk = (el: FakeElement, depth: number) => {
      for (const child of el.children) {
        if (!(child instanceof FakeElement)) continue;
        if (child.matches(parts[depth]!)) {
          if (depth === parts.length - 1) out.push(child as T);
          else walk(child, depth + 1);
        }
        walk(child, depth);
      }
    };
    walk(this, 0);
    return out;
  }
}

const allPlaces = (JSON.parse(fs.readFileSync('data/places.geojson', 'utf8')) as PlaceCollection).features;
const subset = [
  allPlaces.find((p) => p.properties.id === 'convocation-hall')!,
  allPlaces.find((p) => p.properties.id === 'central-library')!,
  allPlaces.find((p) => p.properties.id === 'electrical-engineering')!,
  allPlaces.find((p) => p.properties.id === 'cafe-coffee-day')!,
];

function setupDialog() {
  const dialog = new FakeElement('dialog');
  const toolbar = new FakeElement('div');
  toolbar.className = 'print-toolbar';
  const allLabel = new FakeElement('label');
  const allCheckbox = new FakeElement('input');
  allLabel.append(allCheckbox, ' Select all');
  const matchBtn = new FakeElement('button');
  matchBtn.className = 'print-match-filters';
  matchBtn.hidden = true;
  matchBtn.textContent = 'Match current filters';
  toolbar.append(allLabel, matchBtn);

  const printOptions = new FakeElement('div');
  printOptions.className = 'print-options';
  const actions = new FakeElement('div');
  actions.className = 'print-actions';
  const output = new FakeElement('output');
  const cancelBtn = new FakeElement('button');
  cancelBtn.className = 'print-cancel';
  cancelBtn.textContent = 'Cancel';
  const confirmBtn = new FakeElement('button');
  confirmBtn.className = 'print-confirm';
  confirmBtn.textContent = 'Print';
  actions.append(output, cancelBtn, confirmBtn);
  dialog.append(toolbar, printOptions, actions);

  return { dialog, allCheckbox, matchBtn, printOptions, output, cancelBtn, confirmBtn };
}

describe('createPrintPicker Match current filters', () => {
  it('hides Match current filters when unfiltered, evaluates lazily on open, handles 0 matches, manual edits, and Cancel', () => {
    const ui = setupDialog();
    const prevDocument = globalThis.document;
    globalThis.document = {
      createElement: (tag: string) => new FakeElement(tag),
      createTextNode: (text: string) => new FakeText(text),
      querySelector: (selector: string) => (selector === '#print-picker' ? ui.dialog : null),
    } as unknown as Document;

    try {
      let currentFilter: ReadonlySet<string> | undefined = undefined;
      let printed: string[] = [];
      let filterCalls = 0;

      const openPicker = createPrintPicker(
        subset,
        (ids) => { printed = [...ids].sort(); },
        (place) => place.properties.name,
        () => {
          filterCalls++;
          return currentFilter;
        },
      );

      // Does not evaluate before the picker opens.
      assert.equal(filterCalls, 0);

      // 1. Unfiltered: button hidden, all places checked.
      openPicker();
      assert.equal(filterCalls, 1);
      assert.equal(ui.matchBtn.hidden, true);
      assert.equal(ui.output.textContent, '4 places selected');
      assert.equal(ui.allCheckbox.checked, true);
      assert.equal(ui.allCheckbox.indeterminate, false);

      // Cancel closes the dialog (must not collide with Match current filters).
      ui.cancelBtn.click();
      assert.equal(ui.dialog.open, false);

      // 2. Subset filter: button shown and enabled with visible count.
      currentFilter = new Set(['convocation-hall', 'cafe-coffee-day', 'not-in-subset']);
      openPicker();
      assert.equal(filterCalls, 2);
      assert.equal(ui.matchBtn.hidden, false);
      assert.equal(ui.matchBtn.disabled, false);
      assert.equal(ui.matchBtn.textContent, 'Match current filters (2)');
      // Ordinary open still starts with all places selected.
      assert.equal(ui.output.textContent, '4 places selected');

      // Clicking Match current filters selects only the matching subset.
      ui.matchBtn.click();
      const checkedIds = () => ui.printOptions
        .querySelectorAll('input')
        .filter((input) => input.value && input.checked)
        .map((input) => input.value)
        .sort();
      assert.deepEqual(checkedIds(), ['cafe-coffee-day', 'convocation-hall']);
      assert.equal(ui.output.textContent, '2 places selected');
      assert.equal(ui.allCheckbox.checked, false);
      assert.equal(ui.allCheckbox.indeterminate, true);
      assert.equal(ui.confirmBtn.disabled, false);

      // Manual edit after matching still works and prints the tweaked set.
      const libraryBox = ui.printOptions.querySelectorAll('input').find((input) => input.value === 'central-library')!;
      libraryBox.checked = true;
      ui.dialog.dispatch('change');
      assert.equal(ui.output.textContent, '3 places selected');
      ui.confirmBtn.click();
      assert.deepEqual(printed, ['cafe-coffee-day', 'central-library', 'convocation-hall']);

      // 3. Zero matches: button shown, disabled, count (0).
      currentFilter = new Set();
      openPicker();
      assert.equal(filterCalls, 3);
      assert.equal(ui.matchBtn.hidden, false);
      assert.equal(ui.matchBtn.disabled, true);
      assert.equal(ui.matchBtn.textContent, 'Match current filters (0)');
      // Disabled button does nothing when clicked.
      ui.matchBtn.click();
      assert.equal(ui.output.textContent, '4 places selected');
      ui.cancelBtn.click();
      assert.equal(ui.dialog.open, false);

      // 4. Switching back to unfiltered hides the button again.
      currentFilter = undefined;
      openPicker();
      assert.equal(filterCalls, 4);
      assert.equal(ui.matchBtn.hidden, true);
      assert.equal(ui.matchBtn.disabled, false);
    } finally {
      globalThis.document = prevDocument;
    }
  });
});
