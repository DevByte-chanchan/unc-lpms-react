import React from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../../../../shared/AuthContext.jsx';
import { normalizeRoleKey } from '../../../../modules/submissions/utils/approvalHelpers.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileApprovalCoursesList } from '../components/MobileApprovalCoursesList.jsx';
import { MobileVpaaRepositoryPage } from './MobileVpaaRepositoryPage.jsx';

const PAGE_COPY = {
  dean: {
    title: 'Learning Plans',
    subtitle: 'Review program-approved learning plans and grant final Dean approval.',
  },
  'program-head': {
    title: 'Learning Plans',
    subtitle: 'Review submitted learning plans, triage returns, and track approvals.',
  },
  'director-of-libraries': {
    title: 'Learning Plans',
    subtitle: 'Review course references and suggest updated library resources.',
  },
  'industry-consultant': {
    title: 'Approved Plans',
    subtitle: 'Review Dean-approved plans for your assigned courses and sign off.',
  },
};

/**
 * Unified Mobile & Tablet Submissions Queue dispatcher.
 * Handles /vpaa/approved-plans, /dean/learning-plans, /program-head/learning-plans,
 * /library/learning-plans, /consultant/learning-plans, /role/*, and /role/:approver/approval-course-table.
 */
export function MobileSubmissionsQueuePage({ mode, roleOverride }) {
  const { activeRole } = useAuth();
  const { approver } = useParams();

  const resolvedRoleKey = normalizeRoleKey(roleOverride || approver || activeRole);

  if (resolvedRoleKey === 'vpaa') {
    return <MobileVpaaRepositoryPage />;
  }

  const copy = PAGE_COPY[resolvedRoleKey] || PAGE_COPY['program-head'];
  const approvedOnly =
    mode === 'approved-only' || resolvedRoleKey === 'industry-consultant';

  return (
    <MobileShell title={copy.title} subtitle={copy.subtitle}>
      <MobileApprovalCoursesList
        role={resolvedRoleKey || 'program-head'}
        approvedOnly={approvedOnly}
      />
    </MobileShell>
  );
}

export default MobileSubmissionsQueuePage;
