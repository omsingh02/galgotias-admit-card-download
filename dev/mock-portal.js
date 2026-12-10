// Fake college portal for `npm run demo` and tests. Demo sign-in code: 123456.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
export const demoToken = `x.${b64({ admno: 'GU24CS0142', user_type: 'student', client_id: 'demo', br_id: '1' })}.y`;
const pdfBytes = () => `junk%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 62>>stream
BT /F1 20 Tf 40 100 Td (ADMIT CARD - DEMO) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R/Size 6>>
%%EOF`;

export function mockPortal({ delay = 300 } = {}) {
  const submitted = new Set();
  const subjects = [
    { SubId: 101, EmpID: 9001, SubName: 'Data Structures', LectType: 'PP', Batch: 'A', ClassNBR: '11', EmpFirstName: 'Meera', EmpLastName: 'Iyer' },
    { SubId: 102, EmpID: 9002, SubName: 'Database Systems Lab', LectType: 'PR', Batch: 'A', ClassNBR: '12', EmpFirstName: 'Rohan', EmpLastName: 'Verma' },
  ];
  return async (url, init) => {
    await sleep(delay);
    const json = init.headers['content-type'].includes('json');
    const b = json ? JSON.parse(init.body) : Object.fromEntries(new URLSearchParams(init.body));
    const path = String(url);
    if (path.endsWith('users/login')) return Response.json({ message: 'Code sent' });
    if (path.endsWith('users/login/validate')) return Response.json(b.otp === '123456' ? { access_token: demoToken } : { message: 'That code was not accepted.' });
    if (path.endsWith('users/personaldetails')) return Response.json({ student_name: 'Aarav Sharma', academic_year: '2026-27', stu_class: '3', rollno: '12', admno: 'GU24CS0142' });
    if (b.method === 'showSemester') return Response.json({ sessionNameStore: [{ sessionNameStore: '2026-27 ODD' }, { sessionNameStore: '2025-26 EVEN' }] });
    if (b.method === 'showClasses') return Response.json({ selectedClassNameArray: [{ class_id: 3, sem_disp_name: 'B.Tech CSE · Semester 3' }, { class_id: 2, sem_disp_name: 'B.Tech CSE · Semester 2' }] });
    if (b.method === 'showSession') return Response.json({ examNameArray: [{ id: 11, componentName: 'MTE (Mid Term)' }, { id: 12, componentName: 'ETE (End Term)' }] });
    if (b.method === 'SubmitForm') return Response.json({ finalClassListArray: [{ subexamtype_admitcard: ['x'] }] });
    if (b.action === 'printMe') return new Response(pdfBytes());
    if (b.action === 'getTurnDetail') return Response.json([{ tp: 1, turn_name: 'Turn 1 · Mid-semester' }, { tp: 2, turn_name: 'Turn 2 · End-semester' }]);
    if (b.action === 'index') return Response.json({ status: 1, classid: '3', academicyear: '2026-27', turn: b.turn, Subjects: subjects, THQuestion: [{ qId: 1, q_type_m: 'Rating' }], PRQuestion: [{ qId: 2, q_type_m: 'Rating' }], TUTQuestion: [], feedback_submitted: submitted.has(String(b.turn)) ? { done: 1 } : [] });
    if (b.action === 'FinalSubmit') { submitted.add(String(b.turn)); return Response.json({ status: 'success' }); }
    return Response.json({ status: 'success' });
  };
}
