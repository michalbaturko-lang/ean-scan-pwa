import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCsv, catalogFromRows, locationsFromRows, locationsFromScans, mergeLocations, filterCatalog, facets, applyCorrections} from '../src/catalog.js';
import {csv} from '../src/core.js';

const CATALOG = 'sku,nazev,rada_odhad,vyska_cm,sirka_cm,hloubka_cm,polic,nosnost_kg,provedeni,barva,baleni_ks,cena_s_dph,dostupnost,gtin,url,nacteno\r\n' +
  '18090405875Z,"Regál 1800x900x400 mm zinkovaný 5-policový, nosnost 875 kg",Boltless,180,90,40,5,875,zinkovaný,,1,519,InStock,8594231410001,https://x,2026\r\n' +
  '18090405875Z_2,"Regál 1800x900x400 mm zinkovaný, 2 ks",Boltless,180,90,40,5,875,zinkovaný,,2,999,InStock,,https://x,2026\r\n' +
  '150703051000BLACKR,"Regál 1500x700x300 mm ""RIVET"" černý",RiVET,150,70,30,5,1000,lakovaný,černý,1,859,InStock,8594231415099,https://x,2026\r\n' +
  'BEZEAN,"Regál bez EAN",Boltless,200,100,40,5,875,lakovaný,černý,1,600,InStock,,https://x,2026\r\n';

test('CSV parser: quotes, doubled quotes, commas inside fields, BOM and semicolons', () => {
  const rows = parseCsv(CATALOG);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].nazev, 'Regál 1800x900x400 mm zinkovaný 5-policový, nosnost 875 kg');
  assert.equal(rows[2].nazev, 'Regál 1500x700x300 mm "RIVET" černý');
  assert.deepEqual(parseCsv('﻿"a";"b"\r\n"1";"x;y"'), [{a: '1', b: 'x;y'}]);
});

test('catalogue keeps single pieces with EAN only and never carries prices', () => {
  const items = catalogFromRows(parseCsv(CATALOG));
  assert.deepEqual(items.map(p => p.sku), ['150703051000BLACKR', '18090405875Z']);
  assert.deepEqual(Object.keys(items[1]).sort(), ['colour', 'depth', 'ean', 'eans', 'finish', 'height', 'load', 'name', 'series', 'shelves', 'sku', 'width']);
  assert.equal(items[1].height, 180); assert.equal(items[1].load, 875);
});

const scan = (id, ean, at, mapId, zone, method = 'zone') => ({id, ean, at, deviceId: 'd', source: 'camera', location: {mapId, x: 1, y: 1, method, zone, heading: null, steps: 0, anchorAt: at}});
const SCANS = [
  scan('1', '8594231410001', '2026-11-24T08:00:00Z', 'new', 'B3'),
  scan('2', '8594231410001', '2026-11-24T09:00:00Z', 'new', 'D5'),
  scan('3', '8594231410001', '2026-11-24T10:00:00Z', 'new', 'B3'),
  scan('4', '8594231415099', '2026-11-20T10:00:00Z', 'old', 'A1'),
  scan('5', '8594231415099', '2026-11-24T10:30:00Z', 'new', null, 'manual'),
  scan('6', '8594231410001', '2026-11-24T11:00:00Z', 'new', 'C7', 'manual'),
  scan('7', '8594231410001', '2026-11-24T12:00:00Z', 'new', 'D9', 'step-estimate'),
];

test('locations from the app export: zone tag and "Jsem tady" count, step estimate does not; newest map only, newest first', () => {
  const {mapId, items} = locationsFromRows(parseCsv(csv(SCANS)));
  assert.equal(mapId, 'new');
  assert.deepEqual(items, {'8594231410001': [{zone: 'C7', at: '2026-11-24T11:00:00Z', count: 1}, {zone: 'B3', at: '2026-11-24T10:00:00Z', count: 2}, {zone: 'D5', at: '2026-11-24T09:00:00Z', count: 1}]});
  assert.deepEqual(locationsFromRows(parseCsv(csv(SCANS)), {mapId: 'old'}).items, {'8594231415099': [{zone: 'A1', at: '2026-11-20T10:00:00Z', count: 1}]});
  assert.deepEqual(locationsFromRows([]), {mapId: null, items: {}});
});

test('device scans and shared file merge into one list', () => {
  const device = locationsFromScans(SCANS, 'new');
  const shared = {'8594231410001': [{zone: 'F7', at: '2026-11-25T07:00:00Z', count: 1}], '8594231415099': [{zone: 'A1', at: '2026-11-20T10:00:00Z', count: 1}]};
  const all = mergeLocations(shared, device);
  assert.deepEqual(all['8594231410001'].map(z => z.zone), ['F7', 'C7', 'B3', 'D5'], 'manual C7 included, step-estimate D9 not');
  assert.equal(all['8594231410001'][2].count, 2);
  assert.deepEqual(all['8594231415099'].map(z => z.zone), ['A1']);
});

test('filters: words in any order without diacritics, exact sizes, series, located only', () => {
  const items = catalogFromRows(parseCsv(CATALOG));
  const locs = {'8594231410001': [{zone: 'B3', at: 'x', count: 1}]};
  assert.deepEqual(filterCatalog(items, {q: 'cerny rivet'}).map(p => p.sku), ['150703051000BLACKR']);
  assert.deepEqual(filterCatalog(items, {q: '180x90x40'}).map(p => p.sku), ['18090405875Z']);
  assert.deepEqual(filterCatalog(items, {q: '8594231415'}).map(p => p.sku), ['150703051000BLACKR']);
  assert.deepEqual(filterCatalog(items, {width: 90, depth: 40}).map(p => p.sku), ['18090405875Z']);
  assert.deepEqual(filterCatalog(items, {series: 'RiVET', finish: 'lakovaný'}).map(p => p.sku), ['150703051000BLACKR']);
  assert.deepEqual(filterCatalog(items, {located: true}, locs).map(p => p.sku), ['18090405875Z']);
  assert.deepEqual(facets(items).height, [150, 180]);
});

test('SKU codes are read by plausible values (2- and 3-digit widths, 3- and 4-digit loads)', async () => {
  const {parseSku} = await import('../src/catalog.js');
  assert.deepEqual(parseSku('18090405875BLACK'), {height: 180, width: 90, depth: 40, shelves: 5, load: 875, finish: 'lakovaný', colour: 'černý', series: ''});
  assert.equal(parseSku('1801805052000ZRROBUST').width, 180); assert.equal(parseSku('1801805052000ZRROBUST').load, 2000); assert.equal(parseSku('1801805052000ZRROBUST').series, 'Robust');
  assert.deepEqual([parseSku('1681604041600BO').height, parseSku('1681604041600BO').series, parseSku('1681604041600BO').colour], [168, 'Heavy Duty', 'modro-oranžový']);
  assert.equal(parseSku('180703051000BLACKR').series, 'RiVET'); assert.equal(parseSku('18090405875Z_5').finish, 'zinkovaný');
  assert.equal(parseSku('XYZ'), null); assert.equal(parseSku('99999'), null);
});

test('EAN list: box EANs join their SKU, off-shop SKUs are added, a shared EAN goes to the box-printed SKU', async () => {
  const {zonesOfItem} = await import('../src/catalog.js');
  const eanRows = [
    {'Kód produktu': '18090405875Z', EAN: '8594231410001', 'Poznámka': ''},
    {'Kód produktu': '18090405875Z', EAN: '8594231412999', 'Poznámka': ''},
    {'Kód produktu': '15070304700BLACK', EAN: '8594231410018', 'Poznámka': 'není na e-shopu'},
    {'Kód produktu': '18090405875Z', EAN: '8594231410018', 'Poznámka': 'EAN natištěný na krabici (chybný)'},
  ];
  const items = catalogFromRows(parseCsv(CATALOG), eanRows);
  const zinc = items.find(p => p.sku === '18090405875Z'), old = items.find(p => p.sku === '15070304700BLACK');
  assert.deepEqual(zinc.eans, ['8594231410001', '8594231412999', '8594231410018']);
  assert.equal(old.offShop, true); assert.deepEqual(old.eans, []); assert.equal(old.height, 150); assert.match(old.name, /150 × 70 × 30 cm, 4 police, 700 kg, lakovaný černý \(není na e-shopu\)/);
  assert.equal(items.at(-1).sku, '15070304700BLACK', 'off-shop products listed after e-shop ones');
  const locs = {'8594231412999': [{zone: 'A1', at: '2026-11-24T10:00:00Z', count: 1}], '8594231410018': [{zone: 'B2', at: '2026-11-24T11:00:00Z', count: 2}]};
  assert.deepEqual(zonesOfItem(zinc, locs).map(z => z.zone), ['B2', 'A1']);
  assert.deepEqual(filterCatalog(items, {q: '8594231412999'}).map(p => p.sku), ['18090405875Z']);
  assert.deepEqual(filterCatalog(items, {located: true}, locs).map(p => p.sku), ['18090405875Z']);
});

test('hand corrections: move a product between zones, add a zone, bad rows refused', () => {
  const cat = [{sku: 'A1SKU', eans: ['8594231412920', '8594231412623']}, {sku: 'B2SKU', eans: ['96385074']}];
  const items = {'8594231412920': [{zone: 'C23', at: '2026-12-01T10:00:00.000Z', count: 2}], '8594231412623': [{zone: 'C23', at: '2026-11-30T10:00:00.000Z', count: 1}, {zone: 'A2', at: '2026-11-29T10:00:00.000Z', count: 1}]};
  const zones = new Set(['C23', 'C25', 'A2', 'B11']);
  const r = applyCorrections(items, [{kod: 'A1SKU', pridat: 'C25', odebrat: 'C23', datum: '2026-12-22'}, {kod: '96385074', pridat: 'B11', odebrat: '', datum: '2026-12-22'}], cat, {zones});
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.items, {'8594231412920': [{zone: 'C25', at: '2026-12-22T12:00:00.000Z', count: 1}], '8594231412623': [{zone: 'A2', at: '2026-11-29T10:00:00.000Z', count: 1}], '96385074': [{zone: 'B11', at: '2026-12-22T12:00:00.000Z', count: 1}]});
  assert.equal(items['8594231412920'][0].zone, 'C23', 'input is not changed');
  const bad = applyCorrections(items, [{kod: 'NOPE', pridat: 'C25', datum: '2026-12-22'}, {kod: 'A1SKU', pridat: 'Z99', datum: '2026-12-22'}, {kod: 'A1SKU', pridat: 'C25'}, {kod: 'A1SKU'}], cat, {zones});
  assert.deepEqual(bad.problems.map(p => p.line), [2, 3, 4, 5]);
});
