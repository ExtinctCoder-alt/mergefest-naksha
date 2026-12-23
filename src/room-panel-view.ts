import type { Indoor, Point } from './rooms.ts';

export interface RoomPanelTarget {
  building: string;
  name: string;
  id?: string;
}

function button(label: string, action: () => void) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  node.addEventListener('click', action);
  return node;
}

function diagram(data: Indoor, floorId: string, selected: string) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-6 -6 112 112');
  svg.setAttribute('aria-hidden', 'true');
  const floor = data.floors[floorId]!;
  function line(points: Point[], kind: string) {
    const path = document.createElementNS(ns, 'polyline');
    path.setAttribute('points', points.join(' '));
    path.setAttribute('class', kind);
    svg.append(path);
  }
  function mark([x, y]: Point, label: string, active = false) {
    const text = document.createElementNS(ns, 'text');
    text.setAttribute('x', String(x));
    text.setAttribute('y', String(y));
    text.textContent = label;
    if (active) {
      const ring = document.createElementNS(ns, 'circle');
      ring.setAttribute('cx', String(x));
      ring.setAttribute('cy', String(y));
      ring.setAttribute('r', '7');
      svg.append(ring);
      text.setAttribute('class', 'selected');
    }
    svg.append(text);
  }
  line(data.outline, 'outline');
  for (const path of floor.corridors) line(path, 'corridor');
  for (const { kind, label, at } of floor.facilities) {
    if (kind === 'courtyard') {
      const [x, y] = at;
      line([[x - 12, y - 8], [x + 12, y - 8], [x + 12, y + 8], [x - 12, y + 8], [x - 12, y - 8]], kind);
    }
    mark(at, label);
  }
  for (const room of data.rooms) {
    if (room.floor !== floorId) continue;
    if (room.labelAt) line([room.labelAt, room.at], 'room-pointer');
    mark(room.labelAt ?? room.at, room.label, room.id === selected);
  }
  return svg;
}

export async function showRoom(match: RoomPanelTarget, root: URL, trigger: HTMLElement) {
  const panel = document.createElement('dialog');
  panel.className = 'room-panel';
  panel.setAttribute('aria-label', match.name);
  const header = document.createElement('header');
  const title = document.createElement('h2');
  title.textContent = match.name;
  const tabs = document.createElement('div');
  header.append(button('Close', () => panel.close()), title, tabs);
  const body = document.createElement('section');
  body.setAttribute('aria-live', 'polite');
  body.textContent = 'Loading directions…';
  panel.append(header, body);
  document.body.append(panel);
  panel.addEventListener('close', () => {
    panel.remove();
    trigger.focus();
  }, { once: true });
  panel.showModal();
  try {
    const response = await fetch(new URL(match.building + '.json', root));
    if (!response.ok) throw new Error();
    const data: Indoor = await response.json();
    if (!panel.open) return;
    const target = match.id === undefined ? undefined : data.rooms.find(room => room.id === match.id);
    if (match.id !== undefined && !target) throw new Error();
    const initialFloor = target?.floor ?? Object.keys(data.floors)[0];
    if (!initialFloor) throw new Error();

    function render(id: string, selected?: string) {
      const floor = data.floors[id]!;
      for (const control of tabs.querySelectorAll('button')) {
        control.setAttribute('aria-pressed', String(control.dataset.floor === id));
      }
      const heading = document.createElement('h3');
      const room = data.rooms.find(r => r.id === selected);
      heading.textContent = room ? `${room.label} · ${floor.label}` : floor.label;
      const directions = document.createElement('p');
      directions.textContent = room ? `Nearest entrance: ${room.entrance}. ${room.directions}` : 'Choose a room for directions.';
      const facilities = document.createElement('p');
      facilities.textContent = [
        ...floor.facilities.map(f => f.label),
        ...(floor.absent ?? []).map(kind => `No ${kind} on this floor`),
      ].join(' · ');
      body.replaceChildren(heading, directions, facilities);
      const choices = document.createElement('div');
      for (const r of data.rooms.filter(r => r.floor === id)) {
        const control = button(r.label, () => {
          render(id, r.id);
          body.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus({ preventScroll: true });
        });
        control.setAttribute('aria-pressed', String(r.id === selected));
        choices.append(control);
      }
      body.append(choices);
      const caption = document.createElement('small');
      caption.textContent = `Approximate layout · Last confirmed ${floor.checked} · Outline © OpenStreetMap contributors`;
      try {
        body.append(diagram(data, id, selected ?? ''), caption);
      } catch {
        // Directions and floor controls stay usable without an SVG diagram.
        body.append('Diagram unavailable.');
      }
      panel.scrollTop = 0;
    }
    for (const [id, floor] of Object.entries(data.floors)) {
      const control = button(floor.label, () => render(id, target?.floor === id ? target.id : undefined));
      control.dataset.floor = id;
      tabs.append(control);
    }
    render(initialFloor, target?.id);
  } catch {
    body.textContent = 'Room directions unavailable. Please close this panel and try again.';
  }
}
