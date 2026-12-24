import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { CAMPUS_CENTER } from '../src/campus.ts';
import { formatDigipin } from '../src/digipin.ts';
import { pinAt, type DroppedPin } from '../src/dropped-pin.ts';
import { displayPlaceName } from '../src/i18n.ts';
import { pinCardContent } from '../src/pin-card.ts';
import type { Place } from '../src/places.ts';

/** Just enough of an element to build the card without a browser, or a map. */
class FakeElement {
  className = '';
  type = '';
  tabIndex = 0;
  textContent = '';
  children: FakeElement[] = [];
  listeners = new Map<string, () => void>();
  tag: string;

  constructor(tag: string) {
    this.tag = tag;
  }

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, listener);
  }

  all(): FakeElement[] {
    return [this, ...this.children.flatMap((child) => child.all())];
  }
}

const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
beforeEach(() => {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: (tag: string) => new FakeElement(tag) },
  });
});
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'document', original);
  else Reflect.deleteProperty(globalThis, 'document');
});

const pin = pinAt(CAMPUS_CENTER)!;

function card(places: Place[], onRemove = () => {}, shown: DroppedPin = pin, getPlaceName?: (place: Place) => string) {
  const link = new FakeElement('div');
  const content = pinCardContent(shown, places, link as unknown as HTMLElement, { onRename() {}, onRemove }, getPlaceName);
  return { link, parts: (content as unknown as FakeElement).all() };
}

test('the card gives the pin\'s DIGIPIN, coordinates, nearest place and link', () => {
  const here = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: pin.point },
    properties: { id: 'made-up-hall', name: 'Made-up Hall' },
  } as unknown as Place;
  const { link, parts } = card([here]);
  const text = parts.map((part) => part.textContent);
  assert.ok(text.includes('Dropped pin'));
  assert.ok(text.includes('At Made-up Hall'));
  assert.ok(text.includes(formatDigipin(pin.code)));
  assert.ok(text.some((line) => /^29\.\d{5}° N, 77\.\d{5}° E$/.test(line)));
  assert.ok(parts.includes(link));
});

test('"Remove pin" removes it', () => {
  let removed = 0;
  const { parts } = card([], () => removed++);
  parts.find((part) => part.textContent === 'Remove pin')!.listeners.get('click')!();
  assert.equal(removed, 1);
});

test('a named pin has its name as the title, and still its DIGIPIN', () => {
  const { parts } = card([], () => {}, { ...pin, name: '<b>Picnic spot</b>' });
  const text = parts.map((part) => part.textContent);
  assert.equal(parts.find((part) => part.tag === 'h2')!.textContent, '<b>Picnic spot</b>');
  assert.ok(!text.includes('Dropped pin'));
  assert.ok(text.includes(formatDigipin(pin.code)));
  assert.ok(text.includes('Change name'));
});

test('the card renders Hindi nearest-place text via getPlaceName and falls back to English', () => {
  const withHindi = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: pin.point },
    properties: { id: 'convocation-hall', name: 'Convocation Hall', name_hi: 'दीक्षान्त भवन' },
  } as unknown as Place;
  const withoutHindi = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: pin.point },
    properties: { id: 'cafe-coffee-day', name: 'Cafe Coffee Day' },
  } as unknown as Place;
  const hi = (p: Place) => displayPlaceName(p, 'hi');
  assert.ok(card([withHindi], () => {}, pin, hi).parts.map((part) => part.textContent).includes('At दीक्षान्त भवन'));
  assert.ok(card([withoutHindi], () => {}, pin, hi).parts.map((part) => part.textContent).includes('At Cafe Coffee Day'));
});
