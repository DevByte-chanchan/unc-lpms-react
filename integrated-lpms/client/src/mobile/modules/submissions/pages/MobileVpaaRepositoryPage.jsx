import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Building2, ChevronRight, Image as ImageIcon, Search, X } from 'lucide-react';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import { loadReviewAssignments } from '../../../../modules/submissions/utils/reviewAssignments.js';
import { computeOverallStatus } from '../../../../modules/submissions/utils/assignmentStatus.js';
import {
  ScopedPeriodProvider,
  usePeriod,
} from '../../../../modules/course-assignment/services/period.jsx';
import { DepartmentsAPI } from '../../../../modules/course-assignment/services/api.js';
import { prettifyLabel } from '../../../../modules/course-assignment/services/periodLabel.js';
import { partitionByArchive } from '../../../../modules/course-assignment/services/statusPolicy.js';
import { resolveDeptLogo } from '../../../../modules/course-assignment/services/deptLogos.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileApprovalCoursesList } from '../components/MobileApprovalCoursesList.jsx';
import { MobileLogoUploadSheet } from '../components/MobileLogoUploadSheet.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const parseTermFromPeriod = (period) => {
  const today = new Date();
  const fallbackYear =
    today.getMonth() >= 5 ? today.getFullYear() : today.getFullYear() - 1;
  if (!period) return { year: String(fallbackYear), sem: '1st Sem' };

  const syMatch = String(period.school_year || period.label || '').match(/(\d{4})/);
  const year = syMatch ? syMatch[1] : String(fallbackYear);

  const rawSem = String(period.semester || period.label || '').trim().toLowerCase();
  let sem = '1st Sem';
  if (rawSem.includes('summer') || rawSem === '3') sem = 'Summer';
  else if (
    rawSem.startsWith('2') ||
    rawSem.includes('2nd') ||
    rawSem.includes('second')
  ) {
    sem = '2nd Sem';
  }
  return { year, sem };
};

const getCourseCode = (row) => {
  const pco = row.ProgramCourseOffering || {};
  const course = pco.Course || {};
  return (
    course.course_no ||
    course.code ||
    course.course_id ||
    pco.course_id ||
    row.pc_offering_id ||
    row.code ||
    '-'
  );
};

const rowMatchesDept = (row, dept) => {
  if (!dept) return false;
  const pco = row.ProgramCourseOffering || {};
  const deptObj = pco.Department || pco.department || {};
  const rowDeptId =
    pco.dept_id ?? deptObj.dept_id ?? deptObj.id ?? pco.Program?.dept_id ?? null;
  const targetId = dept.id ?? dept.dept_id ?? null;
  if (targetId != null && rowDeptId != null && Number(rowDeptId) === Number(targetId)) {
    return true;
  }

  const rowCode = String(row.department_code || deptObj.code || '').trim().toUpperCase();
  const targetCode = String(dept.code || '').trim().toUpperCase();
  if (targetCode && rowCode && rowCode === targetCode) return true;

  const rowName = String(row.department_name || deptObj.name || '').trim().toLowerCase();
  const targetName = String(dept.name || '').trim().toLowerCase();
  if (targetName && rowName && rowName === targetName) return true;

  return false;
};

const dedupeLatestApproved = (rows) => {
  const byCourse = new Map();
  rows.forEach((r) => {
    if (computeOverallStatus(r).toUpperCase() !== 'APPROVED') return;
    const key = getCourseCode(r);
    const rev = (r.ProgramCourseOffering || {}).revision_number || 1;
    const prev = byCourse.get(key);
    const prevRev = prev ? (prev.ProgramCourseOffering || {}).revision_number || 1 : -1;
    if (rev > prevRev) byCourse.set(key, r);
  });
  return [...byCourse.values()];
};

function VpaaApprovedRepositoryInner() {
  const { currentPeriod, periodsLoaded } = usePeriod();
  const [searchParams, setSearchParams] = useSearchParams();
  const periodId = currentPeriod?.id;
  const periodLabel = currentPeriod ? prettifyLabel(currentPeriod.label) : '';
  const { year: selectedYear, sem: selectedSem } = useMemo(
    () => parseTermFromPeriod(currentPeriod),
    [currentPeriod]
  );

  const [departments, setDepartments] = useState([]);
  const [deptsLoading, setDeptsLoading] = useState(true);
  const [deptsError, setDeptsError] = useState('');

  const [approvedRows, setApprovedRows] = useState([]);
  const [rowsLoading, setRowsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [logoModalDept, setLogoModalDept] = useState(null);
  const [logoTick, setLogoTick] = useState(0);

  // Load active departments for the selected period
  useEffect(() => {
    if (!periodsLoaded) return undefined;
    let cancelled = false;
    setDeptsLoading(true);
    setDeptsError('');
    DepartmentsAPI.list(periodId || undefined)
      .then((list) => {
        if (cancelled) return;
        const safe = Array.isArray(list) ? list : [];
        const partitioned = partitionByArchive(safe, 'department');
        setDepartments(Array.isArray(partitioned?.main) ? partitioned.main : []);
      })
      .catch((err) => {
        if (!cancelled) {
          setDepartments([]);
          setDeptsError(apiErrorMessage(err, 'Could not load departments.'));
        }
      })
      .finally(() => {
        if (!cancelled) setDeptsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [periodId, periodsLoaded]);

  // Load approved assignments for counts on department cards
  useEffect(() => {
    if (!periodsLoaded) return undefined;
    let cancelled = false;
    setRowsLoading(true);
    loadReviewAssignments(fetchJson, selectedYear, selectedSem)
      .then((rows) => {
        if (!cancelled) setApprovedRows(dedupeLatestApproved(rows));
      })
      .catch(() => {
        if (!cancelled) setApprovedRows([]);
      })
      .finally(() => {
        if (!cancelled) setRowsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedYear, selectedSem, periodsLoaded]);

  const deptParam = (searchParams.get('dept') || '').trim().toUpperCase();
  const selectedDept = useMemo(
    () =>
      deptParam
        ? departments.find((d) => String(d.code || '').trim().toUpperCase() === deptParam) || null
        : null,
    [deptParam, departments]
  );

  const countForDept = useCallback(
    (dept) => approvedRows.filter((row) => rowMatchesDept(row, dept)).length,
    [approvedRows]
  );

  const filteredDepts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return departments;
    return departments.filter((d) =>
      `${d.code || ''} ${d.name || ''}`.toLowerCase().includes(q)
    );
  }, [departments, searchQuery]);

  const deptRowFilter = useMemo(
    () => (selectedDept ? (row) => rowMatchesDept(row, selectedDept) : null),
    [selectedDept]
  );

  const openDepartment = (dept) => {
    setSearchParams({ dept: dept.code });
  };

  const backToDepartments = () => {
    setSearchParams({});
  };

  // Level 2: Department Approved Learning Plans
  if (selectedDept) {
    return (
      <MobileShell
        title={`${selectedDept.code} Approved Plans`}
        topBarTitle={selectedDept.code}
        subtitle={`${selectedDept.name}${periodLabel ? ` · ${periodLabel}` : ''}`}
        onBack={backToDepartments}
        backLabel="Back to departments"
      >
        <MobileApprovalCoursesList
          role="vpaa"
          approvedOnly
          rowFilter={deptRowFilter}
          selectedYear={selectedYear}
          selectedSem={selectedSem}
          showTermPicker
          deptCode={selectedDept.code}
        />
      </MobileShell>
    );
  }

  // Level 1: Departments Grid
  return (
    <MobileShell
      title="Approved Plans"
      subtitle={periodLabel ? `Dean-approved learning plans · ${periodLabel}` : 'Browse Dean-approved learning plans by department'}
    >
      <div className={styles.pageStack}>
        <div className={styles.toolbarStack}>
          <MobileTermPicker fullWidth hidePlanned />

          <div className={styles.searchWrap}>
            <span className={styles.searchIcon} aria-hidden="true">
              <Search size={18} />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search department code or name…"
              aria-label="Search departments"
            />
            {searchQuery && (
              <button
                type="button"
                className={styles.searchClearBtn}
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {deptsError && <MobileAlert tone="error">{deptsError}</MobileAlert>}

        {deptsLoading ? (
          <MCardSkeleton count={4} label="Loading departments…" />
        ) : filteredDepts.length === 0 ? (
          <div className={styles.emptyBox}>
            <span className={styles.emptyIcon} aria-hidden="true">
              <Building2 size={22} />
            </span>
            <h3 className={styles.emptyTitle}>
              {searchQuery ? 'No matching departments' : 'No active departments'}
            </h3>
            <p className={styles.emptyHint}>
              {searchQuery
                ? 'Try a different department code or name.'
                : 'Active departments for this academic term will appear here.'}
            </p>
          </div>
        ) : (
          <div className={styles.cardGrid} data-logo-tick={logoTick}>
            {filteredDepts.map((dept) => {
              const logoUrl = resolveDeptLogo(dept.code);
              const count = countForDept(dept);
              return (
                <article key={dept.id || dept.code} className={styles.deptCard}>
                  <div className={styles.deptLogoWrap}>
                    {logoUrl ? (
                      <img src={logoUrl} alt="" className={styles.deptLogoImg} />
                    ) : (
                      <span className={styles.deptCodeBadge}>
                        {String(dept.code || '?').slice(0, 4)}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    className={styles.deptBody}
                    onClick={() => openDepartment(dept)}
                  >
                    <span className={styles.deptCodeText}>{dept.code}</span>
                    <span className={styles.deptName}>{dept.name}</span>
                    <span className={styles.deptCount}>
                      {rowsLoading
                        ? 'Checking approved plans…'
                        : `${count} approved plan${count === 1 ? '' : 's'}`}
                    </span>
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      onClick={(e) => {
                        e.stopPropagation();
                        setLogoModalDept(dept);
                      }}
                      aria-label={`Change logo for ${dept.code}`}
                      title="Change department logo"
                    >
                      <ImageIcon size={18} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      onClick={() => openDepartment(dept)}
                      aria-label={`Open ${dept.code} approved plans`}
                    >
                      <ChevronRight size={20} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <MobileLogoUploadSheet
        open={Boolean(logoModalDept)}
        dept={logoModalDept}
        departments={departments}
        onClose={() => setLogoModalDept(null)}
        onSaved={() => setLogoTick((t) => t + 1)}
      />
    </MobileShell>
  );
}

export function MobileVpaaRepositoryPage() {
  return (
    <ScopedPeriodProvider>
      <VpaaApprovedRepositoryInner />
    </ScopedPeriodProvider>
  );
}

export default MobileVpaaRepositoryPage;
