import {chromium} from '@playwright/test';
import bwipjs from 'bwip-js';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {startShareServer} from './share-server.mjs';
// Three phones share one warehouse: A and B scan, C (a warehouse worker) only searches. All three must show the same
// positions. B loses the signal for one scan: it is kept, shown as waiting only on B, and sent when the signal returns.
const CODE = 'sklad-test-1234';
const site = await startShareServer({port: 4180, code: CODE});
const browser = await chromium.launch({executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true});
mkdirSync('test-results', {recursive: true});
const errors = [];
const png = async (bcid, text, extra = {}) => (await bwipjs.toBuffer({bcid, text, scale: bcid === 'qrcode' ? 6 : 3, padding: 12, ...extra})).toString('base64');
const images = {B1: await png('qrcode', 'EANSCAN:ZONA:5:B1'), D1: await png('qrcode', 'EANSCAN:ZONA:5:D1'), C3: await png('qrcode', 'EANSCAN:ZONA:5:C3'),
  blue: await png('ean13', '8594231412920', {height: 22}), robust: await png('ean13', '8594231412623', {height: 22})};

async function phone(name) {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2});
  await context.addInitScript(imgs => {
    window.BarcodeDetector = undefined; window.scene = 'blank';
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 960; const ctx = canvas.getContext('2d'); const loaded = {};
      for (const [k, v] of Object.entries(imgs)) { const img = new Image(); img.src = 'data:image/png;base64,' + v; await img.decode(); loaded[k] = img; }
      const draw = () => { ctx.fillStyle = window.scene === 'shelf' ? '#3476b8' : '#ffffff'; ctx.fillRect(0, 0, 1280, 960); const img = loaded[window.scene]; if (!img) return;
        if (img.width > img.height * 1.5) ctx.drawImage(img, 320, 365, 640, 230); else ctx.drawImage(img, 470, 310, 340, 340); };
      draw(); const timer = setInterval(draw, 30); const stream = canvas.captureStream(30); stream.getTracks()[0].addEventListener('ended', () => clearInterval(timer)); return stream;
    };
  }, images);
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(name + ': ' + e.message));
  const scene = n => page.evaluate(x => { window.scene = x; }, n);
  const feedback = t => page.waitForFunction(x => document.getElementById('feedback').textContent.includes(x), t);
  const shareStatus = re => page.waitForFunction(src => new RegExp(src).test(document.getElementById('shareStatus').textContent), re.source);
  return {
    name, context, page,
    async open() { await page.goto(site.url + '/index.html'); await page.waitForFunction(() => document.getElementById('mapStatus').textContent !== 'Připravuji mapu…'); },
    async setCode(code = CODE) { await page.locator('#sharePanel summary').click(); await page.locator('#shareCode').fill(code); await page.locator('#shareForm button').click(); },
    shareStatus,
    async scan(zone, box, count) {
      await page.locator('#start').click(); await page.waitForFunction(() => !document.getElementById('stop').hidden);
      await scene(zone); await feedback(`Zóna ${zone} nastavena`); await scene('blank');
      await scene(box); await feedback('zaber celý regál'); await scene('shelf'); await page.locator('#captureNow').click();
      await page.waitForFunction(n => document.getElementById('count').textContent === String(n), count); await scene('blank');
      await page.locator('#stop').click();
    },
    // Place by tapping "Jsem tady" on the map (no zone tag), then scan a box. Returns the zone the app computed.
    async scanHere(box, count) {
      await page.locator('#correctPosition').click(); const map = await page.locator('#warehouseMap').boundingBox();
      await page.mouse.click(map.x + map.width * .8, map.y + map.height * .3);
      const zone = (/zóna ([A-Z]\d+)/.exec(await page.locator('#mapPosition').innerText()) || [])[1];
      await page.locator('#start').click(); await page.waitForFunction(() => !document.getElementById('stop').hidden);
      await scene(box); await feedback('zaber celý regál'); await scene('shelf'); await page.locator('#captureNow').click();
      await page.waitForFunction(n => document.getElementById('count').textContent === String(n), count); await scene('blank');
      await page.locator('#stop').click(); return zone;
    },
    // Zones per located product as shown by the in-app finder panel: "name → zones".
    async finder() {
      await page.locator('#openFinder').click();
      const f = await (await page.$('#finderFrame')).contentFrame();
      await f.waitForFunction(() => { const t = document.getElementById('dataInfo')?.textContent || ''; return t && !/Načítám/.test(t); });
      const view = await readFinder(f); await page.locator('#closeFinder').click(); return view;
    },
  };
}
async function readFinder(f) {
  await f.locator('#located').check();
  return {info: await f.locator('#dataInfo').innerText(), rows: await f.locator('.results .item').evaluateAll(els => els.map(e => e.querySelector('b').textContent + ' → ' + [...e.querySelectorAll('.chip')].map(c => c.textContent).join(', ')))};
}

try {
  const A = await phone('A'), B = await phone('B'), C = await phone('C');
  for (const p of [A, B]) await p.open();
  // Without a code nothing is sent and the phone says so.
  await A.shareStatus(/vypnuté/);
  for (const p of [A, B]) { await p.setCode(); await p.shareStatus(/Vše sdíleno/); }
  await A.scan('B1', 'blue', 1); await A.shareStatus(/Vše sdíleno/);
  await B.scan('D1', 'robust', 1); await B.shareStatus(/Vše sdíleno/);
  // C only searches: the standalone page asks for the code, then shows what A and B scanned.
  await C.page.goto(site.url + '/regaly.html');
  await C.page.locator('#codeForm').waitFor({state: 'visible'}); await C.page.locator('#codeInput').fill(CODE); await C.page.locator('#codeForm button').click();
  await C.page.waitForFunction(() => /Sdílené polohy ze serveru/.test(document.getElementById('dataInfo').textContent));
  const viewC = await readFinder(C.page), viewA = await A.finder(), viewB = await B.finder();
  assert.equal(viewC.rows.length, 2); assert.deepEqual(viewA.rows, viewC.rows, 'A shows the same as C'); assert.deepEqual(viewB.rows, viewC.rows, 'B shows the same as C');
  assert.ok(viewC.rows.some(r => /modrý → B1$/.test(r)) && viewC.rows.some(r => /robustní lakovaný.*→ D1$/.test(r)));

  // B loses the signal: the scan is saved in B, marked waiting only on B, and sent automatically when back online.
  await B.context.setOffline(true);
  await B.scan('C3', 'blue', 2); await B.shareStatus(/Čeká na odeslání: 1/);
  const offlineB = await B.finder();
  assert.ok(offlineB.rows.some(r => /modrý → .*C3 · čeká na odeslání/.test(r)), 'B sees its own waiting scan, marked');
  assert.match(offlineB.info, /Server nedostupný|Čeká na odeslání/);
  await C.page.reload(); await C.page.waitForFunction(() => /Sdílené polohy ze serveru/.test(document.getElementById('dataInfo').textContent));
  assert.ok((await readFinder(C.page)).rows.every(r => !/C3/.test(r)), 'C does not see an unsent scan');
  await B.context.setOffline(false); await B.page.evaluate(() => dispatchEvent(new Event('online')));
  await B.shareStatus(/Vše sdíleno/);
  await C.page.reload(); await C.page.waitForFunction(() => /Sdílené polohy ze serveru/.test(document.getElementById('dataInfo').textContent));
  const finalC = await readFinder(C.page), finalA = await A.finder(), finalB = await B.finder();
  assert.ok(finalC.rows.some(r => /modrý → C3, B1$/.test(r)), 'newest zone first, on every phone: ' + finalC.rows.join(' | '));
  assert.deepEqual(finalA.rows, finalC.rows); assert.deepEqual(finalB.rows, finalC.rows);
  assert.equal([...site.store.data.keys()].filter(k => k.startsWith('scan/')).length, 3, 'server holds exactly the three scans');

  // A places itself with "Jsem tady" (no zone tag) and scans: the scan is shared like a zone-tag scan and C finds it.
  const here = await A.scanHere('robust', 2);
  assert.match(here || '', /^[A-D]\d+$/, 'the tap lands in a zone');
  await A.shareStatus(/Vše sdíleno/);
  assert.equal([...site.store.data.keys()].filter(k => k.startsWith('scan/')).length, 4, 'the manually placed scan reached the server');
  await C.page.reload(); await C.page.waitForFunction(() => /Sdílené polohy ze serveru/.test(document.getElementById('dataInfo').textContent));
  assert.ok((await readFinder(C.page)).rows.some(r => new RegExp(`robustní lakovaný.*→ ${here}(,|$)`).test(r)), 'C sees the manually placed scan in ' + here);
  await C.page.screenshot({path: 'test-results/share-phone-C.png', fullPage: false});
  assert.deepEqual(errors, []);
  console.log('PASS: three phones – code required; scan placed with "Jsem tady" shared and found by C; A and B scans shared; worker phone C enters the code and sees both; A, B and C show identical positions; offline scan on B kept, marked waiting only on B, sent when back online, then identical on all three; server stores each scan once.');
} catch (e) { console.log('DIAGNOSTICS', errors); throw e; } finally { await browser.close(); await site.close(); }
