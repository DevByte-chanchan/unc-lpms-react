'use strict';

/**
 * Faculty Compliance: per faculty member assigned in a term, each course's learning
 * plan and TOS (Midterm, Final) state against the VPAA's due dates
 * (services/termDueDates.js), and the Program Head's Notice to Explain (NTE) for
 * an overdue item.
 *
 * Read only from the other modules' own data, never changed:
 *   learning plan   the newest assignment's workflow log (utils/workflowRules.js) and
 *                   ProgramCourseOfferings.approved_at / has_modifications
 *   TOS             TosStatuses (pc_offering_id, exam_period Midterm | Finals)
 *
 * States: not_started | draft | returned | submitted | approved, plus "overdue":
 *   learning plan   due = submitted by (7 days before Start of classes); Overdue when not
 *                   approved once Start of classes is reached (utils/deadlineHelper.js)
 *   TOS             due = 7 days before the exam (or its own override); Overdue when not
 *                   approved after the due date (utils/deadlineHelper.js)
 * Late items stay editable everywhere: overdue is only a mark.
 *
 * issueNte(): one NTE per faculty member, course and item (nte_records, unique), only
 * for an overdue item. It emails the faculty member the NTE form as a PDF
 * (templates/nteTemplate.js) and adds an in-app notification (Instructor role).
 */

const { Op } = require('sequelize');
const db = require('../models');
const { computeWorkflowState } = require('../utils/workflowRules');
const { termDeadlines } = require('./termDueDates');
const {
  deriveLearningPlanDeadline, deriveTosDeadline, isLearningPlanOverdue, isTosOverdue,
} = require('../utils/deadlineHelper');
const { manilaToday } = require('./termGuard');

const ITEMS = [
  { key: 'learning_plan', label: 'Learning plan' },
  { key: 'tos_midterm', label: 'TOS (Midterm)' },
  { key: 'tos_final', label: 'TOS (Final)' },
];
const STATE_LABEL = { not_started: 'Not started', draft: 'Draft', returned: 'Returned', submitted: 'Submitted', approved: 'Approved' };

/** A learning plan's state from its workflow stage. */
function learningPlanState(stage, offering) {
  if (stage === 'approved' || (offering && offering.approved_at)) return 'approved';
  if (stage === 'returned') return 'returned';
  if (['parallel_review', 'with_program_head', 'dean_review'].includes(stage)) return 'submitted';
  return offering && offering.has_modifications ? 'draft' : 'not_started';
}

/** A TOS's state from its TosStatuses row (no row: not started). */
function tosState(row) {
  if (!row) return 'not_started';
  return { draft: 'draft', returned: 'returned', pending: 'submitted', approved: 'approved' }[row.status] || 'draft';
}

/**
 * Overdue, by the one deadline rule (utils/deadlineHelper.js); only "approved" is done.
 *   learning plan   `date` = Start of classes (overdueDate): Overdue from that day
 *   TOS             `date` = its deadline: Overdue the day after
 *   today           'YYYY-MM-DD' in Manila
 */
function isOverdue(itemKey, state, date, today) {
  if (!date) return false;
  const approved = state === 'approved';
  const now = new Date(`${String(today).slice(0, 10)}T00:00:00+08:00`);
  if (itemKey === 'learning_plan') return isLearningPlanOverdue({ overdueDate: String(date).slice(0, 10) }, approved, now);
  return isTosOverdue({ overdueDate: String(date).slice(0, 10) }, approved, now);
}

const nameOf = (a) => (a.leadFaculty && a.leadFaculty.name) || a.faculty_name || (a.instructorUser && a.instructorUser.name) || null;

/**
 * The tracker for a term and some programs.
 * → { term, due: { learning_plan, tos_midterm, tos_final }, tos_readable, faculty: [{ key, name, faculty_id,
 *      user_id, email, overdue, courses: [{ pc_offering_id, program_id, course_no, course_title,
 *      items: { [key]: { state, label, due_date, overdue, nte } } }] }] }
 */
async function complianceFor({ periodId, programIds, today = manilaToday() }) {
  const period = await db.AcademicPeriod.findByPk(periodId);
  if (!period) return null;
  const deadlines = await termDeadlines(periodId);
  const due = Object.fromEntries(deadlines.items.map((i) => [i.item, i.due_date]));
  const out = { term: period.label, academic_period_id: period.academic_period_id, due, tos_readable: true, faculty: [] };
  if (!programIds.length) return out;

  const offerings = await db.ProgramCourseOffering.findAll({
    where: { academic_period_id: periodId, program_id: programIds, archived: false },
    include: [{ model: db.Course, as: 'Course', attributes: ['course_no', 'course_title'] }],
  });
  if (!offerings.length) return out;
  const ids = offerings.map((o) => o.pc_offering_id);
  const assigns = await db.CourseOfferingAssignment.findAll({
    where: { pc_offering_id: ids, status: { [Op.ne]: 'Archived' } },
    include: [
      { model: db.Faculty, as: 'leadFaculty', attributes: ['faculty_id', 'name', 'email'], required: false },
      { model: db.User, as: 'instructorUser', attributes: ['user_id', 'name', 'email'], required: false },
      { model: db.AssignmentWorkflowLog, as: 'logs' },
    ],
    order: [['co_assign_id', 'DESC']],
  });
  // The offering's assignment: the newest Active one with a lead, else the newest with a lead.
  const byOffering = new Map();
  for (const a of assigns) {
    if (!a.faculty_id && !a.stakeholder_id && !a.faculty_name) continue;
    const had = byOffering.get(a.pc_offering_id);
    if (!had || (had.status !== 'Active' && a.status === 'Active')) byOffering.set(a.pc_offering_id, a);
  }
  let tos = [];
  try {
    tos = await db.TosStatus.findAll({ where: { pc_offering_id: ids }, raw: true });
  } catch {
    out.tos_readable = false;
  }
  const ntes = await db.NteRecord.findAll({ where: { academic_period_id: periodId, pc_offering_id: ids }, raw: true });

  const faculty = new Map();
  for (const o of offerings) {
    const a = byOffering.get(o.pc_offering_id);
    if (!a) continue;
    const name = nameOf(a);
    if (!name) continue;
    const key = a.faculty_id ? `f${a.faculty_id}` : (a.stakeholder_id ? `u${a.stakeholder_id}` : `n${name.toLowerCase()}`);
    if (!faculty.has(key)) {
      faculty.set(key, {
        key, name, faculty_id: a.faculty_id || null, user_id: a.stakeholder_id || null,
        email: (a.instructorUser && a.instructorUser.email) || (a.leadFaculty && a.leadFaculty.email) || null,
        overdue: 0, courses: [],
      });
    }
    const f = faculty.get(key);
    const logs = [...(a.logs || [])].sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt) || x.log_id - y.log_id);
    const wf = computeWorkflowState(logs, o);
    const states = {
      learning_plan: learningPlanState(wf.stage, o),
      tos_midterm: out.tos_readable ? tosState(tos.find((t) => t.pc_offering_id === o.pc_offering_id && t.exam_period === 'Midterm')) : null,
      tos_final: out.tos_readable ? tosState(tos.find((t) => t.pc_offering_id === o.pc_offering_id && t.exam_period === 'Finals')) : null,
    };
    // The dates of this course (deadlineHelper): the learning plan's from Start of classes, each
    // TOS's from its exam or its own override.
    const lpDates = deriveLearningPlanDeadline(period);
    const tosRow = (exam) => tos.find((t) => t.pc_offering_id === o.pc_offering_id && t.exam_period === exam) || null;
    const midTosDates = deriveTosDeadline(period, 'Midterm', tosRow('Midterm'));
    const finTosDates = deriveTosDeadline(period, 'Finals', tosRow('Finals'));
    const dates = {
      learning_plan: { due: lpDates.deadlineDate, overdueFrom: lpDates.overdueDate },
      tos_midterm: { due: midTosDates.deadlineDate, overdueFrom: midTosDates.overdueDate },
      tos_final: { due: finTosDates.deadlineDate, overdueFrom: finTosDates.overdueDate },
    };
    const items = {};
    for (const it of ITEMS) {
      const state = states[it.key];
      const d = dates[it.key] || { due: due[it.key], overdueFrom: null };
      const overdue = state ? isOverdue(it.key, state, d.overdueFrom || d.due, today) : false;
      const nte = ntes.find((n) => n.pc_offering_id === o.pc_offering_id && n.item === it.key && n.faculty_name === name) || null;
      items[it.key] = {
        state, label: state ? STATE_LABEL[state] : '—', due_date: d.due || null, overdue_date: d.overdueFrom || null, overdue,
        nte: nte ? { issued_at: nte.nte_issued_at, issued_by: nte.issued_by_name } : null,
      };
      if (overdue) f.overdue += 1;
    }
    f.courses.push({
      pc_offering_id: o.pc_offering_id, program_id: o.program_id,
      course_no: o.Course ? o.Course.course_no : null, course_title: o.Course ? o.Course.course_title : null, items,
    });
  }
  out.faculty = [...faculty.values()].sort((x, y) => x.name.localeCompare(y.name));
  for (const f of out.faculty) f.courses.sort((x, y) => String(x.course_no).localeCompare(String(y.course_no)));
  return out;
}

class NteError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/**
 * Issue a Notice to Explain for one overdue item. → the nte_records row and the mail result.
 *   actor     the Program Head (req.user); must head the offering's program (checked by the caller)
 *   renderPdf (html) → Buffer   (utils/pdfRenderer.js htmlToPdf; injectable for tests)
 *   send      sendMail          (services/mailer.js; injectable for tests)
 */
async function issueNte({ periodId, pcOfferingId, item, actor, renderPdf, send, today = manilaToday() }) {
  const it = ITEMS.find((x) => x.key === item);
  if (!it) throw new NteError('Unknown item.');
  const offering = await db.ProgramCourseOffering.findByPk(pcOfferingId, { include: [{ model: db.Program, as: 'program' }] });
  if (!offering || Number(offering.academic_period_id) !== Number(periodId)) throw new NteError('That course is not in this term.', 404);
  const data = await complianceFor({ periodId, programIds: [offering.program_id], today });
  let person = null;
  let course = null;
  for (const f of data.faculty) {
    const c = f.courses.find((x) => Number(x.pc_offering_id) === Number(pcOfferingId));
    if (c) { person = f; course = c; break; }
  }
  if (!course) throw new NteError('No one is assigned to that course.', 404);
  const state = course.items[item];
  if (state.nte) {
    const on = new Date(state.nte.issued_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
    throw new NteError(`An NTE was already issued for this item on ${on}.`, 409);
  }
  if (!state.overdue) throw new NteError('An NTE can only be issued for an overdue item.', 409);

  const { ntePdfHtml, nteFilename } = require('../templates/nteTemplate');
  const issuedAt = new Date();
  const fields = {
    facultyName: person.name, courseCode: course.course_no, courseTitle: course.course_title, itemLabel: it.label,
    itemKey: it.key, dueDate: state.due_date, issuedAt, programHeadName: actor.name,
    programName: offering.program ? offering.program.name : '', termLabel: data.term,
  };
  let pdf;
  try {
    pdf = await renderPdf(ntePdfHtml(fields));
  } catch (err) {
    throw new NteError(`The NTE form could not be made (${err.message}). Nothing was issued.`, 503);
  }

  let record;
  try {
    record = await db.NteRecord.create({
      academic_period_id: periodId, pc_offering_id: pcOfferingId, program_id: offering.program_id,
      faculty_id: person.faculty_id, faculty_user_id: person.user_id, faculty_name: person.name,
      course_code: course.course_no, course_title: course.course_title, item, due_date: state.due_date,
      nte_issued_at: issuedAt, issued_by: actor.user_id, issued_by_name: actor.name,
    });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') throw new NteError('An NTE was already issued for this item.', 409);
    throw err;
  }

  const dueText = state.due_date ? ` (due ${state.due_date})` : '';
  let mail = { status: 'skipped', reason: 'no email address' };
  if (person.email) {
    mail = await send({
      to: person.email,
      subject: `Notice to Explain: ${course.course_no} ${it.label.toLowerCase()}`,
      text: `Dear ${person.name},\n\nAttached is a Notice to Explain for ${course.course_no} — ${it.label}${dueText}, issued by ${actor.name}, Program Head, on ${issuedAt.toISOString().slice(0, 10)}.\n\nPlease read the attached form.`,
      attachments: [{ filename: nteFilename(fields), content: pdf, contentType: 'application/pdf' }],
    });
  }
  await record.update({ email_status: mail.status });
  if (person.user_id) {
    const { createNotification } = require('./notifyService');
    const instructorNteLink = (item === 'tos_midterm' || item === 'midterm_tos')
      ? `/instructor/tos/${pcOfferingId}?period=Midterm`
      : (item === 'tos_final' || item === 'finals_tos')
        ? `/instructor/tos/${pcOfferingId}?period=Finals`
        : '/instructor/assigned-courses';
    await createNotification({
      recipientUserId: person.user_id,
      recipientRole: 'Instructor',
      type: 'nte',
      title: `Notice to Explain: ${course.course_no}`,
      message: `${actor.name} issued a Notice to Explain for ${course.course_no} — ${it.label}${dueText}. The form was sent to your email.`,
      link: instructorNteLink,
      offeringId: pcOfferingId,
      academicPeriodId: periodId,
      actorRole: 'PROGRAM_HEAD',
      sentByAccountId: actor.user_id,
    });
  }
  // The Dean of the department is told too (team decision, Dec 2026): the NTE goes on the faculty member's record.
  const { notifyResponsible } = require('./notifyService');
  await notifyResponsible('Dean', offering, {
    type: 'nte',
    title: `Notice to Explain issued: ${course.course_no}`,
    message: `${actor.name} issued a Notice to Explain to ${person.name} for ${course.course_no} — ${it.label}${dueText}.`,
    link: '/dean/faculty-compliance',
    offeringId: pcOfferingId,
    actorRole: 'PROGRAM_HEAD',
    sentByAccountId: actor.user_id,
  });
  return { record: record.toJSON(), mail };
}

module.exports = { ITEMS, STATE_LABEL, learningPlanState, tosState, isOverdue, complianceFor, issueNte, NteError };
