export const ROOM_HASH_PREFIX = 'room=';

export interface RoomLink {
  building: string;
  roomId: string;
}

/** Builds the URL hash for a building and room ID (for example "#room=sample-hall/b"). */
export function formatRoomHash(buildingId: string, roomId: string): string {
  return `#${ROOM_HASH_PREFIX}${encodeURIComponent(buildingId)}/${encodeURIComponent(roomId)}`;
}

/**
 * Builds the full link to a room, keeping the path (e.g. PR previews) and query (e.g. `?date=`).
 */
export function roomShareUrl(
  location: Pick<Location, 'origin' | 'pathname' | 'search'>,
  buildingId: string,
  roomId: string,
): string {
  return `${location.origin}${location.pathname}${location.search}${formatRoomHash(buildingId, roomId)}`;
}

/**
 * Reads a room link from a URL hash, resolving retired building IDs with `resolvePlace`.
 * Returns undefined for non-room hashes, or a notice when the link is invalid or the building is gone.
 */
export function resolveRoomLink(
  hash: string,
  resolvePlace: (id: string) => string | undefined,
): { room?: RoomLink; notice?: string } | undefined {
  const value = hash.replace(/^#/, '').trim();
  if (!value.startsWith(ROOM_HASH_PREFIX)) return undefined;
  const content = value.slice(ROOM_HASH_PREFIX.length);
  const slash = content.indexOf('/');
  if (slash < 0) return { notice: 'This room link is invalid.' };
  let rawBuilding: string;
  let roomId: string;
  try {
    rawBuilding = decodeURIComponent(content.slice(0, slash)).trim();
    roomId = decodeURIComponent(content.slice(slash + 1)).trim();
  } catch {
    return { notice: 'This room link is invalid.' };
  }
  if (!rawBuilding || !roomId) return { notice: 'This room link is invalid.' };
  const building = resolvePlace(rawBuilding);
  if (!building) return { notice: 'This room could not be found.' };
  return { room: { building, roomId } };
}
