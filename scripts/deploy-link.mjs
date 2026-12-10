// Prints the one-click Vercel deploy link for this repo's GitHub remote.
import { execSync } from 'node:child_process';
let url = '';
try { url = execSync('git remote get-url origin', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
const m = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
if (!m) { console.log('No GitHub remote yet. Run:\n  gh repo create admit-card --public --source=. --push\nthen run this again.'); process.exit(1); }
const q = new URLSearchParams({ 'repository-url': `https://github.com/${m[1]}`, 'project-name': 'admit-card', 'repository-name': 'admit-card', env: 'APP_TOKEN', envDescription: 'Portal app token (kept on the server, never sent to browsers)' });
console.log(`https://vercel.com/new/clone?${q}`);
