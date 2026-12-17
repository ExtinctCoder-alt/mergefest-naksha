import type { ExpressionSpecification } from 'maplibre-gl';
import type { Place } from './places.ts';

// A building can also have a separate POI node. On the campus tiles the
// library's node is 28 m from the dot, while Govind Bhawan's is 2 m away.
const POI_RADIUS_METRES = 35;

export function backgroundPlaceFilters(places: readonly Place[]) {
  const refs = places.map(p => p.properties.osm).filter(ref => ref !== undefined);
  const unlisted: ExpressionSpecification = ['!', ['in', ['get', 'osm'], ['literal', refs]]];

  // Two different nodes can be two branches with the same name. Only use
  // proximity for places without a node reference, never for a known node.
  const duplicates: ExpressionSpecification[] = [];
  for (const { properties: { name, aliases = [], osm }, geometry } of places) {
    if (osm?.startsWith('node/')) continue;
    const names = [name, ...aliases].map(s => s.toLowerCase());
    // Some POIs use a shorter title, e.g. LIBRARY for the central library.
    // Match whole trailing words only. "Govind Bhawan Canteen" must stay.
    if (osm) {
      const words = name.toLowerCase().split(/\s+/);
      for (let i = 1; i < words.length; i++) names.push(words.slice(i).join(' '));
    }
    duplicates.push(['all',
      ['in', ['downcase', ['get', 'name']], ['literal', names]],
      ['<=', ['distance', geometry], POI_RADIUS_METRES],
    ]);
  }

  const poi: ExpressionSpecification = ['all', ['has', 'name'], unlisted, ['!', ['any', ...duplicates]]];
  return { unlisted, poi };
}
