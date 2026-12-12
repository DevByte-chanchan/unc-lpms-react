import React from 'react';
import CoreShell from '../../../shared/CoreShell.jsx';
import { useAuth } from '../../../shared/AuthContext.jsx';
import DeanTOSCoursesTable from '../components/DeanTOSCoursesTable.jsx';

export default function DeanTOS() {
  const { user } = useAuth();
  return (
    <CoreShell scope="tos" department={user?.departmentName || 'School of Computer and Information Sciences'}>
      <DeanTOSCoursesTable />
    </CoreShell>
  );
}
