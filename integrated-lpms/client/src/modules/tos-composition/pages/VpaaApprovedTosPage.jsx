import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, Inbox } from 'react-feather';
import CoreShell from '../../../shared/CoreShell.jsx';
import TermBar from '../../../shared/TermBar.jsx';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import { ScopedPeriodProvider, usePeriod } from '../../course-assignment/services/period.jsx';
import { DepartmentsAPI, ProgramsAPI } from '../../course-assignment/services/api.js';
import { prettifyLabel } from '../../course-assignment/services/periodLabel.js';
import { partitionByArchive } from '../../course-assignment/services/statusPolicy.js';
import { resolveDeptLogo } from '../../course-assignment/services/deptLogos.js';
import DepartmentRepositoryGrid from '../../course-assignment/components/DepartmentRepositoryGrid.jsx';
import LogoUploadModal from '../../course-assignment/components/LogoUploadModal.jsx';
import ApprovedFileTable from '../components/ApprovedFileTable.jsx';
import DocumentViewerModal from '../components/DocumentViewerModal.jsx';
import { fetchCourses as fetchTosCourses } from '../services/api.js';
import { buildTosExportFiles, revokeExportFiles } from '../utils/exportTos.js';

const ACCENT = '#B91C1C';
const SLATE_900 = '#0F172A';
const SLATE_600 = '#475569';
const SLATE_500 = '#64748B';
const SLATE_200 = '#E2E8F0';

const toIsoDay = (v) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const flattenApprovedTosRows = (courses) => {
  const out = [];
  (Array.isArray(courses) ? courses : []).forEach((c) => {
    const periods = [
      { period: 'Midterm', tos: c.midtermTos },
      { period: 'Finals', tos: c.finalsTos },
    ];
    periods.forEach(({ period, tos }) => {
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
        file_name: `TOS-Report_${String(c.code || '').replace(/[^A-Za-z0-9-]+/g, '')}_${period}.pdf`,
        semester: c.semester || '1st Semester',
        schoolYear: c.schoolYear || '',
        yearLevel: c.yearLevel || '',
        approverName: tos.reviewedByName || c.reviewerName || (c.reviewerRole === 'dean' ? c.deanName : c.programHeadName) || '',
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

function VpaaApprovedTosRepository() {
  const { currentPeriod } = usePeriod();
  const [searchParams, setSearchParams] = useSearchParams();
  const periodId = currentPeriod && currentPeriod.id;
  const periodLabel = currentPeriod ? prettifyLabel(currentPeriod.label) : null;

  const [departments, setDepartments] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [deptsLoading, setDeptsLoading] = useState(false);

  const [approvedRows, setApprovedRows] = useState([]);
  const [tosLoading, setTosLoading] = useState(false);

  const [docFile, setDocFile] = useState(null);
  const [buildingId, setBuildingId] = useState(null);
  const [toast, setToast] = useState('');
  const docFileRef = useRef(null);
  docFileRef.current = docFile;

  useEffect(() => () => { revokeExportFiles(docFileRef.current); }, []);

  const closeDoc = useCallback(() => {
    setDocFile((f) => { revokeExportFiles(f); return null; });
  }, []);

  const refreshDepts = useCallback(() => {
    setDeptsLoading(true);
    Promise.all([
      DepartmentsAPI.list(periodId || undefined).catch(() => []),
      ProgramsAPI.list(periodId || undefined).catch(() => []),
    ])
      .then(([deptRows, progRows]) => {
        const safeDepts = Array.isArray(deptRows) ? deptRows : [];
        setDepartments(partitionByArchive(safeDepts, 'department').main);
        setPrograms(Array.isArray(progRows) ? progRows : []);
      })
      .finally(() => setDeptsLoading(false));
  }, [periodId]);

  useEffect(() => { refreshDepts(); }, [refreshDepts]);

  const loadApprovedTos = useCallback(() => {
    if (!periodId) {
      setApprovedRows([]);
      return;
    }
    let cancelled = false;
    setTosLoading(true);
    fetchTosCourses({ scope: 'vpaa', academicPeriodId: periodId, roleHeader: 'VPAA' })
      .then((courses) => {
        if (!cancelled) setApprovedRows(flattenApprovedTosRows(courses));
      })
      .catch((err) => {
        console.error('Error loading VPAA approved TOS:', err);
        if (!cancelled) setApprovedRows([]);
      })
      .finally(() => {
        if (!cancelled) setTosLoading(false);
      });
    return () => { cancelled = true; };
  }, [periodId]);

  useEffect(() => loadApprovedTos(), [loadApprovedTos]);

  const counts = useMemo(() => {
    const map = {};
    departments.forEach((dept) => {
      map[dept.code] = approvedRows.filter((row) => rowMatchesDept(row, dept)).length;
    });
    return map;
  }, [departments, approvedRows]);

  const totalApproved = useMemo(
    () => Object.values(counts).reduce((sum, n) => sum + n, 0),
    [counts]
  );

  const deptParam = searchParams.get('dept') || '';
  const selectedDept = useMemo(() => {
    if (!deptParam) return null;
    const upper = deptParam.trim().toUpperCase();
    return departments.find((d) => String(d.code || '').trim().toUpperCase() === upper) || null;
  }, [deptParam, departments]);

  const deptRows = useMemo(
    () => (selectedDept ? approvedRows.filter((row) => rowMatchesDept(row, selectedDept)) : []),
    [approvedRows, selectedDept]
  );

  const deptPrograms = useMemo(() => {
    if (!selectedDept) return [];
    const targetId = selectedDept.id ?? selectedDept.dept_id ?? null;
    return programs
      .filter((p) => {
        const pDeptId = p.dept_id ?? p.department_id ?? p.department?.dept_id ?? null;
        if (targetId != null && pDeptId != null && Number(pDeptId) === Number(targetId)) return true;
        const pDeptCode = String(p.department?.code || p.department_code || '').trim().toUpperCase();
        return Boolean(selectedDept.code && pDeptCode === String(selectedDept.code).trim().toUpperCase());
      })
      .map((p) => p.code || p.name)
      .filter(Boolean);
  }, [programs, selectedDept]);

  const [animKey, setAnimKey] = useState(0);
  const goToDept = (dept) => {
    const next = new URLSearchParams(searchParams);
    next.set('dept', dept.code);
    setSearchParams(next, { replace: false });
    setAnimKey((k) => k + 1);
  };
  const backToGrid = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('dept');
    setSearchParams(next, { replace: false });
    setAnimKey((k) => k + 1);
  };

  const [logoDept, setLogoDept] = useState(null);
  const [logoBump, setLogoBump] = useState(0);

  const selectedDeptLogo = useMemo(
    () => (selectedDept ? resolveDeptLogo(selectedDept.code) : null),
    [selectedDept, logoBump]
  );
  const selectedDeptCount = selectedDept ? (counts[selectedDept.code] || 0) : totalApproved;

  const openRow = async (row) => {
    if (buildingId) return;
    setBuildingId(row.id);
    setToast('');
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
      setDocFile(file);
    } catch (err) {
      console.error('Failed to open approved TOS:', err);
      setToast('Could not build the Table of Specifications preview. Please try again.');
    } finally {
      setBuildingId(null);
    }
  };

  return (
    <div style={{
      // No outer padding: the page margin comes from the shell (24px top, 30px sides).
      padding: 0,
      background: '#FFFFFF',
      height: '100%',
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      gap: 16,
    }}>
      {/* Page header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
        <div style={{ minWidth: 0 }}>
          {selectedDept && (
            <button
              type="button"
              onClick={backToGrid}
              style={{
                background: 'transparent', border: 'none', cursor: 'pointer',
                color: SLATE_500, fontSize: 12, fontWeight: 500,
                display: 'inline-flex', alignItems: 'center', gap: 4,
                padding: 0, marginBottom: 6,
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = ACCENT; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = SLATE_500; }}
            >
              <ChevronLeft size={14} /> All Departments
            </button>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {selectedDept && selectedDeptLogo && (
              <div style={{
                width: 34, height: 34, borderRadius: '50%',
                background: '#FFFFFF', border: '1px solid ' + SLATE_200,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                overflow: 'hidden', flexShrink: 0,
              }}>
                <img
                  src={selectedDeptLogo}
                  alt={`${selectedDept.code} logo`}
                  style={{ maxWidth: '86%', maxHeight: '86%', objectFit: 'contain' }}
                />
              </div>
            )}
            <h1 className={titleClass}>
              {selectedDept
                ? `Approved TOS · ${selectedDept.code || selectedDept.name}`
                : 'Approved TOS'}
            </h1>
          </div>
          <div className={subtitleClass}>
            {selectedDept
              ? `${selectedDept.name || ''} · Showing Table of Specifications approved for ${periodLabel || 'this term'}.`
              : 'Approved Table of Specifications submissions, organized by department. Click a card to view its files.'}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, flexShrink: 0 }}>
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            fontSize: 12, color: SLATE_500, fontWeight: 500,
            background: '#FFFFFF', border: '1px solid ' + SLATE_200,
            borderRadius: 9999, padding: '6px 12px',
          }}>
            <Inbox size={12} />
            <strong style={{ color: SLATE_900 }}>{selectedDeptCount}</strong>{' '}
            approved {selectedDeptCount === 1 ? 'file' : 'files'} this term
          </div>
        </div>
      </div>

      {/* Current Term selector matching Approved Learning Plans */}
      <TermBar compact style={{ marginBottom: 0 }} />

      {/* Body — cross-fades between Department Grid and ApprovedFileTable */}
      <div
        key={selectedDept ? `dept-${selectedDept.code}-${animKey}` : `grid-${animKey}`}
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          animation: 'ovpaaRepoFade 220ms ease',
        }}
      >
        {!selectedDept && !tosLoading && totalApproved === 0 && departments.length > 0 && (
          <div role="status" style={{ marginBottom: 12, padding: '10px 14px', borderRadius: 8, background: '#F8FAFC', border: '1px solid ' + SLATE_200, color: SLATE_600, fontSize: 13 }}>
            No approved Table of Specifications yet for {periodLabel || 'this term'}.
          </div>
        )}
        {!selectedDept ? (
          <DepartmentRepositoryGrid
            departments={departments}
            counts={counts}
            onOpen={goToDept}
            onInsertLogo={(d) => setLogoDept(d)}
            logoRefreshKey={logoBump}
            unitLabel={{ singular: 'file', plural: 'files' }}
            emptyMessage={
              deptsLoading
                ? 'Loading departments…'
                : 'Add departments on the Department List page to populate this repository.'
            }
          />
        ) : (
          <ApprovedFileTable
            rows={deptRows}
            programs={deptPrograms}
            onView={openRow}
            busyId={buildingId}
          />
        )}
      </div>

      {logoDept && (
        <LogoUploadModal
          dept={logoDept}
          departments={departments}
          onClose={() => setLogoDept(null)}
          onSaved={() => setLogoBump((n) => n + 1)}
        />
      )}

      {docFile && (
        <DocumentViewerModal
          file={docFile}
          kind="Table of Specifications"
          onClose={closeDoc}
        />
      )}

      {toast && (
        <div role="alert" style={{
          position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 120,
          maxWidth: 'calc(100vw - 32px)', display: 'flex', alignItems: 'center', gap: 12,
          background: '#7F1D1D', color: '#FFFFFF', borderRadius: 10, padding: '10px 14px',
          fontSize: 13, fontWeight: 500, boxShadow: '0 12px 28px rgba(15,23,42,0.25)',
        }}>
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast('')}
            aria-label="Dismiss"
            style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: 2 }}
          >
            ×
          </button>
        </div>
      )}

      <style>{
        '@keyframes ovpaaRepoFade {' +
        '  from { opacity: 0; transform: translateY(6px); }' +
        '  to   { opacity: 1; transform: translateY(0);   }' +
        '}' +
        '@keyframes aftSpin { to { transform: rotate(360deg); } }'
      }</style>
    </div>
  );
}

export default function VpaaApprovedTosPage() {
  return (
    <CoreShell scope="course-assignment">
      <ScopedPeriodProvider>
        <VpaaApprovedTosRepository />
      </ScopedPeriodProvider>
    </CoreShell>
  );
}
