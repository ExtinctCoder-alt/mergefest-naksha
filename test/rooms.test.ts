import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { checkIndoor, indoorFiles } from '../scripts/indoor.ts';
import { showRoom } from '../src/room-panel-view.ts';
import { findRooms, hasIndoorRooms, roomQuery, type Indoor, type RoomMatch } from '../src/rooms.ts';
import { openSavedRooms } from '../src/saved-places.ts';

const fixture: Indoor = JSON.parse(readFileSync('test/fixtures/sample-hall.json', 'utf8'));

test('New LHC and APJ room searches keep leading zeros and stay separate from Gargi (LHC)', () => {
  const files = indoorFiles(JSON.parse(readFileSync('data/places.geojson', 'utf8')));
  const index: RoomMatch[] = JSON.parse(files['indoor/rooms.json']!);
  const hall: Indoor = JSON.parse(files['indoor/apj-abdul-kalam-block.json']!);
  for (const number of ['001', '003', '004', '005']) {
    assert.ok(!findRooms(index, `LHC ${number}`).some(r => r.building === 'apj-abdul-kalam-block'));
    for (const prefix of ['APJ', 'New LHC', 'New Lecture Hall Complex', 'A.P.J. Abdul Kalam Block room']) {
      const [match] = findRooms(index, `${prefix} ${number}`);
      assert.equal(match?.building, 'apj-abdul-kalam-block');
      assert.equal(match.label, number);
      const room = hall.rooms.find(r => r.id === match.id);
      assert.equal(room?.label, number);
      assert.equal(room.floor, '0');
      assert.equal(match.floorLabel, hall.floors[room.floor]!.label);
    }
  }
});

test('an offset label stays in the diagram and the doorway must still be inside the building', () => {
  const data = structuredClone(fixture);
  const room = data.rooms[0]!;
  room.labelAt = [1, 50];
  assert.deepEqual(checkIndoor(data), []);
  room.labelAt = [101, 50];
  assert.ok(checkIndoor(data).includes('a: invalid label position'));
  room.labelAt = room.at;
  room.at = [1, 50];
  assert.ok(checkIndoor(data).includes('a: outside building'));
});

test('check floor references, outline, unique IDs, signs and survey dates', () => {
  assert.deepEqual(checkIndoor(fixture), []);
  const data = structuredClone(fixture);
  data.floors.g!.checked = '2026-02-29';
  data.rooms[0]!.floor = 'attic';
  data.rooms[1]!.at = [1, 1];
  data.rooms.push({ ...data.rooms[2]!, id: 'other' });
  data.rooms.push({ ...data.rooms[2]!, label: 'other' });
  const errors = checkIndoor(data);
  assert.equal(errors.filter(error => error.includes('duplicate')).length, 2);
  for (const message of ['unknown floor', 'outside building', 'survey date']) {
    assert.ok(errors.some(error => error.includes(message)));
  }
});

test('room searches prefer exact labels and aliases and cap suggestions at three', () => {
  const index = ['1010', '1011', '1012', '101'].map(label => ({
    label, id: label, aliases: ['Demo ' + label], name: 'Sample Hall', building: 'sample', floorLabel: 'First',
  }));
  assert.equal(roomQuery('LHC'), false);
  assert.deepEqual(findRooms(index, 'room 101').map(r => r.id), ['101', '1010', '1011']);
  assert.equal(findRooms(index, 'demo101')[0]?.id, '101');
  assert.deepEqual(findRooms(index, 'room'), []);
});

test('the survey needs each facility on each floor', () => {
  const data = structuredClone(fixture);
  data.floors.first!.facilities = data.floors.first!.facilities.filter(f => f.kind !== 'lift');
  assert.deepEqual(checkIndoor(data), ['first: missing lift']);
});

test('building names and aliases qualify room labels and aliases', () => {
  const hall = {
    building: 'lecture-hall-complex', name: 'New Lecture Hall Complex', buildingAliases: ['LHC'],
    floorLabel: 'First', id: '101', label: '101', aliases: ['Lab 1'],
  };
  const other = { ...hall, building: 'other', name: 'Other Hall', buildingAliases: [] };
  for (const query of ['LHC 101', 'new lecture hall complex room 101', 'L.H.C. Lab 1', 'lhc101']) {
    assert.deepEqual(findRooms([other, hall], query), [hall]);
  }
  assert.deepEqual(findRooms([hall], 'LHC'), []);
  assert.deepEqual(findRooms([hall], 'room LHC'), []);
});

test('absent facilities must be explicit and cannot also be drawn', () => {
  const data = structuredClone(fixture);
  const floor = data.floors.first!;
  floor.facilities = floor.facilities.filter(f => f.kind === 'stairs');
  floor.absent = ['lift', 'toilet'];
  assert.deepEqual(checkIndoor(data), []);
  floor.facilities.push({ kind: 'lift', label: 'Lift', at: [45, 75] });
  assert.ok(checkIndoor(data).includes('first: lift is both present and absent'));
});

test('an upstairs room must refer to an entrance facility in the building', () => {
  const data = structuredClone(fixture);
  data.rooms[1]!.entrance = 'Stairs';
  assert.ok(checkIndoor(data).includes('b: unknown entrance Stairs'));
});

test('hasIndoorRooms checks whether a building has indexed rooms', () => {
  const index: RoomMatch[] = [
    { building: 'sample-hall', name: 'Sample Hall', id: 'a', label: 'G01', aliases: [], floorLabel: 'Ground floor' },
  ];
  assert.equal(hasIndoorRooms(index, 'sample-hall'), true);
  assert.equal(hasIndoorRooms(index, 'other-hall'), false);
  assert.equal(hasIndoorRooms([], 'sample-hall'), false);
});

class FakeNode {
  tag: string;
  className = '';
  type = '';
  textContent = '';
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  children: FakeNode[] = [];
  listeners = new Map<string, (() => void)[]>();
  open = false;
  scrollTop = 0;
  removed = false;
  focused = false;
  hidden = false;
  readOnly = false;
  value = '';
  select(): void {}

  constructor(tag: string) {
    this.tag = tag;
  }

  append(...nodes: (FakeNode | string)[]): void {
    for (const node of nodes) {
      this.children.push(typeof node === 'string' ? textNode(node) : node);
    }
  }

  replaceChildren(...nodes: (FakeNode | string)[]): void {
    this.children = [];
    this.append(...nodes);
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getAttribute(name: string): string | undefined {
    return this.attrs.get(name);
  }

  addEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter(item => item !== listener));
  }

  click(): void {
    for (const listener of this.listeners.get('click') ?? []) listener();
  }

  showModal(): void {
    this.open = true;
  }

  close(): void {
    this.open = false;
    const listeners = this.listeners.get('close') ?? [];
    this.listeners.delete('close');
    for (const listener of listeners) listener();
  }

  remove(): void {
    this.removed = true;
  }

  focus(): void {
    this.focused = true;
  }

  all(): FakeNode[] {
    return [this, ...this.children.flatMap(child => child.all())];
  }

  querySelectorAll(selector: string): FakeNode[] {
    return this.all().filter(node => node !== this && node.tag === selector);
  }

  querySelector(selector: string): FakeNode | undefined {
    if (selector === 'button[aria-pressed="true"]') {
      return this.all().find(node => node.tag === 'button' && node.getAttribute('aria-pressed') === 'true');
    }
    return this.querySelectorAll(selector)[0];
  }
}

function textNode(text: string): FakeNode {
  const node = new FakeNode('#text');
  node.textContent = text;
  return node;
}

function withFakeDom(
  fetchImpl: (url: URL) => Promise<{ ok: boolean; json: () => Promise<unknown> }>,
  run: (body: FakeNode) => Promise<void>,
) {
  const origDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const origFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const body = new FakeNode('body');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      body,
      createElement: (tag: string) => new FakeNode(tag),
      createElementNS: (_ns: string, tag: string) => new FakeNode(tag),
    },
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: fetchImpl,
  });
  return run(body).finally(() => {
    if (origDoc) Object.defineProperty(globalThis, 'document', origDoc);
    else Reflect.deleteProperty(globalThis, 'document');
    if (origFetch) Object.defineProperty(globalThis, 'fetch', origFetch);
    else Reflect.deleteProperty(globalThis, 'fetch');
  });
}

test('showRoom without an id opens the first floor unselected, lets users browse, and restores focus', async () => {
  const requested: string[] = [];
  await withFakeDom(
    async (url) => {
      requested.push(url.href);
      return { ok: true, json: async () => fixture };
    },
    async (body) => {
      const trigger = new FakeNode('button');
      await showRoom({ building: 'sample-hall', name: 'Sample Hall' }, new URL('https://example.test/indoor/'), trigger as unknown as HTMLElement);
      assert.deepEqual(requested, ['https://example.test/indoor/sample-hall.json']);
      const dialog = body.children[0]!;
      assert.equal(dialog.tag, 'dialog');
      assert.equal(dialog.getAttribute('aria-label'), 'Sample Hall');
      const heading = () => dialog.all().find(n => n.tag === 'h3')!.textContent;
      assert.equal(heading(), 'Ground floor');
      assert.ok(dialog.all().some(n => n.tag === 'p' && n.textContent === 'Choose a room for directions.'));
      assert.ok(dialog.all().some(n => n.tag === 'p' && n.textContent.includes('West gate')));

      const buttons = () => dialog.querySelectorAll('button');
      const groundTab = () => buttons().find(b => b.dataset.floor === 'g')!;
      const firstTab = () => buttons().find(b => b.dataset.floor === 'first')!;
      assert.equal(groundTab().getAttribute('aria-pressed'), 'true');
      assert.equal(firstTab().getAttribute('aria-pressed'), 'false');

      const g01 = buttons().find(b => b.textContent === 'G01')!;
      assert.equal(g01.getAttribute('aria-pressed'), 'false');
      g01.click();
      assert.equal(heading(), 'G01 · Ground floor');
      assert.ok(dialog.all().some(n => n.tag === 'p' && n.textContent.includes('Take the first door on the left.')));
      assert.equal(buttons().find(b => b.textContent === 'G01')!.getAttribute('aria-pressed'), 'true');
      assert.equal(buttons().find(b => b.textContent === 'G01')!.focused, true);

      firstTab().click();
      assert.equal(heading(), 'First floor');
      assert.equal(groundTab().getAttribute('aria-pressed'), 'false');
      assert.equal(firstTab().getAttribute('aria-pressed'), 'true');
      assert.ok(dialog.all().some(n => n.tag === 'p' && n.textContent === 'Choose a room for directions.'));
      assert.ok(dialog.all().some(n => n.tag === 'p' && n.textContent.includes('No toilet on this floor')));
      const room101 = buttons().find(b => b.textContent === '101')!;
      assert.equal(room101.getAttribute('aria-pressed'), 'false');

      const close = buttons().find(b => b.textContent === 'Close')!;
      close.click();
      assert.equal(dialog.removed, true);
      assert.equal(trigger.focused, true);
    },
  );
});

test('the star saves the room selected in the panel, and is left out without a room or storage', async () => {
  const values = new Map<string, string>();
  const savedRooms = openSavedRooms((id) => id, () => ({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
  }))!;
  await withFakeDom(
    async () => ({ ok: true, json: async () => fixture }),
    async (body) => {
      const root = new URL('https://example.test/indoor/');
      const trigger = new FakeNode('button') as unknown as HTMLElement;
      await showRoom({ building: 'sample-hall', name: 'Sample Hall' }, root, trigger, { savedRooms });
      const button = (text: string) => body.children[0]!.querySelectorAll('button').find(b => b.textContent === text);
      assert.equal(button('☆ Save room'), undefined);

      button('G01')!.click();
      button('☆ Save room')!.click();
      assert.equal(button('★ Saved')!.getAttribute('aria-label'), 'Remove room G01 from My rooms');
      assert.deepEqual(savedRooms.all(), [{ building: 'sample-hall', id: 'a', label: 'G01', name: 'Sample Hall', note: '' }]);

      button('First floor')!.click();
      button('101')!.click();
      assert.ok(button('☆ Save room'));
      button('Ground floor')!.click();
      button('G01')!.click();
      button('★ Saved')!.click();
      assert.deepEqual(savedRooms.all(), []);

      await showRoom({ building: 'sample-hall', name: 'Sample Hall', id: 'a' }, root, trigger);
      assert.ok(!body.children[1]!.querySelectorAll('button').some(b => b.textContent.includes('Save')));
    },
  );
});

test('showRoom shows an unavailable message when the building file fails to load', async () => {
  await withFakeDom(
    async () => ({ ok: false, json: async () => ({}) }),
    async (body) => {
      const trigger = new FakeNode('button');
      await showRoom({ building: 'missing', name: 'Missing Hall' }, new URL('https://example.test/indoor/'), trigger as unknown as HTMLElement);
      const dialog = body.children[0]!;
      assert.ok(dialog.all().some(n => n.tag === 'section' && n.textContent.includes('Room directions unavailable')));
      dialog.querySelectorAll('button').find(b => b.textContent === 'Close')!.click();
      assert.equal(trigger.focused, true);
    },
  );
});

function withFakeBrowserEnv(run: (copied: string[]) => Promise<void>) {
  const origWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const origNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const copied: string[] = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      matchMedia: () => ({ matches: false }),
      setTimeout: () => 1,
      clearTimeout: () => {},
    },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (text: string) => { copied.push(text); },
      },
    },
  });
  return run(copied).finally(() => {
    if (origWindow) Object.defineProperty(globalThis, 'window', origWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (origNavigator) Object.defineProperty(globalThis, 'navigator', origNavigator);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
}

test('showRoom shows Share room for selected rooms, fires onSelect/onClose, and supports handle.select', async () => {
  const selected: (string | undefined)[] = [];
  let closed = 0;
  let ready: { select(roomId: string): boolean } | undefined;
  await withFakeBrowserEnv(async (copied) => {
    await withFakeDom(
      async () => ({ ok: true, json: async () => fixture }),
      async (body) => {
        const trigger = new FakeNode('button');
        await showRoom(
          { building: 'sample-hall', name: 'Sample Hall' },
          new URL('https://example.test/indoor/'),
          trigger as unknown as HTMLElement,
          {
            shareUrl: (roomId) => `https://example.test/#room=sample-hall/${roomId}`,
            onSelect: (roomId) => { selected.push(roomId); },
            onClose: () => { closed += 1; },
            onReady: (handle) => { ready = handle; },
          },
        );
        const dialog = body.children[0]!;
        const buttons = () => dialog.querySelectorAll('button');
        assert.equal(buttons().some(b => b.textContent === 'Share room'), false);

        buttons().find(b => b.textContent === 'G01')!.click();
        assert.deepEqual(selected, ['a']);
        const share = buttons().find(b => b.textContent === 'Share room')!;
        share.click();
        await Promise.resolve();
        assert.deepEqual(copied, ['https://example.test/#room=sample-hall/a']);

        assert.equal(ready?.select('b'), true);
        assert.equal(dialog.all().find(n => n.tag === 'h3')!.textContent, '101 · First floor');
        assert.equal(ready?.select('missing'), false);

        buttons().find(b => b.textContent === 'Ground floor')!.click();
        assert.deepEqual(selected, ['a', undefined]);

        buttons().find(b => b.textContent === 'Close')!.click();
        assert.equal(closed, 1);
        assert.equal(trigger.focused, true);
      },
    );
  });
});

test('showRoom keeps browsing available for an unknown room id', async () => {
  await withFakeDom(
    async () => ({ ok: true, json: async () => fixture }),
    async (body) => {
      const trigger = new FakeNode('button');
      await showRoom(
        { building: 'sample-hall', name: 'Sample Hall', id: 'nope' },
        new URL('https://example.test/indoor/'),
        trigger as unknown as HTMLElement,
      );
      const dialog = body.children[0]!;
      assert.ok(dialog.all().some(n => n.tag === 'p' && n.textContent.includes('Room "nope" was not found')));
      assert.equal(dialog.all().find(n => n.tag === 'h3')!.textContent, 'Ground floor');
      dialog.querySelectorAll('button').find(b => b.textContent === 'G01')!.click();
      assert.equal(dialog.all().find(n => n.tag === 'h3')!.textContent, 'G01 · Ground floor');
    },
  );
});

test('showRoom aborts a slow layout load without calling onClose or restoring focus', async () => {
  let resolveFetch!: (value: { ok: boolean; json: () => Promise<unknown> }) => void;
  let closed = 0;
  const controller = new AbortController();
  await withFakeDom(
    () => new Promise(resolve => { resolveFetch = resolve; }),
    async (body) => {
      const trigger = new FakeNode('button');
      const task = showRoom(
        { building: 'sample-hall', name: 'Sample Hall', id: 'b' },
        new URL('https://example.test/indoor/'),
        trigger as unknown as HTMLElement,
        {
          signal: controller.signal,
          onClose: () => { closed += 1; },
        },
      );
      const dialog = body.children[0]!;
      controller.abort();
      resolveFetch({ ok: true, json: async () => fixture });
      await task;
      assert.equal(dialog.removed, true);
      assert.equal(closed, 0);
      assert.equal(trigger.focused, false);
    },
  );
});
