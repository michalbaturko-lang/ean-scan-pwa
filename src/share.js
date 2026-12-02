// Sharing zone scans between phones through the server (/api/scany, /api/polohy, see server/sync.js).
// Scans stay in the phone first; this module only sends copies of zone scans and remembers which ids were sent.
import {GARAGE, DEFAULT_CELL, validCell} from './zones.js';
import {allScans, getMeta, setMeta, metaKeys} from './store.js';
import {placedInZone} from './catalog.js';

const CODE = 'skladKod', SENT = 'odeslaneScany', CACHE = 'sdilenePolohy', PRODUCTS = 'importProdukty', SENT_PRODUCTS = 'odeslaneProdukty';
export const getCode = async () => (await getMeta(CODE)) || '';
export const setCode = code => setMeta(CODE, String(code || '').trim());

// Scans with a reliable zone (zone tag or "Jsem tady") that belong to the current floor plan (archived older-plan maps excluded).
export async function currentZoneScans() {
  const old = new Set((await metaKeys()).filter(k => typeof k === 'string' && k.startsWith('garageMapArchive:')).map(k => k.slice(17)));
  const map = await getMeta('garageMap');
  if (map && map.planId !== GARAGE.planId) old.add(map.id);
  const cell = map && map.planId === GARAGE.planId && validCell(map.cell) ? map.cell : DEFAULT_CELL;
  const scans = (await allScans()).filter(s => placedInZone(s.location?.method, s.location?.zone) && s.location.mapId && !old.has(s.location.mapId));
  return {scans, cell};
}

export async function pending() {
  const sent = new Set((await getMeta(SENT)) || []);
  const {scans, cell} = await currentZoneScans();
  return {list: scans.filter(s => !sent.has(s.id)), cell};
}

// Products imported from a file (EANs not in the catalogue): kept in the phone, sent to the server like scans.
// A product counts as sent when the server confirmed exactly this version (its import time).
export const importedProducts = async () => (await getMeta(PRODUCTS)) || {};
export async function addProducts(list) {
  const all = await importedProducts(), at = new Date().toISOString();
  for (const p of list) all[p.ean] = {ean: p.ean, name: p.name, sku: p.sku || '', at};
  await setMeta(PRODUCTS, all);
}
async function pendingProducts() {
  const sent = (await getMeta(SENT_PRODUCTS)) || {};
  return Object.values(await importedProducts()).filter(p => sent[p.ean] !== p.at);
}
const waitingCount = async () => (await pending()).list.length + (await pendingProducts()).length;

async function request(path, init = {}) {
  const code = await getCode();
  if (!code) throw Object.assign(Error('Chybí kód skladu.'), {kind: 'code'});
  const response = await fetch(path, {...init, cache: 'no-store', headers: {...init.headers, 'x-sklad-kod': code}});
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) throw Object.assign(Error('Neplatný kód skladu.'), {kind: 'code'});
  if (!response.ok) throw Object.assign(Error(body.error || `Server odpověděl ${response.status}.`), {kind: 'server'});
  return body;
}

let running = null;
// Sends all unsent zone scans and imported products (in batches). Accepted and rejected ones are both marked, so a bad
// record never blocks the queue.
export function push() {
  return running ??= (async () => {
    try {
      const {list, cell} = await pending();
      for (let i = 0; i < list.length; i += 500) {
        const batch = list.slice(i, i + 500).map(s => ({id: s.id, ean: s.ean, zone: s.location.zone, cell, at: s.at, planId: GARAGE.planId, deviceId: s.deviceId}));
        const result = await request('./api/scany', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(batch)});
        const done = new Set([...((await getMeta(SENT)) || []), ...result.accepted, ...result.rejected.filter(Boolean)]);
        await setMeta(SENT, [...done]);
      }
      const products = await pendingProducts();
      for (let i = 0; i < products.length; i += 200) {
        const batch = products.slice(i, i + 200);
        const result = await request('./api/produkty', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(batch.map(({ean, name, sku}) => ({ean, name, sku})))});
        const done = new Set([...result.accepted, ...result.rejected.filter(Boolean)]), sent = (await getMeta(SENT_PRODUCTS)) || {};
        for (const p of batch) if (done.has(p.ean)) sent[p.ean] = p.at;
        await setMeta(SENT_PRODUCTS, sent);
      }
      return {ok: true, waiting: await waitingCount()};
    } catch (error) {
      return {ok: false, waiting: await waitingCount().catch(() => 0), error: error.message, kind: error.kind || (navigator.onLine === false ? 'offline' : 'network')};
    } finally { running = null; }
  })();
}

// Shared positions from the server; the last good answer is kept for offline use.
export async function sharedPositions(cell = DEFAULT_CELL) {
  try {
    const data = await request(`./api/polohy?plan=${encodeURIComponent(GARAGE.planId)}&bunka=${cell}`);
    await setMeta(CACHE, data);
    return {...data, live: true};
  } catch (error) {
    const cached = await getMeta(CACHE);
    return {...(cached && cached.planId === GARAGE.planId ? cached : {items: {}}), live: false, error: error.message, kind: error.kind || 'network'};
  }
}
