import {getMeta,setMeta} from './store.js';
import {phoneHeading,angleDelta,StepEstimator,advance} from './motion.js';
import {GARAGE,DEFAULT_CELL,validCell,zoneGrid,zoneAt,labelPoint} from './zones.js';
const $=id=>document.getElementById(id), ns='http://www.w3.org/2000/svg';
const fmt=value=>value.toLocaleString('cs',{maximumFractionDigits:1});
const STALE_ZONE_MS=20*60*1000;
const timeFormat=new Intl.DateTimeFormat('cs',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'});
function newState(){return {version:2,id:crypto.randomUUID(),planId:GARAGE.planId,outline:GARAGE.outline.map(p=>[...p]),cell:DEFAULT_CELL,stepLength:.65,position:null,zone:null,steps:0,anchorAt:null,paths:[]};}
export function setupMap(getRows){
  // mode: 'zone' (QR sheet scanned), 'manual' (tapped on the map) or null (step estimate / no position).
  // It is deliberately not persisted: after a reload the operator must confirm where they are.
  let state,grid,mode=null,enabled=false,calibrated=false,correcting=false,heading=null,reference=null,lastOrientation=0,lastMotion=0,stepper=new StepEstimator(),lastPaint=0,persistTimer,writeChain=Promise.resolve(),permissionPending=false;
  const note=text=>{$('mapStatus').textContent=text;};
  function persist(){
    clearTimeout(persistTimer);
    persistTimer=setTimeout(()=>{const copy=structuredClone(state);writeChain=writeChain.then(()=>setMeta('garageMap',copy)).catch(()=>note('Polohu se nepodařilo uložit. Exportujte scany; před dalším skenem zkontrolujte polohu.'));},250);
  }
  function fresh(){return heading!==null && lastOrientation>0 && lastMotion>0 && performance.now()-lastOrientation<2000 && performance.now()-lastMotion<2000;}
  const estimating=()=>enabled&&calibrated&&fresh();
  function anchor(position,zone,nextMode){
    state.position=position;state.zone=zone;state.anchorAt=new Date().toISOString();
    state.paths.push([{...position}]);state.paths=state.paths.slice(-80);stepper.reset();mode=nextMode;
  }
  function snapshot(){
    if(!state?.position)return null;
    const {x,y}=state.position,base={mapId:state.id,x:+x.toFixed(3),y:+y.toFixed(3),steps:state.steps,anchorAt:state.anchorAt};
    if(mode==='zone')return {...base,method:'zone',heading:null,zone:state.zone};
    if(mode==='manual')return {...base,method:'manual',heading:null,zone:zoneAt(grid,x,y)};
    if(estimating())return {...base,method:'step-estimate',heading:Math.round(angleDelta(heading,reference)),zone:zoneAt(grid,x,y)};
    return null;
  }
  function setZone({cell,code}){
    if(!state)fallback('úložiště telefonu ještě neodpovědělo');
    if(cell!==state.cell)return {ok:false,message:`List zóny ${code} je pro mřížku ${cell} m, aplikace má ${state.cell} m. Zónu nelze použít.`};
    const zone=grid.byCode.get(code);
    if(!zone)return {ok:false,message:`Zóna ${code} v půdorysu garáže neexistuje.`};
    anchor({x:zone.cx,y:zone.cy},code,'zone');
    note(estimating()?`Zóna ${code} · odhad z kroků pokračuje odsud.`:`Zóna ${code} · další scany se uloží sem, dokud nenaskenujete jinou zónu.`);
    persist();draw();return {ok:true,message:`Zóna ${code} nastavena · teď skenujte EANy`};
  }
  function badge(){
    const el=$('zoneBadge');if(!el||!state)return;
    const age=state.anchorAt?Date.now()-new Date(state.anchorAt).getTime():0,minutes=Math.max(0,Math.round(age/60000));
    let text,kind='ok';
    if(mode==='zone')text=`Zóna ${state.zone} · list naskenován před ${minutes} min`;
    else if(mode==='manual')text=`Zóna ${zoneAt(grid,state.position.x,state.position.y)??'mimo mřížku'} · ručně označeno před ${minutes} min`;
    else if(estimating()&&state.position)text=`Odhad z kroků · zóna ${zoneAt(grid,state.position.x,state.position.y)??'mimo mřížku'}`;
    else {text='Bez polohy · naskenujte list zóny nebo klepněte „Jsem tady“';kind='none';}
    if(kind==='ok'&&(mode==='zone'||mode==='manual')&&age>STALE_ZONE_MS){text+=' · jste stále tady?';kind='stale';}
    el.textContent=text;el.dataset.kind=kind;
  }
  function svgNode(tag,attrs,text){const el=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);if(text!==undefined)el.textContent=text;return el;}
  function results(){
    const list=$('mapResults'),filter=$('mapFilter').value.trim();list.replaceChildren();if(!filter)return;
    // One product (EAN) is often stored in several places: list every zone, newest scan first.
    const found=new Map();
    for(const row of getRows()){
      if(!row.ean.includes(filter))continue;
      const places=found.get(row.ean)??new Map(),key=row.location?.zone??'',place=places.get(key)??{count:0,last:''};
      place.count++;if(row.at>place.last)place.last=row.at;places.set(key,place);found.set(row.ean,places);
    }
    const newest=places=>Math.max(...[...places.values()].map(p=>Date.parse(p.last)));
    const eans=[...found.entries()].sort((a,b)=>newest(b[1])-newest(a[1]));
    for(const [ean,places] of eans.slice(0,15)){
      const li=document.createElement('li'),code=document.createElement('b'),where=document.createElement('span');
      const sorted=[...places.entries()].sort((a,b)=>b[1].last.localeCompare(a[1].last));
      code.textContent=ean+(sorted.length>1?` · ${sorted.length} místa`:'');
      where.textContent=sorted.map(([zone,p])=>`${zone?'zóna '+zone:'bez zóny'}: ${p.count}× (naposledy ${timeFormat.format(new Date(p.last))})`).join(' · ');
      li.append(code,where);list.append(li);
    }
    if(!eans.length){const li=document.createElement('li');li.textContent='Žádný scan s tímto EANem.';list.append(li);}
    else if(eans.length>15){const li=document.createElement('li');li.textContent=`… a dalších ${eans.length-15} EANů. Upřesněte hledání.`;list.append(li);}
  }
  function draw(){
    if(!state)return;
    badge();results();
    const svg=$('warehouseMap'),width=360,height=300,pad=24;
    const points=getRows().filter(r=>r.location?.mapId===state.id);
    const filter=$('mapFilter').value.trim();const shown=points.filter(r=>!filter||r.ean.includes(filter));
    // The view expands if an estimate leaves the floor plan; it is never clamped to a wall.
    const all=[{x:grid.minX,y:grid.minY},{x:grid.maxX,y:grid.maxY},...(state.position?[state.position]:[]),...points.map(r=>r.location)];
    const minX=Math.min(...all.map(p=>p.x)),maxX=Math.max(...all.map(p=>p.x)),minY=Math.min(...all.map(p=>p.y)),maxY=Math.max(...all.map(p=>p.y));
    const scale=Math.min((width-2*pad)/(maxX-minX),(height-2*pad)/(maxY-minY));
    const offsetX=(width-(maxX-minX)*scale)/2, offsetY=(height-(maxY-minY)*scale)/2;
    const project=p=>({x:offsetX+(p.x-minX)*scale,y:height-offsetY-(p.y-minY)*scale});
    svg.replaceChildren();
    svg.append(svgNode('polygon',{points:state.outline.map(([x,y])=>{const q=project({x,y});return `${q.x},${q.y}`;}).join(' '),fill:'#f1f5eb',stroke:'#7f9673','stroke-width':1.5}));
    for(const o of GARAGE.obstacles)svg.append(svgNode('polygon',{points:o.map(([x,y])=>{const q=project({x,y});return `${q.x},${q.y}`;}).join(' '),fill:'#7f9673',stroke:'#7f9673','stroke-width':.8,'pointer-events':'none'}));
    const current=mode==='zone'?state.zone:state.position&&(mode==='manual'||estimating())?zoneAt(grid,state.position.x,state.position.y):null;
    const cellPx=grid.cell*scale;
    for(const zone of grid.zones){
      const a=project({x:zone.x0,y:zone.y1});
      svg.append(svgNode('rect',{x:a.x,y:a.y,width:(zone.x1-zone.x0)*scale,height:(zone.y1-zone.y0)*scale,fill:zone.code===current?'#e9d093':'none',stroke:'#cfdac6','stroke-width':.6}));
      if(cellPx>=20){const c=project(labelPoint(zone));svg.append(svgNode('text',{x:c.x,y:c.y+3,'font-size':Math.min(9,cellPx/3),'text-anchor':'middle',fill:'#9aab90','pointer-events':'none'},zone.code));}
    }
    // Separate segments at anchors: never invent a walked line between them.
    for(const segment of state.paths){if(segment.length>1)svg.append(svgNode('polyline',{points:segment.map(p=>{const q=project(p);return `${q.x},${q.y}`;}).join(' '),fill:'none',stroke:'#84976d','stroke-width':1.5,'stroke-dasharray':'3 3'}));}
    // Zone scans share the zone centre, so they are drawn as one counted marker per zone.
    const groups=new Map();
    for(const row of shown){const key=row.location.method==='zone'?`zone:${row.location.zone}:${row.location.x}:${row.location.y}`:'row:'+row.id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
    for(const rows of groups.values()){
      const first=rows[0],p=project(first.location),isZone=first.location.method==='zone';
      const label=isZone?`Zóna ${first.location.zone}, ${rows.length} scanů`:`${first.ean}, ${fmt(first.location.x)}, ${fmt(first.location.y)} metrů`;
      const marker=svgNode('g',{tabindex:0,role:'button','aria-label':label,class:'map-marker'});
      marker.append(svgNode('circle',{cx:p.x,cy:p.y,r:isZone?8:5,fill:isZone?'#2f6f8f':first.location.method==='manual'?'#b17a24':'#56823b',stroke:'white','stroke-width':1}));
      if(isZone)marker.append(svgNode('text',{x:p.x,y:p.y+3.5,'font-size':9,'font-weight':700,'text-anchor':'middle',fill:'white','pointer-events':'none'},rows.length>99?'99+':String(rows.length)));
      marker.append(svgNode('title',{},label));
      const select=()=>{
        if(isZone){const eans=[...rows].sort((a,b)=>b.at.localeCompare(a.at)).map(r=>r.ean);$('mapSelection').textContent=`Zóna ${first.location.zone} · ${rows.length} scanů · ${eans.slice(0,12).join(', ')}${eans.length>12?' …':''}`;}
        else $('mapSelection').textContent=`${first.ean} · x ${fmt(first.location.x)} m / y ${fmt(first.location.y)} m${first.location.zone?' · zóna '+first.location.zone:''} · ${new Date(first.at).toLocaleTimeString('cs')} · ${first.location.method==='manual'?'ručně označené místo':'odhad z kroků'}`;
      };
      marker.addEventListener('click',event=>{if(!correcting){event.stopPropagation();select();}});marker.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select();}});svg.append(marker);
    }
    for(const r of grid.regions)svg.append(svgNode('polygon',{points:r.polygon.map(([x,y])=>{const q=project({x,y});return `${q.x},${q.y}`;}).join(' '),fill:'none',stroke:'#4f6645','stroke-width':1.4,'stroke-dasharray':'5 3','pointer-events':'none'}));
    if(state.position){const p=project(state.position),marker=svgNode('g',{'pointer-events':'none'});marker.append(svgNode('circle',{cx:p.x,cy:p.y,r:6,fill:mode?'#b17a24':estimating()?'#183d59':'#889184',stroke:'white','stroke-width':2}));
      if(estimating()){const a=angleDelta(heading,reference)*Math.PI/180;marker.append(svgNode('line',{id:'mapDirection',x1:p.x,y1:p.y,x2:p.x+Math.sin(a)*19,y2:p.y-Math.cos(a)*19,stroke:'#183d59','stroke-width':3}));}svg.append(marker);
    }
    {const door=project({x:grid.entrance[0],y:grid.minY});svg.append(svgNode('text',{x:door.x,y:Math.min(height-3,door.y+13),'font-size':9,'font-weight':700,'text-anchor':'middle',fill:'#183d59'},'▲ vchod'));}
    {const left=grid.entrance[0]>(grid.minX+grid.maxX)/2;svg.append(svgNode('text',{x:left?6:width-6,y:height-6,'font-size':9,'text-anchor':left?'start':'end',fill:'#66785b'},`Zóny cca ${grid.cell} m · ↑ sever`));}
    const here=state.position&&(mode||estimating());
    $('mapPosition').textContent=state.position?`${here?'':'Poslední: '}${state.zone&&mode==='zone'?'zóna '+state.zone:'zóna '+(zoneAt(grid,state.position.x,state.position.y)??'—')} · x ${fmt(state.position.x)} m · y ${fmt(state.position.y)} m${mode?'':` · ${state.steps} kroků`}`:'Poloha zatím neurčena';
    $('mapCount').textContent=`${shown.length} scanů na mapě · ${getRows().length-points.length} bez této mapy`;
    svg.onclick=event=>{
      if(!correcting)return;
      const point=svg.createSVGPoint();point.x=event.clientX;point.y=event.clientY;const transformed=point.matrixTransform(svg.getScreenCTM().inverse());
      const position={x:+(minX+(transformed.x-offsetX)/scale).toFixed(2),y:+(minY+(height-offsetY-transformed.y)/scale).toFixed(2)};
      const zone=zoneAt(grid,position.x,position.y);
      anchor(position,zone,'manual');correcting=false;
      $('correctPosition').setAttribute('aria-pressed','false');svg.classList.remove('correcting');
      note(`${zone?'Zóna '+zone:'Místo mimo mřížku zón'} · ručně označeno. ${estimating()?'Odhad z kroků pokračuje od nového místa.':'Další scany budou zde.'}`);persist();draw();
    };
  }
  function pause(message){enabled=false;calibrated=false;stepper.reset();$('enableMotion').textContent='Zapnout odhad z kroků';$('pauseMotion').hidden=true;$('calibrateDirection').disabled=true;note(message);draw();persist();}
  function updateDirection(){
    const line=document.getElementById('mapDirection');if(!line||heading===null||reference===null)return;
    const x=Number(line.getAttribute('x1')),y=Number(line.getAttribute('y1')),a=angleDelta(heading,reference)*Math.PI/180;
    line.setAttribute('x2',x+Math.sin(a)*19);line.setAttribute('y2',y-Math.cos(a)*19);
  }
  function onOrientation(event){const next=phoneHeading(event);if(next===null)return;heading=next;lastOrientation=performance.now();if(enabled&&!calibrated)$('calibrateDirection').disabled=!fresh();if(enabled&&performance.now()-lastPaint>250){lastPaint=performance.now();updateDirection();}}
  function onMotion(event){
    const g=event.accelerationIncludingGravity;if(!g||![g.x,g.y,g.z].every(Number.isFinite))return;
    lastMotion=performance.now();if(!enabled)return;
    if(!calibrated){$('calibrateDirection').disabled=!fresh();return;}
    if(!fresh())return;
    if(stepper.sample(event,lastMotion)){
      mode=null;state.zone=null;state.position=advance(state.position,angleDelta(heading,reference),state.stepLength);state.steps++;
      const segment=state.paths.at(-1);segment.push({...state.position});if(segment.length>1500)segment.shift();
      note('Odhad z kroků běží · telefon při chůzi držte před sebou.');persist();draw();
    }
  }
  $('enableMotion').onclick=async()=>{
    if(permissionPending)return;permissionPending=true;
    try{
      // Both permission requests run synchronously in the user gesture on iOS.
      const requests=[window.DeviceMotionEvent,window.DeviceOrientationEvent].map(api=>typeof api?.requestPermission==='function'?api.requestPermission():Promise.resolve(api?'granted':'unavailable'));
      const grants=await Promise.all(requests);
      if(grants.some(g=>g!=='granted')){pause('Senzory nejsou povolené nebo dostupné. Polohu určete listem zóny nebo tlačítkem Jsem tady.');return;}
      enabled=true;calibrated=false;lastOrientation=0;lastMotion=0;stepper.reset();
      $('enableMotion').textContent='Znovu připojit senzory';$('pauseMotion').hidden=false;$('calibrateDirection').disabled=true;note('Čekám na senzory. Pak namiřte telefon k severní stěně (nahoru na mapě) a potvrďte směr.');draw();
    }catch{pause('Přístup k senzorům se nepodařil. Polohu určete listem zóny nebo tlačítkem Jsem tady.');}finally{permissionPending=false;}
  };
  $('calibrateDirection').onclick=()=>{
    if(!enabled||!fresh()||heading===null)return;
    reference=heading;calibrated=true;
    if(!state.position)state.position={x:0,y:0};
    anchor({...state.position},state.zone,mode);
    note('Odhad z kroků běží · experiment, každý list zóny polohu znovu zpřesní.');persist();draw();
  };
  $('pauseMotion').onclick=()=>pause('Odhad z kroků pozastaven. Polohu určuje poslední list zóny nebo ručně označené místo.');
  $('correctPosition').onclick=()=>{correcting=!correcting;$('correctPosition').setAttribute('aria-pressed',String(correcting));$('warehouseMap').classList.toggle('correcting',correcting);note(correcting?'Klepněte do mapy na místo, kde právě stojíte. Platí pro další scany.':'Označení místa zrušeno.');};
  $('mapFilter').oninput=()=>{$('mapSelection').textContent='';draw();};
  $('mapSettings').onsubmit=event=>{
    event.preventDefault();
    const cell=Number($('zoneCell').value);
    if(validCell(cell)&&cell!==state.cell){
      if(!confirm(`Změnit velikost zóny na ${cell} m? Vytištěné listy pro ${state.cell} m pak přestanou platit a je nutné vytisknout nové.`)){$('zoneCell').value=String(state.cell);return;}
      state.cell=cell;grid=zoneGrid(state.outline,cell);if(mode==='zone')mode=null;state.zone=null;
    }
    state.stepLength=Number($('stepLength').value);printLink();persist();draw();
  };
  function printLink(){$('printZones').href=`./zony.html?bunka=${state.cell}`;$('zoneCell').value=String(state.cell);}
  window.addEventListener('deviceorientation',onOrientation);window.addEventListener('devicemotion',onMotion);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&enabled)pause('Po návratu z jiné aplikace je odhad z kroků vypnutý. Zóna z listu nebo ručně označené místo platí dál.');});
  window.addEventListener('pagehide',()=>{if(state){clearTimeout(persistTimer);setMeta('garageMap',structuredClone(state)).catch(()=>{});}});
  setInterval(()=>{badge();if(enabled){if(!fresh()&&calibrated){pause('Senzory se přerušily. Odhad z kroků je vypnutý; polohu určete listem zóny.');return;}if(!fresh()){$('calibrateDirection').disabled=true;note('Čekám na čerstvá data senzorů. Pomůže znovu připojit senzory.');draw();}else if(!calibrated){$('calibrateDirection').disabled=false;note('Senzory připravené. Namiřte telefon k severní stěně a potvrďte směr.');}}},1000);
  // Storage that hangs or fails must not leave the app without a map: after 5 s (or an error) a fresh map is used
  // in memory, the reason is shown, and saving is retried on the next change.
  const within=(promise,ms)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('úložiště neodpovídá do '+ms/1000+' s')),ms))]);
  let gaveUp=false;
  // Fallback map in memory (zones keep working); it is saved as soon as the storage answers, a late saved map is ignored.
  function fallback(reason){
    if(state)return;
    gaveUp=true;state=newState();grid=zoneGrid(state.outline,state.cell);printLink();
    note(`Uloženou mapu se nepodařilo načíst (${reason}). Používám nový půdorys; zóny fungují a mapa se uloží, jakmile telefon odpoví.`);draw();
  }
  async function load(){
    try{await within(loadSaved(),5000);}
    catch(error){fallback(error.message);}
  }
  // For imports from a file: the location a zone scan in `code` would have on the current map (null = no such zone).
  function zoneLocation(code){
    if(!state)fallback('úložiště telefonu ještě neodpovědělo');
    const zone=grid.byCode.get(code);
    return zone?{mapId:state.id,x:zone.cx,y:zone.cy,steps:0,anchorAt:null,method:'zone',heading:null,zone:code}:null;
  }
  function zoneCodes(){if(!state)fallback('úložiště telefonu ještě neodpovědělo');return new Set(grid.byCode.keys());}
  return {snapshot,setZone,refresh:draw,load,zoneLocation,zoneCodes};
  async function loadSaved(){
    const saved=await getMeta('garageMap');
    if(gaveUp){persist();return;}  // Too late: the fallback map is in use and scans refer to it, so it is saved instead.
    const legacy=saved&&!(saved.version===2&&saved.planId===GARAGE.planId&&validCell(saved.cell)&&Array.isArray(saved.outline));
    if(legacy)await setMeta('garageMapArchive:'+saved.id,saved);  // Archived, never deleted; old scans keep their own coordinates.
    state=legacy||!saved?newState():saved;grid=zoneGrid(state.outline,state.cell);
    if(legacy||!saved)await setMeta('garageMap',structuredClone(state));
    $('stepLength').value=state.stepLength;printLink();
    note(legacy?'Mapa přepnuta na půdorys skladu z výkresu (47,6 × 44,1 m). Předchozí mapa je archivovaná, staré scany zůstávají; listy zón vytištěné pro starý půdorys už neplatí.':saved?'Mapa obnovena · naskenujte list zóny nebo klepněte Jsem tady.':'Půdorys garáže se zónami. Naskenujte list zóny na stěně nebo klepněte Jsem tady. Experiment: odhad z kroků.');draw();
  }
}
