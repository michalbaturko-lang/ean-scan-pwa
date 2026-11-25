import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GARAGE,zoneGrid,zoneAt,zonePayload,parseZonePayload,columnName,insideOutline} from '../src/zones.js';
import {csv} from '../src/core.js';
test('garage outline from the DXF drawing: south-west cut-out is outside',()=>{
 assert.ok(insideOutline(46,1,GARAGE.outline));assert.ok(insideOutline(1,43,GARAGE.outline));assert.ok(insideOutline(6,1,GARAGE.outline));
 assert.equal(insideOutline(3,10,GARAGE.outline),false);assert.equal(insideOutline(48,10,GARAGE.outline),false);assert.equal(insideOutline(10,45,GARAGE.outline),false);
});
test('5 m grid follows the walls: rows A–D have 8 zones, E–H have 9, no zone in the cut-out, no slivers',()=>{
 const g=zoneGrid(GARAGE.outline,5);assert.equal(g.cols,9);assert.equal(g.rows,8);assert.equal(g.zones.length,68);
 assert.deepEqual(g.xEdges,[0,5.59,10.83,16.06,21.77,27.48,33.19,38,42.82,47.63]);assert.deepEqual(g.yEdges,[0,5.52,11.04,16.55,22.07,27.58,33.09,38.59,44.1]);
 assert.deepEqual([g.byCode.get('A1').x0,g.byCode.get('A1').x1],[5.59,10.83]);assert.equal(g.byCode.get('A8').x1,47.63);assert.equal(g.byCode.has('A9'),false);assert.equal(g.byCode.has('D9'),false);
 assert.deepEqual([g.byCode.get('E1').x0,g.byCode.get('E1').y0],[0,22.07]);assert.equal(g.byCode.has('I1'),false);
 for(const z of g.zones){assert.ok(z.x1-z.x0>=4,z.code);assert.ok(z.y1-z.y0>=4,z.code);}
 const last=g.byCode.get('H9');assert.equal(last.y1,44.1);assert.equal(last.x1,47.63);assert.equal(g.byCode.get('B3').cx,18.92);assert.equal(g.byCode.get('B3').x0,16.06);
});
test('zone of a point, edges and outside',()=>{
 const g=zoneGrid(GARAGE.outline,5);
 assert.equal(GARAGE.entrance[0],g.byCode.get('A1').x1);assert.equal(GARAGE.entrance[0],g.byCode.get('A2').x0);assert.equal(zoneAt(g,7,1),'A1');assert.equal(zoneAt(g,12,1),'A2');assert.equal(zoneAt(g,46,1),'A8');
 assert.equal(zoneAt(g,6,7),'B1');assert.equal(zoneAt(g,17,7),'B3');assert.equal(zoneAt(g,1,23),'E1');assert.equal(zoneAt(g,47.63,44.1),'H9');assert.equal(zoneAt(g,0,44.1),'H1');
 assert.equal(zoneAt(g,1,10),null);assert.equal(zoneAt(g,-1,5),null);assert.equal(zoneAt(g,NaN,5),null);
});
test('every cell size: number 1 is the west-most zone of its row (entrance in the south-west), codes unique',()=>{
 for(const cell of [3,4,5,6,8,10]){const g=zoneGrid(GARAGE.outline,cell);assert.equal(new Set(g.zones.map(z=>z.code)).size,g.zones.length,String(cell));
  for(let row=0;row<g.rows;row++){const inRow=g.zones.filter(z=>z.row===row);const first=inRow.find(z=>z.code.endsWith('1')&&/^[A-Z]+1$/.test(z.code));assert.equal(first.col,Math.min(...inRow.map(z=>z.col)),cell+'/'+row);}}
});
test('QR payload round trip, foreign codes rejected, column names past Z',()=>{
 assert.equal(zonePayload(5,'B3'),'EANSCAN:ZONA:5:B3');assert.deepEqual(parseZonePayload('EANSCAN:ZONA:5:B3'),{cell:5,code:'B3'});
 for(const bad of ['5901234123457','EANSCAN:ZONA:5:b3','EANSCAN:ZONA:5:B0','EANSCAN:ZONA::B3','xEANSCAN:ZONA:5:B3',null])assert.equal(parseZonePayload(bad),null);
 assert.equal(columnName(0),'A');assert.equal(columnName(25),'Z');assert.equal(columnName(26),'AA');
 assert.throws(()=>zoneGrid(GARAGE.outline,7));
});
test('CSV appends zone column and keeps zone-located rows',()=>{
 const text=csv([{id:'z',ean:'96385074',at:'2026-11-23T10:00:00Z',deviceId:'d',source:'camera',location:{mapId:'m',x:7.5,y:12.5,method:'zone',zone:'B3',heading:null,steps:0,anchorAt:'2026-11-23T09:59:00Z'}}]);
 const [head,row]=text.replace(/^﻿/,'').split('\r\n');assert.ok(head.endsWith('"photo_kind";"zone"'));assert.ok(row.endsWith('"B3"'));assert.ok(row.includes('"zone"'));
});
test('interior walls from the 2nd drawing are drawn and the long east wall is a grid line',()=>{
 assert.equal(GARAGE.obstacles.length,5);const g=zoneGrid(GARAGE.outline,5);assert.ok(g.xEdges.includes(33.19));assert.ok(g.yEdges.includes(22.07));
 for(const o of GARAGE.obstacles)for(const [x,y] of o)assert.ok(insideOutline(Math.min(Math.max(x,0.01),47.62),Math.min(Math.max(y,0.01),44.09),GARAGE.outline));
});
