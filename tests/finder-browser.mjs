import {chromium} from '@playwright/test';
import bwipjs from 'bwip-js';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {startShareServer} from './share-server.mjs';
// Whole warehouse flow on a simulated phone camera, twice: with normal storage and with storage that opens only after
// 6 s (as seen on an iPhone). Zone tag → box EAN (an EAN printed on the box, not the e-shop one) → second zone and box →
// the "Najdi regál" QR in the scanner → the finder lists both products with their zones and highlights them on the map.
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
// Own server with an empty shipped snapshot, so only this test's scans are listed.
const site=process.env.EAN_TEST_URL?null:await startShareServer({port:4188});
const base=process.env.EAN_TEST_URL||site.url;
mkdirSync('test-results',{recursive:true});
const errors=[];
const png=async(bcid,text,extra={})=>(await bwipjs.toBuffer({bcid,text,scale:bcid==='qrcode'?6:3,padding:12,...extra})).toString('base64');
const images={
 B1:await png('qrcode','EANSCAN:ZONA:5:B1'), D1:await png('qrcode','EANSCAN:ZONA:5:D1'),
 blue:await png('ean13','8594231412920',{height:22}),        // 18090405875BLUE, box EAN (not the e-shop GTIN)
 robust:await png('ean13','8594231412623',{height:22}),      // 2001005051000BLACKROBUST, box EAN
 finder:await png('qrcode','http://192.168.0.9:8443/regaly.html?tisk=qr'),
};
async function run(label,slowStorageMs){
 const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2});
 await context.addInitScript(([imgs,delay])=>{
  window.BarcodeDetector=undefined;window.scene='blank';
  if(delay&&location.pathname.endsWith('index.html')||delay&&location.pathname.endsWith('/')){
   // Storage that answers late: the first open of the app's database succeeds only after `delay` ms.
   const open=indexedDB.open.bind(indexedDB);
   indexedDB.open=(...args)=>{const real=open(...args);return {
    set onupgradeneeded(f){real.onupgradeneeded=f;},set onerror(f){real.onerror=f;},
    set onsuccess(f){real.onsuccess=e=>setTimeout(()=>f(e),delay);},get result(){return real.result;},get error(){return real.error;}};};
  }
  navigator.mediaDevices.getUserMedia=async()=>{
   const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=960;const ctx=canvas.getContext('2d');const loaded={};
   for(const [k,v] of Object.entries(imgs)){const img=new Image();img.src='data:image/png;base64,'+v;await img.decode();loaded[k]=img;}
   const draw=()=>{ctx.fillStyle=window.scene==='shelf'?'#3476b8':'#ffffff';ctx.fillRect(0,0,1280,960);const img=loaded[window.scene];if(!img)return;
    if(img.width>img.height*1.5)ctx.drawImage(img,320,365,640,230);else ctx.drawImage(img,470,310,340,340);};
   draw();const timer=setInterval(draw,30);const stream=canvas.captureStream(30);stream.getTracks()[0].addEventListener('ended',()=>clearInterval(timer));return stream;
  };
 },[images,slowStorageMs]);
 const page=await context.newPage();globalThis.testPage=page;page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(label+': '+e.message));
 const scene=name=>page.evaluate(n=>{window.scene=n;},name);
 const feedback=text=>page.waitForFunction(t=>document.getElementById('feedback').textContent.includes(t),text);
 async function box(name,count){await scene(name);await feedback('zaber celý regál');await scene('shelf');await page.locator('#captureNow').click();await page.waitForFunction(n=>document.getElementById('count').textContent===String(n),count);await scene('blank');}
 await page.goto(base+'/index.html');
 await page.locator('#start').click();await page.waitForFunction(()=>!document.getElementById('stop').hidden);
 await scene('B1');await feedback('Zóna B1 nastavena');await scene('blank');
 if(slowStorageMs)assert.equal(await page.evaluate(()=>document.getElementById('count').textContent),'0','zone set before storage answered');
 await page.waitForFunction(()=>document.getElementById('start').disabled===false||!document.getElementById('stop').hidden);
 await box('blue',1);
 await scene('D1');await feedback('Zóna D1 nastavena');await scene('blank');
 await box('robust',2);
 // The finder QR opens "Najdi regál" as a panel inside the scanner page (same storage, no navigation away).
 await scene('finder');await page.locator('#finderPanel').waitFor({state:'visible'});await scene('blank');assert.match(page.url(),/index\.html$/);
 const frame=async()=>{const f=await (await page.$('#finderFrame')).contentFrame();await f.waitForFunction(()=>document.getElementById('dataInfo')?.textContent.length>0);return f;};
 let f=await frame();
 await f.waitForFunction(()=>/polohu má 2\./.test(document.getElementById('dataInfo').textContent));
 assert.equal(await f.locator('#finder>header').isVisible(),false,'embedded finder has no own header');
 const both=(await f.locator('.results .item').nth(0).innerText())+'\n'+(await f.locator('.results .item').nth(1).innerText());
 assert.match(both,/modrý[\s\S]*\nB1/);assert.match(both,/2000x1000x500 mm robustní lakovaný[\s\S]*\nD1/);
 assert.equal(await f.locator('#plan rect[fill="#f2c14e"]').count(),2,'no filter: both occupied zones highlighted');
 assert.match(await f.locator('#selection').innerText(),/B1, D1/);
 await f.locator('#q').fill('modry');await f.locator('.results .item').first().click();
 assert.match(await f.locator('#selection').innerText(),/modrý: zóna B1/);
 assert.equal(await f.locator('#plan rect[fill="#f2c14e"]').count(),1);
 await f.locator('#q').fill('');await f.locator('#width').selectOption('100');await f.locator('#depth').selectOption('50');
 assert.match(await f.locator('#selection').innerText(),/zónách: D1/);
 assert.equal(await f.evaluate(()=>document.documentElement.scrollWidth),390,'no horizontal scroll');
 await page.screenshot({path:`test-results/finder-${label}.png`});
 // Back to scanning: the scans are still there; a new scan appears in the finder at the next opening.
 await page.locator('#closeFinder').click();assert.equal(await page.locator('#finderPanel').isHidden(),true);
 assert.equal(await page.locator('#count').innerText(),'2');
 await page.locator('#start').click();await page.waitForFunction(()=>!document.getElementById('stop').hidden);
 await scene('B1');await feedback('Zóna B1 nastavena');await scene('blank');await box('robust',3);await page.locator('#stop').click();
 await page.locator('#openFinder').click();f=await frame();
 await f.waitForFunction(()=>/polohu má 2\./.test(document.getElementById('dataInfo').textContent));
 await f.locator('#q').fill('robustni lakovany 2000');
 await f.waitForFunction(()=>/D1/.test(document.querySelector('.results .item')?.innerText||'')&&/B1/.test(document.querySelector('.results .item')?.innerText||''));
 await page.locator('#closeFinder').click();
 await page.reload();await page.waitForFunction(()=>document.getElementById('count').textContent==='3');
 // The standalone page (phone camera QR) still works on its own.
 await page.goto(base+'/regaly.html');await page.waitForFunction(()=>/polohu má 2\./.test(document.getElementById('dataInfo').textContent));
 assert.equal(await page.locator('#finder>header').isVisible(),true);
 await context.close();
}
try{
 await run('normal',0);
 await run('slow-storage',6000);
 assert.deepEqual(errors,[]);
 console.log('PASS: zone tag + box EAN (twice) → Najdi regál QR opens the in-app panel → both products listed with zones B1/D1, map highlights, filter by name and size; same with storage answering after 6 s (fallback map, zones kept); back to scanning keeps scans, a new scan shows at the next opening, survives reload; standalone page still works.');
}catch(e){console.log('DIAGNOSTICS',errors,await globalThis.testPage?.locator('#feedback').innerText().catch(()=>''),await globalThis.testPage?.locator('#mapStatus').innerText().catch(()=>''),await globalThis.testPage?.locator('#dataInfo').innerText().catch(()=>''));throw e;}finally{await browser.close();await site?.close();}
