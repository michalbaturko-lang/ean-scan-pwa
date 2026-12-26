// Shelf catalogue and "where is it" data for the finder page (regaly.html). Pure functions, no DOM.

// RFC 4180-style CSV: quoted fields, doubled quotes, separator auto-detected from the header (',' or ';'), BOM stripped.
export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const header = text.slice(0, text.search(/\r?\n|$/));
  const sep = (header.match(/;/g) || []).length > (header.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [head = [], ...body] = rows.filter(r => r.some(v => v !== ''));
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

const int = v => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const WIDTHS = new Set([40, 60, 70, 75, 80, 90, 100, 120, 140, 160, 180]), DEPTHS = new Set([30, 35, 40, 45, 50, 60, 70]);
const COLOURS = [['BLACKO', 'černo-oranžový'], ['BO', 'modro-oranžový'], ['BLACK', 'černý'], ['WHITE', 'bílý'], ['BLUE', 'modrý'], ['RED', 'červený']];
// SKU = height | width | depth (cm) | shelves | load of the whole unit (kg) | finish | series. Width has 2 or 3 digits,
// so the split is chosen by plausible values, never by fixed positions. Returns null when no reading fits.
export function parseSku(sku) {
  const m = /^(\d+)([A-Z].*)?$/.exec(String(sku).split('_')[0]);
  if (!m) return null;
  const [digits, suffix = ''] = [m[1], m[2]];
  for (const hLen of [3]) for (const wLen of [2, 3]) for (const lLen of [3, 4]) {
    if (hLen + wLen + 2 + 1 + lLen !== digits.length) continue;
    let i = 0; const take = n => Number(digits.slice(i, i += n));
    const height = take(hLen), width = take(wLen), depth = take(2), shelves = take(1), load = take(lLen);
    if (height < 100 || height > 350 || !WIDTHS.has(width) || !DEPTHS.has(depth) || shelves < 2 || shelves > 7 || load < 150) continue;
    const zinc = /^Z/.test(suffix), colour = zinc ? '' : (COLOURS.find(([code]) => suffix.startsWith(code))?.[1] || '');
    const series = /ROBUST/.test(suffix) ? 'Robust' : /^(BLACK|WHITE|Z)R/.test(suffix) ? 'RiVET' : /^(BO|BLACKO)/.test(suffix) ? 'Heavy Duty' : '';
    return {height, width, depth, shelves, load, finish: zinc ? 'zinkovaný' : colour ? 'lakovaný' : '', colour, series};
  }
  return null;
}

// Catalogue = single pieces from data/nase-produkty.csv (packs of 2/5/10 are the same box in the warehouse) plus every
// product of the EAN list (Kód produktu, EAN, Poznámka): extra EANs printed on boxes are attached to their SKU, and
// SKUs missing from the e-shop are added with parameters read from the SKU. An EAN listed under two SKUs belongs to
// the SKU whose note says it is printed on the box.
export function catalogFromRows(rows, eanRows = []) {
  const out = new Map();
  for (const r of rows) {
    if (r.baleni_ks !== '1' || !/^\d{8}(\d{5})?$/.test(r.gtin || '')) continue;
    out.set(r.sku, {sku: r.sku, ean: r.gtin, eans: [r.gtin], name: r.nazev, series: r.rada_odhad || '', height: int(r.vyska_cm), width: int(r.sirka_cm), depth: int(r.hloubka_cm),
      shelves: int(r.polic), load: int(r.nosnost_kg), finish: r.provedeni || '', colour: r.barva || ''});
  }
  const list = eanRows.map(r => ({sku: (r['Kód produktu'] || '').trim(), ean: (r.EAN || '').trim(), note: r['Poznámka'] || ''})).filter(r => r.sku && /^\d{8}(\d{5})?$/.test(r.ean));
  const onBox = new Map(list.filter(r => /krabic/i.test(r.note)).map(r => [r.ean, r.sku]));
  for (const {sku, ean} of list) {
    let item = out.get(sku);
    if (!item) {
      const p = parseSku(sku);
      const label = p ? `Regál ${p.height} × ${p.width} × ${p.depth} cm, ${p.shelves} ${p.shelves < 5 ? 'police' : 'polic'}, ${p.load} kg${p.finish ? ', ' + p.finish : ''}${p.colour ? ' ' + p.colour : ''}` : `Regál ${sku}`;
      item = {sku, ean: '', eans: [], name: `${label} (není na e-shopu)`, series: p?.series || '', height: p?.height ?? null, width: p?.width ?? null, depth: p?.depth ?? null,
        shelves: p?.shelves ?? null, load: p?.load ?? null, finish: p?.finish || '', colour: p?.colour || '', offShop: true};
      out.set(sku, item);
    }
    if (!(onBox.has(ean) && onBox.get(ean) !== sku) && !item.eans.includes(ean)) item.eans.push(ean);
    if (!item.ean) item.ean = item.eans[0] || '';
  }
  return [...out.values()].sort((a, b) => (a.offShop ? 1 : 0) - (b.offShop ? 1 : 0) || a.name.localeCompare(b.name, 'cs'));
}
// Zones of a product = zones of all its EANs (several EANs can be printed on boxes of one product).
export function zonesOfItem(item, locations) {
  const merged = mergeLocations(Object.fromEntries((item.eans || [item.ean]).filter(e => locations[e]).map(e => [e, locations[e]])));
  return Object.values(merged).flat().reduce((acc, z) => { const hit = acc.find(x => x.zone === z.zone); if (hit) { hit.count += z.count; if (z.at > hit.at) hit.at = z.at; } else acc.push({...z}); return acc; }, []).sort((a, b) => b.at.localeCompare(a.at));
}

// A scan says where a product lies when its zone is reliable: placed by the zone tag ("zone") or by tapping
// "Jsem tady" on the map ("manual", zone of the tapped point). A step estimate (experimental) does not count.
export const placedInZone = (method, zone) => (method === 'zone' || method === 'manual') && /^[A-Z]{1,2}[1-9]\d{0,2}$/.test(zone || '');

// Zone sightings from the app's CSV export (location_method "zone" or "manual"). Only one map is used: the given mapId or,
// by default, the map of the newest zone scan, so scans made against an older floor plan do not mix in.
export function locationsFromRows(rows, {mapId = null} = {}) {
  const zoned = rows.filter(r => placedInZone(r.location_method, r.zone) && r.ean && r.scanned_at_utc);
  if (!zoned.length) return {mapId, items: {}};
  const map = mapId ?? zoned.reduce((a, b) => (b.scanned_at_utc > a.scanned_at_utc ? b : a)).map_id;
  return {mapId: map, items: sightings(zoned.filter(r => r.map_id === map).map(r => ({ean: r.ean, zone: r.zone, at: r.scanned_at_utc})))};
}
// Scans as stored on the device (IndexedDB) → same shape. `map` is a map id or a predicate over map ids.
export function locationsFromScans(scans, map) {
  const ok = typeof map === 'function' ? map : id => id === map;
  return sightings(scans.filter(s => placedInZone(s.location?.method, s.location?.zone) && ok(s.location.mapId)).map(s => ({ean: s.ean, zone: s.location.zone, at: s.at})));
}
// ean → [{zone, at, count}] newest first, one entry per zone.
function sightings(list) {
  const items = {};
  for (const {ean, zone, at} of list) {
    if (!/^[A-Z]{1,2}[1-9]\d{0,2}$/.test(zone)) continue;
    const zones = items[ean] ??= [];
    const hit = zones.find(z => z.zone === zone);
    if (hit) { hit.count++; if (at > hit.at) hit.at = at; } else zones.push({zone, at, count: 1});
  }
  for (const zones of Object.values(items)) zones.sort((a, b) => b.at.localeCompare(a.at));
  return items;
}
// Hand corrections on top of an export (tools/polohy-upravy.csv, columns kod;pridat;odebrat;datum;poznamka): kod is a
// product code (SKU) or an EAN; odebrat takes those zones (comma separated) from every EAN of the product, pridat puts a
// zone on its first EAN with the row's date. Rows that cannot be applied are returned as problems, never guessed.
export function applyCorrections(items, rows, catalogItems, {zones}) {
  const out = structuredClone(items), problems = [], applied = [];
  const bySku = new Map(catalogItems.map(p => [p.sku, p])), byEan = new Map(catalogItems.flatMap(p => (p.eans || [p.ean]).map(e => [e, p])));
  const split = v => String(v || '').toUpperCase().split(/[,;\s]+/).filter(Boolean);
  rows.forEach((r, i) => {
    const line = i + 2, code = String(r.kod || '').trim(), item = bySku.get(code) || byEan.get(code);
    const eans = item ? (item.eans || [item.ean]) : /^\d{8}(\d{5})?$/.test(code) ? [code] : null;
    const add = split(r.pridat), remove = split(r.odebrat), at = /^\d{4}-\d{2}-\d{2}$/.test(r.datum || '') ? `${r.datum}T12:00:00.000Z` : null;
    const bad = [...add, ...remove].filter(z => !zones.has(z));
    if (!eans) return problems.push({line, message: `Kód „${code}“ není v katalogu ani EAN.`});
    if (bad.length) return problems.push({line, message: `Zóna ${bad.join(', ')} na mapě není.`});
    if (add.length && !at) return problems.push({line, message: 'Chybí datum (RRRR-MM-DD).'});
    if (!add.length && !remove.length) return problems.push({line, message: 'Řádek nic nemění.'});
    for (const e of eans) if (out[e]) { out[e] = out[e].filter(z => !remove.includes(z.zone)); if (!out[e].length) delete out[e]; }
    for (const zone of add) {
      const holder = eans.find(e => out[e]?.some(z => z.zone === zone)) || eans[0];
      const zs = out[holder] ??= [], hit = zs.find(z => z.zone === zone);
      if (hit) { if (at > hit.at) hit.at = at; } else zs.push({zone, at, count: 1});
      zs.sort((a, b) => b.at.localeCompare(a.at));
    }
    applied.push({line, code, add, remove});
  });
  return {items: out, applied, problems};
}
export function mergeLocations(...sources) {
  const all = [];
  for (const items of sources) for (const [ean, zones] of Object.entries(items || {})) for (const z of zones) for (let i = 0; i < z.count; i++) all.push({ean, zone: z.zone, at: z.at});
  return sightings(all);
}

const norm = s => String(s).toLocaleLowerCase('cs').normalize('NFD').replace(/[̀-ͯ]/g, '');
// Text query matches name, SKU or EAN (every word must match, diacritics ignored); size filters are exact cm values.
export function filterCatalog(items, {q = '', height = null, width = null, depth = null, series = '', finish = '', located = false} = {}, locations = {}) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  return items.filter(p => {
    if (height && p.height !== height) return false;
    if (width && p.width !== width) return false;
    if (depth && p.depth !== depth) return false;
    if (series && p.series !== series) return false;
    if (finish && p.finish !== finish) return false;
    if (located && !zonesOfItem(p, locations).length) return false;
    const hay = norm(`${p.name} ${p.sku} ${(p.eans || [p.ean]).join(' ')} ${p.height}x${p.width}x${p.depth}`);
    return words.every(w => hay.includes(w));
  });
}
export const facets = items => {
  const uniq = key => [...new Set(items.map(p => p[key]).filter(v => v !== null && v !== ''))].sort((a, b) => (typeof a === 'number' ? a - b : String(a).localeCompare(String(b), 'cs')));
  return {height: uniq('height'), width: uniq('width'), depth: uniq('depth'), series: uniq('series'), finish: uniq('finish')};
};
