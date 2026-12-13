'use strict';

const { Op } = require('sequelize');
const db = require('../../models');
const { headsOfProgram, deanOfDepartment, reviewScope, inScope } = require('../../utils/reviewScope');
const { deriveTosDeadline } = require('../../utils/deadlineHelper');
const { extractBloomTag, getAllowedCognitiveLevels } = require('../../utils/tos/bloomUtils');
const { computeCourseScheduleMeta, resolveEffectiveWeekHours } = require('../../utils/courseScheduleHelper');

const FIXED_ILO_PERCENTAGES = [20, 30, 50];

function normalizeExamPeriod(raw) {
  const s = String(raw || 'Midterm').trim().toLowerCase();
  if (s === 'finals' || s === 'final') return 'Finals';
  return 'Midterm';
}

function getAllowedCoIndices(examPeriod) {
  // Strict user rule: Midterm = CO1..CO2 (indices 0,1), Finals = CO3..CO4 (indices 2,3)
  return normalizeExamPeriod(examPeriod) === 'Finals' ? [2, 3] : [0, 1];
}

function computeLockState(examPeriod, { learningPlanApproved, midtermApproved, isPastTerm }) {
  const period = normalizeExamPeriod(examPeriod);
  if (!learningPlanApproved) {
    return { locked: true, reason: 'Locked: Learning Plan not approved' };
  }
  if (period === 'Finals' && !midtermApproved) {
    return { locked: true, reason: 'Locked: Midterm TOS must be approved first' };
  }
  if (isPastTerm) {
    return { locked: false, readOnlyPastTerm: true };
  }
  return { locked: false };
}

function deriveDeadline(periodRecord, examPeriod, statusRow) {
  return deriveTosDeadline(periodRecord, examPeriod, statusRow).deadline;
}

function parseJsonSafe(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function serializeTosStatus(row, deadlineOrSchedule) {
  if (!row) return null;
  const plain = typeof row.toJSON === 'function' ? row.toJSON() : row;
  const isFinals = String(plain.exam_period || '').toLowerCase() === 'finals';
  const rawFormat = ['written', 'output', 'mixed'].includes(plain.assessment_format)
    ? plain.assessment_format
    : 'written';
  const schedule = (deadlineOrSchedule && typeof deadlineOrSchedule === 'object')
    ? deadlineOrSchedule
    : { deadline: deadlineOrSchedule || null, overdueAt: null, examDate: null, advanceReminderDate: null };
  return {
    id: plain.id,
    pcOfferingId: Number(plain.pc_offering_id),
    examPeriod: plain.exam_period,
    assessmentName: plain.assessment_name || '',
    assessmentFormat: isFinals ? rawFormat : 'written',
    iloModes: parseJsonSafe(plain.ilo_modes_json, null),
    outputSpec: parseJsonSafe(plain.output_spec_json, null),
    status: plain.status || 'draft',
    submittedAt: plain.submitted_at || null,
    returnedAt: plain.returned_at || null,
    approvedAt: plain.approved_at || null,
    returnCount: Number(plain.return_count || 0),
    returnDates: plain.return_dates || '[]',
    submittedByUserId: plain.submitted_by_user_id || null,
    reviewedByUserId: plain.reviewed_by_user_id || null,
    reviewedByRole: plain.reviewed_by_role || null,
    reviewedByName: plain.reviewed_by_name || null,
    nteIssuedAt: plain.nte_issued_at || null,
    nteIssuedByUserId: plain.nte_issued_by_user_id || null,
    nteIssuedByName: plain.nte_issued_by_name || null,
    nteIssuedByRole: plain.nte_issued_by_role || null,
    deadline: schedule.deadline || null,
    overdueAt: schedule.overdueAt || null,
    examDate: schedule.examDate || null,
    advanceReminderDate: schedule.advanceReminderDate || null,
    createdAt: plain.createdAt || null,
    updatedAt: plain.updatedAt || null,
  };
}

async function resolveInstructorInfo(offering, assignment) {
  let instructorUser = assignment?.instructorUser || null;
  let leadFaculty = assignment?.leadFaculty || null;

  if (!instructorUser && assignment?.stakeholder_id) {
    instructorUser = await db.User.findByPk(assignment.stakeholder_id);
  }
  if (!leadFaculty && assignment?.faculty_id) {
    leadFaculty = await db.Faculty.findByPk(assignment.faculty_id);
  }
  if (!instructorUser && leadFaculty?.email) {
    instructorUser = await db.User.findOne({ where: { email: leadFaculty.email } });
  }
  if (!instructorUser && leadFaculty?.faculty_id) {
    instructorUser = await db.User.findOne({ where: { faculty_id: leadFaculty.faculty_id } });
  }

  const instructorUserId = instructorUser?.user_id ? Number(instructorUser.user_id) : (assignment?.stakeholder_id ? Number(assignment.stakeholder_id) : null);
  const instructorName = instructorUser?.name || assignment?.faculty_name || leadFaculty?.name || 'Unassigned';

  // Escalation rule: Instructor who is ALSO a Program Head routes to Dean
  const programHeadIds = await headsOfProgram(offering.program_id);
  const userRoles = Array.isArray(instructorUser?.roles)
    ? instructorUser.roles
    : (instructorUser?.role ? [instructorUser.role] : []);
  const facultyIsPh = String(leadFaculty?.role || '').toLowerCase().includes('program head');
  const instructorIsProgramHead = Boolean(
    (instructorUserId && programHeadIds.includes(instructorUserId))
    || userRoles.includes('Program Head')
    || facultyIsPh
  );

  return {
    instructorUserId,
    instructorName,
    instructorEmail: instructorUser?.email || leadFaculty?.email || null,
    instructorFacultyId: leadFaculty?.faculty_id || assignment?.faculty_id || instructorUser?.faculty_id || null,
    instructorIsProgramHead,
    reviewerRole: instructorIsProgramHead ? 'dean' : 'program-head',
  };
}

async function loadOfferingTosRecord(pcOfferingId, openCommentCountMap = null) {
  const offering = await db.ProgramCourseOffering.findByPk(Number(pcOfferingId), {
    include: [
      { model: db.Course, as: 'Course' },
      { model: db.Program, as: 'Program' },
      { model: db.Department, as: 'Department' },
      { model: db.AcademicPeriod, as: 'period' },
      {
        model: db.CourseOfferingAssignment,
        as: 'assignments',
        include: [
          { model: db.User, as: 'instructorUser', attributes: ['user_id', 'name', 'email', 'role', 'roles', 'faculty_id'] },
          { model: db.Faculty, as: 'leadFaculty', attributes: ['faculty_id', 'name', 'email', 'role'] },
        ],
      },
      { model: db.TosStatus, as: 'tosStatuses' },
    ],
  });

  if (!offering) return null;

  const assignments = offering.assignments || [];
  const activeAssignment = assignments.find((a) => a.status === 'Active') || assignments[0] || null;
  const inst = await resolveInstructorInfo(offering, activeAssignment);

  const statuses = offering.tosStatuses || [];
  const midtermRow = statuses.find((s) => s.exam_period === 'Midterm') || null;
  const finalsRow = statuses.find((s) => s.exam_period === 'Finals') || null;

  const learningPlanApproved = Boolean(offering.approved_at);
  const midtermApproved = Boolean(midtermRow && midtermRow.status === 'approved');
  const periodRecord = offering.period || null;
  const isPastTerm = Boolean(periodRecord && periodRecord.status === 'Closed' && !periodRecord.is_active);

  const midtermSchedule = deriveTosDeadline(periodRecord, 'Midterm', midtermRow);
  const finalsSchedule = deriveTosDeadline(periodRecord, 'Finals', finalsRow);
  const midtermDeadline = midtermSchedule.deadline;
  const finalsDeadline = finalsSchedule.deadline;

  const midtermLock = computeLockState('Midterm', { learningPlanApproved, midtermApproved, isPastTerm });
  const finalsLock = computeLockState('Finals', { learningPlanApproved, midtermApproved, isPastTerm });

  let openMap = openCommentCountMap;
  if (!openMap) {
    const openComments = await db.TosComment.findAll({
      where: { pc_offering_id: offering.pc_offering_id, resolved: false },
      attributes: ['pc_offering_id', 'exam_period'],
      raw: true,
    });
    openMap = {};
    for (const c of openComments) {
      const k = `${c.pc_offering_id}|${c.exam_period}`;
      openMap[k] = (openMap[k] || 0) + 1;
    }
  }

  const course = offering.Course || {};
  const program = offering.Program || {};
  const dept = offering.Department || {};

  // Resolve real Program Head & Dean names for Export / History Log display
  const programHeadName = program.program_head || 'Program Head';
  const deanName = dept.dean || 'Dean';
  const reviewerName = inst.reviewerRole === 'dean' ? deanName : programHeadName;

  const activeAssessmentName = midtermRow?.assessment_name || finalsRow?.assessment_name || 'Midterm Examination';

  return {
    id: Number(offering.pc_offering_id),
    pcOfferingId: Number(offering.pc_offering_id),
    courseId: Number(offering.course_id),
    code: course.course_no || activeAssignment?.course_code || `COURSE-${offering.course_id}`,
    name: course.course_title || activeAssignment?.course_name || 'Untitled Course',
    yearLevel: course.year_lvl || activeAssignment?.year_level || '',
    credit: course.credit || '',
    contactHrs: course.contact_hrs || '',
    programId: Number(offering.program_id),
    programCode: program.code || '',
    programName: program.name || '',
    departmentId: Number(offering.dept_id),
    departmentCode: dept.code || '',
    departmentName: dept.name || '',
    academicPeriodId: offering.academic_period_id ? Number(offering.academic_period_id) : null,
    schoolYear: offering.school_year || periodRecord?.school_year || '',
    semester: offering.semester || periodRecord?.semester || '',
    termLabel: periodRecord?.label || `${offering.semester || ''} ${offering.school_year || ''}`.trim(),
    isPastTerm,
    revisionNumber: Number(offering.revision_number || 1),
    dateAssigned: activeAssignment?.date_assigned || offering.createdAt || null,
    assessmentName: activeAssessmentName,
    instructor: inst.instructorName,
    instructorEmail: inst.instructorEmail || null,
    instructorUserId: inst.instructorUserId,
    instructorFacultyId: inst.instructorFacultyId,
    instructorIsProgramHead: inst.instructorIsProgramHead,
    isUnconfirmedCarryOver: Boolean(activeAssignment && activeAssignment.carried_over && !activeAssignment.carry_confirmed_at),
    reviewerRole: inst.reviewerRole,
    reviewerName,
    programHeadName,
    deanName,
    learningPlanApproved,
    learningPlanApprovedAt: offering.approved_at || null,
    examPeriod: 'Midterm',
    currentSeason: 'Midterm',
    midtermLock,
    finalsLock,
    midtermTos: serializeTosStatus(midtermRow, midtermSchedule),
    finalsTos: serializeTosStatus(finalsRow, finalsSchedule),
    midtermOpenComments: openMap[`${offering.pc_offering_id}|Midterm`] || 0,
    finalsOpenComments: openMap[`${offering.pc_offering_id}|Finals`] || 0,
    midtermDeadline,
    finalsDeadline,
    midtermOverdueAt: midtermSchedule.overdueAt || null,
    finalsOverdueAt: finalsSchedule.overdueAt || null,
    midtermExamDate: midtermSchedule.examDate || null,
    finalsExamDate: finalsSchedule.examDate || null,
    midtermAdvanceReminderDate: midtermSchedule.advanceReminderDate || null,
    finalsAdvanceReminderDate: finalsSchedule.advanceReminderDate || null,
    midtermSchedule,
    finalsSchedule,
    updatedAt: midtermRow?.updatedAt || finalsRow?.updatedAt || offering.updatedAt || null,
    updated_at: midtermRow?.updatedAt || finalsRow?.updatedAt || offering.updatedAt || null,
    _offering: offering,
  };
}

function distributeItems(total, hoursList, percentages) {
  const n = percentages.length;
  if (!total || total <= 0 || n === 0) return Array(n).fill(0);
  const weights = percentages.map((pct, i) => (Number(hoursList[i]) || 0) * (Number(pct) || 0));
  const weightSum = weights.reduce((s, w) => s + w, 0);
  const counts = Array(n).fill(0);

  if (weightSum > 0) {
    let runningSum = 0;
    for (let i = 0; i < n; i++) {
      if (i < n - 1) {
        const allocated = Math.round((weights[i] / weightSum) * total);
        counts[i] = allocated;
        runningSum += allocated;
      } else {
        counts[i] = total - runningSum;
      }
    }
  } else {
    const even = Math.floor(total / n);
    let runningSum = 0;
    for (let i = 0; i < n; i++) {
      if (i < n - 1) {
        counts[i] = even;
        runningSum += even;
      } else {
        counts[i] = total - runningSum;
      }
    }
  }

  if (counts.some((c) => c < 1) && total >= n) {
    for (let i = 0; i < n; i++) {
      if (counts[i] < 1) counts[i] = 1;
    }
    let diff = total - counts.reduce((s, v) => s + v, 0);
    while (diff !== 0) {
      if (diff > 0) {
        counts[n - 1] += 1;
        diff -= 1;
      } else {
        let maxIdx = -1;
        let maxVal = 1;
        for (let i = 0; i < n; i++) {
          if (counts[i] > maxVal) {
            maxVal = counts[i];
            maxIdx = i;
          }
        }
        if (maxIdx >= 0) {
          counts[maxIdx] -= 1;
          diff += 1;
        } else {
          break;
        }
      }
    }
  }
  return counts;
}

function distributeHoursAcrossIlos(totalHours, count) {
  if (count <= 0) return [];
  const rawTotal = Number(totalHours) || 0;
  if (rawTotal <= 0) return Array(count).fill(0);
  const roundedTotal = Math.round(rawTotal);
  if (Math.abs(rawTotal - roundedTotal) < 0.01) {
    const base = Math.floor(roundedTotal / count);
    const rem = roundedTotal - base * count;
    // Match UNC LP distribution convention (e.g., 20 -> [6, 7, 7], 11 -> [3, 4, 4])
    return Array.from({ length: count }, (_, i) => base + (i >= count - rem ? 1 : 0));
  }
  const base = Number((rawTotal / count).toFixed(1));
  const arr = Array(count).fill(base);
  const sumExceptLast = Number((base * (count - 1)).toFixed(1));
  arr[count - 1] = Number((rawTotal - sumExceptLast).toFixed(1));
  return arr;
}

async function buildPeriodOutcomes(pcOfferingId, examPeriod = 'Midterm') {
  const period = normalizeExamPeriod(examPeriod);
  const allowedIndices = getAllowedCoIndices(period);

  const [offering, allCos, outcomeConfigs, iloConfigs] = await Promise.all([
    db.ProgramCourseOffering.findByPk(Number(pcOfferingId), {
      include: [
        {
          model: db.Course,
          as: 'Course',
          attributes: ['course_id', 'course_no', 'course_title', 'credit', 'contact_hrs'],
          required: false,
        },
      ],
    }),
    db.CourseOutcome.findAll({
      where: { pc_offering_id: Number(pcOfferingId) },
      include: [
        {
          model: db.IntendedLearningOutcome,
          as: 'ilos',
          required: false,
        },
        {
          model: db.Week,
          as: 'weeks',
          required: false,
          include: [
            {
              model: db.Subtopic,
              as: 'subtopics',
              where: { is_orientation: false },
              required: false,
              include: [{ model: db.Topic, as: 'topic', attributes: ['topic_id', 'title'] }],
            },
          ],
        },
      ],
      order: [['co_id', 'ASC']],
    }),
    db.TosOutcomeConfig.findAll({
      where: { pc_offering_id: Number(pcOfferingId), exam_period: period },
      raw: true,
    }),
    db.TosIloConfig.findAll({
      where: { pc_offering_id: Number(pcOfferingId), exam_period: period },
      raw: true,
    }),
  ]);

  const scheduleMeta = computeCourseScheduleMeta(offering?.Course || {}, offering);
  const ocMap = new Map(outcomeConfigs.map((r) => [Number(r.co_id), Number(r.total_items || 0)]));
  const icMap = new Map(iloConfigs.map((r) => [Number(r.ilo_id), Number(r.items || 0)]));

  const scopedCos = allCos
    .map((coRow, idx) => ({ coRow, idx }))
    .filter(({ idx }) => allowedIndices.includes(idx));

  return scopedCos.map(({ coRow, idx }) => {
    const coCode = `CO${idx + 1}`;
    const rawDesc = String(coRow.co_description || '').trim();
    const strippedCoPrefix = rawDesc.replace(/^CO\d+\s*[:.-]\s*/i, '').trim() || rawDesc;
    const { bloomLevel: coBloomLevel, cleanDescription: cleanedDesc } = extractBloomTag(
      strippedCoPrefix,
      coRow.bloom_level || null
    );

    // Derive approved LP topics grouped by Topic.title with ordered subtopics
    const topicGroups = new Map();
    const sortedWeeks = [...(coRow.weeks || [])].sort((a, b) => Number(a.week_id) - Number(b.week_id));
    for (const wk of sortedWeeks) {
      const sortedSubs = [...(wk.subtopics || [])].sort((a, b) => (a.sequence_order || 0) - (b.sequence_order || 0));
      for (const sub of sortedSubs) {
        const title = sub.topic?.title || sub.title;
        if (!title) continue;
        if (!topicGroups.has(title)) topicGroups.set(title, new Set());
        if (sub.title && sub.title !== title) topicGroups.get(title).add(sub.title);
      }
    }
    const topicsArr = [...topicGroups.entries()].map(([title, subSet]) => ({
      title,
      subtopics: [...subSet],
    }));

    const allCoIlos = [...(coRow.ilos || [])].sort((a, b) => Number(a.ilo_id) - Number(b.ilo_id));
    const orientationIlo = allCoIlos.find((i) => Boolean(i.is_orientation));
    const sortedIlos = allCoIlos.filter((i) => !i.is_orientation);
    const totalItems = ocMap.has(Number(coRow.co_id)) ? ocMap.get(Number(coRow.co_id)) : 0;
    const pcts = sortedIlos.map((_, i) => FIXED_ILO_PERCENTAGES[i] ?? Math.round(100 / Math.max(1, sortedIlos.length)));

    // Derive authoritative CO allotted hours directly from the approved Learning Plan schedule
    // (matching iloController & courseCoverageController, including Week 1 Orientation deduction on CO1)
    const orientationDeduction = (idx === 0 || orientationIlo)
      ? (scheduleMeta.hasCourseScheduleData
        ? scheduleMeta.orientationHours
        : (orientationIlo ? Number(orientationIlo.hours) : scheduleMeta.orientationHours))
      : 0;
    const effectiveCoHours = sortedWeeks.reduce(
      (s, w, wIdx) => s + resolveEffectiveWeekHours({
        weekHours: w.hours,
        scheduleMeta,
        isOrientation: false,
        isFirstWeekOfCourse: idx === 0 && wIdx === 0 && orientationDeduction > 0,
      }),
      0
    );

    const savedIloHours = sortedIlos.map((iloRow) => (
      iloRow.hours != null && Number(iloRow.hours) > 0 ? Number(iloRow.hours) : 0
    ));
    const allSavedPositive = savedIloHours.length > 0 && savedIloHours.every((h) => h > 0);
    const savedHoursSum = savedIloHours.reduce((s, h) => s + h, 0);

    let hoursList;
    if (allSavedPositive && (effectiveCoHours <= 0 || Math.abs(savedHoursSum - effectiveCoHours) < 0.05)) {
      // Exact per-ILO hours saved in the approved Learning Plan
      hoursList = savedIloHours;
    } else if (effectiveCoHours > 0) {
      // Always align CO total hours with the approved Learning Plan's authoritative allotted hours
      hoursList = distributeHoursAcrossIlos(effectiveCoHours, sortedIlos.length);
    } else {
      hoursList = savedIloHours.map((h) => (h > 0 ? h : 6));
    }
    const fallbackItems = distributeItems(totalItems, hoursList, pcts);

    const ilos = sortedIlos.map((iloRow, i) => {
      const iloIdNum = Number(iloRow.ilo_id);
      const savedItems = icMap.has(iloIdNum) ? icMap.get(iloIdNum) : fallbackItems[i];
      const lpHours = hoursList[i];
      const { bloomLevel, cleanDescription } = extractBloomTag(
        iloRow.description || '',
        iloRow.bloom_level || null
      );
      const allowedCognitiveLevels = getAllowedCognitiveLevels({
        bloomLevel,
        iloNumber: i + 1,
        ied_level: iloRow.ied_level,
      });
      return {
        id: iloIdNum,
        coId: Number(coRow.co_id),
        iloNumber: i + 1,
        description: cleanDescription,
        rawDescription: iloRow.description || '',
        bloomLevel,
        allowedCognitiveLevels,
        hours: lpHours,
        percentage: pcts[i],
        items: savedItems,
      };
    });

    return {
      id: Number(coRow.co_id),
      coId: Number(coRow.co_id),
      pcOfferingId: Number(pcOfferingId),
      co: coCode,
      description: cleanedDesc,
      bloomLevel: coBloomLevel,
      totalItems,
      topics: JSON.stringify(topicsArr),
      topicsList: topicsArr,
      ilos,
    };
  });
}

async function listCoursesForUser(req) {
  const user = req.user;
  const scopeParam = String(req.query.scope || '').toLowerCase();
  const periodIdParam = req.query.academic_period_id ? Number(req.query.academic_period_id) : null;

  const whereOffering = {};
  if (periodIdParam) {
    whereOffering.academic_period_id = periodIdParam;
  }

  const [offerings, openComments] = await Promise.all([
    db.ProgramCourseOffering.findAll({
      where: whereOffering,
      attributes: ['pc_offering_id', 'program_id', 'dept_id', 'academic_period_id'],
      order: [['pc_offering_id', 'ASC']],
    }),
    db.TosComment.findAll({
      where: { resolved: false },
      attributes: ['pc_offering_id', 'exam_period'],
      raw: true,
    }),
  ]);

  const openMap = {};
  for (const c of openComments) {
    const k = `${c.pc_offering_id}|${c.exam_period}`;
    openMap[k] = (openMap[k] || 0) + 1;
  }

  // Filter by role scope — never let a caller escalate above their actual roles
  const userRoles = new Set([
    ...(Array.isArray(user.roles) ? user.roles : []),
    user.activeRole,
  ].filter(Boolean));
  let effectiveScope = scopeParam;
  if (effectiveScope === 'vpaa' && !userRoles.has('VPAA') && !userRoles.has('Superuser')) {
    effectiveScope = '';
  } else if (effectiveScope === 'dean' && !userRoles.has('Dean') && !userRoles.has('Superuser')) {
    effectiveScope = '';
  } else if (effectiveScope === 'program-head' && !userRoles.has('Program Head') && !userRoles.has('Superuser')) {
    effectiveScope = '';
  }
  if (!effectiveScope) {
    if (user.activeRole === 'VPAA') effectiveScope = 'vpaa';
    else if (user.activeRole === 'Program Head') effectiveScope = 'program-head';
    else if (user.activeRole === 'Dean') effectiveScope = 'dean';
    else effectiveScope = 'instructor';
  }

  const revScope = (effectiveScope === 'program-head' || effectiveScope === 'dean')
    ? await reviewScope({
      ...user,
      activeRole: effectiveScope === 'dean' ? 'Dean' : 'Program Head',
    })
    : null;

  const records = [];
  for (const off of offerings) {
    if (revScope && !inScope(revScope, off)) continue;
    const rec = await loadOfferingTosRecord(off.pc_offering_id, openMap);
    if (!rec) continue;

    const isSelfTaught = Boolean(
      (rec.instructorUserId && Number(rec.instructorUserId) === Number(user.user_id))
      || (rec.instructorFacultyId && user.facultyId && Number(rec.instructorFacultyId) === Number(user.facultyId))
    );

    if (effectiveScope === 'vpaa') {
      // VPAA Approved TOS Repository: university-wide approved TOS only (Midterm and/or Finals)
      const hasApprovedMidterm = rec.midtermTos?.status === 'approved';
      const hasApprovedFinals = rec.finalsTos?.status === 'approved';
      if (!hasApprovedMidterm && !hasApprovedFinals) continue;
    } else if (effectiveScope === 'instructor') {
      if (rec.isUnconfirmedCarryOver) continue;
      if (!isSelfTaught) continue;
    } else if (effectiveScope === 'program-head') {
      // Program Head ONLY reviews courses of non-PH instructors AND never their own taught courses
      if (rec.reviewerRole !== 'program-head' || rec.instructorIsProgramHead) continue;
      if (isSelfTaught) continue;
    } else if (effectiveScope === 'dean') {
      // Dean ONLY reviews TOS escalated from instructors who are also Program Heads (never self-taught)
      if (rec.reviewerRole !== 'dean' || !rec.instructorIsProgramHead) continue;
      if (isSelfTaught) continue;
    }

    const { _offering, ...publicRec } = rec;
    records.push(publicRec);
  }

  records.sort((a, b) => String(a.code).localeCompare(String(b.code)));
  return records;
}

async function canUserAccessOfferingTos(user, record) {
  if (!user || !record) return false;
  if (user.activeRole === 'VPAA' || user.activeRole === 'Superuser') return true;
  const isOwner = (
    (record.instructorUserId && Number(record.instructorUserId) === Number(user.user_id))
    || (record.instructorFacultyId && user.facultyId && Number(record.instructorFacultyId) === Number(user.facultyId))
  );
  if (isOwner) return true;
  const scope = await reviewScope(user);
  if (scope && inScope(scope, record._offering)) {
    if (user.activeRole === 'Program Head' && record.reviewerRole === 'program-head') return true;
    if (user.activeRole === 'Dean' && record.reviewerRole === 'dean') return true;
  }
  return false;
}

module.exports = {
  FIXED_ILO_PERCENTAGES,
  distributeItems,
  normalizeExamPeriod,
  getAllowedCoIndices,
  computeLockState,
  deriveDeadline,
  serializeTosStatus,
  loadOfferingTosRecord,
  buildPeriodOutcomes,
  listCoursesForUser,
  canUserAccessOfferingTos,
  headsOfProgram,
  deanOfDepartment,
};
