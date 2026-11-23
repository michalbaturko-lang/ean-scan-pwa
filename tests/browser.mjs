import {chromium} from '@playwright/test';
import bwipjs from 'bwip-js';
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2});
const page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>console.log('REQUEST FAILED',r.url(),r.failure()));page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});
const barcode=await bwipjs.toBuffer({bcid:'ean13',text:'5901234123457',scale:3,height:22,includetext:false,padding:16});
await page.addInitScript(({png})=>{
 Object.defineProperty(window,'BarcodeDetector',{value:undefined}); // Exercise WASM fallback used on Safari.
 navigator.mediaDevices.getUserMedia=async()=>{
  const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=960;
  const ctx=canvas.getContext('2d'),image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
  window.testLabelVisible ??= true;
  const draw=()=>{ctx.fillStyle='white';ctx.fillRect(0,0,1280,960);if(window.testLabelVisible)ctx.drawImage(image,320,365,640,230);};
  draw();const timer=setInterval(draw,35);const stream=canvas.captureStream(30);stream.getTracks()[0].addEventListener('ended',()=>clearInterval(timer));return stream;
 };
},{png:barcode.toString('base64')});
try {
 await page.goto(process.env.EAN_TEST_URL || 'http://127.0.0.1:4173');
 await page.waitForFunction(()=>document.getElementById('offline').textContent.includes('Připraveno'));
 await page.locator('#start').click();
 await page.waitForFunction(()=>document.getElementById('count').textContent==='1',{},{timeout:20000});
 await page.waitForTimeout(1100);assert.equal(await page.locator('#count').innerText(),'1');
 await page.evaluate(()=>window.testLabelVisible=false);await page.waitForTimeout(900);
 await page.evaluate(()=>window.testLabelVisible=true);await page.waitForFunction(()=>document.getElementById('count').textContent==='2');
 await page.locator('#stop').click();
 await page.evaluate(()=>window.testLabelVisible=false);await page.locator('#start').click();await page.waitForFunction(()=>!document.getElementById('stop').hidden);
 await page.locator('#manual').locator('..').locator('summary').click();await page.locator('#ean').fill('96385075');await page.locator('#manual button').click();
 assert.match(await page.locator('#feedback').innerText(),/platný EAN/);assert.equal(await page.locator('#count').innerText(),'2');
 await page.locator('#ean').fill('96385074');await page.locator('#manual button').click();await page.waitForFunction(()=>document.getElementById('count').textContent==='3');
 const download=page.waitForEvent('download');await page.locator('#export').click();const file=await download;mkdirSync('test-results',{recursive:true});await file.saveAs('test-results/export.csv');
 await page.reload();await page.waitForFunction(()=>document.getElementById('count').textContent==='3');
 await page.screenshot({path:'test-results/mobile.png',fullPage:true});
 await context.setOffline(true);await page.reload();await page.waitForFunction(()=>document.getElementById('count').textContent==='3');
 await page.locator('#start').click();await page.waitForFunction(()=>document.getElementById('count').textContent==='4');await page.evaluate(()=>window.testLabelVisible=false);
 // Simulate a storage transaction failure: no success or new row may be shown.
 await page.evaluate(()=>{IDBObjectStore.prototype.add=function(){throw new DOMException('Test disk full','QuotaExceededError');};});
 await page.locator('#manual').locator('..').locator('summary').click();await page.locator('#ean').fill('96385074');await page.locator('#manual button').click();await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('NEULOŽIL'));
 assert.equal(await page.locator('#count').innerText(),'4');
 assert.deepEqual(errors,[]);
 console.log('PASS: WASM camera EAN decode; stationary-label suppression; repeat after removal; invalid EAN rejected; manual save; CSV; reload persistence; offline reload + camera decode; failed storage never confirmed; 390px screenshot.');
} catch(e) {console.log('DIAGNOSTICS', errors, await page.locator('body').innerText().catch(()=>''),await page.evaluate(async()=>({controlled:!!navigator.serviceWorker.controller,caches:await caches.keys(),keys:await Promise.all((await caches.keys()).map(async k=>(await(await caches.open(k)).keys()).map(r=>r.url)))})).catch(()=>({})));throw e;} finally {await browser.close();}
