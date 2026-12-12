'use strict';

/**
 * Carry-over (defense revision, part 7).
 *
 * A new term's Course Assignment starts with the assignments of the SAME
 * semester in the PREVIOUS school year (1st Semester 2027-2028 copies 1st
 * Semester 2026-2027), once per term per program:
 *
 *   1. If the new term has no course offerings for the program yet, copy the
 *      source term's offerings (through offeringSyncService, so each gets the
 *      usual revision lineage and scaffold).
 *   2. Copy the assignments: Lead, Contributors and sections.
 *        - course not offered in the new term → skipped;
 *        - Lead no longer Active → Unassigned, "Previously: <name>";
 *        - inactive Contributors → dropped, listed in dropped_contributors;
 *        - every copied row: carried_over, carried_from_period_id, and a
 *          'carried_over' history entry naming the source term.
 *   3. Record a term_carryovers row so it never runs twice.
 *
 * Nothing is sent when rows are copied. Faculty hear about a row only when
 * the Program Head confirms it (confirmRows), and only once per row.
 *
 * No source term → a 'no_source' record; the Program Head can then pick any
 * past term of the same semester (runCarryOver with sourcePeriodId).
 */

const { renderEmail, esc, signatureFor, withLogo } = require('../templates/emailLayout');
const { Op } = require('sequelize');
const db = require('../models');
const { syncOfferingForAssignment, ensureAssignmentInitialLogAndNotify } = require('./offeringSyncService');
const { sendMail } = require('./mailer');
const { findFaculty } = require('./facultyMatch');

/** '1st Semester' / '1' / '1st Sem' → '1'; '2nd …' → '2'; 'Summer' → 'summer'. */
function semesterKey(semester) {
  const s = String(semester || '').trim().toLowerCase();
  if (s.startsWith('1')) return '1';
  if (s.startsWith('2')) return '2';
  if (s.includes('summer') || s.startsWith('3')) return 'summer';
  return s;
}

/** '2027-2028' → '2026-2027' (null if it can't be read). */
function previousSchoolYear(schoolYear) {
  const m = String(schoolYear || '').match(/(\d{4})\D+(\d{4})/);
  if (!m) return null;
  return `${Number(m[1]) - 1}-${Number(m[2]) - 1}`;
}

const startYearOf = (p) => Number((String(p.school_year || '').match(/\d{4}/) || [0])[0]);

/** The same semester of the previous school year, or null. */
async function defaultSourceTerm(period) {
  const prevSy = previousSchoolYear(period.school_year);
  if (!prevSy) return null;
  const candidates = await db.AcademicPeriod.findAll({ where: { school_year: prevSy } });
  return candidates.find((p) => semesterKey(p.semester) === semesterKey(period.semester)) || null;
}

/** Earlier terms of the same semester, newest first (for "Copy from a previous term"). */
async function pastTermsOfSameSemester(period) {
  const all = await db.AcademicPeriod.findAll({ where: { academic_period_id: { [Op.ne]: period.academic_period_id } } });
  return all
    .filter((p) => semesterKey(p.semester) === semesterKey(period.semester) && startYearOf(p) < startYearOf(period))
    .sort((a, b) => startYearOf(b) - startYearOf(a));
}

const contributorName = (c) => (typeof c === 'string' ? c : c?.faculty_name || c?.name || '');
const contributorId = (c) => (c && typeof c === 'object' ? c.faculty_id || null : null);

/** Is this person an Active faculty member? Looked up by id first, else by name (the shared matcher). */
function activeLookup(facultyRows) {
  const byId = new Map(facultyRows.map((f) => [f.faculty_id, f]));
  return (id, name) => {
    const f = (id && byId.get(Number(id))) || findFaculty(name, facultyRows, { activeOnly: true });
    return f && f.status === 'Active' ? f : null;
  };
}

/**
 * Run the carry-over for one (term, program) if it hasn't run yet.
 * `sourcePeriodId` overrides the default source (the "Copy from a previous
 * term" button); it is only allowed while the record says 'no_source', there
 * is no record yet, or the program has no assignments in the term (an automatic
 * carry-over that found nothing to copy).
 * Resolves to the term_carryovers row plus { ran: boolean }.
 */
async function runCarryOver({ period, programId, sourcePeriodId = null, actor = null }) {
  const existing = await db.TermCarryover.findOne({ where: { academic_period_id: period.academic_period_id, program_id: programId } });
  if (existing && existing.status === 'copied' && sourcePeriodId) {
    // Copying by hand into a term that still has no assignments for the program is allowed.
    const has = await db.CourseOfferingAssignment.count({ where: { academic_period_id: period.academic_period_id, program_id: programId } });
    if (!has) await existing.update({ status: 'no_source' });
  }
  if (existing && existing.status === 'copied') return { record: existing, ran: false };
  if (existing && existing.status === 'no_source' && !sourcePeriodId) return { record: existing, ran: false };

  let source = null;
  if (sourcePeriodId) {
    source = await db.AcademicPeriod.findByPk(Number(sourcePeriodId));
    const allowed = (await pastTermsOfSameSemester(period)).some((p) => p.academic_period_id === Number(sourcePeriodId));
    if (!source || !allowed) {
      const err = new Error('Pick an earlier term of the same semester to copy from.');
      err.status = 400;
      throw err;
    }
  } else {
    source = await defaultSourceTerm(period);
  }

  if (!source) {
    const [record] = await db.TermCarryover.findOrCreate({
      where: { academic_period_id: period.academic_period_id, program_id: programId },
      defaults: { status: 'no_source', ran_by_account_id: actor?.user_id || null },
    });
    return { record, ran: true };
  }

  // Claim the (term, program) first: the unique key stops a second, concurrent run.
  let record = existing;
  if (record) {
    const [n] = await db.TermCarryover.update(
      { status: 'copying', source_period_id: source.academic_period_id, ran_by_account_id: actor?.user_id || null },
      { where: { term_carryover_id: record.term_carryover_id, status: 'no_source' } }
    );
    if (!n) return { record: await record.reload(), ran: false };
  } else {
    try {
      record = await db.TermCarryover.create({
        academic_period_id: period.academic_period_id,
        program_id: programId,
        source_period_id: source.academic_period_id,
        status: 'copying',
        ran_by_account_id: actor?.user_id || null,
      });
    } catch (err) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        return { record: await db.TermCarryover.findOne({ where: { academic_period_id: period.academic_period_id, program_id: programId } }), ran: false };
      }
      throw err;
    }
  }

  try {
    const result = await db.sequelize.transaction(async (t) => copyProgram({ period, source, programId, actor, transaction: t }));
    await record.update({ status: 'copied', ...result });
  } catch (err) {
    // Leave the term free to try again (nothing of the failed copy was committed).
    if (existing) await record.update({ status: 'no_source', source_period_id: null });
    else await record.destroy();
    throw err;
  }
  return { record: await record.reload(), ran: true };
}

async function copyProgram({ period, source, programId, actor, transaction }) {
  const tx = { transaction };

  // 1. Offerings: copy the source term's when the new term has none for this program.
  const targetCount = await db.ProgramCourseOffering.count({ where: { academic_period_id: period.academic_period_id, program_id: programId }, ...tx });
  let offeringsCopied = 0;
  if (targetCount === 0) {
    const sourceOfferings = await db.ProgramCourseOffering.findAll({ where: { academic_period_id: source.academic_period_id, program_id: programId, archived: false }, ...tx });
    const seen = new Set();
    for (const so of sourceOfferings) {
      if (seen.has(so.course_id)) continue;
      seen.add(so.course_id);
      const synced = await syncOfferingForAssignment({ courseId: so.course_id, programId, academicPeriodId: period.academic_period_id, actorUser: actor }, transaction);
      if (synced.offering && !synced.offering.carried_from_offering_id) {
        await synced.offering.update({ carried_from_offering_id: so.pc_offering_id }, tx);
      }
      offeringsCopied += 1;
    }
  }
  const targetOfferings = await db.ProgramCourseOffering.findAll({ where: { academic_period_id: period.academic_period_id, program_id: programId }, ...tx });
  const offeringByCourse = new Map();
  for (const o of targetOfferings) if (!offeringByCourse.has(o.course_id)) offeringByCourse.set(o.course_id, o);

  // 2. Assignments.
  const sourceRows = await db.CourseOfferingAssignment.findAll({
    where: { academic_period_id: source.academic_period_id, program_id: programId, status: { [Op.ne]: 'Archived' } },
    order: [['co_assign_id', 'ASC']],
    ...tx,
  });
  const activeOf = activeLookup(await db.Faculty.findAll(tx));
  const skipped = [];
  let copied = 0;

  for (const src of sourceRows) {
    const offering = offeringByCourse.get(src.course_id);
    if (!offering) { skipped.push(src.course_code); continue; }
    const already = await db.CourseOfferingAssignment.findOne({ where: { pc_offering_id: offering.pc_offering_id, academic_period_id: period.academic_period_id }, ...tx });
    if (already) continue;

    const lead = src.faculty_id || src.faculty_name ? activeOf(src.faculty_id, src.faculty_name) : null;
    const contributors = [];
    const dropped = [];
    for (const c of Array.isArray(src.contributors) ? src.contributors : []) {
      const name = contributorName(c);
      if (!name) continue;
      const f = activeOf(contributorId(c), name);
      if (f) contributors.push({ ...(typeof c === 'object' ? c : {}), faculty_id: f.faculty_id, faculty_name: f.name });
      else dropped.push(name);
    }
    let stakeholderId = null;
    if (lead) {
      const u = await db.User.findOne({ where: { faculty_id: lead.faculty_id }, ...tx })
        || (lead.email ? await db.User.findOne({ where: { email: lead.email }, ...tx }) : null);
      stakeholderId = u ? u.user_id : null;
    }

    await db.CourseOfferingAssignment.create({
      pc_offering_id: offering.pc_offering_id,
      course_id: src.course_id,
      program_id: programId,
      academic_period_id: period.academic_period_id,
      course_code: src.course_code,
      course_name: src.course_name,
      year_level: src.year_level,
      stakeholder_id: stakeholderId,
      faculty_id: lead ? lead.faculty_id : null,
      faculty_name: lead ? lead.name : null,
      previous_lead_name: lead ? null : (src.faculty_name || null),
      contributors,
      dropped_contributors: dropped.length ? dropped : null,
      sections: Array.isArray(src.sections) ? src.sections : [],
      status: lead ? 'Active' : 'Unassigned',
      date_assigned: new Date(),
      carried_over: true,
      carried_from_period_id: source.academic_period_id,
    }, tx);

    await db.CourseAssignmentHistory.create({
      academic_period_id: period.academic_period_id,
      program_id: programId,
      course_code: src.course_code || '',
      course_name: src.course_name || null,
      action: 'carried_over',
      lead_before: { faculty_id: src.faculty_id, faculty_name: src.faculty_name },
      lead_after: lead ? { faculty_id: lead.faculty_id, faculty_name: lead.name, stakeholder_id: stakeholderId } : null,
      contributors_before: src.contributors || [],
      contributors_after: contributors,
      source: 'carry_over',
      changed_by_account_id: actor?.user_id || null,
      note: `Carried over from ${source.label} (assignment #${src.co_assign_id}).`.slice(0, 255),
    }, tx);
    copied += 1;
  }

  return { offerings_copied: offeringsCopied, assignments_copied: copied, courses_skipped: skipped.length ? skipped : null };
}

/** Carry over every Active program of a newly created term (errors are logged, not thrown). */
async function carryOverAllPrograms(period, actor) {
  const programs = await db.Program.findAll({ where: { status: 'Active' } });
  for (const p of programs) {
    try {
      await runCarryOver({ period, programId: p.program_id, actor });
    } catch (err) {
      console.warn(`[carryOver] ${period.label} / program ${p.program_id}: ${err.message}`);
    }
  }
}

/**
 * Confirm carried-over rows (all pending rows of a program, or the given ids).
 * Each newly confirmed row with a Lead gets its ASSIGNED log and in-app
 * notification, and each person on it one email — once per row.
 * Resolves to { confirmed, notified }.
 */
async function confirmRows({ periodId, programId, ids = null, actor = null }) {
  const where = { academic_period_id: periodId, carried_over: true, carry_confirmed_at: null };
  if (programId) where.program_id = programId;
  if (ids) where.co_assign_id = { [Op.in]: ids.map(Number) };
  const rows = await db.CourseOfferingAssignment.findAll({ where });
  let notified = 0;
  for (const row of rows) {
    await row.update({ carry_confirmed_at: new Date() });
    notified += await notifyConfirmedRow(row, actor);
  }
  return { confirmed: rows.length, notified };
}

/** Tell the people on a confirmed row, once. Returns how many people were emailed. */
async function notifyConfirmedRow(row, actor) {
  if (row.carry_notified_at || row.status === 'Unassigned' || !row.faculty_id) return 0;
  const period = await db.AcademicPeriod.findByPk(row.academic_period_id);
  // Not yet set by the OVPAA (Planned): nobody is told until it is (then the Program Head sends it).
  if (period && period.status === 'Planned') return 0;
  const offering = await db.ProgramCourseOffering.findByPk(row.pc_offering_id);
  const course = row.course_id ? await db.Course.findByPk(row.course_id) : null;
  await ensureAssignmentInitialLogAndNotify(row, offering, course, actor);

  const people = [{ facultyId: row.faculty_id, role: 'Lead Faculty' }];
  for (const c of Array.isArray(row.contributors) ? row.contributors : []) {
    people.push({ facultyId: contributorId(c), name: contributorName(c), role: 'Contributor' });
  }
  let emailed = 0;
  for (const p of people) {
    const fac = p.facultyId ? await db.Faculty.findByPk(p.facultyId) : await db.Faculty.findOne({ where: { name: p.name, status: 'Active' } });
    if (!fac || !fac.email) continue;
    const subject = `Course assignment for ${period ? period.label : 'the new term'}: ${row.course_code}`;
    const r = await sendMail({
      to: fac.email,
      subject,
      html: renderEmail({
        title: subject,
        greeting: `Hello ${fac.name},`,
        introHtml: `You are the <strong style="color:#18191A;">${esc(p.role)}</strong> for this course in ${esc(period ? period.label : 'the new term')}.`,
        details: [
          { label: 'Course', value: `${row.course_code} — ${row.course_name || ''}` },
          { label: 'Term', value: period ? period.label : 'the new term' },
          { label: 'Your role', value: p.role },
        ],
        buttonLabel: 'Open LPMS',
        link: `${String(process.env.APP_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')}/login?email=${encodeURIComponent(fac.email)}`,
        signature: signatureFor(actor, 'the Program Head'),
      }),
      attachments: withLogo(),
      text: [
        `Hello ${fac.name},`,
        '',
        `You are the ${p.role} for ${row.course_code} — ${row.course_name || ''} in ${period ? period.label : 'the new term'}.`,
        `Sign in to the UNC Learning Plan Management System to see it: ${String(process.env.APP_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')}/login?email=${encodeURIComponent(fac.email)}`,
        '',
        `Confirmed by: ${actor ? actor.name : 'the Program Head'}`,
      ].join('\n'),
    });
    if (['sent', 'captured'].includes(r.status)) emailed += 1;
  }
  await row.update({ carry_notified_at: new Date() });
  return emailed;
}

module.exports = {
  semesterKey,
  previousSchoolYear,
  defaultSourceTerm,
  pastTermsOfSameSemester,
  runCarryOver,
  carryOverAllPrograms,
  confirmRows,
  notifyConfirmedRow,
};
