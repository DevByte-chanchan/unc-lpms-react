'use strict';

/**
 * Second-semester standardized Learning Plans with full Revision 1 -> 2 -> 3 -> 4 history,
 * aligned with the BSIT Program of Study (Effectivity: 1st Semester SY 2022-2023, Rev. 04):
 *   - BIT324L Software Engineering
 *   - BIT322L Applications Development and Emerging Technologies
 *
 * For each course it seeds:
 *   1. Four closed historical 2nd-Semester terms (SY 2022-2023, SY 2023-2024, SY 2024-2025,
 *      SY 2025-2026) when missing.
 *   2. Four APPROVED Learning Plan revisions chained via base_pc_offering_id:
 *        - Revision 1 (2nd Semester SY 2022-2023, Approved baseline)
 *        - Revision 2 (2nd Semester SY 2023-2024, Approved, modified from Rev 1)
 *        - Revision 3 (2nd Semester SY 2024-2025, Approved, modified from Rev 2)
 *        - Revision 4 (2nd Semester SY 2025-2026, Approved, modified from Rev 3)
 *      Each approved revision has complete COAEP (4 COs, 12 CO-PO alignments, 13 ILOs with
 *      tools/weights/targets/IED levels), 16 weeks of topics/subtopics, TLAs, assessments,
 *      weekly references, COAEP/CO-PO CourseDocuments, full approval logs (plus return/comment
 *      cycles on Rev 2 & Rev 3 and Industry Consultant suggestions), ConsultantSignoff, and
 *      ReviewRecordSnapshot matching its revision_number.
 *   3. The CURRENT term's offering (2nd Semester SY 2026-2027, Revision 4 Draft):
 *      Linked to Revision 4 Approved (SY 2025-2026) via base_pc_offering_id. If the current
 *      offering still has only the generic placeholder scaffold (and no weekly content), its
 *      COs/ILOs/PO-alignments/CourseDocuments/description are filled from the course's COAEP
 *      while preserving any existing instructor assignment. Weekly content stays empty on the
 *      draft so the instructor can compose or use "Import Previous" from Rev 4 Approved.
 *
 * Safe to run repeatedly (idempotent): upgrades any earlier single-revision seed in place
 * without duplicating offerings, weeks, or references, and never overwrites composed content.
 *
 *   node seeders/seedSecondSemCourses.js
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { Op } = require('sequelize');
const db = require('../models');
const { REVISION_TERMS, buildRevisionVariant } = require('./secondSemRevisionsData');

// The Bloom level in front of each CO and ILO, as on the university's COAEP ("[APPLYING] Apply …"): bloomTags.js.
const { withBloomTags } = require('./bloomTags');
const COURSES = [
  require('./softwareEngineeringData'),
  require('./appDevEmergingTechData'),
].map(withBloomTags);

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

const PLACEHOLDER_CO_PATTERNS = [
  /^CO\s*1\s*:\s*Explain foundational concepts/i,
  /^CO\s*2\s*:\s*Apply core concepts/i,
  /^CO\s*3\s*:\s*Analyze/i,
  /^CO\s*4\s*:\s*(Create|Design|Evaluate) comprehensive/i,
];

// ---------------------------------------------------------------------------
// Validation: every revision dataset must meet HCI seed standards before writing.
// ---------------------------------------------------------------------------
function validateCourseData(data, labelSuffix = '') {
  const problems = [];
  const code = `${data.meta.course_no}${labelSuffix}`;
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
  const allUsers = await db.User.findAll({ transaction: t });
  const hasRole = (u, role) => (Array.isArray(u.roles) ? u.roles : [u.role]).includes(role);
  const programHead = await db.User.findByPk(program.program_head_id || program.stakeholder_id, { transaction: t });
  const dept = await db.Department.findByPk(program.dept_id, { transaction: t });
  const dean = dept?.stakeholder_id ? await db.User.findByPk(dept.stakeholder_id, { transaction: t }) : null;
  const librarian = allUsers.find((u) => hasRole(u, 'Director of Libraries'));
  const consultant = allUsers.find((u) => hasRole(u, 'Industry Consultant')) || null;
  const fallbackInstructor = allUsers.find((u) => hasRole(u, 'Instructor') && Number(u.user_id) !== Number(programHead?.user_id))
    || programHead;
  if (!programHead || !dean || !librarian) {
    throw new Error('Could not find the Program Head, Dean, and Director of Libraries accounts for the approval chain.');
  }
  return { programHead, dean, librarian, consultant, fallbackInstructor };
}

async function ensureRevisionPeriods(t) {
  const byRev = new Map();
  let createdCount = 0;
  for (const spec of REVISION_TERMS) {
    let period = await db.AcademicPeriod.findOne({
      where: { school_year: spec.period.school_year, semester: { [Op.in]: ['2nd Semester', '2'] } },
      transaction: t,
    });
    if (!period) {
      period = await db.AcademicPeriod.create(spec.period, { transaction: t });
      createdCount += 1;
    }
    byRev.set(spec.revisionNumber, { spec, period });
  }
  return { byRev, createdCount };
}

async function resolveReferences(data, course, librarian, stampDate, t) {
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
      defaults: { added_by: librarian.user_id, createdAt: stampDate },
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
  const subtopicsByWeek = Array.from({ length: weekIds.length }, () => []);
  const tlasByWeek = Array.from({ length: weekIds.length }, () => []);
  const weeklyRefsByWeek = Array.from({ length: weekIds.length }, () => []);

  for (let wIdx = 0; wIdx < data.weeklyReferencePairs.length; wIdx += 1) {
    for (const entry of data.weeklyReferencePairs[wIdx]) {
      const e = typeof entry === 'string' ? { ref: entry, is_orientation: false } : entry;
      const wr = await db.WeeklyReference.create({
        week_id: weekIds[wIdx],
        reference_id: refIds.get(e.ref),
        is_orientation: Boolean(e.is_orientation),
        createdAt: stamp.created,
        updatedAt: stamp.updated,
      }, { transaction: t });
      if (!e.is_orientation) weeklyRefsByWeek[wIdx].push(Number(wr.weekly_reference_id));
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
        const row = await db.Subtopic.create({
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
        subtopicsByWeek[week.weekIdx].push(Number(row.subtopic_id));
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
    tlasByWeek[week.weekIdx] = tlaIds;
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
  return { counts, subtopicsByWeek, tlasByWeek, weeklyRefsByWeek };
}

function coaepJson(data, course, revisionNumber) {
  return JSON.stringify({
    course_no: course.course_no,
    course_title: course.course_title,
    revision_number: revisionNumber,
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

async function upsertCourseDocuments({ offeringId, data, course, revisionNumber, tag, uploadedBy, updatedAt, replace = true, t }) {
  const coaep = coaepJson(data, course, revisionNumber);
  const coPo = JSON.stringify({ course_no: course.course_no, revision_number: revisionNumber, alignments: data.poAlignments });
  for (const [kind, payload, name] of [
    ['coaep', coaep, `${course.course_no}_${data.meta.short}_COAEP_${tag}.json`],
    ['co-po', coPo, `${course.course_no}_${data.meta.short}_CO_PO_${tag}.json`],
  ]) {
    if (!replace) {
      const existing = await db.CourseDocument.findOne({ where: { pc_offering_id: offeringId, kind }, transaction: t });
      if (existing) continue;
    }
    await db.CourseDocument.destroy({ where: { pc_offering_id: offeringId, kind }, transaction: t });
    await db.CourseDocument.create({
      pc_offering_id: offeringId,
      kind,
      file_name: name,
      content_type: 'application/json',
      data: Buffer.from(payload, 'utf8'),
      parsed_json: payload,
      uploaded_by: uploadedBy,
      updatedAt,
    }, { transaction: t });
  }
}

async function createTargetedComment({
  coAssignId,
  actor,
  role,
  commentSpec,
  weekIds,
  subtopicsByWeek,
  tlasByWeek,
  weeklyRefsByWeek,
  resolvedStatus,
  createdAt,
  resolvedAt,
  t,
}) {
  const targetWeekId = weekIds[commentSpec.weekIdx];
  let targetId = null;
  if (commentSpec.targetKind === 'subtopic') {
    targetId = (subtopicsByWeek[commentSpec.weekIdx] || [])[commentSpec.targetIdx] || null;
  } else if (commentSpec.targetKind === 'tla') {
    targetId = (tlasByWeek[commentSpec.weekIdx] || [])[commentSpec.targetIdx] || null;
  } else if (commentSpec.targetKind === 'reference') {
    targetId = (weeklyRefsByWeek[commentSpec.weekIdx] || [])[commentSpec.targetIdx] || null;
  }

  const comment = await db.Comment.create({
    co_assign_id: coAssignId,
    stakeholder_id: String(actor.user_id),
    commenter_user_id: actor.user_id,
    commenter_name: actor.name,
    commenter_role: role,
    message: commentSpec.message,
    comment_type: commentSpec.comment_type || (role === 'INDUSTRY_CONSULTANT' ? 'suggestion' : 'revision'),
    resolved_status: Boolean(resolvedStatus),
    resolved_date: resolvedStatus ? (resolvedAt || createdAt) : null,
    week_id: targetWeekId || null,
    comment_for: commentSpec.comment_for || 'topics',
    createdAt,
    updatedAt: resolvedStatus ? (resolvedAt || createdAt) : createdAt,
  }, { transaction: t });

  if (targetId) {
    await db.CommentTarget.create({
      comment_id: comment.comment_id,
      target_id: targetId,
      createdAt,
      updatedAt: createdAt,
    }, { transaction: t });
  }
  return comment;
}

async function loadExistingWeekMaps(offeringId, t) {
  const cos = await db.CourseOutcome.findAll({
    where: { pc_offering_id: offeringId },
    order: [['co_id', 'ASC']],
    transaction: t,
  });
  const weekIds = [];
  for (const co of cos) {
    const weeks = await db.Week.findAll({
      where: { co_id: co.co_id },
      order: [['week_id', 'ASC']],
      transaction: t,
    });
    weeks.forEach((w) => weekIds.push(Number(w.week_id)));
  }
  const subtopicsByWeek = [];
  const tlasByWeek = [];
  const weeklyRefsByWeek = [];
  for (const wid of weekIds) {
    const [subs, tlas, wrefs] = await Promise.all([
      db.Subtopic.findAll({ where: { week_id: wid }, order: [['subtopic_id', 'ASC']], attributes: ['subtopic_id'], raw: true, transaction: t }),
      db.TeachingAndLearningActivity.findAll({ where: { week_id: wid }, order: [['tla_id', 'ASC']], attributes: ['tla_id'], raw: true, transaction: t }),
      db.WeeklyReference.findAll({ where: { week_id: wid, is_orientation: false }, order: [['weekly_reference_id', 'ASC']], attributes: ['weekly_reference_id'], raw: true, transaction: t }),
    ]);
    subtopicsByWeek.push(subs.map((s) => Number(s.subtopic_id)));
    tlasByWeek.push(tlas.map((x) => Number(x.tla_id)));
    weeklyRefsByWeek.push(wrefs.map((r) => Number(r.weekly_reference_id)));
  }
  return { weekIds, subtopicsByWeek, tlasByWeek, weeklyRefsByWeek };
}

async function upsertReviewSnapshot({ offeringId, approvedAt, approvedBy, revisionNumber, coAssignId, t }) {
  const logs = await db.AssignmentWorkflowLog.findAll({
    where: { co_assign_id: coAssignId },
    order: [['createdAt', 'ASC'], ['log_id', 'ASC']],
    transaction: t,
  });
  await db.ReviewRecordSnapshot.upsert({
    offering_id: offeringId,
    payload: JSON.stringify({
      approved_at: new Date(approvedAt).toISOString(),
      approved_by: approvedBy,
      revision_number: revisionNumber,
      logs: logs.map((l) => (l.toJSON ? l.toJSON() : l)),
    }),
  }, { transaction: t });
}

// Inspect the current-term offering. If it only holds the empty placeholder COAEP scaffold
// (generic COs, zero PO alignments, zero weekly content), replace the placeholder scaffold
// even when already assigned — preserving the existing instructor assignment and logs.
async function inspectAndPrepareCurrentOffering(course, program, activePeriod, t) {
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
      revision_number: 4,
      has_modifications: false,
      is_revision_incremented: false,
      approved_at: null,
    }, { transaction: t });
    return { offering, status: 'created', needsCoaepFill: true };
  }

  const cos = await db.CourseOutcome.findAll({
    where: { pc_offering_id: offering.pc_offering_id },
    order: [['co_id', 'ASC']],
    raw: true,
    transaction: t,
  });
  const coIds = cos.map((c) => c.co_id);
  const [alignCount, weeks] = await Promise.all([
    coIds.length ? db.ProgramOutcomeAlignment.count({ where: { co_id: coIds }, transaction: t }) : 0,
    coIds.length ? db.Week.findAll({ where: { co_id: coIds }, attributes: ['week_id'], raw: true, transaction: t }) : [],
  ]);
  const weekIds = weeks.map((w) => w.week_id);

  let weeklyCount = 0;
  if (weekIds.length) {
    const [subs, tlas, refs] = await Promise.all([
      db.Subtopic.count({ where: { week_id: weekIds }, transaction: t }),
      db.TeachingAndLearningActivity.count({ where: { week_id: weekIds }, transaction: t }),
      db.WeeklyReference.count({ where: { week_id: weekIds }, transaction: t }),
    ]);
    weeklyCount = subs + tlas + refs;
  }

  if (weeklyCount > 0) {
    return { offering, status: 'has-content', needsCoaepFill: false };
  }

  const looksLikePlaceholder = cos.length === 0
    || alignCount === 0
    || cos.every((c) => PLACEHOLDER_CO_PATTERNS.some((re) => re.test(String(c.co_description || '').trim())));

  if (!looksLikePlaceholder) {
    return { offering, status: 'already-filled', needsCoaepFill: false };
  }

  // Remove only the empty generic placeholder COAEP scaffold (preserving assignment & logs).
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
  return { offering, status: 'repaired-placeholder', needsCoaepFill: true };
}

function syncCourseSnapshot(rawSnapshot, course) {
  if (!rawSnapshot) return null;
  let snap;
  try {
    snap = typeof rawSnapshot === 'string' ? JSON.parse(rawSnapshot) : { ...rawSnapshot };
  } catch {
    return rawSnapshot;
  }
  snap.course_title = course.course_title;
  snap.classification = course.classification;
  return snap;
}

// ---------------------------------------------------------------------------
// Seed one historical approved revision (Rev 1..4) — idempotent & upgrade-safe
// ---------------------------------------------------------------------------
async function seedApprovedRevision({
  baseData,
  revNum,
  termSpec,
  termPeriod,
  prevOfferingId,
  course,
  program,
  actors,
  instructorUser,
  refIdByKey,
  t,
}) {
  const revData = buildRevisionVariant(baseData, revNum);
  const { programHead, librarian, dean, consultant } = actors;
  const dates = termSpec.dates;

  let offering = await db.ProgramCourseOffering.findOne({
    where: {
      course_id: course.course_id,
      program_id: program.program_id,
      academic_period_id: termPeriod.academic_period_id,
    },
    order: [['pc_offering_id', 'DESC']],
    transaction: t,
  });

  if (offering) {
    // Existing approved offering (e.g., BIT322L #24 seeded previously as Rev 1): upgrade revision & lineage in place
    await offering.update({
      revision_number: revNum,
      base_pc_offering_id: prevOfferingId,
      has_modifications: revNum > 1,
      is_revision_incremented: revNum > 1,
      approved_at: offering.approved_at || dates.approved,
    }, { transaction: t });

    await upsertCourseDocuments({
      offeringId: offering.pc_offering_id,
      data: revData,
      course,
      revisionNumber: revNum,
      tag: `REV${revNum}`,
      uploadedBy: programHead.user_id,
      updatedAt: dates.approved,
      replace: false,
      t,
    });

    const assignment = await db.CourseOfferingAssignment.findOne({
      where: { pc_offering_id: offering.pc_offering_id },
      order: [['co_assign_id', 'DESC']],
      transaction: t,
    });

    if (assignment) {
      if (consultant && revData.consultantSuggestion) {
        const hasSuggest = await db.AssignmentWorkflowLog.findOne({
          where: { co_assign_id: assignment.co_assign_id, action_type: 'Suggest' },
          transaction: t,
        });
        if (!hasSuggest) {
          await db.AssignmentWorkflowLog.create({
            co_assign_id: assignment.co_assign_id,
            stakeholder_id: String(consultant.user_id),
            actor_user_id: consultant.user_id,
            actor_name: consultant.name,
            actor_role: 'INDUSTRY_CONSULTANT',
            action_type: 'Suggest',
            note: 'Industry alignment recommendation for the next revision cycle.',
            is_viewed: true,
            createdAt: dates.consultantSuggest,
            updatedAt: dates.consultantSuggest,
          }, { transaction: t });

          const maps = await loadExistingWeekMaps(offering.pc_offering_id, t);
          await createTargetedComment({
            coAssignId: assignment.co_assign_id,
            actor: consultant,
            role: 'INDUSTRY_CONSULTANT',
            commentSpec: revData.consultantSuggestion,
            ...maps,
            resolvedStatus: false,
            createdAt: dates.consultantSuggest,
            resolvedAt: null,
            t,
          });
        }

        await db.ConsultantSignoff.findOrCreate({
          where: { offering_id: offering.pc_offering_id, consultant_user_id: consultant.user_id },
          defaults: { consultant_name: consultant.name, signed_at: dates.consultantSuggest },
          transaction: t,
        });
      }

      await upsertReviewSnapshot({
        offeringId: offering.pc_offering_id,
        approvedAt: offering.approved_at || dates.approved,
        approvedBy: dean.name,
        revisionNumber: revNum,
        coAssignId: assignment.co_assign_id,
        t,
      });
    }

    return { offering, action: 'upgraded' };
  }

  // Create fresh approved historical offering
  offering = await db.ProgramCourseOffering.create({
    course_id: course.course_id,
    program_id: program.program_id,
    dept_id: program.dept_id,
    academic_period_id: termPeriod.academic_period_id,
    school_year: termPeriod.school_year,
    semester: termPeriod.semester,
    revision_number: revNum,
    base_pc_offering_id: prevOfferingId,
    has_modifications: revNum > 1,
    is_revision_incremented: revNum > 1,
    approved_at: dates.approved,
    course_description: revData.description,
    createdAt: dates.assigned,
    updatedAt: dates.approved,
  }, { transaction: t });

  const stamp = { created: dates.assigned, updated: dates.approved };
  const structure = await createCoaepStructure(revData, offering, stamp, t);
  const weekly = await createWeeklyContent(revData, course, structure.weekIds, structure.iloIds, refIdByKey, stamp, t);

  const assignment = await db.CourseOfferingAssignment.create({
    pc_offering_id: offering.pc_offering_id,
    course_id: course.course_id,
    program_id: program.program_id,
    academic_period_id: termPeriod.academic_period_id,
    course_code: course.course_no,
    course_name: course.course_title,
    year_level: course.year_lvl || baseData.meta.year_lvl,
    stakeholder_id: instructorUser.user_id,
    faculty_id: instructorUser.faculty_id,
    faculty_name: instructorUser.name,
    contributors: [],
    sections: baseData.meta.sections,
    status: 'Active',
    date_assigned: dates.assigned,
    date_submitted: dates.resubmitted || dates.submitted,
    date_updated: dates.approved,
    createdAt: dates.assigned,
    updatedAt: dates.approved,
  }, { transaction: t });

  const makeLog = (actor, role, action, at, note = null) => ({
    co_assign_id: assignment.co_assign_id,
    stakeholder_id: String(actor.user_id),
    actor_user_id: actor.user_id,
    actor_name: actor.name,
    actor_role: role,
    action_type: action,
    note,
    is_viewed: true,
    createdAt: at,
    updatedAt: at,
  });

  const logsToCreate = [
    makeLog(programHead, 'PROGRAM_HEAD', 'ASSIGNED', dates.assigned),
    makeLog(instructorUser, 'INSTRUCTOR', 'SUBMITTED', dates.submitted),
  ];

  if (revData.returnReview && dates.returned && dates.resubmitted) {
    const returnActor = revData.returnReview.role === 'LIBRARY_DIRECTOR' ? librarian : programHead;
    logsToCreate.push(makeLog(returnActor, revData.returnReview.role, 'RETURNED', dates.returned, revData.returnReview.note));
    for (const cSpec of revData.returnReview.comments || []) {
      await createTargetedComment({
        coAssignId: assignment.co_assign_id,
        actor: returnActor,
        role: revData.returnReview.role,
        commentSpec: cSpec,
        weekIds: structure.weekIds,
        subtopicsByWeek: weekly.subtopicsByWeek,
        tlasByWeek: weekly.tlasByWeek,
        weeklyRefsByWeek: weekly.weeklyRefsByWeek,
        resolvedStatus: true,
        createdAt: dates.returned,
        resolvedAt: dates.resubmitted,
        t,
      });
    }
    logsToCreate.push(makeLog(instructorUser, 'INSTRUCTOR', 'SUBMITTED', dates.resubmitted));
  }

  logsToCreate.push(
    makeLog(librarian, 'LIBRARY_DIRECTOR', 'ACCEPTED', dates.libraryAccepted),
    makeLog(programHead, 'PROGRAM_HEAD', 'ACCEPTED', dates.programHeadAccepted),
    makeLog(dean, 'DEAN', 'ACCEPTED', dates.approved),
  );

  if (consultant && revData.consultantSuggestion) {
    logsToCreate.push(
      makeLog(consultant, 'INDUSTRY_CONSULTANT', 'Suggest', dates.consultantSuggest, 'Industry alignment recommendation for the next revision cycle.'),
    );
    await createTargetedComment({
      coAssignId: assignment.co_assign_id,
      actor: consultant,
      role: 'INDUSTRY_CONSULTANT',
      commentSpec: revData.consultantSuggestion,
      weekIds: structure.weekIds,
      subtopicsByWeek: weekly.subtopicsByWeek,
      tlasByWeek: weekly.tlasByWeek,
      weeklyRefsByWeek: weekly.weeklyRefsByWeek,
      resolvedStatus: false,
      createdAt: dates.consultantSuggest,
      resolvedAt: null,
      t,
    });
    await db.ConsultantSignoff.findOrCreate({
      where: { offering_id: offering.pc_offering_id, consultant_user_id: consultant.user_id },
      defaults: { consultant_name: consultant.name, signed_at: dates.consultantSuggest },
      transaction: t,
    });
  }

  await db.AssignmentWorkflowLog.bulkCreate(logsToCreate, { transaction: t });

  await upsertCourseDocuments({
    offeringId: offering.pc_offering_id,
    data: revData,
    course,
    revisionNumber: revNum,
    tag: `REV${revNum}`,
    uploadedBy: programHead.user_id,
    updatedAt: dates.approved,
    replace: true,
    t,
  });

  await upsertReviewSnapshot({
    offeringId: offering.pc_offering_id,
    approvedAt: dates.approved,
    approvedBy: dean.name,
    revisionNumber: revNum,
    coAssignId: assignment.co_assign_id,
    t,
  });

  return { offering, action: 'created', counts: weekly.counts };
}

// ---------------------------------------------------------------------------
// One course (all 4 historical revisions + current draft offering)
// ---------------------------------------------------------------------------
async function seedCourse(data, ctx, t) {
  const code = data.meta.course_no;
  const { program, actors, periodsByRev, activePeriod, seedCurrentDraft = true } = ctx;
  const latestHistoricalPeriod = periodsByRev.get(4)?.period || Array.from(periodsByRev.values()).pop()?.period || null;
  const courseOriginPeriod = activePeriod || latestHistoricalPeriod;

  let course = await db.Course.findOne({ where: { course_no: code, archived: false }, transaction: t });
  if (!course) {
    course = await db.Course.create({
      course_no: code,
      course_title: data.meta.course_title,
      credit: data.meta.credit,
      contact_hrs: data.meta.contact_hrs,
      classification: data.meta.classification || 'Professional Courses',
      cmo: data.meta.cmo,
      year_lvl: data.meta.year_lvl,
      prerequisites_text: data.meta.prerequisites_text,
      semester: 2,
      term: courseOriginPeriod ? courseOriginPeriod.label : '2nd Semester SY 2025-2026',
      academic_period_id: courseOriginPeriod ? courseOriginPeriod.academic_period_id : null,
    }, { transaction: t });
  } else {
    const courseFixes = {};
    if (/Software Egineering/i.test(String(course.course_title || ''))) {
      courseFixes.course_title = data.meta.course_title;
    }
    // The catalog's classification (data.meta), also over an older seeded value.
    if (data.meta.classification && course.classification !== data.meta.classification) {
      courseFixes.classification = data.meta.classification;
    }
    if (Object.keys(courseFixes).length > 0) {
      await course.update(courseFixes, { transaction: t });
      if (courseFixes.course_title) {
        await db.CourseOfferingAssignment.update(
          { course_name: courseFixes.course_title },
          { where: { course_id: course.course_id, course_name: { [Op.like]: '%Egineering%' } }, transaction: t },
        );
      }
    }
  }

  // Link the Industry Consultant (e.g. Roberto Cruz) across M1 & M3 tables so future submissions are unblocked
  if (actors.consultant) {
    const icId = actors.consultant.industry_consultant_id || 1;
    if (db.ConsultantCourse) {
      await db.ConsultantCourse.findOrCreate({
        where: { industry_consultant_id: icId, course_id: course.course_id },
        defaults: {
          industry_consultant_id: icId,
          course_id: course.course_id,
          course_code: course.course_no,
        },
        transaction: t,
      });
    }
    if (db.CourseConsultant) {
      await db.CourseConsultant.findOrCreate({
        where: { course_id: course.course_id, consultant_user_id: actors.consultant.user_id },
        defaults: {
          course_id: course.course_id,
          consultant_user_id: actors.consultant.user_id,
          assigned_by_user_id: actors.programHead?.user_id || 2,
          is_active: true,
        },
        transaction: t,
      });
    }
  }

  const instructorUser = (await findUserByEmail(data.meta.previousInstructorEmail, t))
    || actors.fallbackInstructor
    || (await findUserByEmail('kristine.sanlorenzo@unc.edu.ph', t));
  if (!instructorUser) throw new Error(`[${code}] could not resolve previous-term instructor`);

  const rev1Date = periodsByRev.get(1).spec.dates.assigned;
  const refs = await resolveReferences(data, course, actors.librarian, rev1Date, t);

  // Seed Revisions 1 -> 2 -> 3 -> 4 (Approved) in chronological order
  const revisionResults = [];
  let prevOfferingId = null;
  let latestApprovedOffering = null;
  for (const spec of REVISION_TERMS) {
    const { period: termPeriod } = periodsByRev.get(spec.revisionNumber);
    const r = await seedApprovedRevision({
      baseData: data,
      revNum: spec.revisionNumber,
      termSpec: spec,
      termPeriod,
      prevOfferingId,
      course,
      program,
      actors,
      instructorUser,
      refIdByKey: refs.idByKey,
      t,
    });
    prevOfferingId = r.offering.pc_offering_id;
    latestApprovedOffering = r.offering;
    revisionResults.push({ rev: spec.revisionNumber, offeringId: r.offering.pc_offering_id, action: r.action });
  }

  // When seeding historical baselines during master seed (before a 2nd Semester term is open),
  // stop after Revisions 1 -> 4 Approved so no premature 2nd-Sem draft is created under 1st Sem.
  if (!seedCurrentDraft || !activePeriod) {
    return {
      code,
      title: course.course_title,
      revisions: revisionResults,
      currentOfferingId: null,
      currentRevision: latestApprovedOffering ? Number(latestApprovedOffering.revision_number || 4) : 4,
      currentStatus: 'historical-only',
      instructor: instructorUser.name,
      referencesCreated: refs.created,
      referencesFiled: refs.idByKey.size,
    };
  }

  // Current-term offering (2nd Semester SY 2026-2027, Revision 4 Draft)
  const current = await inspectAndPrepareCurrentOffering(course, program, activePeriod, t);
  const now = new Date();
  const offering = current.offering;
  const targetDraftRev = Math.max(Number(offering.revision_number || 1), Number(latestApprovedOffering.revision_number || 4));
  const updatedSnapshot = syncCourseSnapshot(offering.course_snapshot, course);

  const offeringUpdates = {
    base_pc_offering_id: latestApprovedOffering.pc_offering_id,
    revision_number: targetDraftRev,
    ...(updatedSnapshot ? { course_snapshot: updatedSnapshot } : {}),
  };

  if (current.needsCoaepFill) {
    await offering.update({
      ...offeringUpdates,
      course_description: data.description,
      has_modifications: false,
      is_revision_incremented: false,
      approved_at: null,
    }, { transaction: t });

    await createCoaepStructure(data, offering, { created: now, updated: now }, t);

    const termTag = String(activePeriod.school_year || '').slice(0, 4);
    await upsertCourseDocuments({
      offeringId: offering.pc_offering_id,
      data,
      course,
      revisionNumber: targetDraftRev,
      tag: termTag,
      uploadedBy: actors.programHead.user_id,
      updatedAt: now,
      replace: true,
      t,
    });
  } else {
    await offering.update(offeringUpdates, { transaction: t });
    // Keep existing COAEP/CO-PO docs synced with revision_number if missing or JSON-seeded
    const existingCoaep = await db.CourseDocument.findOne({
      where: { pc_offering_id: offering.pc_offering_id, kind: 'coaep' },
      transaction: t,
    });
    const existingCoPo = await db.CourseDocument.findOne({
      where: { pc_offering_id: offering.pc_offering_id, kind: 'co-po' },
      transaction: t,
    });
    if (!existingCoaep || !existingCoPo || existingCoaep.content_type === 'application/json') {
      const termTag = String(activePeriod.school_year || '').slice(0, 4);
      await upsertCourseDocuments({
        offeringId: offering.pc_offering_id,
        data,
        course,
        revisionNumber: targetDraftRev,
        tag: termTag,
        uploadedBy: actors.programHead.user_id,
        updatedAt: now,
        replace: true,
        t,
      });
    }
  }

  return {
    code,
    title: course.course_title,
    revisions: revisionResults,
    currentOfferingId: offering.pc_offering_id,
    currentRevision: targetDraftRev,
    currentStatus: current.status,
    instructor: instructorUser.name,
    referencesCreated: refs.created,
    referencesFiled: refs.idByKey.size,
  };
}

// ---------------------------------------------------------------------------
function validateAllSecondSemData() {
  for (const data of COURSES) {
    for (const spec of REVISION_TERMS) {
      validateCourseData(buildRevisionVariant(data, spec.revisionNumber), ` Rev ${spec.revisionNumber}`);
    }
  }
}

/**
 * Seed the closed historical 2nd-Semester terms (SY 2022-2023 .. SY 2025-2026) and
 * Approved Revisions 1 -> 4 for BIT324L (Software Engineering) and BIT322L
 * (Applications Development and Emerging Technologies).
 *
 * Safe to run inside `seedIntegratedMaster()` (while 1st Semester is active) so that
 * whenever 2nd Semester opens or those courses are assigned, their previous-term COAEP,
 * CO-PO alignments, ILOs, references, and 16-week curriculum are already ready to inherit
 * and import (just like HCI and OOP).
 */
async function seedSecondSemHistory(transaction = null) {
  validateAllSecondSemData();

  const run = async (t) => {
    const program = await db.Program.findOne({ where: { code: 'BSIT' }, transaction: t });
    if (!program) throw new Error('BSIT program not found.');

    const actors = await resolveActors(program, t);
    const { byRev: periodsByRev, createdCount: termsCreated } = await ensureRevisionPeriods(t);
    const ctx = { program, actors, periodsByRev, activePeriod: null, seedCurrentDraft: false };

    const results = [];
    for (const data of COURSES) {
      results.push(await seedCourse(data, ctx, t));
    }
    return { termsCreated, activePeriod: null, results };
  };

  if (transaction) return run(transaction);
  return db.sequelize.transaction(run);
}

async function seedSecondSemCourses() {
  validateAllSecondSemData();

  return db.sequelize.transaction(async (t) => {
    const program = await db.Program.findOne({ where: { code: 'BSIT' }, transaction: t });
    if (!program) throw new Error('BSIT program not found.');

    const activePeriod = await db.AcademicPeriod.findOne({ where: { is_active: true }, order: [['sort_order', 'DESC']], transaction: t });
    if (!activePeriod) throw new Error('No active term. Start the 2nd Semester term first.');
    if (!/^2/.test(String(activePeriod.semester))) {
      throw new Error(`The active term is "${activePeriod.label}". These are 2nd-semester courses; run this while a 2nd Semester term is active.`);
    }

    const actors = await resolveActors(program, t);
    const { byRev: periodsByRev, createdCount: termsCreated } = await ensureRevisionPeriods(t);
    const ctx = { program, actors, periodsByRev, activePeriod, seedCurrentDraft: true };

    const results = [];
    for (const data of COURSES) {
      results.push(await seedCourse(data, ctx, t));
    }
    return { termsCreated, activePeriod: activePeriod.label, results };
  });
}

if (require.main === module) {
  seedSecondSemCourses()
    .then((summary) => {
      console.log(`[seed:2nd-sem] Historical terms created: ${summary.termsCreated}; active term: ${summary.activePeriod}`);
      for (const r of summary.results) {
        const revSummary = r.revisions.map((x) => `Rev ${x.rev}=#${x.offeringId}(${x.action})`).join(', ');
        console.log(`[seed:2nd-sem] ${r.code} ${r.title}: ${revSummary} | current Draft #${r.currentOfferingId} (Rev ${r.currentRevision}, ${r.currentStatus}) | ${r.referencesFiled} refs (${r.referencesCreated} new)`);
      }
      return db.sequelize.close();
    })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[seed:2nd-sem] Failed:', err.message || err);
      process.exit(1);
    });
}

module.exports = { seedSecondSemCourses, seedSecondSemHistory, validateCourseData };
