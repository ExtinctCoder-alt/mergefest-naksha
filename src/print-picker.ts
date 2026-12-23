import { CATEGORIES } from './categories.ts';
import { groupPlaces, type Place } from './places.ts';

function addOption(parent: HTMLElement, text: string): { input: HTMLInputElement; labelText: Text } {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.className = 'category-filter-checkbox';
  const labelText = document.createTextNode(text);
  label.append(input, labelText);
  parent.append(label);
  return { input, labelText };
}

// A category and Select all both reflect the state of their individual places.
function linkGroup(toggle: HTMLInputElement, children: HTMLInputElement[]): () => void {
  toggle.addEventListener('change', () => {
    for (const child of children) child.checked = toggle.checked;
  });
  return () => {
    const count = children.filter((child) => child.checked).length;
    toggle.checked = count > 0 && count === children.length;
    toggle.indeterminate = count > 0 && count < children.length;
  };
}

export function createPrintPicker(
  places: Place[],
  onPrint: (ids: Set<string>) => void,
  placeLabel: (place: Place) => string = (place) => place.properties.name,
): (selectedIds?: ReadonlySet<string>) => void {
  const dialog = document.querySelector<HTMLDialogElement>('#print-picker')!;
  const all = dialog.querySelector('input')!;
  const list = dialog.querySelector<HTMLElement>('.print-options')!;
  const count = dialog.querySelector('output')!;
  const print = dialog.querySelector<HTMLButtonElement>('.print-confirm')!;
  const inputs: HTMLInputElement[] = [];
  const optionRows: { place: Place; labelText: Text }[] = [];
  const updates = groupPlaces(places).map(({ category, places }) => {
    const { label, color, darkColor } = CATEGORIES[category];
    const group = document.createElement('div');
    const { input: toggle } = addOption(group, label);
    const heading = toggle.parentElement!;
    heading.className = 'legend-item';
    heading.style.setProperty('--dot-light', color);
    heading.style.setProperty('--dot-dark', darkColor);
    const children = places.map((place) => {
      const { input, labelText } = addOption(group, placeLabel(place));
      input.value = place.properties.id;
      optionRows.push({ place, labelText });
      return input;
    });
    list.append(group);
    inputs.push(...children);
    return linkGroup(toggle, children);
  });
  updates.push(linkGroup(all, inputs));

  function sync(): void {
    for (const update of updates) update();
    const n = inputs.filter((input) => input.checked).length;
    count.textContent = n + (n === 1 ? ' place selected' : ' places selected');
    print.disabled = n === 0;
  }

  dialog.addEventListener('change', sync);
  dialog.querySelector('button')!.addEventListener('click', () => dialog.close());
  print.addEventListener('click', () => {
    const ids = new Set(inputs.filter((input) => input.checked).map((input) => input.value));
    dialog.close();
    onPrint(ids);
  });

  return (selectedIds?: ReadonlySet<string>) => {
    if (dialog.open) return;
    for (const { place, labelText } of optionRows) labelText.data = placeLabel(place);
    for (const input of inputs) input.checked = selectedIds ? selectedIds.has(input.value) : true;
    sync();
    dialog.showModal();
    list.scrollTop = 0;
  };
}
