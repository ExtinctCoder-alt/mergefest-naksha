import { normalizePlaceQuery } from './search.ts';

export type Point = [number, number];
export interface Floor {
  label: string;
  checked: string;
  corridors: Point[][];
  /** Confirmed absent during the survey, rather than left unchecked. */
  absent?: ('lift' | 'toilet')[];
  facilities: { kind: 'stairs' | 'lift' | 'toilet' | 'entrance' | 'courtyard'; label: string; at: Point }[];
}
export interface Room {
  id: string;
  label: string;
  aliases: string[];
  floor: string;
  at: Point;
  labelAt?: Point;
  entrance: string;
  directions: string;
}
export interface Indoor {
  osm: string;
  outline: Point[];
  floors: Record<string, Floor>;
  rooms: Room[];
}

export interface RoomMatch extends Pick<Room, 'id' | 'label' | 'aliases'> {
  building: string;
  name: string;
  buildingAliases?: string[];
  floorLabel: string;
}

export function roomQuery(text: string): boolean {
  return /\d/.test(text) || /\broom\b/i.test(text);
}

export function hasIndoorRooms(index: RoomMatch[], buildingId: string): boolean {
  return index.some(room => room.building === buildingId);
}

export function findRooms(index: RoomMatch[], text: string): RoomMatch[] {
  if (!roomQuery(text)) return [];
  const query = normalizePlaceQuery(text.replace(/\broom\b/i, ''));
  if (!query) return [];
  const exact: RoomMatch[] = [];
  const partial: RoomMatch[] = [];
  for (const room of index) {
    const names = [room.label, ...room.aliases].map(normalizePlaceQuery);
    const queries = [query];
    for (const building of [room.name, ...(room.buildingAliases ?? [])]) {
      const prefix = normalizePlaceQuery(building);
      if (query.startsWith(prefix) && query.length > prefix.length) queries.push(query.slice(prefix.length));
    }
    if (queries.some(q => names.includes(q))) exact.push(room);
    else if (queries.some(q => names.some(name => name.startsWith(q)))) partial.push(room);
  }
  return [...exact, ...partial].slice(0, 3);
}
