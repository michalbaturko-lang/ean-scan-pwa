import {test} from 'node:test';
import assert from 'node:assert/strict';
import {phoneHeading,angleDelta,advance,StepEstimator} from '../src/motion.js';
import {csv} from '../src/core.js';
import {photoArchive} from '../src/photos.js';
import {unzipSync,strFromU8} from 'fflate';
const motion=(z,rotation=0)=>({accelerationIncludingGravity:{x:0,y:0,z:9.81+z},acceleration:{x:0,y:0,z},rotationRate:{alpha:rotation,beta:0,gamma:0}});
test('relative heading works upright and flat, wraps through north, missing readings rejected',()=>{
 for(const beta of [0,90]){assert.ok(Math.abs(phoneHeading({alpha:0,beta,gamma:0}))<.01);assert.equal(Math.round(phoneHeading({alpha:270,beta,gamma:0})),90);}
 assert.equal(phoneHeading({alpha:null,beta:0,gamma:0}),null);
 assert.equal(angleDelta(1,359),2);assert.equal(angleDelta(359,1),-2);
 const p=advance({x:0,y:0},90,.65);assert.ok(Math.abs(p.x-.65)<1e-9);assert.ok(Math.abs(p.y)<1e-9);
});
test('steps require a pulse, release and refractory period; rotation and long sensor gaps rejected',()=>{
 const s=new StepEstimator();assert.equal(s.sample(motion(0),10),false);
 for(let t=30;t<300;t+=20)assert.equal(s.sample(motion(.1),t),false);
 assert.equal(s.sample(motion(3),300),true);assert.equal(s.sample(motion(3),320),false);
 for(let t=340;t<600;t+=20)s.sample(motion(0),t);
 assert.equal(s.sample(motion(3),600),false);
 for(let t=620;t<700;t+=20)s.sample(motion(0),t);
 assert.equal(s.sample(motion(3),700),true);
 s.reset();s.sample(motion(0),1000);assert.equal(s.sample(motion(3,150),1020),false);
 assert.equal(s.sample(motion(3),2000),false); // First sample after a gap only resets the filter.
 assert.equal(s.sample({accelerationIncludingGravity:{x:null,y:0,z:9}},2020),false);
});
test('CSV and photo archive preserve old rows, empty location, zero coordinates and exact photo link',async()=>{
 const old={id:'old',ean:'96385074',at:'2026-11-09T12:00:00Z',deviceId:'d',source:'manual'};
 const row={...old,id:'new',photo:new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'}),location:{mapId:'map',x:0,y:1.3,method:'manual',heading:0,steps:2,anchorAt:'2026-11-09T11:00:00Z'}};
 const text=csv([old,row]);assert.ok(text.includes('"map";"0";"1.3"'));assert.ok(text.includes('"fotky/new.jpg"'));
 const zip=await photoArchive([old,row]);const files=unzipSync(new Uint8Array(await zip.arrayBuffer()));assert.deepEqual(Object.keys(files),['scany.csv','fotky/new.jpg']);assert.equal(strFromU8(files['scany.csv']).replace(/^\uFEFF/,''),text.replace(/^\uFEFF/,''));assert.equal(files['fotky/new.jpg'].length,4);
});
