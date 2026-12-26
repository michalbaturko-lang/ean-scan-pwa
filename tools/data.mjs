// Builds the finder's data files from CSV exports (run on a computer, then rebuild/deploy the app):
//   node tools/data.mjs katalog <nase-produkty.csv> [produkty-ean.csv] → public/data/regaly.json (single pieces, all box EANs, no prices)
//   node tools/data.mjs polohy  <export.xlsx|.csv|.zip> [mapId] → public/data/polohy.json (zones per EAN; only EAN, zone and
//   time are kept – no device ids, photos or coordinates, because the file is public). Hand corrections from
//   tools/polohy-upravy.csv (if present) are applied on top, so a new export does not undo them.
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {parseCsv, catalogFromRows, mergeLocations, applyCorrections} from '../src/catalog.js';
import {readTable, planImport} from '../src/importer.js';
import {GARAGE, zoneGrid} from '../src/zones.js';
const [kind, file, extra] = process.argv.slice(2);
if (!['katalog', 'polohy'].includes(kind) || !file) { console.error('Použití: node tools/data.mjs katalog|polohy <soubor> [mapId]'); process.exit(2); }
const rows = kind === 'katalog' ? parseCsv(readFileSync(file, 'utf8')) : readTable(file, new Uint8Array(readFileSync(file))).rows;
mkdirSync('public/data', {recursive: true});
const generatedAt = new Date().toISOString();
if (kind === 'katalog') {
  const items = catalogFromRows(rows, extra ? parseCsv(readFileSync(extra, 'utf8')) : []);
  if (!items.length) { console.error('V souboru nejsou žádné kusové regály s EAN.'); process.exit(1); }
  writeFileSync('public/data/regaly.json', JSON.stringify({generatedAt, items}));
  console.log(`regaly.json: ${items.length} druhů regálů (${items.filter(p => p.offShop).length} mimo e-shop), ${items.reduce((n, p) => n + p.eans.length, 0)} EAN`);
  const odd = items.filter(p => p.offShop && p.height === null).map(p => p.sku); if (odd.length) console.log('Rozměr nešel přečíst z kódu:', odd.join(', '));
} else {
  // An app export may hold scans of several maps: only one is used (the given one, else the map of the newest scan).
  const used = extra || rows.reduce((a, b) => ((b.scanned_at_utc || '') > (a.scanned_at_utc || '') ? b : a), rows[0] || {}).map_id || null;
  const plan = planImport(rows.filter(r => !used || r.map_id === used), {zones: new Set(zoneGrid().byCode.keys())});
  for (const e of plan.errors) console.log(`řádek ${e.line}: ${e.message}`);
  if (!plan.positions.length) { console.error('V souboru nejsou žádné polohy se zónou; polohy.json se nemění.'); process.exit(1); }
  let items = mergeLocations(...plan.positions.map(p => ({[p.ean]: [{zone: p.zone, at: p.at, count: 1}]})));
  const UPRAVY = 'tools/polohy-upravy.csv';
  if (existsSync(UPRAVY)) {
    const fixes = applyCorrections(items, parseCsv(readFileSync(UPRAVY, 'utf8')), JSON.parse(readFileSync('public/data/regaly.json', 'utf8')).items, {zones: new Set(zoneGrid().byCode.keys())});
    for (const p of fixes.problems) console.log(`${UPRAVY} řádek ${p.line}: ${p.message}`);
    if (fixes.problems.length) { console.error('Úpravy obsahují chyby; polohy.json se nemění.'); process.exit(1); }
    for (const a of fixes.applied) console.log(`úprava ${a.code}: ${a.remove.length ? 'pryč ' + a.remove.join(',') + ' ' : ''}${a.add.length ? '+ ' + a.add.join(',') : ''}`);
    items = fixes.items;
  }
  const stateAt = Object.values(items).flat().reduce((m, z) => (z.at > m ? z.at : m), '');
  writeFileSync('public/data/polohy.json', JSON.stringify({generatedAt, stateAt, planId: GARAGE.planId, mapId: null, items}));
  console.log(`polohy.json: ${Object.keys(items).length} EAN, ${Object.values(items).flat().length} poloh, stav k ${stateAt}`);
}
