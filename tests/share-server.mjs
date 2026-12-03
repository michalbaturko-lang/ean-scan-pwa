// Local stand-in for the Vercel site: serves dist/ and the same API handler as api/*.js, with an in-memory store.
// The shipped positions (data/polohy.json) are served empty unless snapshot: true, so tests see only their own scans. Used by tests/share-browser.mjs; can also be run by hand: node tests/share-server.mjs 4180 kod-skladu
import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {join, normalize, extname} from 'node:path';
import {handle, memoryStore} from '../server/sync.js';

const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml'};
export function startShareServer({port = 4180, code = 'sklad-test-1234', root = 'dist', snapshot = false} = {}) {
  const store = memoryStore(), base = normalize(root);
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      if (url.pathname.startsWith('/api/')) {
        const chunks = []; for await (const c of req) chunks.push(c);
        const body = chunks.length ? Buffer.concat(chunks) : undefined;
        const response = await handle(new Request(url, {method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body}), store, code);
        res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); return;
      }
      let path = decodeURIComponent(url.pathname); if (path.endsWith('/')) path += 'index.html';
      if (!snapshot && path === '/data/polohy.json') { res.writeHead(200, {'Content-Type': TYPES['.json'], 'Cache-Control': 'no-cache'}); res.end('{"planId":"","items":{}}'); return; }
      const file = normalize(join(base, path));
      if (!file.startsWith(base) || !(await stat(file)).isFile()) throw Error('404');
      res.writeHead(200, {'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache'}); res.end(await readFile(file));
    } catch { res.writeHead(404).end('Nenalezeno'); }
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({server, store, url: `http://127.0.0.1:${port}`, close: () => new Promise(r => server.close(r))})));
}
if (process.argv[1]?.endsWith('share-server.mjs')) {
  const s = await startShareServer({port: Number(process.argv[2] || 4180), code: process.argv[3] || 'sklad-test-1234'});
  console.log('Sdílení (test) běží na', s.url);
}
