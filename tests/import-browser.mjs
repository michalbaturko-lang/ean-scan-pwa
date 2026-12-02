import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {zipSync, strToU8} from 'fflate';
import {startShareServer} from './share-server.mjs';
// Phone A imports an Excel file (positions + one product that is not in the catalogue). The preview lists what will be
// imported and which rows are wrong; nothing is written before "Importovat". After the import, a worker's phone C sees
// the positions and the new product by name in Najdi regál (shared through the server).
const CODE = 'sklad-test-1234';
const site = await startShareServer({port: 4181, code: CODE});
const browser = await chromium.launch({executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true});
const errors = [];

const cells = (r, values) => `<row r="${r}">` + values.map((v, i) => `<c r="${String.fromCharCode(65 + i)}${r}" t="inlineStr"><is><t>${v}</t></is></c>`).join('') + '</row>';
const xlsx = zipSync({
  'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="List1" sheetId="1" r:id="rId1"/></sheets></workbook>'),
  'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
  'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData>' +
    cells(1, ['Kód produktu', 'EAN', 'Název', 'Zóna']) +
    cells(2, ['', '8594231412920', '', 'B3']) +
    cells(3, ['18090405875ZX', '4006381333931', 'Regál z importu 180', 'c 5']) +
    cells(4, ['', '8594231412623', '', 'Z99']) +
    '</sheetData></worksheet>'),
});

async function phone() {
  const context = await browser.newContext({viewport: {width: 390, height: 844}});
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
  return page;
}
const scanCount = page => page.evaluate(() => new Promise(resolve => { const q = indexedDB.open('ean-scan', 1); q.onsuccess = () => { const r = q.result.transaction('scans').objectStore('scans').getAll(); r.onsuccess = () => resolve(r.result); }; }));

try {
  const A = await phone();
  await A.goto(site.url + '/index.html');
  await A.waitForFunction(() => document.getElementById('mapStatus').textContent !== 'Připravuji mapu…');
  await A.locator('#sharePanel summary').click(); await A.locator('#shareCode').fill(CODE); await A.locator('#shareForm button').click();
  await A.waitForFunction(() => /Vše sdíleno/.test(document.getElementById('shareStatus').textContent));

  await A.locator('#importPanel summary').click();
  await A.locator('#importFile').setInputFiles({name: 'regaly.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(xlsx)});
  await A.locator('#importConfirm').waitFor({state: 'visible'});
  const preview = await A.locator('#importResult').innerText();
  assert.match(preview, /Excel · 3 řádky: 2 polohy regálů, 1 nový produkt/);
  assert.match(preview, /řádek 4: Zóna „Z99“ na mapě skladu není/);
  assert.equal((await scanCount(A)).length, 0, 'nothing is written before confirming');

  await A.locator('#importConfirm').click();
  await A.waitForFunction(() => /uloženo 2 polohy, 1 produkt přidáno do Najdi/.test(document.getElementById('importResult').textContent));
  const saved = await scanCount(A);
  assert.deepEqual(saved.map(s => [s.ean, s.location.zone, s.source, s.location.method]).sort(), [['4006381333931', 'C5', 'import', 'zone'], ['8594231412920', 'B3', 'import', 'zone']]);
  assert.equal(await A.locator('#count').innerText(), '2');
  await A.waitForFunction(() => /Vše sdíleno/.test(document.getElementById('shareStatus').textContent));
  assert.equal([...site.store.data.keys()].filter(k => k.startsWith('scan/')).length, 2);
  assert.deepEqual(site.store.data.get('produkt/4006381333931')?.name, 'Regál z importu 180');

  // Worker phone C: only the standalone finder with the warehouse code.
  const C = await phone();
  await C.goto(site.url + '/regaly.html');
  await C.locator('#codeForm').waitFor({state: 'visible'}); await C.locator('#codeInput').fill(CODE); await C.locator('#codeForm button').click();
  await C.waitForFunction(() => /Sdílené polohy ze serveru/.test(document.getElementById('dataInfo').textContent));
  await C.locator('#located').check();
  const rows = await C.locator('.results .item').evaluateAll(els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  assert.ok(rows.some(r => /Regál z importu 180/.test(r) && /180 × 90 × 40 cm/.test(r) && /z importu/.test(r) && /C5/.test(r)), rows.join(' | '));
  assert.ok(rows.some(r => /modrý/.test(r) && /B3/.test(r)), rows.join(' | '));
  await C.locator('#q').fill('importu');
  await C.waitForFunction(() => document.querySelectorAll('.results .item').length === 1);
  assert.match(await C.locator('#dataInfo').innerText(), /Mimo katalog: 1 \(1 z importu\)/);

  // A broken file is reported, nothing is offered for import.
  await A.locator('#importFile').setInputFiles({name: 'stary.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x')});
  await A.waitForFunction(() => /\.xls neumím přečíst/.test(document.getElementById('importResult').textContent));
  assert.equal(await A.locator('#importConfirm').isHidden(), true);
  assert.deepEqual(errors, []);
  console.log('PASS: Excel import – preview with row errors, nothing written before confirm; 2 positions saved as zone scans + 1 new product; sent to the server; worker phone C sees both positions and the imported product by name with dimensions from its code; filter by name; old .xls rejected with a clear message.');
} catch (e) { console.log('DIAGNOSTICS', errors); throw e; } finally { await browser.close(); await site.close(); }
