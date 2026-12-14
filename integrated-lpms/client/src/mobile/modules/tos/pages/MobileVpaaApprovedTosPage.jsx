import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ChevronRight,
  Eye,
  FileText,
  Image as ImageIcon,
  Inbox,
  Search,
  User,
  X,
} from 'lucide-react';
import { ScopedPeriodProvider, usePeriod } from '../../../../modules/course-assignment/services/period.jsx';
import { DepartmentsAPI, ProgramsAPI } from '../../../../modules/course-assignment/services/api.js';
import { partitionByArchive } from '../../../../modules/course-assignment/services/statusPolicy.js';
import { resolveDeptLogo } from '../../../../modules/course-assignment/services/deptLogos.js';
import { fetchCourses as fetchTosCourses } from '../../../../modules/tos-composition/services/api.js';
import { buildTosExportFiles, revokeExportFiles } from '../../../../modules/tos-composition/utils/exportTos.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import { MobileLogoUploadSheet } from '../../submissions/components/MobileLogoUploadSheet.jsx';
import { fmtTosDate, formatPersonName, toIsoDay } from '../utils/tosMobileHelpers.js';
import styles from '../styles/TosMobile.module.css';

const flattenApprovedTosRows = (courses) => {
  const out = [];
  (Array.isArray(courses) ? courses : []).forEach((c) => {
    [
      { period: 'Midterm', tos: c.midtermTos },
      { period: 'Finals', tos: c.finalsTos },
    ].forEach(({ period, tos }) => {
      if (!tos || tos.status !== 'approved') return;
      out.push({
        id: `${c.pcOfferingId}-${period.toLowerCase()}`,
        pcOfferingId: c.pcOfferingId,
        examPeriod: period,
        instructor_name: c.instructor || 'Unassigned',
        course_id: `${c.code} (${period})`,
        raw_course_code: c.code,
        course_name: c.name || '',
        department_id: c.departmentId,
        department_code: c.departmentCode || '',
        department_name: c.departmentName || '',
        program: c.programCode || c.programName || '',
        submission_date: toIsoDay(tos.submittedAt),
        approved_date: toIsoDay(tos.approvedAt),
        semester: c.semester || '1st Semester',
        schoolYear: c.schoolYear || '',
        yearLevel: c.yearLevel || '',
        approverName:
          tos.reviewedByName ||
          c.reviewerName ||
          (c.reviewerRole === 'dean' ? c.deanName : c.programHeadName) ||
          '',
        rawCourse: c,
      });
    });
  });
  return out;
};

const rowMatchesDept = (row, dept) => {
  if (!dept) return false;
  const targetId = dept.id ?? dept.dept_id ?? null;
  if (targetId != null && row.department_id != null && Number(row.department_id) === Number(targetId)) return true;
  const rowCode = String(row.department_code || '').trim().toUpperCase();
  const targetCode = String(dept.code || '').trim().toUpperCase();
  if (targetCode && rowCode && rowCode === targetCode) return true;
  const rowName = String(row.department_name || '').trim().toLowerCase();
  const targetName = String(dept.name || '').trim().toLowerCase();
  return Boolean(targetName && rowName && rowName === targetName);
};

function VpaaApprovedTosContent() {
  const { currentPeriod, periodsLoaded } = usePeriod();
  const [searchParams, setSearchParams] = useSearchParams();
  const periodId = currentPeriod?.id;

  const [departments, setDepartments] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [deptsLoading, setDeptsLoading] = useState(true);
  const [deptsError, setDeptsError] = useState('');

  const [approvedRows, setApprovedRows] = useState([]);
  const [tosLoading, setTosLoading] = useState(true);
  const [tosError, setTosError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [programFilter, setProgramFilter] = useState('');
  const [examFilter, setExamFilter] = useState('All');

  const [logoTarget, setLogoTarget] = useState(null);
  const [logoRevision, setLogoRevision] = useState(0);

  const [docFile, setDocFile] = useState(null);
  const [pendingDoc, setPendingDoc] = useState(null);
  const [buildingId, setBuildingId] = useState(null);
  const buildRef = useRef(0);
  const docFileRef = useRef(null);
  docFileRef.current = docFile;

  useEffect(() => () => { revokeExportFiles(docFileRef.current); }, []);

  const refreshDepts = useCallback(() => {
    if (!periodsLoaded) return;
    let live = true;
    setDeptsLoading(true);
    setDeptsError('');
    Promise.all([
      DepartmentsAPI.list(periodId || undefined),
      ProgramsAPI.list(periodId || undefined).catch(() => []),
    ])
      .then(([deptRows, progRows]) => {
        if (!live) return;
        const safe = Array.isArray(deptRows) ? deptRows : [];
        setDepartments(partitionByArchive(safe, 'department').main);
        setPrograms(Array.isArray(progRows) ? progRows : []);
      })
      .catch((err) => {
        if (!live) return;
        setDepartments([]);
        setDeptsError(err?.message || 'The departments could not be loaded.');
      })
      .finally(() => {
        if (live) setDeptsLoading(false);
      });
    return () => { live = false; };
  }, [periodId, periodsLoaded]);

  useEffect(() => refreshDepts(), [refreshDepts]);

  useEffect(() => {
    if (!periodId) {
      setApprovedRows([]);
      if (periodsLoaded) setTosLoading(false);
      return;
    }
    let cancelled = false;
    setTosLoading(true);
    setTosError('');
    fetchTosCourses({ scope: 'vpaa', academicPeriodId: periodId, roleHeader: 'VPAA' })
      .then((courses) => {
        if (!cancelled) setApprovedRows(flattenApprovedTosRows(courses));
      })
      .catch((err) => {
        console.error('Error loading VPAA approved TOS:', err);
        if (!cancelled) {
          setApprovedRows([]);
          setTosError('The approved TOS for this term could not be loaded.');
        }
      })
      .finally(() => {
        if (!cancelled) setTosLoading(false);
      });
    return () => { cancelled = true; };
  }, [periodId, periodsLoaded]);

  const deptParam = searchParams.get('dept') || '';
  const selectedDept = useMemo(() => {
    if (!deptParam) return null;
    const key = deptParam.trim().toLowerCase();
    return (
      departments.find(
        (d) =>
          String(d.code || '').toLowerCase() === key ||
          String(d.id ?? d.dept_id ?? '') === key
      ) || null
    );
  }, [departments, deptParam]);

  useEffect(() => {
    setSearchQuery('');
    setProgramFilter('');
    setExamFilter('All');
  }, [deptParam]);

  const countsByDeptCode = useMemo(() => {
    const map = {};
    departments.forEach((d) => {
      map[d.code] = approvedRows.filter((row) => rowMatchesDept(row, d)).length;
    });
    return map;
  }, [departments, approvedRows]);

  const totalApproved = useMemo(
    () => Object.values(countsByDeptCode).reduce((s, n) => s + n, 0),
    [countsByDeptCode]
  );

  const deptRows = useMemo(() => {
    if (!selectedDept) return [];
    return approvedRows
      .filter((r) => rowMatchesDept(r, selectedDept))
      .sort((a, b) => String(b.approved_date || '').localeCompare(String(a.approved_date || '')));
  }, [approvedRows, selectedDept]);

  const deptProgramOptions = useMemo(() => {
    if (!selectedDept) return [];
    const set = new Set();
    const targetId = selectedDept.id ?? selectedDept.dept_id ?? null;
    programs.forEach((p) => {
      const pDeptId = p.department_id ?? p.dept_id ?? p.departmentId;
      if (targetId != null && Number(pDeptId) === Number(targetId)) {
        const code = p.code || p.program_code || p.name;
        if (code) set.add(code);
      }
    });
    deptRows.forEach((r) => {
      if (r.program) set.add(r.program);
    });
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [programs, selectedDept, deptRows]);

  const filteredDeptRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deptRows
      .filter((r) => !programFilter || r.program === programFilter)
      .filter((r) => examFilter === 'All' || r.examPeriod === examFilter)
      .filter((r) => {
        if (!q) return true;
        return [r.raw_course_code, r.course_name, r.instructor_name, r.program, r.examPeriod]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      });
  }, [deptRows, programFilter, examFilter, searchQuery]);

  const openDepartment = (dept) => {
    const next = new URLSearchParams(searchParams);
    next.set('dept', dept.code || String(dept.id ?? dept.dept_id));
    setSearchParams(next);
  };

  const backToDepartments = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('dept');
    setSearchParams(next);
  };

  const handleViewTos = async (row) => {
    if (buildingId) return;
    const build = ++buildRef.current;
    setBuildingId(row.id);
    setPendingDoc({ title: `${row.raw_course_code} (${row.examPeriod}) — ${row.course_name}` });
    try {
      const file = await buildTosExportFiles({
        row: row.rawCourse,
        pcOfferingId: row.pcOfferingId,
        courseCode: row.raw_course_code,
        courseName: row.course_name,
        period: row.examPeriod,
        semester: row.semester,
        schoolYear: row.schoolYear,
        yearLevel: row.yearLevel,
        instructorName: row.instructor_name,
        approverName: row.approverName,
        submittedAt: row.submission_date,
        approvedAt: row.approved_date,
      });
      if (build === buildRef.current) setDocFile(file);
      else revokeExportFiles(file);
    } catch (err) {
      console.error('Failed to open VPAA approved TOS:', err);
      setTosError(err?.message || 'Could not open this Table of Specifications.');
    } finally {
      setBuildingId(null);
      setPendingDoc(null);
    }
  };

  const closeDoc = useCallback(() => {
    buildRef.current += 1;
    setPendingDoc(null);
    setDocFile((prev) => {
      revokeExportFiles(prev);
      return null;
    });
  }, []);

  const isLoading = deptsLoading || tosLoading;

  return (
    <MobileShell
      title={selectedDept ? `${selectedDept.code} Approved TOS` : 'Approved TOS'}
      onBack={selectedDept ? backToDepartments : undefined}
    >
      <div className={styles.page}>
        <MobileTermPicker fullWidth hidePlanned />
        {/* Level 1: Department Grid */}
        {!selectedDept ? (
          <>
            <div className={styles.heroCard}>
              <div className={styles.heroTopRow}>
                <div>
                  <h2 className={styles.heroTitle}>Approved TOS Repository</h2>
                  <p className={styles.heroSubtitle}>
                    Select a college or department to inspect approved Midterm and Finals Tables of Specifications.
                  </p>
                </div>
                <span className={`${styles.pill} ${styles.pillApproved}`}>
                  {isLoading ? '…' : `${totalApproved} approved`}
                </span>
              </div>
            </div>

            {(deptsError || tosError) && (
              <MobileAlert tone="danger" title="Repository load error">
                {deptsError || tosError}
              </MobileAlert>
            )}

            {isLoading ? (
              <div className={styles.cardGrid}>
                <MCardSkeleton count={4} lines={2} />
              </div>
            ) : departments.length === 0 ? (
              <div className={styles.emptyBox}>
                <Inbox size={28} />
                <h3 className={styles.emptyTitle}>No departments found</h3>
                <p className={styles.emptyHint}>
                  No active departments exist for the selected academic term.
                </p>
              </div>
            ) : (
              <div className={styles.cardGrid} data-logo-rev={logoRevision}>
                {departments.map((dept) => {
                  const logoUrl = resolveDeptLogo(dept.code);
                  const count = countsByDeptCode[dept.code] || 0;
                  return (
                    <article key={dept.id ?? dept.code} className={styles.deptCard}>
                      <div className={styles.deptCardTop}>
                        <div className={styles.deptLogoWrap}>
                          {logoUrl ? (
                            <img src={logoUrl} alt={`${dept.code} logo`} className={styles.deptLogoImg} />
                          ) : (
                            <span className={styles.deptCodeFallback}>{dept.code}</span>
                          )}
                        </div>
                        <div className={styles.deptInfo}>
                          <span className={styles.deptCode}>{dept.code}</span>
                          <span className={styles.deptName}>{dept.name}</span>
                        </div>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          onClick={() => setLogoTarget(dept)}
                          aria-label={`Change logo for ${dept.code}`}
                        >
                          <ImageIcon size={18} />
                        </button>
                      </div>

                      <div className={styles.deptFooter}>
                        <span className={styles.deptCountLabel}>
                          {count} approved {count === 1 ? 'TOS' : 'TOS'}
                        </span>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnOutline}`}
                          onClick={() => openDepartment(dept)}
                        >
                          <span>Open</span>
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* Level 2: Department Approved TOS List */
          <>
            <div className={styles.heroCard}>
              <div className={styles.heroTopRow}>
                <div>
                  <h2 className={styles.heroTitle}>{selectedDept.name}</h2>
                  <p className={styles.heroSubtitle}>
                    {deptRows.length} approved {deptRows.length === 1 ? 'Table of Specifications' : 'Tables of Specifications'}
                  </p>
                </div>
                <span className={styles.courseCode}>{selectedDept.code}</span>
              </div>
            </div>

            {/* Exam Period Filter */}
            <div className={`${styles.segmentedBar} ${styles.segmentedBar3}`} role="tablist" aria-label="Exam period filter">
              {['All', 'Midterm', 'Finals'].map((p) => (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={examFilter === p}
                  className={`${styles.segBtn} ${examFilter === p ? styles.segBtnActive : ''}`}
                  onClick={() => setExamFilter(p)}
                >
                  {p}
                </button>
              ))}
            </div>

            {/* Program Filter Chips */}
            {deptProgramOptions.length > 0 && (
              <div className={styles.chipRail} role="group" aria-label="Filter by program">
                <button
                  type="button"
                  className={`${styles.tabChip} ${programFilter === '' ? styles.tabChipActive : ''}`}
                  onClick={() => setProgramFilter('')}
                >
                  All programs
                </button>
                {deptProgramOptions.map((prog) => (
                  <button
                    key={prog}
                    type="button"
                    className={`${styles.tabChip} ${programFilter === prog ? styles.tabChipActive : ''}`}
                    onClick={() => setProgramFilter(prog)}
                  >
                    {prog}
                  </button>
                ))}
              </div>
            )}

            {/* Search */}
            <div className={styles.searchWrap}>
              <span className={styles.searchIcon} aria-hidden="true">
                <Search size={18} />
              </span>
              <input
                type="search"
                className={styles.searchInput}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search course code, title, or faculty…"
                aria-label="Search department approved TOS"
              />
              {searchQuery && (
                <button
                  type="button"
                  className={styles.searchClearBtn}
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            {tosError && (
              <MobileAlert tone="danger" title="Could not load approved TOS">
                {tosError}
              </MobileAlert>
            )}

            {isLoading ? (
              <div className={styles.cardGrid}>
                <MCardSkeleton count={4} lines={3} />
              </div>
            ) : filteredDeptRows.length === 0 ? (
              <div className={styles.emptyBox}>
                <FileText size={28} />
                <h3 className={styles.emptyTitle}>
                  {searchQuery || programFilter || examFilter !== 'All' ? 'No matching TOS' : 'No approved TOS yet'}
                </h3>
                <p className={styles.emptyHint}>
                  {searchQuery || programFilter || examFilter !== 'All'
                    ? 'Try clearing your search or filter selections.'
                    : `${selectedDept.code} has no approved Tables of Specifications for this term yet.`}
                </p>
              </div>
            ) : (
              <div className={styles.cardGrid}>
                {filteredDeptRows.map((row) => {
                  const busy = buildingId === row.id;
                  return (
                    <article key={row.id} className={styles.card}>
                      <div className={styles.cardHead}>
                        <div className={styles.codeGroup}>
                          <span className={styles.courseCode}>{row.raw_course_code}</span>
                          <span className={styles.pill}>{row.examPeriod}</span>
                          {row.program && <span className={styles.pill}>{row.program}</span>}
                        </div>
                        <span className={`${styles.pill} ${styles.pillApproved}`}>Approved</span>
                      </div>

                      <h3 className={styles.courseTitle}>{row.course_name}</h3>

                      <div className={styles.metaList}>
                        <div className={styles.metaRow}>
                          <span className={styles.metaLabel}>
                            <User size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                            Faculty
                          </span>
                          <span className={styles.metaValue}>{formatPersonName(row.instructor_name)}</span>
                        </div>
                        <div className={styles.metaRow}>
                          <span className={styles.metaLabel}>Submitted</span>
                          <span className={styles.metaValue}>{fmtTosDate(row.submission_date)}</span>
                        </div>
                        <div className={styles.metaRow}>
                          <span className={styles.metaLabel}>Approved</span>
                          <span className={styles.metaValue}>{fmtTosDate(row.approved_date)}</span>
                        </div>
                        {row.approverName && (
                          <div className={styles.metaRow}>
                            <span className={styles.metaLabel}>Approved by</span>
                            <span className={styles.metaValue}>{row.approverName}</span>
                          </div>
                        )}
                      </div>

                      <div className={styles.cardFooter}>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnCardAction} ${styles.btnFlex}`}
                          disabled={Boolean(buildingId)}
                          onClick={() => handleViewTos(row)}
                        >
                          {busy ? (
                            <MShimmerBar width={60} label="Opening TOS" />
                          ) : (
                            <>
                              <Eye size={16} />
                              <span>View TOS Document</span>
                            </>
                          )}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Department Logo Customization Sheet (reused from Phase 6) */}
      <MobileLogoUploadSheet
        open={Boolean(logoTarget)}
        dept={logoTarget}
        departments={departments}
        onClose={() => setLogoTarget(null)}
        onSaved={() => setLogoRevision((r) => r + 1)}
      />

      {/* Document Viewer Sheet */}
      <MobileExportDocumentSheet
        open={Boolean(docFile || pendingDoc)}
        file={docFile}
        kind={pendingDoc?.title || 'Approved Table of Specifications'}
        loading={Boolean(pendingDoc && !docFile)}
        onClose={closeDoc}
      />
    </MobileShell>
  );
}

export default function MobileVpaaApprovedTosPage() {
  return (
    <ScopedPeriodProvider>
      <VpaaApprovedTosContent />
    </ScopedPeriodProvider>
  );
}
