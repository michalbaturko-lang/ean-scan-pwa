import {test} from 'node:test';
import assert from 'node:assert/strict';
import {zipSync, strToU8} from 'fflate';
import {readTable, readXlsx, planImport, normalizeEan, normalizeZone, splitZones, detectColumns, decodeText} from '../src/importer.js';
import {GARAGE, zoneGrid} from '../src/zones.js';
import {csv} from '../src/core.js';

const zones = new Set(zoneGrid(GARAGE.outline, 5).byCode.keys());
const NOW = '2026-12-02T10:00:00.000Z';

// Minimal .xlsx as Excel writes it: shared strings, a number cell in exponent form, an empty cell, an inline string.
function xlsx(sheetRows, {shared = []} = {}) {
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
  return zipSync({
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="Regály" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet7.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<sst>${shared.map(s => `<si><t xml:space="preserve">${s}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet7.xml': strToU8(sheet),
  });
}

test('Excel: header from shared strings, EAN stored as number (also in exponent form), first sheet via relationships', () => {
  const file = xlsx(
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
    '<row r="2"><c r="A2"><v>8594231412920</v></c><c r="B2" t="s"><v>3</v></c><c r="C2" t="inlineStr"><is><t>Regál modrý &amp; nový</t></is></c></row>' +
    '<row r="3"><c r="A3"><v>8.5942314126230E+12</v></c><c r="B3" t="str"><v>c 5</v></c></row>' +
    '<row r="4"><c r="B4" t="s"><v>3</v></c></row>',
    {shared: ['EAN', 'Zóna', 'Název', 'B3']});
  assert.deepEqual(readXlsx(file)[1], ['8594231412920', 'B3', 'Regál modrý & nový']);
  const {rows, source} = readTable('regaly.xlsx', file);
  assert.equal(source, 'Excel');
  assert.deepEqual(rows[1], {'EAN': '8594231412623', 'Zóna': 'c 5', 'Název': ''});
  const plan = planImport(rows, {zones, now: NOW});
  assert.deepEqual(plan.positions.map(p => p.ean + '→' + p.zone), ['8594231412920→B3', '8594231412623→C5']);
  assert.deepEqual(plan.errors, [{line: 4, message: 'EAN „“ není platný (8 nebo 13 číslic s kontrolní číslicí).'}]);
  assert.deepEqual(plan.products, [{ean: '8594231412920', name: 'Regál modrý & nový', sku: ''}]);
});

test('CSV with Czech headers, windows-1250, semicolons; products without zone; bad zone and bad EAN reported with line numbers', () => {
  const text = 'Kód produktu;EAN;Název;Umístění\r\n18090405875Z;8594231412920;Regál zinek;b 3\r\nNOVY1;4006381333931;Nový regál;\r\n;123;;A1\r\nX;96385074;;Z99\r\n';
  const bytes = Uint8Array.from([...text].map(ch => ({'ó': 0xf3, 'á': 0xe1, 'í': 0xed, 'ý': 0xfd, 'ě': 0xec, 'ů': 0xf9}[ch] ?? ch.charCodeAt(0))));
  assert.equal(decodeText(bytes).slice(0, 12), 'Kód produktu');
  const {rows} = readTable('export.csv', bytes);
  const plan = planImport(rows, {zones, known: new Set(['8594231412920']), now: NOW});
  assert.deepEqual(plan.positions.map(p => [p.ean, p.zone, p.at]), [['8594231412920', 'B3', NOW]]);
  assert.deepEqual(plan.products, [{ean: '4006381333931', name: 'Nový regál', sku: 'NOVY1'}, {ean: '96385074', name: 'Regál X', sku: 'X'}], 'catalogue EANs are not renamed');
  assert.deepEqual(plan.errors.map(e => e.line), [4, 5]);
  assert.match(plan.errors[1].message, /Zóna „Z99“ na mapě skladu není/);
});

test('the app\'s own CSV export: zone-tag and manually placed scans, original scan id and time kept, newest per EAN and zone', () => {
  const scans = [
    {id: 'aaaaaaaa-1111', ean: '8594231412920', at: '2026-11-30T08:00:00.000Z', deviceId: 'phone-1', source: 'camera', location: {mapId: 'm', x: 1, y: 2, method: 'zone', zone: 'B3'}},
    {id: 'aaaaaaaa-2222', ean: '8594231412920', at: '2026-11-30T09:00:00.000Z', deviceId: 'phone-1', source: 'camera', location: {mapId: 'm', x: 1, y: 2, method: 'zone', zone: 'B3'}},
    {id: 'aaaaaaaa-3333', ean: '8594231412623', at: '2026-11-30T09:30:00.000Z', deviceId: 'phone-1', source: 'camera', location: {mapId: 'm', x: 5, y: 5, method: 'manual', zone: 'B9'}},
    {id: 'aaaaaaaa-5555', ean: '8594231412623', at: '2026-11-30T09:40:00.000Z', deviceId: 'phone-1', source: 'camera', location: {mapId: 'm', x: 5, y: 5, method: 'step-estimate', zone: 'B9'}},
    {id: 'aaaaaaaa-4444', ean: '8594231412623', at: '2026-11-30T10:00:00.000Z', deviceId: 'phone-1', source: 'camera', location: null},
  ];
  const zipped = zipSync({'ean-scany.csv': strToU8(csv(scans)), 'fotky/x.jpg': new Uint8Array([1, 2, 3])});
  for (const [name, bytes] of [['ean-scany.csv', strToU8(csv(scans))], ['ean-scany-fotky.zip', zipped]]) {
    const {rows} = readTable(name, bytes), plan = planImport(rows, {zones, now: NOW});
    assert.equal(plan.appExport, true);
    assert.deepEqual(plan.positions, [{ean: '8594231412920', zone: 'B3', at: '2026-11-30T09:00:00.000Z', id: 'aaaaaaaa-2222', line: 3},
      {ean: '8594231412623', zone: 'B9', at: '2026-11-30T09:30:00.000Z', id: 'aaaaaaaa-3333', line: 4}], name);
    assert.equal(plan.manual, 1); assert.equal(plan.estimated, 1);
    assert.equal(plan.skipped, 2, 'step estimate and the scan without location'); assert.deepEqual(plan.errors, []);
  }
});

test('helpers: EAN leading zero restored, zone written loosely, columns detected without diacritics, limits', () => {
  assert.equal(normalizeEan('012345678905'), '0012345678905', 'Excel dropped the leading zero of an EAN-13');
  assert.equal(normalizeEan('1234565'), '01234565', 'same for EAN-8');
  assert.equal(normalizeEan('012345678906'), null, 'wrong check digit stays invalid');
  assert.equal(normalizeEan('40063813339 31'), '4006381333931');
  assert.equal(normalizeEan(''), null); assert.equal(normalizeEan('8,59E+12'), null);
  assert.equal(normalizeZone(' c-12 '), 'C12');
  assert.deepEqual(detectColumns(['Čárový kód', 'ZÓNA', 'Název produktu']), {ean: 'Čárový kód', zone: 'ZÓNA', name: 'Název produktu', sku: null, at: null, id: null});
  assert.throws(() => planImport([{Zóna: 'B1'}], {zones}), /chybí sloupec s EAN/);
  assert.throws(() => planImport([], {zones}), /žádné řádky/);
  assert.throws(() => readTable('stary.xls', strToU8('x')), /\.xls/);
  assert.throws(() => readTable('velky.csv', new Uint8Array(21 * 1024 * 1024)), /příliš velký/);
});

test('15 000 rows (user minimum) are planned; over 20 000 refused with a clear message', () => {
  const ean = i => { const base = String(400000000000 + i); const d = [...base].map(Number); const sum = d.reverse().reduce((s, n, k) => s + n * (k % 2 === 0 ? 3 : 1), 0); return base + (10 - sum % 10) % 10; };
  const codes = [...zones];
  const text = 'EAN;Zóna\n' + Array.from({length: 15000}, (_, i) => `${ean(i)};${codes[i % codes.length]}`).join('\n');
  const started = performance.now();
  const {rows} = readTable('velky.csv', strToU8(text));
  const plan = planImport(rows, {zones, now: NOW});
  assert.equal(rows.length, 15000); assert.equal(plan.positions.length, 15000); assert.deepEqual(plan.errors, []);
  assert.ok(performance.now() - started < 3000, 'reads and checks 15 000 rows within 3 s');
  assert.throws(() => planImport(Array(20001).fill({EAN: '96385074', Zóna: 'B1'}), {zones}), /nejvýš 20000/);
});

test('overview export with a "Zóny" column and several zones per cell (user file 2. 12. 2026)', () => {
  const rows = [
    {'EAN': '8594231412920', 'Kód produktu': '220906061050Z', 'Zóny': 'C21, C22', 'Počet zón': '2', 'Počet skenů': '2', 'Poznámka': ''},
    {'EAN': '8594231412623', 'Kód produktu': '2401205061050BLACK', 'Zóny': 'A13; c 10', 'Počet zón': '2', 'Počet skenů': '2', 'Poznámka': ''},
    {'EAN': '4006381333931', 'Kód produktu': '', 'Zóny': 'D11', 'Počet zón': '1', 'Počet skenů': '1', 'Poznámka': 'není v seznamu produktů'},
    {'EAN': '96385074', 'Kód produktu': 'X1', 'Zóny': 'B3, Z99', 'Počet zón': '2', 'Počet skenů': '2', 'Poznámka': ''},
  ];
  assert.equal(detectColumns(Object.keys(rows[0])).zone, 'Zóny');
  const plan = planImport(rows, {zones, known: new Set(['8594231412920', '8594231412623']), now: NOW});
  assert.deepEqual(plan.positions.map(p => p.ean.slice(-4) + '→' + p.zone), ['2920→C21', '2920→C22', '2623→A13', '2623→C10', '3931→D11', '5074→B3']);
  assert.deepEqual(plan.errors, [{line: 5, message: 'Zóna „Z99“ na mapě skladu není.'}], 'a wrong zone does not drop the good one in the same cell');
  assert.deepEqual(splitZones('C21,C22 , D1'), ['C21', 'C22', 'D1']); assert.deepEqual(splitZones('B3 B4'), ['B3', 'B4']); assert.deepEqual(splitZones('c 5'), ['c 5']); assert.deepEqual(splitZones(''), []);
});

test('no zone column: nothing to import is explained, catalogue rows without zone are counted', () => {
  const plan = planImport([{'EAN': '8594231412920', 'Kód produktu': 'A'}, {'EAN': '8594231412623', 'Kód produktu': 'B'}], {zones, known: new Set(['8594231412920', '8594231412623'])});
  assert.equal(plan.columns.zone, null); assert.equal(plan.positions.length, 0); assert.equal(plan.knownWithoutZone, 2);
});
