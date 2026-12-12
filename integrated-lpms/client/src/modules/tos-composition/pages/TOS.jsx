import React from 'react';
import { useLocation } from 'react-router-dom';
import CoreShell from '../../../shared/CoreShell.jsx';
import { useAuth } from '../../../shared/AuthContext.jsx';
import InstructorTosLayout from '../layouts/InstructorTosLayout.jsx';
import TosSections from '../components/TosSections.jsx';

export default function TOS({ role: roleProp }) {
  const location = useLocation();
  const { user, activeRole } = useAuth();

  let resolvedRole = roleProp || location.state?.role;
  if (!resolvedRole) {
    const ar = String(activeRole || '').toLowerCase();
    if (ar === 'dean') resolvedRole = 'dean';
    else if (ar.includes('program')) resolvedRole = 'program-head';
    else resolvedRole = 'instructor';
  }

  if (resolvedRole === 'dean' || resolvedRole === 'program-head') {
    return (
      <CoreShell scope="tos" department={user?.departmentName || ''}>
        <TosSections role={resolvedRole} />
      </CoreShell>
    );
  }

  return (
    <InstructorTosLayout>
      <TosSections role="instructor" />
    </InstructorTosLayout>
  );
}
