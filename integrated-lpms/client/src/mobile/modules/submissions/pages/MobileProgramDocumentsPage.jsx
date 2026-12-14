import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobilePoPeoTab } from '../components/MobilePoPeoTab.jsx';
import { MobileCoPoTab } from '../components/MobileCoPoTab.jsx';
import { MobileCoaepTab } from '../components/MobileCoaepTab.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const TABS = [
  { key: 'program', label: 'PO & PEO' },
  { key: 'course', label: 'CO & PO' },
  { key: 'coaep', label: 'COAEP' },
];

/**
 * Dedicated Mobile & Tablet Program Documents page (/program-head/program-documents).
 * Syncs active tab with ?tab=program|course|coaep.
 */
export function MobileProgramDocumentsPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'program';

  return (
    <MobileShell
      title="Program Documents"
      subtitle="Manage PO–PEO alignment, CO–PO matrices, and COAEP documents."
    >
      <div className={styles.pageStack}>
        <div className={styles.segmentedBar} role="tablist" aria-label="Program documents">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              className={`${styles.segTab} ${tab === t.key ? styles.segTabActive : ''}`}
              onClick={() => setParams(t.key === 'program' ? {} : { tab: t.key })}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'program' && <MobilePoPeoTab />}
        {tab === 'course' && <MobileCoPoTab />}
        {tab === 'coaep' && <MobileCoaepTab />}
      </div>
    </MobileShell>
  );
}

export default MobileProgramDocumentsPage;
