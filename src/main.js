import './style.css';
import {setupMap} from './map.js';
import {push as pushShared, getCode, setCode, addProducts} from './share.js';
import {readTable, planImport} from './importer.js';
import {photoArchive,downloadBlob} from './photos.js';
import {shelfPhoto} from './shelf-photo.js';
import {createFeedback} from './feedback.js';
import { validEan, ScanGate, csv } from './core.js';
import {parseZonePayload} from './zones.js';
import { openStore, saveScan, saveScans, allScans, deviceIdentity, getMeta, setMeta } from './store.js';
const $ = id => document.getElementById(id);
const video = $('video'), gate = new ScanGate();
let rows = [], deviceId, stream, running = false, starting = false, generation = 0, worker, pending, detector, wake, decoderFailures = 0;
const inventoryMap=setupMap(()=>rows);
const photoUrls=new Map();
let pendingCapture=null;
const feedback=createFeedback(ready=>{$('soundState').textContent=ready?'Pípnutí připravené · hlasitost upravte na telefonu':'Zvuk se nepodařilo zapnout · klepněte na Vyzkoušet pípnutí';});
function flash(kind){const camera=video.parentElement;camera.classList.remove('flash-read','flash-saved','flash-zone');void camera.offsetWidth;camera.classList.add('flash-'+kind);setTimeout(()=>camera.classList.remove('flash-'+kind),450);}
const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', {willReadFrequently:true});
const formatTime = new Intl.DateTimeFormat('cs', {hour:'2-digit',minute:'2-digit',second:'2-digit',day:'numeric',month:'numeric'});
function status(message, error = false) { $('feedback').textContent = message; $('feedback').className = error ? 'error' : ''; }
function placeText(location){
  if(!location)return 'Bez polohy';
  if(location.method==='zone')return 'Zóna '+location.zone;
  const zone=location.zone?'Zóna '+location.zone+' · ':'';
  return zone+`x ${location.x.toFixed(1)} / y ${location.y.toFixed(1)} m · ${location.method==='manual'?'ručně':'odhad z kroků'}`;
}
function render() {
  $('count').textContent = rows.length;
  $('unique').textContent = new Set(rows.map(r=>r.ean)).size;
  $('export').disabled = !rows.length;
  $('exportPhotos').disabled=!rows.length;
  const visibleIds=new Set(rows.slice(-30).map(r=>r.id));for(const [id,url] of photoUrls){if(!visibleIds.has(id)){URL.revokeObjectURL(url);photoUrls.delete(id);}}
  $('history').replaceChildren(...rows.slice(-30).reverse().map(row => {
    const li = document.createElement('li'), code = document.createElement('b'), time = document.createElement('time');
    code.textContent = row.ean; time.textContent = formatTime.format(new Date(row.at)); time.dateTime = row.at;
    const position=document.createElement('small');position.textContent=placeText(row.location);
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
    await saveScan(scan);rows.push(scan);render();inventoryMap.refresh();feedback.signal('saved');flash('saved');syncShared();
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
function acceptZone(zone){
  const result=inventoryMap.setZone(zone);
  feedback.signal(result.ok?'zone':'error');flash(result.ok?'zone':'read');
  status((result.ok?'✓ ':'')+result.message,!result.ok);if(result.ok)$('feedback').className='success';
}
function accept(codes) {
  // A zone sheet (QR) sets the place for the following scans; it never creates a scan itself.
  const zoneText=codes.find(parseZonePayload);
  if(zoneText){if(!pendingCapture&&gate.observe(zoneText,performance.now()))acceptZone(parseZonePayload(zoneText));return;}
  const code = codes.find(validEan);
  if (!pendingCapture && code && gate.observe(code,performance.now())) record(code,'camera').catch(()=>{});
  // Any other QR code is not a zone sheet: say so instead of ignoring it silently.
  const other=!code&&codes.find(text=>text&&!parseZonePayload(text));
  if(other&&!pendingCapture&&gate.observe(other,performance.now()))foreignCode(other);
}
// "Najdi regál" runs inside this page (an iframe of the same origin), so it always sees the same storage as the
// scanner, also on iPhone where a home-screen app and Safari keep separate data. It is reloaded on every opening.
function openFinder(query=''){
  if(running)stop();
  const params=new URLSearchParams(query.replace(/^\?/,''));params.set('vlozeno','1');
  $('finderFrame').src='./regaly.html?'+params;$('finderPanel').hidden=false;document.body.classList.add('finder-open');
}
function closeFinder(){$('finderPanel').hidden=true;document.body.classList.remove('finder-open');$('finderFrame').src='about:blank';}
$('openFinder').onclick=()=>openFinder();
// Zone scans are copied to the shared warehouse server after each save, every 30 s and when the signal returns.
async function syncShared(){
  if(!(await getCode().catch(()=>''))){$('shareStatus').textContent='Sdílení se skladem vypnuté · zadejte kód skladu níže.';$('shareStatus').className='share-status off';return;}
  const r=await pushShared();
  $('shareStatus').className='share-status '+(r.ok&&!r.waiting?'ok':'wait');
  $('shareStatus').textContent=r.ok?(r.waiting?`Čeká na odeslání: ${r.waiting}`:'✓ Vše sdíleno se skladem · ostatní telefony vidí stejné polohy')
    :r.kind==='code'?`Sdílení: ${r.error} Zadejte kód skladu níže.`:`Čeká na odeslání: ${r.waiting} · ${r.kind==='offline'?'bez signálu':r.error} · odešle se samo`;
}
$('shareForm').onsubmit=async e=>{e.preventDefault();await setCode($('shareCode').value);$('shareCode').value='';$('sharePanel').open=false;syncShared();};
$('shareNow').onclick=()=>syncShared();
// Import from a file: read and check first, show what will happen, write only after the user confirms.
let importPlan=null;
const plural=(n,one,few,many)=>n===1?one:n>1&&n<5?few:many;
function importShow(lines,{error=false,confirm=false}={}){
  const box=$('importResult');box.replaceChildren(...lines.map(([tag,text,cls])=>{const e=document.createElement(tag);if(Array.isArray(text))e.append(...text.map(t=>{const li=document.createElement('li');li.textContent=t;return li;}));else e.textContent=text;if(cls)e.className=cls;return e;}));
  if(error)box.firstChild?.classList.add('import-error');
  $('importConfirm').hidden=!confirm;$('importCancel').hidden=!confirm;
}
async function catalogEans(){try{const r=await fetch('./data/regaly.json',{cache:'no-cache'});const c=await r.json();return new Set(c.items.flatMap(p=>p.eans||[p.ean]));}catch{return new Set();}}
$('importFile').onchange=async()=>{
  const file=$('importFile').files[0];importPlan=null;if(!file){importShow([]);return;}
  importShow([['p','Čtu soubor '+file.name+'…']]);
  try{
    const {rows,source}=readTable(file.name,new Uint8Array(await file.arrayBuffer()));
    const plan=planImport(rows,{zones:inventoryMap.zoneCodes(),known:await catalogEans()});
    const lines=[['p',`${source} · ${rows.length} ${plural(rows.length,'řádek','řádky','řádků')}: ${plan.positions.length} ${plural(plan.positions.length,'poloha','polohy','poloh')} regálů, ${plan.products.length} ${plural(plan.products.length,'nový produkt','nové produkty','nových produktů')} mimo katalog.`,'import-summary']];
    if(plan.appExport)lines.push(['p',`Export z EAN Scan: beru scany se zónou ze štítku i z ručně označeného místa na mapě${plan.manual?` (ručně označeno: ${plan.manual})`:''}${plan.estimated?`; ${plan.estimated} ${plural(plan.estimated,'scan','scany','scanů')} jen s odhadem z kroků vynechávám`:''}. Zóny ze starší mapy mohou znamenat jiné místo.`]);
    if(!plan.columns.zone)lines.push(['p','Sloupec se zónou jsem v souboru nenašel. Pojmenujte ho např. „Zóna“, „Zóny“, „Poloha“ nebo „Umístění“ (víc zón v buňce oddělte čárkou).','import-error']);
    else if(plan.knownWithoutZone)lines.push(['p',`${plan.knownWithoutZone} ${plural(plan.knownWithoutZone,'regál z katalogu nemá','regály z katalogu nemají','regálů z katalogu nemá')} vyplněnou zónu, ty se přeskočí.`]);
    if(plan.errors.length)lines.push(['p',`${plan.errors.length} ${plural(plan.errors.length,'řádek','řádky','řádků')} nepůjde importovat:`,'import-error'],['ul',plan.errors.slice(0,8).map(e=>`řádek ${e.line}: ${e.message}`)]);
    if(plan.errors.length>8)lines.push(['p',`… a dalších ${plan.errors.length-8}.`]);
    if(!plan.positions.length&&!plan.products.length){importShow([...lines,['p','Není co importovat.','import-error']]);return;}
    importPlan={plan,name:file.name};importShow(lines,{confirm:true});
  }catch(error){importShow([['p','Soubor se nepodařilo přečíst: '+error.message]],{error:true});}
};
$('importCancel').onclick=()=>{importPlan=null;$('importFile').value='';importShow([]);};
$('importConfirm').onclick=async()=>{
  if(!importPlan)return;const {plan,name}=importPlan;importPlan=null;$('importConfirm').hidden=true;$('importCancel').hidden=true;
  let saved=0,already=0,failed=0;const scans=[];
  for(const p of plan.positions){
    const location=inventoryMap.zoneLocation(p.zone);if(!location){failed++;continue;}
    scans.push({id:p.id||crypto.randomUUID(),ean:p.ean,at:p.at,deviceId,source:'import',location,photo:null,photoAt:null,photoKind:null});
  }
  // In batches (one database transaction each), so 15 000+ rows stay quick and progress is visible.
  for(let i=0;i<scans.length;i+=2000){
    const batch=scans.slice(i,i+2000);importShow([['p',`Ukládám ${i}/${scans.length}…`]]);
    try{const r=await saveScans(batch);rows.push(...r.saved);saved+=r.saved.length;already+=r.duplicates;}catch{failed+=batch.length;}
  }
  rows.sort((a,b)=>a.at.localeCompare(b.at));render();inventoryMap.refresh();
  let productsOk=true;if(plan.products.length)await addProducts(plan.products).catch(()=>{productsOk=false;});
  $('importFile').value='';
  importShow([['p',`✓ Import ${name}: uloženo ${saved} ${plural(saved,'poloha','polohy','poloh')}${already?`, ${already} už v telefonu bylo`:''}${plan.products.length&&productsOk?`, ${plan.products.length} ${plural(plan.products.length,'produkt','produkty','produktů')} přidáno do Najdi`:''}.`,'import-summary'],
    ...(failed||!productsOk?[['p',`Nepodařilo se uložit: ${failed} ${plural(failed,'poloha','polohy','poloh')}${productsOk?'':' a produkty'}. Zkuste import znovu.`,'import-error']]:[]),
    ['p',(await getCode().catch(()=>''))?'Odesílám na server, ostatní telefony je uvidí v Najdi.':'Sdílení je vypnuté: zadejte kód skladu, pak se import odešle i ostatním telefonům.']]);
  syncShared();
};
setInterval(()=>{if(!document.hidden)syncShared();},30000);
addEventListener('online',()=>syncShared());
$('closeFinder').onclick=closeFinder;
function foreignCode(text){
  if(/regaly\.html/.test(text)){
    // The finder sheet opens the finder directly, on this server (the printed host may be an old address).
    feedback.signal('zone');stop();status('Najdi regál otevřen · zpět ke skenování tlačítkem nahoře.');
    let query='';try{query=new URL(text).search;}catch{}
    openFinder(query.replace(/([?&])tisk=[^&]*&?/,'$1').replace(/[?&]$/,''));
    return;
  }
  feedback.signal('error');
  status('Tento QR kód není list zóny ani EAN. Naskenujte list zóny se jménem zóny (např. A1).',true);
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
async function decode(formats) {
  if(detector) {try {return (await detector.detect(canvas)).map(r=>r.rawValue);} catch {detector=null;}}
  return new Promise((resolve,reject)=>{pending={resolve,reject};const image=ctx.getImageData(0,0,canvas.width,canvas.height);worker.postMessage({image,formats},[image.data.buffer]);});
}
let frame=0;
async function loop(token) {
  while(running && token === generation) {
    const started=performance.now();
    if(!pendingCapture && video.readyState>=2 && video.videoWidth) {
      // Frames alternate: the visible finder strip (central 84 % × 40 %) for EAN, and the whole visible image for
      // zone QR sheets, which are square and would not fit the low strip unless held far away.
      const box=video.parentElement.getBoundingClientRect();
      const scale=Math.max(box.width/video.videoWidth,box.height/video.videoHeight);
      const qrFrame=++frame%2===0, formats=qrFrame?['QRCode']:['EAN13','EAN8','QRCode'];
      const w=box.width/scale*(qrFrame?1:.84), h=box.height/scale*(qrFrame?1:.4), max=qrFrame?800:960;
      canvas.width=Math.min(max,Math.round(w),Math.round(max*w/h));canvas.height=Math.round(h*canvas.width/w);
      ctx.drawImage(video,(video.videoWidth-w)/2,(video.videoHeight-h)/2,w,h,0,0,canvas.width,canvas.height);
      try { const codes=await decode(formats); if(running && !pendingCapture && token===generation)accept(codes);decoderFailures=0; }
      catch(error) {
        // A failed frame restarts the decoder worker once; only repeated failures stop the camera, and the reason is shown.
        if(++decoderFailures>=3){stop();status(`Čtečka se zastavila (${error?.name||'Error'}: ${error?.message||'neznámá chyba'}). Spusťte skenování znovu.`,true);break;}
        if(!detector){worker?.terminate();pending=null;decoderReady=initWorker();decoderReady.catch(()=>{});try{await decoderReady;}catch{}}
      }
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
// The decoder must not wait for storage or the map: it starts first.
decoderReady=initWorker();decoderReady.catch(()=>{});
try {
  await openStore();deviceId=await deviceIdentity();rows=await allScans();render();await inventoryMap.load();syncShared();const savedDelay=await getMeta('captureDelay');if([2,3,5].includes(savedDelay))$('photoDelay').value=String(savedDelay);
  if('BarcodeDetector' in window) {
    try {const formats=await window.BarcodeDetector.getSupportedFormats();if(['ean_13','ean_8','qr_code'].every(f=>formats.includes(f)))detector=new window.BarcodeDetector({formats:['ean_13','ean_8','qr_code']});}catch{}
  }
} catch {status('Úložiště není dostupné. Scany nelze bezpečně ukládat.',true);$('start').disabled=true;$('manual').querySelector('button').disabled=true;}
}
initialize();
// On iPhone the home-screen app and Safari keep separate storage; show which one this is.
const place=(navigator.standalone||matchMedia('(display-mode: standalone)').matches)?'aplikace z plochy':'v prohlížeči';
$('connection').textContent=`${place} · v0.6 · ${__BUILD__}`;
// A newly deployed version takes over immediately (its service worker skips waiting); reload once so the page runs it.
if('serviceWorker' in navigator&&navigator.serviceWorker.controller){let reloaded=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!reloaded&&!running){reloaded=true;location.reload();}});}
if(import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(r=>{r.update().catch(()=>{});return navigator.serviceWorker.ready;}).then(()=>{$('offline').textContent='✓ Připraveno i bez internetu';}).catch(()=>{$('offline').textContent='Offline režim není připraven. Ponechte připojení k internetu.';});
} else {$('offline').textContent='Lokální vývojový náhled';}
