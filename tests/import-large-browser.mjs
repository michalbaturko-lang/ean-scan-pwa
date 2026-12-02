import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {startShareServer} from './share-server.mjs';
import {GARAGE, zoneGrid} from '../src/zones.js';
// User minimum (2. 12. 2026): a file with 15 000 rows. Phone A imports it, sends everything to the server, and a
// worker's phone C finds the positions. Times are printed so a slow step is visible.
const CODE = 'sklad-test-1234', ROWS = 15000;
// THROTTLE=6 slows the CPU like an older phone (Chrome DevTools CPU throttling).
const THROTTLE = Number(process.env.THROTTLE || 1);
const slow = async page => { if (THROTTLE > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', {rate: THROTTLE}); };
const site = await startShareServer({port: 4182, code: CODE});
const browser = await chromium.launch({executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true});
const errors = [];
const codes = [...zoneGrid(GARAGE.outline, 5).byCode.keys()];
const ean = i => { const base = String(400000000000 + i); const sum = [...base].map(Number).reverse().reduce((s, n, k) => s + n * (k % 2 === 0 ? 3 : 1), 0); return base + (10 - sum % 10) % 10; };
const csv = 'EAN;Zóna;Název\n' + Array.from({length: ROWS}, (_, i) => `${ean(i)};${codes[i % codes.length]};${i < 50 ? 'Regál import ' + i : ''}`).join('\n');
const seconds = t => ((performance.now() - t) / 1000).toFixed(1) + ' s';

try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}});
  const A = await context.newPage(); A.setDefaultTimeout(120000); A.on('pageerror', e => errors.push(e.message)); await slow(A);
  await A.goto(site.url + '/index.html');
  await A.waitForFunction(() => document.getElementById('mapStatus').textContent !== 'Připravuji mapu…');
  await A.locator('#sharePanel summary').click(); await A.locator('#shareCode').fill(CODE); await A.locator('#shareForm button').click();
  await A.waitForFunction(() => /Vše sdíleno/.test(document.getElementById('shareStatus').textContent));

  await A.locator('#importPanel summary').click();
  let t = performance.now();
  await A.locator('#importFile').setInputFiles({name: 'velky-sklad.csv', mimeType: 'text/csv', buffer: Buffer.from(csv)});
  await A.locator('#importConfirm').waitFor({state: 'visible'});
  assert.match(await A.locator('#importResult').innerText(), new RegExp(`15 000|15000 řádků: 15000 poloh`));
  const preview = seconds(t);

  t = performance.now();
  await A.locator('#importConfirm').click();
  await A.waitForFunction(() => /uloženo 15000 poloh/.test(document.getElementById('importResult').textContent));
  const saving = seconds(t);
  assert.equal(await A.locator('#count').innerText(), String(ROWS));

  // The status said "Vše sdíleno" already before the import: wait until the server really holds every scan.
  t = performance.now();
  const onServer = () => [...site.store.data.keys()].filter(k => k.startsWith('scan/')).length;
  while (onServer() < ROWS && performance.now() - t < 120000) await new Promise(r => setTimeout(r, 200));
  await A.waitForFunction(() => /Vše sdíleno/.test(document.getElementById('shareStatus').textContent));
  const sending = seconds(t);
  assert.equal([...site.store.data.keys()].filter(k => k.startsWith('scan/')).length, ROWS);
  assert.equal([...site.store.data.keys()].filter(k => k.startsWith('produkt/')).length, 50);

  t = performance.now();
  const C = globalThis.C = await (await browser.newContext({viewport: {width: 390, height: 844}})).newPage(); C.setDefaultTimeout(60000); C.on('pageerror', e => errors.push(e.message)); await slow(C);
  await C.goto(site.url + '/regaly.html');
  await C.locator('#codeForm').waitFor({state: 'visible'}); await C.locator('#codeInput').fill(CODE); await C.locator('#codeForm button').click();
  await C.waitForFunction(() => /Sdílené polohy ze serveru/.test(document.getElementById('dataInfo').textContent));
  assert.match(await C.locator('#count').innerText(), /Zobrazuji prvních 200/); assert.equal(await C.locator('.results .item').count(), 200, 'only the first 200 rows are drawn');
  await C.locator('#q').fill('Regál import 7');
  await C.waitForFunction(() => [...document.querySelectorAll('.results .item')].some(e => e.querySelector('b').textContent === 'Regál import 7' && /^[A-D]\d+$/.test(e.querySelector('.zones .chip')?.textContent || '')));
  await C.locator('#q').fill(ean(14999));
  await C.waitForFunction(x => document.querySelectorAll('.results .item').length === 1 && document.querySelector('.results .item .zones').textContent.includes(x), codes[14999 % codes.length]);
  const finder = seconds(t);
  assert.deepEqual(errors, []);
  console.log(`PASS: ${ROWS} rows${THROTTLE > 1 ? ` (CPU ${THROTTLE}× slower)` : ''} – preview ${preview}, saved in the phone ${saving}, sent to the server ${sending} (${ROWS} scans, 50 products), worker phone finds them ${finder}.`);
} catch (e) { console.log('DIAGNOSTICS', errors, await globalThis.C?.evaluate(() => [document.getElementById('dataInfo')?.textContent, document.getElementById('count')?.textContent, [...document.querySelectorAll('.results .item')].slice(0,3).map(e=>e.innerText.replace(/\s+/g,' '))]).catch(x => String(x))); throw e; } finally { await browser.close(); await site.close(); }
