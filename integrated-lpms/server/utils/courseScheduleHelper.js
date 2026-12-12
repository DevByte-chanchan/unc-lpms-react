'use strict';

/**
 * Authoritative Course Schedule, Weekly Hours & TLA Class Phase Helper.
 *
 * Centralizes all 18-week term hour calculations (with-lab and non-lab offerings),
 * Week 1 Course Orientation vs. CO1 Week 1 split, exam buffer weeks (Midterm Week 9
 * and Final Week 18), and consistent TLA class phase set rules across Composition,
 * Offering Sync, COAEP Sync, and Submissions validation.
 *
 * Examples (fixed 18-week term = 16 instructional weeks + 2 exam weeks):
 *   - With Lab ("2 Hrs Lec, 3 Hrs Lab", 5 hrs/wk):
 *       Total = 90 hrs (36 Lec + 54 Lab)
 *       Exam buffer = 10 hrs (Midterm Week 9: 5 hrs, Final Week 18: 5 hrs)
 *       Net teaching = 80 hrs (16 weeks x 5 hrs)
 *       Week 1 split = 2 hrs Course Orientation + 3 hrs CO1 Week 1
 *       CO1 = 18 hrs (Weeks 1-4), CO2 = 20 hrs (Weeks 5-8),
 *       CO3 = 20 hrs (Weeks 10-13), CO4 = 20 hrs (Weeks 14-17)
 *
 *   - Non-Lab ("3 Hrs Lec, 0 Hrs Lab" or "3 Hrs Lec", 3 hrs/wk):
 *       Total = 54 hrs (54 Lec + 0 Lab)
 *       Exam buffer = 6 hrs (Midterm Week 9: 3 hrs, Final Week 18: 3 hrs)
 *       Net teaching = 48 hrs (16 weeks x 3 hrs)
 *       Week 1 split = 1 hr Course Orientation + 2 hrs CO1 Week 1
 *       CO1 = 11 hrs (Weeks 1-4), CO2 = 12 hrs (Weeks 5-8),
 *       CO3 = 12 hrs (Weeks 10-13), CO4 = 12 hrs (Weeks 14-17)
 */

const TOTAL_SEMESTER_WEEKS = 18;
const EXAM_WEEKS = 2;
const INSTRUCTIONAL_WEEKS = TOTAL_SEMESTER_WEEKS - EXAM_WEEKS; // 16
const WEEKS_PER_CO = 4;
const MIDTERM_EXAM_WEEK = 9;
const FINAL_EXAM_WEEK = 18;

const FLIPPED_PHASES = Object.freeze(['Pre-class', 'In-class', 'Post-class']);
const MODALITY_PHASES = Object.freeze(['Asynchronous', 'Synchronous']);
const ALL_CLASS_PHASES = Object.freeze([...FLIPPED_PHASES, ...MODALITY_PHASES]);

function parseCourseSnapshot(snapshot) {
  if (!snapshot) return null;
  if (typeof snapshot === 'object') return snapshot;
  try {
    return JSON.parse(snapshot);
  } catch {
    return null;
  }
}

function resolveEffectiveCourse(course = {}, offering = null) {
  const plainCourse = course && typeof course.toJSON === 'function'
    ? course.toJSON()
    : (course || {});
  const snap = parseCourseSnapshot(offering?.course_snapshot);
  if (!snap) return plainCourse;
  return {
    ...snap,
    ...plainCourse,
    credit: plainCourse.credit || snap.credit || '',
    contact_hrs: plainCourse.contact_hrs || snap.contact_hrs || '',
  };
}

function roundHours(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function computeCourseScheduleMeta(course = {}, offering = null) {
  const effectiveCourse = resolveEffectiveCourse(course, offering);
  const rawCredit = String(effectiveCourse?.credit || '').trim();
  const rawContactHrs = String(effectiveCourse?.contact_hrs || '').trim();

  // 1. Parse credit string (e.g., "2 LEC, 1 LAB", "3 LEC, 0 LAB", "3 LEC", "(2) LEC, 0 LAB")
  let parsedLecCredits = null;
  let parsedLabCredits = null;
  if (rawCredit) {
    const lecMatch = rawCredit.match(/\(?\s*(\d+(?:\.\d+)?)\s*\)?\s*LEC\b/i);
    const labMatch = rawCredit.match(/\(?\s*(\d+(?:\.\d+)?)\s*\)?\s*LAB\b/i);
    if (lecMatch) parsedLecCredits = parseFloat(lecMatch[1]);
    if (labMatch) parsedLabCredits = parseFloat(labMatch[1]);
  }
  const hasParsedCredit = parsedLecCredits !== null || parsedLabCredits !== null;

  // 2. Parse contact_hrs string (e.g., "2 Hrs Lec, 3 Hrs Lab", "3 Hrs Lec, 0 Hrs Lab", "3 Hrs Lec")
  let parsedLecHrs = null;
  let parsedLabHrs = null;
  if (rawContactHrs) {
    const lecHrsMatch = rawContactHrs.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|hours?)\s*lec\b/i)
      || rawContactHrs.match(/\blec\s*:?\s*(\d+(?:\.\d+)?)/i);
    const labHrsMatch = rawContactHrs.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|hours?)\s*lab\b/i)
      || rawContactHrs.match(/\blab\s*:?\s*(\d+(?:\.\d+)?)/i);
    if (lecHrsMatch) parsedLecHrs = parseFloat(lecHrsMatch[1]);
    if (labHrsMatch) parsedLabHrs = parseFloat(labHrsMatch[1]);

    // Handle plain numeric contact_hrs such as "3 hrs" or "3" when no Lec/Lab labels exist
    if (parsedLecHrs === null && parsedLabHrs === null && !/\blab\b/i.test(rawContactHrs)) {
      const plainHrsMatch = rawContactHrs.match(/^\s*(\d+(?:\.\d+)?)\s*(?:hrs?|hours?)?\s*$/i);
      if (plainHrsMatch) {
        parsedLecHrs = parseFloat(plainHrsMatch[1]);
      }
    }
  }
  const hasParsedContact = parsedLecHrs !== null || parsedLabHrs !== null;
  const hasCourseScheduleData = hasParsedCredit || hasParsedContact;

  // 3. Determine whether the course has a laboratory component
  const combined = `${rawCredit} ${rawContactHrs}`.trim();
  let courseHasLab = true;
  if (hasCourseScheduleData) {
    if (parsedLabHrs !== null) {
      courseHasLab = parsedLabHrs > 0;
    } else if (parsedLabCredits !== null) {
      courseHasLab = parsedLabCredits > 0;
    } else if (!/\blab\b/i.test(combined)) {
      courseHasLab = false;
    } else {
      const numericLabMatches = [...combined.matchAll(/(\d+(?:\.\d+)?)\s*(?:hrs?\s*|hours?\s*)?lab\b/gi)];
      courseHasLab = numericLabMatches.length > 0
        ? numericLabMatches.some((m) => parseFloat(m[1]) > 0)
        : true;
    }
  } else if (combined) {
    if (!/\blab\b/i.test(combined)) {
      courseHasLab = false;
    } else {
      const numericLabMatches = [...combined.matchAll(/(\d+(?:\.\d+)?)\s*(?:hrs?\s*|hours?\s*)?lab\b/gi)];
      if (numericLabMatches.length > 0) {
        courseHasLab = numericLabMatches.some((m) => parseFloat(m[1]) > 0);
      }
    }
  }

  // 4. Resolve lecture and lab credits and weekly contact hours
  let lecCredits = parsedLecCredits ?? 0;
  let labCredits = parsedLabCredits ?? 0;
  if (!hasCourseScheduleData) {
    lecCredits = 2;
    labCredits = 1;
  }

  let lecContactHours = 0;
  let labContactHours = 0;
  if (hasParsedContact) {
    lecContactHours = parsedLecHrs !== null ? parsedLecHrs : (lecCredits > 0 ? lecCredits : 0);
    labContactHours = courseHasLab
      ? (parsedLabHrs !== null ? parsedLabHrs : (labCredits > 0 ? labCredits * 3 : 0))
      : 0;
  } else if (hasParsedCredit) {
    lecContactHours = lecCredits * 1;
    labContactHours = courseHasLab ? labCredits * 3 : 0;
  } else {
    lecContactHours = 2;
    labContactHours = 3;
  }

  lecContactHours = roundHours(lecContactHours);
  labContactHours = courseHasLab ? roundHours(labContactHours) : 0;

  const totalWeeklyHours = roundHours(lecContactHours + labContactHours) || (courseHasLab ? 5 : 3);

  // 5. Compute Week 1 Course Orientation vs. CO1 Week 1 split
  //    - With Lab (e.g. 2 Hrs Lec, 3 Hrs Lab = 5 hrs/wk): Orientation = 2 hrs, CO1 Week 1 = 3 hrs
  //    - Non-Lab (e.g. 3 Hrs Lec = 3 hrs/wk):             Orientation = 1 hr,  CO1 Week 1 = 2 hrs
  let orientationHours;
  if (totalWeeklyHours <= 1) {
    orientationHours = totalWeeklyHours;
  } else if (courseHasLab) {
    if (lecContactHours > 0 && lecContactHours < totalWeeklyHours) {
      orientationHours = lecContactHours;
    } else {
      orientationHours = Math.max(1, Math.min(2, Math.floor(totalWeeklyHours / 2)));
    }
  } else {
    orientationHours = totalWeeklyHours <= 3
      ? 1
      : Math.max(1, Math.min(2, Math.floor(totalWeeklyHours / 2)));
  }
  orientationHours = roundHours(orientationHours);

  const co1Week1Hours = totalWeeklyHours <= 1
    ? totalWeeklyHours
    : roundHours(Math.max(1, totalWeeklyHours - orientationHours));
  const orientationWeeks = roundHours(orientationHours / totalWeeklyHours);

  // 6. Semester totals (fixed 18 weeks = 16 teaching weeks + 2 exam weeks)
  const totalSemesterHours = roundHours(totalWeeklyHours * TOTAL_SEMESTER_WEEKS);
  const examWeekHours = totalWeeklyHours;
  const totalExamHours = roundHours(examWeekHours * EXAM_WEEKS);
  const netTeachingHours = roundHours(totalSemesterHours - totalExamHours);
  const lecSemesterHours = roundHours(lecContactHours * TOTAL_SEMESTER_WEEKS);
  const labSemesterHours = roundHours(labContactHours * TOTAL_SEMESTER_WEEKS);

  return {
    hasCourseScheduleData,
    courseHasLab,
    lecCredits,
    labCredits,
    lecContactHours,
    labContactHours,
    totalWeeklyHours,
    totalSemesterWeeks: TOTAL_SEMESTER_WEEKS,
    examWeeks: EXAM_WEEKS,
    instructionalWeeks: INSTRUCTIONAL_WEEKS,
    examWeekHours,
    totalExamHours,
    totalSemesterHours,
    netTeachingHours,
    lecSemesterHours,
    labSemesterHours,
    orientationHours,
    orientationWeeks,
    co1Week1Hours,
    allowedPhases: ALL_CLASS_PHASES,
  };
}

/**
 * Resolves the effective hours budget for a specific weekly slice.
 * Course contact_hrs/credit is authoritative whenever configured on the course so
 * both newly scaffolded and existing non-lab offerings follow the exact weekly budget.
 */
function resolveEffectiveWeekHours({
  weekHours = null,
  scheduleMeta = null,
  isOrientation = false,
  isFirstWeekOfCourse = false,
} = {}) {
  const meta = scheduleMeta || computeCourseScheduleMeta({});
  const rawWeekHours = meta.hasCourseScheduleData
    ? meta.totalWeeklyHours
    : (Number(weekHours) > 0 ? roundHours(Number(weekHours)) : meta.totalWeeklyHours);

  if (isOrientation) {
    return meta.orientationHours;
  }
  if (isFirstWeekOfCourse) {
    return rawWeekHours <= 1
      ? rawWeekHours
      : roundHours(Math.max(1, rawWeekHours - meta.orientationHours));
  }
  return rawWeekHours;
}

/**
 * Computes default total hours and week-span for a Course Outcome's scaffolded ILO.
 */
function computeDefaultCoHours({ coIndex = 0, weekCount = WEEKS_PER_CO, scheduleMeta = null } = {}) {
  const meta = scheduleMeta || computeCourseScheduleMeta({});
  const rawCoHours = roundHours(weekCount * meta.totalWeeklyHours);
  const effectiveCoHours = coIndex === 0
    ? roundHours(Math.max(1, rawCoHours - meta.orientationHours))
    : rawCoHours;
  const effectiveCoWeeks = roundHours(effectiveCoHours / meta.totalWeeklyHours);
  return {
    rawCoHours,
    effectiveCoHours,
    effectiveCoWeeks,
  };
}

function normalizeClassPhase(val) {
  if (!val) return '';
  const raw = String(val).trim();
  const compact = raw.toLowerCase().replace(/[\s_-]+/g, '');
  if (!compact) return '';
  if (compact.includes('async')) return 'Asynchronous';
  if (compact.includes('sync')) return 'Synchronous';
  if (compact.startsWith('pre')) return 'Pre-class';
  if (compact.startsWith('post')) return 'Post-class';
  if (compact === 'in' || compact === 'inclass' || compact.startsWith('inclass')) return 'In-class';
  return raw;
}

function getPhaseGroupForPhase(phase) {
  const norm = normalizeClassPhase(phase);
  if (FLIPPED_PHASES.includes(norm)) return FLIPPED_PHASES;
  if (MODALITY_PHASES.includes(norm)) return MODALITY_PHASES;
  return null;
}

function resolveActivePhaseGroup(tlas = []) {
  if (!Array.isArray(tlas)) return null;
  for (const tla of tlas) {
    const raw = tla?.class_phase ?? tla?.classPhase ?? tla?.phase ?? '';
    const grp = getPhaseGroupForPhase(raw);
    if (grp) return grp;
  }
  return null;
}

function formatHoursUnit(hours, { capitalize = false } = {}) {
  const isSingular = Number(hours) === 1;
  if (capitalize) return isSingular ? 'Hr' : 'Hrs';
  return isSingular ? 'hr' : 'hrs';
}

module.exports = {
  TOTAL_SEMESTER_WEEKS,
  EXAM_WEEKS,
  INSTRUCTIONAL_WEEKS,
  WEEKS_PER_CO,
  MIDTERM_EXAM_WEEK,
  FINAL_EXAM_WEEK,
  FLIPPED_PHASES,
  MODALITY_PHASES,
  ALL_CLASS_PHASES,
  parseCourseSnapshot,
  resolveEffectiveCourse,
  computeCourseScheduleMeta,
  resolveEffectiveWeekHours,
  computeDefaultCoHours,
  normalizeClassPhase,
  getPhaseGroupForPhase,
  resolveActivePhaseGroup,
  formatHoursUnit,
};
