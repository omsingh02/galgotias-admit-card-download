import * as P from './core.js';
const $ = id => document.getElementById(id);
const STAGE = { 'contact-form': 1, 'otp-form': 2, 'card-form': 3 };
const RESEND_SECONDS = 30;
const IDLE_MS = 10 * 60 * 1000;
let me, login, pending = [], busy = false, resendAt = 0, resendTimer, idleTimer, lastActive = Date.now(), lastPdf = null, webOtpAbort = null;
let flowId = 0, optionsSeq = 0, fbStopRequested = false, fbActive = false, autoDownloaded = false, optionsReady = Promise.resolve(false);

// ---------- small UI helpers ----------
const say = text => { $('status').textContent = text; };
const clearAlert = () => { $('alert').hidden = true; };
function fail(text, retry) {
  $('alert-text').textContent = text;
  $('alert-retry').hidden = !retry;
  $('alert-retry').onclick = retry ? () => { clearAlert(); retry(); } : null;
  $('alert').hidden = false;
}
function stage(id, focusId) {
  for (const f of Object.keys(STAGE)) $(f).hidden = f !== id;
  const n = STAGE[id];
  $('ticket').dataset.stage = n;
  document.querySelectorAll('.steps li').forEach((li, i) => {
    li.classList.toggle('is-done', i + 1 < n);
    li.classList.toggle('is-current', i + 1 === n);
    if (i + 1 === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  $('out').hidden = id !== 'card-form';
  clearAlert(); say('');
  requestAnimationFrame(() => ($(focusId) || $(id).querySelector('.title'))?.focus({ preventScroll: false }));
}
const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || '' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Runs one foreground action: locks controls while running and surfaces readable errors.
async function run(task, { busyText = '', button } = {}) {
  if (busy) return false;
  busy = true; clearAlert(); $('done').hidden = true; say(busyText);
  const form = document.querySelector('form:not([hidden])');
  const box = form?.querySelector('fieldset.lock');
  const focusId = document.activeElement?.id;
  if (box) box.disabled = true;
  button?.setAttribute('aria-busy', 'true');
  $('out').disabled = true;
  let ok = false;
  try { await task(); ok = true; }
  catch (e) {
    if (e.status === 401 && me) { endSession(); stage('contact-form', 'contact'); fail('Your session expired. Please sign in again.'); }
    else { say(''); fail(e.message || 'Something went wrong. Try again.', e.retryLoad ? () => run(() => loadOptions(), { busyText: 'Loading…' }) : undefined); }
  } finally {
    busy = false;
    if (box) box.disabled = false;
    button?.removeAttribute('aria-busy');
    $('out').disabled = false;
    if (form && !form.hidden && focusId && document.activeElement === document.body) $(focusId)?.focus();
  }
  return ok;
}

function abortWebOtp() {
  if (webOtpAbort) { webOtpAbort.abort(); webOtpAbort = null; }
}
function startWebOtp() {
  if (!('OTPCredential' in window) || !navigator.credentials?.get) return;
  abortWebOtp();
  webOtpAbort = new AbortController();
  const ac = webOtpAbort;
  navigator.credentials.get({ otp: { transport: ['sms'] }, signal: ac.signal })
    .then(c => {
      if (!c?.code || ac.signal.aborted) return;
      $('otp').value = String(c.code).replace(/\D/g, '').slice(0, 6);
      if ($('otp').value.length === 6) $('otp-form').requestSubmit();
    })
    .catch(() => {})
    .finally(() => { if (webOtpAbort === ac) webOtpAbort = null; });
}
function armIdle() {
  lastActive = Date.now();
  clearTimeout(idleTimer);
  if (me) {
    idleTimer = setTimeout(() => {
      if (!me) return;
      endSession();
      stage('contact-form', 'contact');
      fail('Session cleared after 10 minutes of inactivity.');
    }, IDLE_MS);
  }
}
function endSession() {
  abortWebOtp();
  clearTimeout(idleTimer);
  flowId++;
  optionsSeq++;
  fbStopRequested = true;
  fbActive = false;
  autoDownloaded = false;
  sessionStorage.clear(); me = null; pending = [];
  if (lastPdf) URL.revokeObjectURL(lastPdf.url);
  lastPdf = null;
}

// ---------- step 1: contact ----------
async function sendCode(contact) {
  if (!P.isContact(contact)) throw new Error('Enter a 10-digit mobile number or your college email.');
  if (!login || login.contact !== contact) login = { contact, lastmodifiedby: contact, deviceid: P.deviceId(), appversion: '3.2.4' };
  await P.call('users/login', { method: contact.includes('@') ? 'email' : 'phone', ...login }, { retry: false });
}
function startResendTimer() {
  resendAt = Date.now() + RESEND_SECONDS * 1000;
  clearInterval(resendTimer);
  const tick = () => {
    const left = Math.ceil((resendAt - Date.now()) / 1000);
    $('resend').disabled = left > 0;
    $('resend').textContent = left > 0 ? `Resend code in ${left}s` : 'Resend code';
    if (left <= 0) clearInterval(resendTimer);
  };
  tick(); resendTimer = setInterval(tick, 500);
}
$('contact-form').onsubmit = async e => {
  e.preventDefault();
  const contact = P.normalizeContact($('contact').value);
  const ok = await run(() => sendCode(contact), { busyText: 'Sending code…', button: e.submitter });
  if (!ok) return $('contact').focus();
  $('sent-to').textContent = P.maskContact(contact);
  $('otp').value = '';
  stage('otp-form', 'otp');
  startResendTimer();
  startWebOtp();
};

// ---------- step 2: OTP ----------
$('otp').oninput = e => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
  if (e.target.value.length === 6) $('otp-form').requestSubmit();
};
$('otp-form').onsubmit = async e => {
  e.preventDefault();
  abortWebOtp();
  const otp = $('otp').value.trim();
  const ok = await run(async () => {
    if (!/^\d{6}$/.test(otp)) throw new Error('Enter the 6-digit code.');
    const reply = await P.call('users/login/validate', { ...login, otp, username: login.contact }, { retry: false });
    const token = P.find(reply, 'access_token');
    if (!token) throw new Error(P.find(reply, 'message') || 'That code wasn’t accepted. Check it and try again.');
    await start(token);
  }, { busyText: 'Verifying…', button: e.submitter });
  if (!ok && !me) { $('otp').value = ''; $('otp').focus(); }
};
$('resend').onclick = () => run(async () => { abortWebOtp(); await sendCode(login.contact); startResendTimer(); startWebOtp(); say('A new code is on its way.'); }, { busyText: 'Sending a new code…' });
$('change').onclick = () => { abortWebOtp(); clearInterval(resendTimer); login = null; stage('contact-form', 'contact'); $('contact').select(); };

// ---------- step 3: background feedback check/submit + exam options + PDF ----------
const initials = name => (name.match(/\p{L}+/gu) || []).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '•';

function setFbHeader(title, note, { showProgress = false, showStop = false, done = false } = {}) {
  $('fb-panel').hidden = false;
  $('fb-panel').classList.toggle('is-done', done);
  $('fb-title').textContent = title;
  $('fb-note').textContent = note;
  $('progress').hidden = !showProgress;
  $('fb-stop').hidden = !showStop;
  if (showStop) { $('fb-stop').disabled = false; $('fb-stop').textContent = 'Pause'; }
}

function renderTurnRows(turns) {
  const rows = turns.map(t => {
    const li = el('li');
    const left = el('span', `${t.name} · ${plural(t.subjects.length, 'subject')}`);
    const state = el('span', 'Pending', 'fb-state');
    li.append(left, state);
    return { turn: t, li, state };
  });
  $('fb-list').replaceChildren(...rows.map(r => r.li));
  $('fb-list').hidden = !rows.length;
  return rows;
}

async function start(token) {
  const profile = await P.student(token);
  me = profile;
  const myFlow = ++flowId;
  fbStopRequested = false;
  fbActive = false;
  autoDownloaded = false;
  pending = [];

  sessionStorage.setItem('token', token);
  $('who-name').textContent = me.name || me.admno;
  $('who-meta').textContent = [me.admno, me.year].filter(Boolean).join(' · ');
  $('avatar').textContent = initials(me.name || '');
  $('done').hidden = true;
  $('star-card').hidden = true;
  $('feedback-fields').hidden = true;
  $('fb-list').replaceChildren();
  $('fb-list').hidden = true;
  stage('card-form', 'session');
  armIdle();

  for (const id of ['session', 'classId', 'exam']) $(id).replaceChildren(new Option('Loading…', ''));
  $('go').disabled = true;

  optionsReady = loadOptions(myFlow).then(() => true).catch(e => {
    if (myFlow === flowId) fail(e.message || 'Could not load exams.', () => { optionsReady = loadOptions(myFlow).then(() => true); });
    return false;
  });
  void autoFeedback(myFlow);
}

async function loadOptions(session, classId) {
  let myFlow = flowId;
  const seq = ++optionsSeq;
  if (typeof session === 'number') { myFlow = session; session = undefined; }
  let o;
  try { o = await P.options(me, session, classId); } catch (e) { e.retryLoad = true; throw e; }
  if (myFlow !== flowId || seq !== optionsSeq || !me) return false;
  const none = { session: 'No sessions found', classId: 'No classes found', exam: 'No exams published' };
  for (const [id, items, value] of [['session', o.sessions, o.session], ['classId', o.classes, o.classId], ['exam', o.exams, o.exam]]) {
    $(id).replaceChildren(...(items.length ? items.map(([v, label]) => new Option(label, v)) : [new Option(none[id], '')]));
    $(id).value = value;
    $(id).disabled = !items.length;
  }
  $('go').disabled = !$('exam').value;
  if (!$('exam').value && !fbActive) say('No exam is published for this selection yet. Try another session or class.');
  return true;
}

function save({ url, name }) {
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
}
async function download(note = '') {
  say('Fetching your admit card…');
  const bytes = await P.pdf(me, { session: $('session').value, classId: $('classId').value, exam: $('exam').value });
  if (lastPdf) URL.revokeObjectURL(lastPdf.url);
  lastPdf = { url: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })), name: `admit-card-${me.admno.replace(/[^\w.-]/g, '')}.pdf` };
  save(lastPdf);
  say('');
  $('done-title').textContent = 'Admit card downloaded';
  $('done-note').textContent = [lastPdf.name, note].filter(Boolean).join(' · ');
  $('done').hidden = false;
  $('star-card').hidden = false;
  void loadStats();
}
$('again').onclick = () => lastPdf && save(lastPdf);

async function triggerDirectDownload(note, myFlow) {
  const loaded = await optionsReady;
  while (busy && myFlow === flowId) await new Promise(r => setTimeout(r, 25));
  if (myFlow !== flowId || !loaded || !$('exam').value || autoDownloaded) return;
  autoDownloaded = true;
  await run(() => download(note), { busyText: 'Downloading admit card…', button: $('go') });
}

async function runTurns(rows, rating, comment, myFlow) {
  const total = rows.length;
  let done = 0;
  fbActive = true;
  fbStopRequested = false;
  const guard = e => e.preventDefault();
  addEventListener('beforeunload', guard);
  $('bar').max = total * 2;
  $('bar').value = 0;
  $('feedback-fields').hidden = true;

  try {
    while (rows.length) {
      if (myFlow !== flowId || fbStopRequested) break;
      const item = rows[0];
      const t = item.turn;
      item.li.className = 'is-active';
      setFbHeader(`Completing feedback (${done + 1} of ${total})`, `${t.name} · ${plural(t.subjects.length, 'subject')} · rating ${rating}/5`, { showProgress: true, showStop: true });
      say(`Submitting ${t.name} (${done + 1} of ${total})…`);

      await P.submitTurn(me, t.tp, rating, comment, step => {
        if (myFlow !== flowId) return;
        if (step === 'index') item.state.textContent = 'Checking…';
        else if (step === 'save') { item.state.textContent = 'Saving…'; $('bar').value = done * 2 + 1; }
        else if (step === 'finalize') item.state.textContent = 'Finalizing…';
      });

      item.li.className = 'is-done';
      item.state.textContent = 'Done';
      rows.shift();
      $('bar').value = ++done * 2;
    }
  } finally {
    fbActive = false;
    removeEventListener('beforeunload', guard);
  }

  if (myFlow !== flowId) return;

  if (rows.length) {
    pending = rows.map(r => r.turn);
    setFbHeader(`Feedback paused (${done} of ${total} complete)`, 'Pick a rating below to finish the rest, or download anyway.', { showProgress: false, showStop: false });
    $('feedback-fields').hidden = false;
    say('');
    return;
  }

  pending = [];
  setFbHeader('Class feedback completed', `${plural(total, 'turn')} submitted cleanly. Preparing admit card…`, { showProgress: false, showStop: false, done: true });
  await triggerDirectDownload(`Feedback submitted for ${plural(total, 'turn')}`, myFlow);
  if (myFlow === flowId) {
    setFbHeader('Class feedback completed', `${plural(total, 'turn')} submitted cleanly.`, { showProgress: false, showStop: false, done: true });
  }
}

async function autoFeedback(myFlow) {
  $('bar').removeAttribute('value');
  setFbHeader('Checking class feedback…', 'Checking open feedback turns in the background.', { showProgress: true, showStop: true });

  try {
    const turns = await P.openTurns(me);
    if (myFlow !== flowId) return;

    if (!turns.length) {
      pending = [];
      setFbHeader('Class feedback complete', 'No open turns pending. Downloading admit card…', { showProgress: false, showStop: false, done: true });
      await triggerDirectDownload('Feedback already complete', myFlow);
      if (myFlow === flowId) {
        setFbHeader('Class feedback complete', 'No open turns pending.', { showProgress: false, showStop: false, done: true });
      }
      return;
    }

    pending = turns;
    const rows = renderTurnRows(turns);
    if (fbStopRequested) {
      setFbHeader(`Found ${plural(turns.length, 'open feedback turn')}`, 'Auto-completion paused. Complete below or download anyway.', { showProgress: false, showStop: false });
      $('feedback-fields').hidden = false;
      return;
    }

    await runTurns(rows, '5', '..', myFlow);
  } catch (e) {
    if (myFlow !== flowId) return;
    if (e.status === 401 && me) {
      endSession(); stage('contact-form', 'contact');
      fail('Your session expired. Please sign in again.');
      return;
    }
    setFbHeader('Could not check or complete feedback', e.message || 'Try again or try downloading directly.', { showProgress: false, showStop: false });
    if (pending.length) $('feedback-fields').hidden = false;
    fail(e.message || 'Feedback check failed.', () => autoFeedback(myFlow));
  }
}

$('fb-stop').onclick = () => {
  fbStopRequested = true;
  $('fb-stop').disabled = true;
  $('fb-stop').textContent = 'Pausing…';
};

$('fb-resume').onclick = async () => {
  if (fbActive || !pending.length) return;
  const rating = document.querySelector('input[name="rating"]:checked')?.value || '5';
  const comment = $('comment').value;
  clearAlert();
  const myFlow = flowId;
  const rows = renderTurnRows(pending);
  try {
    await runTurns(rows, rating, comment, myFlow);
  } catch (e) {
    if (myFlow !== flowId) return;
    setFbHeader('Feedback submission stopped', e.message || 'Try again.', { showProgress: false, showStop: false });
    if (pending.length) $('feedback-fields').hidden = false;
    fail(e.message || 'Feedback submission failed.');
  }
};

$('card-form').onsubmit = e => {
  e.preventDefault();
  if (!$('exam').value) return;
  autoDownloaded = true;
  run(() => download(), { button: e.submitter || $('go') });
};
$('session').onchange = () => run(() => loadOptions($('session').value), { busyText: 'Loading…' });
$('classId').onchange = () => run(() => loadOptions($('session').value, $('classId').value), { busyText: 'Loading…' });
$('exam').onchange = () => { $('done').hidden = true; };
$('out').onclick = () => { endSession(); location.reload(); };


async function loadStats() {
  try {
    const r = await fetch('/api/stats');
    if (!r.ok) return;
    const { users = 0, downloads = 0 } = await r.json();
    const items = [];
    if (users > 0) items.push([users.toLocaleString(), `${users === 1 ? 'student' : 'students'} served`]);
    if (downloads > 0) items.push([downloads.toLocaleString(), `admit ${downloads === 1 ? 'card' : 'cards'} downloaded`]);
    if (!items.length) return;
    $('site-stats').replaceChildren(...items.map(([num, label]) => {
      const span = el('span', '', 'stat-item');
      span.append(el('strong', num), label);
      return span;
    }));
    $('site-stats').hidden = false;
  } catch {}
}

for (const type of ['pointerdown', 'keydown', 'change']) document.addEventListener(type, () => me && armIdle(), true);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && me && Date.now() - lastActive > IDLE_MS) {
    endSession();
    stage('contact-form', 'contact');
    fail('Session cleared after 10 minutes of inactivity.');
  }
});

// ---------- boot ----------
void loadStats();
const saved = sessionStorage.getItem('token');
if (saved) run(() => start(saved), { busyText: 'Restoring your session…' }).then(ok => { if (!ok && !me) sessionStorage.removeItem('token'); });
else $('contact').focus();
