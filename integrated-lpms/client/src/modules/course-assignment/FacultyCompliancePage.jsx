import React from 'react';
import CoreShell from '../../shared/CoreShell.jsx';
import { ScopedPeriodProvider } from './services/period.jsx';
import FacultyCompliance from './pages/FacultyCompliance.jsx';

export default function FacultyCompliancePage() {
  return (
    <CoreShell scope="course-assignment">
      <ScopedPeriodProvider>
        <FacultyCompliance />
      </ScopedPeriodProvider>
    </CoreShell>
  );
}
