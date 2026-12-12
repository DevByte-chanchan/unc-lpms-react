import React from 'react';
import CoreShell from '../../../shared/CoreShell.jsx';
import { useAuth } from '../../../shared/AuthContext.jsx';
import ProgramHeadTOSCoursesTable from '../components/ProgramHeadTOSCoursesTable.jsx';

export default function ProgramHeadTOS() {
  const { user } = useAuth();
  return (
    <CoreShell scope="tos" department={user?.departmentName || ''}>
      <ProgramHeadTOSCoursesTable />
    </CoreShell>
  );
}
