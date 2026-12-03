'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { computeWorkflowState, validateWorkflowTransition, sortLogsChronologically, normalizeAction } = require('../../utils/workflowRules');
const { evaluateAndIncrementRevisionOnApproval, formatTermFromDate } = require('../../utils/versionHelper');
const { createNotification, notifyUsersByRole, notifyResponsible } = require('../../services/notifyService');
const { reviewScope, inScope, headedProgramIds, passOwnReview } = require('../../utils/reviewScope');
const { pastTermProblem } = require('../../services/termGuard');
const { checkSubmission, planSubmissionBlockers, lateSubmission } = require('../../utils/planSubmission');
const { snapshotOnReturn, planChanges } = require('../../utils/planChanges');
const { deriveLearningPlanDeadline, isLearningPlanOverdue, isDeadlineOverdue } = require('../../utils/deadlineHelper');

function normalizeSemKey(semester) {
  const s = String(semester || '').trim().toLowerCase();
  if (s.includes('sum') || s === '3') return '3';
  if (s.startsWith('2') || s.includes('second')) return '2';
  if (s.startsWith('1') || s.includes('first')) return '1';
  return s;
}

function normalizeSyKey(schoolYear) {
  return String(schoolYear || '').replace(/^sy\s*/i, '').replace(/\s+/g, '');
}

function resolvePeriodForAssignment(a, offering, periodLookup) {
  const direct = offering?.period || a?.period || null;
  if (direct) return direct;
  if (!periodLookup || !periodLookup.length) return null;

  const pid = offering?.academic_period_id || a?.academic_period_id;
  if (pid) {
    const byId = periodLookup.find((p) => Number(p.academic_period_id) === Number(pid));
    if (byId) return byId;
  }

  const sy = normalizeSyKey(offering?.school_year);
  const sem = normalizeSemKey(offering?.semester);
  if (sy && sem) {
    const exact = periodLookup.find(
      (p) => normalizeSyKey(p.school_year) === sy && normalizeSemKey(p.semester) === sem
    );
    if (exact) return exact;
  }
  return null;
}

/**
 * Unified Assignments & Approval Workflow Controller (M2 Composition + M3 Submissions)
 */

async function buildEnrichedAssignment(a, periodLookup = null) {
  const data = a.toJSON();
  const offering = a.offering || a.ProgramCourseOffering || null;
  const logs = a.logs || a.workflowLogs || [];
  const comments = a.comments || [];

  const wf = computeWorkflowState(logs, offering);
  const unresolvedComments = comments.filter(
    (c) => !c.resolved_status && String(c.commenter_role || '').toUpperCase() !== 'INDUSTRY_CONSULTANT'
  ).length;

  const course = offering?.course || offering?.Course || null;
  const program = offering?.program || offering?.Program || null;
  const department = offering?.department || offering?.Department || null;
  const resolvedPeriod = resolvePeriodForAssignment(a, offering, periodLookup);
  const periodJson = resolvedPeriod
    ? (typeof resolvedPeriod.toJSON === 'function' ? resolvedPeriod.toJSON() : resolvedPeriod)
    : null;
  const lpDeadline = deriveLearningPlanDeadline(periodJson);
  const isOverdue = isLearningPlanOverdue(lpDeadline, wf.compositionStatus);

  const offeringJson = offering
    ? {
        ...offering.toJSON(),
        Course: course ? course.toJSON() : null,
        Program: program ? program.toJSON() : null,
        Department: department ? department.toJSON() : null,
        period: periodJson,
      }
    : null;

  return {
    ...data,
    logs,
    workflowLogs: logs,
    ProgramCourseOffering: offeringJson,
    offering: offeringJson,
    period: periodJson,
    pc_offering_id: offering?.pc_offering_id || a.pc_offering_id,
    revision_number: offering?.revision_number || 1,
    course_no: course?.course_no || a.course_code || '',
    course_title: course?.course_title || a.course_name || '',
    program_name: program?.name || '',
    program_code: program?.code || '',
    department_name: department?.name || '',
    department_code: department?.code || '',
    school_year: offering?.school_year || periodJson?.school_year || null,
    semester: offering?.semester || periodJson?.semester || null,
    termLabel: formatTermFromDate(a.date_assigned || offering?.createdAt, offering),
    instructor_name: a.faculty_name || a.instructorUser?.name || 'Assigned Instructor',
    overallStatus: wf.compositionStatus,
    workflowStage: wf.stage,
    stage: wf.stage,
    libraryStatus: wf.libraryStatus,
    programHeadStatus: wf.programHeadStatus,
    deanStatus: wf.deanStatus,
    returnedBy: wf.returnedBy,
    counterNote: wf.counterNote,
    canExport: wf.canExport,
    exportWatermarked: wf.exportWatermarked,
    date_approved: wf.approvedAt,
    approved_at: offering?.approved_at || wf.approvedAt,
    deadline: lpDeadline.deadline,
    deadlineDate: lpDeadline.deadlineDate,
    learningPlanDeadline: lpDeadline.deadline,
    learningPlanDeadlineDate: lpDeadline.deadlineDate,
    advanceReminderDate: lpDeadline.advanceReminderDate,
    classesStartDate: lpDeadline.classesStartDate,
    overdueDate: lpDeadline.overdueDate,
    overdueAt: lpDeadline.overdueAt,
    isOverdue,
    unresolvedComments,
    totalComments: comments.length,
  };
}

function matchesYearFilter(schoolYear, yearFilter) {
  const normSy = String(schoolYear || '').replace(/^sy\s*/i, '').replace(/\s+/g, '');
  const normFilter = String(yearFilter || '').replace(/^sy\s*/i, '').replace(/\s+/g, '');
  if (!normFilter) return true;
  if (/^\d{4}$/.test(normFilter)) {
    return normSy === normFilter || normSy.startsWith(`${normFilter}-`);
  }
  return normSy === normFilter;
}

exports.listAssignments = async (req, res, next) => {
  try {
    const page = Math.max(Number(req.query.page || 1), 1);
    const limit = Math.min(Math.max(Number(req.query.limit || 50), 1), 200);
    const statusFilter = req.query.status ? String(req.query.status).trim().toLowerCase() : null;
    const stageFilter = req.query.stage ? String(req.query.stage).trim().toLowerCase() : null;
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : null;
    const programId = req.query.program_id || req.query.programId ? Number(req.query.program_id || req.query.programId) : null;
    const courseId = req.query.course_id || req.query.courseId ? Number(req.query.course_id || req.query.courseId) : null;
    // A Dean sees only their own department, whatever the query asks for (defense revision, part 6).
    const deanScoped = req.user?.activeRole === 'Dean';
    if (deanScoped && !req.user.departmentId) return res.json({ count: 0, total: 0, page: 1, limit: 0, rows: [], data: [] });
    const deptId = deanScoped ? Number(req.user.departmentId) : (req.query.dept_id ? Number(req.query.dept_id) : null);
    // A Program Head sees only the programs they head (utils/reviewScope.js), whatever the query asks for.
    const headPrograms = req.user?.activeRole === 'Program Head' ? await headedProgramIds(req.user.user_id) : null;
    const programWhere = headPrograms
      ? { program_id: programId ? (headPrograms.includes(programId) ? programId : -1) : { [Op.in]: headPrograms.length ? headPrograms : [-1] } }
      : (programId ? { program_id: programId } : {});
    const periodId = req.query.academic_period_id ? Number(req.query.academic_period_id) : null;
    const yearFilter = req.query.year ? String(req.query.year).trim() : null;
    const semFilter = req.query.semester ? String(req.query.semester).trim().toLowerCase() : null;
    const scope = String(req.query.scope || '').toLowerCase();

    const where = { pc_offering_id: { [Op.ne]: null } };

    // If explicitly filtered by stakeholder, OR if active role is Instructor (and not asking for all/approver view)
    if (req.query.stakeholder) {
      where.stakeholder_id = Number(req.query.stakeholder);
    } else if (req.user?.activeRole === 'Instructor') {
      // an instructor lists only their own plans (scope=all is for approvers)
      where[Op.or] = [
        { stakeholder_id: req.user.user_id },
        ...(req.user.facultyId ? [{ faculty_id: req.user.facultyId }] : []),
      ];
    }

    if (periodId) where.academic_period_id = periodId;

    const [rows, allPeriods] = await Promise.all([
      db.CourseOfferingAssignment.findAll({
        where,
        include: [
          {
            model: db.ProgramCourseOffering,
            as: 'offering',
            required: true,
            where: {
              ...programWhere,
              ...(courseId ? { course_id: courseId } : {}),
              ...(deptId ? { dept_id: deptId } : {}),
            },
            include: [
              { model: db.Course, as: 'course' },
              { model: db.Program, as: 'program' },
              { model: db.Department, as: 'department' },
              { model: db.AcademicPeriod, as: 'period', required: false },
            ],
          },
          { model: db.AcademicPeriod, as: 'period', required: false },
          { model: db.User, as: 'instructorUser', attributes: ['user_id', 'name', 'email'], required: false },
          { model: db.AssignmentWorkflowLog, as: 'logs', required: false },
          { model: db.Comment, as: 'comments', required: false },
        ],
        order: [['co_assign_id', 'DESC']],
      }),
      db.AcademicPeriod.findAll({ raw: true }),
    ]);

    // Deduplicate by pc_offering_id (keep latest assignment record).
    // Hide unconfirmed carried-over assignments from Instructors until the Program Head confirms them.
    const isInstructorView = req.user?.activeRole === 'Instructor';
    const seen = new Set();
    let enriched = [];
    for (const a of rows) {
      if (isInstructorView && a.carried_over && !a.carry_confirmed_at) continue;
      if (seen.has(a.pc_offering_id)) continue;
      seen.add(a.pc_offering_id);
      enriched.push(await buildEnrichedAssignment(a, allPeriods));
    }

    // Role-based retrieval scoping
    const activeRole = req.user?.activeRole;

    // Program Documents (COAEP / CO-PO) need to list every offered course of the program in the term,
    // including courses uploaded via Program of Study that have not been assigned to an instructor yet.
    const includeOfferings = String(req.query.includeOfferings || '').toLowerCase() === 'true';
    if (includeOfferings && ['Program Head', 'Dean', 'VPAA'].includes(activeRole)) {
      const offeringWhere = {
        archived: false,
        ...programWhere,
        ...(courseId ? { course_id: courseId } : {}),
        ...(deptId ? { dept_id: deptId } : {}),
        ...(periodId ? { academic_period_id: periodId } : {}),
      };
      const allOfferings = await db.ProgramCourseOffering.findAll({
        where: offeringWhere,
        include: [
          { model: db.Course, as: 'course' },
          { model: db.Program, as: 'program' },
          { model: db.Department, as: 'department' },
          { model: db.AcademicPeriod, as: 'period', required: false },
        ],
        order: [['pc_offering_id', 'DESC']],
      });
      for (const off of allOfferings) {
        if (seen.has(off.pc_offering_id)) continue;
        seen.add(off.pc_offering_id);
        const course = off.course || off.Course || null;
        const program = off.program || off.Program || null;
        const department = off.department || off.Department || null;
        const resolvedPeriod = resolvePeriodForAssignment(null, off, allPeriods);
        const periodJson = resolvedPeriod
          ? (typeof resolvedPeriod.toJSON === 'function' ? resolvedPeriod.toJSON() : resolvedPeriod)
          : null;
        const wf = computeWorkflowState([], off);
        const lpDeadline = deriveLearningPlanDeadline(periodJson);
        const offeringJson = {
          ...off.toJSON(),
          Course: course ? course.toJSON() : null,
          Program: program ? program.toJSON() : null,
          Department: department ? department.toJSON() : null,
          period: periodJson,
        };
        enriched.push({
          co_assign_id: null,
          pc_offering_id: off.pc_offering_id,
          course_id: off.course_id,
          program_id: off.program_id,
          academic_period_id: off.academic_period_id,
          logs: [],
          workflowLogs: [],
          ProgramCourseOffering: offeringJson,
          offering: offeringJson,
          period: periodJson,
          revision_number: off.revision_number || 1,
          course_no: course?.course_no || '',
          course_title: course?.course_title || '',
          program_name: program?.name || '',
          program_code: program?.code || '',
          department_name: department?.name || '',
          department_code: department?.code || '',
          school_year: off.school_year || periodJson?.school_year || null,
          semester: off.semester || periodJson?.semester || null,
          termLabel: formatTermFromDate(off.createdAt, off),
          instructor_name: 'Unassigned',
          overallStatus: wf.compositionStatus,
          workflowStage: wf.stage,
          stage: wf.stage,
          libraryStatus: wf.libraryStatus,
          programHeadStatus: wf.programHeadStatus,
          deanStatus: wf.deanStatus,
          returnedBy: wf.returnedBy,
          counterNote: wf.counterNote,
          canExport: wf.canExport,
          exportWatermarked: wf.exportWatermarked,
          date_approved: wf.approvedAt,
          approved_at: off.approved_at || wf.approvedAt,
          deadline: lpDeadline.deadline,
          deadlineDate: lpDeadline.deadlineDate,
          learningPlanDeadline: lpDeadline.deadline,
          learningPlanDeadlineDate: lpDeadline.deadlineDate,
          isOverdue: isDeadlineOverdue(lpDeadline.deadline, wf.compositionStatus),
          unresolvedComments: 0,
          totalComments: 0,
        });
      }
    }
    if (activeRole === 'Industry Consultant') {
      // Industry Consultant only sees Approved plans for courses explicitly assigned to them
      const assignedLinks = await db.CourseConsultant.findAll({
        where: { consultant_user_id: req.user.user_id, is_active: true },
      });
      const allowedCourseIds = new Set(assignedLinks.map((l) => Number(l.course_id)));
      enriched = enriched.filter(
        (item) => item.workflowStage === 'approved' && allowedCourseIds.has(Number(item.offering?.course_id))
      );
    } else if (activeRole === 'VPAA' && scope !== 'all' && !includeOfferings) {
      // VPAA only monitors Dean-approved learning plans
      enriched = enriched.filter((item) => item.workflowStage === 'approved');
    } else if (
      ['Program Head', 'Dean', 'Director of Libraries'].includes(activeRole) &&
      (yearFilter || semFilter) &&
      stageFilter !== 'draft' &&
      !includeOfferings
    ) {
      // Unsubmitted drafts belong exclusively in /api/missing-submissions ("Not submitted" tab),
      // never in the approver Pending/Returned/Approved review queue.
      enriched = enriched.filter((item) => item.workflowStage !== 'draft');
    }

    if (yearFilter) {
      enriched = enriched.filter((item) => matchesYearFilter(item.school_year, yearFilter));
    }
    if (semFilter) {
      enriched = enriched.filter((item) => {
        const s = String(item.semester || '').toLowerCase();
        if (semFilter.startsWith('1')) return s.startsWith('1');
        if (semFilter.startsWith('2')) return s.startsWith('2');
        return s.includes(semFilter);
      });
    }

    if (search) {
      enriched = enriched.filter((item) =>
        `${item.course_no} ${item.course_title} ${item.instructor_name} ${item.program_name}`.toLowerCase().includes(search)
      );
    }

    if (statusFilter && statusFilter !== 'all') {
      enriched = enriched.filter((item) => item.overallStatus.toLowerCase() === statusFilter);
    }

    if (stageFilter && stageFilter !== 'all') {
      enriched = enriched.filter((item) => item.workflowStage.toLowerCase() === stageFilter);
    }

    const total = enriched.length;
    const start = (page - 1) * limit;
    const paged = enriched.slice(start, start + limit);

    return res.json({
      count: total,
      total,
      page,
      limit,
      perPage: limit,
      data: paged,
      rows: paged,
      assignments: paged,
    });
  } catch (err) {
    return next(err);
  }
};

exports.getWaitingOnMe = async (req, res, next) => {
  try {
    const role = req.user.activeRole;
    const rows = await db.CourseOfferingAssignment.findAll({
      where: { pc_offering_id: { [Op.ne]: null } },
      include: [
        {
          model: db.ProgramCourseOffering,
          as: 'offering',
          required: true,
          include: [
            { model: db.Course, as: 'course' },
            { model: db.Program, as: 'program' },
            { model: db.Department, as: 'department' },
          ],
        },
        { model: db.AssignmentWorkflowLog, as: 'logs', required: false },
        { model: db.Comment, as: 'comments', required: false },
      ],
      order: [['co_assign_id', 'DESC']],
    });

    let allowedConsultantCourseIds = null;
    let signedConsultantOfferingIds = null;
    let activePeriod = null;
    if (role === 'Industry Consultant') {
      const [assignedLinks, signoffs, currentPeriod] = await Promise.all([
        db.CourseConsultant.findAll({
          where: { consultant_user_id: req.user.user_id, is_active: true },
        }),
        db.ConsultantSignoff.findAll({
          where: { consultant_user_id: req.user.user_id },
        }),
        db.AcademicPeriod.findOne({
          where: { is_active: true },
          order: [['sort_order', 'DESC'], ['academic_period_id', 'DESC']],
        }),
      ]);
      allowedConsultantCourseIds = new Set(assignedLinks.map((l) => Number(l.course_id)));
      signedConsultantOfferingIds = new Set(signoffs.map((s) => Number(s.offering_id)));
      activePeriod = currentPeriod;
    }

    // A Program Head is waited on only for the programs they head, a Dean for their department (utils/reviewScope.js).
    const scope = await reviewScope(req.user);
    const seen = new Set();
    const items = [];
    for (const a of rows) {
      if (seen.has(a.pc_offering_id)) continue;
      if (!inScope(scope, a.offering)) continue;
      seen.add(a.pc_offering_id);
      const item = await buildEnrichedAssignment(a);

      let waiting = false;
      if (role === 'Director of Libraries') {
        waiting = item.workflowStage === 'parallel_review' && item.libraryStatus === 'Pending';
      } else if (role === 'Program Head') {
        waiting =
          (item.workflowStage === 'parallel_review' && item.programHeadStatus === 'Pending') ||
          item.workflowStage === 'with_program_head';
      } else if (role === 'Dean') {
        waiting = item.workflowStage === 'dean_review';
      } else if (role === 'Instructor') {
        const isOwner =
          Number(a.stakeholder_id) === Number(req.user.user_id) ||
          (req.user.facultyId && Number(a.faculty_id) === Number(req.user.facultyId));
        waiting = isOwner && (item.workflowStage === 'returned' || item.workflowStage === 'draft');
      } else if (role === 'Industry Consultant') {
        const inActivePeriod = !activePeriod || Number(item.offering?.academic_period_id) === Number(activePeriod.academic_period_id);
        waiting =
          item.workflowStage === 'approved' &&
          inActivePeriod &&
          allowedConsultantCourseIds.has(Number(item.offering?.course_id)) &&
          !signedConsultantOfferingIds.has(Number(item.pc_offering_id));
      } else if (role === 'VPAA') {
        // VPAA monitors approved plans and does not perform approval actions
        waiting = false;
      }

      if (waiting) items.push(item);
    }

    return res.json({ count: items.length, items });
  } catch (err) {
    return next(err);
  }
};

exports.getOfferingWorkflow = async (req, res, next) => {
  try {
    const pcId = Number(req.params.pcId);
    const offering = await db.ProgramCourseOffering.findByPk(pcId, {
      include: [
        { model: db.Course, as: 'course' },
        { model: db.Program, as: 'program' },
        { model: db.Department, as: 'department' },
      ],
    });
    if (!offering) return res.status(404).json({ error: 'Offering not found.' });

    const assignment = await db.CourseOfferingAssignment.findOne({
      where: { pc_offering_id: pcId },
      include: [
        { model: db.AssignmentWorkflowLog, as: 'logs' },
        { model: db.Comment, as: 'comments', include: [{ model: db.CommentTarget, as: 'targets' }] },
      ],
      order: [['co_assign_id', 'DESC']],
    });

    const wf = computeWorkflowState(assignment?.logs || [], offering);
    const signoffs = await db.ConsultantSignoff.findAll({ where: { offering_id: pcId } });

    // own_plan: the signed-in reviewer is this plan's instructor ("You are reviewing your own plan").
    const ownPlan = Boolean(assignment) && (Number(assignment.stakeholder_id) === Number(req.user.user_id)
      || Boolean(req.user.facultyId && Number(assignment.faculty_id) === Number(req.user.facultyId)));
    return res.json({
      offering,
      assignment,
      own_plan: ownPlan,
      workflow: wf,
      logs: (assignment?.logs || []).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)),
      comments: assignment?.comments || [],
      consultantSignoffs: signoffs,
    });
  } catch (err) {
    return next(err);
  }
};

// GET /api/assignments/:pcId/submit-check — what the instructor sees before confirming a submit:
// { blockers: [...], late, daysLate, dueDate }. The submit routes refuse on the same rules.
// GET /api/plan-changes/:pcId — what changed since the plan was returned (the Director sees the references only).
exports.getPlanChanges = async (req, res, next) => {
  try {
    const pcId = Number(req.params.pcId);
    const assignment = await db.CourseOfferingAssignment.findOne({ where: { pc_offering_id: pcId }, attributes: ['co_assign_id'], order: [['co_assign_id', 'DESC']], raw: true });
    if (!assignment) return res.json({ since: null, changes: [] });
    return res.json(await planChanges({
      offeringId: pcId, coAssignId: assignment.co_assign_id, userId: req.user.user_id,
      onlyReferences: req.user.activeRole === 'Director of Libraries',
    }));
  } catch (err) {
    return next(err);
  }
};

exports.getSubmitCheck = async (req, res, next) => {
  try {
    const pcId = Number(req.params.pcId);
    const [blockers, late] = await Promise.all([planSubmissionBlockers(pcId), lateSubmission(pcId)]);
    return res.json({ blockers, ...late });
  } catch (err) {
    return next(err);
  }
};

exports.getPlanChecks = async (req, res, next) => {
  try {
    const pcId = Number(req.params.pcId);
    const offering = await db.ProgramCourseOffering.findByPk(pcId, {
      include: [
        { model: db.Course, as: 'course' },
        {
          model: db.CourseOutcome,
          as: 'courseOutcomes',
          include: [
            { model: db.IntendedLearningOutcome, as: 'ilos' },
            { model: db.ProgramOutcomeAlignment, as: 'poAlignments' },
            {
              model: db.Week,
              as: 'weeks',
              include: [
                { model: db.Subtopic, as: 'subtopics' },
                { model: db.TeachingAndLearningActivity, as: 'tlas' },
                { model: db.WeeklyReference, as: 'weeklyReferences', include: [{ model: db.Reference, as: 'reference' }] },
              ],
            },
          ],
        },
      ],
    });
    if (!offering) return res.status(404).json({ error: 'Offering not found.' });

    const cos = offering.courseOutcomes || [];
    const weeks = cos.flatMap((c) => c.weeks || []);
    const ilos = cos.flatMap((c) => c.ilos || []);
    const alignments = cos.flatMap((c) => c.poAlignments || []);

    const weeksWithTopics = weeks.filter((w) => (w.subtopics || []).length > 0).length;
    const weeksWithTlas = weeks.filter((w) => (w.tlas || []).length > 0).length;
    const weeksWithRefs = weeks.filter((w) => (w.weeklyReferences || []).length > 0).length;

    const totals = { prelim: 0, midterm: 0, semi: 0, final: 0 };
    for (const ilo of ilos) {
      totals.prelim += Number(ilo.prelim_weight || 0);
      totals.midterm += Number(ilo.midterm_weight || 0);
      totals.semi += Number(ilo.semi_weight || 0);
      totals.final += Number(ilo.final_weight || 0);
    }

    const currentYear = new Date().getFullYear();
    const catalogSettings = await db.CatalogSetting.findByPk(1);
    const recencyLimit = catalogSettings?.recency_years || 5;
    const deprecatedRefs = [];
    const seenRefIds = new Set();
    for (const w of weeks) {
      for (const wr of (w.weeklyReferences || [])) {
        const ref = wr.reference;
        if (!ref || seenRefIds.has(ref.reference_id)) continue;
        seenRefIds.add(ref.reference_id);
        if (ref.type === 'Textbook' && ref.publication_year) {
          const yr = new Date(ref.publication_year).getFullYear();
          if (currentYear - yr > recencyLimit) {
            deprecatedRefs.push({ reference_id: ref.reference_id, title: ref.title, year: yr });
          }
        }
      }
    }

    const assignment = await db.CourseOfferingAssignment.findOne({ where: { pc_offering_id: pcId }, order: [['co_assign_id', 'DESC']] });
    const unresolvedComments = assignment
      ? await db.Comment.count({
          where: {
            co_assign_id: assignment.co_assign_id,
            resolved_status: false,
            commenter_role: { [Op.ne]: 'INDUSTRY_CONSULTANT' },
          },
        })
      : 0;

    const checks = [
      { key: 'course_details', label: 'Course Details & Description', pass: Boolean(offering.course && offering.course_description) },
      { key: 'co_po', label: 'CO–PO Alignment Matrix', pass: alignments.length > 0 },
      { key: 'coaep_weights', label: 'Grading Criteria Weights (100% per term)', pass: totals.prelim === 100 && totals.midterm === 100 && totals.semi === 100 && totals.final === 100, details: totals },
      { key: 'weekly_topics', label: `Weekly Topics Mapped (${weeksWithTopics}/${weeks.length})`, pass: weeks.length > 0 && weeksWithTopics === weeks.length },
      { key: 'weekly_tlas', label: `Weekly TLAs Mapped (${weeksWithTlas}/${weeks.length})`, pass: weeks.length > 0 && weeksWithTlas === weeks.length },
      { key: 'weekly_refs', label: `Weekly References Mapped (${weeksWithRefs}/${weeks.length})`, pass: weeks.length > 0 && weeksWithRefs === weeks.length },
      { key: 'comments_resolved', label: `Unresolved Reviewer Comments (${unresolvedComments})`, pass: unresolvedComments === 0 },
    ];

    return res.json({
      pc_offering_id: pcId,
      ready: checks.every((c) => c.pass),
      checks,
      gradingTotals: totals,
      deprecatedReferences: deprecatedRefs,
      unresolvedComments,
    });
  } catch (err) {
    return next(err);
  }
};

// The accreditation review record of a plan (client: utils/reviewRecordHtml.js): the course, its status, the final
// approvers with their signatures, every workflow action and every reviewer comment, in the shape the record reads:
//   { course: { code, title, revisionNumber, term }, status: { state, approved, approvedAt }, generatedAt,
//     approvers: [{ roleLabel, accepted, name, date, signature }], actions: [{ date, action, name, roleLabel, note, inChain }],
//     comments: [{ date, reviewerName, roleLabel, section, message, resolved, resolvedDate, documentationOnly }] }
// After the Dean's approval the workflow log is frozen (ReviewRecordSnapshot) and read from there; the course,
// comments and signatures come from the database. `frozen` and `snapshot` are kept for older readers.
const RR_ROLE = { INSTRUCTOR: 'Instructor', LIBRARY_DIRECTOR: 'Director of Libraries', PROGRAM_HEAD: 'Program Head', DEAN: 'Dean', INDUSTRY_CONSULTANT: 'Industry Consultant', VPAA: 'VPAA' };
const RR_ACTION = { ASSIGNED: 'Assigned', SUBMITTED: 'Submitted', ACCEPTED: 'Approved', RETURNED: 'Returned to the instructor', FORWARDED: 'Forwarded to the instructor', COUNTERED: 'Sent back to the Dean', SUGGEST: 'Suggestion' };
const RR_SECTION = { references: 'References', topics: 'Topics', tlas: 'Teaching & Learning Activities', tla: 'Teaching & Learning Activities' };
const RR_CHAIN = ['LIBRARY_DIRECTOR', 'PROGRAM_HEAD', 'DEAN'];

exports.getReviewRecord = async (req, res, next) => {
  try {
    const pcId = Number(req.params.pcId);
    const offering = await db.ProgramCourseOffering.findByPk(pcId, { include: [{ model: db.Course, as: 'course' }] });
    if (!offering) return res.status(404).json({ error: 'Offering not found.' });
    const snap = await db.ReviewRecordSnapshot.findByPk(pcId);
    const frozen = snap ? JSON.parse(snap.payload) : null;
    const assignment = await db.CourseOfferingAssignment.findOne({
      where: { pc_offering_id: pcId },
      include: [{ model: db.AssignmentWorkflowLog, as: 'logs' }, { model: db.Comment, as: 'comments' }],
      order: [['co_assign_id', 'DESC']],
    });
    const plain = (x) => (x && x.toJSON ? x.toJSON() : x);
    const logs = sortLogsChronologically((frozen?.logs?.length ? frozen.logs : (assignment?.logs || [])).map(plain));
    const wf = computeWorkflowState(logs, offering);
    const approved = wf.stage === 'approved';

    // The approvers of the latest round (after the last submission): their acceptance and signature.
    let lastSubmit = -1;
    logs.forEach((l, i) => { if (normalizeAction(l.action_type) === 'SUBMITTED') lastSubmit = i; });
    const { signatureDataUrl } = require('../auth/profileController');
    const approvers = [];
    for (const role of RR_CHAIN) {
      const accepted = logs.filter((l, i) => i > lastSubmit && String(l.actor_role).toUpperCase() === role && normalizeAction(l.action_type) === 'ACCEPTED').pop();
      const user = accepted?.actor_user_id ? await db.User.findByPk(accepted.actor_user_id) : null;
      approvers.push({
        roleLabel: RR_ROLE[role], accepted: Boolean(accepted), name: accepted?.actor_name || user?.name || null,
        date: accepted?.createdAt || null, signature: user ? await signatureDataUrl(user) : null,
      });
    }

    const term = [offering.semester, offering.school_year].filter(Boolean).join(' ');
    return res.json({
      frozen: Boolean(frozen),
      snapshot: frozen || { offering, workflow: wf, logs, comments: assignment?.comments || [] },
      savedAt: snap?.createdAt || null,
      generatedAt: new Date().toISOString(),
      course: {
        code: offering.course?.course_no || null,
        title: offering.course?.course_title || null,
        revisionNumber: offering.revision_number > 0 ? offering.revision_number : null,
        term: term || null,
      },
      status: {
        state: wf.overallStatus || (approved ? 'Approved' : 'In review'),
        approved,
        approvedAt: approved ? (offering.approved_at || frozen?.approved_at || null) : null,
      },
      approvers,
      actions: logs.map((l) => {
        const role = String(l.actor_role || '').toUpperCase();
        const action = normalizeAction(l.action_type);
        return { date: l.createdAt, action: RR_ACTION[action] || action, name: l.actor_name || null, roleLabel: RR_ROLE[role] || l.actor_role, note: l.note || null, inChain: role !== 'INDUSTRY_CONSULTANT' };
      }),
      comments: (assignment?.comments || []).map(plain).sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt)).map((c) => {
        const role = String(c.commenter_role || '').toUpperCase();
        return {
          date: c.createdAt, reviewerName: c.commenter_name || null, roleLabel: RR_ROLE[role] || c.commenter_role,
          section: RR_SECTION[String(c.comment_for || '').toLowerCase()] || null, message: c.message,
          resolved: Boolean(c.resolved_status), resolvedDate: c.resolved_date || null, documentationOnly: role === 'INDUSTRY_CONSULTANT',
        };
      }),
    });
  } catch (err) {
    return next(err);
  }
};

// The e-signatures for a plan's export, as PNG data URLs keyed the way the export reads them (instructor,
// director-of-libraries, program-head, dean, industry-consultant). Only the person who performed each step signs,
// and only in the latest round (after the last submission): the instructor who submitted, each approver who
// accepted, the consultant who signed off. A step not done yet has no image, so a draft never carries the Dean's.
exports.getOfferingSignatures = async (req, res, next) => {
  try {
    const pcId = Number(req.params.pcId);
    const offering = await db.ProgramCourseOffering.findByPk(pcId);
    if (!offering) return res.status(404).json({ error: 'Offering not found.' });
    const assignment = await db.CourseOfferingAssignment.findOne({ where: { pc_offering_id: pcId }, order: [['co_assign_id', 'DESC']] });
    const logs = assignment
      ? await db.AssignmentWorkflowLog.findAll({ where: { co_assign_id: assignment.co_assign_id }, order: [['log_id', 'ASC']], raw: true })
      : [];
    const action = (l) => String(l.action_type || '').toUpperCase();
    const lastSubmit = logs.map(action).lastIndexOf('SUBMITTED');
    const round = lastSubmit >= 0 ? logs.slice(lastSubmit) : [];
    const ROLE_KEYS = { LIBRARY_DIRECTOR: 'director-of-libraries', PROGRAM_HEAD: 'program-head', DEAN: 'dean' };
    const signers = {};
    if (lastSubmit >= 0) signers.instructor = logs[lastSubmit];
    for (const l of round) {
      const key = ROLE_KEYS[String(l.actor_role || '').toUpperCase()];
      if (key && action(l) === 'ACCEPTED') signers[key] = l;
      if (key && action(l) === 'RETURNED') delete signers[key];
    }
    const latestSignoff = await db.ConsultantSignoff.findOne({ where: { offering_id: pcId }, order: [['signed_at', 'DESC']] });

    const ids = [...Object.values(signers).map((l) => l.actor_user_id), latestSignoff?.consultant_user_id].filter(Boolean).map(Number);
    const users = ids.length ? await db.User.findAll({ where: { user_id: ids } }) : [];
    const byId = new Map(users.map((u) => [Number(u.user_id), u]));
    const { signatureDataUrl } = require('../auth/profileController');

    const signatures = {};
    const people = {};
    for (const [key, log] of Object.entries(signers)) {
      const user = byId.get(Number(log.actor_user_id));
      people[key] = { user_id: log.actor_user_id, name: user?.name || log.actor_name || null, signedAt: log.createdAt, hasSignature: Boolean(user?.signature_path) };
      const image = await signatureDataUrl(user);
      if (image) signatures[key] = image;
    }
    const consultantUser = latestSignoff ? byId.get(Number(latestSignoff.consultant_user_id)) : null;
    if (consultantUser) {
      const image = await signatureDataUrl(consultantUser);
      if (image) signatures['industry-consultant'] = image;
    }

    return res.json({
      signatures,
      signers: people,
      consultant: latestSignoff ? {
        user_id: latestSignoff.consultant_user_id,
        name: latestSignoff.consultant_name || consultantUser?.name || 'Industry Consultant',
        signedAt: latestSignoff.signed_at,
        hasSignature: Boolean(consultantUser?.signature_path),
      } : null,
    });
  } catch (err) {
    return next(err);
  }
};

exports.performWorkflowAction = async (req, res, next) => {
  try {
    let pcOfferingId = Number(
      req.body?.pc_offering_id ||
      req.body?.offering_id ||
      req.body?.pcId ||
      req.params?.pcId ||
      0
    );
    const courseCode = String(req.body?.code || req.body?.course_code || req.body?.courseCode || '').trim();
    const rawAction = req.body?.action_type || req.body?.action;
    const note = req.body?.note ? String(req.body.note).trim() : null;

    if (!pcOfferingId && courseCode) {
      const course = await db.Course.findOne({ where: { course_no: courseCode } });
      if (course) {
        const latestOff = await db.ProgramCourseOffering.findOne({
          where: { course_id: course.course_id },
          order: [['pc_offering_id', 'DESC']],
        });
        if (latestOff) pcOfferingId = Number(latestOff.pc_offering_id);
      }
    }

    if (!pcOfferingId || !rawAction) {
      return res.status(400).json({ error: 'pc_offering_id and action_type are required.' });
    }

    const offering = await db.ProgramCourseOffering.findByPk(pcOfferingId, {
      include: [{ model: db.Course, as: 'course' }],
    });
    if (!offering) return res.status(404).json({ error: 'Learning plan offering not found.' });

    // Past terms are read-only: plans there can be opened and downloaded, not acted on.
    const pastTerm = await pastTermProblem(offering.academic_period_id);
    if (pastTerm) return res.status(403).json(pastTerm);
    if (req.user?.activeRole === 'Dean' && Number(offering.dept_id) !== Number(req.user.departmentId)) {
      return res.status(403).json({ error: 'This learning plan belongs to another department.' });
    }
    // A Program Head acts only on the plans of the programs they head (utils/reviewScope.js).
    if (req.user?.activeRole === 'Program Head' && !inScope(await reviewScope(req.user), offering)) {
      return res.status(403).json({ error: 'This learning plan belongs to another program.' });
    }

    const assignment = await db.CourseOfferingAssignment.findOne({
      where: { pc_offering_id: pcOfferingId },
      include: [{ model: db.AssignmentWorkflowLog, as: 'logs' }],
      order: [['co_assign_id', 'DESC']],
    });
    if (!assignment) return res.status(404).json({ error: 'Course offering assignment not found.' });

    const currentWf = computeWorkflowState(assignment.logs || [], offering);
    const check = validateWorkflowTransition({
      stage: currentWf.stage,
      actorWorkflowRole: req.user.workflowRole,
      actionType: rawAction,
      note,
    });

    if (!check.ok) {
      return res.status(400).json({ error: check.error, currentStage: currentWf.stage });
    }

    const actionType = check.normalizedAction;
    const actorWorkflowRole = req.user.workflowRole;

    // An instructor submits only a plan assigned to them.
    if (actorWorkflowRole === 'INSTRUCTOR') {
      const own = Number(assignment.stakeholder_id) === Number(req.user.user_id)
        || (req.user.facultyId && Number(assignment.faculty_id) === Number(req.user.facultyId));
      if (!own) return res.status(403).json({ error: 'This learning plan is not assigned to you.' });
    }
    // One person can be Dean + Program Head + Instructor. A Program Head reviewing their own plan is not
    // blocked (Dean's consultation): the action goes ahead and the history says it was their own plan.
    // (On submit, their own Program Head step is still passed automatically, as before: utils/reviewScope.js.)
    const ownPlan = Number(assignment.stakeholder_id) === Number(req.user.user_id)
      || Boolean(req.user.facultyId && Number(assignment.faculty_id) === Number(req.user.facultyId));
    const selfReview = ['PROGRAM_HEAD', 'DEAN'].includes(actorWorkflowRole) && ownPlan && actionType !== 'SUBMITTED';
    const sorted = sortLogsChronologically(assignment.logs || []);
    // One approval per reviewer per review round: the round starts at the latest submission, by log order (timestamps
    // are whole seconds, so an old approval can carry the same time as the resubmission).
    let roundStart = -1;
    sorted.forEach((l, i) => { if (normalizeAction(l.action_type) === 'SUBMITTED') roundStart = i; });
    if (actionType === 'ACCEPTED' && sorted.some((l, i) => i > roundStart && String(l.actor_role).toUpperCase() === actorWorkflowRole
      && normalizeAction(l.action_type) === 'ACCEPTED')) {
      return res.status(409).json({ error: 'You have already approved this learning plan.' });
    }
    // A return says what to change: the reviewer needs an open comment of their own on the plan (as v2 required).
    if (actionType === 'RETURNED' && ['LIBRARY_DIRECTOR', 'PROGRAM_HEAD', 'DEAN'].includes(actorWorkflowRole)) {
      const open = await db.Comment.count({ where: { co_assign_id: assignment.co_assign_id, resolved_status: false, commenter_role: actorWorkflowRole } });
      if (!open) return res.status(400).json({ error: 'Add at least one comment saying what to change before returning the plan.' });
    }

    // Prevent Instructor from resubmitting while actionable reviewer comments remain unresolved
    if (actorWorkflowRole === 'INSTRUCTOR' && actionType === 'SUBMITTED') {
      const unresolvedCount = await db.Comment.count({
        where: {
          co_assign_id: assignment.co_assign_id,
          resolved_status: false,
          commenter_role: { [Op.ne]: 'INDUSTRY_CONSULTANT' },
        },
      });
      if (unresolvedCount > 0) {
        return res.status(400).json({
          error: `Cannot submit yet. There are still ${unresolvedCount} unresolved review comment(s) to address.`,
        });
      }
    }
    // The same plan checks as POST /submit-learning-plan (utils/planSubmission.js).
    let submittedNote = note;
    if (actorWorkflowRole === 'INSTRUCTOR' && actionType === 'SUBMITTED') {
      const submission = await checkSubmission(offering.pc_offering_id, req.body?.late_reason);
      if (submission.refusal) return res.status(400).json(submission.refusal);
      if (submission.late.late) {
        submittedNote = `Submitted late (${submission.late.daysLate} day${submission.late.daysLate === 1 ? '' : 's'} after ${submission.late.dueDate}): ${submission.note}`;
      }
    }

    let selfReviewed = null;
    const result = await db.sequelize.transaction(async (t) => {
      const log = await db.AssignmentWorkflowLog.create({
        co_assign_id: assignment.co_assign_id,
        stakeholder_id: String(req.user.user_id),
        actor_user_id: req.user.user_id,
        actor_name: req.user.name,
        actor_role: actorWorkflowRole,
        action_type: actionType,
        note: selfReview ? ['Reviewed their own plan.', submittedNote].filter(Boolean).join(' ') : submittedNote,
        is_viewed: false,
      }, { transaction: t });

      if (actorWorkflowRole === 'INSTRUCTOR' && actionType === 'SUBMITTED') {
        const now = new Date();
        await assignment.update({ date_submitted: now, date_updated: now }, { transaction: t });
      }

      const updatedLogs = [...(assignment.logs || []), log];

      // The Program Head of this program wrote it: their step is passed (utils/reviewScope.js passOwnReview).
      if (actorWorkflowRole === 'INSTRUCTOR' && actionType === 'SUBMITTED') {
        selfReviewed = await passOwnReview(assignment, offering, req.user, t);
        if (selfReviewed) updatedLogs.push(selfReviewed);
      }
      const nextWf = computeWorkflowState(updatedLogs, offering);

      let revisionEvaluation = null;

      // Dean Final Approval -> stamp approved_at, evaluate deferred revision increment, snapshot ReviewRecord, close open comments!
      if (actorWorkflowRole === 'DEAN' && actionType === 'ACCEPTED') {
        const now = new Date();
        await offering.update({ approved_at: now }, { transaction: t });
        await assignment.update({ date_updated: now }, { transaction: t });

        // Auto-resolve any lingering review comments upon final Dean approval
        await db.Comment.update(
          { resolved_status: true, resolved_date: now },
          {
            where: {
              co_assign_id: assignment.co_assign_id,
              resolved_status: false,
              commenter_role: { [Op.ne]: 'INDUSTRY_CONSULTANT' },
            },
            transaction: t,
          }
        );

        revisionEvaluation = await evaluateAndIncrementRevisionOnApproval(offering.pc_offering_id, t);

        const refreshedOffering = await db.ProgramCourseOffering.findByPk(offering.pc_offering_id, { transaction: t });
        await db.ReviewRecordSnapshot.upsert({
          offering_id: offering.pc_offering_id,
          payload: JSON.stringify({
            approved_at: now.toISOString(),
            approved_by: req.user.name,
            revision_number: refreshedOffering.revision_number,
            logs: updatedLogs.map((l) => l.toJSON ? l.toJSON() : l),
          }),
        }, { transaction: t });
      }

      // Return to Instructor -> copy the plan as it was, so the approvers see what changed when it comes back
      // (utils/planChanges.js, GET /plan-changes/:pcId).
      if (
        (actionType === 'RETURNED' && (actorWorkflowRole === 'LIBRARY_DIRECTOR' || actorWorkflowRole === 'PROGRAM_HEAD')) ||
        (actionType === 'FORWARDED' && actorWorkflowRole === 'PROGRAM_HEAD')
      ) {
        await snapshotOnReturn(offering.pc_offering_id, assignment.co_assign_id, t);
      }

      return { log, nextWf, revisionEvaluation };
    });

    // Fire cross-module notifications outside transaction
    const courseLabel = `${offering.course?.course_no || assignment.course_code || ''} — ${offering.course?.course_title || assignment.course_name || ''}`;
    if (actorWorkflowRole === 'INSTRUCTOR' && actionType === 'SUBMITTED') {
      // not the Program Head who wrote it: their step is already passed, nothing waits on them
      if (!selfReviewed) await notifyResponsible('Program Head', offering, {
        type: 'submitted',
        title: `Learning Plan Submitted: ${offering.course?.course_no || ''}`,
        message: `${req.user.name} submitted ${courseLabel} for review.`,
        link: `/submissions/review/${offering.pc_offering_id}`,
        offeringId: offering.pc_offering_id,
        actorRole: 'INSTRUCTOR',
        sentByAccountId: req.user.user_id,
      });
      await notifyUsersByRole('Director of Libraries', {
        type: 'submitted',
        title: `Learning Plan Submitted: ${offering.course?.course_no || ''}`,
        message: `${req.user.name} submitted ${courseLabel} for reference review.`,
        link: `/submissions/review/${offering.pc_offering_id}`,
        offeringId: offering.pc_offering_id,
        actorRole: 'INSTRUCTOR',
        sentByAccountId: req.user.user_id,
      });
    } else if (actorWorkflowRole === 'DEAN' && actionType === 'ACCEPTED') {
      if (assignment.stakeholder_id) {
        await createNotification({
          recipientUserId: assignment.stakeholder_id,
          type: 'approved',
          title: `Learning Plan Approved: ${offering.course?.course_no || ''}`,
          message: `Dean ${req.user.name} granted final approval for ${courseLabel}.`,
          link: `/courses/${offering.pc_offering_id}/${result.revisionEvaluation?.revision_number || offering.revision_number}/approved`,
          offeringId: offering.pc_offering_id,
          actorRole: 'DEAN',
          sentByAccountId: req.user.user_id,
        });
      }
      await notifyUsersByRole('VPAA', {
        type: 'approved',
        title: `Approved Learning Plan: ${offering.course?.course_no || ''}`,
        message: `${courseLabel} has been approved by Dean ${req.user.name} and is ready for institutional archive.`,
        link: `/submissions/review/${offering.pc_offering_id}`,
        offeringId: offering.pc_offering_id,
        actorRole: 'DEAN',
        sentByAccountId: req.user.user_id,
      });
      // The course's own industry consultants (and only them) are told the plan is ready for their review.
      const consultants = await db.CourseConsultant.findAll({ where: { course_id: offering.course_id, is_active: true }, attributes: ['consultant_user_id'], raw: true });
      for (const { consultant_user_id: consultantId } of consultants) {
        await createNotification({
          recipientUserId: consultantId,
          recipientRole: 'Industry Consultant',
          type: 'approved',
          title: `Ready for your review: ${offering.course?.course_no || ''}`,
          message: `${courseLabel} was approved by the Dean. You can add suggestions and sign it as reviewed.`,
          link: `/submissions/review/${offering.pc_offering_id}`,
          offeringId: offering.pc_offering_id,
          actorRole: 'DEAN',
          sentByAccountId: req.user.user_id,
        });
      }
    } else if (result.nextWf.stage === 'dean_review') {
      const isCountered = actorWorkflowRole === 'PROGRAM_HEAD' && actionType === 'COUNTERED';
      await notifyResponsible('Dean', offering, {
        type: 'dean_review',
        title: isCountered
          ? `Program Head Sent Back Plan: ${offering.course?.course_no || ''}`
          : `Ready for Final Dean Approval: ${offering.course?.course_no || ''}`,
        message: isCountered
          ? `${req.user.name} sent ${courseLabel} back for your reconsideration.${note ? ` Note: ${note}` : ''}`
          : `Both Director of Libraries and Program Head approved ${courseLabel}. Ready for your final review.`,
        link: `/submissions/review/${offering.pc_offering_id}`,
        offeringId: offering.pc_offering_id,
        actorRole: actorWorkflowRole,
        sentByAccountId: req.user.user_id,
      });
    } else if (result.nextWf.stage === 'with_program_head') {
      await notifyResponsible('Program Head', offering, {
        type: 'dean_returned',
        title: `Dean Returned Learning Plan: ${offering.course?.course_no || ''}`,
        message: `Dean ${req.user.name} returned ${courseLabel} to you for triage.${note ? ` Note: ${note}` : ''}`,
        link: `/submissions/review/${offering.pc_offering_id}`,
        offeringId: offering.pc_offering_id,
        actorRole: 'DEAN',
        sentByAccountId: req.user.user_id,
      });
    } else if (result.nextWf.stage === 'returned' && assignment.stakeholder_id) {
      const returnedComments = await db.Comment.findAll({
        where: {
          co_assign_id: assignment.co_assign_id,
          resolved_status: false,
          commenter_role: { [Op.ne]: 'INDUSTRY_CONSULTANT' },
          week_id: { [Op.ne]: null },
        },
        order: [['week_id', 'ASC'], ['comment_id', 'ASC']],
      });
      const roleMatch = returnedComments.find((c) => String(c.commenter_role || '').toUpperCase() === actorWorkflowRole);
      const primaryComment = roleMatch || returnedComments[0] || null;
      const tabName = ['topics', 'tlas', 'references'].includes(String(primaryComment?.comment_for || '').toLowerCase())
        ? String(primaryComment.comment_for).toLowerCase()
        : null;
      const returnLink = primaryComment?.week_id
        ? `/topics/form/${primaryComment.week_id}/returned${tabName ? `?tab=${tabName}` : ''}`
        : `/courses/${offering.pc_offering_id}/${offering.revision_number}/returned`;

      await createNotification({
        recipientUserId: assignment.stakeholder_id,
        type: 'returned',
        title: `Learning Plan Returned: ${offering.course?.course_no || ''}`,
        message: `${req.user.name} (${req.user.activeRole}) returned ${courseLabel} for revision.${note ? ` Note: ${note}` : ''}`,
        link: returnLink,
        offeringId: offering.pc_offering_id,
        commentId: primaryComment?.comment_id || null,
        targetType: tabName || null,
        targetId: primaryComment?.week_id || null,
        actorRole: actorWorkflowRole,
        sentByAccountId: req.user.user_id,
      });
    }

    const refreshed = await db.ProgramCourseOffering.findByPk(offering.pc_offering_id);

    return res.json({
      ok: true,
      action_type: actionType,
      workflow: result.nextWf,
      revision_number: refreshed.revision_number,
      approved_at: refreshed.approved_at,
      revisionEvaluation: result.revisionEvaluation,
    });
  } catch (err) {
    return next(err);
  }
};
