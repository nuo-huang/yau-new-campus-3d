import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('C:/Users/19591/.gemini/antigravity/scratch/yau-new-campus-3d/scripts/raw');
fs.mkdirSync(outDir, { recursive: true });

// 25x25 grid covering ~2.4km x 2.4km centered around Yan'an University New Campus
const minLat = 36.626;
const maxLat = 36.648;
const minLon = 109.455;
const maxLon = 109.483;
const rows = 25;
const cols = 25;

const lats = [];
const lons = [];
for (let r = 0; r < rows; r++) {
  const lat = minLat + (maxLat - minLat) * (r / (rows - 1));
  for (let c = 0; c < cols; c++) {
    const lon = minLon + (maxLon - minLon) * (c / (cols - 1));
    lats.push(lat.toFixed(5));
    lons.push(lon.toFixed(5));
  }
}

// Open-Meteo elevation API allows up to 100 points per request
const elevations = [];
const batchSize = 90;
for (let i = 0; i < lats.length; i += batchSize) {
  const latBatch = lats.slice(i, i + batchSize).join(',');
  const lonBatch = lons.slice(i, i + batchSize).join(',');
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${latBatch}&longitude=${lonBatch}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }
  const json = await res.json();
  elevations.push(...json.elevation);
  console.log(`Fetched ${elevations.length}/${lats.length} elevation samples`);
}

const minElev = Math.min(...elevations);
const maxElev = Math.max(...elevations);
console.log({ rows, cols, minElev, maxElev, span: +(maxElev - minElev).toFixed(1) });

fs.writeFileSync(
  path.join(outDir, 'elevation_raw.json'),
  JSON.stringify({ minLat, maxLat, minLon, maxLon, rows, cols, elevations })
);
console.log('Saved elevation_raw.json');
