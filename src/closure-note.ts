// The note in a place's popup or details when it is closed.
import { closedNote, type Closure } from './closures.ts';
import { formatEventTime } from './events.ts';

/** One line for each closure: until when, the reason and a link to the notice. `now` is null when previewing another day. */
export function closureNote(closures: Closure[], now: number | null): HTMLElement {
  const section = document.createElement('section');
  section.className = 'place-closed';
  for (const closure of closures) {
    const line = document.createElement('p');
    const note = document.createElement('strong');
    note.textContent = closure.line ? `Closed ${formatEventTime(closure, true)} IST` : closedNote(closure, now);
    line.append(note, ` · ${closure.reason}`);
    if (closure.url) {
      const link = document.createElement('a');
      link.href = closure.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Notice';
      line.append(' · ', link);
    }
    section.append(line);
  }
  return section;
}
