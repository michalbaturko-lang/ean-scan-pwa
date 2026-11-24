// Builds the finder's data files from CSV exports (run on a computer, then rebuild/deploy the app):
//   node tools/data.mjs katalog <nase-produkty.csv> [produkty-ean.csv] → public/data/regaly.json (single pieces, all box EANs, no prices)
//   node tools/data.mjs polohy  <ean-scan-export.csv> [mapId] → public/data/polohy.json (zones per EAN, one floor-plan map)
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {parseCsv, catalogFromRows, locationsFromRows} from '../src/catalog.js';
import {GARAGE} from '../src/zones.js';
const [kind, file, extra] = process.argv.slice(2);
if (!['katalog', 'polohy'].includes(kind) || !file) { console.error('Použití: node tools/data.mjs katalog|polohy <soubor.csv> [mapId]'); process.exit(2); }
const rows = parseCsv(readFileSync(file, 'utf8'));
mkdirSync('public/data', {recursive: true});
const generatedAt = new Date().toISOString();
if (kind === 'katalog') {
  const items = catalogFromRows(rows, extra ? parseCsv(readFileSync(extra, 'utf8')) : []);
  if (!items.length) { console.error('V souboru nejsou žádné kusové regály s EAN.'); process.exit(1); }
  writeFileSync('public/data/regaly.json', JSON.stringify({generatedAt, items}));
  console.log(`regaly.json: ${items.length} druhů regálů (${items.filter(p => p.offShop).length} mimo e-shop), ${items.reduce((n, p) => n + p.eans.length, 0)} EAN`);
  const odd = items.filter(p => p.offShop && p.height === null).map(p => p.sku); if (odd.length) console.log('Rozměr nešel přečíst z kódu:', odd.join(', '));
} else {
  const {mapId: used, items} = locationsFromRows(rows, {mapId: extra || null});
  writeFileSync('public/data/polohy.json', JSON.stringify({generatedAt, planId: GARAGE.planId, mapId: used, items}));
  console.log(`polohy.json: ${Object.keys(items).length} EAN v zónách (mapa ${used ?? '–'})`);
}
