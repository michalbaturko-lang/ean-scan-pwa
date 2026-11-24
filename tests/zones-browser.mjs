import {chromium} from '@playwright/test';
import bwipjs from 'bwip-js';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
// End to end: QR images are cut from the generated print page, then shown to the simulated camera.
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const base=process.env.EAN_TEST_URL||'http://127.0.0.1:4173';
mkdirSync('test-results',{recursive:true});
const errors=[];
try{
 const printing=await browser.newPage({viewport:{width:800,height:1100}});printing.on('pageerror',e=>errors.push(e.message));
 await printing.goto(base+'/zony.html?bunka=5');await printing.waitForFunction(()=>document.getElementById('state').textContent.includes('Připraveno'));
 assert.match(await printing.locator('#state').innerText(),/listy zón \(68\)/);assert.equal(await printing.locator('.sheet').count(),69);
 await printing.screenshot({path:'test-results/zony-print.png',fullPage:false});
 await printing.goto(base+'/zony.html?bunka=5&zony=B3,C5,X99');await printing.waitForFunction(()=>document.getElementById('state').textContent.includes('Připraveno'));
 assert.match(await printing.locator('#state').innerText(),/listy zón \(2\).*X99/);
 const qr={};for(const [i,code] of ['B3','C5'].entries()){assert.equal(await printing.locator('.zone .code').nth(i).innerText(),code);qr[code]=(await printing.locator('.zone .qr').nth(i).screenshot()).toString('base64');}
 await printing.emulateMedia({media:'print'});await printing.pdf({path:'test-results/zony.pdf',format:'A4',printBackground:true});await printing.close();
 qr.wrong=(await bwipjs.toBuffer({bcid:'qrcode',text:'EANSCAN:ZONA:8:B3',scale:6,padding:10})).toString('base64');
 qr.finder=(await bwipjs.toBuffer({bcid:'qrcode',text:'http://192.168.0.9:8443/regaly.html?height=180&tisk=qr',scale:6,padding:10})).toString('base64');
 qr.ean=(await bwipjs.toBuffer({bcid:'ean13',text:'5901234123457',scale:3,height:22,includetext:false,padding:16})).toString('base64');
 const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2});
 await context.addInitScript(images=>{
  window.BarcodeDetector=undefined;window.scene='blank';
  navigator.mediaDevices.getUserMedia=async()=>{
   const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=960;const ctx=canvas.getContext('2d');const loaded={};
   for(const [k,v] of Object.entries(images)){const img=new Image();img.src='data:image/png;base64,'+v;await img.decode();loaded[k]=img;}
   const draw=()=>{ctx.fillStyle=window.scene==='shelf'?'#3476b8':'#ffffff';ctx.fillRect(0,0,1280,960);const img=loaded[window.scene];if(!img)return;
    if(window.scene==='ean')ctx.drawImage(img,320,365,640,230);else ctx.drawImage(img,470,310,340,340);};
   draw();const timer=setInterval(draw,30);const stream=canvas.captureStream(30);stream.getTracks()[0].addEventListener('ended',()=>clearInterval(timer));return stream;
  };
 },qr);
 const page=await context.newPage();globalThis.testPage=page;page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
 const rows=()=>page.evaluate(()=>new Promise(resolve=>{const q=indexedDB.open('ean-scan',1);q.onsuccess=()=>{const db=q.result,r=db.transaction('scans').objectStore('scans').getAll();r.onsuccess=()=>{resolve(r.result.map(x=>({ean:x.ean,location:x.location,photo:!!x.photo})));db.close();};};}));
 const scene=name=>page.evaluate(n=>{window.scene=n;},name);
 async function scanBox(count){await scene('ean');await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('zaber celý regál'));await scene('shelf');await page.locator('#captureNow').click();await page.waitForFunction(n=>document.getElementById('count').textContent===String(n),count);}
 await page.goto(base);await page.waitForFunction(()=>document.getElementById('mapStatus').textContent!=='Připravuji mapu…');
 assert.equal(await page.locator('#zoneBadge').getAttribute('data-kind'),'none');
 await page.locator('#start').click();await page.waitForFunction(()=>!document.getElementById('stop').hidden);
 await scene('B3');await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('Zóna B3 nastavena'));
 assert.match(await page.locator('#zoneBadge').innerText(),/^Zóna B3/);assert.equal(await page.locator('#count').innerText(),'0');
 await scanBox(1);
 await scene('wrong');await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('mřížku 8 m'));assert.match(await page.locator('#zoneBadge').innerText(),/^Zóna B3/);
 await scene('C5');await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('Zóna C5 nastavena'));
 await scanBox(2);
 const saved=await rows();assert.deepEqual(saved.map(r=>[r.ean,r.location.method,r.location.zone]).sort(),[['5901234123457','zone','B3'],['5901234123457','zone','C5']]);
 const b3=saved.find(r=>r.location.zone==='B3');assert.equal(b3.location.x,18.92);assert.equal(b3.location.y,8.28);assert.ok(saved.every(r=>r.photo));
 assert.match(await page.locator('.history li').first().innerText(),/Zóna C5/);
 await page.locator('#mapFilter').fill('5901234123457');const found=await page.locator('#mapResults').innerText();
 assert.match(found,/2 místa/);assert.match(found,/zóna C5: 1×/);assert.match(found,/zóna B3: 1×/);assert.ok(found.indexOf('C5')<found.indexOf('B3'),'newest place first');
 assert.equal(await page.locator('#warehouseMap .map-marker').count(),2);
 await page.locator('#stop').click();
 const download=page.waitForEvent('download');await page.locator('#export').click();const csv=readFileSync(await (await download).path(),'utf8');
 assert.ok(csv.split('\r\n')[0].endsWith('"zone"'));assert.ok(csv.includes('"C5"'));assert.ok(csv.includes('"zone";'));
 await page.locator('#mapPanel').scrollIntoViewIfNeeded();await page.screenshot({path:'test-results/zones-mobile.png',fullPage:true});
 await page.reload();await page.waitForFunction(()=>document.getElementById('count').textContent==='2');
 assert.equal(await page.locator('#zoneBadge').getAttribute('data-kind'),'none','zone must be confirmed again after reload');
 await page.locator('#start').click();await page.waitForFunction(()=>!document.getElementById('stop').hidden);
 await scene('finder');await page.locator('#finderPanel').waitFor({state:'visible'});
 const src=await page.locator('#finderFrame').getAttribute('src');assert.equal(src,'./regaly.html?height=180&vlozeno=1','finder opens in-app on this server, printed filter kept');
 const ff=await (await page.$('#finderFrame')).contentFrame();await ff.waitForFunction(()=>document.getElementById('count').textContent.startsWith('Nalezeno'));
 assert.deepEqual(errors,[]);console.log('PASS: finder QR opens Najdi regál; print page 68 zones + overview, unknown zones reported, A4 PDF; printed QR sets zone; EAN scans carry zone + centre; wrong grid rejected; same EAN in two zones listed newest first; map markers per zone; CSV zone column; zone not trusted after reload.');
}catch(e){console.log('DIAGNOSTICS',errors,await globalThis.testPage?.locator('#feedback').innerText().catch(()=>''),await globalThis.testPage?.locator('#zoneBadge').innerText().catch(()=>''));throw e;}finally{await browser.close();}
