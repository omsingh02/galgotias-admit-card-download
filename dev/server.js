// Local demo: serves public/ and the relay, with a fake portal. `npm run demo`, then open http://localhost:3000 (code 123456).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from '../lib/relay.js';
import { mockPortal } from './mock-portal.js';

process.env.APP_TOKEN ||= 'demo-app-token';
globalThis.fetch = mockPortal();
const root = fileURLToPath(new URL('../public/', import.meta.url));
const csp = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url))).headers[0].headers;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

http.createServer(async (req, res) => {
  for (const { key, value } of csp) res.setHeader(key, value);
  if (req.url === '/api/relay' && req.method === 'POST') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await handle(new Request(`http://${req.headers.host}/api/relay`, { method: 'POST', headers: { origin: req.headers.origin || '', 'content-type': req.headers['content-type'] || '' }, body: Buffer.concat(chunks) }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  const file = join(root, normalize(req.url.split('?')[0]).replace(/^(\.\.[/\\])+/, ''));
  try {
    const path = file.endsWith('/') || file === root ? join(root, 'index.html') : file;
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' }); res.end(await readFile(path));
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(process.env.PORT || 3000, () => console.log(`Demo on http://localhost:${process.env.PORT || 3000}  (sign-in code 123456)`));
