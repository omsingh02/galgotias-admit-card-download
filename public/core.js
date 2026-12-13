// Portal logic, runs in the browser. Ported from portal.py and the two service.py files.
const ADMIT = 'corecampus/student/grades/new/save/admitCardController.php';
const PRINT = 'corecampus/admin/reports/new/save/cutlist_reportSave.php';
const SAVE = 'corecampus/quiz/save_class_Feedback_Sha.php';
const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const list = v => Array.isArray(v) ? v : [];
const str = (v, d = '') => v == null || v === '' ? d : String(v);
const yes = v => v && typeof v === 'object' ? Object.keys(v).length > 0 : !!v;

export function find(o, ...keys) {
  if (!o || typeof o !== 'object') return;
  for (const k of keys) if (!Array.isArray(o) && o[k] != null && o[k] !== '') return o[k];
  for (const v of Object.values(o)) { const hit = find(v, ...keys); if (hit !== undefined) return hit; }
}

const friendly = status => !status ? 'Can’t reach the server. Check your connection and try again.'
  : status === 429 ? 'Too many requests right now. Wait a minute and try again.'
  : status >= 500 ? 'The portal isn’t responding. Try again in a moment.' : `Request failed (HTTP ${status}).`;

export const normalizeContact = raw => {
  const v = String(raw ?? '').trim();
  if (v.includes('@')) return v;
  let d = v.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
};
export const isContact = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || /^\d{10,15}$/.test(normalizeContact(v));
export const maskContact = v => v.includes('@') ? v.replace(/^(.)[^@]*(@.*)$/, '$1•••$2') : `${'•'.repeat(Math.max(v.length - 4, 0))}${v.slice(-4)}`;
export const deviceId = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');

// retry=false for anything that must not repeat (SMS, OTP, final submit).
export async function call(path, data, { token, form = false, retry = true, bytes = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch('/api/relay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path, data, form, token }) });
    } catch { res = null; }
    if (res?.ok) {
      if (bytes) return new Uint8Array(await res.arrayBuffer());
      const text = await res.text();
      try { return text.trim() ? JSON.parse(text) : null; } catch { throw new Error('The portal sent an unexpected response.'); }
    }
    if (retry && attempt < 2 && (!res || [429, 502, 503, 504].includes(res.status))) {
      await new Promise(r => setTimeout(r, 500 * 2 ** attempt));
      continue;
    }
    const body = res ? await res.json().catch(() => ({})) : {};
    const err = new Error(str(body.error || body.message, friendly(res?.status)));
    err.status = res?.status;
    throw err;
  }
}

export async function student(token) {
  let claims;
  try { claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { throw new Error('Invalid session token.'); }
  if (typeof claims.exp === 'number' && claims.exp <= Date.now() / 1000 + 5) {
    const err = new Error('Your session expired. Please sign in again.');
    err.status = 401;
    throw err;
  }
  const p = await call('users/personaldetails', { code: claims.admno, type: claims.user_type }, { token });
  const s = {
    token, client: str(claims.client_id), admno: str(find(claims, 'admno') ?? find(p, 'admno')), br: str(claims.br_id || find(p, 'br_id')),
    year: str(find(p, 'academic_year')), classId: str(find(p, 'stu_class')), rollno: str(find(p, 'rollno')),
    name: str(find(p, 'student_name') ?? find(p, 'stu_name') ?? find(p, 'name') ?? find(claims, 'name')),
  };
  if (!s.admno || !s.br) throw new Error('Your student profile is incomplete.');
  return s;
}

const admit = (s, method, extra = {}) => call(ADMIT, { from: 'app', method, admnum: s.admno, user_id: s.admno, br_id: s.br, client: s.client, ...extra }, { token: s.token, form: true });

export async function options(s, session, classId) {
  const sessions = list(obj(await admit(s, 'showSemester')).sessionNameStore).map(x => str(x?.sessionNameStore)).filter(Boolean);
  session ||= sessions.find(x => s.year && x.includes(s.year)) || sessions[0] || '';
  const classes = session ? list(obj(await admit(s, 'showClasses', { exam_session: session })).selectedClassNameArray)
    .filter(c => c?.class_id).map(c => [String(c.class_id), str(c.sem_disp_name, String(c.class_id))]) : [];
  const wanted = classId || s.classId;
  classId = classes.some(c => c[0] === wanted) ? wanted : classes[0]?.[0] || wanted;
  const exams = session && classId ? list(obj(await admit(s, 'showSession', { examsession: session, semesterNumeric: classId })).examNameArray)
    .filter(x => x?.id).map(x => [String(x.id), str(x.componentName, String(x.id)).trim()]) : [];
  const exam = (exams.find(e => e.some(v => /(?<![A-Za-z0-9])(ete|end[\s_-]*term)(?![A-Za-z0-9])/i.test(v))) || exams[0])?.[0] || '';
  return { sessions: sessions.map(x => [x, x]), session, classes, classId, exams, exam };
}

export async function pdf(s, { session, classId, exam }) {
  if (!session || !classId || !exam) throw new Error('Choose a session, class and exam.');
  const reply = await admit(s, 'SubmitForm', { student_class: s.classId || classId, current_acad_yr: s.year, admitCardForExamType: session, semesterNumeric: classId, 'exam_component[]': exam, admitCardCourseDisplay: '1', submit: 'Submit' });
  const rows = list(obj(reply).finalClassListArray);
  const row = rows.find(r => str(r?.class_id) === String(classId)) || rows[0];
  if (!row) throw new Error('No admit card is published yet for this exam.');
  let sub = row.subexamtype_admitcard;
  if (Array.isArray(sub)) sub = sub.length === 1 ? sub[0] : JSON.stringify(sub);
  const data = { from: 'app', action: 'printMe', printFrom: 'studentLogin', myAction: 'printMyAdmitCard', admno: s.admno, br_id: s.br, client: s.client, admitCardCourseDisplay: str(row.admitCardCourseDisplay, '1'), subexamtype_admitcard: str(sub) };
  for (const f of 'att_min_per date_opt sem_type this_ass_type acad_year admitCardForExamType admitCardForExamType_sessionNameStore print_type marksheet_type class_id exam_type report_status'.split(' ')) data[f] = str(row[f]);
  data.date_from = str(row.att_from_date);
  data.date_to = str(row.att_to_date);
  const body = await call(PRINT, data, { token: s.token, form: true, bytes: true });
  const at = body.findIndex((b, i) => b === 37 && body[i + 1] === 80 && body[i + 2] === 68 && body[i + 3] === 70);
  if (at < 0) throw new Error('The portal did not return a PDF. The card may not be available yet.');
  const pdfBytes = body.slice(at);
  const eofStart = Math.max(0, pdfBytes.length - 2048);
  let hasEof = false;
  for (let i = pdfBytes.length - 5; i >= eofStart; i--) {
    if (pdfBytes[i] === 37 && pdfBytes[i + 1] === 37 && pdfBytes[i + 2] === 69 && pdfBytes[i + 3] === 79 && pdfBytes[i + 4] === 70) {
      hasEof = true;
      break;
    }
  }
  if (!hasEof) throw new Error('The portal returned an incomplete PDF. Try again.');
  return pdfBytes;
}

const base = s => ({ client: s.client, from: 'app', branch_id: s.br, admnum: s.admno });
const index = (s, turn) => call(SAVE, { ...base(s), action: 'index', classid: s.classId, year: s.year, turn }, { token: s.token });
const answerable = i => list(i.Subjects).filter(x => x?.SubId && x?.EmpID);

export async function openTurns(s) {
  const turns = list(await call(SAVE, { ...base(s), action: 'getTurnDetail', classid: s.classId, year: s.year }, { token: s.token })).filter(t => t?.tp);
  const all = await Promise.all(turns.map(async t => {
    const i = obj(await index(s, String(t.tp)));
    return {
      tp: String(t.tp), name: str(t.turn_name, `Turn ${t.tp}`), open: !yes(i.feedback_submitted) && i.status === 1,
      subjects: answerable(i).map(x => `${str(x.SubName || x.SubCode, String(x.SubId))}: ${[x.EmpFirstName, x.EmpMiddleName, x.EmpLastName].filter(Boolean).join(' ') || x.EmpID}`),
    };
  }));
  return all.filter(t => t.open);
}

export function buildAnswers(i, rating, text) {
  const subjects = answerable(i);
  if (!subjects.length) throw new Error('This turn has no subjects to answer.');
  const out = { queId: {}, ansVal: {}, ansValSugg: {}, suggestions: {}, student_batch1: {} };
  const groups = [[subjects.find(x => x.LectType === 'PP'), list(i.THQuestion)], [subjects.find(x => x.LectType !== 'PP'), [...list(i.PRQuestion), ...list(i.TUTQuestion)]]];
  for (const [x, qs] of groups) {
    if (!x) continue;
    for (const q of qs) if (q?.qId != null) out.queId[q.qId] = `${q.qId}==${str(list(q.qC)[0]?.type || q.q_type_m)}==${x.Batch ?? ''}==${x.ClassNBR ?? ''}`;
  }
  for (const x of subjects) {
    const qs = x.LectType === 'PP' ? list(i.THQuestion) : x.LectType === 'TUT' && list(i.TUTQuestion).length ? list(i.TUTQuestion) : list(i.PRQuestion);
    const answers = Object.fromEntries(qs.filter(q => q?.qId != null).map(q => [q.qId, String(q.q_type_m || '').toLowerCase().includes('rating') ? rating : text]));
    (out.ansVal[x.SubId] ||= {})[x.EmpID] = answers;
    (out.ansValSugg[x.SubId] ||= {})[x.EmpID] = Object.fromEntries(Object.keys(answers).map(k => [k, {}]));
    (out.suggestions[x.SubId] ||= {})[x.EmpID] = text;
    out.student_batch1[x.SubId] = String(x.Batch || '');
  }
  return out;
}

const checkWrite = r => {
  if (!r || ['error', 'fail', 'false'].includes(String(r.status || '').toLowerCase())) throw new Error(str(r?.message, 'The portal did not accept the feedback.'));
};

export async function submitTurn(s, turn, rating, comment, onStep) {
  if (!/^[1-5]$/.test(rating)) throw new Error('Choose a rating.');
  onStep?.('index');
  const i = obj(await index(s, turn));
  if (yes(i.feedback_submitted)) return false;
  if (i.status !== 1) throw new Error(str(i.message, 'This turn is not open.'));
  const id = { classid: String(i.classid || s.classId), academicyear: i.academicyear || s.year, turn: String(i.turn || turn) };
  onStep?.('save');
  checkWrite(await call(SAVE, { ...base(s), ...id, division: i.division || '', action: 'InsertData', rollno: i.rollno || s.rollno, fb_level: 0, final_submit_val: 0, Turn: id.turn, ...buildAnswers(i, rating, comment.trim() || '..') }, { token: s.token }));
  onStep?.('finalize');
  // Irreversible: never retried.
  checkWrite(await call(SAVE, { admnum: s.admno, client: s.client, from: 'app', action: 'FinalSubmit', ...id }, { token: s.token, retry: false }));
  return true;
}
