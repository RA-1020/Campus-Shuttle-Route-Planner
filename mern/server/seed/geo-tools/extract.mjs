// Decodes the cached OpenFreeMap z14 tiles over NUST H-12 into roads, named places and buildings (lng/lat).
import fs from 'node:fs';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader as Pbf } from 'pbf';
// Tiles come from .cache/tiles (see download.sh).
const Z = 14;
const lon2x = (lon) => Math.floor(((lon + 180) / 360) * 2 ** Z);
const lat2y = (lat) => Math.floor(((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2) * 2 ** Z);
const box = { w: 72.970, e: 73.010, s: 33.630, n: 33.660 };
const roads = []; const places = []; const buildings = [];
for (const file of fs.readdirSync(new URL('.cache/tiles/', import.meta.url))) {
  const [, x, y] = file.replace('.pbf', '').split('_').map(Number);
  {
    const tile = new VectorTile(new Pbf(new Uint8Array(fs.readFileSync(new URL('.cache/tiles/' + file, import.meta.url)))));
    const take = (layer, fn) => { const l = tile.layers[layer]; if (!l) return; for (let i = 0; i < l.length; i++) fn(l.feature(i).toGeoJSON(x, y, Z)); };
    take('transportation', (f) => roads.push(f));
    take('transportation_name', (f) => { if (f.properties.name) roads.push({ ...f, properties: { ...f.properties, named: true } }); });
    take('poi', (f) => places.push({ name: f.properties.name || f.properties['name:latin'], cls: f.properties.class, sub: f.properties.subclass, at: f.geometry.coordinates }));
    take('building', (f) => buildings.push(f));
    take('place', (f) => places.push({ name: f.properties.name, cls: 'place:' + f.properties.class, at: f.geometry.coordinates }));
  }
}
fs.writeFileSync(new URL('.cache/campus-roads.json', import.meta.url), JSON.stringify(roads));
fs.writeFileSync(new URL('.cache/campus-places.json', import.meta.url), JSON.stringify(places));
fs.writeFileSync(new URL('.cache/campus-buildings.json', import.meta.url), JSON.stringify(buildings));
console.log('roads', roads.length, 'places', places.length, 'buildings', buildings.length);
const cls = {}; roads.forEach((r) => { const k = r.properties.class; cls[k] = (cls[k] || 0) + 1; }); console.log(cls);
console.log(places.filter((p) => p.name).map((p) => `${p.name} [${p.cls}${p.sub ? '/' + p.sub : ''}] ${p.at.map((v) => v.toFixed(5))}`).join('\n'));
