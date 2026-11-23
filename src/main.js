import './style.css';
import {setupMap} from './map.js';
import {photoArchive,downloadBlob} from './photos.js';
import {shelfPhoto} from './shelf-photo.js';
import {createFeedback} from './feedback.js';
import { validEan, ScanGate, csv } from './core.js';
import { openStore, saveScan, allScans, deviceIdentity, getMeta, setMeta } from './store.js';
const $ = id => document.getElementById(id);
const video = $('video'), gate = new ScanGate();
let rows = [], deviceId, stream, running = false, starting = false, generation = 0, worker, pending, detector, wake, decoderFailures = 0;
const inventoryMap=setupMap(()=>rows);
const photoUrls=new Map();
let pendingCapture=null;
const feedback=createFeedback(ready=>{$('soundState').textContent=ready?'Pípnutí připravené · hlasitost upravte na telefonu':'Zvuk se nepodařilo zapnout · klepněte na Vyzkoušet pípnutí';});
function flash(kind){const camera=video.parentElement;camera.classList.remove('flash-read','flash-saved');void camera.offsetWidth;camera.classList.add('flash-'+kind);setTimeout(()=>camera.classList.remove('flash-'+kind),450);}
const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', {willReadFrequently:true});
const formatTime = new Intl.DateTimeFormat('cs', {hour:'2-digit',minute:'2-digit',second:'2-digit',day:'numeric',month:'numeric'});
function status(message, error = false) { $('feedback').textContent = message; $('feedback').className = error ? 'error' : ''; }
function render() {
  $('count').textContent = rows.length;
  $('unique').textContent = new Set(rows.map(r=>r.ean)).size;
  $('export').disabled = !rows.length;
  $('exportPhotos').disabled=!rows.length;
  const visibleIds=new Set(rows.slice(-30).map(r=>r.id));for(const [id,url] of photoUrls){if(!visibleIds.has(id)){URL.revokeObjectURL(url);photoUrls.delete(id);}}
  $('history').replaceChildren(...rows.slice(-30).reverse().map(row => {
    const li = document.createElement('li'), code = document.createElement('b'), time = document.createElement('time');
    code.textContent = row.ean; time.textContent = formatTime.format(new Date(row.at)); time.dateTime = row.at;
    const position=document.createElement('small');position.textContent=row.location?`x ${row.location.x.toFixed(1)} / y ${row.location.y.toFixed(1)} m · ${row.location.method==='manual'?'ručně':'odhad'}`:'Bez polohy';
    const info=document.createElement('div');info.append(code,position);li.append(info,time);
    if(row.photo instanceof Blob){let url=photoUrls.get(row.id);if(!url){url=URL.createObjectURL(row.photo);photoUrls.set(row.id,url);}const button=document.createElement('button');button.className='photo-thumb';button.setAttribute('aria-label','Fotka scanu '+row.ean);const img=document.createElement('img');img.src=url;img.alt='Fotka při scanu '+row.ean;button.append(img);button.onclick=()=>{$('photoView').src=url;$('photoCaption').textContent=row.ean+' · '+(row.photoKind==='shelf-delayed'?'Fotka regálu · ':'Původní fotka při scanu · ')+formatTime.format(new Date(row.photoAt||row.at));$('photoDialog').showModal();};li.append(button);}else{const missing=document.createElement('small');missing.textContent='Starší scan bez fotky';li.append(missing);} return li;
  }));
  if (!rows.length) { const li=document.createElement('li'); li.className='empty';li.textContent='Zatím žádný scan. Můžete začít.'; $('history').append(li); }
}
// A scan is held while the user moves back to frame the shelf. Confirmation follows the DB commit.
let writes = Promise.resolve();
function record(ean, source) {
  if(pendingCapture)return Promise.reject(Error('Nejdřív dokončete fotku regálu.'));
  const location=inventoryMap.snapshot(),at=new Date().toISOString();
  const job={controller:new AbortController(),phase:'photo',takeNow:null};pendingCapture=job;
  const hasCamera=video.readyState>=2&&video.videoWidth;
  if(hasCamera){feedback.signal('read');flash('read');video.parentElement.classList.add('shelf-photo');$('captureNow').hidden=false;$('manual').querySelector('button').disabled=true;}
  const photoReady=shelfPhoto({video,signal:job.controller.signal,delay:Number($('photoDelay').value)*1000,
    onReady:take=>{job.takeNow=take;},
    onCountdown:seconds=>{status(`EAN ${ean} načten · zaber celý regál · fotka za ${seconds} s`);$('cameraHint').textContent=`Oddal telefon a zaber celý regál · ${seconds} s`;$('photoCountdown').textContent=seconds;}
  });photoReady.catch(()=>{});
  const operation=writes.then(async()=>{
    const {photo,photoAt}=await photoReady;
    if(job.controller.signal.aborted)throw new DOMException('Fotka přerušena','AbortError');
    job.phase='saving';$('captureNow').hidden=true;$('photoCountdown').textContent='✓';status('Fotka regálu pořízena · ukládám…');
    const scan={id:crypto.randomUUID(),ean,at,deviceId,source,location,photo,photoAt,photoKind:'shelf-delayed'};
    await saveScan(scan);rows.push(scan);render();inventoryMap.refresh();feedback.signal('saved');flash('saved');
    gate.observe(ean,performance.now());status('✓ EAN + fotka regálu uloženy · '+ean);$('feedback').className='success';
  });
  const settled=operation.catch(error=>{
    stop();
    if(error.name==='AbortError')status('Fotka regálu přerušena. Rozpracovaný EAN nebyl uložen.',true);
    else{feedback.signal('error');status('Scan se NEULOŽIL. '+(error.message?.includes('kameru')?error.message:'Fotka nebo zápis selhaly. Zkontrolujte volné místo a zkuste to znovu.'),true);}
  }).finally(()=>{
    if(pendingCapture===job)pendingCapture=null;
    video.parentElement.classList.remove('shelf-photo');$('captureNow').hidden=true;$('photoCountdown').textContent='';$('manual').querySelector('button').disabled=false;
    if(running)$('cameraHint').textContent='Namiř EAN → pípnutí → oddal telefon a zaber regál';
  });
  writes=settled;
  return operation;
}
function accept(codes) {
  const code = codes.find(validEan);
  if (!pendingCapture && code && gate.observe(code,performance.now())) record(code,'camera').catch(()=>{});
}
function initWorker() {
  return new Promise((resolve,reject) => {
    worker = new Worker(new URL('./decoder.worker.js',import.meta.url),{type:'module'});
    const timeout=setTimeout(()=>reject(Error('Čtečku se nepodařilo načíst. Zkuste aplikaci obnovit s internetem.')),20000);
    worker.onmessage=({data})=>{
      if(data.type==='ready'){clearTimeout(timeout);resolve();return;}
      if(data.type==='error'){clearTimeout(timeout);reject(Error(data.message));pending?.reject(Error(data.message));pending=null;return;}
      pending?.resolve(data.codes);pending=null;
    };
    worker.onerror=()=>{clearTimeout(timeout);reject(Error('Čtečku se nepodařilo spustit.'));pending?.reject(Error('Chyba čtečky'));pending=null;};
    worker.postMessage({type:'init'});
  });
}
let decoderReady;
async function decode() {
  if(detector) {try {return (await detector.detect(canvas)).map(r=>r.rawValue);} catch {detector=null;}}
  return new Promise((resolve,reject)=>{pending={resolve,reject};const image=ctx.getImageData(0,0,canvas.width,canvas.height);worker.postMessage({image},[image.data.buffer]);});
}
async function loop(token) {
  while(running && token === generation) {
    const started=performance.now();
    if(!pendingCapture && video.readyState>=2 && video.videoWidth) {
      // Match the visible finder: central 84% width, 40% height, no full-frame upload.
      const box=video.parentElement.getBoundingClientRect();
      const scale=Math.max(box.width/video.videoWidth,box.height/video.videoHeight);
      const w=box.width/scale*.84, h=box.height/scale*.4;
      canvas.width=Math.min(960,Math.round(w));canvas.height=Math.round(h*canvas.width/w);
      ctx.drawImage(video,(video.videoWidth-w)/2,(video.videoHeight-h)/2,w,h,0,0,canvas.width,canvas.height);
      try { const codes=await decode(); if(running && !pendingCapture && token===generation)accept(codes);decoderFailures=0; }
      catch { if(++decoderFailures>=3){stop();status('Čtečka se zastavila. Spusťte skenování znovu.',true);break;} }
    }
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,40-(performance.now()-started))));
  }
}
async function holdScreen() {try {wake=await navigator.wakeLock?.request('screen');} catch {}}
async function start() {
  if(running || starting)return;
  starting=true; const token=++generation;
  $('start').disabled=true;status('Spouštím kameru…');
  await feedback.unlock();
  try {
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Kamera potřebuje zabezpečenou adresu HTTPS.');
    const camera=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30}}});
    if(token!==generation){camera.getTracks().forEach(t=>t.stop());return;}
    stream=camera;video.srcObject=stream;await video.play();
    await decoderReady;
    if(token!==generation)return;
    const track=stream.getVideoTracks()[0], capabilities=track.getCapabilities?.() || {};
    if(capabilities.focusMode?.includes('continuous'))await track.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});
    $('torch').hidden=!capabilities.torch;
    track.onended=()=>{if(running){stop();status('Kamera byla odpojena. Spusťte ji znovu.',true);}};
    gate.reset();running=true;decoderFailures=0;$('start').hidden=true;$('stop').hidden=false;$('cameraHint').textContent='Namiř EAN → pípnutí → oddal telefon a zaber regál';status('Skenuji · připraveno na EAN');holdScreen();loop(token);
    navigator.storage?.persist?.().catch(()=>{});
  } catch(error) {
    if(token===generation){stop();status(error.name==='NotAllowedError'?'Povolte přístup ke kameře v nastavení prohlížeče.':error.name==='NotFoundError'?'Kamera nebyla nalezena. Můžete zadat EAN ručně.':error.message,true);}
  } finally {starting=false;$('start').disabled=false;}
}
function stop() {
  const cancelled=pendingCapture?.phase==='photo';if(cancelled)pendingCapture.controller.abort();
  running=false;generation++;stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;wake?.release().catch(()=>{});wake=null;
  $('start').hidden=false;$('stop').hidden=true;$('torch').hidden=true;$('torch').setAttribute('aria-pressed','false');
  return cancelled;
}
$('start').onclick=start;
$('stop').onclick=()=>{const cancelled=stop();status(cancelled?'Fotka přerušena · rozpracovaný EAN nebyl uložen':'Pozastaveno · uložené scany zůstávají v telefonu');};
$('photoDelay').onchange=()=>setMeta('captureDelay',Number($('photoDelay').value)).catch(()=>status('Čas na fotku se nepodařilo zapamatovat. Pro tento scan použiji vybranou hodnotu.',true));
$('captureNow').onclick=()=>pendingCapture?.takeNow?.();
$('testSound').onclick=async()=>{await feedback.unlock();await feedback.signal('saved');};
$('torch').onclick=async()=>{try{const enabled=$('torch').getAttribute('aria-pressed')!=='true';await stream.getVideoTracks()[0].applyConstraints({advanced:[{torch:enabled}]});$('torch').setAttribute('aria-pressed',String(enabled));}catch{status('Svítilnu nelze zapnout.',true);}};
$('manual').onsubmit=async event=>{event.preventDefault();const value=$('ean').value.trim();if(!validEan(value)){status('Zadejte platný EAN-8 nebo EAN-13 včetně kontrolní číslice.',true);return;}try{await record(value,'manual');$('ean').value='';$('ean').focus();}catch{}};
$('closePhoto').onclick=()=>$('photoDialog').close();
$('exportPhotos').onclick=async()=>{const button=$('exportPhotos');button.disabled=true;try{await writes;const exportRows=rows.slice();const blob=await photoArchive(exportRows,(done,total)=>button.textContent=`Fotky ${done}/${total}…`);downloadBlob(blob,'ean-scany-s-fotkami-'+new Date().toISOString().slice(0,10)+'.zip');}catch{status('Export fotek se nepodařil. Scany zůstávají v telefonu.',true);}finally{button.disabled=false;button.textContent='CSV + fotky ZIP ↓';}};
$('export').onclick=async()=>{await writes;const url=URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='ean-scany-'+new Date().toISOString().slice(0,10)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);};
document.addEventListener('visibilitychange',()=>{if(document.hidden && (running||starting)){stop();status('Kamera pozastavena · pro pokračování ji spusťte');}});
window.addEventListener('pagehide',stop);
async function initialize() {
try {
  await openStore();deviceId=await deviceIdentity();rows=await allScans();render();await inventoryMap.load();const savedDelay=await getMeta('captureDelay');if([2,3,5].includes(savedDelay))$('photoDelay').value=String(savedDelay);
  decoderReady=initWorker();decoderReady.catch(()=>{});
  if('BarcodeDetector' in window) {
    try {const formats=await window.BarcodeDetector.getSupportedFormats();if(['ean_13','ean_8'].every(f=>formats.includes(f)))detector=new window.BarcodeDetector({formats:['ean_13','ean_8']});}catch{}
  }
} catch {status('Úložiště není dostupné. Scany nelze bezpečně ukládat.',true);$('start').disabled=true;$('manual').querySelector('button').disabled=true;}
}
initialize();
if(import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('offline').textContent='✓ Připraveno i bez internetu';}).catch(()=>{$('offline').textContent='Offline režim není připraven. Ponechte připojení k internetu.';});
} else {$('offline').textContent='Lokální vývojový náhled';}
