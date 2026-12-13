import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../lib/relay.js';
import * as P from '../public/core.js';

process.env.APP_TOKEN = 'app-secret';
const jwt = c => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.y`;
const req = (body, origin = 'https://a.test', extra = {}) => new Request('https://a.test/api/relay', { method: 'POST', headers: { origin, 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });
let seen = [], reply = () => new Response('{}');
const portal = async (url, init) => { seen.push([url, init]); return reply(url, init); };

test('relay rules', async () => {
  globalThis.fetch = portal;
  assert.equal((await handle(req({ path: 'users/login', data: {} }, 'https://evil.test'))).status, 403);
  assert.equal((await handle(req({ path: 'users/login', data: {} }, 'https://a.test', { 'sec-fetch-site': 'cross-site' }))).status, 403);
  assert.equal((await handle(req({ path: 'other', data: {}, token: 't' }))).status, 404);
  assert.equal(seen.length, 0);
  await handle(req({ path: 'users/login', data: {}, token: 'ignored' }));
  assert.equal(seen[0][1].headers.authorization, 'app-secret');
  assert.equal(seen[0][1].headers.origin, undefined);
  await handle(req({ path: 'corecampus/quiz/save_class_Feedback_Sha.php', data: {}, token: jwt({ client_id: 'ABC' }) }));
  assert.ok(seen[1][0].startsWith('https://abc.icloudems.com/'));
  assert.equal((await handle(req({ path: 'corecampus/quiz/save_class_Feedback_Sha.php', data: {}, token: jwt({ client_id: 'evil.com/' }) }))).status, 401);
  reply = () => new Response(null, { status: 302, headers: { location: 'https://evil.test' } });
  assert.equal((await handle(req({ path: 'users/login', data: {} }))).status, 502);
});

test('feedback then PDF, end to end through the relay', async () => {
  const actions = [];
  reply = (url, init) => {
    const body = init.headers['content-type'].includes('json') ? JSON.parse(init.body) : Object.fromEntries(new URLSearchParams(init.body));
    actions.push(body.action || body.method);
    if (body.action === 'index') return Response.json({ status: 1, Subjects: [{ SubId: 7, EmpID: 9, LectType: 'PP' }], THQuestion: [{ qId: 1, q_type_m: 'Rating' }] });
    if (body.action === 'printMe') return new Response('junk%PDF-1.4\n%%EOF');
    if (body.method === 'SubmitForm') return Response.json({ finalClassListArray: [{}] });
    return Response.json({ status: 'success' });
  };
  globalThis.fetch = (url, init) => url === '/api/relay' ? handle(req(JSON.parse(init.body))) : portal(url, init);
  const s = { token: jwt({ client_id: 'abc' }), client: 'abc', admno: '1', br: '1', year: '2026', classId: '3' };
  const steps = [];
  await P.submitTurn(s, '1', '4', '', st => steps.push(st));
  assert.deepEqual(steps, ['index', 'save', 'finalize']);
  assert.deepEqual(actions, ['index', 'InsertData', 'FinalSubmit']);
  const bytes = await P.pdf(s, { session: 'a', classId: '3', exam: 'e' });
  assert.equal(Buffer.from(bytes).toString(), '%PDF-1.4\n%%EOF');
});

test('contact helpers', () => {
  assert.equal(P.normalizeContact(' 98765 43210 '), '9876543210');
  assert.equal(P.normalizeContact('+91 98765-43210'), '9876543210');
  assert.equal(P.normalizeContact('09876543210'), '9876543210');
  assert.equal(P.normalizeContact('919876543210'), '9876543210');
  assert.equal(P.normalizeContact(' A@College.edu '), 'A@College.edu');
  assert.ok(P.isContact('+919876543210') && P.isContact('a@b.co') && !P.isContact('12345') && !P.isContact('a@b'));
  assert.equal(P.maskContact('9876543210'), '••••••3210');
  assert.equal(P.maskContact('aarav@college.edu'), 'a•••@college.edu');
  assert.equal(P.deviceId().length, 64);
});

test('demo portal drives the whole flow through the relay', async () => {
  const { mockPortal } = await import('../dev/mock-portal.js');
  const upstream = mockPortal({ delay: 0 });
  globalThis.fetch = (url, init) => url === '/api/relay' ? handle(req(JSON.parse(init.body))) : upstream(url, init);
  const login = { contact: '9876543210', deviceid: 'd', appversion: '3.2.4' };
  const bad = await P.call('users/login/validate', { ...login, otp: '000000' }, { retry: false });
  assert.equal(P.find(bad, 'access_token'), undefined);
  const token = P.find(await P.call('users/login/validate', { ...login, otp: '123456' }, { retry: false }), 'access_token');
  const s = await P.student(token);
  assert.equal(s.name, 'Aarav Sharma');
  const o = await P.options(s);
  assert.equal(o.exams.find(e => e[0] === o.exam)[1], 'ETE (End Term)');
  const turns = await P.openTurns(s);
  assert.equal(turns.length, 2);
  for (const t of turns) await P.submitTurn(s, t.tp, '5', '');
  assert.equal((await P.openTurns(s)).length, 0);
  const bytes = await P.pdf(s, { session: o.session, classId: o.classId, exam: o.exam });
  assert.equal(Buffer.from(bytes).subarray(0, 8).toString(), '%PDF-1.4');
});

test('stats and badges aggregate anonymously without PII', async () => {
  const { recordStudent, recordDownload, getStats } = await import('../lib/stats.js');
  const { GET } = await import('../api/stats.js');
  const seenHll = new Set();
  const kv = new Map();
  const fakePipe = () => {
    const ops = [];
    return {
      pfadd: (k, v) => ops.push(() => { seenHll.add(`${k}:${v}`); return 1; }),
      incr: k => ops.push(() => { const n = (kv.get(k) || 0) + 1; kv.set(k, n); return n; }),
      pfcount: k => ops.push(() => [...seenHll].filter(x => x.startsWith(`${k}:`)).length),
      get: k => ops.push(() => kv.get(k) ?? null),
      exec: async () => ops.map(fn => fn()),
    };
  };
  const fakeRedis = {
    pipeline: fakePipe,
    incr: async k => { const n = (kv.get(k) || 0) + 1; kv.set(k, n); return n; },
  };
  await recordStudent('25SCSE1010285', true, fakeRedis);
  await recordStudent('25SCSE1010285', false, fakeRedis);
  await recordStudent('25SCSE1010999', true, fakeRedis);
  await recordDownload(fakeRedis);
  for (const v of seenHll) assert.ok(!v.includes('25SCSE'), 'raw admno must never be stored');
  const snap = await getStats(fakeRedis);
  assert.deepEqual(snap, { users: 2, logins: 2, downloads: 1 });
  const r = await GET(new Request('https://a.test/api/stats?badge=users'));
  const badge = await r.json();
  assert.equal(badge.schemaVersion, 1);
  assert.equal(badge.label, 'students');
});

test('ported v2.0.1 safety checks: exp token, ETE matching, class row selection, truncated PDF', async () => {
  await assert.rejects(
    () => P.student(jwt({ client_id: 'abc', exp: Math.floor(Date.now() / 1000) - 60 })),
    err => err.status === 401,
  );

  const s = { token: jwt({ client_id: 'abc' }), client: 'abc', admno: '1', br: '1', year: '2026', classId: '3' };

  let pdfPayload = '%PDF-1.4\n%%EOF';
  let pickedClass;
  globalThis.fetch = async (url, init) => {
    if (url === '/api/relay') return handle(req(JSON.parse(init.body)));
    const b = init.headers['content-type'].includes('json') ? JSON.parse(init.body) : Object.fromEntries(new URLSearchParams(init.body));
    if (b.method === 'showSemester') return Response.json({ sessionNameStore: [{ sessionNameStore: '2026-27 ODD' }] });
    if (b.method === 'showClasses') return Response.json({ selectedClassNameArray: [{ class_id: 3, sem_disp_name: 'Sem 3' }] });
    if (b.method === 'showSession') return Response.json({ examNameArray: [{ id: 'A', componentName: 'Complete Review' }, { id: 'B', componentName: 'ETE_MAIN' }] });
    if (b.method === 'SubmitForm') return Response.json({ finalClassListArray: [{ class_id: '2', print_type: 'wrong' }, { class_id: '3', print_type: 'right' }] });
    if (b.action === 'printMe') { pickedClass = b.class_id; return new Response(pdfPayload); }
    return Response.json({});
  };

  const o = await P.options(s);
  assert.equal(o.exam, 'B');
  await P.pdf(s, { session: '2026-27 ODD', classId: '3', exam: 'B' });
  assert.equal(pickedClass, '3');

  pdfPayload = '%PDF-1.4 truncated-without-eof';
  await assert.rejects(() => P.pdf(s, { session: '2026-27 ODD', classId: '3', exam: 'B' }), /incomplete PDF/i);
});
