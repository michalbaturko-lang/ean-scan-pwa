import './style.css';
import './regaly.css';
import {GARAGE, DEFAULT_CELL, validCell, zoneGrid, planSvg} from './zones.js';
import {filterCatalog, facets, locationsFromScans, mergeLocations, zonesOfItem, parseSku} from './catalog.js';
import {openStore} from './store.js';
import {readEan} from './ean-camera.js';
import {getCode, setCode, pending, currentZoneScans, sharedPositions, importedProducts} from './share.js';
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
// Opened as a panel inside the scanner app: no own header (the panel has the way back).
const embedded = params.get('vlozeno') === '1';
if (embedded) document.documentElement.classList.add('embedded');
const FIELDS = ['q', 'height', 'width', 'depth', 'series', 'finish'];
const LABELS = {height: 'Všechny', width: 'Všechny', depth: 'Všechny', series: 'Všechny řady', finish: 'Vše'};
const numeric = new Set(['height', 'width', 'depth']);
function el(tag, className, text) { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; }
const dims = p => [p.height, p.width, p.depth].every(Boolean) ? `${p.height} × ${p.width} × ${p.depth} cm` : '';
const when = iso => new Date(iso).toLocaleDateString('cs', {day: 'numeric', month: 'numeric', year: 'numeric'});

async function json(url) { const r = await fetch(url, {cache: 'no-cache'}); if (!r.ok) throw Error(url + ' ' + r.status); return r.json(); }
// Live data: with a warehouse code the server's shared positions are the source (the same on every phone) and only
// this phone's not-yet-sent scans are added, marked as waiting. Without a code the phone shows its own scans only.
async function liveData() {
  try {
    await openStore();
    const code = await getCode();
    const products = await importedProducts();
    if (!code) { const {scans, cell} = await currentZoneScans(); return {code: false, cell, server: null, products, local: locationsFromScans(scans, () => true)}; }
    const {list, cell} = await pending();
    const server = await sharedPositions(cell);
    return {code: true, cell, server, products, local: locationsFromScans(list, () => true)};
  } catch (error) { return {code: false, cell: null, server: null, products: {}, local: {}, error: `${error?.name || 'Error'}: ${error?.message || error}`}; }
}

async function finder() {
  const [catalog, snapshot] = await Promise.all([json('./data/regaly.json'), json('./data/polohy.json').catch(() => null)]);
  // The catalogue shows at once; positions are added when the phone's storage and the server answer.
  const live = {pending: true, local: {}, server: null, products: {}, cell: null};
  const snapshotOk = snapshot && snapshot.planId === GARAGE.planId && Object.keys(snapshot.items || {}).length > 0;
  const known = new Set(catalog.items.flatMap(p => p.eans || [p.ean]));
  let locations, extra, items, grid, zonesOf, waiting;
  function refreshData() {
    const serverItems = live.server?.items || {};
    locations = mergeLocations(snapshotOk ? snapshot.items : {}, serverItems, live.local);
    // A zone known only from this phone's unsent scans is "waiting": other phones do not see it yet.
    waiting = new Set(live.code ? Object.entries(live.local).flatMap(([ean, zones]) => zones.filter(z => !(serverItems[ean] || []).some(x => x.zone === z.zone)).map(z => ean + '|' + z.zone)) : []);
    // EANs that are not in the catalogue are still listed (and findable by EAN): with the name and code from an import
    // (this phone's or the server's, the same for every phone), otherwise marked as unknown. Dimensions come from the code.
    const names = {...(live.server?.products || {}), ...live.products};
    extra = [...new Set([...Object.keys(locations), ...Object.keys(names)])].filter(ean => !known.has(ean)).map(ean => {
      const n = names[ean], p = n?.sku ? parseSku(n.sku) : null;
      return n ? {sku: n.sku || '', ean, eans: [ean], name: n.name, series: p?.series || '', height: p?.height ?? null, width: p?.width ?? null, depth: p?.depth ?? null,
        shelves: p?.shelves ?? null, load: p?.load ?? null, finish: p?.finish || '', colour: p?.colour || '', imported: true}
        : {sku: '', ean, eans: [ean], name: `EAN ${ean} · není v katalogu e-shopu`, series: '', height: null, width: null, depth: null, shelves: null, load: null, finish: '', colour: '', unknown: true};
    });
    items = [...extra, ...catalog.items];
    grid = zoneGrid(GARAGE.outline, live.cell ?? DEFAULT_CELL);
    zonesOf = new Map(items.map(p => [p, zonesOfItem(p, locations)]));
    const located = catalog.items.filter(p => zonesOf.get(p).length).length;
    const source = live.pending ? 'Načítám polohy…'
      : live.error ? `Polohy z tohoto telefonu se nepodařilo načíst (${live.error}).`
      : !live.code ? (snapshotOk ? `Polohy regálů uložené v aplikaci, stav k ${new Date(snapshot.stateAt || snapshot.generatedAt).toLocaleDateString('cs')}, a scany z tohoto telefonu. Novější scany z ostatních telefonů uvidíte po zadání kódu skladu níže.`
        : `Sdílení se skladem je vypnuté: vidíte jen scany z tohoto telefonu (${standalone ? 'aplikace z plochy' : 'prohlížeč'}). Zadejte kód skladu níže.`)
      : live.server?.live ? `Sdílené polohy ze serveru (stejné na všech telefonech), aktualizováno ${new Date(live.server.generatedAt).toLocaleTimeString('cs')}.`
      : `Server nedostupný (${live.server?.error || 'bez připojení'}) – zobrazuji poslední stažené polohy${live.server?.generatedAt ? ' z ' + new Date(live.server.generatedAt).toLocaleString('cs') : ''}.`;
    $('dataInfo').textContent = `${source}${waiting.size ? ` Čeká na odeslání z tohoto telefonu: ${waiting.size} ${waiting.size === 1 ? 'poloha' : 'polohy'} (ostatní je zatím nevidí).` : ''} Katalog: ${catalog.items.length} druhů regálů, polohu má ${located}.` + (extra.length ? ` Mimo katalog: ${extra.length} (${extra.filter(p => p.imported).length} z importu).` : '');
    $('codeForm').hidden = live.pending || live.code;
  }
  async function reload() { Object.assign(live, {error: null, server: null}, await liveData(), {pending: false}); refreshData(); render(); }
  refreshData();

  const f = facets(catalog.items);
  for (const key of FIELDS.slice(1)) $(key).replaceChildren(new Option(LABELS[key], ''), ...f[key].map(v => new Option(numeric.has(key) ? `${v} cm` : v, String(v))));
  for (const key of FIELDS) if (params.has(key)) $(key).value = params.get(key);
  $('located').checked = params.get('jenSkladem') === '1';

  let selected = params.get('vyber') || null;
  const read = () => Object.fromEntries(FIELDS.map(k => [k, numeric.has(k) ? Number($(k).value) || null : $(k).value]));
  function render() {
    const query = read(), list = filterCatalog(items, {...query, located: $('located').checked}, locations)
      .sort((a, b) => (zonesOf.get(b).length ? 1 : 0) - (zonesOf.get(a).length ? 1 : 0));
    if (selected && !list.some(p => p.sku + p.ean === selected)) selected = null;
    const next = new URLSearchParams();
    for (const k of FIELDS) if ($(k).value) next.set(k, $(k).value);
    if ($('located').checked) next.set('jenSkladem', '1');
    if (embedded) next.set('vlozeno', '1');
    if (selected) next.set('vyber', selected);
    history.replaceState(null, '', next.size ? '?' + next : location.pathname);

    const filtered = FIELDS.some(k => $(k).value) || $('located').checked;
    // With tens of thousands of imported EANs only the first rows are drawn (phones stay fast); the map still shows all.
    const SHOWN = 200;
    $('count').textContent = (list.length ? `Nalezeno ${list.length} ${list.length === 1 ? 'druh' : list.length < 5 ? 'druhy' : 'druhů'} regálů.` : 'Nic nenalezeno. Zkuste méně filtrů.') + (list.length > SHOWN ? ` Zobrazuji prvních ${SHOWN}, upřesněte hledání (název, rozměr nebo EAN).` : '');
    $('results').replaceChildren(...list.slice(0, SHOWN).map(p => {
      const id = p.sku + p.ean, zones = zonesOf.get(p);
      const li = el('li', id === selected ? 'selected' : '');
      const button = el('button', 'item'); button.type = 'button'; button.setAttribute('aria-pressed', String(id === selected));
      button.append(el('b', '', p.name), el('span', 'meta', [dims(p), p.shelves && `${p.shelves} polic`, p.load && `${p.load} kg`, p.finish, p.colour].filter(Boolean).join(' · ')), el('span', 'sku', p.unknown ? 'Rozměr neznámý – najdete ho podle EAN' : `${p.sku ? p.sku + ' · ' : ''}EAN ${(p.eans || [p.ean]).join(', ') || '–'}${p.imported ? ' · z importu' : ''}`));
      const where = el('span', 'zones');
      if (zones.length) where.append(...zones.map(z => { const w = (p.eans || [p.ean]).some(e => waiting.has(e + '|' + z.zone)); const c = el('span', w ? 'chip waiting' : 'chip', w ? z.zone + ' · čeká na odeslání' : z.zone); return c; }));
      else where.append(el('span', 'unknown', 'Poloha zatím neznámá'));
      button.append(where);
      button.onclick = () => { selected = selected === id ? null : id; render(); if (selected) $('plan').scrollIntoView({behavior: 'smooth', block: 'center'}); };
      li.append(button); return li;
    }));

    let highlight = [], text;
    if (selected) {
      const p = items.find(x => x.sku + x.ean === selected), zones = zonesOf.get(p);
      highlight = zones.map(z => z.zone);
      text = zones.length ? `${p.name}: zóna ${zones.map(z => `${z.zone} (naposledy ${when(z.at)})`).join(', ')}.` : `${p.name}: poloha zatím neznámá. Ve skladu ho nikdo nenaskenoval v zóně.`;
    } else if (filtered) {
      highlight = [...new Set(list.flatMap(p => zonesOf.get(p).map(z => z.zone)))];
      text = highlight.length ? `Vyhledané regály leží v zónách: ${highlight.sort().join(', ')}. Klepněte na regál pro jeho místo.` : 'Vyhledané regály zatím nemají polohu.';
    } else {
      // No filter: show every zone that holds something, so the map is never empty when scans exist.
      highlight = [...new Set(Object.values(locations).flatMap(zones => zones.map(z => z.zone)))];
      text = highlight.length ? `Naskenované regály leží v zónách: ${highlight.sort().join(', ')}. Vyberte rozměr nebo klepněte na regál.` : 'Zatím nic naskenovaného. Vyberte rozměr nebo napište, co hledáte.';
    }
    const unknownZones = highlight.filter(c => !grid.byCode.has(c));
    // planSvg markup comes only from our generator over generated zone codes.
    $('plan').innerHTML = planSvg(grid, GARAGE.outline, {highlight, hiFill: '#f2c14e', hiText: '#102d29'});
    $('selection').textContent = text + (unknownZones.length ? ` Zóny ${unknownZones.join(', ')} na mapě nejsou (jiná velikost zón).` : '');
  }
  // Scan an EAN from a box: the camera reads it, the search is filled and the product (if known) is selected on the map.
  let scanning = null;
  async function scanEan() {
    if (scanning) return;
    scanning = new AbortController();
    $('eanCamera').hidden = false; $('eanCamera').classList.remove('found'); $('eanHint').textContent = 'Spouštím kameru…'; $('scanEan').disabled = true;
    $('eanCamera').scrollIntoView({behavior: 'smooth', block: 'center'});
    try {
      const reading = readEan($('eanVideo'), {signal: scanning.signal});
      $('eanHint').textContent = 'Namiřte kameru na čárový kód na krabici';
      const ean = await reading;
      if (!ean) return;
      $('eanCamera').classList.add('found'); navigator.vibrate?.(80);
      for (const k of FIELDS) $(k).value = ''; $('located').checked = false; $('q').value = ean;
      const hit = items.find(p => (p.eans || [p.ean]).includes(ean));
      selected = hit ? hit.sku + hit.ean : null;
      render();
      if (!hit) $('selection').textContent = `EAN ${ean} není v katalogu a nikdo ho zatím nenaskenoval v zóně.`;
      $('plan').scrollIntoView({behavior: 'smooth', block: 'center'});
    } catch (error) {
      $('selection').textContent = 'Skenování EAN nejde spustit: ' + (error.name === 'NotAllowedError' ? 'povolte přístup ke kameře v nastavení prohlížeče.' : error.message);
    } finally { scanning = null; $('eanCamera').hidden = true; $('scanEan').disabled = false; }
  }
  $('scanEan').addEventListener('click', scanEan);
  $('eanClose').addEventListener('click', () => scanning?.abort());
  document.addEventListener('visibilitychange', () => { if (document.hidden) scanning?.abort(); });
  $('filters').addEventListener('input', render);
  $('filters').addEventListener('submit', e => { e.preventDefault(); $('q').blur(); });
  $('filters').addEventListener('reset', () => setTimeout(() => { selected = null; render(); }));
  render();
  $('codeForm').addEventListener('submit', async e => { e.preventDefault(); await setCode($('codeInput').value); $('codeInput').value = ''; await reload(); });
  reload();
  // Keep the view current while it is open, so every phone shows the same as the server.
  setInterval(() => { if (!document.hidden) reload(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
}

// A4 sheet with one QR code that opens this page (for the warehouse wall / workers' phones).
async function qrSheet() {
  $('finder').hidden = true; $('qrSheet').hidden = false;
  const url = location.origin + location.pathname;
  const [{prepareZXingModule, writeBarcode}, {default: wasmUrl}] = await Promise.all([import('zxing-wasm/writer'), import('zxing-wasm/writer/zxing_writer.wasm?url')]);
  prepareZXingModule({overrides: {locateFile: path => path.endsWith('.wasm') ? wasmUrl : path}, fireImmediately: true});
  const qr = await writeBarcode(url, {format: 'QRCode', ecLevel: 'M', withQuietZones: true});
  if (qr.error) throw Error(qr.error);
  const box = el('div', 'qr'); box.innerHTML = qr.svg; // SVG from the zxing writer, content = our own URL.
  const svg = box.querySelector('svg'); if (svg && !svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${svg.getAttribute('width')} ${svg.getAttribute('height')}`);
  const print = el('button', 'noprint', 'Tisknout'); print.onclick = () => window.print();
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
  const sheet = el('section', 'sheet');
  sheet.append(el('p', 'label', 'SKLAD'), el('p', 'title', 'Najdi regál'), box, el('p', 'hint', 'Naskenujte fotoaparátem telefonu. Vyberte rozměr nebo název a mapa ukáže zónu, kde regál leží.'), el('p', 'url', url));
  $('qrSheet').append(print, sheet);
  if (local) $('qrSheet').prepend(el('p', 'warn noprint', 'Pozor: tato adresa je místní (počítač v síti) a může se změnit. Pro trvalý list ji vytiskněte až z ostré adresy aplikace.'));
}

const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
$('build').textContent = `${standalone ? 'aplikace z plochy' : 'v prohlížeči'} · v0.6 · ${__BUILD__}`;
if ('serviceWorker' in navigator) {
  if (navigator.serviceWorker.controller) { let reloaded = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } }); }
  if (import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').then(r => r.update()).catch(() => {});
}
(params.get('tisk') === 'qr' ? qrSheet() : finder()).catch(error => { $('count').textContent = 'Nepodařilo se načíst data: ' + error.message; $('qrSheet').textContent = 'QR kód se nepodařilo vytvořit: ' + error.message; });
