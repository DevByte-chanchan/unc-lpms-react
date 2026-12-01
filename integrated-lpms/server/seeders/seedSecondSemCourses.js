'use strict';

/**
 * Second-semester standardized Learning Plans, built the same way as the HCI (BIT313L) seed:
 *   - BIT324L Software Engineering
 *   - BIT322L Applications Development and Emerging Technologies
 *
 * For each course it seeds:
 *   1. A previous term, 2nd Semester SY 2025-2026 (closed), when it doesn't exist yet.
 *   2. An APPROVED Learning Plan in that term: COAEP (COs, CO-PO alignments, ILOs with tools,
 *      weights, targets, IED levels), 16 weeks of topics/subtopics, TLAs, assessments, weekly
 *      references, and the assignment with its full approval chain
 *      (ASSIGNED -> SUBMITTED -> Library, Program Head, Dean ACCEPTED). This is the source of
 *      "Import Previous" in the syllabus sections and the weekly content form.
 *   3. The CURRENT term's offering (the active term, unassigned): its placeholder COs/ILOs are
 *      replaced by the course's COAEP (COs, CO-PO alignments, ILOs, assessment tools, weights),
 *      the course description is set, it is linked to the approved plan (base_pc_offering_id),
 *      and its COAEP / CO-PO course documents are stored, exactly like HCI's draft offering.
 *      Weekly content stays empty: the instructor composes it (or imports it).
 *
 * Safe to run again: a course whose previous-term plan already exists is skipped, and a current
 * offering that is already assigned or has weekly content is never changed.
 *
 *   node seeders/seedSecondSemCourses.js
 */

require('dotenv').config();
const { Op } = require('sequelize');
const db = require('../models');

const COURSES = [
  require('./softwareEngineeringData'),
  require('./appDevEmergingTechData'),
];

const PREVIOUS_TERM = {
  label: '2nd Semester SY 2025-2026',
  school_year: '2025-2026',
  semester: '2nd Semester',
  is_active: false,
  // Same sort_order as 1st Semester SY 2025-2026: terms are listed by sort_order then id (both
  // DESC), so this newer row lands between that term and 1st Semester SY 2026-2027.
  sort_order: 1,
  status: 'Closed',
  closed_at: new Date('2026-05-01T07:59:59Z'),
  start_date: '2025-11-10',
  end_date: '2026-04-25',
  classes_start: '2025-11-17',
  prelim_exam: '2025-12-19',
  midterm_exam: '2026-01-30',
  semifinal_exam: '2026-03-06',
  final_exam: '2026-04-17',
};

const PREV_ASSIGNED = new Date('2025-11-03T08:00:00Z');
const PREV_SUBMITTED = new Date('2025-11-12T09:00:00Z');
const PREV_LIBRARY = new Date('2025-11-13T10:00:00Z');
const PREV_PROGRAM_HEAD = new Date('2025-11-14T14:00:00Z');
const PREV_APPROVED = new Date('2025-11-17T16:00:00Z');

// Institutional orientation references (same records the HCI seed files under BIT313L).
const SHARED_REFERENCES = {
  'unc-handbook': { type: 'Online Resources', title: 'UNC Student Handbook & Institutional Academic Policies', author: 'University of Nueva Caceres', isbn: null, link: 'https://unc.edu.ph/student-handbook', publisher: 'University of Nueva Caceres', publication_year: null, copies: null },
  'ccs-vmo': { type: 'Open Educational Resources', title: 'CCS Vision, Mission, and Quality Objectives Curated Syllabi Kit', author: "CCS Dean's Office", isbn: '978-971-0000-01-1', link: 'https://unc.edu.ph/ccs-vmo', publisher: 'UNC SCIS', publication_year: '2024-06-01', copies: null },
};

const WEEKS_PER_CO = 4;
const WEEK_HOURS = 5.0;
const WEEK_MINUTES = WEEK_HOURS * 60;
const ORIENTATION_MINUTES = 120;
const PERIOD_OF_CO = ['p', 'm', 's', 'f'];
const WEIGHT_FIELD = { p: 'prelim_weight', m: 'midterm_weight', s: 'semi_weight', f: 'final_weight' };

// ---------------------------------------------------------------------------
// Validation: the data must meet the same standards as the HCI seed before anything is written.
// ---------------------------------------------------------------------------
function validateCourseData(data) {
  const problems = [];
  const code = data.meta.course_no;
  const refKeys = new Set([...data.references.map((r) => r.key), ...Object.keys(SHARED_REFERENCES)]);
  const textbookKeys = new Set(data.references.filter((r) => r.type === 'Textbook').map((r) => r.key));
  const tooLong = (value, max, what) => { if (String(value || '').length > max) problems.push(`${what} is longer than ${max} characters: "${value}"`); };

  if (data.courseOutcomes.length !== 4) problems.push('expected 4 course outcomes');
  data.courseOutcomes.forEach((co, i) => tooLong(co, 500, `CO${i + 1}`));
  if (data.poAlignments.length !== data.courseOutcomes.length) problems.push('one PO alignment list is needed per CO');
  data.poAlignments.flat().forEach((a) => {
    if (!['I', 'E', 'D'].includes(a.level)) problems.push(`PO${a.po_id} level must be I, E or D`);
  });

  if (data.iloTemplates.length !== 13) problems.push('expected 13 ILOs (1 orientation + 3 per CO)');
  const orientation = data.iloTemplates.filter((i) => i.is_orientation);
  if (orientation.length !== 1 || orientation[0].coIdx !== 0) problems.push('expected exactly one orientation ILO, under CO1');
  for (let coIdx = 0; coIdx < 4; coIdx += 1) {
    const graded = data.iloTemplates.filter((i) => i.coIdx === coIdx && !i.is_orientation);
    const field = WEIGHT_FIELD[PERIOD_OF_CO[coIdx]];
    const sum = graded.reduce((s, i) => s + Number(i[field] || 0), 0);
    if (sum !== 100) problems.push(`CO${coIdx + 1} ILO ${field} must total 100 (is ${sum})`);
    const hours = data.iloTemplates.filter((i) => i.coIdx === coIdx).reduce((s, i) => s + Number(i.hours || 0), 0);
    if (hours !== WEEKS_PER_CO * WEEK_HOURS) problems.push(`CO${coIdx + 1} ILO hours must total ${WEEKS_PER_CO * WEEK_HOURS} (is ${hours})`);
  }

  const totalWeeks = WEEKS_PER_CO * data.courseOutcomes.length;
  if (data.weeklyCurriculum.length !== totalWeeks) problems.push(`expected ${totalWeeks} weeks of topics`);
  for (const week of data.weeklyCurriculum) {
    let total = 0;
    let orient = 0;
    for (const topic of week.topics) {
      tooLong(topic.title, 200, `Week ${week.weekIdx + 1} topic`);
      for (const sub of topic.subtopics) {
        tooLong(sub.title, 200, `Week ${week.weekIdx + 1} subtopic`);
        total += sub.minutes;
        if (topic.is_orientation) orient += sub.minutes;
      }
    }
    if (total !== WEEK_MINUTES) problems.push(`Week ${week.weekIdx + 1} subtopics total ${total} minutes, expected ${WEEK_MINUTES}`);
    if (week.weekIdx === 0 && orient !== ORIENTATION_MINUTES) problems.push(`Week 1 orientation totals ${orient} minutes, expected ${ORIENTATION_MINUTES}`);
    if (week.weekIdx !== 0 && orient !== 0) problems.push(`Week ${week.weekIdx + 1} must not have orientation topics`);
  }

  if (data.weeklyReferencePairs.length !== totalWeeks) problems.push(`expected ${totalWeeks} weekly reference lists`);
  data.weeklyReferencePairs.forEach((entries, wIdx) => {
    const norm = entries.map((e) => (typeof e === 'string' ? { ref: e, is_orientation: false } : e));
    norm.forEach((e) => { if (!refKeys.has(e.ref)) problems.push(`Week ${wIdx + 1} cites unknown reference "${e.ref}"`); });
    const slices = wIdx === 0 ? [true, false] : [false];
    for (const isOrient of slices) {
      if (!norm.some((e) => Boolean(e.is_orientation) === isOrient && textbookKeys.has(e.ref))) {
        problems.push(`Week ${wIdx + 1}${isOrient ? ' orientation' : ''} cites no Textbook`);
      }
    }
  });

  const gradedSeen = new Map();
  if (data.weeklyTlasAndAssessments.length !== totalWeeks) problems.push(`expected ${totalWeeks} weeks of TLAs`);
  for (const week of data.weeklyTlasAndAssessments) {
    const expectedPeriod = PERIOD_OF_CO[Math.floor(week.weekIdx / WEEKS_PER_CO)];
    if (week.period !== expectedPeriod) problems.push(`Week ${week.weekIdx + 1} period should be '${expectedPeriod}'`);
    week.tlas.forEach((t) => {
      tooLong(t.name, 200, `Week ${week.weekIdx + 1} TLA`);
      if (!['preclass', 'inclass', 'postclass'].includes(t.phase)) problems.push(`Week ${week.weekIdx + 1} TLA "${t.name}" has phase ${t.phase}`);
      if (!['S', 'T'].includes(t.by)) problems.push(`Week ${week.weekIdx + 1} TLA "${t.name}" performed_by must be S or T`);
    });
    for (const a of week.assessments) {
      tooLong(a.name, 100, `Week ${week.weekIdx + 1} assessment`);
      if (!week.tlas[a.tlaIdx]) problems.push(`Week ${week.weekIdx + 1} assessment "${a.name}" points to a missing TLA`);
      if (a.iloIdx == null) {
        if (Number(a.weight) !== 0) problems.push(`Week ${week.weekIdx + 1} formative "${a.name}" must weigh 0`);
        continue;
      }
      const ilo = data.iloTemplates[a.iloIdx];
      if (!ilo || ilo.is_orientation) { problems.push(`Week ${week.weekIdx + 1} "${a.name}" maps to an invalid ILO`); continue; }
      if (PERIOD_OF_CO[ilo.coIdx] !== week.period) problems.push(`Week ${week.weekIdx + 1} "${a.name}" maps to an ILO of another grading period`);
      if (Number(a.weight) !== Number(ilo[WEIGHT_FIELD[week.period]])) problems.push(`Week ${week.weekIdx + 1} "${a.name}" weight ${a.weight} differs from its ILO weight`);
      if (gradedSeen.has(a.iloIdx)) problems.push(`ILO ${a.iloIdx} is graded twice`);
      gradedSeen.set(a.iloIdx, true);
    }
  }
  data.iloTemplates.forEach((ilo, idx) => {
    if (!ilo.is_orientation && !gradedSeen.has(idx)) problems.push(`ILO ${idx} ("${ilo.description.slice(0, 40)}...") has no graded assessment`);
  });

  if (problems.length > 0) {
    throw new Error(`[${code}] data is not valid:\n  - ${problems.join('\n  - ')}`);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
async function findUserByEmail(email, t) {
  return db.User.findOne({ where: { email }, transaction: t });
}

async function resolveActors(program, t) {
  const programHead = await db.User.findByPk(program.program_head_id || program.stakeholder_id, { transaction: t });
  const dept = await db.Department.findByPk(program.dept_id, { transaction: t });
  const dean = dept?.stakeholder_id ? await db.User.findByPk(dept.stakeholder_id, { transaction: t }) : null;
  const librarian = (await db.User.findAll({ transaction: t }))
    .find((u) => (Array.isArray(u.roles) ? u.roles : [u.role]).includes('Director of Libraries'));
  if (!programHead || !dean || !librarian) {
    throw new Error('Could not find the Program Head, Dean, and Director of Libraries accounts for the approval chain.');
  }
  return { programHead, dean, librarian };
}

async function ensurePreviousTerm(t) {
  const existing = await db.AcademicPeriod.findOne({
    where: { school_year: PREVIOUS_TERM.school_year, semester: { [Op.in]: ['2nd Semester', '2'] } },
    transaction: t,
  });
  if (existing) return { period: existing, created: false };
  const period = await db.AcademicPeriod.create(PREVIOUS_TERM, { transaction: t });
  return { period, created: true };
}

async function resolveReferences(data, course, librarian, t) {
  const idByKey = new Map();
  const all = [
    ...Object.entries(SHARED_REFERENCES).map(([key, ref]) => ({ key, ...ref, shared: true })),
    ...data.references,
  ];
  let created = 0;
  for (const ref of all) {
    let row = await db.Reference.findOne({ where: { title: ref.title, archived: false }, transaction: t });
    if (!row) {
      row = await db.Reference.create({
        course_id: ref.shared ? null : course.course_id,
        course_no: ref.shared ? null : course.course_no,
        title: ref.title,
        type: ref.type,
        author: ref.author,
        isbn: ref.isbn,
        link: ref.link,
        publisher: ref.publisher,
        publication_year: ref.publication_year ? new Date(ref.publication_year) : null,
        copies: ref.copies,
        status: 'available',
        category: ref.category || null,
        created_by: librarian.user_id,
      }, { transaction: t });
      created += 1;
    }
    idByKey.set(ref.key, Number(row.reference_id));
    await db.CourseReference.findOrCreate({
      where: { course_id: course.course_id, reference_id: row.reference_id },
      defaults: { added_by: librarian.user_id, createdAt: PREV_ASSIGNED },
      transaction: t,
    });
  }
  return { idByKey, created };
}

// COs, CO-PO alignments, ILOs and 16 weeks for one offering. Returns ILO ids in template order and week ids.
async function createCoaepStructure(data, offering, stamp, t) {
  const iloIds = [];
  const weekIds = [];
  for (let coIdx = 0; coIdx < data.courseOutcomes.length; coIdx += 1) {
    const co = await db.CourseOutcome.create({
      pc_offering_id: offering.pc_offering_id,
      co_description: data.courseOutcomes[coIdx],
      createdAt: stamp.created,
      updatedAt: stamp.updated,
    }, { transaction: t });

    await db.ProgramOutcomeAlignment.bulkCreate(data.poAlignments[coIdx].map((a) => ({
      co_id: co.co_id,
      po_id: a.po_id,
      attainment_level: a.level,
      createdAt: stamp.created,
      updatedAt: stamp.updated,
    })), { transaction: t });

    for (const tpl of data.iloTemplates) {
      if (tpl.coIdx !== coIdx) continue;
      const ilo = await db.IntendedLearningOutcome.create({
        co_id: co.co_id,
        description: tpl.description,
        hours: tpl.hours,
        weeks: tpl.weeks,
        assessment_tool: tpl.assessment_tool,
        is_orientation: tpl.is_orientation,
        prelim_weight: tpl.prelim_weight,
        midterm_weight: tpl.midterm_weight,
        semi_weight: tpl.semi_weight,
        final_weight: tpl.final_weight,
        target: tpl.target,
        ied_level: tpl.ied_level,
        target_students_percent: 90,
        target_score_percent: 60,
        createdAt: stamp.created,
        updatedAt: stamp.updated,
      }, { transaction: t });
      iloIds[data.iloTemplates.indexOf(tpl)] = Number(ilo.ilo_id);
    }

    for (let w = 0; w < WEEKS_PER_CO; w += 1) {
      const week = await db.Week.create({
        co_id: co.co_id,
        hours: WEEK_HOURS,
        createdAt: stamp.created,
        updatedAt: stamp.updated,
      }, { transaction: t });
      weekIds.push(Number(week.week_id));
    }
  }
  return { iloIds, weekIds };
}

async function createWeeklyContent(data, course, weekIds, iloIds, refIds, stamp, t) {
  const counts = { topics: 0, subtopics: 0, tlas: 0, assessments: 0, weeklyRefs: 0 };

  for (let wIdx = 0; wIdx < data.weeklyReferencePairs.length; wIdx += 1) {
    for (const entry of data.weeklyReferencePairs[wIdx]) {
      const e = typeof entry === 'string' ? { ref: entry, is_orientation: false } : entry;
      await db.WeeklyReference.create({
        week_id: weekIds[wIdx],
        reference_id: refIds.get(e.ref),
        is_orientation: Boolean(e.is_orientation),
        createdAt: stamp.created,
        updatedAt: stamp.updated,
      }, { transaction: t });
      counts.weeklyRefs += 1;
    }
  }

  for (const week of data.weeklyCurriculum) {
    for (const topicObj of week.topics) {
      const [topic, wasCreated] = await db.Topic.findOrCreate({
        where: { title: topicObj.title, course_id: course.course_id, parent_topic_id: null },
        defaults: { createdAt: stamp.created, updatedAt: stamp.updated },
        transaction: t,
      });
      if (wasCreated) counts.topics += 1;
      for (let i = 0; i < topicObj.subtopics.length; i += 1) {
        const sub = topicObj.subtopics[i];
        await db.Subtopic.create({
          week_id: weekIds[week.weekIdx],
          topic_id: topic.topic_id,
          parent_subtopic_id: null,
          title: sub.title,
          sequence_order: i + 1,
          is_orientation: Boolean(topicObj.is_orientation),
          estimated_minutes: sub.minutes,
          createdAt: stamp.created,
          updatedAt: stamp.updated,
        }, { transaction: t });
        counts.subtopics += 1;
      }
    }
  }

  for (const week of data.weeklyTlasAndAssessments) {
    const tlaIds = [];
    for (const tla of week.tlas) {
      const row = await db.TeachingAndLearningActivity.create({
        week_id: weekIds[week.weekIdx],
        tla_name: tla.name,
        description: tla.desc,
        performed_by: tla.by,
        class_phase: tla.phase,
        is_lab: Boolean(tla.lab),
        is_orientation: Boolean(tla.is_orientation),
        createdAt: stamp.created,
        updatedAt: stamp.updated,
      }, { transaction: t });
      tlaIds.push(Number(row.tla_id));
      counts.tlas += 1;
    }
    for (const a of week.assessments) {
      await db.TLAAssessment.create({
        tla_id: tlaIds[a.tlaIdx],
        ilo_id: a.iloIdx != null ? iloIds[a.iloIdx] : null,
        name: a.name,
        description: a.desc,
        period: week.period,
        weight: a.weight,
        min_passing: 60,
        createdAt: stamp.created,
        updatedAt: stamp.updated,
      }, { transaction: t });
      counts.assessments += 1;
    }
  }
  return counts;
}

// The term's offering may already exist (a new term fills its Course Offerings with placeholder
// COs). Only an untouched one is prepared: unassigned and without weekly content.
async function prepareCurrentOffering(course, program, activePeriod, t) {
  let offering = await db.ProgramCourseOffering.findOne({
    where: { course_id: course.course_id, program_id: program.program_id, academic_period_id: activePeriod.academic_period_id },
    order: [['pc_offering_id', 'DESC']],
    transaction: t,
  });
  if (!offering) {
    offering = await db.ProgramCourseOffering.create({
      course_id: course.course_id,
      program_id: program.program_id,
      dept_id: program.dept_id,
      academic_period_id: activePeriod.academic_period_id,
      school_year: activePeriod.school_year,
      semester: activePeriod.semester,
      revision_number: 1,
      has_modifications: false,
      is_revision_incremented: false,
      approved_at: null,
    }, { transaction: t });
    return { offering, status: 'created' };
  }

  const assigned = await db.CourseOfferingAssignment.count({ where: { pc_offering_id: offering.pc_offering_id }, transaction: t });
  if (assigned > 0) return { offering, status: 'assigned' };

  const cos = await db.CourseOutcome.findAll({ where: { pc_offering_id: offering.pc_offering_id }, attributes: ['co_id'], raw: true, transaction: t });
  const coIds = cos.map((c) => c.co_id);
  const weeks = coIds.length ? await db.Week.findAll({ where: { co_id: coIds }, attributes: ['week_id'], raw: true, transaction: t }) : [];
  const weekIds = weeks.map((w) => w.week_id);
  if (weekIds.length) {
    const [subs, tlas, refs] = await Promise.all([
      db.Subtopic.count({ where: { week_id: weekIds }, transaction: t }),
      db.TeachingAndLearningActivity.count({ where: { week_id: weekIds }, transaction: t }),
      db.WeeklyReference.count({ where: { week_id: weekIds }, transaction: t }),
    ]);
    if (subs + tlas + refs > 0) return { offering, status: 'has-content' };
  }

  // Remove the placeholder COAEP scaffold (generic CO1..CO4, ILOs, empty weeks).
  if (coIds.length) {
    const ilos = await db.IntendedLearningOutcome.findAll({ where: { co_id: coIds }, attributes: ['ilo_id'], raw: true, transaction: t });
    const iloIds = ilos.map((i) => i.ilo_id);
    if (iloIds.length) {
      await db.TLAAssessment.update({ ilo_id: null }, { where: { ilo_id: iloIds }, transaction: t });
      await db.IntendedLearningOutcome.destroy({ where: { ilo_id: iloIds }, transaction: t });
    }
    if (weekIds.length) await db.Week.destroy({ where: { week_id: weekIds }, transaction: t });
    await db.ProgramOutcomeAlignment.destroy({ where: { co_id: coIds }, transaction: t });
    await db.CourseOutcome.destroy({ where: { co_id: coIds }, transaction: t });
  }
  return { offering, status: 'prepared' };
}

function coaepJson(data, course) {
  return JSON.stringify({
    course_no: course.course_no,
    course_title: course.course_title,
    course_outcomes: data.courseOutcomes.map((desc, idx) => ({
      code: `CO${idx + 1}`,
      description: desc,
      ilos: data.iloTemplates
        .filter((item) => item.coIdx === idx)
        .map((item) => ({
          description: item.description,
          is_orientation: item.is_orientation,
          assessment_tool: item.assessment_tool,
          prelim_weight: item.prelim_weight,
          midterm_weight: item.midterm_weight,
          semi_weight: item.semi_weight,
          final_weight: item.final_weight,
          target: item.target,
          ied_level: item.ied_level,
        })),
    })),
  });
}

// ---------------------------------------------------------------------------
// One course
// ---------------------------------------------------------------------------
async function seedCourse(data, ctx, t) {
  const code = data.meta.course_no;
  const { program, actors, previousPeriod, activePeriod } = ctx;

  let course = await db.Course.findOne({ where: { course_no: code, archived: false }, transaction: t });
  if (!course) {
    course = await db.Course.create({
      course_no: code,
      course_title: data.meta.course_title,
      credit: data.meta.credit,
      contact_hrs: data.meta.contact_hrs,
      cmo: data.meta.cmo,
      year_lvl: data.meta.year_lvl,
      prerequisites_text: data.meta.prerequisites_text,
      semester: 2,
      term: activePeriod.label,
      academic_period_id: activePeriod.academic_period_id,
    }, { transaction: t });
  }

  const existingPrior = await db.ProgramCourseOffering.findOne({
    where: { course_id: course.course_id, program_id: program.program_id, academic_period_id: previousPeriod.academic_period_id },
    transaction: t,
  });
  if (existingPrior) {
    return { code, skipped: `already seeded (approved plan is offering #${existingPrior.pc_offering_id})` };
  }

  const current = await prepareCurrentOffering(course, program, activePeriod, t);
  if (current.status === 'assigned' || current.status === 'has-content') {
    return { code, skipped: `current-term offering #${current.offering.pc_offering_id} is ${current.status === 'assigned' ? 'already assigned' : 'already being composed'}; left untouched` };
  }

  const instructorUser = await findUserByEmail(data.meta.previousInstructorEmail, t);
  if (!instructorUser) throw new Error(`[${code}] previous-term instructor ${data.meta.previousInstructorEmail} not found`);

  const refs = await resolveReferences(data, course, actors.librarian, t);

  // Approved previous-term plan
  const prior = await db.ProgramCourseOffering.create({
    course_id: course.course_id,
    program_id: program.program_id,
    dept_id: program.dept_id,
    academic_period_id: previousPeriod.academic_period_id,
    school_year: previousPeriod.school_year,
    semester: previousPeriod.semester,
    revision_number: 1,
    base_pc_offering_id: null,
    has_modifications: false,
    is_revision_incremented: false,
    approved_at: PREV_APPROVED,
    course_description: data.description,
    createdAt: PREV_ASSIGNED,
    updatedAt: PREV_APPROVED,
  }, { transaction: t });
  const priorStamp = { created: PREV_ASSIGNED, updated: PREV_APPROVED };
  const priorStructure = await createCoaepStructure(data, prior, priorStamp, t);
  const counts = await createWeeklyContent(data, course, priorStructure.weekIds, priorStructure.iloIds, refs.idByKey, priorStamp, t);

  const assignment = await db.CourseOfferingAssignment.create({
    pc_offering_id: prior.pc_offering_id,
    course_id: course.course_id,
    program_id: program.program_id,
    academic_period_id: previousPeriod.academic_period_id,
    course_code: course.course_no,
    course_name: course.course_title,
    year_level: course.year_lvl || data.meta.year_lvl,
    stakeholder_id: instructorUser.user_id,
    faculty_id: instructorUser.faculty_id,
    faculty_name: instructorUser.name,
    contributors: [],
    sections: data.meta.sections,
    status: 'Active',
    date_assigned: PREV_ASSIGNED,
    date_submitted: PREV_SUBMITTED,
    date_updated: PREV_APPROVED,
    createdAt: PREV_ASSIGNED,
    updatedAt: PREV_APPROVED,
  }, { transaction: t });

  const { programHead, librarian, dean } = actors;
  const log = (actor, role, action, at) => ({
    co_assign_id: assignment.co_assign_id,
    stakeholder_id: String(actor.user_id),
    actor_user_id: actor.user_id,
    actor_name: actor.name,
    actor_role: role,
    action_type: action,
    is_viewed: true,
    createdAt: at,
    updatedAt: at,
  });
  await db.AssignmentWorkflowLog.bulkCreate([
    log(programHead, 'PROGRAM_HEAD', 'ASSIGNED', PREV_ASSIGNED),
    log(instructorUser, 'INSTRUCTOR', 'SUBMITTED', PREV_SUBMITTED),
    log(librarian, 'LIBRARY_DIRECTOR', 'ACCEPTED', PREV_LIBRARY),
    log(programHead, 'PROGRAM_HEAD', 'ACCEPTED', PREV_PROGRAM_HEAD),
    log(dean, 'DEAN', 'ACCEPTED', PREV_APPROVED),
  ], { transaction: t });

  // Current-term offering: the COAEP that pre-fills course details, CO-PO, grading criteria and ILOs.
  const now = new Date();
  const offering = current.offering;
  await offering.update({
    base_pc_offering_id: prior.pc_offering_id,
    course_description: data.description,
    has_modifications: false,
    approved_at: null,
  }, { transaction: t });
  await createCoaepStructure(data, offering, { created: now, updated: now }, t);

  const coaep = coaepJson(data, course);
  const coPo = JSON.stringify({ course_no: course.course_no, alignments: data.poAlignments });
  const termTag = String(activePeriod.school_year || '').slice(0, 4);
  for (const [kind, payload, name] of [
    ['coaep', coaep, `${course.course_no}_${data.meta.short}_COAEP_${termTag}.json`],
    ['co-po', coPo, `${course.course_no}_${data.meta.short}_CO_PO_${termTag}.json`],
  ]) {
    await db.CourseDocument.destroy({ where: { pc_offering_id: offering.pc_offering_id, kind }, transaction: t });
    await db.CourseDocument.create({
      pc_offering_id: offering.pc_offering_id,
      kind,
      file_name: name,
      content_type: 'application/json',
      data: Buffer.from(payload, 'utf8'),
      parsed_json: payload,
      uploaded_by: programHead.user_id,
      updatedAt: now,
    }, { transaction: t });
  }

  return {
    code,
    title: course.course_title,
    priorOfferingId: prior.pc_offering_id,
    currentOfferingId: offering.pc_offering_id,
    currentStatus: current.status,
    instructor: instructorUser.name,
    referencesCreated: refs.created,
    referencesFiled: refs.idByKey.size,
    ...counts,
  };
}

// ---------------------------------------------------------------------------
async function seedSecondSemCourses() {
  COURSES.forEach(validateCourseData);

  return db.sequelize.transaction(async (t) => {
    const program = await db.Program.findOne({ where: { code: 'BSIT' }, transaction: t });
    if (!program) throw new Error('BSIT program not found.');

    const activePeriod = await db.AcademicPeriod.findOne({ where: { is_active: true }, order: [['sort_order', 'DESC']], transaction: t });
    if (!activePeriod) throw new Error('No active term. Start the 2nd Semester term first.');
    if (!/^2/.test(String(activePeriod.semester))) {
      throw new Error(`The active term is "${activePeriod.label}". These are 2nd-semester courses; run this while a 2nd Semester term is active.`);
    }

    const actors = await resolveActors(program, t);
    const { period: previousPeriod, created: termCreated } = await ensurePreviousTerm(t);
    const ctx = { program, actors, previousPeriod, activePeriod };

    const results = [];
    for (const data of COURSES) {
      results.push(await seedCourse(data, ctx, t));
    }
    return { termCreated, previousPeriod: previousPeriod.label, activePeriod: activePeriod.label, results };
  });
}

if (require.main === module) {
  seedSecondSemCourses()
    .then((summary) => {
      console.log(`[seed:2nd-sem] Previous term: ${summary.previousPeriod}${summary.termCreated ? ' (created)' : ''}; current term: ${summary.activePeriod}`);
      for (const r of summary.results) {
        if (r.skipped) {
          console.log(`[seed:2nd-sem] ${r.code}: skipped, ${r.skipped}`);
        } else {
          console.log(`[seed:2nd-sem] ${r.code} ${r.title}: approved plan #${r.priorOfferingId} (${r.instructor}); current offering #${r.currentOfferingId} ${r.currentStatus} with COAEP; ${r.referencesFiled} references (${r.referencesCreated} new), ${r.topics} topics, ${r.subtopics} subtopics, ${r.tlas} TLAs, ${r.assessments} assessments, ${r.weeklyRefs} weekly references`);
        }
      }
      return db.sequelize.close();
    })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[seed:2nd-sem] Failed:', err.message || err);
      process.exit(1);
    });
}

module.exports = { seedSecondSemCourses, validateCourseData };
