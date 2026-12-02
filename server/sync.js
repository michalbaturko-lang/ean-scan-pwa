// Shared zone positions for all phones. Storage-agnostic: `store` has get(key) → object|null,
// add(key, object) → writes only if the key is new (never overwrites), list(prefix) → keys, put(key, object),
// getAll(prefix) → {key: object} (imported product names, "produkt/<ean>").
// Every scan is its own record "scan/<time>_<id>" (append only); positions are computed from them.
import {validEan} from '../src/core.js';

const ZONE = /^[A-Z]{1,2}[1-9]\d{0,2}$/, ID = /^[A-Za-z0-9-]{8,64}$/, PLAN = /^[a-z0-9-]{3,40}$/;
export const MAX_BATCH = 500;

// Constant-time comparison of the warehouse code (sent by phones as header x-sklad-kod).
export function codeOk(given, expected) {
  if (typeof expected !== 'string' || expected.length < 6 || typeof given !== 'string') return false;
  const a = new TextEncoder().encode(given), b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i % a.length] ?? 0) ^ (b[i % b.length] ?? 0);
  return diff === 0 && a.length > 0;
}

// Accepts only well-formed zone scans; returns {ok, rejected}. Unknown fields are dropped (no photos, no positions).
export function validScans(body) {
  if (!Array.isArray(body)) throw new RangeError('Očekávám pole scanů.');
  if (body.length > MAX_BATCH) throw new RangeError(`Najednou nejvýš ${MAX_BATCH} scanů.`);
  const ok = [], rejected = [];
  for (const s of body) {
    const at = typeof s?.at === 'string' && !Number.isNaN(Date.parse(s.at)) ? new Date(s.at).toISOString() : null;
    const good = s && ID.test(s.id ?? '') && validEan(String(s.ean ?? '')) && ZONE.test(s.zone ?? '') && Number.isInteger(s.cell) && s.cell >= 3 && s.cell <= 10
      && at && Date.parse(at) <= Date.now() + 5 * 60e3 && PLAN.test(s.planId ?? '') && (s.deviceId === undefined || ID.test(s.deviceId));
    if (good) ok.push({id: s.id, ean: s.ean, zone: s.zone, cell: s.cell, at, planId: s.planId, deviceId: s.deviceId ?? null});
    else rejected.push(typeof s?.id === 'string' ? s.id.slice(0, 64) : null);
  }
  return {ok, rejected};
}

// Imported products that are not in the catalogue (name and code by EAN), so every phone can show them by name.
// A newer import of the same EAN replaces the name; scans are never touched.
const SKU = /^[\p{L}\p{N}_. -]{0,40}$/u;
const text = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export function validProducts(body) {
  if (!Array.isArray(body)) throw new RangeError('Očekávám pole produktů.');
  if (body.length > MAX_BATCH) throw new RangeError(`Najednou nejvýš ${MAX_BATCH} produktů.`);
  const ok = [], rejected = [];
  for (const p of body) {
    const name = text(p?.name, 120), sku = text(p?.sku, 40);
    if (p && validEan(String(p.ean ?? '')) && name && SKU.test(sku)) ok.push({ean: p.ean, name, sku});
    else rejected.push(typeof p?.ean === 'string' ? p.ean.slice(0, 14) : null);
  }
  return {ok, rejected};
}
export async function saveProducts(store, products, at = new Date().toISOString()) {
  for (const p of products) await store.put(`produkt/${p.ean}`, {...p, at});
  return {saved: products.length};
}
async function productNames(store) {
  const all = (await store.getAll?.('produkt/')) || {};
  return Object.fromEntries(Object.values(all).filter(p => p && validEan(String(p.ean))).map(p => [p.ean, {name: p.name, sku: p.sku || ''}]));
}

const keyOf = s => `scan/${s.at}_${s.id}`;
// addMany (one round trip for the batch) when the store has it.
export async function saveScans(store, scans, receivedAt = new Date().toISOString()) {
  const entries = scans.map(s => [keyOf(s), {...s, receivedAt}]);
  const results = store.addMany ? await store.addMany(entries) : await Promise.all(entries.map(([k, v]) => store.add(k, v)));
  const added = results.filter(Boolean).length;
  return {added, duplicates: scans.length - added};
}

// ean → [{zone, at, count}] newest first, for one floor plan and zone size. A summary record caches the result up to
// the last processed key; only newer scans are read on each request (the summary can always be rebuilt from scans).
export async function positions(store, {planId, cell}) {
  const summaryKey = `souhrn/${planId}/${cell}`;
  const summary = (await store.get(summaryKey)) || {upTo: '', items: {}, scans: 0};
  const keys = (await store.list('scan/')).filter(k => k > summary.upTo).sort();
  const records = [];
  for (let i = 0; i < keys.length; i += 500) {
    const chunk = keys.slice(i, i + 500);
    records.push(...(store.getMany ? await store.getMany(chunk) : await Promise.all(chunk.map(k => store.get(k)))));
  }
  for (const s of records) {
    if (!s || s.planId !== planId || s.cell !== cell) continue;
    const zones = summary.items[s.ean] ??= [];
    const hit = zones.find(z => z.zone === s.zone);
    if (hit) { hit.count++; if (s.at > hit.at) hit.at = s.at; } else zones.push({zone: s.zone, at: s.at, count: 1});
    zones.sort((a, b) => b.at.localeCompare(a.at));
    summary.scans++;
  }
  if (keys.length) { summary.upTo = keys.at(-1); await store.put(summaryKey, summary); }
  return {generatedAt: new Date().toISOString(), planId, cell, scans: summary.scans, items: summary.items, products: await productNames(store)};
}

// HTTP layer shared by the Vercel functions (api/) and the local test server.
const json = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}});
export async function handle(request, store, expectedCode) {
  if (!expectedCode) return json(503, {error: 'Sdílení není nastavené (chybí kód skladu na serveru).'});
  if (!codeOk(request.headers.get('x-sklad-kod') || '', expectedCode)) return json(401, {error: 'Neplatný kód skladu.'});
  const url = new URL(request.url);
  try {
    if (request.method === 'POST' && url.pathname.endsWith('/api/scany')) {
      if (Number(request.headers.get('content-length') || 0) > 200_000) return json(413, {error: 'Příliš velký požadavek.'});
      const {ok, rejected} = validScans(await request.json());
      const result = await saveScans(store, ok);
      return json(200, {...result, accepted: ok.map(s => s.id), rejected});
    }
    if (request.method === 'POST' && url.pathname.endsWith('/api/produkty')) {
      if (Number(request.headers.get('content-length') || 0) > 200_000) return json(413, {error: 'Příliš velký požadavek.'});
      const {ok, rejected} = validProducts(await request.json());
      const result = await saveProducts(store, ok);
      return json(200, {...result, accepted: ok.map(p => p.ean), rejected});
    }
    if (request.method === 'GET' && url.pathname.endsWith('/api/polohy')) {
      const planId = url.searchParams.get('plan') || '', cell = Number(url.searchParams.get('bunka'));
      if (!PLAN.test(planId) || !Number.isInteger(cell) || cell < 3 || cell > 10) return json(400, {error: 'Chybí půdorys nebo velikost zóny.'});
      return json(200, await positions(store, {planId, cell}));
    }
    return json(405, {error: 'Nepodporovaná metoda.'});
  } catch (error) {
    return json(error instanceof RangeError || error instanceof SyntaxError ? 400 : 500, {error: error instanceof RangeError || error instanceof SyntaxError ? error.message : 'Chyba serveru.'});
  }
}

// In-memory store for tests and the local server.
export function memoryStore() {
  const data = new Map();
  return {
    data,
    async get(key) { return data.has(key) ? structuredClone(data.get(key)) : null; },
    async add(key, value) { if (data.has(key)) return false; data.set(key, structuredClone(value)); return true; },
    async put(key, value) { data.set(key, structuredClone(value)); },
    async list(prefix) { return [...data.keys()].filter(k => k.startsWith(prefix)); },
    async addMany(entries) { const out = []; for (const [k, v] of entries) out.push(await this.add(k, v)); return out; },
    async getMany(keys) { return Promise.all(keys.map(k => this.get(k))); },
    async getAll(prefix) { return Object.fromEntries([...data].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)])); },
  };
}
