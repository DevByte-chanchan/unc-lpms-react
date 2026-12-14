import { shortDate } from '../../../../shared/table/DataTable.jsx';

export const REVIEW_DECISION_ACTIONS = new Set([
  'ACCEPTED',
  'APPROVED',
  'RETURNED',
  'SUGGEST',
]);

export const formatShortDate = (dateString) => (dateString ? shortDate(dateString) : '—');

export const formatIsoDate = (dateString) => {
  if (!dateString) return '—';
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().split('T')[0];
};

export const formatDateTime = (dateString) => {
  if (!dateString) return '—';
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = shortDate(dateString);
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours || 12;
  return `${datePart}, ${hours}:${minutes} ${ampm}`;
};

export const getCode = (row) => {
  const pco = row?.ProgramCourseOffering || {};
  const course = pco.Course || {};
  return (
    course.course_no ||
    course.code ||
    course.course_id ||
    pco.course_id ||
    row?.pc_offering_id ||
    '—'
  );
};

export const getName = (row) => {
  const pco = row?.ProgramCourseOffering || {};
  const course = pco.Course || {};
  return course.course_title || course.title || course.name || pco.course_description || '—';
};

export const getOfferingID = (row) =>
  row?.ProgramCourseOffering?.pc_offering_id || row?.pc_offering_id;

export const getRevNum = (row) => row?.ProgramCourseOffering?.revision_number ?? 1;

export const computeOverallStatus = (row) => {
  if (row?.overallStatus) return row.overallStatus;
  const logs = row?.logs || row?.workflowLogs || [];

  const deanApproval = logs.find(
    (log) =>
      (log.action_type === 'ACCEPTED' || log.action_type === 'APPROVED') &&
      log.actor_role === 'DEAN'
  );
  if (deanApproval) return 'Approved';

  const instructorSubmissions = logs.filter((l) => l.action_type === 'SUBMITTED');
  const hasBeenSubmitted =
    row?.date_submitted !== null ||
    instructorSubmissions.length > 0 ||
    logs.some((log) => log.action_type === 'ACCEPTED');
  if (!hasBeenSubmitted) return 'Draft';

  const sortedSubmissions = [...instructorSubmissions].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );
  const latestSubmissionTime =
    sortedSubmissions.length > 0
      ? new Date(sortedSubmissions[0].createdAt).getTime()
      : row?.date_submitted
        ? new Date(row.date_submitted).getTime()
        : 0;

  const postSubLogs = [...logs]
    .filter((l) => new Date(l.createdAt).getTime() >= latestSubmissionTime)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  let returnedToInstructor = false;
  for (const l of postSubLogs) {
    const act = String(l.action_type || '').toUpperCase();
    const role = String(l.actor_role || '').toUpperCase();
    if (act === 'RETURNED' && (role === 'LIBRARY_DIRECTOR' || role === 'PROGRAM_HEAD')) {
      returnedToInstructor = true;
    } else if (act === 'FORWARDED' && role === 'PROGRAM_HEAD') {
      returnedToInstructor = true;
    } else if (act === 'COUNTERED' && role === 'PROGRAM_HEAD') {
      returnedToInstructor = false;
    }
  }
  return returnedToInstructor ? 'Returned' : 'Pending';
};

export const buildApproverStatus = (row, isApprovedOverride) => {
  const logs = row?.logs || row?.workflowLogs || [];
  const overall = computeOverallStatus(row);
  const isApproved =
    isApprovedOverride !== undefined ? isApprovedOverride : overall === 'Approved';

  const getLatestActionForRole = (role) => {
    const roleLogs = logs.filter(
      (l) =>
        l.actor_role === role &&
        REVIEW_DECISION_ACTIONS.has(String(l.action_type || '').toUpperCase())
    );
    if (roleLogs.length === 0) return null;
    return roleLogs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  };

  const instructorSubmissions = logs.filter((l) => l.action_type === 'SUBMITTED');
  const latestSubmission = [...instructorSubmissions].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  )[0];

  const getStatusFor = (roleKey, label) => {
    const latestAction = getLatestActionForRole(roleKey);
    if (!latestAction) return { title: label, roleKey, status: 'Pending' };
    const act = String(latestAction.action_type || '').toUpperCase();
    if (act === 'ACCEPTED' || act === 'APPROVED') {
      return { title: label, roleKey, status: 'Accepted', acceptedAt: latestAction.createdAt };
    }
    if (act === 'SUGGEST') {
      return { title: label, roleKey, status: 'Suggested', suggestedAt: latestAction.createdAt };
    }
    if (act === 'RETURNED') {
      const details = {
        title: label,
        roleKey,
        status: 'Returned',
        returnedAt: latestAction.createdAt,
      };
      if (
        latestSubmission &&
        new Date(latestSubmission.createdAt) > new Date(latestAction.createdAt)
      ) {
        details.updatedAt = latestSubmission.createdAt;
      }
      return details;
    }
    return { title: label, roleKey, status: 'Pending' };
  };

  const libStatus = getStatusFor('LIBRARY_DIRECTOR', 'Library Director');
  const phStatus = getStatusFor('PROGRAM_HEAD', 'Program Head');
  const deanStatus = getStatusFor('DEAN', 'Dean');

  const libAccepted = libStatus.status === 'Accepted' || libStatus.status === 'Suggested';
  const phAccepted = phStatus.status === 'Accepted';
  const bothApproved = libAccepted && phAccepted;

  deanStatus.hasReachedDean =
    bothApproved || deanStatus.status === 'Accepted' || deanStatus.status === 'Returned';
  if (bothApproved && deanStatus.status === 'Pending') {
    const libDate = new Date(libStatus.acceptedAt || libStatus.suggestedAt || 0);
    const phDate = new Date(phStatus.acceptedAt || 0);
    deanStatus.submittedAt =
      libDate > phDate ? libStatus.acceptedAt || libStatus.suggestedAt : phStatus.acceptedAt;
  }

  const result = [libStatus, phStatus, deanStatus];
  if (isApproved) {
    const icStatus = getStatusFor('INDUSTRY_CONSULTANT', 'Industry Consultant');
    result.unshift(icStatus);
  }
  return result;
};
