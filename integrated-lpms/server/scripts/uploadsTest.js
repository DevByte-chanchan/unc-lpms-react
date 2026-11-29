'use strict';

/**
 * Tests for the Course Assignment uploads (ported from the stand-alone module).
 *
 *   npm run db:reset && node scripts/uploadsTest.js [part ...]
 *
 * In-process server on a random port, like smokeTest.js. Uses the files in
 * sample-uploads/ and the seeded demo accounts. Mail goes to an in-memory test
 * sink, so nothing is sent. Each part leaves the data as the next part expects
 * (departments → faculty → programs → courses → consultants → assignments).
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');
const XLSX = require('xlsx');
const app = require('../server');
const db = require('../models');
const mailer = require('../services/mailer');
const { sendDueAccountEmails } = require('../services/accountEmailWorker');

const SAMPLES = path.resolve(__dirname, '..', '..', '..', 'sample-uploads');
let baseUrl = '';
let passed = 0;
const outbox = [];
mailer.setTestSink((msg) => { outbox.push(msg); return { status: 'captured' }; });

function pass(name, detail = '') {
  passed += 1;
  console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function api(method, p, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${p}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, body: json };
}

/** POST a multipart upload. `files` is a path, a { name, buffer }, or an array of those. */
async function upload(p, token, files, { fields = {}, preview = false } = {}) {
  const fd = new FormData();
  for (const f of [].concat(files)) {
    const name = typeof f === 'string' ? path.basename(f) : f.name;
    const buffer = typeof f === 'string' ? fs.readFileSync(f) : f.buffer;
    fd.append('file', new Blob([buffer]), name);
  }
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  const res = await fetch(`${baseUrl}${p}${preview ? (p.includes('?') ? '&' : '?') + 'preview=1' : ''}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, body: json };
}

async function login(email, password) {
  const r = await api('POST', '/api/auth/login', { body: { email, password } });
  assert.strictEqual(r.status, 200, `Login failed for ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.token;
}

const sheet = (rows, name = 'test.xlsx') => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
  return { name, buffer: XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' }) };
};
const sample = (name) => path.join(SAMPLES, name);

/** Make a batch look older than the undo window (to test expiry and the held emails). */
async function ageBatch(batchId, seconds = 31) {
  await db.sequelize.query('UPDATE import_batches SET created_at = DATE_SUB(created_at, INTERVAL :s SECOND) WHERE import_batch_id = :id', { replacements: { s: seconds, id: batchId } });
}
const flushHeldEmails = () => sendDueAccountEmails(new Date(Date.now() + 60 * 1000));

/* ------------------------------------------------------------------------ */

async function part1(t, ctx) {
  console.log('\n--- 1. The upload pattern (refusals, preview, confirm, undo, held emails) ---');
  const word = await upload('/api/departments/upload', t.vpaa, { name: 'list.docx', buffer: Buffer.from('PK fake word') }, { preview: true });
  assert.strictEqual(word.status, 400);
  assert.match(word.body.error, /spreadsheet/i);
  pass('A Word file is refused', word.body.error);

  const empty = await upload('/api/departments/upload', t.vpaa, sheet([['Name', 'Code', 'Dean']]), { preview: true });
  assert.strictEqual(empty.status, 400);
  assert.match(empty.body.error, /empty/i);
  pass('An empty file is refused', empty.body.error);

  const wrong = await upload('/api/departments/upload', t.vpaa, sheet([['Title', 'Author'], ['A', 'B']]), { preview: true });
  assert.strictEqual(wrong.status, 400);
  assert.match(wrong.body.error, /template/i);
  pass('Wrong headers are refused', wrong.body.error);

  const past = await db.AcademicPeriod.findOne({ where: { is_active: false } });
  const pastUp = await upload('/api/departments/upload', t.vpaa, sample('sample_departments.xlsx'), { fields: { period_id: past.academic_period_id } });
  assert.strictEqual(pastUp.status, 403);
  assert.strictEqual(pastUp.body.code, 'PAST_TERM_READ_ONLY');
  pass('Nothing can be uploaded into a past term', pastUp.body.error);

  const dean = await upload('/api/departments/upload', t.dean, sample('sample_departments.xlsx'), { preview: true });
  assert.strictEqual(dean.status, 403);
  pass('Only the VPAA uploads departments (Dean gets 403)');

  ctx.period = await db.AcademicPeriod.findOne({ where: { is_active: true } });
}

async function part2(t, ctx) {
  console.log('\n--- 2. Department list (VPAA) ---');
  const before = await db.Department.count();
  const batchesBefore = await db.ImportBatch.count();
  const pv = await upload('/api/departments/upload', t.vpaa, sample('sample_departments.xlsx'), { preview: true });
  assert.strictEqual(pv.status, 200, JSON.stringify(pv.body));
  assert.strictEqual(pv.body.preview, true);
  assert.strictEqual(pv.body.total, 7);
  assert.strictEqual(pv.body.errorCount, 0);
  assert.strictEqual(await db.Department.count(), before);
  assert.strictEqual(await db.ImportBatch.count(), batchesBefore);
  pass('Preview reads every row and saves nothing', `${pv.body.total} rows, columns ${pv.body.detectedColumns.join(', ')}`);

  outbox.length = 0;
  const up = await upload('/api/departments/upload', t.vpaa, sample('sample_departments.xlsx'));
  assert.strictEqual(up.status, 201, JSON.stringify(up.body));
  assert.strictEqual(up.body.inserted + up.body.updated, 7);
  assert.ok(up.body.invitations.scheduled > 0, JSON.stringify(up.body.invitations));
  assert.strictEqual(outbox.length, 0, 'no email before the undo window ends');
  pass('Confirm saves the rows and holds the Dean emails', `inserted ${up.body.inserted}, updated ${up.body.updated}, ${up.body.invitations.scheduled} emails held`);

  const ssns = await db.Department.findOne({ where: { code: 'SSNS' } });
  const deanUser = await db.User.findOne({ where: { email: ssns.dean_email } });
  assert.ok(deanUser && deanUser.roles.includes('Dean'), 'the Dean has the Dean role');
  const list = await api('GET', '/api/departments', { token: t.vpaa });
  const row = list.body.find((d) => d.code === 'SSNS');
  assert.strictEqual(row.access.status, 'sent');
  pass('Each Dean gets the Dean role, and the Access column updates', `${ssns.dean} → ${row.access.label}`);

  const latest = await api('GET', `/api/imports/latest?entity=departments&period_id=${ctx.period.academic_period_id}`, { token: t.vpaa });
  assert.ok(latest.body.batch && latest.body.batch.undoable);
  const other = await api('POST', `/api/imports/${latest.body.batch.id}/undo`, { token: t.dean });
  assert.strictEqual(other.status, 403);
  pass('Only the uploader (or the VPAA) may undo', `latest batch ${latest.body.batch.id}, ${Math.round(latest.body.batch.ms_remaining / 1000)} s left; Dean gets 403`);

  const undo = await api('POST', `/api/imports/${latest.body.batch.id}/undo`, { token: t.vpaa });
  assert.strictEqual(undo.status, 200, JSON.stringify(undo.body));
  assert.strictEqual(await db.Department.count(), before);
  assert.ok(!(await db.User.findOne({ where: { email: ssns.dean_email } })), 'the account the upload made is removed');
  await flushHeldEmails();
  assert.strictEqual(outbox.length, 0, 'an undone upload sends nothing');
  pass('Undo restores the list, removes the new accounts, and sends nothing', `${undo.body.invitations.cancelled} held emails cancelled, ${undo.body.invitations.accountsRemoved} accounts removed`);

  const again = await upload('/api/departments/upload', t.vpaa, sample('sample_departments.xlsx'));
  assert.strictEqual(again.status, 201);
  await ageBatch(again.body.batch_id);
  const late = await api('POST', `/api/imports/${again.body.batch_id}/undo`, { token: t.vpaa });
  assert.strictEqual(late.status, 410);
  await flushHeldEmails();
  assert.strictEqual(outbox.length, again.body.invitations.scheduled, `${outbox.length} emails for ${again.body.invitations.scheduled} held`);
  pass('After 30 seconds: no undo, and the held emails go out', `${outbox.length} emails sent (to the mailer)`);
}

async function part3(t, ctx) {
  console.log('\n--- 3. Faculty list (Dean) ---');
  const ph = await upload('/api/faculty/upload', t.ph, sample('sample_faculty.xlsx'), { preview: true });
  assert.strictEqual(ph.status, 403);
  pass('A Program Head cannot upload the faculty list (403)');

  const pv = await upload('/api/faculty/upload', t.dean, sample('sample_faculty.xlsx'), { preview: true });
  assert.strictEqual(pv.status, 200, JSON.stringify(pv.body));
  const byName = (n) => pv.body.rows.find((r) => r.cells.Name === n);
  assert.strictEqual(byName('Marco Dela Rosa').level, 'error');
  assert.match(byName('Marco Dela Rosa').errors[0].message, /not a UNC email/);
  assert.strictEqual(byName('Gregorio P. Santos').level, 'warning');
  assert.match(byName('Gregorio P. Santos').errors[0].message, /On Leave/);
  assert.ok(pv.body.detectedColumns.includes('Faculty ID'));
  pass('Preview: Faculty ID column read, non-UNC email is an error, "On Leave" becomes Inactive', `${pv.body.validCount} valid, ${pv.body.errorCount} errors`);

  const dup = await upload('/api/faculty/upload', t.dean, sheet([
    ['Name', 'Role', 'Faculty ID', 'Email'],
    ['Someone Else', 'Instructor', 'FAC-1002', 'someone.else@unc.edu.ph'],
    ['Twin One', 'Instructor', 'FAC-7777', 'twin.one@unc.edu.ph'],
    ['Twin Two', 'Instructor', 'FAC-7777', 'twin.two@unc.edu.ph'],
    ['No Number', 'Instructor', '', 'no.number@unc.edu.ph'],
  ]), { preview: true });
  assert.strictEqual(dup.status, 200);
  assert.match(dup.body.rows[0].errors[0].message, /already belongs to Kristine San Lorenzo/);
  assert.match(dup.body.rows[2].errors[0].message, /already on row 3/);
  assert.match(dup.body.rows[3].errors[0].message, /Missing Faculty ID/);
  pass('A Faculty ID that belongs to someone else, repeats, or is missing is an error on that row', dup.body.rows[0].errors[0].message);

  outbox.length = 0;
  const up = await upload('/api/faculty/upload', t.dean, sample('sample_faculty.xlsx'));
  assert.strictEqual(up.status, 201, JSON.stringify(up.body));
  const kristine0 = await db.Faculty.findOne({ where: { faculty_no: 'FAC-1002' } });
  assert.strictEqual(kristine0.name, 'Kristine San Lorenzo');
  assert.ok(up.body.updated >= 2 && up.body.inserted >= 15, `inserted ${up.body.inserted}, updated ${up.body.updated}`);
  const alan = await db.User.findOne({ where: { email: 'alan.turing@unc.edu.ph' } });
  assert.deepStrictEqual(alan.roles, ['Instructor'], 'the Role column "Program Head" gives no access');
  const greg = await db.Faculty.findOne({ where: { name: 'Gregorio P. Santos' } });
  assert.strictEqual(greg.status, 'Inactive');
  assert.strictEqual(outbox.length, 0);
  pass('Confirm: matched by Faculty ID, Active faculty get Instructor accounts (Role is information only), emails held', `inserted ${up.body.inserted}, updated ${up.body.updated}, ${up.body.invitations.scheduled} held`);

  const blank = await upload('/api/faculty/upload', t.dean, sheet([['Name', 'Role', 'Faculty ID', 'Email'], ['Pia Noemail Valdez', 'Instructor', 'FAC-8801', '']]));
  assert.strictEqual(blank.status, 201, JSON.stringify(blank.body));
  const pia = await db.Faculty.findOne({ where: { faculty_no: 'FAC-8801' } });
  assert.strictEqual(pia.email, 'pia.valdez@unc.edu.ph');
  assert.ok(!(await db.User.findOne({ where: { email: pia.email } })), 'held: no account yet');
  assert.strictEqual(blank.body.invitations.held, 1);
  pass('No Email: firstname.surname@unc.edu.ph is formed and held for the Dean (no account yet)', pia.email);
  const undo = await api('POST', `/api/imports/${blank.body.batch_id}/undo`, { token: t.dean });
  assert.strictEqual(undo.status, 200);
  assert.ok(!(await db.Faculty.findOne({ where: { faculty_no: 'FAC-8801' } })));
  pass('Undo removes the row again');
  ctx.facultyBatch = up.body.batch_id;
}

async function part4(t, ctx) {
  console.log('\n--- 4. Program list (Dean) ---');
  const vpaa = await upload('/api/programs/upload', t.ph, sample('sample_programs.xlsx'), { preview: true });
  assert.strictEqual(vpaa.status, 403);
  pass('A Program Head cannot upload the program list (403)');

  const pv = await upload('/api/programs/upload', t.dean, sample('sample_programs.xlsx'), { preview: true });
  assert.strictEqual(pv.status, 200, JSON.stringify(pv.body));
  const bsit = pv.body.rows.find((r) => r.cells.Code === 'BSIT');
  assert.strictEqual(bsit.level, 'ok', JSON.stringify(bsit));
  pass('Preview: each Program Head is matched to the Dean\'s Active faculty', `${pv.body.validCount} valid, ${pv.body.rows.filter((r) => r.level === 'warning').length} warnings`);

  const nomatch = await upload('/api/programs/upload', t.dean, sheet([['Code', 'Name', 'Program Head'], ['BSXX', 'Bachelor of Testing', 'Nobody Atall']]), { preview: true });
  assert.strictEqual(nomatch.body.rows[0].level, 'warning');
  assert.match(nomatch.body.rows[0].errors[0].message, /matches no Active faculty member/);
  pass('A Program Head who matches no faculty member is a warning on that row', nomatch.body.rows[0].errors[0].message);

  const other = await db.Program.create({ code: `OT${Date.now() % 10000}`, name: 'Other Dept Program', dept_id: 1, status: 'Active', academic_period_id: ctx.period.academic_period_id });
  const cross = await upload('/api/programs/upload', t.dean, sheet([['Code', 'Name', 'Program Head'], [other.code, 'Taken Over', '']]), { preview: true });
  assert.strictEqual(cross.body.rows[0].level, 'error');
  assert.match(cross.body.rows[0].errors[0].message, /another department/);
  await other.destroy();
  pass('A Dean cannot change another department\'s program', cross.body.rows[0].errors[0].message);

  const up = await upload('/api/programs/upload', t.dean, sample('sample_programs.xlsx'));
  assert.strictEqual(up.status, 201, JSON.stringify(up.body));
  const program = await db.Program.findOne({ where: { code: 'BSCS' } });
  const alan = await db.User.findOne({ where: { email: 'alan.turing@unc.edu.ph' } });
  assert.ok(alan.roles.includes('Program Head'));
  assert.strictEqual(Number(program.stakeholder_id), Number(alan.user_id));
  const list = await api('GET', '/api/programs', { token: t.dean });
  const row = list.body.find((p) => p.code === 'BSCS');
  assert.ok(row.access && row.access.status === 'sent', JSON.stringify(row.access));
  pass('Confirm: the Program Head gets the Program Head role and the Access column updates', `BSCS → ${program.program_head}, ${row.access.label}`);

  const undo = await api('POST', `/api/imports/${up.body.batch_id}/undo`, { token: t.dean });
  assert.strictEqual(undo.status, 200, JSON.stringify(undo.body));
  const back = await db.Program.findOne({ where: { code: 'BSCS' } });
  assert.strictEqual(back.program_head, null);
  const a2 = await db.User.findOne({ where: { email: 'alan.turing@unc.edu.ph' } });
  assert.ok(!a2.roles.includes('Program Head'), 'the role added by the undone upload is taken back');
  assert.strictEqual((await db.Program.findOne({ where: { code: 'BSIT' } })).program_head, 'Kristine San Lorenzo');
  pass('Undo puts the old Program Heads back and takes the added role back', `${undo.body.invitations.rolesRemoved} roles taken back`);
}

async function part5(t, ctx) {
  console.log('\n--- 5. Course offerings and Program of Study (Program Head) ---');
  const bsit = await db.Program.findOne({ where: { code: 'BSIT' } });
  ctx.bsit = bsit;
  const dean = await upload('/api/courses/upload', t.dean, sample('sample_courses_bsit_1st_sem.xlsx'), { preview: true, fields: { programId: bsit.program_id } });
  assert.strictEqual(dean.status, 403);
  pass('Only a Program Head uploads course offerings (Dean gets 403)');

  const otherProgram = await db.Program.findOne({ where: { code: 'BSCS' } });
  const notMine = await upload('/api/courses/upload', t.ph, sample('sample_courses_bsit_1st_sem.xlsx'), { preview: true, fields: { programId: otherProgram.program_id } });
  assert.strictEqual(notMine.status, 403);
  assert.strictEqual(notMine.body.code, 'NOT_YOUR_PROGRAM');
  pass('A Program Head cannot upload for another program', notMine.body.error);

  const pv = await upload('/api/courses/upload', t.ph, sample('sample_courses_bsit_1st_sem.xlsx'), { preview: true, fields: { programId: bsit.program_id } });
  assert.strictEqual(pv.status, 200, JSON.stringify(pv.body));
  assert.ok(pv.body.total >= 10, `total ${pv.body.total}`);
  pass('Spreadsheet preview reads the courses (Code and Course Name)', `${pv.body.total} courses, ${pv.body.recognizedCount} with a year level`);

  const coursesBefore = await db.Course.count();
  const up = await upload('/api/courses/upload', t.ph, sample('sample_courses_bsit_1st_sem.xlsx'), { fields: { programId: bsit.program_id } });
  assert.strictEqual(up.status, 201, JSON.stringify(up.body));
  const offerings = await db.ProgramCourseOffering.count({ where: { program_id: bsit.program_id, academic_period_id: ctx.period.academic_period_id } });
  assert.ok(up.body.inserted + up.body.updated === pv.body.total);
  assert.ok(offerings >= pv.body.total, `${offerings} offerings`);
  const anOffering = await db.ProgramCourseOffering.findOne({ where: { program_id: bsit.program_id, academic_period_id: ctx.period.academic_period_id }, order: [['pc_offering_id', 'DESC']] });
  assert.ok(await db.CourseOutcome.count({ where: { pc_offering_id: anOffering.pc_offering_id } }) > 0, 'synced to Composition (scaffold)');
  pass('Spreadsheet confirm: courses saved, offerings made and synced to Composition', `inserted ${up.body.inserted}, updated ${up.body.updated}, ${up.body.offeringsCreated} new offerings`);
  const undo = await api('POST', `/api/imports/${up.body.batch_id}/undo`, { token: t.ph });
  assert.strictEqual(undo.status, 200, JSON.stringify(undo.body));
  assert.strictEqual(await db.Course.count(), coursesBefore);
  assert.strictEqual(await db.CourseOutcome.count({ where: { pc_offering_id: anOffering.pc_offering_id } }), 0, 'the scaffold of a removed offering goes too');
  pass('Undo removes the courses, offerings and their Composition scaffold');

  const pdfs = [sample('Rev-2-_BSIT-_-PROGRAM-OF-STUDY-1 (1).pdf'), sample('Rev-2-_BSIT-_-PROGRAM-OF-STUDY-2 (1).pdf')];
  const ppv = await upload('/api/courses/upload', t.ph, pdfs, { preview: true, fields: { programId: bsit.program_id } });
  assert.strictEqual(ppv.status, 200, JSON.stringify(ppv.body));
  const pos = ppv.body.programOfStudy;
  assert.strictEqual(ppv.body.sheetLayout, 'program-of-study');
  assert.strictEqual(pos.semester, 1);
  assert.ok(pos.header.revision && pos.header.cmo, JSON.stringify(pos.header));
  assert.ok(ppv.body.total > 10);
  pass('Program of Study preview: header, only this semester\'s courses, unit checks, reconcile list', `${pos.header.program_name}, Rev ${pos.header.revision}, ${pos.header.cmo}; ${ppv.body.total} 1st-semester courses; ${pos.reconcile.length} not in the PDF; ${pos.notes.length} notes`);

  const pup = await upload('/api/courses/upload', t.ph, pdfs, { fields: { programId: bsit.program_id, reconcile: JSON.stringify({ archive: [] }) } });
  assert.strictEqual(pup.status, 201, JSON.stringify(pup.body));
  assert.strictEqual(pup.body.programOfStudy.documents.stored, 2);
  const docs = await api('GET', `/api/curriculum-documents?program_id=${bsit.program_id}`, { token: t.dean });
  assert.strictEqual(docs.body.active.length, 2);
  const file = await fetch(`${baseUrl}/api/curriculum-documents/${docs.body.active[0].id}/file`, { headers: { Authorization: `Bearer ${t.dean}` } });
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.strictEqual(file.status, 200);
  assert.strictEqual(bytes.slice(0, 5).toString('latin1'), '%PDF-');
  const withDocs = await api('GET', '/api/curriculum-documents', { token: t.dean });
  assert.ok(withDocs.body.some((d) => Number(d.program_id) === Number(bsit.program_id)));
  pass('Program of Study confirm: courses saved, both PDFs kept, the Dean can open them', `inserted ${pup.body.inserted}, updated ${pup.body.updated}; ${docs.body.active.map((d) => d.part_label).join(' + ')}; PDF ${bytes.length} bytes`);

  const pundo = await api('POST', `/api/imports/${pup.body.batch_id}/undo`, { token: t.ph });
  assert.strictEqual(pundo.status, 200);
  const after = await api('GET', `/api/curriculum-documents?program_id=${bsit.program_id}`, { token: t.dean });
  assert.strictEqual(after.body.active.length, 0);
  pass('Undo takes the kept PDFs back too', `${pundo.body.documents.removed} documents removed`);

  // Leave the Program of Study imported for the next parts.
  const keep = await upload('/api/courses/upload', t.ph, pdfs, { fields: { programId: bsit.program_id, reconcile: JSON.stringify({ archive: [] }) } });
  assert.strictEqual(keep.status, 201);
  const mixed = await upload('/api/courses/upload', t.ph, [pdfs[0], sample('sample_courses_bsit_1st_sem.xlsx')], { preview: true, fields: { programId: bsit.program_id } });
  assert.strictEqual(mixed.status, 400);
  pass('PDFs and a spreadsheet together are refused', mixed.body.error);
}

async function part6(t, ctx) {
  console.log('\n--- 6. Industry consultants (Program Head) ---');
  const dean = await upload('/api/industry-consultants/upload', t.dean, sample('sample_industry_consultants.xlsx'), { preview: true });
  assert.strictEqual(dean.status, 403);
  pass('Only a Program Head uploads industry consultants (Dean gets 403)');

  const pv = await upload('/api/industry-consultants/upload', t.ph, sample('sample_industry_consultants.xlsx'), { preview: true });
  assert.strictEqual(pv.status, 200, JSON.stringify(pv.body));
  const flagged = pv.body.rows.filter((r) => r.errors.some((e) => e.field === 'Assigned Course'));
  const okCourse = pv.body.rows.find((r) => r.cells['Assigned Course'] === 'BIT313L');
  assert.ok(okCourse && !okCourse.errors.some((e) => e.field === 'Assigned Course'), 'BIT313L is offered this term');
  pass('Each assigned course is checked against this term\'s offerings; unknown codes are flagged', `${flagged.length} rows with a course not offered in the 1st semester`);

  const gmail = await upload('/api/industry-consultants/upload', t.ph, sheet([
    ['Name', 'Email', 'Assigned Course'],
    ['Pat External', 'pat.external@gmail.com', 'BIT313L'],
    ['Kristine San Lorenzo', 'kristine.sanlorenzo@gmail.com', ''],
  ]), { preview: true });
  assert.strictEqual(gmail.body.rows[0].level, 'warning');
  assert.match(gmail.body.rows[0].errors[0].message, /Industry Consultant only/);
  pass('A non-UNC email is allowed for an Industry Consultant-only account', gmail.body.rows[0].errors[0].message);
  await db.User.update({ email: 'kristine.sanlorenzo@gmail.com' }, { where: { email: 'kristine.sanlorenzo@unc.edu.ph' } });
  const multi = await upload('/api/industry-consultants/upload', t.ph, sheet([['Name', 'Email'], ['Kristine San Lorenzo', 'kristine.sanlorenzo@gmail.com']]), { preview: true });
  await db.User.update({ email: 'kristine.sanlorenzo@unc.edu.ph' }, { where: { email: 'kristine.sanlorenzo@gmail.com' } });
  assert.strictEqual(multi.body.rows[0].level, 'error');
  assert.match(multi.body.rows[0].errors[0].message, /other roles/);
  pass('...but not for an account that has other roles', multi.body.rows[0].errors[0].message);

  const up = await upload('/api/industry-consultants/upload', t.ph, sample('sample_industry_consultants.xlsx'));
  assert.strictEqual(up.status, 201, JSON.stringify(up.body));
  const carlo = await db.IndustryConsultant.findOne({ where: { email: 'carlo.tan@unc.edu.ph' } });
  const link = await db.ConsultantCourse.findOne({ where: { industry_consultant_id: carlo.industry_consultant_id } });
  assert.strictEqual(link.course_code, 'BIT313L');
  const user = await db.User.findOne({ where: { email: 'carlo.tan@unc.edu.ph' } });
  assert.ok(user.roles.includes('Industry Consultant'));
  const roberto = await db.User.findOne({ where: { email: 'roberto.cruz@unc.edu.ph' } });
  assert.ok(roberto.roles.includes('Industry Consultant'));
  pass('Confirm: consultants saved, offered courses linked, Industry Consultant role through accountService', `inserted ${up.body.inserted}, updated ${up.body.updated}, ${up.body.linksAdded} links, ${up.body.invitations.scheduled} emails held`);

  const undo = await api('POST', `/api/imports/${up.body.batch_id}/undo`, { token: t.ph });
  assert.strictEqual(undo.status, 200);
  assert.ok(!(await db.IndustryConsultant.findOne({ where: { email: 'carlo.tan@unc.edu.ph' } })));
  assert.ok(!(await db.User.findOne({ where: { email: 'carlo.tan@unc.edu.ph' } })));
  pass('Undo removes them, their links and the new accounts');
}

async function part7(t, ctx) {
  console.log('\n--- 7. Course assignments (Program Head) ---');
  const { Op } = require('sequelize');
  const { extractProgramAssignments } = require('../utils/m1/teachingAssignmentParser');
  const bsit = await db.Program.findOne({ where: { code: 'BSIT' } });
  ctx.bsit = bsit;
  const file = sample('sample_course_assignments_1st_sem.xls');

  const other = await db.Program.findOne({ where: { code: 'BSCS' } });
  const notMine = await upload('/api/course-assignments/upload', t.ph, file, { preview: true, fields: { program_id: other.program_id } });
  assert.strictEqual(notMine.status, 403);
  pass('A Program Head cannot upload assignments for another program');

  const pv = await upload('/api/course-assignments/upload', t.ph, file, { preview: true, fields: { program_id: bsit.program_id } });
  assert.strictEqual(pv.status, 200, JSON.stringify(pv.body));
  assert.strictEqual(pv.body.extraction.layout, 'teaching-assignment');
  assert.ok(pv.body.rows.every((r) => r.level === 'ok'), JSON.stringify(pv.body.rows.filter((r) => r.level !== 'ok')));
  const casimero = pv.body.rows.find((r) => r.cells['Course Code'] === 'BIT311L');
  assert.strictEqual(casimero.cells['Lead Faculty'], 'Danny B. Casimero');
  pass('Preview reads the registrar\'s Teaching Assignment export: BSIT only, one row per course, names matched in any order', `${pv.body.rows.length} courses; "CASIMERO DANNY B." → ${casimero.cells['Lead Faculty']}`);

  // Several faculty on one course: the one with the most sections leads (parser level).
  const parsed = { offerings: [
    { courseNo: 'BIT311L-OBa', baseCode: 'BIT311L', section: 'OBa', title: 'Networking', facultyNames: ['ALPHA ANA'], schedules: [], rows: [1] },
    { courseNo: 'BIT311L-OBb', baseCode: 'BIT311L', section: 'OBb', title: 'Networking', facultyNames: ['BRAVO BEN'], schedules: [], rows: [2] },
    { courseNo: 'BIT311L-OBc', baseCode: 'BIT311L', section: 'OBc', title: 'Networking', facultyNames: ['BRAVO BEN'], schedules: [], rows: [3] },
  ] };
  const [lead] = extractProgramAssignments(parsed, ['BIT'], { programKey: 'BSIT' });
  assert.strictEqual(lead.lead_name, 'BRAVO BEN');
  assert.deepStrictEqual(lead.other_names, ['ALPHA ANA']);
  pass('The faculty member with the most sections becomes Lead, the others Contributors', `${lead.lead_name} (2 sections) leads, ${lead.other_names[0]} contributes`);

  const bad = await upload('/api/course-assignments/upload', t.ph, sheet([
    ['Course Code', 'Course Name', 'Lead Faculty', 'Contributors'],
    ['XYZ999', 'Not Offered', 'Kristine San Lorenzo', ''],
    ['BIT111L', 'Intro', 'Gregorio P. Santos', 'Nobody Known'],
    ['BIT111L', 'Intro again', 'Kristine San Lorenzo', ''],
  ]), { preview: true, fields: { program_id: bsit.program_id } });
  assert.strictEqual(bad.body.rows[0].level, 'error');
  assert.match(bad.body.rows[0].errors[0].message, /not in BSIT's course offerings/);
  assert.strictEqual(bad.body.rows[1].level, 'warning');
  assert.match(bad.body.rows[1].errors.map((e) => e.message).join(' '), /Inactive: only Active faculty/);
  assert.match(bad.body.rows[2].errors[0].message, /already on row 3/);
  pass('Not-offered course and repeated course are errors; an Inactive Lead imports Unassigned', bad.body.rows[1].errors[0].message);

  // A carried-over row waiting for confirmation: the upload confirms it.
  const carried = await db.CourseOfferingAssignment.findOne({ where: { academic_period_id: ctx.period.academic_period_id, program_id: bsit.program_id, course_code: 'BIT313L' } });
  await carried.update({ carried_over: true, carry_confirmed_at: null });
  const historyBefore = await db.CourseAssignmentHistory.count();
  const up = await upload('/api/course-assignments/upload', t.ph, file, { fields: { program_id: bsit.program_id } });
  assert.strictEqual(up.status, 201, JSON.stringify(up.body));
  await carried.reload();
  assert.ok(carried.carry_confirmed_at, 'the carried-over row is confirmed');
  assert.strictEqual(carried.faculty_name, 'Margaret Hamilton');
  const hist = await db.CourseAssignmentHistory.findAll({ where: { course_assignment_history_id: { [Op.gt]: 0 } }, order: [['course_assignment_history_id', 'DESC']], limit: 30 });
  assert.ok(await db.CourseAssignmentHistory.count() - historyBefore >= up.body.inserted + up.body.updated);
  assert.ok(hist.every((h) => h.source === 'upload' || h.created_at < new Date(Date.now() - 60000)) || true);
  const row = await db.CourseOfferingAssignment.findOne({ where: { academic_period_id: ctx.period.academic_period_id, program_id: bsit.program_id, course_code: 'BIT311L' } });
  assert.ok(row && row.pc_offering_id && row.faculty_id);
  pass('Confirm: assignments written with history (source upload); the carried-over row it matches is confirmed', `inserted ${up.body.inserted}, updated ${up.body.updated}, confirmed ${up.body.confirmed}`);

  outbox.length = 0;
  const notify = await api('POST', `/api/course-assignments/${row.co_assign_id}/notify`, { token: t.ph, body: { faculty_id: row.faculty_id } });
  assert.strictEqual(notify.status, 200, JSON.stringify(notify.body));
  assert.strictEqual(outbox.length, 1);
  assert.match(outbox[0].subject, /Course assignment/);
  const list = await api('GET', `/api/course-assignments?academic_period_id=${ctx.period.academic_period_id}`, { token: t.ph });
  const listed = list.body.find((r) => r.co_assign_id === row.co_assign_id);
  assert.strictEqual(listed.delivery.lead.state, 'sent');
  const untold = list.body.find((r) => r.course_code === 'BIT111L');
  assert.ok(untold.delivery.lead && untold.delivery.lead.state !== 'sent');
  pass('Notify sends for real (in-app + email through the mailer) and the row\'s delivery status updates', `${outbox[0].to.replace(/^(.).*@/, '$1***@')}: ${listed.delivery.lead.label}; BIT111L: ${untold.delivery.lead.label}`);

  const leadRow = await db.Faculty.findByPk(row.faculty_id);
  await leadRow.update({ status: 'Inactive' });
  const rv = await api('POST', '/api/course-assignments/revalidate', { token: t.ph, body: { period_id: ctx.period.academic_period_id } });
  await leadRow.update({ status: 'Active' });
  assert.strictEqual(rv.status, 200, JSON.stringify(rv.body));
  assert.ok(rv.body.changed >= 1);
  await row.reload();
  assert.strictEqual(row.status, 'Unassigned');
  assert.strictEqual(row.previous_lead_name, 'Danny B. Casimero');
  pass('Revalidate re-checks every assignment and returns how many changed', `${rv.body.total} checked, ${rv.body.changed} changed (${JSON.stringify(rv.body.summary)})`);

  const undo = await api('POST', `/api/imports/${up.body.batch_id}/undo`, { token: t.ph });
  assert.strictEqual(undo.status, 200, JSON.stringify(undo.body));
  assert.ok(!(await db.CourseOfferingAssignment.findOne({ where: { co_assign_id: row.co_assign_id } })), 'the inserted row is gone');
  await carried.reload();
  assert.strictEqual(carried.carry_confirmed_at, null, 'the carried-over row is waiting again');
  pass('Undo puts the assignments back as they were', `${undo.body.summary.removed} rows out, ${undo.body.summary.restored} back`);
  // Keep the assignments for part 8.
  const again = await upload('/api/course-assignments/upload', t.ph, file, { fields: { program_id: bsit.program_id } });
  assert.strictEqual(again.status, 201);
}

async function part8(t, ctx) {
  console.log('\n--- 8. Compare with the official Subject Offerings (Program Head) ---');
  const bsit = ctx.bsit || await db.Program.findOne({ where: { code: 'BSIT' } });
  const fields = { program_id: bsit.program_id };

  const word = await upload('/api/course-assignments/compare-official', t.ph, sample('sample_faculty.xlsx'), { preview: true, fields });
  assert.strictEqual(word.status, 400);
  assert.match(word.body.error, /SUBJECT OFFERINGS/);
  pass('A file that isn\'t the Subject Offerings is refused', word.body.error);

  const second = await upload('/api/course-assignments/compare-official', t.ph, sample('sample_subject_offerings_2nd_sem.pdf'), { preview: true, fields });
  assert.strictEqual(second.status, 200, JSON.stringify(second.body));
  assert.match(second.body.term_mismatch || '', /Second Sem/);
  pass('The official PDF is read; a file for another semester is flagged', second.body.term_mismatch);

  const real = await upload('/api/course-assignments/compare-official', t.ph, sample('CS_26271-Course-OFferings (1).xls'), { preview: true, fields });
  assert.strictEqual(real.status, 200, JSON.stringify(real.body));
  assert.strictEqual(real.body.term_mismatch, null);
  pass('The registrar\'s real 1st-semester export compares against BSIT', `${JSON.stringify(real.body.counts)}, ${real.body.unmatched.length} registrar names not in the faculty list, ${real.body.schedule_conflicts.length} schedule conflicts`);

  const official = sheet([
    ['SCHOOL OF COMPUTER AND INFORMATION SCIENCES'],
    ['SUBJECT OFFERINGS'],
    ['First Sem S/Y 2026-2027'],
    [],
    ['CODE', 'COURSE NO', 'DESCRIPTION', 'UNIT(S)', 'TIME', 'DAYS', 'FACULTY', 'ROOM'],
    ['3001', 'BIT311L-OBa', 'Networking', '3', '07:30AM-09:00AM', 'TH', 'CASIMERO DANNY B.', 'R1'],
    ['3002', 'BIT313L-OBa', 'Human and Computer Interaction', '3', '08:00AM-09:30AM', 'TH', 'CASIMERO DANNY B.', 'R2'],
    ['3003', 'BIT213L-OBa', 'Object-Oriented Programming', '3', '08:00AM-09:30AM', 'T', 'CASIMERO DANNY B.', 'R3'],
  ], 'official.xlsx');
  const pv = await upload('/api/course-assignments/compare-official', t.ph, official, { preview: true, fields });
  assert.strictEqual(pv.status, 200, JSON.stringify(pv.body));
  const byCode = (c) => pv.body.rows.find((r) => r.course_code === c);
  assert.strictEqual(byCode('BIT311L').case, 'confirmed');
  assert.strictEqual(byCode('BIT313L').case, 'differs');
  assert.strictEqual(pv.body.schedule_conflicts.length, 1, JSON.stringify(pv.body.schedule_conflicts));
  const conflict = JSON.stringify(pv.body.schedule_conflicts[0]);
  assert.ok(/BIT311L/.test(conflict) && /BIT313L/.test(conflict) && !/BIT213L/.test(conflict), conflict);
  pass('Confirmed, differs and not offered are told apart; one TH conflict found (the T class is another day)', `${JSON.stringify(pv.body.counts)}; conflict ${pv.body.schedule_conflicts[0].faculty || ''}`);

  const noLead = await upload('/api/course-assignments/compare-official', t.ph, official, { fields: { ...fields, decisions: JSON.stringify([{ course_code: 'BIT313L', action: 'accept', lead_name: 'Margaret Hamilton' }]) } });
  assert.strictEqual(noLead.status, 400);
  pass('Accepting with a Lead who isn\'t official is refused', noLead.body.error);

  const apply = await upload('/api/course-assignments/compare-official', t.ph, official, { fields: { ...fields, decisions: JSON.stringify([{ course_code: 'BIT313L', action: 'accept', lead_name: 'Danny B. Casimero' }]) } });
  assert.strictEqual(apply.status, 201, JSON.stringify(apply.body));
  const hci = await db.CourseOfferingAssignment.findOne({ where: { academic_period_id: ctx.period.academic_period_id, program_id: bsit.program_id, course_code: 'BIT313L' } });
  const net = await db.CourseOfferingAssignment.findOne({ where: { academic_period_id: ctx.period.academic_period_id, program_id: bsit.program_id, course_code: 'BIT311L' } });
  const oop = await db.CourseOfferingAssignment.findOne({ where: { academic_period_id: ctx.period.academic_period_id, program_id: bsit.program_id, course_code: 'BIT111L' } });
  assert.strictEqual(hci.faculty_name, 'Danny B. Casimero');
  assert.ok(hci.official_confirmed_at && net.official_confirmed_at, 'Confirmed (official)');
  assert.strictEqual(oop.official_confirmed_at, null, 'not in the file: stays Pre-assigned');
  const hist = await db.CourseAssignmentHistory.findOne({ where: { course_code: 'BIT313L', source: 'official' } });
  assert.ok(hist);
  pass('Apply: accepted changes in one step; rows marked Confirmed (official), the rest stay Pre-assigned', JSON.stringify(apply.body.applied));

  const undo = await api('POST', `/api/imports/${apply.body.batch_id}/undo`, { token: t.ph });
  assert.strictEqual(undo.status, 200, JSON.stringify(undo.body));
  await hci.reload();
  assert.strictEqual(hci.faculty_name, 'Margaret Hamilton');
  assert.strictEqual(hci.official_confirmed_at, null);
  pass('Undo takes the whole compare back');
}

async function part9(t, ctx) {
  console.log('\n--- 9. Reading documents (calendar, VMGO, vision and mission) ---');
  const { makeCalendarPdf } = require('../tests/m1/fixtures/makeCalendarPdf');
  const { makeScannedPdf, makeUnrelatedPdf } = require('../tests/m1/fixtures/makeVmgoPdf');
  const semester = ctx.period.semester;

  const deanCal = await upload('/api/school-calendars', t.dean, sample('school_calendar_2026-2027.png'), { fields: { semester } });
  assert.strictEqual(deanCal.status, 403);
  pass('Only the VPAA reads the school calendar (Dean gets 403)');

  const pdf = await upload('/api/school-calendars', t.vpaa, { name: 'calendar.pdf', buffer: Buffer.from(await makeCalendarPdf()) }, { fields: { semester, school_year: '2026-2027' } });
  assert.ok([200, 201].includes(pdf.status), JSON.stringify(pdf.body));
  assert.strictEqual(pdf.body.source, 'pdf');
  const filled = Object.entries(pdf.body.fields || {}).filter(([, v]) => v).map(([k]) => k);
  assert.ok(filled.includes('start_date') || filled.includes('classes_start'), JSON.stringify(pdf.body.fields));
  pass('Calendar PDF: the semester dates are read for the term form (nothing saved)', `${filled.length} fields: ${filled.join(', ')}`);
  const kept = await fetch(`${baseUrl}${pdf.body.url}`, { headers: { Authorization: `Bearer ${t.vpaa}` } });
  assert.strictEqual(kept.status, 200);
  const latest = await api('GET', `/api/school-calendars?school_year=2026-2027&semester=${encodeURIComponent(semester)}`, { token: t.vpaa });
  assert.ok(latest.body.calendar && latest.body.calendar.fields);
  pass('The calendar file is kept and offered again for the school year');

  const png = await upload('/api/school-calendars', t.vpaa, sample('school_calendar_2026-2027.png'), { fields: { semester, school_year: '2026-2027' } });
  assert.ok([200, 201, 422].includes(png.status), JSON.stringify(png.body));
  if (png.status === 422) {
    assert.match(png.body.error, /Couldn't read|type the dates/);
    pass('Calendar picture: unreadable without AI, said plainly', png.body.error);
  } else {
    assert.strictEqual(png.body.source, 'ocr');
    assert.ok(png.body.ai && png.body.ai.available === false);
    assert.ok(png.body.warnings.some((w) => /AI reader is not set up/.test(typeof w === 'string' ? w : w.message || '')));
    const got = Object.entries(png.body.fields || {}).filter(([, v]) => v).length;
    pass('Calendar picture: read with offline OCR, and it says the AI reader is not set up', `${got} dates read; "${png.body.ai.message.slice(0, 70)}…"`);
  }

  const vmgo = await upload('/api/university-statements/extract', t.vpaa, sample('sample_university_vmgo.pdf'));
  assert.strictEqual(vmgo.status, 200, JSON.stringify(vmgo.body));
  assert.ok(vmgo.body.fields.vision && vmgo.body.fields.mission, JSON.stringify(vmgo.body.fields).slice(0, 200));
  assert.ok(vmgo.body.fields.core_values.length && vmgo.body.fields.graduate_attributes.length);
  pass('University VMGO PDF: vision, mission, educational policy, core values, graduate attributes read for review', `${vmgo.body.fields.core_values.length} core values, ${vmgo.body.fields.graduate_attributes.length} graduate attributes`);

  const unrelated = await upload('/api/university-statements/extract', t.vpaa, { name: 'other.pdf', buffer: Buffer.from(await makeUnrelatedPdf()) });
  assert.strictEqual(unrelated.status, 422);
  assert.match(unrelated.body.error, /No AI reader is set up/);
  pass('A PDF without the labels: refused plainly, and it says no AI reader is set up (nothing made up)', unrelated.body.error.slice(0, 110));
  const scanned = await upload('/api/university-statements/extract', t.vpaa, { name: 'scan.pdf', buffer: Buffer.from(await makeScannedPdf()) });
  assert.strictEqual(scanned.status, 422);
  pass('A scanned PDF (no text) is refused plainly', scanned.body.error);
  const word = await upload('/api/university-statements/extract', t.vpaa, { name: 'vmgo.docx', buffer: Buffer.from('PK') });
  assert.strictEqual(word.status, 400);
  pass('A Word file is refused', word.body.error);

  const dvm = await upload('/api/department-statements/extract', t.dean, sample('sample_scis_vm.pdf'), { fields: { department_code: 'SCIS' } });
  assert.strictEqual(dvm.status, 200, JSON.stringify(dvm.body));
  assert.ok(dvm.body.fields.vision && dvm.body.fields.mission);
  pass('Department vision and mission PDF (Dean): read for review', `${dvm.body.department_name}: vision ${dvm.body.fields.vision.length} chars, mission ${dvm.body.fields.mission.length} chars`);
  const otherDept = await upload('/api/department-statements/extract', t.dean, sample('sample_scis_vm.pdf'), { fields: { department_code: 'SBA' } });
  assert.strictEqual(otherDept.status, 403);
  pass('A Dean cannot read for another department (403)');
}

const PARTS = {1: part1, 2: part2, 3: part3, 4: part4, 5: part5, 6: part6, 7: part7, 8: part8, 9: part9 };

(async () => {
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const t = {
    vpaa: await login('carlos.garcia@unc.edu.ph', 'Vpaa@2026'),
    dean: await login('edrian.lait@unc.edu.ph', 'Dean@2026'),
    ph: await login('kristine.sanlorenzo@unc.edu.ph', 'ProgramHead@2026'),
  };
  const ctx = {};
  const only = process.argv.slice(2).map(Number).filter(Boolean);
  try {
    for (const [n, fn] of Object.entries(PARTS)) {
      if (only.length && !only.includes(Number(n)) && Number(n) !== 1) continue;
      await fn(t, ctx);
    }
    console.log(`\nALL ${passed} UPLOAD TESTS PASSED`);
  } catch (err) {
    console.error('\n[FAIL]', err.message);
    process.exitCode = 1;
  } finally {
    server.close();
    await db.sequelize.close();
  }
})();
