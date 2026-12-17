/**
 * Parses a place id from a URL hash (for example "#central-library" -> "central-library").
 * Returns undefined when the hash is empty or cannot be decoded.
 */
export function parsePlaceId(hash: string): string | undefined {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  try {
    const decoded = decodeURIComponent(trimmed).trim();
    return decoded || undefined;
  } catch {
    return undefined;
  }
}

/** Builds the URL hash for a place id. */
export function formatPlaceHash(id: string): string {
  return `#${encodeURIComponent(id)}`;
}

/** Builds a relative URL with the hash cleared, preserving pathname (e.g. PR preview paths) and query. */
export function clearedPlaceUrl(location: Pick<Location, 'pathname' | 'search'>): string {
  return `${location.pathname}${location.search}`;
}
