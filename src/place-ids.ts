import { isObject, isPlaceId } from './places.ts';

export type RetiredPlaceIds = Record<string, string | { reason: string }>;

function followPlaceId(id: string, active: ReadonlySet<string>, retired: RetiredPlaceIds) {
  const visited = new Set<string>();
  while (Object.hasOwn(retired, id)) {
    if (visited.has(id)) return { kind: 'cycle', id } as const;
    visited.add(id);
    const next = retired[id];
    if (typeof next !== 'string') return { kind: 'removed' } as const;
    id = next;
  }
  return active.has(id) ? { kind: 'current', id } as const : { kind: 'missing', id } as const;
}

/** Returns the current id, or undefined if the place was removed or the id is unknown. */
export function resolvePlaceId(id: string, active: ReadonlySet<string>, retired: RetiredPlaceIds): string | undefined {
  const result = followPlaceId(id, active, retired);
  return result.kind === 'current' ? result.id : undefined;
}

export function validateRetiredPlaceIds(data: unknown, active: ReadonlySet<string>): string[] {
  if (!isObject(data)) return ['Expected an object keyed by retired place id.'];

  const errors: string[] = [];
  const retired: RetiredPlaceIds = {};
  for (const [id, entry] of Object.entries(data)) {
    if (!isPlaceId(id)) {
      errors.push(`"${id}" must be a lowercase, hyphen-separated place id.`);
      continue;
    }
    if (active.has(id)) errors.push(`"${id}" is retired and cannot be used in places.geojson.`);

    if (isPlaceId(entry)) {
      retired[id] = entry;
    } else if (isObject(entry) && Object.keys(entry).length === 1 && typeof entry.reason === 'string' && entry.reason.trim()) {
      retired[id] = { reason: entry.reason };
    } else {
      errors.push(`"${id}" must map to a replacement id or an object with a non-empty "reason".`);
    }
  }
  if (errors.length) return errors;

  for (const id of Object.keys(retired)) {
    const result = followPlaceId(id, active, retired);
    if (result.kind === 'cycle') errors.push(`"${id}" follows a replacement cycle through "${result.id}".`);
    if (result.kind === 'missing') errors.push(`"${id}" points to missing place id "${result.id}".`);
  }
  return errors;
}

export function checkPlaceIdHistory(
  previousActive: ReadonlySet<string>,
  previousRetired: RetiredPlaceIds,
  active: ReadonlySet<string>,
  retired: RetiredPlaceIds,
): string[] {
  const errors: string[] = [];
  for (const id of previousActive) {
    if (!active.has(id) && !Object.hasOwn(retired, id)) {
      errors.push(`Place id "${id}" disappeared. Restore it, or add it to data/retired-place-ids.json with a replacement id or removal reason.`);
    }
  }
  for (const id of Object.keys(previousRetired)) {
    if (!Object.hasOwn(retired, id)) {
      errors.push(`Retired place id "${id}" must stay in data/retired-place-ids.json so it cannot be reused.`);
    }
  }
  return errors;
}
