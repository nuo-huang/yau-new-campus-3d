import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('C:/Users/19591/.gemini/antigravity/scratch/yau-new-campus-3d/scripts/raw');
fs.mkdirSync(outDir, { recursive: true });

// OpenStreetMap official v0.6 REST API (lon_min,lat_min,lon_max,lat_max)
// Campus center around 36.637, 109.469 (~2.2km x 2.0km)
const url = 'https://api.openstreetmap.org/api/0.6/map.json?bbox=109.456,36.627,109.482,36.647';
console.log('Fetching OSM v0.6 map JSON:', url);

const res = await fetch(url, {
  headers: {
    'Accept': 'application/json',
    'User-Agent': 'YAUNewCampus3D/1.0'
  }
});
if (!res.ok) {
  const txt = await res.text().catch(() => '');
  throw new Error(`HTTP ${res.status}: ${txt.slice(0, 300)}`);
}

const data = await res.json();
console.log('Success! Total OSM elements:', data.elements?.length);
fs.writeFileSync(path.join(outDir, 'osm_raw.json'), JSON.stringify(data));

const nodes = new Map();
const namedWays = [];
const namedNodes = [];
let buildingCount = 0;
let highwayCount = 0;
let leisureCount = 0;

for (const el of data.elements) {
  if (el.type === 'node') {
    nodes.set(el.id, el);
    if (el.tags?.name) {
      namedNodes.push({ name: el.tags.name, lat: el.lat, lon: el.lon, tags: el.tags });
    }
  }
}
for (const el of data.elements) {
  if (el.type === 'way') {
    if (el.tags?.building) buildingCount++;
    if (el.tags?.highway) highwayCount++;
    if (el.tags?.leisure || el.tags?.landuse || el.tags?.natural || el.tags?.water) leisureCount++;
    if (el.tags?.name) {
      let sLat = 0, sLon = 0, c = 0;
      for (const nid of el.nodes || []) {
        const n = nodes.get(nid);
        if (n) { sLat += n.lat; sLon += n.lon; c++; }
      }
      namedWays.push({
        id: el.id,
        name: el.tags.name,
        lat: c ? +(sLat / c).toFixed(5) : null,
        lon: c ? +(sLon / c).toFixed(5) : null,
        tags: el.tags
      });
    }
  }
}

console.log({ buildingCount, highwayCount, leisureCount, namedWaysCount: namedWays.length, namedNodesCount: namedNodes.length });
console.log('\n--- NAMED WAYS ---');
for (const w of namedWays) {
  console.log(`${w.name} (${w.lat}, ${w.lon})`, JSON.stringify(w.tags));
}
console.log('\n--- NAMED NODES ---');
for (const n of namedNodes) {
  console.log(`${n.name} (${n.lat.toFixed(5)}, ${n.lon.toFixed(5)})`, JSON.stringify(n.tags));
}
