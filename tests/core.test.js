import { test } from 'node:test';
import assert from 'node:assert/strict';
import {validEan,ScanGate,csv} from '../src/core.js';
test('EAN check digits and exact lengths, preserving leading zero',()=>{
 for(const code of ['5901234123457','96385074','0036000291452'])assert.ok(validEan(code),code);
 for(const code of ['5901234123458','96385075','590123412345','abcdefgh',' 96385074','963850740'])assert.equal(validEan(code),false,code);
});
test('held barcode is one scan, other codes immediate, same code rearmed after absence',()=>{
 const gate=new ScanGate();assert.ok(gate.observe('a',0));
 for(let t=100;t<=2000;t+=100)assert.equal(gate.observe('a',t),false);
 assert.ok(gate.observe('b',2001));assert.ok(gate.observe('a',2002));
 assert.ok(gate.observe('a',2800));gate.reset();assert.ok(gate.observe('a',2801));
});
test('CSV preserves identifiers as text and includes provenance',()=>{
 const output=csv([{id:'x',ean:'0036000291452',at:'2026-11-09T12:00:00.000Z',deviceId:'d',source:'camera'}]);
 assert.ok(output.startsWith('\uFEFF'));assert.ok(output.includes('"0036000291452"'));assert.ok(output.includes('"camera"'));
});
