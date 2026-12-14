import { shortDate } from '../../../../shared/table/DataTable.jsx';
import { isTosOverdue } from '../../../../shared/deadlines.js';
import { BLOOM_ORDER } from '../../../../modules/tos-composition/utils/bloomUtils.js';

export const TOS_STATUS_LABELS = {
  draft: 'Draft',
  pending: 'Pending',
  returned: 'Returned',
  approved: 'Approved',
};

export const TOS_REVIEWER_STATUS_LABELS = {
  pending: 'Pending',
  returned: 'Returned',
  approved: 'Approved',
  draft: 'Not Submitted',
};

export function fmtTosDate(val) {
  if (!val) return '—';
  const s = typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val)
    ? val.slice(0, 10)
    : (() => {
        const d = new Date(val);
        if (Number.isNaN(d.getTime())) return '';
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      })();
  return s ? shortDate(s) : '—';
}

export function toIsoDay(val) {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatPersonName(raw, fallback = 'Unassigned') {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  const toTitle = (str) => str.toLowerCase().replace(/\b\w/g, (ch) => ch.toUpperCase());
  if (parts.length === 2) return `${toTitle(parts[1])} ${toTitle(parts[0])}`;
  return trimmed;
}

export function reviewerNameOf(row) {
  return (
    row?.reviewerName ||
    (row?.reviewerRole === 'dean' ? row?.deanName : row?.programHeadName) ||
    'Reviewer'
  );
}

export function reviewerRoleLabelOf(row) {
  return row?.reviewerRole === 'dean' ? 'Dean' : 'Program Head';
}

/**
 * Normalizes a course row from `fetchCourses` for the selected examType ('Midterm' | 'Finals').
 * Mirrors TOSCoursesTable / ProgramHeadTOSCoursesTable / DeanTOSCoursesTable field mapping.
 */
export function mapCourseForExamType(course, examType) {
  const isFinals = examType === 'Finals';
  const tos = isFinals ? course.finalsTos : course.midtermTos;
  const lock = isFinals ? course.finalsLock : course.midtermLock;
  const deadline = isFinals ? course.finalsDeadline : course.midtermDeadline;
  const overdueAt = isFinals
    ? (course.finalsOverdueAt || tos?.overdueAt || course.finalsExamDate || tos?.examDate)
    : (course.midtermOverdueAt || tos?.overdueAt || course.midtermExamDate || tos?.examDate);
  const openComments = isFinals
    ? (course.finalsOpenComments || 0)
    : (course.midtermOpenComments || 0);
  const returnCount = tos?.returnCount || 0;
  const status = tos ? tos.status : 'draft';
  const isOverdue = !lock?.locked && isTosOverdue(overdueAt, status);
  const isSubmittedLate = Boolean(
    (status === 'pending' || status === 'approved') &&
    tos?.submittedAt &&
    deadline &&
    new Date(tos.submittedAt).getTime() > new Date(deadline).getTime()
  );

  return {
    ...course,
    tos,
    lock,
    status,
    deadline,
    overdueAt,
    openComments,
    returnCount,
    isOverdue,
    isSubmittedLate,
    nteIssuedAt: tos?.nteIssuedAt || null,
    nteIssuedByName: tos?.nteIssuedByName || null,
    dateAssigned: toIsoDay(course.dateAssigned || course.created_at),
    dateSubmitted: tos ? toIsoDay(tos.submittedAt) : '',
    dateStatus: tos ? toIsoDay(tos.status === 'approved' ? tos.approvedAt : tos.returnedAt) : '',
  };
}

/**
 * Exact escalation filter matching desktop ProgramHeadTOSCoursesTable & DeanTOSCoursesTable:
 *   - Dean reviews escalated courses taught by a Program Head (`reviewerRole === 'dean' || instructorIsProgramHead`)
 *   - Program Head reviews all other courses in their program.
 */
export function filterCoursesByReviewerTier(courses, reviewerTier) {
  const list = Array.isArray(courses) ? courses : [];
  if (reviewerTier === 'dean') {
    return list.filter((c) => c.reviewerRole === 'dean' || Boolean(c.instructorIsProgramHead));
  }
  return list.filter((c) => c.reviewerRole !== 'dean' && !c.instructorIsProgramHead);
}

/**
 * Human-readable scope summary for a TOS review comment.
 */
export function formatCommentScopeLabel(scope) {
  if (!scope) return 'General';
  const parts = [];
  if (scope.outputSection === 'instructions' || scope.cognitiveLevel === 'Output Instructions') {
    return 'Performance / Output · Output Instructions';
  }
  if (scope.outputSection === 'rubric' || scope.cognitiveLevel === 'Scoring Rubric') {
    return 'Performance / Output · Scoring Rubric';
  }
  if (scope.co && scope.co !== '—') parts.push(scope.co);
  if (scope.ilo && scope.ilo !== '—') parts.push(scope.ilo);
  if (scope.filename) {
    parts.push(scope.filename);
  } else if (scope.cognitiveLevel && scope.cognitiveLevel !== '—') {
    parts.push(scope.cognitiveLevel);
  }
  if (scope.itemNumber) parts.push(`Item ${scope.itemNumber}`);
  return parts.length > 0 ? parts.join(' · ') : 'General';
}

export function isBloomName(val) {
  return BLOOM_ORDER.includes(val);
}

export function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes > 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
