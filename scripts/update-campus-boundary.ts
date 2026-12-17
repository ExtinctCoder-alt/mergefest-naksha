import { writeFile } from 'node:fs/promises';

const wayId = 52435788;
const response = await fetch(`https://api.openstreetmap.org/api/0.6/way/${wayId}/full.json`, {
  headers: { 'User-Agent': 'Naksha campus map boundary updater (https://github.com/IMGIITRoorkee/mergefest-naksha)' },
});
if (!response.ok) throw new Error(`OpenStreetMap returned ${response.status} ${response.statusText}`);

const data = await response.json() as {
  elements: Array<
    | { type: 'node'; id: number; lon: number; lat: number }
    | { type: 'way'; id: number; nodes: number[]; tags?: Record<string, string> }
  >;
};
const way = data.elements.find((element) => element.type === 'way' && element.id === wayId);
if (!way || way.type !== 'way') throw new Error(`OSM way ${wayId} was not found in the response`);

const nodes = new Map(
  data.elements
    .filter((element): element is Extract<(typeof data.elements)[number], { type: 'node' }> => element.type === 'node')
    .map((node) => [node.id, [node.lon, node.lat] as [number, number]]),
);
const coordinates = way.nodes.map((id) => {
  const point = nodes.get(id);
  if (!point) throw new Error(`OSM node ${id} is missing from way ${wayId}'s full response`);
  return point;
});

if (coordinates.length < 4 || coordinates[0]![0] !== coordinates.at(-1)![0]
  || coordinates[0]![1] !== coordinates.at(-1)![1]) {
  throw new Error(`OSM way ${wayId} is not a closed polygon`);
}

const boundary = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { osm: `way/${wayId}`, name: way.tags?.name ?? 'Indian Institute of Technology Roorkee' },
    geometry: { type: 'Polygon', coordinates: [coordinates] },
  }],
};
await writeFile(new URL('../data/campus-boundary.json', import.meta.url), `${JSON.stringify(boundary, null, 2)}\n`);
console.log(`Updated data/campus-boundary.json from OpenStreetMap way ${wayId}.`);
