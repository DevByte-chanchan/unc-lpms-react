import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Clock,
  Edit2,
  FileText,
  Layers,
  Link2,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  ScopedPeriodProvider,
  usePeriod,
} from '../../../../modules/course-assignment/services/period.jsx';
import {
  CoursesAPI,
  CurriculaAPI,
  ProgramsAPI,
} from '../../../../modules/course-assignment/services/api.js';
import { useCurrentUser } from '../../../../modules/course-assignment/services/currentUser.jsx';
import {
  courseSemesterOf,
  periodSemesterOf,
} from '../../../../modules/course-assignment/services/courseTerm.js';
import {
  shortEffectivity,
  useProgramOfStudy,
} from '../../../../modules/course-assignment/services/programOfStudy.js';
import {
  ProgramOfStudyFiles,
  ProgramOfStudyReconcile,
} from '../../../../modules/course-assignment/components/ProgramOfStudyPreview.jsx';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MBone, MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import { MobileUndoUploadButton } from '../components/MobileUndoUploadButton.jsx';
import { MobileBulkUploadFlow } from '../components/MobileBulkUploadFlow.jsx';
import {
  MobileProgramOfStudySheet,
  MobileProgramSwitcher,
  MobileTermOpenNote,
} from '../components/MobileProgramOfStudySheet.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const YEAR_DEFS = [
  { n: 1, label: '1st Year', long: 'FIRST YEAR' },
  { n: 2, label: '2nd Year', long: 'SECOND YEAR' },
  { n: 3, label: '3rd Year', long: 'THIRD YEAR' },
  { n: 4, label: '4th Year', long: 'FOURTH YEAR' },
];

const SORT_FIELDS = [
  { key: 'code', label: 'Code', get: (c) => c.course_no },
  { key: 'title', label: 'Title', get: (c) => c.course_title },
  { key: 'classification', label: 'Classification', get: (c) => c.classification },
];

const ORD = ['', '1st', '2nd', '3rd', '4th'];

const termLabelOf = (p) =>
  String(p?.label || '')
    .replace(/\bSY\s+/i, '')
    .replace(/(\d{4})-(\d{4})/, '$1–$2');

const termDescription = (c) => {
  const t = c?.course_description ? String(c.course_description).trim() : '';
  return t && !/^Course learning plan for \S+ — .*\.$/.test(t) ? t : '';
};

const classificationColor = (raw) => {
  const s = String(raw || '').toLowerCase().trim();
  if (s.includes('core')) return { bg: '#EFF6FF', text: '#1D4ED8' };
  if (s.includes('professional')) return { bg: '#EEF2FF', text: '#4338CA' };
  if (s.includes('elective')) return { bg: '#FFFBEB', text: '#B45309' };
  if (s.startsWith('ge') || s.includes('general')) return { bg: '#F0FDFA', text: '#0F766E' };
  return { bg: '#F3F4F6', text: '#374151' };
};

const yearLevelNum = (yearLvl) => {
  const s = String(yearLvl || '').toLowerCase();
  if (s.includes('first') || s.includes('1st') || s.trim() === '1') return 1;
  if (s.includes('second') || s.includes('2nd') || s.trim() === '2') return 2;
  if (s.includes('third') || s.includes('3rd') || s.trim() === '3') return 3;
  if (s.includes('fourth') || s.includes('4th') || s.trim() === '4') return 4;
  return null;
};

const yearLabelOf = (n) => (YEAR_DEFS.find((y) => y.n === n) || {}).label || 'Unassigned';

const splitLecLab = (str) => {
  const s = String(str || '');
  const lec = s.match(/(\d+(?:\.\d+)?)\s*(?:hrs?\s*)?lec/i);
  const lab = s.match(/(\d+(?:\.\d+)?)\s*(?:hrs?\s*)?lab/i);
  return { lec: lec ? lec[1] : '', lab: lab ? lab[1] : '' };
};

const numberRows = (n) => [
  {
    label: 'Credit units',
    value: n.credit_units,
    how: n.non_credit ? "Non-credit: units don't count, hours do" : `${n.lec} lec + ${n.lab} lab units`,
  },
  {
    label: 'Hrs / week',
    value: n.hrs_per_week,
    how: n.hrs_source === 'program_of_study' ? 'From Program of Study' : `${n.lec} lec + ${n.lab} lab × 3`,
  },
  { label: 'Total hours', value: n.total_hours, how: `${n.hrs_per_week} hrs/wk × ${n.weeks_per_semester} wks` },
  {
    label: 'Exam hours',
    value: n.exam_hours,
    how: n.lab > 0 ? 'With lab: 5 midterm + 5 final' : 'Lecture only: 3 midterm + 3 final',
  },
  { label: 'Topic hours', value: n.topic_hours, how: `${n.total_hours} total − ${n.exam_hours} exam` },
];

function MobileCurriculumMappingCard({ programId, periodId, refreshKey, onChanged }) {
  const [data, setData] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!programId || !periodId) {
      setData(null);
      return;
    }
    let off = false;
    CurriculaAPI.get(programId, periodId)
      .then((d) => {
        if (!off) {
          setData(d);
          setDraft(d.mapping || {});
        }
      })
      .catch(() => {
        if (!off) setData(null);
      });
    return () => {
      off = true;
    };
  }, [programId, periodId, refreshKey]);

  if (!data?.revisions?.length) return null;

  const dirty = [1, 2, 3, 4].some((y) => String(draft[y] || '') !== String((data.mapping || {})[y] || ''));

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await CurriculaAPI.setMapping(programId, periodId, draft);
      setData(updated);
      setDraft(updated.mapping || {});
      setSheetOpen(false);
      mobileToast('Curriculum mapping updated for this term.', 'success');
      if (onChanged) onChanged(updated);
    } catch (err) {
      setError(err?.message || 'Could not update curriculum mapping.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className={styles.entityCard} style={{ padding: 12, gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#374151', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Layers size={14} aria-hidden="true" /> Curriculum per Year Level
          </span>
          {data.editable && (
            <button
              type="button"
              onClick={() => {
                setDraft(data.mapping || {});
                setError('');
                setSheetOpen(true);
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#C81E1E',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                padding: '4px 6px',
              }}
            >
              Change
            </button>
          )}
        </div>
        <div className={styles.chipRow}>
          {(data.summary || []).map((g) => (
            <span
              key={g.years}
              className={styles.statusPill}
              style={{ background: '#F8FAFC', color: '#334155', border: '1px solid #E2E8F0' }}
            >
              {g.years} · {g.revision}
              {g.cmo ? ` · ${g.cmo}` : ''}
            </span>
          ))}
        </div>
      </div>

      <BottomSheet
        open={sheetOpen}
        onClose={() => !saving && setSheetOpen(false)}
        title="Curriculum per Year Level"
        subtitle="Applies to this term only; changing a year rewrites its offerings from that revision"
        preventDismiss={saving}
        footer={
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              disabled={saving}
              onClick={() => setSheetOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              disabled={!dirty || saving}
              onClick={handleSave}
            >
              {saving ? (
                <>
                  <MShimmerBar inline width={24} label="Saving…" />
                  <span>Saving…</span>
                </>
              ) : (
                'Save Mapping'
              )}
            </button>
          </div>
        }
      >
        <div className={styles.formStack}>
          {error && <MobileAlert tone="error">{error}</MobileAlert>}
          {[1, 2, 3, 4].map((y) => (
            <div key={y} className={styles.fieldGroup}>
              <label htmlFor={`m-curr-yr-${y}`} className={styles.fieldLabel}>
                {ORD[y]} Year
              </label>
              <select
                id={`m-curr-yr-${y}`}
                className={styles.select}
                value={draft[y] || ''}
                disabled={saving}
                onChange={(e) => setDraft((d) => ({ ...d, [y]: Number(e.target.value) }))}
              >
                {data.revisions.map((r) => (
                  <option key={r.curriculum_id} value={r.curriculum_id}>
                    {r.label}
                    {r.cmo ? ` · ${r.cmo}` : ''}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </BottomSheet>
    </>
  );
}

function MobileCourseOfferingsContent() {
  const {
    currentPeriod,
    isCurrentTermActive,
    setCurrentPeriodId,
    periodsLoaded,
  } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;
  const { name: userName, facultyId, facultyLoaded } = useCurrentUser();

  const [courses, setCourses] = useState([]);
  const [archivedCourses, setArchivedCourses] = useState([]);
  const [coursesFor, setCoursesFor] = useState(null);
  const [coursesError, setCoursesError] = useState('');
  const coursesForRef = useRef(null);
  coursesForRef.current = coursesFor;

  const [myPrograms, setMyPrograms] = useState([]);
  const [programsLoaded, setProgramsLoaded] = useState(false);
  const [selectedProgramId, setSelectedProgramId] = useState(null);

  const [selectedYear, setSelectedYear] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [requisites, setRequisites] = useState(null);
  const [reference, setReference] = useState(null);
  const [prereqOptions, setPrereqOptions] = useState([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState('code');
  const [sortDir, setSortDir] = useState('asc');

  // Jump across terms via prerequisite chips
  const jumpRef = useRef(null);
  const [jumpNote, setJumpNote] = useState(null);

  // Description editing & Archive confirm
  const [descEditing, setDescEditing] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [descSaving, setDescSaving] = useState(false);
  const [descError, setDescError] = useState('');
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveSheetOpen, setArchiveSheetOpen] = useState(false);
  const [restoreBusyId, setRestoreBusyId] = useState(null);

  // Program of Study & Upload flow
  const [refreshTick, setRefreshTick] = useState(0);
  const [uploadCount, setUploadCount] = useState(0);
  const [posViewer, setPosViewer] = useState(null);
  const [showUpload, setShowUpload] = useState(false);
  const [pickedFile, setPickedFile] = useState(null);
  const [pendingFile, setPendingFile] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadResult, setUploadResult] = useState(null);
  const [posDecisions, setPosDecisions] = useState({});
  const [resolveRows, setResolveRows] = useState(null);
  const [yearChoices, setYearChoices] = useState({});
  const [uploading, setUploading] = useState(false);
  const uploadInputRef = useRef(null);
  const resolverRef = useRef(null);

  // Load Head's programs
  useEffect(() => {
    if (!periodId || !facultyLoaded) {
      setMyPrograms([]);
      setProgramsLoaded(false);
      return undefined;
    }
    let cancelled = false;
    setProgramsLoaded(false);
    ProgramsAPI.listForHead(periodId, { headId: facultyId, headName: userName })
      .then((rows) => {
        if (!cancelled) {
          setMyPrograms(Array.isArray(rows) ? rows : []);
          setProgramsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMyPrograms([]);
          setProgramsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [periodId, facultyLoaded, facultyId, userName]);

  useEffect(() => {
    setSelectedProgramId((prev) =>
      prev && myPrograms.some((p) => p.id === prev) ? prev : myPrograms[0]?.id ?? null
    );
  }, [myPrograms]);

  const currentProgram = useMemo(
    () => myPrograms.find((p) => p.id === selectedProgramId) || null,
    [myPrograms, selectedProgramId]
  );

  const posState = useProgramOfStudy({ programId: selectedProgramId }, refreshTick);
  const noProgramAssigned = Boolean(periodId && facultyLoaded && programsLoaded && myPrograms.length === 0);

  const refresh = useCallback(() => {
    setRefreshTick((n) => n + 1);
    if (!periodId) {
      setCourses([]);
      setArchivedCourses([]);
      return;
    }
    const key = `${periodId}|${selectedProgramId}`;
    CoursesAPI.list(periodId, selectedProgramId)
      .then((rows) => {
        setCourses(Array.isArray(rows) ? rows : []);
        setCoursesFor(key);
        setCoursesError('');
      })
      .catch((err) => {
        if (coursesForRef.current !== key) setCourses([]);
        setCoursesFor(key);
        setCoursesError(err?.message || 'Could not load courses.');
      });
    CoursesAPI.listArchived(periodId, selectedProgramId)
      .then((rows) => setArchivedCourses(Array.isArray(rows) ? rows : []))
      .catch(() => {});
  }, [periodId, selectedProgramId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!periodId) {
      setPrereqOptions([]);
      return;
    }
    let cancelled = false;
    CoursesAPI.prereqOptions(periodId)
      .then((r) => {
        if (!cancelled) setPrereqOptions(Array.isArray(r?.courses) ? r.courses : []);
      })
      .catch(() => {
        if (!cancelled) setPrereqOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [periodId]);

  useEffect(() => {
    const jump = jumpRef.current;
    if (jump && Number(jump.periodId) === Number(periodId)) {
      jumpRef.current = null;
      setSelectedId(jump.courseId);
      return;
    }
    setSelectedId(null);
    setSelectedYear(null);
    setJumpNote(null);
  }, [periodId]);

  useEffect(() => {
    setReference(null);
    setDescEditing(false);
    setDescError('');
  }, [selectedId, periodId]);

  useEffect(() => {
    if (selectedId == null) {
      setDetail(null);
      setRequisites(null);
      return undefined;
    }
    let cancelled = false;
    CoursesAPI.get(selectedId, periodId, selectedProgramId)
      .then((row) => {
        if (!cancelled) setDetail(row);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      });
    CoursesAPI.requisites(selectedId, periodId, selectedProgramId)
      .then((r) => {
        if (!cancelled) setRequisites(r);
      })
      .catch(() => {
        if (!cancelled) setRequisites(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, periodId, selectedProgramId]);

  const coursesPending =
    !periodsLoaded ||
    Boolean(
      periodId &&
        (!facultyLoaded ||
          !programsLoaded ||
          (!noProgramAssigned && (!selectedProgramId || coursesFor !== `${periodId}|${selectedProgramId}`)))
    );

  const termSem = periodSemesterOf(currentPeriod);
  const termCourses = useMemo(
    () => courses.filter((c) => courseSemesterOf(c) === termSem),
    [courses, termSem]
  );
  const archivedInTerm = useMemo(
    () => archivedCourses.filter((c) => courseSemesterOf(c) === termSem),
    [archivedCourses, termSem]
  );

  const byYear = useMemo(() => {
    const m = { 0: [], 1: [], 2: [], 3: [], 4: [] };
    termCourses.forEach((c) => {
      const y = yearLevelNum(c.year_lvl) ?? 0;
      m[y].push(c);
    });
    return m;
  }, [termCourses]);

  const summarizeYear = (list) => {
    let lec = 0;
    let lab = 0;
    let hrs = 0;
    list.forEach((c) => {
      const parts = splitLecLab(c.credit);
      lec += Number(parts.lec) || 0;
      lab += Number(parts.lab) || 0;
      hrs += (c.numbers && Number(c.numbers.hrs_per_week)) || 0;
    });
    return { lec, lab, hrs };
  };

  const visibleCourses = useMemo(() => {
    let rows = termCourses.filter((c) => (yearLevelNum(c.year_lvl) ?? 0) === selectedYear);
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      rows = rows.filter((c) =>
        [c.course_no, c.course_title, c.classification, c.classification_group]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      );
    }
    const field = SORT_FIELDS.find((f) => f.key === sortField) || SORT_FIELDS[0];
    return [...rows].sort((a, b) => {
      const cmp = String(field.get(a) || '').localeCompare(String(field.get(b) || ''), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      return sortDir === 'desc' ? -cmp : cmp;
    });
  }, [termCourses, selectedYear, searchQuery, sortField, sortDir]);

  const headerCourse =
    reference || (selectedId != null ? courses.find((c) => c.course_id === selectedId) || detail : null);
  const canEditCourse = isCurrentTermActive && !reference;

  const openRequisite = async (item) => {
    if (!item || item.kind !== 'course') return;
    if (item.source === 'term' && item.course_id) {
      setReference(null);
      setSelectedId(Number(item.course_id));
      return;
    }
    if (item.source === 'other-term' && item.course_id && item.period) {
      const from = headerCourse
        ? {
            periodId,
            courseId: selectedId,
            code: headerCourse.course_no,
            label: currentPeriod ? termLabelOf(currentPeriod) : '',
          }
        : null;
      setJumpNote({ label: item.period.label, writable: item.period.writable, back: from });
      jumpRef.current = { periodId: item.period.id, courseId: Number(item.course_id) };
      setCurrentPeriodId(item.period.id);
      return;
    }
    if (['curriculum', 'catalog', 'course'].includes(item.source)) {
      try {
        const ref = await CoursesAPI.reference(item.code, selectedProgramId);
        if (ref) setReference({ ...ref, course_id: null });
      } catch {
        // Not found in reference catalog
      }
    }
  };

  const handleSaveDescription = async () => {
    if (!headerCourse || descSaving) return;
    setDescSaving(true);
    setDescError('');
    try {
      await CoursesAPI.update(headerCourse.course_id, {
        course_description: descDraft,
        period_id: periodId,
        program_id: selectedProgramId,
      });
      setDescEditing(false);
      mobileToast('Course description saved for this term.', 'success');
      refresh();
    } catch (err) {
      setDescError(err?.message || 'Could not save description.');
    } finally {
      setDescSaving(false);
    }
  };

  const handleArchiveCourse = async () => {
    if (!archiveTarget || archiveBusy) return;
    setArchiveBusy(true);
    try {
      await CoursesAPI.update(archiveTarget.course_id, {
        archived: true,
        period_id: periodId,
        program_id: selectedProgramId,
      });
      mobileToast(`${archiveTarget.course_no} archived for this term.`, 'success');
      if (selectedId === archiveTarget.course_id) {
        setSelectedId(null);
        setDetail(null);
      }
      setArchiveTarget(null);
      refresh();
    } catch (err) {
      mobileToast(err?.message || 'Could not archive course.', 'warning');
      setArchiveTarget(null);
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleRestoreCourse = async (c) => {
    if (!c || restoreBusyId) return;
    setRestoreBusyId(c.course_id);
    try {
      await CoursesAPI.update(c.course_id, {
        archived: false,
        period_id: periodId,
        program_id: selectedProgramId,
      });
      mobileToast(`${c.course_no} restored to offerings.`, 'success');
      refresh();
    } finally {
      setRestoreBusyId(null);
    }
  };

  // Multi-file upload picker (PDFs or 1 workbook/spreadsheet)
  const pickFiles = (list) => {
    const files = Array.from(list || []);
    if (!files.length) return;
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name));
    setUploadError('');
    if (pdfs.length && pdfs.length !== files.length) {
      setUploadError('Pick either Program of Study PDFs or one spreadsheet, not both.');
      return;
    }
    if (pdfs.length) {
      if (pdfs.length > 4) {
        setUploadError('Pick at most 4 PDFs.');
        return;
      }
      setPickedFile({ name: pdfs.map((f) => f.name).join(' + '), files: pdfs, isPdf: true });
      return;
    }
    if (files.length > 1) {
      setUploadError('Pick one spreadsheet at a time.');
      return;
    }
    setPickedFile(files[0]);
  };

  const commitCourses = (f, preview) =>
    new Promise((resolve, reject) => {
      if (preview?.programOfStudy) {
        const archive = (preview.programOfStudy.reconcile || [])
          .filter((r) => (posDecisions[r.course_id] || r.decision) === 'archive')
          .map((r) => r.course_id);
        CoursesAPI.uploadCommit(f, periodId, { programId: selectedProgramId, archive }).then(
          resolve,
          reject
        );
        return;
      }
      const unresolved = Array.isArray(preview?.unassigned) ? preview.unassigned : [];
      if (unresolved.length === 0) {
        CoursesAPI.uploadCommit(f, periodId, { programId: selectedProgramId }).then(resolve, reject);
        return;
      }
      const init = {};
      unresolved.forEach((u) => {
        init[u.course_no] = '';
      });
      setYearChoices(init);
      setResolveRows(unresolved);
      resolverRef.current = { resolve, reject, file: f };
    });

  const confirmResolveYears = async () => {
    const pending = resolverRef.current;
    if (!pending || uploading || !resolveRows) return;
    const yearLevelOverrides = {};
    const skipCodes = [];
    resolveRows.forEach((u) => {
      const c = yearChoices[u.course_no];
      if (c === 'SKIP') skipCodes.push(u.course_no);
      else if (c) yearLevelOverrides[u.course_no] = c;
    });
    setUploading(true);
    setUploadError('');
    try {
      const r = await CoursesAPI.uploadCommit(pending.file, periodId, {
        yearLevelOverrides,
        skipCodes,
        programId: selectedProgramId,
      });
      resolverRef.current = null;
      setResolveRows(null);
      setYearChoices({});
      pending.resolve(r);
    } catch (err) {
      setUploadError(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const cancelResolveYears = () => {
    if (uploading) return;
    const pending = resolverRef.current;
    resolverRef.current = null;
    setResolveRows(null);
    setYearChoices({});
    if (pending) pending.reject(new Error('Year levels not set — nothing was imported.'));
  };

  const closeUpload = () => {
    if (uploading) return;
    const pending = resolverRef.current;
    resolverRef.current = null;
    if (pending) pending.reject(new Error('Import cancelled.'));
    setShowUpload(false);
    setPickedFile(null);
    setUploadError('');
    setUploadResult(null);
    setResolveRows(null);
    setYearChoices({});
    setPendingFile(null);
    if (uploadInputRef.current) uploadInputRef.current.value = '';
  };

  const programCode = currentProgram?.code || null;
  const programName = currentProgram?.name || null;
  const unresolvedCount = (resolveRows || []).filter((u) => !yearChoices[u.course_no]).length;

  // Dynamic MobileShell header back navigation for Year Detail & Course Detail
  const inDetail = Boolean(selectedId != null || reference);
  const inYear = !inDetail && selectedYear != null;

  const shellBack = inDetail
    ? () => (reference ? setReference(null) : setSelectedId(null))
    : inYear
      ? () => {
          setSelectedYear(null);
          setSearchQuery('');
        }
      : undefined;

  const shellTitle = inDetail
    ? headerCourse?.course_no || 'Course Details'
    : inYear
      ? yearLabelOf(selectedYear)
      : programCode
        ? `${programCode}: Course Offerings`
        : 'Course Offerings';

  const shellSubtitle = inDetail
    ? headerCourse?.course_title
    : inYear
      ? `${byYear[selectedYear]?.length || 0} courses in ${currentPeriod ? termLabelOf(currentPeriod) : 'this term'}`
      : programName || 'Manage term curriculum offerings and Program of Study documents.';

  const posDoc = posState.data?.active?.[0] || null;
  const posMetaParts = posDoc
    ? [
        posDoc.revision ? `Rev ${posDoc.revision}` : null,
        posDoc.cmo,
        posDoc.effectivity ? `Effective ${shortEffectivity(posDoc.effectivity)}` : null,
      ].filter(Boolean)
    : [];

  return (
    <MobileShell
      title={shellTitle}
      topBarTitle={inDetail ? headerCourse?.course_no || 'Course' : 'Course Offerings'}
      subtitle={shellSubtitle}
      onBack={shellBack}
    >
      <div className={styles.pageStack}>
        {/* LEVEL 3: COURSE DETAIL VIEW */}
        {inDetail && headerCourse ? (
          <>
            {!reference && jumpNote && (
              <MobileAlert tone="info">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span>
                    From <strong>{jumpNote.label}</strong>
                    {!jumpNote.writable ? ' (view only)' : ''}
                  </span>
                  {jumpNote.back && (
                    <button
                      type="button"
                      onClick={() => {
                        const back = jumpNote.back;
                        setJumpNote(null);
                        jumpRef.current = { periodId: back.periodId, courseId: back.courseId };
                        setCurrentPeriodId(back.periodId);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'inherit',
                        fontWeight: 700,
                        textDecoration: 'underline',
                        cursor: 'pointer',
                      }}
                    >
                      Back to {jumpNote.back.code}
                    </button>
                  )}
                </div>
              </MobileAlert>
            )}

            {reference && (
              <MobileAlert tone="info">
                {reference.source === 'curriculum'
                  ? `From Program of Study${reference.revision ? ` Rev ${String(reference.revision).replace(/^0+(?=\d)/, '')}` : ''} · view only`
                  : reference.shared
                    ? 'Shared course (GE / PE / NSTP) · catalog reference'
                    : "Another program's course · catalog reference"}
              </MobileAlert>
            )}

            {/* Metadata Card */}
            <article className={styles.entityCard}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <span className={styles.codeBadge}>{headerCourse.course_no}</span>
                  <h2 className={styles.cardTitle} style={{ marginTop: 8, fontSize: 18 }}>
                    {headerCourse.course_title}
                  </h2>
                </div>
              </div>

              <div className={styles.infoList}>
                <div className={styles.infoRow}>
                  <span className={styles.infoLabel}>Credit</span>
                  <span className={styles.infoValue}>{headerCourse.credit || '—'}</span>
                </div>
                <div className={styles.infoRow}>
                  <span className={styles.infoLabel}>Contact Hrs</span>
                  <span className={styles.infoValue}>{headerCourse.contact_hrs || '—'}</span>
                </div>
                <div className={styles.infoRow}>
                  <span className={styles.infoLabel}>Classification</span>
                  <span className={styles.infoValue}>
                    {headerCourse.classification_group
                      ? `${headerCourse.classification} (${headerCourse.classification_group})`
                      : headerCourse.classification || '—'}
                  </span>
                </div>
                <div className={styles.infoRow}>
                  <span className={styles.infoLabel}>CMO</span>
                  <span className={styles.infoValue}>{headerCourse.cmo || '—'}</span>
                </div>
                <div className={styles.infoRow}>
                  <span className={styles.infoLabel}>Year Level</span>
                  <span className={styles.infoValue}>{headerCourse.year_lvl || '—'}</span>
                </div>
                <div className={styles.infoRow}>
                  <span className={styles.infoLabel}>Term</span>
                  <span className={styles.infoValue}>{headerCourse.term || '—'}</span>
                </div>
              </div>

              {!reference && detail?.source && (
                <div style={{ paddingTop: 8, borderTop: '1px solid #EEF0F3', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, color: '#4B5563' }}>
                    Source: Program of Study{detail.source.revision ? ` Rev ${detail.source.revision}` : ''}
                    {detail.source.part_label ? ` · ${detail.source.part_label}` : ''}
                  </span>
                  {posState.data && (
                    <button
                      type="button"
                      onClick={() => setPosViewer({ part: detail.source.part_label })}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#C81E1E',
                        fontWeight: 700,
                        fontSize: 13.5,
                        cursor: 'pointer',
                      }}
                    >
                      View PDF
                    </button>
                  )}
                </div>
              )}

              {canEditCourse && (
                <div className={styles.cardFooter}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnDanger} ${styles.btnFull}`}
                    onClick={() => setArchiveTarget(headerCourse)}
                  >
                    <Archive size={16} aria-hidden="true" />
                    <span>Archive from this term</span>
                  </button>
                </div>
              )}
            </article>

            {/* Description Card */}
            <article className={styles.entityCard}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#6B7280' }}>
                  Description
                </h3>
                {canEditCourse && !descEditing && (
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSecondary}`}
                    style={{ minHeight: 38, padding: '4px 12px', fontSize: 13 }}
                    onClick={() => {
                      setDescDraft(termDescription(headerCourse) || headerCourse.catalog_description || '');
                      setDescEditing(true);
                    }}
                  >
                    <Edit2 size={14} aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                )}
              </div>

              {descEditing ? (
                <div className={styles.formStack}>
                  <textarea
                    className={styles.textarea}
                    rows={6}
                    maxLength={4000}
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                  />
                  <span className={styles.fieldHint}>
                    Saved for {currentPeriod ? currentPeriod.label : 'this term'} only.
                  </span>
                  {descError && <MobileAlert tone="error">{descError}</MobileAlert>}
                  <div className={styles.sheetFooterRow}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                      disabled={descSaving}
                      onClick={() => setDescEditing(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                      disabled={descSaving}
                      onClick={handleSaveDescription}
                    >
                      {descSaving ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: '#1F2937' }}>
                  {termDescription(headerCourse) ||
                    headerCourse.catalog_description || (
                      <span style={{ fontStyle: 'italic', color: '#6B7280' }}>
                        No description available for this course yet.
                      </span>
                    )}
                </p>
              )}
            </article>

            {/* Numbers Grid */}
            {!reference && detail?.numbers && (
              <article className={styles.entityCard}>
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#6B7280' }}>
                  Hours &amp; Units Breakdown
                </h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                  {numberRows(detail.numbers).map((r) => (
                    <div
                      key={r.label}
                      style={{
                        background: '#F8FAFC',
                        border: '1px solid #E5E7EB',
                        borderRadius: 10,
                        padding: 12,
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 600, color: '#6B7280' }}>{r.label}</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: '#111827', marginTop: 2 }}>
                        {r.value}
                      </div>
                      <div style={{ fontSize: 12, color: '#6B7280', marginTop: 2, lineHeight: 1.35 }}>
                        {r.how}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            )}

            {/* Prerequisites */}
            <article className={styles.entityCard}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#6B7280' }}>
                Prerequisites
              </h3>
              {(() => {
                const items = reference
                  ? String(reference.prerequisites_text || '')
                      .split(/[,;|/\n]+/)
                      .map((t) => t.trim())
                      .filter((t) => t && !/^(none|n\/?a|-+)$/i.test(t))
                      .map((t) => ({ kind: 'text', code: t, label: t }))
                  : requisites
                    ? requisites.prerequisites || []
                    : [];
                const coreqs = reference ? [] : requisites?.corequisites || [];

                if (!items.length && !coreqs.length) {
                  return (
                    <p style={{ margin: 0, fontSize: 14.5, fontStyle: 'italic', color: '#6B7280' }}>
                      No prerequisites
                    </p>
                  );
                }
                return (
                  <div className={styles.chipRow}>
                    {items.map((p, i) => {
                      const clickable = p.kind !== 'text' && p.source && p.source !== 'none';
                      return (
                        <button
                          key={`${p.code}-${i}`}
                          type="button"
                          disabled={!clickable}
                          onClick={() => clickable && openRequisite(p)}
                          className={styles.filterPill}
                          style={{
                            borderStyle: p.kind !== 'text' && !clickable ? 'dashed' : 'solid',
                            opacity: p.kind !== 'text' && !clickable ? 0.7 : 1,
                          }}
                        >
                          {p.kind !== 'text' && <Link2 size={14} aria-hidden="true" />}
                          <span>
                            {p.code}
                            {p.title ? ` · ${p.title}` : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </article>
          </>
        ) : (
          /* LEVEL 1 (YEAR OVERVIEW) & LEVEL 2 (YEAR DETAIL) */
          <>
            {!inYear && (
              <>
                <MobileProgramSwitcher
                  currentProgram={currentProgram}
                  myPrograms={myPrograms}
                  selectedProgramId={selectedProgramId}
                  onSelect={(id) => {
                    setSelectedProgramId(id);
                    setSelectedYear(null);
                    setSelectedId(null);
                    setSearchQuery('');
                  }}
                />
                <MobileTermPicker enableNextTerm fullWidth />
                <MobileTermOpenNote what="this semester's course offerings" />
              </>
            )}

            {!isCurrentTermActive && currentPeriod && (
              <MobileAlert tone="warning">
                Read-only: {currentPeriod.label} is a past term. Switch to the current term to make changes.
              </MobileAlert>
            )}

            {noProgramAssigned ? (
              <div className={styles.stateCard}>
                <div className={styles.stateIcon} style={{ background: '#FEF3C7', color: '#B45309' }}>
                  <AlertTriangle size={24} aria-hidden="true" />
                </div>
                <h2 className={styles.stateTitle}>No program assigned for this term</h2>
                <p className={styles.stateText}>
                  Ask your Dean to assign you as Program Head, or switch to a term where you&apos;re
                  assigned.
                </p>
              </div>
            ) : (
              <>
                {/* Overview Controls: Program of Study + Curriculum Mapping + Upload/Archive */}
                {!inYear && selectedProgramId && (
                  <>
                    {/* Program of Study Card */}
                    <div className={styles.entityCard} style={{ padding: 12, gap: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 13.5, fontWeight: 700, color: '#111827', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <FileText size={15} color="#6B7280" aria-hidden="true" />
                          Program of Study
                        </span>
                        {posDoc ? (
                          <button
                            type="button"
                            onClick={() => setPosViewer({ part: null })}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: '#C81E1E',
                              fontSize: 13.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              padding: '4px 6px',
                            }}
                          >
                            View
                          </button>
                        ) : isCurrentTermActive && periodId ? (
                          <button
                            type="button"
                            onClick={() => setShowUpload(true)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: '#C81E1E',
                              fontSize: 13.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              padding: '4px 6px',
                            }}
                          >
                            Upload
                          </button>
                        ) : null}
                      </div>
                      <div style={{ fontSize: 13, color: '#6B7280' }}>
                        {posDoc
                          ? posMetaParts.join(' · ') || posDoc.original_name
                          : 'No Program of Study uploaded yet.'}
                      </div>
                    </div>

                    <MobileCurriculumMappingCard
                      programId={selectedProgramId}
                      periodId={periodId}
                      refreshKey={refreshTick}
                      onChanged={refresh}
                    />
                  </>
                )}

                {/* Upload / Undo / Archived Toolbar */}
                {(isCurrentTermActive || archivedInTerm.length > 0) && (
                  <div className={styles.actionRow}>
                    {isCurrentTermActive && (
                      <>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnPrimary}`}
                          disabled={!periodId}
                          onClick={() => setShowUpload(true)}
                        >
                          <Upload size={16} aria-hidden="true" />
                          <span>Bulk Upload</span>
                        </button>
                        <MobileUndoUploadButton
                          entity="courses"
                          periodId={periodId}
                          disabled={!periodId}
                          refreshKey={uploadCount}
                          onUndone={refresh}
                          hideWhenEmpty
                        />
                      </>
                    )}
                    {periodId && archivedInTerm.length > 0 && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        onClick={() => setArchiveSheetOpen(true)}
                      >
                        <Archive size={16} aria-hidden="true" />
                        <span>Archived ({archivedInTerm.length})</span>
                      </button>
                    )}
                  </div>
                )}

                {coursesError && termCourses.length > 0 && (
                  <MobileAlert tone="error">Couldn&apos;t refresh courses ({coursesError}).</MobileAlert>
                )}

                {coursesPending ? (
                  <MCardSkeleton count={4} />
                ) : !inYear ? (
                  /* LEVEL 1: YEAR CARDS */
                  termCourses.length === 0 ? (
                    <div className={styles.stateCard}>
                      <div className={styles.stateIcon}>
                        <BookOpen size={24} aria-hidden="true" />
                      </div>
                      <h2 className={styles.stateTitle}>
                        {coursesError
                          ? "Couldn't load courses"
                          : `No courses for ${programCode || 'your program'} yet`}
                      </h2>
                      <p className={styles.stateText}>
                        {coursesError ||
                          "Use Bulk Upload to import this term's Program of Study or course list."}
                      </p>
                    </div>
                  ) : (
                    <div className={styles.cardGrid}>
                      {[
                        ...YEAR_DEFS.map((y) => ({ n: y.n, label: y.label })),
                        ...(byYear[0].length > 0 ? [{ n: 0, label: 'Unassigned' }] : []),
                      ].map((y) => {
                        const list = byYear[y.n] || [];
                        const sum = summarizeYear(list);
                        return (
                          <button
                            key={y.n}
                            type="button"
                            className={styles.entityCard}
                            style={{ textAlign: 'left', cursor: 'pointer', padding: 16 }}
                            onClick={() => {
                              setSearchQuery('');
                              setSelectedYear(y.n);
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                              <span style={{ fontSize: 19, fontWeight: 700, color: '#111827' }}>
                                {y.label}
                              </span>
                              <ArrowRight size={18} color="#C81E1E" aria-hidden="true" />
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, width: '100%' }}>
                              {[
                                ['Courses', list.length],
                                ['Units', sum.lec + sum.lab],
                                ['Hrs / Week', sum.hrs],
                                ['Lec / Lab', `${sum.lec} / ${sum.lab}`],
                              ].map(([lbl, val]) => (
                                <div
                                  key={lbl}
                                  style={{
                                    background: '#F8FAFC',
                                    border: '1px solid #E5E7EB',
                                    borderRadius: 10,
                                    padding: '10px 12px',
                                  }}
                                >
                                  <div style={{ fontSize: 11.5, fontWeight: 600, color: '#6B7280', textTransform: 'uppercase' }}>
                                    {lbl}
                                  </div>
                                  <div style={{ fontSize: 19, fontWeight: 700, color: '#111827', marginTop: 2 }}>
                                    {val}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )
                ) : (
                  /* LEVEL 2: COURSES IN SELECTED YEAR */
                  <>
                    <section className={`${styles.sectionBlock} ${styles.controlsCard}`} aria-label="Search and sort courses">
                      <div className={styles.searchRow}>
                        <div className={styles.searchWrap}>
                          <span className={styles.searchIcon} aria-hidden="true">
                            <Search size={17} />
                          </span>
                          <input
                            type="search"
                            className={styles.searchInput}
                            placeholder="Search course code or title…"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                          />
                          {searchQuery && (
                            <button
                              type="button"
                              className={styles.searchClearBtn}
                              onClick={() => setSearchQuery('')}
                              aria-label="Clear search"
                            >
                              <X size={16} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          className={styles.iconTouchBtn}
                          onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                          aria-label={sortDir === 'asc' ? 'Sort descending' : 'Sort ascending'}
                        >
                          {sortDir === 'asc' ? <ArrowUp size={18} /> : <ArrowDown size={18} />}
                        </button>
                      </div>

                      <div className={styles.pillRail}>
                        {SORT_FIELDS.map((f) => (
                          <button
                            key={f.key}
                            type="button"
                            className={`${styles.filterPill} ${sortField === f.key ? styles.filterPillActive : ''}`}
                            onClick={() => setSortField(f.key)}
                          >
                            Sort: {f.label}
                          </button>
                        ))}
                      </div>
                    </section>

                    {visibleCourses.length === 0 ? (
                      <div className={styles.stateCard}>
                        <h3 className={styles.stateTitle}>No matching courses</h3>
                        <p className={styles.stateText}>
                          {searchQuery
                            ? `Nothing matches "${searchQuery}".`
                            : `No courses listed for ${yearLabelOf(selectedYear)}.`}
                        </p>
                      </div>
                    ) : (
                      <div className={styles.cardGrid}>
                        {visibleCourses.map((c) => {
                          const cc = c.classification ? classificationColor(c.classification) : null;
                          return (
                            <button
                              key={c.course_id}
                              type="button"
                              className={styles.entityCard}
                              style={{ textAlign: 'left', cursor: 'pointer' }}
                              onClick={() => setSelectedId(c.course_id)}
                            >
                              <div className={styles.cardHeader} style={{ width: '100%' }}>
                                <span className={styles.codeBadge}>{c.course_no}</span>
                                {cc && (
                                  <span
                                    className={styles.statusPill}
                                    style={{ background: cc.bg, color: cc.text }}
                                  >
                                    {c.classification}
                                  </span>
                                )}
                              </div>
                              <div className={styles.cardTitle}>{c.course_title}</div>
                              <div className={styles.chipRow}>
                                {c.credit && (
                                  <span
                                    className={styles.statusPill}
                                    style={{ background: '#F8FAFC', color: '#334155', border: '1px solid #E2E8F0' }}
                                  >
                                    <Layers size={12} aria-hidden="true" /> {c.credit}
                                  </span>
                                )}
                                {c.numbers && (
                                  <span
                                    className={styles.statusPill}
                                    style={{ background: '#F8FAFC', color: '#334155', border: '1px solid #E2E8F0' }}
                                  >
                                    <Clock size={12} aria-hidden="true" /> {c.numbers.credit_units} u ·{' '}
                                    {c.numbers.hrs_per_week} hrs/wk
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* Multi-file Upload Picker / Post-Import Summary Sheet */}
      <BottomSheet
        open={showUpload}
        onClose={closeUpload}
        title={uploadResult ? 'Import Changes Summary' : 'Upload Course Offerings'}
        subtitle={uploadResult ? undefined : 'Program of Study (.xlsx, .docx, PDFs) or course list (.csv)'}
        preventDismiss={uploading}
        footer={
          uploadResult ? (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
              onClick={closeUpload}
            >
              Done
            </button>
          ) : (
            <div className={styles.sheetFooterRow}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                onClick={closeUpload}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                disabled={!pickedFile}
                onClick={() => {
                  if (!pickedFile) return;
                  setShowUpload(false);
                  setUploadError('');
                  setUploadResult(null);
                  setPosDecisions({});
                  setPendingFile(pickedFile);
                }}
              >
                Review File
              </button>
            </div>
          )
        }
      >
        {!uploadResult ? (
          <div className={styles.pageStack}>
            <div
              role="button"
              tabIndex={0}
              className={`${styles.dropzone} ${pickedFile ? styles.dropzoneSelected : ''}`}
              onClick={() => uploadInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  uploadInputRef.current?.click();
                }
              }}
            >
              <Upload size={32} color={pickedFile ? '#14171F' : '#6B7280'} aria-hidden="true" />
              <div style={{ fontSize: 15, fontWeight: 600, color: '#111827', overflowWrap: 'anywhere' }}>
                {pickedFile ? pickedFile.name : 'Tap to choose file(s)'}
              </div>
              <div style={{ fontSize: 13, color: '#6B7280' }}>
                .xlsx, .docx, Program of Study PDFs (up to 4), or .csv
              </div>
              <input
                ref={uploadInputRef}
                type="file"
                multiple
                accept=".pdf,.csv,.xlsx,.xls,.docx"
                style={{ display: 'none' }}
                onChange={(e) => pickFiles(e.target.files)}
              />
            </div>
            {uploadError && <MobileAlert tone="error">{uploadError}</MobileAlert>}
          </div>
        ) : (
          <div className={styles.pageStack}>
            <div style={{ fontSize: 15, color: '#374151', lineHeight: 1.5 }}>
              <strong style={{ color: '#047857' }}>{uploadResult.inserted}</strong> added ·{' '}
              <strong style={{ color: '#1D4ED8' }}>{uploadResult.updated}</strong> updated ·{' '}
              <strong style={{ color: '#92400E' }}>{uploadResult.skipped}</strong> skipped
            </div>
            {uploadResult.termSummary && <MobileAlert tone="info">{uploadResult.termSummary}</MobileAlert>}
          </div>
        )}
      </BottomSheet>

      {/* Set Year Levels Reconciliation Sheet (stacked over Bulk Upload at zIndex 3500) */}
      <FullScreenSheet
        open={Boolean(resolveRows && resolveRows.length > 0)}
        onClose={cancelResolveYears}
        title="Set Year Levels"
        subtitle={`${unresolvedCount} remaining`}
        zIndex={3500}
        preventDismiss={uploading}
        footer={
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              disabled={uploading}
              onClick={cancelResolveYears}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              disabled={uploading || unresolvedCount > 0}
              onClick={confirmResolveYears}
            >
              {uploading ? 'Importing…' : 'Confirm & Import'}
            </button>
          </div>
        }
      >
        <div className={styles.pageStack}>
          {uploadError && <MobileAlert tone="error">{uploadError}</MobileAlert>}
          {(resolveRows || []).map((u) => {
            const choice = yearChoices[u.course_no] || '';
            return (
              <div key={u.course_no} className={styles.entityCard}>
                <div>
                  <div className={styles.cardTitle}>{u.course_no}</div>
                  <div className={styles.cardSub}>{u.course_title}</div>
                </div>
                <div className={styles.pillRail}>
                  {YEAR_DEFS.map((y) => (
                    <button
                      key={y.n}
                      type="button"
                      className={`${styles.filterPill} ${choice === y.long ? styles.filterPillActive : ''}`}
                      onClick={() => setYearChoices((p) => ({ ...p, [u.course_no]: y.long }))}
                    >
                      {y.label.replace(' Year', ' Yr')}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`${styles.filterPill} ${choice === 'SKIP' ? styles.filterPillActive : ''}`}
                    onClick={() => setYearChoices((p) => ({ ...p, [u.course_no]: 'SKIP' }))}
                  >
                    Don&apos;t import
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </FullScreenSheet>

      {/* Bulk Upload Preview & Commit */}
      <MobileBulkUploadFlow
        key={`courses-preview-${String(selectedProgramId)}`}
        file={pendingFile}
        entity="courses"
        periodId={periodId}
        title="Review Course Offerings"
        preview={(f) => CoursesAPI.uploadPreview(f, periodId, selectedProgramId)}
        commit={commitCourses}
        renderBefore={(data) => <ProgramOfStudyFiles data={data} files={pendingFile?.files} />}
        renderAfter={(data) => (
          <ProgramOfStudyReconcile
            data={data}
            decisions={posDecisions}
            onDecide={(id, d) => setPosDecisions((p) => ({ ...p, [id]: d }))}
          />
        )}
        onBack={() => {
          setPendingFile(null);
          setShowUpload(true);
        }}
        onCancel={() => {
          setPendingFile(null);
          setPickedFile(null);
        }}
        onCommitted={(result) => {
          refresh();
          setUploadCount((n) => n + 1);
          setPickedFile(null);
          setUploadResult(result);
          setShowUpload(true);
        }}
        onUndone={() => {
          refresh();
          setUploadCount((n) => n + 1);
          setPendingFile(null);
          setUploadResult(null);
        }}
      />

      {/* Archived Courses FullScreenSheet */}
      <FullScreenSheet
        open={archiveSheetOpen}
        onClose={() => setArchiveSheetOpen(false)}
        title="Archived Courses"
        subtitle={currentPeriod ? currentPeriod.label : undefined}
      >
        <div className={styles.pageStack}>
          {archivedInTerm.length === 0 ? (
            <div className={styles.stateCard}>
              <p className={styles.stateText}>No archived courses for this term.</p>
            </div>
          ) : (
            <div className={styles.cardGrid}>
              {archivedInTerm.map((c) => {
                const busy = restoreBusyId === c.course_id;
                return (
                  <article key={c.course_id} className={styles.entityCard}>
                    <div className={styles.cardHeader}>
                      <span className={styles.codeBadge}>{c.course_no}</span>
                      <span className={styles.statusPill} style={{ background: '#F3F4F6', color: '#4B5563' }}>
                        {yearLabelOf(yearLevelNum(c.year_lvl) ?? 0)}
                      </span>
                    </div>
                    <div className={styles.cardTitle}>{c.course_title}</div>
                    {isCurrentTermActive && (
                      <div className={styles.cardFooter}>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
                          disabled={busy}
                          onClick={() => handleRestoreCourse(c)}
                        >
                          <RotateCcw size={15} aria-hidden="true" />
                          <span>{busy ? 'Restoring…' : 'Restore Course'}</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </FullScreenSheet>

      {/* Archive Single Course Confirm */}
      <MobileConfirmSheet
        open={Boolean(archiveTarget)}
        title="Archive course?"
        tone="danger"
        confirmLabel="Archive"
        busyLabel="Archiving…"
        busy={archiveBusy}
        onConfirm={handleArchiveCourse}
        onCancel={() => !archiveBusy && setArchiveTarget(null)}
      >
        {archiveTarget && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            Archive <strong>{archiveTarget.course_no}</strong> ({archiveTarget.course_title}) from{' '}
            <strong>{currentPeriod ? currentPeriod.label : 'this term'}</strong>? You can restore it
            anytime from Archived.
          </p>
        )}
      </MobileConfirmSheet>

      {/* Program of Study Viewer Sheet */}
      <MobileProgramOfStudySheet
        open={Boolean(posViewer && posState.data?.active?.length > 0)}
        data={posState.data}
        initialPart={posViewer?.part}
        onClose={() => setPosViewer(null)}
      />
    </MobileShell>
  );
}

export default function MobileCourseOfferingsPage() {
  return (
    <ScopedPeriodProvider>
      <MobileCourseOfferingsContent />
    </ScopedPeriodProvider>
  );
}
