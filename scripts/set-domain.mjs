// Usage: npm run set-domain https://your-domain.com
// Rewrites the canonical URL, social tags, sitemap and robots.txt to your real domain.
import { readFileSync, writeFileSync } from 'node:fs';
const next = (process.argv[2] || '').replace(/\/+$/, '');
if (!/^https:\/\/[^/\s]+$/.test(next)) { console.log('Usage: npm run set-domain https://your-domain.com'); process.exit(1); }
const html = readFileSync('public/index.html', 'utf8');
const old = html.match(/rel="canonical" href="(https:\/\/[^"/]+)\/"/)?.[1];
if (!old) { console.log('Canonical tag not found.'); process.exit(1); }
for (const f of ['public/index.html', 'public/sitemap.xml', 'public/robots.txt']) writeFileSync(f, readFileSync(f, 'utf8').replaceAll(old, next));
console.log(`Domain changed from ${old} to ${next}`);
