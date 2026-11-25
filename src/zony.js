import './zony.css';
import {prepareZXingModule,writeBarcode} from 'zxing-wasm/writer';
import wasmUrl from 'zxing-wasm/writer/zxing_writer.wasm?url';
import {GARAGE,DEFAULT_CELL,CELL_OPTIONS,validCell,zoneGrid,zonePayload,planSvg} from './zones.js';
const $=id=>document.getElementById(id);
prepareZXingModule({overrides:{locateFile:path=>path.endsWith('.wasm')?wasmUrl:path},fireImmediately:true});
const params=new URLSearchParams(location.search);
const requested=Number(params.get('bunka'));
const cell=validCell(requested)?requested:DEFAULT_CELL;
$('cell').replaceChildren(...CELL_OPTIONS.map(value=>{const o=document.createElement('option');o.value=value;o.textContent=`${value} × ${value} m`;o.selected=value===cell;return o;}));
$('only').value=params.get('zony')||'';
const small=params.get('format')==='male';$('format').value=small?'male':'velke';
const ROWS=6,PER_PAGE=4*ROWS;
const OVERVIEW_TEXT='Sklad má 4 oblasti A, B, C, D (čárkovaná hranice). Vchod je v jižní stěně vlevo, v oblasti B mezi B1 a B8. V každé oblasti se zóny číslují jako had po sloupcích zleva doprava: 1 je vlevo dole, první sloupec nahoru, druhý dolů, třetí nahoru a tak dál. Tmavé pásy jsou vnitřní zdi: list zóny pověs na tu stranu zdi, kde zóna leží. Každý list patří do své zóny.';
function el(tag,className,text){const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=text;return e;}
function sheet(className,...children){const s=el('section','sheet '+className);s.append(...children);return s;}
// SVG markup comes only from our own generators (zxing writer, planSvg over generated zone codes).
function svgBox(className,markup){
  const box=el('div',className);box.innerHTML=markup;const svg=box.querySelector('svg');
  // The writer's SVG has only width/height; without a viewBox it would not scale to the printed size.
  if(svg&&!svg.getAttribute('viewBox'))svg.setAttribute('viewBox',`0 0 ${svg.getAttribute('width')} ${svg.getAttribute('height')}`);
  svg?.setAttribute('shape-rendering','crispEdges');
  return box;
}
async function qrSvg(code){const qr=await writeBarcode(zonePayload(cell,code),{format:'QRCode',ecLevel:'M',withQuietZones:true});if(qr.error)throw Error(qr.error);return qr.svg;}
async function render(){
  const grid=zoneGrid(GARAGE.outline,cell);
  const wanted=new Set($('only').value.toUpperCase().split(/[\s,;]+/).filter(Boolean));
  const unknown=[...wanted].filter(code=>!grid.byCode.has(code));
  const zones=grid.zones.filter(z=>!wanted.size||wanted.has(z.code));
  const overview=()=>[el('h2','',`Přehled zón · cca ${cell} m · ${grid.zones.length} zón`),el('p','',OVERVIEW_TEXT),svgBox('plan',planSvg(grid,GARAGE.outline))];
  if(small){
    // Compact sheets: 4 × 6 small tags per A4 (74 zones + overview fit on 4 pages = 2 sheets printed on both sides) (cut along the dashed lines). The overview goes into free rows of the last page.
    const pages=[];
    for(let i=0;i<zones.length;i+=PER_PAGE){
      const page=sheet('compact');
      for(const zone of zones.slice(i,i+PER_PAGE))page.append(sheet('tag',el('p','code',zone.code),svgBox('qr',await qrSvg(zone.code))));
      pages.push(page);
    }
    const last=pages.at(-1),used=Math.ceil((zones.length-(pages.length-1)*PER_PAGE)/4);
    if(!last||ROWS-used<3)pages.push(sheet('overview',...overview()));
    else{const box=sheet('tagplan',...overview());box.style.gridRow=`span ${ROWS-used}`;last.append(box);}
    $('sheets').replaceChildren(...pages);
    $('state').textContent=`Připraveno k tisku: malé štítky (${zones.length} zón, ${pages.length} ${pages.length<5?'strany':'stran'} A4). Štítky na stěnu tiskněte jednostranně, při oboustranném tisku by byla na zadní straně jiná zóna.`+(unknown.length?` Neznámé zóny vynechány: ${unknown.join(', ')}.`:'');
    return;
  }
  const pages=[sheet('overview',el('h2','',`Přehled zón · cca ${cell} m · ${grid.zones.length} zón`),el('p','',OVERVIEW_TEXT),svgBox('plan',planSvg(grid,GARAGE.outline)))];
  for(const zone of zones){
    pages.push(sheet('zone',el('p','label','ZÓNA'),el('p','code',zone.code),svgBox('qr',await qrSvg(zone.code)),el('p','hint',`Naskenujte v aplikaci EAN Scan před skenováním krabic v této zóně · mřížka ${cell} m`),svgBox('mini',planSvg(grid,GARAGE.outline,{highlight:zone.code,codes:false}))));
  }
  $('sheets').replaceChildren(...pages);
  $('state').textContent=`Připraveno k tisku: přehled + listy zón (${zones.length}).`+(unknown.length?` Neznámé zóny vynechány: ${unknown.join(', ')}.`:'');
}
$('options').onsubmit=event=>{event.preventDefault();const next=new URLSearchParams({bunka:$('cell').value});if($('format').value==='male')next.set('format','male');if($('only').value.trim())next.set('zony',$('only').value.trim());location.search=next.toString();};
$('print').onclick=()=>window.print();
render().catch(error=>{$('state').textContent='QR kódy se nepodařilo vytvořit: '+error.message+' Zkuste stránku otevřít s internetem.';});
