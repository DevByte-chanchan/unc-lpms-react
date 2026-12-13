'use strict';

/**
 * Demo data for the tables added after the Dean's consultation (migrations 021–026).
 * Run by `npm run db:reset` after the master seed and the course catalog (018).
 *
 *   term_due_dates             the VPAA's deadlines for the current term: learning plan 7 days
 *                              before Start of classes, TOS and questionnaire 14 days before
 *                              each exam (services/termDueDates.js)
 *   program_curricula          BSIT's Program of Study from the registrar's workbook
 *   curriculum_courses         (seeders/data/program-of-study/Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx;
 *   curriculum_year_levels     its header says Revision 04), followed by all four year levels this term
 *   nte_records                one Notice to Explain, for an overdue learning plan
 *   program_document_versions  the program documents already seeded, as version 1
 *
 * Safe to run again: every step checks for its own rows first.
 */
const path = require('path');
const db = require('../models');
const { termDeadlines } = require('../services/termDueDates');
const curricula = require('../services/curriculumService');
const { parseProgramOfStudyWorkbook } = require('../utils/m1/programOfStudyWorkbook');
const { programCoursePrefixes, matchesPrefixes } = require('../utils/m1/courseCodeRules');
const { formatCredit, formatContactHrs } = require('../utils/m1/courseNumbers');

const BSIT_WORKBOOK = path.join(__dirname, 'data', 'program-of-study', 'Rev_2__BSIT___PROGRAM_OF_STUDY.xlsx');

async function seedDeadlines(term, vpaa) {
  if (await db.TermDueDate.count({ where: { academic_period_id: term.academic_period_id } })) return 'kept';
  // One rule (utils/deadlineHelper.js): learning plan 7 days before Start of classes, TOS 7 days before each exam.
  await termDeadlines(term.academic_period_id);
  return 'from the one deadline rule (learning plan / TOS: 7 days before Start of classes / each exam)';
}

async function seedBsitCurriculum(term, head) {
  const program = await db.Program.findOne({ where: { code: 'BSIT' } });
  if (!program) return 'no BSIT program';
  if (await db.ProgramCurriculum.count({ where: { program_id: program.program_id } })) return 'kept';
  const wb = parseProgramOfStudyWorkbook(BSIT_WORKBOOK, { filename: path.basename(BSIT_WORKBOOK) });
  const prefixes = programCoursePrefixes(program.code);
  const rows = wb.courses
    .filter((c) => c.in_curriculum && matchesPrefixes(c.course_code, prefixes))
    .map((c) => ({
      course_no: c.course_code,
      course_title: c.title,
      credit: formatCredit({ lec: c.lec_units, lab: c.lab_units, nonCredit: c.non_credit }),
      contact_hrs: formatContactHrs({ lec: c.lec_units, lab: c.lab_units, hrsPerWeek: c.hrs_per_week }),
      year_lvl: curricula.YEAR_LONG[c.year_level] || null,
      semester: c.semester,
      prerequisites_text: c.prerequisites_text || null,
      po_mapping: c.po_mapping || null,
      corequisites_text: (c.corequisites || []).join(', ') || null,
    }));
  const { curriculum } = await curricula.recordRevision({
    programId: program.program_id,
    header: { revision: wb.revision, cmo: wb.cmo, effectivity: wb.effectivity, doc_control_no: wb.doc_control_no, summary_of_changes: wb.summary_of_changes },
    rows,
    filename: path.basename(BSIT_WORKBOOK),
    actor: head,
  });
  const id = curriculum.curriculum_id;
  await curricula.setMapping(program.program_id, term.academic_period_id, { 1: id, 2: id, 3: id, 4: id }, head);
  return `${curricula.revLabel(curriculum)} (${wb.cmo}), ${rows.length} BSIT courses, all year levels`;
}

async function seedNte(term, head) {
  if (await db.NteRecord.count()) return 'kept';
  // An assignment in the current term whose learning plan is not yet approved, preferably not the Program Head's own.
  const assignments = await db.CourseOfferingAssignment.findAll({
    where: { academic_period_id: term.academic_period_id }, order: [['co_assign_id', 'ASC']], raw: true,
  });
  const offeringIds = [...new Set(assignments.map((x) => x.pc_offering_id).filter(Boolean))];
  const offerings = offeringIds.length
    ? await db.ProgramCourseOffering.findAll({ where: { pc_offering_id: offeringIds }, raw: true })
    : [];
  const offeringById = new Map(offerings.map((o) => [Number(o.pc_offering_id), o]));
  const unapprovedAssignments = assignments.filter((x) => {
    const off = offeringById.get(Number(x.pc_offering_id));
    if (!off) return false;
    const st = String(off.status || '').toLowerCase();
    return !off.approved_at && st !== 'approved';
  });
  const a = unapprovedAssignments.find((x) => x.faculty_id && head && Number(x.faculty_id) !== Number(head.faculty_id))
    || unapprovedAssignments.find((x) => x.faculty_id)
    || unapprovedAssignments[0];
  if (!a) return 'no unapproved learning plan this term';
  const faculty = a.faculty_id ? await db.Faculty.findByPk(a.faculty_id, { raw: true }) : null;
  const user = a.faculty_id ? await db.User.findOne({ where: { faculty_id: a.faculty_id }, raw: true }) : null;
  const due = await db.TermDueDate.findOne({ where: { academic_period_id: term.academic_period_id, item: 'learning_plan' }, raw: true });
  const offering = offeringById.get(Number(a.pc_offering_id)) || null;
  const course = offering ? await db.Course.findByPk(offering.course_id, { raw: true }) : null;
  await db.NteRecord.create({
    academic_period_id: term.academic_period_id,
    pc_offering_id: a.pc_offering_id,
    program_id: a.program_id,
    faculty_id: a.faculty_id || null,
    faculty_user_id: user ? user.user_id : null,
    faculty_name: (faculty && faculty.name) || a.faculty_name,
    course_code: (course && course.course_no) || a.course_code,
    course_title: (course && course.course_title) || a.course_name || null,
    item: 'learning_plan',
    due_date: due ? due.due_date : null,
    nte_issued_at: new Date(),
    issued_by: head ? head.user_id : null,
    issued_by_name: head ? head.name : null,
    email_status: 'skipped',
  });
  return `${a.course_code}, ${(faculty && faculty.name) || a.faculty_name}, learning plan`;
}

async function seedDocumentVersions(head) {
  let made = 0;
  // Course documents (COAEP / CO–PO), as migration 025 does for existing ones.
  const docs = await db.CourseDocument.findAll({ attributes: ['kind', 'pc_offering_id', 'file_name', 'content_type', 'data', 'parsed_json', 'uploaded_by', 'updatedAt'], raw: true });
  for (const d of docs) {
    if (await db.ProgramDocumentVersion.count({ where: { kind: d.kind, pc_offering_id: d.pc_offering_id } })) continue;
    const o = await db.ProgramCourseOffering.findByPk(d.pc_offering_id, { attributes: ['program_id'], raw: true });
    await db.ProgramDocumentVersion.create({
      kind: d.kind, pc_offering_id: d.pc_offering_id, program_id: o ? o.program_id : null, version: 1,
      file_name: d.file_name, content_type: d.content_type, data: d.data, content_json: d.parsed_json,
      uploaded_by: d.uploaded_by, uploaded_by_name: null, uploaded_at: d.updatedAt || new Date(),
    });
    made += 1;
  }
  // Each program's PO–PEO table.
  const programs = await db.Program.findAll({ attributes: ['program_id'], raw: true });
  for (const p of programs) {
    const programOutcomes = await db.ProgramOutcome.findAll({ where: { program_id: p.program_id }, order: [['po_id', 'ASC']], raw: true });
    if (!programOutcomes.length) continue;
    if (await db.ProgramDocumentVersion.count({ where: { kind: 'po-peo', program_id: p.program_id, pc_offering_id: null } })) continue;
    const peos = db.ProgramEducationalObjective
      ? await db.ProgramEducationalObjective.findAll({ where: { program_id: p.program_id }, raw: true })
      : [];
    await db.ProgramDocumentVersion.create({
      kind: 'po-peo', pc_offering_id: null, program_id: p.program_id, version: 1,
      content_json: JSON.stringify({ programOutcomes, peos }),
      uploaded_by: head ? head.user_id : null, uploaded_by_name: head ? head.name : null, uploaded_at: new Date(),
    });
    made += 1;
  }
  return `${made} document(s) as version 1`;
}

async function seedDeanRevisions({ quiet = false } = {}) {
  const term = await db.AcademicPeriod.findOne({ where: { is_active: true } });
  if (!term) {
    if (!quiet) console.log('[seed:dean] No current term: nothing seeded.');
    return;
  }
  const vpaa = await db.User.findOne({ where: { email: 'carlos.garcia@unc.edu.ph' } });
  const bsit = await db.Program.findOne({ where: { code: 'BSIT' } });
  const head = bsit && bsit.stakeholder_id ? await db.User.findByPk(bsit.stakeholder_id) : null;
  const results = {
    deadlines: await seedDeadlines(term, vpaa),
    curriculum: await seedBsitCurriculum(term, head),
    nte: await seedNte(term, head),
    versions: await seedDocumentVersions(head),
  };
  if (!quiet) {
    for (const [k, v] of Object.entries(results)) console.log(`[seed:dean] ${k}: ${v}`);
  }
}

if (require.main === module) {
  seedDeanRevisions()
    .then(() => db.sequelize.close())
    .then(() => process.exit(0))
    .catch((err) => { console.error('[seed:dean] Failed:', err); process.exit(1); });
}

module.exports = { seedDeanRevisions };
