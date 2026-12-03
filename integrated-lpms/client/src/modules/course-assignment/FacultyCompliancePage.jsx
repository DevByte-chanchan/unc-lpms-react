import React from 'react';
import { ScopedPeriodProvider } from './services/period.jsx';
import FacultyCompliance from './pages/FacultyCompliance.jsx';

export default function FacultyCompliancePage() {
  return (
    <ScopedPeriodProvider>
      <FacultyCompliance />
    </ScopedPeriodProvider>
  );
}
