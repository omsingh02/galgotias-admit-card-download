import * as P from './core.js';
const $ = id => document.getElementById(id);
const STAGE = { 'contact-form': 1, 'otp-form': 2, 'card-form': 3 };
const RESEND_SECONDS = 30;
let me, login, pending = null, busy = false, resendAt = 0, resendTimer, lastPdf = null;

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

// Runs one async action: locks the visible form, shows progress, turns errors into a readable alert.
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

function endSession() {
  sessionStorage.clear(); me = null; pending = null;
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
};

// ---------- step 2: OTP ----------
$('otp').oninput = e => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
  if (e.target.value.length === 6) $('otp-form').requestSubmit();
};
$('otp-form').onsubmit = async e => {
  e.preventDefault();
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
$('resend').onclick = () => run(async () => { await sendCode(login.contact); startResendTimer(); say('A new code is on its way.'); }, { busyText: 'Sending a new code…' });
$('change').onclick = () => { clearInterval(resendTimer); login = null; stage('contact-form', 'contact'); $('contact').select(); };

// ---------- step 3: choose exam, optional feedback, download ----------
const initials = name => (name.match(/\p{L}+/gu) || []).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '•';
async function start(token) {
  const profile = await P.student(token);
  me = profile;
  sessionStorage.setItem('token', token);
  $('who-name').textContent = me.name || me.admno;
  $('who-meta').textContent = [me.admno, me.year].filter(Boolean).join(' · ');
  $('avatar').textContent = initials(me.name || '');
  resetPreview(); $('done').hidden = true;
  stage('card-form', 'session');
  for (const id of ['session', 'classId', 'exam']) $(id).replaceChildren(new Option('Loading…', ''));
  $('go').disabled = true;
  await loadOptions();
}

async function loadOptions(session, classId) {
  let o;
  try { o = await P.options(me, session, classId); } catch (e) { e.retryLoad = true; throw e; }
  const none = { session: 'No sessions found', classId: 'No classes found', exam: 'No exams published' };
  for (const [id, items, value] of [['session', o.sessions, o.session], ['classId', o.classes, o.classId], ['exam', o.exams, o.exam]]) {
    $(id).replaceChildren(...(items.length ? items.map(([v, label]) => new Option(label, v)) : [new Option(none[id], '')]));
    $(id).value = value;
    $(id).disabled = !items.length;
  }
  resetPreview();
  $('go').disabled = !$('exam').value;
  say(''); if (!$('exam').value) say('No exam is published for this selection yet. Try another session or class.');
}

function goLabel() { return !$('feedback').checked ? 'Download admit card' : pending ? 'Submit feedback and download' : 'Review feedback'; }
function resetPreview() { pending = null; $('preview').hidden = true; $('turns').replaceChildren(); $('go').textContent = goLabel(); }
function renderPreview() {
  $('preview-title').textContent = `${plural(pending.length, 'open feedback turn')} to submit`;
  $('turns').replaceChildren(...pending.map(t => { const li = el('li'); li.append(el('strong', t.name)); const ul = el('ul'); ul.append(...t.subjects.map(s => el('li', s))); li.append(ul); return li; }));
  $('preview').hidden = false; $('go').textContent = goLabel();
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
}
$('again').onclick = () => lastPdf && save(lastPdf);

const askConfirm = (rating, comment, turns) => new Promise(resolve => {
  const subjects = turns.reduce((n, t) => n + t.subjects.length, 0);
  const body = $('confirm-body');
  const p1 = el('p'); p1.append('You’re about to rate every question ', el('strong', `${rating} out of 5`), ` across ${plural(turns.length, 'turn')} and ${plural(subjects, 'subject')}.`);
  const p2 = el('p'); p2.append(el('strong', 'This is final and can’t be undone.'), ' Your admit card downloads right after.');
  body.replaceChildren(p1, ...(comment.trim() ? [el('p', `Comment: “${comment.trim()}”`)] : []), p2);
  const dlg = $('confirm');
  dlg.returnValue = '';
  dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
  dlg.showModal();
});

async function review() {
  const turns = await P.openTurns(me);
  if (!turns.length) { await download('No open feedback to complete'); return; }
  pending = turns; renderPreview(); say('Check the list, then submit when you’re ready.');
}
async function submitAll(rating, comment) {
  const total = pending.length;
  let done = 0;
  const guard = e => e.preventDefault();
  addEventListener('beforeunload', guard);
  $('bar').max = total; $('bar').value = 0; $('progress').hidden = false;
  try {
    while (pending.length) {
      say(`Submitting ${pending[0].name} (${done + 1} of ${total})…`);
      await P.submitTurn(me, pending[0].tp, rating, comment);
      pending.shift(); $('bar').value = ++done;
    }
  } catch (e) {
    if (done) { e.message = `${plural(done, 'turn')} submitted so far. ${e.message} Tap the button to continue with the rest.`; renderPreview(); }
    throw e;
  } finally { removeEventListener('beforeunload', guard); $('progress').hidden = true; }
  $('feedback').checked = false; $('feedback-fields').hidden = true; resetPreview();
  try { await download(`Feedback submitted for ${plural(total, 'turn')}`); }
  catch (e) { e.message = `Your feedback was submitted, but the download failed. ${e.message}`; throw e; }
}

$('card-form').onsubmit = async e => {
  e.preventDefault();
  const button = e.submitter || $('go');
  if (busy) return;
  if (!$('feedback').checked) return void run(() => download(), { button });
  const rating = document.querySelector('input[name="rating"]:checked')?.value, comment = $('comment').value;
  if (!rating) { fail('Choose a rating from 1 to 5 first.'); return document.querySelector('input[name="rating"]').focus(); }
  if (!pending) return void run(review, { busyText: 'Checking for open feedback…', button });
  if (!(await askConfirm(rating, comment, pending))) return;
  run(() => submitAll(rating, comment), { button });
};
$('feedback').onchange = () => { $('feedback-fields').hidden = !$('feedback').checked; resetPreview(); clearAlert(); say(''); };
$('session').onchange = () => run(() => loadOptions($('session').value), { busyText: 'Loading…' });
$('classId').onchange = () => run(() => loadOptions($('session').value, $('classId').value), { busyText: 'Loading…' });
$('exam').onchange = () => { $('done').hidden = true; };
$('out').onclick = () => { endSession(); location.reload(); };

// ---------- boot ----------
const saved = sessionStorage.getItem('token');
if (saved) run(() => start(saved), { busyText: 'Restoring your session…' }).then(ok => { if (!ok && !me) sessionStorage.removeItem('token'); });
else $('contact').focus();
