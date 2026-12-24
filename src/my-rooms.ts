import type { RoomMatch } from './rooms.ts';
import { isSameRoom, type RoomKey, type SavedRoom, type SavedRooms } from './saved-places.ts';

const NOTE_LENGTH = 80;

export interface MyRooms {
  saved: SavedRooms;
  loadIndex(): Promise<RoomMatch[]>;
  /** The building's name in the language shown. */
  buildingName(room: SavedRoom): string;
  open(
    room: RoomKey & { name: string },
    returnFocusTo: Pick<HTMLElement, 'focus'>,
    options: { onStar(): void; onError(message: string): void },
  ): void;
}

function noteForm(room: string, note: string, saveNote: (note: string) => void, close: () => void): HTMLFormElement {
  const form = document.createElement('form');
  form.className = 'list-name-form';
  const label = document.createElement('label');
  label.textContent = `Note for ${room}`;
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = NOTE_LENGTH;
  input.placeholder = 'Maths, Mon and Wed 9 am';
  input.value = note;
  label.append(input);
  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = 'Save note';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', close);
  form.append(label, save, cancel);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveNote(input.value);
    close();
  });
  return form;
}

/**
 * Lists the saved rooms, each opening its directions. The function returned draws them again:
 * call it on opening the dialog, so rooms saved since then are there.
 */
export function setUpMyRooms(section: HTMLElement, { saved, loadIndex, buildingName, open }: MyRooms): () => void {
  const heading = document.createElement('h3');
  heading.textContent = 'My rooms';
  heading.tabIndex = -1;
  const status = document.createElement('p');
  status.setAttribute('role', 'alert');
  const content = document.createElement('div');
  content.className = 'my-lists my-rooms';
  section.append(heading, status, content);

  let rows: { room: SavedRoom; item: HTMLLIElement; focus(): void; update(index: RoomMatch[]): void }[] = [];

  function createRow(room: SavedRoom): (typeof rows)[number] {
    const item = document.createElement('li');
    const building = buildingName(room);
    let label = room.label;

    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.addEventListener('click', () => {
      status.textContent = '';
      // The panel opens over this list, and its star can add or remove rows.
      open({ building: room.building, id: room.id, name: building }, {
        focus: () => (rows.find((row) => isSameRoom(row.room, room)) ?? heading).focus(),
      }, {
        onStar: render,
        onError(message) { status.textContent = message; },
      });
    });
    // Takes the button's place when the room is no longer in its building's survey.
    const title = document.createElement('p');
    title.className = 'my-room-title';
    const gone = document.createElement('p');
    gone.textContent = "This room isn't on the map any more.";

    const note = document.createElement('p');
    const edit = document.createElement('button');
    edit.type = 'button';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove';
    const actions = document.createElement('div');
    actions.className = 'list-management';
    actions.append(edit, remove);

    function sync(): void {
      const text = `${label} · ${building}`;
      openButton.textContent = title.textContent = text;
      const current = saved.all().find((other) => isSameRoom(other, room))?.note ?? '';
      note.textContent = current;
      note.hidden = !current;
      edit.textContent = current ? 'Edit note' : 'Add note';
      edit.setAttribute('aria-label', `${edit.textContent} for ${text}`);
      remove.setAttribute('aria-label', `Remove ${text}`);
    }

    edit.addEventListener('click', () => {
      const close = () => {
        form.remove();
        actions.hidden = false;
        edit.focus();
      };
      const form = noteForm(label, note.textContent!, (text) => {
        saved.setNote(room, text);
        sync();
      }, close);
      actions.after(form);
      actions.hidden = true;
      form.querySelector('input')!.focus();
    });
    remove.addEventListener('click', () => {
      const index = rows.findIndex((row) => row.item === item);
      saved.remove(room);
      item.remove();
      rows.splice(index, 1);
      if (!rows.length) render();
      (rows[Math.min(index, rows.length - 1)] ?? heading).focus();
    });

    item.append(openButton, note, actions);
    sync();
    return {
      room,
      item,
      focus: () => (openButton.isConnected ? openButton : edit).focus(),
      update(index) {
        const match = index.find((other) => isSameRoom(other, room));
        label = match?.label ?? room.label;
        sync();
        if (match) return;
        const hadFocus = document.activeElement === openButton;
        openButton.replaceWith(title);
        note.after(gone);
        if (hadFocus) edit.focus();
      },
    };
  }

  function render(): void {
    status.textContent = '';
    const drawn = rows = saved.all().map(createRow);
    if (!drawn.length) {
      const empty = document.createElement('p');
      empty.textContent = 'Search for a room, like "APJ 004", and choose Save room.';
      content.replaceChildren(empty);
      return;
    }
    const list = document.createElement('ul');
    // Safari stops calling it a list once CSS removes the bullets, unless the role is explicit.
    list.setAttribute('role', 'list');
    list.append(...drawn.map((row) => row.item));
    content.replaceChildren(list);
    // Without the index nobody knows whether a room is gone, so the rows stay as they are.
    loadIndex().then((index) => {
      for (const row of drawn) row.update(index);
    }, () => {});
  }

  return render;
}
