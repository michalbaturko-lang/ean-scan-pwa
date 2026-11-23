import {chromium} from '@playwright/test';
import bwipjs from 'bwip-js';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2});
const barcode=await bwipjs.toBuffer({bcid:'ean13',text:'5901234123457',scale:3,height:22,includetext:false,padding:16});
await context.addInitScript(({png})=>{
 window.tones=0;window.vibrations=[];window.scene='barcode';
 const create=AudioContext.prototype.createOscillator;AudioContext.prototype.createOscillator=function(){window.tones++;return create.call(this);};
 Object.defineProperty(navigator,'vibrate',{value:pattern=>{window.vibrations.push(pattern);return true;}});
 window.BarcodeDetector=undefined;
 navigator.mediaDevices.getUserMedia=async()=>{
  const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=960;const ctx=canvas.getContext('2d'),image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
  function draw(){ctx.fillStyle=window.scene==='shelf'?'#3476b8':'#ffffff';ctx.fillRect(0,0,1280,960);if(window.scene==='barcode')ctx.drawImage(image,320,365,640,230);else{ctx.strokeStyle='black';ctx.lineWidth=10;ctx.strokeRect(40,40,1200,880);ctx.font='50px sans-serif';ctx.fillStyle='white';ctx.fillText('WHOLE SHELF',400,180);}}
  draw();const timer=setInterval(draw,30);const stream=canvas.captureStream(30);stream.getTracks()[0].addEventListener('ended',()=>clearInterval(timer));return stream;
 };
},{png:barcode.toString('base64')});
const page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
const base=process.env.EAN_TEST_URL||'http://127.0.0.1:4174';
async function rows(){return page.evaluate(()=>new Promise(resolve=>{const q=indexedDB.open('ean-scan',1);q.onsuccess=()=>{const db=q.result,r=db.transaction('scans').objectStore('scans').getAll();r.onsuccess=async()=>{const result=[];for(const scan of r.result){const img=await createImageBitmap(scan.photo),c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);result.push({id:scan.id,at:scan.at,photoAt:scan.photoAt,photoKind:scan.photoKind,width:img.width,height:img.height,center:[...ctx.getImageData(img.width/2,img.height/2,1,1).data]});img.close();}db.close();resolve(result);};};}));}
try{
 await page.goto(base);await page.waitForFunction(()=>document.getElementById('mapStatus').textContent!=='Připravuji mapu…');
 assert.equal(await page.locator('#photoDelay').inputValue(),'3');
 await page.locator('#testSound').click();assert.equal(await page.evaluate(()=>window.tones),2);
 await page.locator('#start').click();await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('zaber celý regál'));
 assert.equal(await page.locator('#count').innerText(),'0');assert.equal(await page.evaluate(()=>window.tones),3);assert.equal(await page.locator('#captureNow').isVisible(),true);
 await page.evaluate(()=>window.scene='shelf');await page.waitForTimeout(150);mkdirSync('test-results',{recursive:true});await page.screenshot({path:'test-results/shelf-countdown.png'});
 await page.waitForFunction(()=>document.getElementById('count').textContent==='1');await page.waitForTimeout(100);
 const first=(await rows())[0];assert.ok(new Date(first.photoAt)-new Date(first.at)>=2800);assert.equal(first.photoKind,'shelf-delayed');assert.equal(first.width,1280);assert.equal(first.height,960);assert.ok(first.center[2]>150&&first.center[0]<100,'Photo must show the later blue shelf, not the earlier white barcode');
 assert.equal(await page.evaluate(()=>window.tones),5);assert.deepEqual(await page.evaluate(()=>window.vibrations.at(-1)),[60,50,60]);
 await page.waitForTimeout(800);assert.equal(await page.locator('#count').innerText(),'1');
 // A second EAN read must be held without saving if paused before the shelf shot.
 await page.evaluate(()=>window.scene='barcode');await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('zaber celý regál'));
 await page.locator('#stop').click();await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('nebyl uložen'));await page.waitForTimeout(3200);assert.equal((await rows()).length,1);assert.equal(await page.evaluate(()=>window.tones),6);
 // Optional early shutter keeps the association and cannot create a second scan.
 await page.locator('#start').click();await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('zaber celý regál'));
 await page.evaluate(()=>window.scene='shelf');await page.waitForTimeout(100);await page.locator('#captureNow').click();await page.waitForFunction(()=>document.getElementById('count').textContent==='2');assert.equal((await rows()).length,2);
 assert.deepEqual(errors,[]);console.log('PASS: audible tone scheduling + vibration patterns; immediate read signal before save; default 3s automatic full-frame shelf shot captures later scene; double confirmation only after commit; decode paused during photo; cancelled countdown saves nothing; early shutter optional.');
}catch(e){console.log('DIAGNOSTICS',errors,await page.locator('#feedback').innerText().catch(()=>''));throw e;}finally{await browser.close();}
