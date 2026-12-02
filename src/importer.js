// Import of shelf positions and products from a file: Excel (.xlsx), CSV or the app's own export (CSV or ZIP).
// Pure functions (no DOM), so they run in the browser and in node tests. Nothing here writes anything.
import {unzipSync, strFromU8} from 'fflate';
import {parseCsv, placedInZone} from './catalog.js';
import {validEan} from './core.js';

// Limits (user 2. 12. 2026: at least 15 000 rows): 20 000 rows, 20 MB.
export const MAX_FILE_BYTES = 20 * 1024 * 1024, MAX_ROWS = 20000;

// UTF-8 first; files saved by Czech Excel as CSV are often windows-1250.
export function decodeText(bytes) {
  try { return new TextDecoder('utf-8', {fatal: true}).decode(bytes); }
  catch { return new TextDecoder('windows-1250').decode(bytes); }
}

const xmlText = s => s.replace(/<[^>]+>/g, '').replace(/&(lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-f]+));/gi, (m, name, dec, hex) =>
  dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : {lt: '<', gt: '>', quot: '"', apos: "'", amp: '&'}[name.toLowerCase()]);
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const column = ref => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
// Numbers in Excel cells may come as 8.5942314129200E+12; whole numbers are written out without exponent.
const cellNumber = v => { if (!/e/i.test(v)) return v; const n = Number(v); return Number.isSafeInteger(n) ? String(n) : v; };

// First worksheet of an .xlsx file → array of rows (arrays of strings).
export function readXlsx(bytes) {
  const files = unzipSync(bytes, {filter: f => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name)});
  const text = name => files[name] ? strFromU8(files[name]) : '';
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => xmlText(t[1])).join(''));
  const firstSheet = /<sheet\b[^>]*>/.exec(text('xl/workbook.xml'))?.[0] || '', rid = attr(firstSheet, 'r:id');
  const rel = [...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(m => m[0]).find(r => attr(r, 'Id') === rid);
  const target = rel ? 'xl/' + attr(rel, 'Target').replace(/^\/?(xl\/)?/, '') : 'xl/worksheets/sheet1.xml';
  const sheet = text(target) || text('xl/worksheets/sheet1.xml');
  if (!sheet) throw Error('V souboru Excel nebyl nalezen žádný list.');
  return [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(r => {
    const row = [];
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const head = c[1], body = c[2] || '', ref = attr(head, 'r'), type = attr(head, 't');
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      const value = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? xmlText(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] || '')
        : type === 'str' || type === 'e' ? xmlText(v ?? '') : type === 'b' ? (v === '1' ? 'ano' : 'ne') : v === undefined ? '' : cellNumber(xmlText(v));
      row[ref ? column(ref) : row.length] = value;
    }
    return Array.from(row, v => (v ?? '').trim());
  });
}

const objects = table => {
  const rows = table.filter(r => r.some(v => v !== ''));
  const [head = [], ...body] = rows;
  return body.map(r => Object.fromEntries(head.map((h, i) => [String(h).trim(), (r[i] ?? '').trim()])));
};

// File (name + bytes) → {rows: [{header: value}], source}. ZIP = the app's photo export, its CSV is used.
export function readTable(name, bytes) {
  if (bytes.length > MAX_FILE_BYTES) throw RangeError('Soubor je příliš velký (nejvýš 20 MB).');
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (zip && /\.xlsx$/i.test(name)) return {rows: objects(readXlsx(bytes)), source: 'Excel'};
  if (zip) {
    let files;
    try { files = unzipSync(bytes, {filter: f => /\.csv$/i.test(f.name)}); } catch { throw Error('ZIP se nepodařilo otevřít.'); }
    const csvName = Object.keys(files)[0];
    if (csvName) return {rows: parseCsv(decodeText(files[csvName])), source: 'ZIP export'};
    try { return {rows: objects(readXlsx(bytes)), source: 'Excel'}; } catch { throw Error('V ZIPu není CSV ani list Excelu.'); }
  }
  if (/\.xls$/i.test(name)) throw Error('Starý formát .xls neumím přečíst. V Excelu ho uložte jako .xlsx nebo CSV.');
  return {rows: parseCsv(decodeText(bytes)), source: 'CSV'};
}

const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const COLUMNS = {
  ean: ['ean', 'gtin', 'ean kod', 'ean13', 'ean 13', 'carovy kod', 'carovy kod ean', 'barcode'],
  zone: ['zone', 'zones', 'zona', 'zony', 'zona skladu', 'zony skladu', 'poloha', 'polohy', 'umisteni', 'lokace', 'misto', 'mista', 'pozice'],
  name: ['nazev', 'name', 'produkt', 'nazev produktu', 'popis', 'regal'],
  sku: ['sku', 'kod produktu', 'kod', 'katalogove cislo', 'cislo produktu'],
  at: ['scanned at utc', 'datum', 'cas', 'naskenovano'],
  id: ['scan id'],
};
// Which header holds which field (first matching header wins).
export function detectColumns(headers) {
  const found = {};
  for (const [field, names] of Object.entries(COLUMNS)) found[field] = headers.find(h => names.includes(norm(h))) ?? null;
  return found;
}

// EAN as text: spaces removed, a leading zero lost by Excel is restored when the check digit then fits.
export function normalizeEan(value) {
  const digits = String(value ?? '').replace(/\s+/g, '');
  if (validEan(digits)) return digits;
  if ((digits.length === 12 || digits.length === 7) && validEan('0' + digits)) return '0' + digits;
  return null;
}
export const normalizeZone = value => String(value ?? '').toUpperCase().replace(/[\s\-_.]+/g, '');
// One cell may hold several zones ("C21, C22", "A13; C10", "B3 B4"); a single loosely written code ("c 5") stays one.
export function splitZones(value) {
  const text = String(value ?? '').trim();
  if (!text) return [];
  const parts = text.split(/[,;/|\n]+/).map(p => p.trim()).filter(Boolean);
  return parts.flatMap(p => /^[A-Za-z]{1,2}[\s\-_.]*\d+(\s+[A-Za-z]{1,2}[\s\-_.]*\d+)+$/.test(p) && !/^[A-Za-z]{1,2}\s+\d+$/.test(p)
    ? p.match(/[A-Za-z]{1,2}[\-_.]?\d+/g) : [p]);
}

const ID = /^[A-Za-z0-9-]{8,64}$/;
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// Rows → what would be imported. `zones` = zone codes of the current map, `known` = EANs already in the catalogue.
// positions: one per EAN + zone (the file's scan id and time are kept for the app's own export, so re-importing it
// on another phone does not double the scans on the server); products: EANs not in the catalogue with a name or code.
export function planImport(rows, {zones, known = new Set(), now = new Date().toISOString()} = {}) {
  if (!rows.length) throw Error('Soubor neobsahuje žádné řádky s daty.');
  if (rows.length > MAX_ROWS) throw RangeError(`Soubor má ${rows.length} řádků, najednou jde importovat nejvýš ${MAX_ROWS}.`);
  const col = detectColumns(Object.keys(rows[0]));
  if (!col.ean) throw Error('V souboru chybí sloupec s EAN (např. „EAN“). Zkontrolujte první řádek tabulky.');
  const appExport = rows[0].location_method !== undefined && rows[0].scan_id !== undefined;
  const positions = new Map(), products = new Map(), errors = [];
  let skipped = 0, knownWithoutZone = 0, manual = 0, estimated = 0;
  rows.forEach((r, i) => {
    const line = i + 2, rawEan = r[col.ean], rawZone = col.zone ? r[col.zone] : '';
    // App export: a scan placed by the zone tag or by tapping "Jsem tady" on the map has a reliable zone; a step estimate
    // (experimental) does not, so it is left out and counted.
    if (appExport && !placedInZone(r.location_method, normalizeZone(r.zone))) { if (r.location_method === 'step-estimate') estimated++; skipped++; return; }
    if (appExport && r.location_method === 'manual') manual++;
    if (!String(rawEan ?? '').trim() && !String(rawZone ?? '').trim()) { skipped++; return; }
    const ean = normalizeEan(rawEan);
    if (!ean) { errors.push({line, message: `EAN „${clean(rawEan, 20)}“ není platný (8 nebo 13 číslic s kontrolní číslicí).`}); return; }
    const name = col.name ? clean(r[col.name], 120) : '', sku = col.sku ? clean(r[col.sku], 40) : '';
    if ((name || sku) && !known.has(ean)) products.set(ean, {ean, name: name || `Regál ${sku}`, sku});
    const parts = splitZones(rawZone);
    if (!parts.length) { if (!name && !sku) errors.push({line, message: `U EAN ${ean} chybí zóna.`}); else if (known.has(ean)) knownWithoutZone++; return; }
    const at = col.at && !Number.isNaN(Date.parse(r[col.at])) && Date.parse(r[col.at]) <= Date.parse(now) ? new Date(r[col.at]).toISOString() : now;
    // The app's export id belongs to one scan, so it is kept only when the row names exactly one zone.
    const id = col.id && parts.length === 1 && ID.test(r[col.id] || '') ? r[col.id] : null;
    for (const part of parts) {
      const zone = normalizeZone(part);
      if (!zones.has(zone)) { errors.push({line, message: `Zóna „${clean(part, 12)}“ na mapě skladu není.`}); continue; }
      const key = ean + '|' + zone;
      if (!positions.has(key) || (positions.get(key).at < at)) positions.set(key, {ean, zone, at, id, line});
    }
  });
  return {positions: [...positions.values()], products: [...products.values()], errors, skipped, knownWithoutZone, manual, estimated, appExport, columns: col};
}
