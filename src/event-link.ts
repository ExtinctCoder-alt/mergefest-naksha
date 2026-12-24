import type { CampusEvent } from './events.ts';

export const EVENT_HASH_PREFIX = 'event=';

/** Reads an event link from the full schedule. A recognized link may name a removed event. */
export function resolveEventLink(hash: string, events: readonly CampusEvent[]): { event?: CampusEvent } | undefined {
  const value = hash.replace(/^#/, '').trim();
  if (!value.startsWith(EVENT_HASH_PREFIX)) return undefined;
  const id = value.slice(EVENT_HASH_PREFIX.length);
  return { event: events.find((event) => event.id === id) };
}

export function formatEventHash(id: string): string {
  return `#${EVENT_HASH_PREFIX}${id}`;
}

/** Keeps the current deployment path, including a PR preview's subdirectory. */
export function eventShareUrl(location: Pick<Location, 'origin' | 'pathname' | 'search'>, id: string): string {
  return `${location.origin}${location.pathname}${location.search}${formatEventHash(id)}`;
}
