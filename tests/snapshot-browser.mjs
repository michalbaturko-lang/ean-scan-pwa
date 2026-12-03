import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startShareServer} from './share-server.mjs';
import {GARAGE, zoneGrid} from '../src/zones.js';
// A brand-new phone (empty storage, no warehouse code) opens the app and sees the positions shipped in
// public/data/polohy.json at once: on the standalone page, in the app's Najdi panel, and offline after the first visit.
const snapshot = JSON.parse(readFileSync('public/data/polohy.json', 'utf8'));
const catalog = JSON.parse(readFileSync('public/data/regaly.json', 'utf8'));
const codes = zoneGrid().byCode;
assert.equal(snapshot.planId, GARAGE.planId, 'snapshot belongs to the current floor plan');
for (const zones of Object.values(snapshot.items)) for (const z of zones) {
  assert.ok(codes.has(z.zone), z.zone); assert.deepEqual(Object.keys(z).sort(), ['at', 'count', 'zone'], 'public file holds only zone, time and count');
}
const known = new Set(catalog.items.flatMap(p => p.eans));
const located = catalog.items.filter(p => p.eans.some(e => snapshot.items[e])).length;
const outside = Object.keys(snapshot.items).filter(e => !known.has(e)).length;
const [ean, zones] = Object.entries(snapshot.items).find(([e, z]) => known.has(e) && z.length > 1);

const site = await startShareServer({port: 4187, code: 'sklad-test-1234', snapshot: true});
const browser = await chromium.launch({executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true});
const errors = [];
const newPhone = async () => { const c = await browser.newContext({viewport: {width: 390, height: 844}}); const p = await c.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', e => errors.push(e.message)); return {c, p}; };
async function check(f) {
  await f.waitForFunction(() => /Polohy regálů uložené v aplikaci, stav k/.test(document.getElementById('dataInfo')?.textContent || ''));
  const info = await f.locator('#dataInfo').innerText();
  assert.match(info, new RegExp(`polohu má ${located}\\.`)); if (outside) assert.match(info, new RegExp(`Mimo katalog: ${outside} `));
  await f.locator('#q').fill(ean); await f.locator('.results .item').first().click();
  const text = await f.locator('#selection').innerText();
  for (const z of zones) assert.match(text, new RegExp(`\\b${z.zone} \\(naposledy`));
}
try {
  const a = await newPhone(); await a.p.goto(site.url + '/regaly.html'); await check(a.p);
  const b = await newPhone(); await b.p.goto(site.url + '/index.html');
  await b.p.locator('#openFinder').click();
  await check(await (await b.p.$('#finderFrame')).contentFrame());
  await b.p.evaluate(() => navigator.serviceWorker.ready); await b.c.setOffline(true);
  await b.p.goto(site.url + '/regaly.html'); await check(b.p);
  assert.deepEqual(errors, []);
  console.log(`PASS: new phone without code sees ${located} catalogue products and ${outside} other EANs located at once – standalone, in the app panel and offline.`);
} catch (e) { console.log('DIAGNOSTICS', errors); throw e; } finally { await browser.close(); await site.close(); }
