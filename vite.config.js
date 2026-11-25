import { defineConfig } from 'vite';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
// Build stamp shown in the app, so it is visible which version a phone actually runs.
const BUILD = new Date().toLocaleString('cs-CZ',{timeZone:'Europe/Prague',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}).replace(/\s+/g,' ');
export default defineConfig({base:'./', define:{__BUILD__:JSON.stringify(BUILD)}, build:{assetsInlineLimit:0, rollupOptions:{input:{main:'index.html', zony:'zony.html', regaly:'regaly.html'}}}, worker:{format:'es'}, plugins:[{name:'offline-shell', closeBundle() {
  const files = readdirSync('dist',{recursive:true}).filter(p => /\.(html|js|css|wasm|png|webmanifest|json)$/.test(p) && p !== 'sw.js' && !p.includes('zxing_writer'));  // The print page's QR writer is not precached on phones.
  const hash = createHash('sha256'); files.forEach(p=>hash.update(readFileSync('dist/'+p)));
  const version = 'ean-'+hash.digest('hex').slice(0,12);
  writeFileSync('dist/sw.js', `const CACHE=${JSON.stringify(version)}, FILES=${JSON.stringify(files.map(p=>'./'+p))};
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ean-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return; e.respondWith(caches.open(CACHE).then(async c=>{const hit=await c.match(e.request,{ignoreVary:true,ignoreSearch:e.request.mode==='navigate'}); if(hit)return hit; try{return await fetch(e.request)}catch(err){if(e.request.mode==='navigate')return c.match('./index.html');throw err}}))});`);
}}]});
