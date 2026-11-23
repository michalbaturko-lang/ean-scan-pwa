import { defineConfig } from 'vite';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
export default defineConfig({base:'./', build:{assetsInlineLimit:0}, worker:{format:'es'}, plugins:[{name:'offline-shell', closeBundle() {
  const files = readdirSync('dist',{recursive:true}).filter(p => /\.(html|js|css|wasm|png|webmanifest)$/.test(p) && p !== 'sw.js');
  const hash = createHash('sha256'); files.forEach(p=>hash.update(readFileSync('dist/'+p)));
  const version = 'ean-'+hash.digest('hex').slice(0,12);
  writeFileSync('dist/sw.js', `const CACHE=${JSON.stringify(version)}, FILES=${JSON.stringify(files.map(p=>'./'+p))};
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ean-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return; e.respondWith(caches.open(CACHE).then(async c=>{const hit=await c.match(e.request,{ignoreVary:true}); if(hit)return hit; try{return await fetch(e.request)}catch(err){if(e.request.mode==='navigate')return c.match('./index.html');throw err}}))});`);
}}]});
