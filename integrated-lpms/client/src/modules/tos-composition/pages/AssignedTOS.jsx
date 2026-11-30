import React from 'react';
import InstructorTosLayout from '../layouts/InstructorTosLayout.jsx';
import TOSCoursesTable from '../components/TOSCoursesTable.jsx';

export default function AssignedTOS() {
  return (
    <InstructorTosLayout>
      <TOSCoursesTable />
    </InstructorTosLayout>
  );
}
