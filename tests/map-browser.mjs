import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {unzipSync,strFromU8} from 'fflate';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2});
await context.addInitScript(()=>{
 DeviceMotionEvent.requestPermission=async()=> 'granted';DeviceOrientationEvent.requestPermission=async()=> 'granted';
 setInterval(()=>{window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:window.sensorAlpha||0,beta:90,gamma:0}));window.dispatchEvent(new DeviceMotionEvent('devicemotion',{acceleration:{x:0,y:0,z:0},accelerationIncludingGravity:{x:0,y:0,z:9.81},rotationRate:{alpha:0,beta:0,gamma:0},interval:150}));},150);
 navigator.mediaDevices.getUserMedia=async()=>{
  const c=document.createElement('canvas');c.width=800;c.height=600;const ctx=c.getContext('2d');ctx.fillStyle='#e6b45d';ctx.fillRect(0,0,800,600);ctx.fillStyle='#102d29';ctx.font='50px sans-serif';ctx.fillText('Warehouse photo',70,300);
  const stream=c.captureStream(10);const timer=setInterval(()=>{ctx.fillRect(0,0,1,1)},100);stream.getVideoTracks()[0].addEventListener('ended',()=>clearInterval(timer));return stream;
 };
});
const page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
const base=process.env.EAN_TEST_URL||'http://127.0.0.1:4174';
async function sensors(alpha=0,z=0){await page.evaluate(({alpha,z})=>{
 window.sensorAlpha=alpha;window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha,beta:90,gamma:0}));
 window.dispatchEvent(new DeviceMotionEvent('devicemotion',{acceleration:{x:0,y:0,z},accelerationIncludingGravity:{x:0,y:0,z:9.81+z},rotationRate:{alpha:0,beta:0,gamma:0},interval:20}));
},{alpha,z});}
async function saved(){return page.evaluate(()=>new Promise(resolve=>{const q=indexedDB.open('ean-scan',1);q.onsuccess=()=>{const db=q.result,req=db.transaction('scans').objectStore('scans').getAll();req.onsuccess=()=>{resolve(req.result.map(r=>({...r,photo:r.photo?{size:r.photo.size,type:r.photo.type}:null})));db.close();};};}));}
async function submit(ean='96385074'){await page.locator('#ean').fill(ean);await page.locator('#manual button').click();}
try{
 await page.goto(base);await page.waitForFunction(()=>document.getElementById('mapStatus').textContent.includes('Experiment'));
 // A legacy row must survive with no invented photograph or location.
 await page.evaluate(()=>new Promise(resolve=>{const q=indexedDB.open('ean-scan',1);q.onsuccess=()=>{const db=q.result,tx=db.transaction('scans','readwrite');tx.objectStore('scans').add({id:'legacy',ean:'0036000291452',at:'2026-11-08T10:00:00Z',deviceId:'legacy-device',source:'manual'});tx.oncomplete=()=>{db.close();resolve();};};}));
 await page.reload();await page.waitForFunction(()=>document.getElementById('count').textContent==='1');
 await page.locator('#manual').locator('..').locator('summary').click();await submit();await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('NEULOŽIL'));assert.equal((await saved()).length,1);
 await page.locator('#start').click();await page.waitForFunction(()=>!document.getElementById('stop').hidden);
 await page.locator('#enableMotion').click();await sensors();await page.locator('#calibrateDirection').click();await sensors();await page.waitForTimeout(30);await sensors(0,3);
 assert.match(await page.locator('#mapPosition').innerText(),/1 kroků/);
 await page.waitForTimeout(50);await sensors(0,0);await page.waitForTimeout(50);await sensors(0,0);await page.waitForTimeout(50);await sensors(0,0);
 await page.waitForTimeout(400);await sensors(270,3);
 await submit();await page.waitForFunction(()=>document.getElementById('count').textContent==='2');
 const first=(await saved()).find(r=>r.id!=='legacy');assert.equal(first.location.method,'step-estimate');assert.ok(first.location.x>.6&&first.location.y>.6);assert.ok(first.photo.size>1000);assert.equal(first.photo.type,'image/jpeg');
 await page.locator('.photo-thumb').first().click();assert.equal(await page.locator('#photoDialog').evaluate(d=>d.open),true);await page.locator('#closePhoto').click();
 await page.locator('#pauseMotion').click();await submit();await page.waitForFunction(()=>document.getElementById('count').textContent==='3');assert.equal((await saved()).filter(r=>r.id!=='legacy'&&r.location===null).length,1);
 await page.locator('#correctPosition').click();const box=await page.locator('#warehouseMap').boundingBox();await page.mouse.click(box.x+box.width*.7,box.y+box.height*.4);
 await submit();await page.waitForFunction(()=>document.getElementById('count').textContent==='4');const manual=(await saved()).find(r=>r.location?.method==='manual');assert.ok(manual);assert.notEqual(manual.location.x,first.location.x);
 await page.waitForTimeout(400);const download=page.waitForEvent('download');await page.locator('#exportPhotos').click();const file=await download;mkdirSync('test-results',{recursive:true});await file.saveAs('test-results/photos.zip');
 const archive=unzipSync(new Uint8Array(readFileSync('test-results/photos.zip')));assert.equal(Object.keys(archive).filter(k=>k.startsWith('fotky/')).length,3);assert.ok(strFromU8(archive['scany.csv']).includes('step-estimate'));
 const dataBefore=await saved();await page.reload();await page.waitForFunction(()=>document.getElementById('count').textContent==='4');assert.deepEqual(await saved(),dataBefore);assert.match(await page.locator('#mapStatus').innerText(),/Mapa obnovena/);
 await page.locator('#mapFilter').fill('0036000291452');assert.match(await page.locator('#mapCount').innerText(),/^0 scanů/);await page.locator('#mapFilter').fill('96385074');assert.match(await page.locator('#mapCount').innerText(),/^2 scanů/);
 await page.locator('#mapPanel').scrollIntoViewIfNeeded();await page.screenshot({path:'test-results/map-mobile.png',fullPage:true});
 await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);await context.setOffline(true);await page.reload();await page.waitForFunction(()=>document.getElementById('count').textContent==='4');assert.deepEqual(await saved(),dataBefore);
 // Permission denial still permits explicit manual positions and cannot fabricate tracking.
 await page.evaluate(()=>{DeviceMotionEvent.requestPermission=async()=> 'denied';});await page.locator('#enableMotion').click();assert.match(await page.locator('#mapStatus').innerText(),/nejsou povolené/);assert.equal(await page.locator('#calibrateDirection').isDisabled(),true);
 assert.deepEqual(errors,[]);console.log('PASS: legacy data retained; photo mandatory; sensor permissions + calibration; steps and turn place scan; auto JPEG saved + preview; pause omits location; manual correction affects only new scans; ZIP photos match CSV; map + photos survive reload/offline; EAN filter; denied sensors fall back to manual.');
}catch(e){console.log('DIAGNOSTICS',errors,await page.locator('#mapStatus').innerText().catch(()=>''),await page.locator('#feedback').innerText().catch(()=>''));throw e;}finally{await browser.close();}
