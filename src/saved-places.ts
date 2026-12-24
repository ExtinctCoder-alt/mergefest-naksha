import type { Place } from './places.ts';

export const RECENT_LIMIT = 5;
const SAVED_PLACES = 'naksha.saved-places.v1';
const NAMED_LISTS = 'naksha.named-lists.v1';
const SAVED_ROOMS = 'naksha.saved-rooms.v1';

type SavedStorage = Pick<Storage, 'getItem' | 'setItem'>;

function savedJson(key: string, storage: () => SavedStorage) {
  return {
    read: () => JSON.parse(storage().getItem(key) ?? 'null'),
    write: (value: unknown) => storage().setItem(key, JSON.stringify(value)),
  };
}

function currentIds(value: unknown, resolve: (id: string) => string | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.map((id) => (typeof id === 'string' ? resolve(id) : undefined));
  // Two old ids can lead to the same place.
  return [...new Set(ids.filter((id) => id !== undefined))];
}

interface SavedIds {
  /** In the order they were starred, so existing chips never move. */
  starred: string[];
  /** Newest first. */
  recent: string[];
}

interface SavedData extends SavedIds {
  /** What to call the saved buildings before their list has loaded. Places aren't in here. */
  names: Record<string, string>;
}

function savedNames(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(Object.entries(value).filter(([, name]) => typeof name === 'string' && name.trim()));
}

export interface SavedPlaces {
  /** What to show as chips. A starred place isn't repeated among the recent ones. */
  list(): SavedIds;
  isStarred(id: string): boolean;
  /** `name` is only for a building that isn't in the directory. */
  toggleStar(id: string, name?: string): void;
  opened(id: string, name?: string): void;
  clearRecent(): void;
  /** The name a building was saved with. */
  nameOf(id: string): string | undefined;
  /** Saves the current names, and drops what `resolve` now says is gone. */
  updateNames(current: (id: string) => string | undefined): void;
}

/**
 * Starred and recently opened places and buildings, kept only in this browser.
 * `resolve` gives the current id, or undefined if it's gone.
 * Returns undefined when storage is blocked or full.
 */
export function openSavedPlaces(
  resolve: (id: string) => string | undefined,
  storage: () => SavedStorage = () => localStorage,
): SavedPlaces | undefined {
  const stored = savedJson(SAVED_PLACES, storage);

  // Read every time rather than keeping a copy, so that two open tabs don't undo each other's changes.
  function read(): SavedData {
    try {
      const data = stored.read();
      return {
        starred: currentIds(data?.starred, resolve),
        recent: currentIds(data?.recent, resolve).slice(0, RECENT_LIMIT),
        names: savedNames(data?.names),
      };
    } catch {
      return { starred: [], recent: [], names: {} };
    }
  }

  /** Leaves out the names that are no longer needed. */
  function toStore({ starred, recent, names }: SavedData): SavedIds & Partial<SavedData> {
    const used = Object.entries(names).filter(([id]) => starred.includes(id) || recent.includes(id));
    return { starred, recent, ...(used.length ? { names: Object.fromEntries(used) } : {}) };
  }

  function write(data: SavedData): void {
    try {
      stored.write(toStore(data));
    } catch {
      // Storage can fill up later. What was saved before is still there.
    }
  }

  try {
    // Reading can work where writing doesn't, so try both. This also stores the current ids.
    stored.write(toStore(read()));
  } catch {
    return undefined;
  }

  return {
    list() {
      const { starred, recent } = read();
      return { starred, recent: recent.filter((id) => !starred.includes(id)) };
    },
    isStarred: (id) => read().starred.includes(id),
    toggleStar(id, name) {
      const { starred, recent, names } = read();
      write({
        starred: starred.includes(id) ? starred.filter((other) => other !== id) : [...starred, id],
        recent,
        names: name ? { ...names, [id]: name } : names,
      });
    },
    opened(id, name) {
      const { starred, recent, names } = read();
      write({
        starred,
        recent: [id, ...recent.filter((other) => other !== id)].slice(0, RECENT_LIMIT),
        names: name ? { ...names, [id]: name } : names,
      });
    },
    clearRecent() {
      write({ ...read(), recent: [] });
    },
    nameOf: (id) => read().names[id],
    updateNames(current) {
      const data = read();
      const names = Object.fromEntries(Object.entries(data.names).map(([id, name]) => [id, current(id) ?? name]));
      write({ ...data, names });
    },
  };
}

export interface NamedPlaceList {
  readonly id: string;
  readonly name: string;
  readonly placeIds: readonly string[];
}

type NameResult = { list: NamedPlaceList } | { error: string };

export interface NamedPlaceLists {
  all(): readonly NamedPlaceList[];
  create(name: string): NameResult;
  rename(id: string, name: string): NameResult;
  remove(id: string): void;
  setMembership(id: string, placeId: string, included: boolean): void;
  /** The list already saved with this name, or this name and a number, and the same places. */
  findCopy(name: string, placeIds: readonly string[]): NamedPlaceList | undefined;
  /** Saves a shared list. A taken name gets a number, so no other list is changed. */
  saveCopy(name: string, placeIds: readonly string[]): NamedPlaceList;
}

export function openNamedPlaceLists(
  resolve: (id: string) => string | undefined,
  storage: () => SavedStorage = () => localStorage,
): NamedPlaceLists {
  const stored = savedJson(NAMED_LISTS, storage);
  let memory: NamedPlaceList[] = [];
  let sessionOnly = false;

  function read(): NamedPlaceList[] {
    if (sessionOnly) return memory;
    try {
      const data = stored.read();
      memory = Array.isArray(data) ? data.flatMap((entry) => {
        if (typeof entry?.id !== 'string' || typeof entry.name !== 'string' || !entry.name.trim()) return [];
        return [{ id: entry.id, name: entry.name.trim(), placeIds: currentIds(entry.placeIds, resolve) }];
      }) : [];
    } catch {
      // Use the last snapshot if reading becomes unavailable.
    }
    return memory;
  }

  function write(lists: NamedPlaceList[]): void {
    memory = lists;
    if (sessionOnly) return;
    try {
      stored.write(lists);
    } catch {
      // Keep subsequent edits together even if reads still work after a failed write.
      sessionOnly = true;
    }
  }

  function saveName(name: string, id?: string): NameResult {
    const trimmed = name.trim();
    if (!trimmed) return { error: 'Enter a list name.' };
    const lists = read();
    if (lists.some((list) => list.id !== id && list.name.toLowerCase() === trimmed.toLowerCase())) {
      return { error: 'A list with this name already exists.' };
    }
    if (id !== undefined) {
      const existing = lists.find((list) => list.id === id);
      if (!existing) return { error: 'This list no longer exists.' };
      const list = { ...existing, name: trimmed };
      write(lists.map((other) => (other.id === id ? list : other)));
      return { list };
    }
    return { list: addList(trimmed, []) };
  }

  /** Goes through "Name", "Name (2)", "Name (3)"… to a list with these places or a free name. */
  function findSlot(name: string, placeIds: readonly string[]): { name: string; saved?: NamedPlaceList } {
    const wanted = new Set(placeIds);
    const byName = new Map(read().map((list) => [list.name.toLowerCase(), list]));
    for (let number = 1; ; number += 1) {
      const candidate = number === 1 ? name.trim() : `${name.trim()} (${number})`;
      const saved = byName.get(candidate.toLowerCase());
      if (!saved) return { name: candidate };
      if (saved.placeIds.length === wanted.size && saved.placeIds.every((id) => wanted.has(id))) {
        return { name: saved.name, saved };
      }
    }
  }

  function addList(name: string, placeIds: readonly string[]): NamedPlaceList {
    const list = { id: crypto.getRandomValues(new Uint32Array(4)).join('-'), name, placeIds };
    write([...read(), list]);
    return list;
  }

  return {
    all: read,
    create: saveName,
    findCopy: (name, placeIds) => findSlot(name, placeIds).saved,
    saveCopy(name, placeIds) {
      const slot = findSlot(name, placeIds);
      return slot.saved ?? addList(slot.name, placeIds);
    },
    rename: (id, name) => saveName(name, id),
    remove(id) {
      write(read().filter((list) => list.id !== id));
    },
    setMembership(id, placeId, included) {
      const current = resolve(placeId);
      if (!current) return;
      write(read().map((list) => {
        if (list.id !== id || list.placeIds.includes(current) === included) return list;
        const placeIds = included ? [...list.placeIds, current] : list.placeIds.filter((other) => other !== current);
        return { ...list, placeIds };
      }));
    },
  };
}

/** A room is its building's id and its own id, as two buildings can both have a room 004. */
export interface RoomKey {
  readonly building: string;
  readonly id: string;
}

export interface SavedRoom extends RoomKey {
  /** The room's label and its building's name, to show when the room index can't be used. */
  readonly label: string;
  readonly name: string;
  readonly note: string;
}

export interface SavedRooms {
  /** In the order they were saved. A room stays until it's removed, even if it's no longer on the map. */
  all(): readonly SavedRoom[];
  isSaved(room: RoomKey): boolean;
  save(room: Omit<SavedRoom, 'note'>): void;
  remove(room: RoomKey): void;
  setNote(room: RoomKey, note: string): void;
}

/** Whether both are the same room. */
export function isSameRoom(a: RoomKey, b: RoomKey): boolean {
  return a.building === b.building && a.id === b.id;
}

/**
 * Saved rooms and their notes, kept only in this browser.
 * `resolve` gives a building's current id, or undefined if it's gone.
 * Returns undefined when storage is blocked or full.
 */
export function openSavedRooms(
  resolve: (id: string) => string | undefined,
  storage: () => SavedStorage = () => localStorage,
): SavedRooms | undefined {
  const stored = savedJson(SAVED_ROOMS, storage);
  // Notes of rooms removed since the page opened, so that a second tap on the star undoes the first.
  const removedNotes = new Map<string, string>();
  const noteKey = ({ building, id }: RoomKey) => JSON.stringify([building, id]);

  // Read every time rather than keeping a copy, so that two open tabs don't undo each other's changes.
  function read(): SavedRoom[] {
    let data: unknown;
    try {
      data = stored.read();
    } catch {
      return [];
    }
    if (!Array.isArray(data)) return [];
    const rooms: SavedRoom[] = [];
    for (const entry of data) {
      if (typeof entry?.building !== 'string' || typeof entry.id !== 'string') continue;
      const { id, label, name, note } = entry;
      const room = {
        // A building that's gone keeps its old id, so that its rooms can still be listed and removed.
        building: resolve(entry.building) ?? entry.building,
        id,
        label: typeof label === 'string' ? label : id,
        name: typeof name === 'string' ? name : '',
        note: typeof note === 'string' ? note : '',
      };
      // Two old building ids can lead to the same room.
      const same = rooms.findIndex((other) => isSameRoom(other, room));
      if (same < 0) rooms.push(room);
      else if (!rooms[same]!.note) rooms[same] = { ...rooms[same]!, note: room.note };
    }
    return rooms;
  }

  function write(rooms: SavedRoom[]): void {
    try {
      stored.write(rooms);
    } catch {
      // Storage can fill up later. What was saved before is still there.
    }
  }

  try {
    // Reading can work where writing doesn't, so try both. This also stores the current ids.
    stored.write(read());
  } catch {
    return undefined;
  }

  return {
    all: read,
    isSaved: (room) => read().some((other) => isSameRoom(other, room)),
    save({ building, id, label, name }) {
      const rooms = read();
      const room = { building, id, label, name, note: removedNotes.get(noteKey({ building, id })) ?? '' };
      if (!rooms.some((other) => isSameRoom(other, room))) write([...rooms, room]);
    },
    remove(room) {
      const rooms = read();
      const saved = rooms.find((other) => isSameRoom(other, room));
      if (!saved) return;
      removedNotes.set(noteKey(room), saved.note);
      write(rooms.filter((other) => other !== saved));
    },
    setNote(room, note) {
      write(read().map((other) => (isSameRoom(other, room) ? { ...other, note: note.trim() } : other)));
    },
  };
}

interface Chip {
  item: HTMLLIElement;
  open: HTMLButtonElement;
  unstar: HTMLButtonElement;
}

/** A building that isn't in the directory, with the id it's saved under. */
export interface SavedBuilding {
  id: string;
  label: string;
}

export interface SavedPlacesUi {
  /** Call when the details of a place or building open. */
  opened(target: Place | SavedBuilding): void;
  /** A star button for what's open. Only the last one made is kept up to date. */
  createStarButton(target: Place | SavedBuilding): HTMLButtonElement;
  /** Redraws the chips when the display language changes or the buildings have loaded. */
  refreshLabels(): void;
}

/** Shows the saved places as a row of chips. `focusWhenEmpty` gets focus when the last chip goes. */
export function setUpSavedPlaces(
  saved: SavedPlaces | undefined,
  container: HTMLElement,
  places: readonly Place[],
  onChoose: (place: Place, chip: HTMLButtonElement) => void,
  focusWhenEmpty: () => HTMLElement,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  onChooseBuilding?: (id: string, chip: HTMLButtonElement) => void,
): SavedPlacesUi | undefined {
  if (!saved) return undefined;

  const placesById = new Map(places.map((place) => [place.properties.id, place]));
  // Chips are reused, so that closing a popup can give focus back to the chip that opened it.
  const chips = new Map<string, Chip>();
  let syncStarButton: (() => void) | undefined;

  function labelOf(id: string): string {
    const place = placesById.get(id);
    return place ? getPlaceName(place) : saved!.nameOf(id) ?? 'Mapped building';
  }

  function describe(target: Place | SavedBuilding): SavedBuilding {
    return 'properties' in target ? { id: target.properties.id, label: getPlaceName(target) } : target;
  }

  /** Only a building's name has to be saved, as a place's comes with the page. */
  function nameToSave(target: Place | SavedBuilding): string | undefined {
    return 'properties' in target ? undefined : target.label;
  }

  function createList(label: string): HTMLUListElement {
    const list = document.createElement('ul');
    // Safari stops calling it a list once CSS removes the bullets, unless the role is explicit.
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', label);
    return list;
  }

  const starredList = createList('Starred places');
  const recentList = createList('Recent places');
  const scroller = document.createElement('div');
  scroller.className = 'saved-places-scroll';
  scroller.append(starredList, recentList);

  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'saved-places-clear';
  clear.textContent = 'Clear';
  clear.setAttribute('aria-label', 'Clear recent places');
  clear.addEventListener('click', () => {
    saved.clearRecent();
    render();
    focusChip(0);
  });
  container.append(scroller, clear);

  function focusChip(index: number): void {
    const buttons = scroller.querySelectorAll<HTMLButtonElement>('.saved-place-open');
    (buttons[Math.min(index, buttons.length - 1)] ?? focusWhenEmpty()).focus();
  }

  function chipFor(id: string): Chip {
    const existing = chips.get(id);
    if (existing) return existing;

    const place = placesById.get(id);
    const shown = labelOf(id);
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'saved-place-open';
    open.textContent = shown;
    open.title = shown;
    open.addEventListener('click', () => (place ? onChoose(place, open) : onChooseBuilding?.(id, open)));

    const unstar = document.createElement('button');
    unstar.type = 'button';
    unstar.className = 'saved-place-unstar';
    unstar.textContent = '★';
    unstar.setAttribute('aria-label', `Remove ${shown} from starred`);
    unstar.addEventListener('click', () => {
      const index = [...starredList.children].indexOf(item);
      saved!.toggleStar(id, place ? undefined : labelOf(id));
      render();
      // The chip stays, among the recent ones, if the place was opened lately.
      if (item.isConnected) open.focus();
      else focusChip(index);
    });

    const item = document.createElement('li');
    item.append(open, unstar);
    const chip = { item, open, unstar };
    chips.set(id, chip);
    return chip;
  }

  function fill(list: HTMLUListElement, ids: string[], starred: boolean): void {
    list.hidden = ids.length === 0;
    list.replaceChildren(
      ...ids.map((id) => {
        const { item, open, unstar } = chipFor(id);
        const shown = labelOf(id);
        open.textContent = shown;
        open.title = shown;
        unstar.setAttribute('aria-label', `Remove ${shown} from starred`);
        unstar.hidden = !starred;
        return item;
      }),
    );
  }

  function render(): void {
    const { starred, recent } = saved!.list();
    fill(starredList, starred, true);
    fill(recentList, recent, false);
    clear.hidden = recent.length === 0;
    container.hidden = starred.length + recent.length === 0;
    syncStarButton?.();
  }

  render();
  // Another tab changed them.
  window.addEventListener('storage', render);

  return {
    opened(target) {
      saved.opened(describe(target).id, nameToSave(target));
      render();
    },
    createStarButton(target) {
      const { id, label: shown } = describe(target);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'place-share-button';
      syncStarButton = () => {
        const starred = saved.isStarred(id);
        button.textContent = starred ? '★ Starred' : '☆ Star';
        button.setAttribute('aria-label', starred ? `Remove ${shown} from starred` : `Add ${shown} to starred`);
      };
      syncStarButton();
      button.addEventListener('click', () => {
        saved.toggleStar(id, nameToSave(target));
        render();
      });
      return button;
    },
    refreshLabels() {
      // Redrawing takes the focus off a chip, and this can happen while someone is on one.
      const focused = document.activeElement as HTMLElement | null;
      const onChip = scroller.contains(focused);
      render();
      if (!onChip) return;
      if (focused!.isConnected) focused!.focus();
      else focusChip(0);
    },
  };
}
