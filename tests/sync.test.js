import {test} from 'node:test';
import assert from 'node:assert/strict';
import {codeOk, validScans, validProducts, saveScans, positions, handle, memoryStore, MAX_BATCH} from '../server/sync.js';

const scan = (id, ean, zone, at, extra = {}) => ({id, ean, zone, cell: 5, at, planId: 'dxf-2026-11-24c', deviceId: 'phone-aaaa-1', ...extra});
const CODE = 'sklad-2026-tajne';
const req = (method, path, {body, code = CODE} = {}) => new Request('https://x.netlify.app' + path, {method, headers: {'x-sklad-kod': code, 'content-type': 'application/json'}, body: body && JSON.stringify(body)});

test('warehouse code: exact match only, empty or short server code never accepts', () => {
  assert.equal(codeOk(CODE, CODE), true);
  for (const bad of ['', 'sklad-2026-tajnE', CODE + 'x', CODE.slice(0, -1)]) assert.equal(codeOk(bad, CODE), false, bad);
  assert.equal(codeOk('', ''), false); assert.equal(codeOk('abc', 'abc'), false, 'server code shorter than 6 is refused');
});

test('validation keeps only well-formed zone scans and drops extra fields', () => {
  const {ok, rejected} = validScans([
    {...scan('11111111-a', '8594231412920', 'B1', '2026-11-24T10:00:00Z'), photo: 'x', x: 1},
    scan('22222222-b', '8594231412921', 'B1', '2026-11-24T10:00:00Z'),                   // bad EAN check digit
    scan('33333333-c', '8594231412920', 'b1', '2026-11-24T10:00:00Z'),                   // bad zone
    scan('44444444-d', '8594231412920', 'B1', '2099-01-01T00:00:00Z'),                   // in the future
    scan('55555555-e', '8594231412920', 'B1', 'nope'),
    {...scan('66666666-f', '8594231412920', 'B1', '2026-11-24T10:00:00Z'), cell: 7.5},
  ]);
  assert.deepEqual(ok.map(s => s.id), ['11111111-a']);
  assert.deepEqual(Object.keys(ok[0]).sort(), ['at', 'cell', 'deviceId', 'ean', 'id', 'planId', 'zone']);
  assert.equal(rejected.length, 5);
  assert.throws(() => validScans({}), RangeError); assert.throws(() => validScans(Array(MAX_BATCH + 1).fill({})), RangeError);
});

test('three phones: records are append-only, resending is harmless, positions merge all phones', async () => {
  const store = memoryStore();
  const a = [scan('aaaaaaaa-1', '8594231412920', 'B1', '2026-11-24T10:00:00Z', {deviceId: 'phone-aaaa-1'})];
  const b = [scan('bbbbbbbb-1', '8594231412623', 'D1', '2026-11-24T10:01:00Z', {deviceId: 'phone-bbbb-2'}), scan('bbbbbbbb-2', '8594231412920', 'C3', '2026-11-24T10:05:00Z', {deviceId: 'phone-bbbb-2'})];
  const c = [scan('cccccccc-1', '8594231412920', 'B1', '2026-11-24T10:07:00Z', {deviceId: 'phone-cccc-3'})];
  await Promise.all([saveScans(store, a), saveScans(store, b), saveScans(store, c)]);
  assert.deepEqual(await saveScans(store, [...a, ...c]), {added: 0, duplicates: 2}, 'retry after a lost answer adds nothing');
  const before = structuredClone([...store.data.entries()].filter(([k]) => k.startsWith('scan/')));
  const p = await positions(store, {planId: 'dxf-2026-11-24c', cell: 5});
  assert.equal(p.scans, 4);
  assert.deepEqual(p.items['8594231412920'], [{zone: 'B1', at: '2026-11-24T10:07:00Z', count: 2}, {zone: 'C3', at: '2026-11-24T10:05:00Z', count: 1}]);
  assert.deepEqual(p.items['8594231412623'].map(z => z.zone), ['D1']);
  assert.deepEqual([...store.data.entries()].filter(([k]) => k.startsWith('scan/')), before, 'reading never changes scan records');
  // Incremental: a later scan is added on top of the cached summary; another plan or cell is kept apart.
  await saveScans(store, [scan('dddddddd-1', '8594231412623', 'E2', '2026-11-24T11:00:00Z'), scan('eeeeeeee-1', '8594231412623', 'A1', '2026-11-24T11:00:00Z', {planId: 'older-plan'})]);
  const q = await positions(store, {planId: 'dxf-2026-11-24c', cell: 5});
  assert.equal(q.scans, 5); assert.deepEqual(q.items['8594231412623'].map(z => z.zone), ['E2', 'D1']);
  assert.deepEqual((await positions(store, {planId: 'older-plan', cell: 5})).items['8594231412623'].map(z => z.zone), ['A1']);
});

test('HTTP: code required, POST then GET, bad input answered with 400, missing server code with 503', async () => {
  const store = memoryStore();
  assert.equal((await handle(req('GET', '/api/polohy?plan=dxf-2026-11-24c&bunka=5'), store, '')).status, 503);
  assert.equal((await handle(req('GET', '/api/polohy?plan=dxf-2026-11-24c&bunka=5', {code: 'wrong-code'}), store, CODE)).status, 401);
  const post = await handle(req('POST', '/api/scany', {body: [scan('aaaaaaaa-1', '8594231412920', 'B1', '2026-11-24T10:00:00Z'), {id: 'x'}]}), store, CODE);
  assert.equal(post.status, 200); const body = await post.json();
  assert.deepEqual(body.accepted, ['aaaaaaaa-1']); assert.equal(body.added, 1); assert.equal(body.rejected.length, 1);
  const get = await handle(req('GET', '/api/polohy?plan=dxf-2026-11-24c&bunka=5'), store, CODE);
  assert.equal(get.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await get.json()).items['8594231412920'].map(z => z.zone), ['B1']);
  assert.equal((await handle(req('GET', '/api/polohy?plan=&bunka=5'), store, CODE)).status, 400);
  assert.equal((await handle(new Request('https://x/api/scany', {method: 'POST', headers: {'x-sklad-kod': CODE}, body: '{oops'}), store, CODE)).status, 400);
  assert.equal((await handle(req('DELETE', '/api/scany'), store, CODE)).status, 405);
});

test('Redis store adapter: scans are written only once (HSETNX), summary kept apart', async () => {
  const {redisStore} = await import('../server/redis-store.js');
  const hash = new Map(), kv = new Map(), products = new Map(), calls = {pipeline: 0, hmget: 0};
  const fake = {
    hget: async (h, f) => hash.get(f) ?? null, hsetnx: async (h, f, v) => (hash.has(f) ? 0 : (hash.set(f, v), 1)),
    hkeys: async () => [...hash.keys()], get: async k => kv.get(k) ?? null, set: async (k, v) => { kv.set(k, v); return 'OK'; },
    hmget: async (h, ...fields) => { calls.hmget++; const o = Object.fromEntries(fields.map(f => [f, hash.get(f) ?? null])); return Object.values(o).every(v => v === null) ? null : o; },
    pipeline: () => { const ops = []; return {hsetnx: (h, f, v) => ops.push([f, v]), exec: async () => { calls.pipeline++; return ops.map(([f, v]) => (hash.has(f) ? 0 : (hash.set(f, v), 1))); }}; },
    hset: async (h, obj) => { for (const [f, v] of Object.entries(obj)) products.set(f, v); return 1; }, hgetall: async () => products.size ? Object.fromEntries(products) : null,
  };
  const store = redisStore(fake);
  const s = {id: 'aaaaaaaa-1', ean: '8594231412920', zone: 'B1', cell: 5, at: '2026-11-24T10:00:00.000Z', planId: 'dxf-2026-11-24c', deviceId: null};
  assert.deepEqual(await saveScans(store, [s, s]), {added: 1, duplicates: 1});
  assert.equal(calls.pipeline, 1, 'one round trip for the whole batch');
  assert.deepEqual((await positions(store, {planId: 'dxf-2026-11-24c', cell: 5})).items['8594231412920'].map(z => z.zone), ['B1']);
  assert.equal(calls.hmget, 1);
  assert.equal(hash.size, 1); assert.ok([...kv.keys()].every(k => k.startsWith('ean-scan:souhrn/')));
  assert.deepEqual((await positions(store, {planId: 'dxf-2026-11-24c', cell: 5})).products, {});
  await store.put('produkt/4006381333931', {ean: '4006381333931', name: 'Nový regál', sku: 'N1', at: 'x'});
  assert.equal(products.size, 1); assert.equal(hash.size, 1, 'product names never go into the scan hash');
  assert.deepEqual((await positions(store, {planId: 'dxf-2026-11-24c', cell: 5})).products, {'4006381333931': {name: 'Nový regál', sku: 'N1'}});
});

test('imported products: validated, names cleaned, newer import replaces the name, shown with positions', async () => {
  const {ok, rejected} = validProducts([
    {ean: '4006381333931', name: '  Regál <b>nový</b>\n 180 cm ', sku: '18090405875Z'},
    {ean: '4006381333932', name: 'špatný EAN'}, {ean: '96385074', name: ''}, {ean: '96385074', name: 'X', sku: 'a;drop'},
  ]);
  assert.deepEqual(ok, [{ean: '4006381333931', name: 'Regál  b nový /b  180 cm'.replace(/\s+/g, ' '), sku: '18090405875Z'}]);
  assert.equal(rejected.length, 3);
  assert.throws(() => validProducts({}), RangeError);
  const store = memoryStore();
  const post = body => handle(req('POST', '/api/produkty', {body}), store, CODE);
  assert.equal((await post([{ean: '4006381333931', name: 'Starý název'}])).status, 200);
  const r = await post([{ean: '4006381333931', name: 'Nový název', sku: 'N1'}, {ean: 'x', name: 'y'}]);
  assert.deepEqual(await r.json(), {saved: 1, accepted: ['4006381333931'], rejected: ['x']});
  assert.equal((await handle(req('POST', '/api/produkty', {body: [], code: 'spatny-kod'}), store, CODE)).status, 401);
  const get = await (await handle(req('GET', '/api/polohy?plan=nacrt-2026-11-25g&bunka=5'), store, CODE)).json();
  assert.deepEqual(get.products, {'4006381333931': {name: 'Nový název', sku: 'N1'}});
  assert.equal(get.scans, 0);
});

test('15 000 imported scans: 30 batches of 500 accepted, positions summarised in chunks, a resend adds nothing', async () => {
  const store = memoryStore(), zones = ['B1', 'B2', 'C5', 'D7', 'A3'];
  const ean = i => { const base = String(400000000000 + i); const d = [...base].map(Number); const sum = d.reverse().reduce((s, n, k) => s + n * (k % 2 === 0 ? 3 : 1), 0); return base + (10 - sum % 10) % 10; };
  const all = Array.from({length: 15000}, (_, i) => scan(`imp-${String(i).padStart(8, '0')}`, ean(i % 7000), zones[i % 5], '2026-12-02T10:00:00Z'));
  let added = 0;
  for (let i = 0; i < all.length; i += MAX_BATCH) {
    const res = await handle(req('POST', '/api/scany', {body: all.slice(i, i + MAX_BATCH)}), store, CODE);
    assert.equal(res.status, 200); added += (await res.json()).added;
  }
  assert.equal(added, 15000);
  const p = await (await handle(req('GET', '/api/polohy?plan=dxf-2026-11-24c&bunka=5'), store, CODE)).json();
  assert.equal(p.scans, 15000); assert.equal(Object.keys(p.items).length, 7000);
  const again = await (await handle(req('POST', '/api/scany', {body: all.slice(0, MAX_BATCH)}), store, CODE)).json();
  assert.deepEqual([again.added, again.duplicates], [0, 500], 'a resend through the API adds nothing');
});
