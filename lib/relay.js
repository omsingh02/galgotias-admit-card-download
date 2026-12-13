// The only server code: an allow-listed pass-through to the portal (the browser cannot be assumed to reach it directly).
import { checkRateLimit, recordDownload, recordStudent } from './stats.js';

const T = 'corecampus/';
export const ADMIT = T + 'student/grades/new/save/admitCardController.php';
export const PRINT = T + 'admin/reports/new/save/cutlist_reportSave.php';
export const SAVE = T + 'quiz/save_class_Feedback_Sha.php';
const LOGIN = ['users/login', 'users/login/validate'];
const PERSONAL = 'users/personaldetails';
const API = [...LOGIN, PERSONAL];
const TENANT = [ADMIT, PRINT, SAVE];
const fail = (status, error) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

const findKey = (o, key) => {
  if (!o || typeof o !== 'object') return;
  if (!Array.isArray(o) && o[key] != null && o[key] !== '') return o[key];
  for (const v of Object.values(o)) {
    const hit = findKey(v, key);
    if (hit !== undefined) return hit;
  }
};

const admnoFromToken = tok => {
  try {
    return JSON.parse(Buffer.from(String(tok).split('.')[1], 'base64url')).admno;
  } catch { return ''; }
};

const hasPdfHeader = buf => {
  const limit = Math.min(buf.length - 4, 1024);
  for (let i = 0; i <= limit; i++) {
    if (buf[i] === 37 && buf[i + 1] === 80 && buf[i + 2] === 68 && buf[i + 3] === 70) return true;
  }
  return false;
};

const hasPdfEof = buf => {
  const from = Math.max(0, buf.length - 2048);
  for (let i = buf.length - 5; i >= from; i--) {
    if (buf[i] === 37 && buf[i + 1] === 37 && buf[i + 2] === 69 && buf[i + 3] === 79 && buf[i + 4] === 70) return true;
  }
  return false;
};

export async function handle(req) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('host') || new URL(req.url).host;
  if (req.method !== 'POST') return fail(405, 'POST only');
  const sfs = req.headers.get('sec-fetch-site');
  if (sfs && sfs !== 'same-origin') return fail(403, 'Cross-origin request blocked');
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return fail(403, 'Cross-origin request blocked');
  if (!(req.headers.get('content-type') || '').startsWith('application/json')) return fail(415, 'JSON only');
  const raw = await req.text();
  if (raw.length > 65536) return fail(413, 'Request too large');
  let path, data, form, token;
  try { ({ path, data, form, token } = JSON.parse(raw)); } catch { return fail(400, 'Bad JSON'); }
  if (!data || typeof data !== 'object') return fail(400, 'Missing data');

  let base = 'https://api.icloudems.com/', auth = token;
  if (LOGIN.includes(path)) {
    auth = process.env.APP_TOKEN;
    if (!auth) return fail(500, 'APP_TOKEN is not set on the server');
  } else {
    if (typeof token !== 'string' || !token) return fail(401, 'Sign in again');
    if (TENANT.includes(path)) {
      let id;
      try { id = JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).client_id; } catch {}
      if (!/^[A-Za-z0-9-]{1,40}$/.test(id || '')) return fail(401, 'Sign in again');
      base = `https://${id.toLowerCase()}.icloudems.com/`;
    } else if (!API.includes(path)) return fail(404, 'Unknown route');
  }

  const rl = await checkRateLimit(req, LOGIN.includes(path));
  if (!rl.allowed) return fail(429, 'Too many requests right now. Wait a minute and try again.');

  try {
    const up = await fetch(base + path, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(25000),
      headers: {
        accept: 'application/json, text/plain, */*', authorization: auth, referer: path,
        'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      },
      body: form ? new URLSearchParams(data).toString() : JSON.stringify(data),
    });
    if (up.status >= 300 && up.status < 400) return fail(502, 'Portal redirect refused');

    if (up.status === 200 && (path === 'users/login/validate' || path === PERSONAL || path === PRINT)) {
      const buf = new Uint8Array(await up.arrayBuffer());
      if (path === PRINT) {
        if (hasPdfHeader(buf) && hasPdfEof(buf)) await recordDownload();
      } else {
        try {
          const body = JSON.parse(Buffer.from(buf).toString('utf8'));
          const admno = path === 'users/login/validate'
            ? admnoFromToken(findKey(body, 'access_token'))
            : (admnoFromToken(token) || findKey(body, 'admno'));
          if (admno) await recordStudent(String(admno), path === 'users/login/validate');
        } catch {}
      }
      return new Response(buf, { status: up.status, headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' } });
    }

    return new Response(up.body, { status: up.status, headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' } });
  } catch { return fail(502, 'Could not reach the portal'); }
}
