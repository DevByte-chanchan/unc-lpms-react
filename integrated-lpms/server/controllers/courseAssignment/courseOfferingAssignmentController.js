'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { computeWorkflowState } = require('../../utils/workflowRules');
const {
  syncOfferingForAssignment,
  ensureAssignmentInitialLogAndNotify,
} = require('../../services/offeringSyncService');
const { assignmentStatusProblem } = require('../../services/facultyStatusService');
const { pastTermProblem, isWritableTerm } = require('../../services/termGuard');
const carryOver = require('../../services/carryOverService');
const { deliveryFor } = require('../../services/assignmentDelivery');
const { resolvePerson, resolveContributors, samePeopleList, annotateRow } = require('../../services/facultyMatch');
const { linkAssignmentsSafely } = require('../../services/facultyLinkService');

/** True when `user` is the Program Head of `programId` (by account or by faculty row). */
async function headsProgram(user, programId) {
  if (!user || !programId) return false;
  const program = await db.Program.findByPk(Number(programId));
  if (!program) return false;
  return Number(program.stakeholder_id) === Number(user.user_id)
    || (user.facultyId && Number(program.program_head_id) === Number(user.facultyId));
}

/** The carry-over state of (term, program) for the Course Assignment page. */
async function carryOverState(period, programId) {
  const record = await db.TermCarryover.findOne({ where: { academic_period_id: period.academic_period_id, program_id: programId } });
  const pending = await db.CourseOfferingAssignment.count({ where: { academic_period_id: period.academic_period_id, program_id: programId, carried_over: true, carry_confirmed_at: null } });
  const source = record && record.source_period_id ? await db.AcademicPeriod.findByPk(record.source_period_id) : null;
  // "Copy from a previous term" is offered while the program has no assignments in this term.
  const assigned = await db.CourseOfferingAssignment.count({ where: { academic_period_id: period.academic_period_id, program_id: programId } });
  const choices = (record && record.status === 'no_source') || !assigned ? await carryOver.pastTermsOfSameSemester(period) : [];
  return {
    state: record ? record.status : 'not_run',
    source: source ? { academic_period_id: source.academic_period_id, label: source.label } : null,
    pending,
    offerings_copied: record ? record.offerings_copied : 0,
    assignments_copied: record ? record.assignments_copied : 0,
    courses_skipped: record && record.courses_skipped ? record.courses_skipped : [],
    choices: choices.map((p) => ({ academic_period_id: p.academic_period_id, label: p.label })),
  };
}

/**
 * M1 Course Offering Assignments Controller
 * Wired directly to M2 Composition & M3 Submissions via offeringSyncService!
 */

exports.listAssignments = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.academic_period_id || req.query?.period_id) {
      where.academic_period_id = Number(req.query.academic_period_id || req.query.period_id);
    }
    if (req.query?.program_id) where.program_id = Number(req.query.program_id);
    if (req.query?.faculty_id) where.faculty_id = Number(req.query.faculty_id);
    if (req.query?.status) where.status = req.query.status;
    if (req.query?.search) {
      where[Op.or] = [
        { course_code: { [Op.like]: `%${req.query.search}%` } },
        { course_name: { [Op.like]: `%${req.query.search}%` } },
        { faculty_name: { [Op.like]: `%${req.query.search}%` } },
      ];
    }

    // Self-healing: anyone on these rows who isn't linked yet but is on the
    // Faculty list gets linked now (current term only; services/facultyLinkService.js).
    if (where.academic_period_id) {
      await linkAssignmentsSafely({
        periodId: where.academic_period_id,
        programIds: where.program_id ? [where.program_id] : null,
        actor: req.user,
      });
    }

    const rows = await db.CourseOfferingAssignment.findAll({
      where,
      include: [
        {
          model: db.ProgramCourseOffering,
          as: 'offering',
          include: [
            { model: db.Course, as: 'course', required: false },
            { model: db.Program, as: 'program', required: false },
            { model: db.Department, as: 'department', required: false },
          ],
          required: false,
        },
        { model: db.Faculty, as: 'leadFaculty', attributes: ['faculty_id', 'name', 'email', 'employment_type'], required: false },
        { model: db.AssignmentWorkflowLog, as: 'logs', required: false },
      ],
      order: [['co_assign_id', 'DESC']],
    });

    // Is each Lead / Contributor on the Faculty page's list? The page shows
    // "Not in faculty list" from these fields only (annotateRow).
    const facultyRows = await db.Faculty.findAll({ attributes: ['faculty_id', 'name', 'status'] });

    const formatted = rows.map((row) => {
      const json = annotateRow(row.toJSON(), facultyRows);
      const wf = computeWorkflowState(row.logs || [], row.offering);
      json.workflowStage = wf.stage;
      json.overallStatus = wf.compositionStatus;
      json.libraryStatus = wf.libraryStatus;
      json.programHeadStatus = wf.programHeadStatus;
      json.deanStatus = wf.deanStatus;
      json.revision_number = row.offering?.revision_number || 1;
      json.course_code = json.course_code || row.offering?.course?.course_no || '';
      json.course_name = json.course_name || row.offering?.course?.course_title || '';
      json.faculty_name = json.faculty_name || row.leadFaculty?.name || '';
      return json;
    });

    // Was each Lead / Contributor told? (the notified strip and the Notifications tab)
    const delivery = await deliveryFor(rows);
    for (const json of formatted) json.delivery = delivery.get(json.co_assign_id) || { lead: null, contributors: {} };

    return res.json(formatted);
  } catch (err) {
    return next(err);
  }
};

exports.createAssignment = async (req, res, next) => {
  try {
    const courseId = req.body?.course_id ? Number(req.body.course_id) : null;
    const courseCode = req.body?.course_code || req.body?.course_no || null;
    const programId = req.body?.program_id ? Number(req.body.program_id) : 1;
    const academicPeriodId = req.body?.academic_period_id || req.body?.period_id || null;

    if (!courseId && !courseCode) {
      return res.status(400).json({ error: 'course_id or course_code is required.' });
    }
    const statusBad = assignmentStatusProblem(req.body?.status);
    if (statusBad) return res.status(400).json(statusBad);
    const pastTerm = await pastTermProblem(academicPeriodId);
    if (pastTerm) return res.status(403).json(pastTerm);

    // The Lead and every Contributor point at their faculty record: by faculty_id
    // when the picker sent one, otherwise by name (the shared matcher).
    const facultyRows = await db.Faculty.findAll({ attributes: ['faculty_id', 'name', 'status'] });
    const lead = resolvePerson({ faculty_id: req.body?.faculty_id, faculty_name: req.body?.faculty_name }, facultyRows);
    const facultyId = lead ? lead.faculty_id : null;
    const facultyName = lead ? lead.faculty_name : null;
    const contributors = resolveContributors(req.body?.contributors, facultyRows, facultyId);

    const result = await db.sequelize.transaction(async (t) => {
      const synced = await syncOfferingForAssignment({
        courseId,
        courseCode,
        programId,
        academicPeriodId,
        facultyId,
        facultyName,
        actorUser: req.user,
      }, t);

      if (!synced.offering || !synced.course) {
        const err = new Error('Could not resolve Course for assignment.');
        err.status = 404;
        throw err;
      }

      const assignment = await db.CourseOfferingAssignment.create({
        pc_offering_id: synced.offering.pc_offering_id,
        course_id: synced.course.course_id,
        program_id: synced.program?.program_id || programId,
        academic_period_id: synced.period?.academic_period_id || academicPeriodId,
        course_code: synced.course.course_no,
        course_name: synced.course.course_title,
        year_level: req.body?.year_level || synced.course.year_lvl || 'THIRD YEAR',
        stakeholder_id: synced.stakeholderId || (req.body?.stakeholder_id ? Number(req.body.stakeholder_id) : null),
        faculty_id: facultyId,
        faculty_name: facultyName,
        contributors,
        sections: Array.isArray(req.body?.sections) ? req.body.sections : [],
        // No Lead on the faculty list yet → Unassigned (a name that isn't there is kept,
        // labelled "Not in faculty list"); otherwise the requested status (default Active).
        status: facultyId ? (req.body?.status && req.body.status !== 'Unassigned' ? req.body.status : 'Active') : 'Unassigned',
        date_assigned: new Date(),
      }, { transaction: t });

      await ensureAssignmentInitialLogAndNotify(assignment, synced.offering, synced.course, req.user, t);

      await db.CourseAssignmentHistory.create({
        academic_period_id: synced.period?.academic_period_id || 2,
        program_id: synced.program?.program_id || 1,
        course_code: synced.course.course_no,
        course_name: synced.course.course_title,
        action: 'assigned',
        lead_before: null,
        lead_after: { faculty_id: facultyId, faculty_name: facultyName, stakeholder_id: assignment.stakeholder_id },
        contributors_before: [],
        contributors_after: assignment.contributors || [],
        source: 'manual',
        changed_by_account_id: req.user?.user_id || null,
      }, { transaction: t });

      return { assignment, offering: synced.offering, course: synced.course };
    });

    return res.status(201).json({
      ...result.assignment.toJSON(),
      offering: result.offering.toJSON(),
      course: result.course.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
};

exports.updateAssignment = async (req, res, next) => {
  try {
    const assignment = await db.CourseOfferingAssignment.findByPk(Number(req.params.id));
    if (!assignment) return res.status(404).json({ error: 'Course assignment not found.' });
    const pastTerm = await pastTermProblem(assignment.academic_period_id);
    if (pastTerm) return res.status(403).json(pastTerm);

    const beforeLead = {
      faculty_id: assignment.faculty_id,
      faculty_name: assignment.faculty_name,
      stakeholder_id: assignment.stakeholder_id,
    };
    const beforeContribs = assignment.contributors || [];

    const updates = {};
    if (req.body?.sections !== undefined) updates.sections = Array.isArray(req.body.sections) ? req.body.sections : [];
    if (req.body?.status !== undefined) {
      const statusBad = assignmentStatusProblem(req.body.status);
      if (statusBad) return res.status(400).json(statusBad);
      updates.status = req.body.status;
    }
    if (req.body?.year_level !== undefined) updates.year_level = req.body.year_level;
    // Editing a carried-over row also confirms it.
    const confirmsCarry = assignment.carried_over && !assignment.carry_confirmed_at;
    if (confirmsCarry) updates.carry_confirmed_at = new Date();

    // Every save resolves the Lead and every Contributor against the faculty list,
    // even when the names didn't change (so re-saving a row links it): by
    // faculty_id when one is sent, otherwise by name (the shared matcher).
    const facultyRows = await db.Faculty.findAll({ attributes: ['faculty_id', 'name', 'status'] });
    const leadSent = req.body?.faculty_id !== undefined || req.body?.faculty_name !== undefined;
    const lead = resolvePerson(leadSent
      ? {
        // A new name without an id is looked up by name, not kept on the old Lead's id.
        faculty_id: req.body?.faculty_id ? Number(req.body.faculty_id) : null,
        faculty_name: req.body?.faculty_name !== undefined ? (req.body.faculty_name ? String(req.body.faculty_name).trim() : null) : null,
      }
      : { faculty_id: assignment.faculty_id, faculty_name: assignment.faculty_name }, facultyRows);
    const leadId = lead ? lead.faculty_id : null;
    const leadName = lead ? lead.faculty_name : null;
    if (Number(leadId || 0) !== Number(assignment.faculty_id || 0)) updates.faculty_id = leadId;
    if ((leadName || null) !== (assignment.faculty_name || null)) updates.faculty_name = leadName;
    const contributorsIn = req.body?.contributors !== undefined
      ? (Array.isArray(req.body.contributors) ? req.body.contributors : [])
      : (assignment.contributors || []);
    const contributors = resolveContributors(contributorsIn, facultyRows, leadId);
    if (req.body?.contributors !== undefined || !samePeopleList(contributors, assignment.contributors)) updates.contributors = contributors;

    if (updates.faculty_id) {
      const fac = await db.Faculty.findByPk(updates.faculty_id);
      if (fac) {
        updates.faculty_name = updates.faculty_name || fac.name;
        const u = fac.email ? await db.User.findOne({ where: { email: fac.email } }) : null;
        if (u) updates.stakeholder_id = u.user_id;
      }
    }

    // Picking a Lead for an Unassigned row makes it Active again; clearing the Lead makes it Unassigned.
    const leadAfter = updates.faculty_id !== undefined ? updates.faculty_id : assignment.faculty_id;
    const nameAfter = updates.faculty_name !== undefined ? updates.faculty_name : assignment.faculty_name;
    const statusAfter = updates.status || assignment.status;
    // A Lead with no faculty record ("Not in faculty list") stays Unassigned.
    if (!leadAfter && statusAfter !== 'Archived') updates.status = 'Unassigned';
    else if (leadAfter && statusAfter === 'Unassigned') {
      updates.status = 'Active';
      updates.previous_lead_name = null;
    }
    if (updates.faculty_id === null && req.body?.faculty_name === undefined) updates.faculty_name = null;
    if (updates.faculty_id === null) updates.stakeholder_id = null;

    updates.date_updated = new Date();
    await assignment.update(updates);

    // A new Lead also becomes the course's instructor in Composition and Submissions.
    if (assignment.faculty_id && Number(assignment.faculty_id) !== Number(beforeLead.faculty_id || 0)) {
      await syncOfferingForAssignment({
        courseId: assignment.course_id,
        courseCode: assignment.course_code,
        programId: assignment.program_id,
        academicPeriodId: assignment.academic_period_id,
        facultyId: assignment.faculty_id,
        facultyName: assignment.faculty_name,
        actorUser: req.user,
      });
    }

    await db.CourseAssignmentHistory.create({
      academic_period_id: assignment.academic_period_id || 2,
      program_id: assignment.program_id || 1,
      course_code: assignment.course_code || '',
      course_name: assignment.course_name || '',
      action: 'updated',
      lead_before: beforeLead,
      lead_after: { faculty_id: assignment.faculty_id, faculty_name: assignment.faculty_name, stakeholder_id: assignment.stakeholder_id },
      contributors_before: beforeContribs,
      contributors_after: assignment.contributors || [],
      source: 'manual',
      changed_by_account_id: req.user?.user_id || null,
    });

    if (confirmsCarry) await carryOver.notifyConfirmedRow(assignment, req.user);
    return res.json(assignment);
  } catch (err) {
    return next(err);
  }
};

exports.deleteAssignment = async (req, res, next) => {
  try {
    const assignment = await db.CourseOfferingAssignment.findByPk(Number(req.params.id));
    if (!assignment) return res.status(404).json({ error: 'Course assignment not found.' });
    const pastTerm = await pastTermProblem(assignment.academic_period_id);
    if (pastTerm) return res.status(403).json(pastTerm);
    await assignment.destroy();
    return res.json({ ok: true, id: assignment.co_assign_id });
  } catch (err) {
    return next(err);
  }
};

exports.getFacultyLoad = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.academic_period_id) where.academic_period_id = Number(req.query.academic_period_id);
    const rows = await db.CourseOfferingAssignment.findAll({ where });

    const loadMap = new Map();
    for (const r of rows) {
      const key = r.faculty_name || 'Unassigned';
      if (!loadMap.has(key)) {
        loadMap.set(key, { faculty_id: r.faculty_id, faculty_name: key, leadCount: 0, contributorCount: 0, courses: [] });
      }
      const entry = loadMap.get(key);
      entry.leadCount += 1;
      entry.courses.push({ course_code: r.course_code, course_name: r.course_name, role: 'Lead' });

      for (const c of (r.contributors || [])) {
        const cName = typeof c === 'string' ? c : c?.name;
        if (!cName) continue;
        if (!loadMap.has(cName)) {
          loadMap.set(cName, { faculty_id: null, faculty_name: cName, leadCount: 0, contributorCount: 0, courses: [] });
        }
        const cEntry = loadMap.get(cName);
        cEntry.contributorCount += 1;
        cEntry.courses.push({ course_code: r.course_code, course_name: r.course_name, role: 'Contributor' });
      }
    }

    return res.json([...loadMap.values()]);
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /course-assignments/carry-over?academic_period_id=&program_id=
 * The first time the Program Head opens the current term's Course Assignment
 * for their program, this runs the carry-over (once). Everyone else just reads
 * the state.
 */
exports.getCarryOver = async (req, res, next) => {
  try {
    const programId = Number(req.query?.program_id) || null;
    const period = req.query?.academic_period_id
      ? await db.AcademicPeriod.findByPk(Number(req.query.academic_period_id))
      : await db.AcademicPeriod.findOne({ where: { is_active: true } });
    if (!period || !programId) return res.status(400).json({ error: 'academic_period_id and program_id are required.' });
    // A writable term (current, or the next one opened early: services/termGuard.js).
    const writable = !(await pastTermProblem(period.academic_period_id));
    if (writable && req.user.activeRole === 'Program Head' && await headsProgram(req.user, programId)) {
      await carryOver.runCarryOver({ period, programId, actor: req.user });
    }
    return res.json(await carryOverState(period, programId));
  } catch (err) {
    return next(err);
  }
};

/** POST /course-assignments/carry-over { academic_period_id, program_id, source_period_id } — "Copy from a previous term". */
exports.copyFromTerm = async (req, res, next) => {
  try {
    const programId = Number(req.body?.program_id) || null;
    const period = await db.AcademicPeriod.findByPk(Number(req.body?.academic_period_id));
    if (!period || !programId || !req.body?.source_period_id) {
      return res.status(400).json({ error: 'academic_period_id, program_id and source_period_id are required.' });
    }
    const pastTerm = await pastTermProblem(period.academic_period_id);
    if (pastTerm) return res.status(403).json(pastTerm);
    if (!(await headsProgram(req.user, programId))) return res.status(403).json({ error: 'Only the Program Head of this program can do this.' });
    const { ran, record } = await carryOver.runCarryOver({ period, programId, sourcePeriodId: req.body.source_period_id, actor: req.user });
    if (!ran && record && record.status === 'copied') {
      return res.status(409).json({ error: 'This term already has its carried-over assignments.', ...(await carryOverState(period, programId)) });
    }
    return res.json(await carryOverState(period, programId));
  } catch (err) {
    return next(err);
  }
};

/** POST /course-assignments/carry-over/confirm { academic_period_id, program_id, ids? } — Confirm all (or the given rows). */
exports.confirmCarryOver = async (req, res, next) => {
  try {
    const programId = Number(req.body?.program_id) || null;
    const periodId = Number(req.body?.academic_period_id) || null;
    if (!periodId || !programId) return res.status(400).json({ error: 'academic_period_id and program_id are required.' });
    const pastTerm = await pastTermProblem(periodId);
    if (pastTerm) return res.status(403).json(pastTerm);
    if (!(await headsProgram(req.user, programId))) return res.status(403).json({ error: 'Only the Program Head of this program can confirm.' });
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : null;
    const result = await carryOver.confirmRows({ periodId, programId, ids, actor: req.user });
    return res.json({ ok: true, ...result });
  } catch (err) {
    return next(err);
  }
};

/** POST /course-assignments/:id/confirm — confirm one carried-over row. */
exports.confirmOne = async (req, res, next) => {
  try {
    const row = await db.CourseOfferingAssignment.findByPk(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Course assignment not found.' });
    const pastTerm = await pastTermProblem(row.academic_period_id);
    if (pastTerm) return res.status(403).json(pastTerm);
    if (!(await headsProgram(req.user, row.program_id))) return res.status(403).json({ error: 'Only the Program Head of this program can confirm.' });
    if (!row.carried_over) return res.status(400).json({ error: 'This row was not carried over.' });
    const result = await carryOver.confirmRows({ periodId: row.academic_period_id, programId: row.program_id, ids: [row.co_assign_id], actor: req.user });
    return res.json({ ok: true, ...result, assignment: await row.reload() });
  } catch (err) {
    return next(err);
  }
};

exports.getHistory = async (req, res, next) => {
  try {
    const where = {};
    if (req.query?.academic_period_id) where.academic_period_id = Number(req.query.academic_period_id);
    if (req.query?.course_code) where.course_code = req.query.course_code;
    const rows = await db.CourseAssignmentHistory.findAll({
      where,
      order: [['course_assignment_history_id', 'DESC']],
      limit: 100,
    });
    return res.json(rows);
  } catch (err) {
    return next(err);
  }
};
