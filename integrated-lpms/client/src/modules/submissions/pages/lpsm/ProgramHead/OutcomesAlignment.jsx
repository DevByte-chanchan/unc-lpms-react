import React from 'react'
import { titleClass } from '../../../../../shared/PageTitle.jsx';
import { useSearchParams } from 'react-router-dom'
import PoPeoAlignment from './PoPeoAlignment.jsx'
import CoPoAlignment from './CoPoAlignment.jsx'
import COAEPView from './COAEPView.jsx'
// Course Assignment's built-in course classifications/descriptions: the Program of Study tab.
import ProgramOfStudyCatalog from '../../../../course-assignment/components/ProgramOfStudyCatalog.jsx'
import styles from '../../../styles/OutcomesAlignment.module.sass'
import pill from '../../../styles/CoursesTable.module.sass'

const TABS = [
  { key: 'program', label: 'PO and PEO' },
  { key: 'course', label: 'CO and PO' },
  { key: 'coaep', label: 'COAEP' },
  { key: 'study', label: 'Program of Study' },
]

// Program Documents: every paper the Program Head keeps in one place. Per program: the PO / PEO alignment
// (University VMGO is managed by the VPAA, and Departmental Vision & Mission by the Dean). Per course: the
// CO / PO alignment and the COAEP, each generated from the plan or replaced by the Program Head's own upload.
// The tab is kept in the address (?tab=coaep), so links and the back button land on the right one.
const ProgramDocuments = () => {
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(t => t.key === params.get('tab')) ? params.get('tab') : 'program'
  const header = (
    <div className={styles.head}>
      <h2 className={titleClass}>Program Documents</h2>
      {/* The same grey toggle as Draft / Pending / Returned / Approved on the course list. */}
      <div className={pill['filter-container']}>
      <div role="tablist" aria-label="Program documents" className={pill['segmented-control']}>
        {TABS.map(t => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={`${pill['control-item']} ${tab === t.key ? pill.active : ''}`}
            onClick={() => setParams(t.key === 'program' ? {} : { tab: t.key })}
          >
            {t.label}
          </button>
        ))}
      </div>
      </div>
    </div>
  )
  if (tab === 'course') return <CoPoAlignment tabs={header} />
  if (tab === 'coaep') return <COAEPView tabs={header} />
  if (tab === 'study') return <ProgramOfStudyCatalog tabs={header} />
  return <PoPeoAlignment tabs={header} />
}

export default ProgramDocuments
