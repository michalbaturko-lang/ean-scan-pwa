import {getMeta,setMeta} from './store.js';
import {phoneHeading,angleDelta,StepEstimator,advance} from './motion.js';
const $=id=>document.getElementById(id), ns='http://www.w3.org/2000/svg';
const fmt=value=>value.toLocaleString('cs',{maximumFractionDigits:1});
export function setupMap(getRows){
  let state,enabled=false,calibrated=false,manual=false,correcting=false,heading=null,reference=null,lastOrientation=0,lastMotion=0,stepper=new StepEstimator(),lastPaint=0,persistTimer,writeChain=Promise.resolve(),permissionPending=false;
  const note=text=>{$('mapStatus').textContent=text;};
  function persist(){
    clearTimeout(persistTimer);
    persistTimer=setTimeout(()=>{const copy=structuredClone(state);writeChain=writeChain.then(()=>setMeta('garageMap',copy)).catch(()=>note('Polohu se nepodařilo uložit. Exportujte scany; před dalším skenem zkontrolujte polohu.'));},250);
  }
  function fresh(){return heading!==null && lastOrientation>0 && lastMotion>0 && performance.now()-lastOrientation<2000 && performance.now()-lastMotion<2000;}
  function snapshot(){
    if(!state || !state.position || (!manual && !(enabled&&calibrated&&fresh())))return null;
    return {mapId:state.id,x:+state.position.x.toFixed(3),y:+state.position.y.toFixed(3),method:manual?'manual':'step-estimate',heading:manual?null:Math.round(angleDelta(heading,reference)),steps:state.steps,anchorAt:state.anchorAt};
  }
  function svgNode(tag,attrs){const el=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);return el;}
  function draw(){
    if(!state)return;
    const svg=$('warehouseMap'),width=360,height=300,pad=24;
    const points=getRows().filter(r=>r.location?.mapId===state.id);
    const filter=$('mapFilter').value.trim();const shown=points.filter(r=>!filter||r.ean.includes(filter));
    // The view expands if the estimate leaves the chosen area; it is never clamped to a wall.
    const all=[{x:-state.width/2,y:-1},{x:state.width/2,y:state.length-1},...(state.position?[state.position]:[]),...points.map(r=>r.location)];
    const minX=Math.min(...all.map(p=>p.x)),maxX=Math.max(...all.map(p=>p.x)),minY=Math.min(...all.map(p=>p.y)),maxY=Math.max(...all.map(p=>p.y));
    const scale=Math.min((width-2*pad)/(maxX-minX),(height-2*pad)/(maxY-minY));
    const offsetX=(width-(maxX-minX)*scale)/2, offsetY=(height-(maxY-minY)*scale)/2;
    const project=p=>({x:offsetX+(p.x-minX)*scale,y:height-offsetY-(p.y-minY)*scale});
    svg.replaceChildren();svg.viewBox.baseVal.width=width;svg.viewBox.baseVal.height=height;
    const room=project({x:-state.width/2,y:state.length-1});
    svg.append(svgNode('rect',{x:room.x,y:room.y,width:state.width*scale,height:state.length*scale,fill:'#f1f5eb',stroke:'#b2c5a7','stroke-width':1}));
    const gridStep=Math.max(1,Math.ceil(Math.max(maxX-minX,maxY-minY)/20));
    for(let x=Math.ceil(minX/gridStep)*gridStep;x<=maxX;x+=gridStep){const a=project({x,y:minY}),b=project({x,y:maxY});svg.append(svgNode('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#dce5d5','stroke-width':.6}));}
    for(let y=Math.ceil(minY/gridStep)*gridStep;y<=maxY;y+=gridStep){const a=project({x:minX,y}),b=project({x:maxX,y});svg.append(svgNode('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#dce5d5','stroke-width':.6}));}
    // Separate segments at manual corrections: never invent a walked line between anchors.
    for(const segment of state.paths){if(segment.length>1)svg.append(svgNode('polyline',{points:segment.map(p=>{const q=project(p);return `${q.x},${q.y}`;}).join(' '),fill:'none',stroke:'#84976d','stroke-width':1.5,'stroke-dasharray':'3 3'}));}
    shown.forEach((row,i)=>{const p=project(row.location);const circle=svgNode('circle',{cx:p.x,cy:p.y,r:5,fill:row.location.method==='manual'?'#b17a24':'#56823b',stroke:'white','stroke-width':1,tabindex:0,role:'button','aria-label':`${row.ean}, ${fmt(row.location.x)}, ${fmt(row.location.y)} metrů`});
      const title=svgNode('title',{});title.textContent=row.ean;circle.append(title);
      const select=()=>{$('mapSelection').textContent=`${row.ean} · x ${fmt(row.location.x)} m / y ${fmt(row.location.y)} m · ${new Date(row.at).toLocaleTimeString('cs')} · ${row.location.method==='manual'?'ručně označené místo':'odhad z kroků'}`;};
      circle.addEventListener('click',event=>{if(!correcting){event.stopPropagation();select();}});circle.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select();}});svg.append(circle);
    });
    const origin=project({x:0,y:0});const label=svgNode('text',{x:origin.x+7,y:origin.y+14,'font-size':9,fill:'#66785b'});label.textContent='Start';svg.append(label);
    if(state.position){const p=project(state.position),current=svgNode('g',{'pointer-events':'none'});current.append(svgNode('circle',{cx:p.x,cy:p.y,r:8,fill:manual?'#b17a24':enabled&&calibrated&&fresh()?'#183d59':'#889184',stroke:'white','stroke-width':2}));
      if(enabled&&calibrated&&fresh()){const a=angleDelta(heading,reference)*Math.PI/180;current.append(svgNode('line',{id:'mapDirection',x1:p.x,y1:p.y,x2:p.x+Math.sin(a)*19,y2:p.y-Math.cos(a)*19,stroke:'#183d59','stroke-width':3}));}svg.append(current);
    }
    const scaleLabel=svgNode('text',{x:10,y:16,'font-size':10,fill:'#66785b'});scaleLabel.textContent=`Mřížka ${gridStep} m · ↑ směr při kalibraci`;svg.append(scaleLabel);
    $('mapPosition').textContent=state.position?`${manual||enabled&&calibrated&&fresh()?'':'Poslední: '}x ${fmt(state.position.x)} m · y ${fmt(state.position.y)} m · ${state.steps} kroků`:'Poloha zatím neurčena';
    $('mapCount').textContent=`${shown.length} scanů na mapě · ${getRows().length-points.length} bez této mapy`;
    svg.onclick=event=>{
      if(!correcting)return;
      const point=svg.createSVGPoint();point.x=event.clientX;point.y=event.clientY;const transformed=point.matrixTransform(svg.getScreenCTM().inverse());
      state.position={x:+(minX+(transformed.x-offsetX)/scale).toFixed(2),y:+(minY+(height-offsetY-transformed.y)/scale).toFixed(2)};
      state.anchorAt=new Date().toISOString();state.paths.push([{...state.position}]);state.paths=state.paths.slice(-80);stepper.reset();manual=true;correcting=false;
      $('correctPosition').setAttribute('aria-pressed','false');svg.classList.remove('correcting');
      note(enabled&&calibrated&&fresh()?'Poloha opravena · odhad pokračuje od nového místa.':'Ruční poloha · další scany budou zde. Odhad pohybu je vypnutý.');persist();draw();
    };
  }
  function pause(message){enabled=false;calibrated=false;manual=false;stepper.reset();$('enableMotion').textContent='Zapnout odhad pohybu';$('pauseMotion').hidden=true;$('calibrateDirection').disabled=true;note(message);draw();persist();}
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
      manual=false;state.position=advance(state.position,angleDelta(heading,reference),state.stepLength);state.steps++;
      const segment=state.paths.at(-1);segment.push({...state.position});if(segment.length>1500)segment.shift();
      note('Odhad pohybu běží · telefon při chůzi držte před sebou.');persist();draw();
    }
  }
  $('enableMotion').onclick=async()=>{
    if(permissionPending)return;permissionPending=true;
    try{
      // Both permission requests run synchronously in the user gesture on iOS.
      const requests=[window.DeviceMotionEvent,window.DeviceOrientationEvent].map(api=>typeof api?.requestPermission==='function'?api.requestPermission():Promise.resolve(api?'granted':'unavailable'));
      const grants=await Promise.all(requests);
      if(grants.some(g=>g!=='granted')){pause('Senzory nejsou povolené nebo dostupné. Polohu můžete označit ručně.');return;}
      enabled=true;calibrated=false;manual=false;lastOrientation=0;lastMotion=0;stepper.reset();
      $('enableMotion').textContent='Znovu připojit senzory';$('pauseMotion').hidden=false;$('calibrateDirection').disabled=true;note('Čekám na senzory. Pak namiřte telefon směrem nahoru na mapě a potvrďte směr.');draw();
    }catch{pause('Přístup k senzorům se nepodařil. Polohu můžete označit ručně.');}finally{permissionPending=false;}
  };
  $('calibrateDirection').onclick=()=>{
    if(!enabled||!fresh()||heading===null)return;
    reference=heading;calibrated=true;manual=false;stepper.reset();
    if(!state.position)state.position={x:0,y:0};
    state.anchorAt=new Date().toISOString();state.paths.push([{...state.position}]);state.paths=state.paths.slice(-80);
    note('Odhad pohybu běží · pro kontrolu obejděte prostor a vraťte se na start.');persist();draw();
  };
  $('pauseMotion').onclick=()=>pause('Odhad pozastaven. Další scany nemají polohu, dokud ji ručně neoznačíte nebo odhad znovu nezapnete.');
  $('correctPosition').onclick=()=>{correcting=!correcting;$('correctPosition').setAttribute('aria-pressed',String(correcting));$('warehouseMap').classList.toggle('correcting',correcting);note(correcting?'Klepněte do mapy na místo, kde právě stojíte. Opraví se poloha pro další scany.':manual?'Ruční poloha · další scany budou zde.':'Oprava zrušena.');};
  $('mapFilter').oninput=()=>{$('mapSelection').textContent='';draw();};
  $('mapSettings').onsubmit=event=>{event.preventDefault();state.width=Number($('roomWidth').value);state.length=Number($('roomLength').value);state.stepLength=Number($('stepLength').value);persist();draw();};
  window.addEventListener('deviceorientation',onOrientation);window.addEventListener('devicemotion',onMotion);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&enabled)pause('Po návratu z jiné aplikace znovu zapněte odhad a určete směr; během přerušení se pohyb neměří.');});
  window.addEventListener('pagehide',()=>{if(state){clearTimeout(persistTimer);setMeta('garageMap',structuredClone(state)).catch(()=>{});}});
  setInterval(()=>{if(enabled){if(!fresh()&&calibrated){pause('Senzory se přerušily. Opravte polohu, znovu zapněte odhad a určete směr.');return;}if(!fresh()){$('calibrateDirection').disabled=true;note('Čekám na čerstvá data senzorů · scany se teď ukládají bez polohy. Pomůže znovu připojit senzory.');draw();}else if(!calibrated){$('calibrateDirection').disabled=false;note('Senzory připravené. Namiřte telefon do směru ↑ mapy a potvrďte směr.');}}},1000);
  return {snapshot,refresh:draw,async load(){
    const saved=await getMeta('garageMap');
    state=saved || {id:crypto.randomUUID(),width:10,length:16,stepLength:.65,position:null,steps:0,anchorAt:null,paths:[]};
    $('roomWidth').value=state.width;$('roomLength').value=state.length;$('stepLength').value=state.stepLength;
    note(saved?'Mapa obnovena · pro další scany označte polohu ručně nebo zapněte odhad a znovu určete směr.':'Experiment bez GPS. Zapněte senzory, určete směr a vyzkoušejte návrat na start.');draw();
  }};
}
