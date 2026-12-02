import {chromium} from '@playwright/test';
import bwipjs from 'bwip-js';
import assert from 'node:assert/strict';
import {startShareServer} from './share-server.mjs';
// "Skenovat EAN" in Najdi regál: the camera reads the EAN from a box, the product is selected and its zones are shown on
// the map. Works on the standalone page (worker's phone) and in the panel inside the scanner app (iframe). An EAN that
// nobody has scanned yet is reported. The camera is a canvas stream that shows a printed EAN.
const CODE = 'sklad-test-1234', BLUE = '8594231412920', UNKNOWN = '4006381333931';
const site = await startShareServer({port: 4185, code: CODE});
const browser = await chromium.launch({executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true});
const errors = [];
const png = async text => (await bwipjs.toBuffer({bcid: 'ean13', text, scale: 3, height: 22, padding: 12})).toString('base64');
const images = {blue: await png(BLUE), unknown: await png(UNKNOWN)};

// The blue shelf lies in B3 and C5 (shared positions on the server).
const scans = [['aaaaaaaa-0001', 'B3', '2026-12-01T08:00:00.000Z'], ['aaaaaaaa-0002', 'C5', '2026-12-02T08:00:00.000Z']]
  .map(([id, zone, at]) => ({id, ean: BLUE, zone, cell: 5, at, planId: 'nacrt-2026-11-25g', deviceId: 'phone-aaaa-1'}));
const seeded = await fetch(site.url + '/api/scany', {method: 'POST', headers: {'Content-Type': 'application/json', 'x-sklad-kod': CODE}, body: JSON.stringify(scans)});
assert.equal((await seeded.json()).added, 2);

async function phone() {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, permissions: ['camera']});
  await context.addInitScript(imgs => {
    window.BarcodeDetector = undefined; window.scene = 'blank';
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 960; const ctx = canvas.getContext('2d'); const loaded = {};
      for (const [k, v] of Object.entries(imgs)) { const img = new Image(); img.src = 'data:image/png;base64,' + v; await img.decode(); loaded[k] = img; }
      const scene = () => window.top.scene ?? window.scene;
      const draw = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1280, 960); const img = loaded[scene()]; if (img) ctx.drawImage(img, 320, 365, 640, 230); };
      draw(); const timer = setInterval(draw, 30); const stream = canvas.captureStream(30); stream.getTracks()[0].addEventListener('ended', () => clearInterval(timer)); return stream;
    };
  }, images);
  const page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
  return page;
}
const scene = (page, name) => page.evaluate(n => { window.scene = n; }, name);

try {
  // Worker's phone: standalone page, enters the warehouse code, scans the box.
  const C = await phone();
  await C.goto(site.url + '/regaly.html');
  await C.locator('#codeForm').waitFor({state: 'visible'}); await C.locator('#codeInput').fill(CODE); await C.locator('#codeForm button').click();
  await C.waitForFunction(() => /Sdílené polohy ze serveru/.test(document.getElementById('dataInfo').textContent));
  await C.locator('#scanEan').click();
  await C.locator('#eanCamera').waitFor({state: 'visible'});
  await scene(C, 'blue');
  await C.locator('#eanCamera').waitFor({state: 'hidden'});
  assert.equal(await C.locator('#q').inputValue(), BLUE);
  assert.match(await C.locator('#selection').innerText(), /modrý.*zóna C5 \(naposledy .*\), B3/);
  assert.equal(await C.locator('.results .selected').count(), 1);
  assert.equal(await C.locator('#plan svg rect[fill="#f2c14e"]').count(), 2, 'both zones highlighted on the map');
  assert.equal(await C.evaluate(() => document.getElementById('eanVideo').srcObject), null, 'camera stopped after reading');

  // An EAN nobody has scanned: said plainly.
  await scene(C, 'blank'); await C.locator('#scanEan').click(); await C.locator('#eanCamera').waitFor({state: 'visible'});
  await scene(C, 'unknown'); await C.locator('#eanCamera').waitFor({state: 'hidden'});
  assert.match(await C.locator('#selection').innerText(), new RegExp(`EAN ${UNKNOWN} není v katalogu a nikdo ho zatím nenaskenoval`));

  // Closing the camera without a code changes nothing.
  await scene(C, 'blank'); await C.locator('#scanEan').click(); await C.locator('#eanCamera').waitFor({state: 'visible'});
  await C.locator('#eanClose').click(); await C.locator('#eanCamera').waitFor({state: 'hidden'});
  assert.equal(await C.locator('#q').inputValue(), UNKNOWN);

  // Scanner app: the Najdi panel (iframe) has the same button and reads with its own camera.
  const A = await phone();
  await A.goto(site.url + '/index.html');
  await A.waitForFunction(() => document.getElementById('mapStatus').textContent !== 'Připravuji mapu…');
  await A.locator('#sharePanel summary').click(); await A.locator('#shareCode').fill(CODE); await A.locator('#shareForm button').click();
  await A.locator('#openFinder').click();
  const f = await (await A.$('#finderFrame')).contentFrame();
  await f.waitForFunction(() => /Sdílené polohy ze serveru/.test(document.getElementById('dataInfo')?.textContent || ''));
  await f.locator('#scanEan').click(); await f.locator('#eanCamera').waitFor({state: 'visible'});
  await scene(A, 'blue');
  await f.locator('#eanCamera').waitFor({state: 'hidden'});
  assert.match(await f.locator('#selection').innerText(), /zóna C5 .*B3/);
  assert.deepEqual(errors, []);
  console.log('PASS: Skenovat EAN – camera reads the box EAN, search filled, product selected, both zones (C5, B3) on the map, camera stopped; unknown EAN reported; close keeps the view; same inside the scanner app panel.');
} catch (e) { console.log('DIAGNOSTICS', errors); throw e; } finally { await browser.close(); await site.close(); }
