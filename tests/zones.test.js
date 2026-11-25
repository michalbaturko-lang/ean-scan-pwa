import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GARAGE,zoneGrid,gridLines,zoneAt,zonePayload,parseZonePayload,columnName,insideOutline} from '../src/zones.js';
import {csv} from '../src/core.js';
test('garage outline from the DXF drawing: south-west cut-out is outside',()=>{
 assert.ok(insideOutline(46,1,GARAGE.outline));assert.ok(insideOutline(1,43,GARAGE.outline));assert.ok(insideOutline(6,1,GARAGE.outline));
 assert.equal(insideOutline(3,10,GARAGE.outline),false);assert.equal(insideOutline(48,10,GARAGE.outline),false);assert.equal(insideOutline(10,45,GARAGE.outline),false);
});
test('areas A–D (25. 11. 2026): one aligned grid for the whole warehouse, renumbered as a snake along the columns, west to east',()=>{
 const g=zoneGrid(GARAGE.outline,5),count=n=>g.zones.filter(z=>z.region===n).length,lines=gridLines(5);
 assert.deepEqual(GARAGE.regions.map(r=>r.name),['A','B','C','D']);
 assert.deepEqual(lines.x,[0,5.59,10.83,16.06,21.78,27.51,33.23,38.03,42.83,47.63]);assert.deepEqual(lines.y,[0,5.15,10.3,15.45,20.6,25.3,30,34.7,39.4,44.1]);
 assert.deepEqual(['A','B','C','D'].map(count),[15,20,27,15]);assert.equal(g.zones.length,77);
 // Aligned: every cell edge is a global grid line, except the cut-out edge 22.07 m under the west column of A.
 for(const z of g.zones){for(const v of [z.x0,z.x1])assert.ok(lines.x.includes(v),z.code+' x '+v);for(const v of [z.y0,z.y1])assert.ok(lines.y.includes(v)||v===22.07,z.code+' y '+v);}
 const at=c=>{const z=g.byCode.get(c);return [z.x0,z.y0,z.x1,z.y1];};
 assert.deepEqual(at('A1'),[0,22.07,5.59,25.3]);assert.deepEqual(at('A5'),[0,39.4,5.59,44.1]);assert.deepEqual(at('A6'),[5.59,39.4,10.83,44.1]);
 assert.deepEqual(at('A10'),[5.59,20.6,10.83,25.3]);assert.deepEqual(at('A11'),[10.83,20.6,16.06,25.3]);assert.deepEqual(at('A15'),[10.83,39.4,16.06,44.1]);
 // B: plain snake west to east (user's drawing): B1–B4 up, B5–B8 down, B9–B12 up, B13–B16 down, B17–B20 up.
 assert.deepEqual(at('B1'),[5.59,0,10.83,5.15]);assert.deepEqual(at('B4'),[5.59,15.45,10.83,20.6]);assert.deepEqual(at('B5'),[10.83,15.45,16.06,20.6]);assert.deepEqual(at('B8'),[10.83,0,16.06,5.15]);
 assert.deepEqual(at('B9'),[16.06,0,21.78,5.15]);assert.deepEqual(at('B12'),[16.06,15.45,21.78,20.6]);assert.deepEqual(at('B13'),[21.78,15.45,27.51,20.6]);assert.deepEqual(at('B16'),[21.78,0,27.51,5.15]);assert.deepEqual(at('B17'),[27.51,0,33.23,5.15]);assert.deepEqual(at('B20'),[27.51,15.45,33.23,20.6]);for(const z of g.zones.filter(q=>q.region==='B'))assert.ok(z.y1<=20.6,z.code);
 assert.equal(GARAGE.entrance[0],g.byCode.get('B1').x1);assert.equal(GARAGE.entrance[0],g.byCode.get('B8').x0);
 assert.deepEqual(at('C1'),[33.23,0,38.03,5.15]);assert.deepEqual(at('C9'),[33.23,39.4,38.03,44.1]);assert.deepEqual(at('C10'),[38.03,39.4,42.83,44.1]);assert.deepEqual(at('C18'),[38.03,0,42.83,5.15]);assert.deepEqual(at('C19'),[42.83,0,47.63,5.15]);assert.deepEqual(at('C27'),[42.83,39.4,47.63,44.1]);
 assert.deepEqual(at('D1'),[16.06,20.6,21.78,25.3]);assert.deepEqual(at('D5'),[16.06,39.4,21.78,44.1]);assert.deepEqual(at('D6'),[21.78,39.4,27.51,44.1]);assert.deepEqual(at('D10'),[21.78,20.6,27.51,25.3]);assert.deepEqual(at('D11'),[27.51,20.6,33.23,25.3]);assert.deepEqual(at('D15'),[27.51,39.4,33.23,44.1]);
 for(const z of g.zones){assert.ok(z.x1-z.x0>=3,z.code);assert.ok(z.y1-z.y0>=3,z.code);assert.ok(insideOutline(z.cx,z.cy,GARAGE.outline),z.code);for(const r of GARAGE.regions)assert.equal(insideOutline(z.cx,z.cy,r.polygon),r.name===z.region,z.code+r.name);}
 const area=g.zones.reduce((sum,z)=>sum+(z.x1-z.x0)*(z.y1-z.y0),0);assert.ok(Math.abs(area-(47.63*44.1-5.59*22.07))<0.5,String(area));
});
test('zone of a point, edges and outside',()=>{
 const g=zoneGrid(GARAGE.outline,5);
 assert.equal(zoneAt(g,7,1),'B1');assert.equal(zoneAt(g,12,1),'B8');assert.equal(zoneAt(g,1,23),'A1');assert.equal(zoneAt(g,20,1),'B9');
 assert.equal(zoneAt(g,46,1),'C19');assert.equal(zoneAt(g,20,43),'D5');assert.equal(zoneAt(g,47.63,44.1),'C27');assert.equal(zoneAt(g,40,40),'C10');assert.equal(zoneAt(g,8,30),'A8');assert.equal(zoneAt(g,24,22),'D10');
 assert.equal(zoneAt(g,1,10),null);assert.equal(zoneAt(g,-1,5),null);assert.equal(zoneAt(g,NaN,5),null);
});
test('every cell size: codes unique, 1 is the bottom cell of the west-most column of each area, numbers consecutive',()=>{
 for(const cell of [3,4,5,6,8,10]){const g=zoneGrid(GARAGE.outline,cell);assert.equal(new Set(g.zones.map(z=>z.code)).size,g.zones.length,String(cell));
  for(const r of GARAGE.regions){const zs=g.zones.filter(z=>z.region===r.name),first=zs[0];
   assert.equal(first.code,r.name+'1');assert.equal(first.x0,Math.min(...zs.map(z=>z.x0)),cell+r.name);assert.equal(first.y0,Math.min(...zs.filter(z=>z.x0===first.x0).map(z=>z.y0)),cell+r.name);
   zs.forEach((z,i)=>assert.equal(z.code,r.name+(i+1)));}}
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
test('interior walls from the 2nd drawing lie on area borders, no cell is cut by a wall',()=>{
 assert.equal(GARAGE.obstacles.length,5);const g=zoneGrid(GARAGE.outline,5);
 for(const z of g.zones)for(const o of GARAGE.obstacles){const xs=o.map(p=>p[0]),ys=o.map(p=>p[1]),ox=Math.min(z.x1,Math.max(...xs))-Math.max(z.x0,Math.min(...xs)),oy=Math.min(z.y1,Math.max(...ys))-Math.max(z.y0,Math.min(...ys));assert.ok(ox<=0.65||oy<=0.65,z.code);}
 for(const o of GARAGE.obstacles)for(const [x,y] of o)assert.ok(insideOutline(Math.min(Math.max(x,0.01),47.62),Math.min(Math.max(y,0.01),44.09),GARAGE.outline));
});
