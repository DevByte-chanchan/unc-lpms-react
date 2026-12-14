import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronRight,
  Download,
  FileText,
  Info,
  Lock,
  MessageSquare,
  Search,
  X,
} from 'lucide-react';
import { usePeriod } from '../../../../shared/period.jsx';
import { fetchCourses } from '../../../../modules/tos-composition/services/api.js';
import { buildTosExportFiles, revokeExportFiles } from '../../../../modules/tos-composition/utils/exportTos.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import {
  fmtTosDate,
  mapCourseForExamType,
  reviewerNameOf,
  reviewerRoleLabelOf,
} from '../utils/tosMobileHelpers.js';
import styles from '../styles/TosMobile.module.css';

const ACTIVE_TABS = [
  { key: 'draft', label: 'Draft' },
  { key: 'pending', label: 'Pending' },
  { key: 'returned', label: 'Returned' },
  { key: 'approved', label: 'Approved' },
];

const PAST_TABS = [{ key: 'approved', label: 'Approved' }];

export default function MobileAssignedTosPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentPeriod, isCurrentTermActive } = usePeriod();

  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [examType, setExamType] = useState(location.state?.examType || 'Midterm');
  const queryStatus = new URLSearchParams(location.search).get('status');
  const [selectedStatus, setSelectedStatus] = useState(
    !isCurrentTermActive ? 'approved' : (location.state?.initialStatus || queryStatus || 'draft')
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [detailRow, setDetailRow] = useState(null);

  const [docFile, setDocFile] = useState(null);
  const [pendingDoc, setPendingDoc] = useState(null);
  const [exportingRowId, setExportingRowId] = useState(null);
  const buildRef = useRef(0);
  const docFileRef = useRef(null);
  docFileRef.current = docFile;

  useEffect(() => () => { revokeExportFiles(docFileRef.current); }, []);

  useEffect(() => {
    if (location.state?.examType) setExamType(location.state.examType);
  }, [location.state?.examType]);

  useEffect(() => {
    if (!isCurrentTermActive) {
      setSelectedStatus('approved');
      return;
    }
    const next = location.state?.initialStatus || new URLSearchParams(location.search).get('status');
    if (next && ['draft', 'pending', 'returned', 'approved'].includes(next)) {
      setSelectedStatus(next);
    }
  }, [isCurrentTermActive, currentPeriod?.id, location.state, location.search]);

  const appliedNavUpdateRef = useRef(false);
  const loadCourses = useCallback(() => {
    if (!currentPeriod?.id) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    const navUpdate = !appliedNavUpdateRef.current ? location.state?.tosStatusUpdate : null;
    if (navUpdate) appliedNavUpdateRef.current = true;

    fetchCourses({ scope: 'instructor', academicPeriodId: currentPeriod.id, roleHeader: 'Instructor' })
      .then((data) => {
        if (cancelled) return;
        let list = Array.isArray(data) ? data : [];
        if (navUpdate) {
          list = list.map((c) => {
            if (
              (navUpdate.pcOfferingId && Number(c.pcOfferingId) === Number(navUpdate.pcOfferingId)) ||
              (navUpdate.courseCode && c.code === navUpdate.courseCode)
            ) {
              const key = navUpdate.examType === 'Finals' ? 'finalsTos' : 'midtermTos';
              return { ...c, [key]: { ...(c[key] || {}), status: navUpdate.newStatus } };
            }
            return c;
          });
        }
        setCourses(list);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load instructor TOS:', err);
        setErrorMsg('Failed to load your assigned Table of Specifications. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [currentPeriod?.id, location.state]);

  useEffect(() => loadCourses(), [loadCourses]);

  const mappedCourses = useMemo(
    () => courses.map((c) => mapCourseForExamType(c, examType)),
    [courses, examType]
  );

  const statusCounts = useMemo(() => {
    const counts = { draft: 0, pending: 0, returned: 0, approved: 0 };
    mappedCourses.forEach((c) => {
      counts[c.status] = (counts[c.status] || 0) + 1;
    });
    return counts;
  }, [mappedCourses]);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mappedCourses
      .filter((c) => c.status === selectedStatus)
      .filter((c) => {
        if (!q) return true;
        return (
          String(c.code || '').toLowerCase().includes(q) ||
          String(c.name || '').toLowerCase().includes(q)
        );
      });
  }, [mappedCourses, selectedStatus, searchQuery]);

  const openWorkspace = (row) => {
    navigate(`/instructor/tos/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`, {
      state: {
        pcOfferingId: row.pcOfferingId,
        courseCode: row.code,
        courseName: row.name,
        examType,
        status: row.status,
        semester: row.semester || currentPeriod?.semester || '1st Semester',
        schoolYear: row.schoolYear || currentPeriod?.school_year || '',
        returnCount: row.returnCount || 0,
      },
    });
  };

  const handleExport = async (row) => {
    if (exportingRowId) return;
    const build = ++buildRef.current;
    setExportingRowId(row.pcOfferingId || row.code);
    setPendingDoc({ title: `${row.code} — ${row.name}` });
    try {
      const file = await buildTosExportFiles({
        row,
        pcOfferingId: row.pcOfferingId,
        courseCode: row.code,
        courseName: row.name,
        period: examType,
        semester: row.semester || currentPeriod?.semester || '1st Semester',
        schoolYear: row.schoolYear || currentPeriod?.school_year || '',
        yearLevel: row.yearLevel,
        instructorName: row.instructor,
        approverName: reviewerNameOf(row),
        submittedAt: row.dateSubmitted,
        approvedAt: row.dateStatus,
      });
      if (build === buildRef.current) setDocFile(file);
      else revokeExportFiles(file);
    } catch (err) {
      console.error('Failed to export TOS:', err);
      setErrorMsg(err?.message || 'Could not build the TOS export PDF.');
    } finally {
      setExportingRowId(null);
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

  const tabs = isCurrentTermActive ? ACTIVE_TABS : PAST_TABS;

  const actionLabelOf = (row) => {
    if (row.status === 'draft') return 'Compose';
    if (row.status === 'returned') return 'Revise';
    return 'View';
  };

  return (
    <MobileShell title="Assigned TOS">
      <div className={styles.page}>
        <MobileTermPicker fullWidth />
        {!isCurrentTermActive && (
          <MobileAlert tone="info" title="Past term archive">
            Viewing approved Table of Specifications from a previous term.
          </MobileAlert>
        )}

        {/* Midterm / Finals Period Toggle */}
        <div className={styles.segmentedBar} role="tablist" aria-label="Exam period">
          {['Midterm', 'Finals'].map((period) => (
            <button
              key={period}
              type="button"
              role="tab"
              aria-selected={examType === period}
              className={`${styles.segBtn} ${examType === period ? styles.segBtnActive : ''}`}
              onClick={() => setExamType(period)}
            >
              {period}
            </button>
          ))}
        </div>

        {/* Status Tabs */}
        <div className={styles.chipRail} role="tablist" aria-label="TOS status">
          {tabs.map((tab) => {
            const active = selectedStatus === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.tabChip} ${active ? styles.tabChipActive : ''}`}
                onClick={() => setSelectedStatus(tab.key)}
              >
                <span>{tab.label}</span>
                <span className={styles.tabCount}>{statusCounts[tab.key] || 0}</span>
              </button>
            );
          })}
        </div>

        {/* Search */}
        <div className={styles.searchRow}>
          <div className={styles.searchWrap}>
            <span className={styles.searchIcon} aria-hidden="true">
              <Search size={18} />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search course code or title…"
              aria-label="Search assigned TOS"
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
        </div>

        {errorMsg && (
          <MobileAlert tone="danger" title="Could not load TOS">
            {errorMsg}
          </MobileAlert>
        )}

        {loading ? (
          <div className={styles.cardGrid}>
            <MCardSkeleton count={4} lines={3} />
          </div>
        ) : filteredCourses.length === 0 ? (
          <div className={styles.emptyBox}>
            <FileText size={28} />
            <h3 className={styles.emptyTitle}>
              {searchQuery ? 'No matching courses' : `No ${selectedStatus} ${examType} TOS`}
            </h3>
            <p className={styles.emptyHint}>
              {searchQuery
                ? `Nothing matched "${searchQuery}" in ${examType} (${selectedStatus}).`
                : `You have no ${selectedStatus} ${examType} Table of Specifications for this term.`}
            </p>
          </div>
        ) : (
          <div className={styles.cardGrid}>
            {filteredCourses.map((row) => {
              const isLocked = Boolean(row.lock?.locked);
              const showOverdue = row.status !== 'approved' && row.isOverdue;
              const showLate = !showOverdue && row.isSubmittedLate;
              const isBusyExport = exportingRowId === (row.pcOfferingId || row.code);
              const dateLabel =
                row.status === 'draft'
                  ? 'Assigned'
                  : row.status === 'pending'
                  ? 'Submitted'
                  : row.status === 'returned'
                  ? 'Returned'
                  : 'Approved';
              const dateVal =
                row.status === 'draft'
                  ? row.dateAssigned
                  : row.status === 'pending'
                  ? row.dateSubmitted
                  : row.dateStatus || row.dateSubmitted;

              return (
                <article
                  key={`${row.pcOfferingId}-${examType}`}
                  className={`${styles.card} ${isLocked ? styles.cardMuted : ''}`}
                >
                  <div className={styles.cardHead}>
                    <div className={styles.codeGroup}>
                      <span className={styles.courseCode}>{row.code}</span>
                      <span className={styles.pill}>{examType}</span>
                    </div>
                    <span
                      className={`${styles.pill} ${
                        row.status === 'approved'
                          ? styles.pillApproved
                          : row.status === 'returned'
                          ? styles.pillReturned
                          : row.status === 'pending'
                          ? styles.pillPending
                          : styles.pillDraft
                      }`}
                    >
                      {row.status === 'draft'
                        ? 'Draft'
                        : row.status === 'pending'
                        ? 'Pending'
                        : row.status === 'returned'
                        ? 'Returned'
                        : 'Approved'}
                    </span>
                  </div>

                  <h3 className={styles.courseTitle}>{row.name}</h3>

                  {/* Workflow warning / revision pills */}
                  {(showOverdue || showLate || row.openComments > 0 || (row.status === 'pending' && row.returnCount >= 1) || row.nteIssuedAt) && (
                    <div className={styles.badgeRow}>
                      {showOverdue && (
                        <span className={`${styles.pill} ${styles.pillDanger}`}>
                          <AlertTriangle size={12} /> Overdue
                        </span>
                      )}
                      {showLate && (
                        <span className={`${styles.pill} ${styles.pillDanger}`}>
                          <AlertTriangle size={12} /> Submitted Late
                        </span>
                      )}
                      {row.status === 'returned' && row.openComments > 0 && (
                        <span className={`${styles.pill} ${styles.pillReturned}`}>
                          <MessageSquare size={12} /> {row.openComments} open {row.openComments === 1 ? 'comment' : 'comments'}
                        </span>
                      )}
                      {row.status === 'pending' && row.returnCount >= 1 && (
                        <span className={`${styles.pill} ${styles.pillPending}`}>
                          Resubmitted
                        </span>
                      )}
                      {row.nteIssuedAt && (
                        <span className={`${styles.pill} ${styles.pillDanger}`}>
                          NTE Issued
                        </span>
                      )}
                    </div>
                  )}

                  {isLocked && (
                    <div className={styles.lockNotice}>
                      <Lock size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{row.lock?.reason || 'Locked until prerequisite approval is complete.'}</span>
                    </div>
                  )}

                  <div className={styles.metaList}>
                    <div className={styles.metaRow}>
                      <span className={styles.metaLabel}>{dateLabel}</span>
                      <span className={styles.metaValue}>{fmtTosDate(dateVal)}</span>
                    </div>
                    {row.deadline && row.status !== 'approved' && (
                      <div className={styles.metaRow}>
                        <span className={styles.metaLabel}>Due date</span>
                        <span className={styles.metaValue}>{fmtTosDate(row.deadline)}</span>
                      </div>
                    )}
                    <div className={styles.metaRow}>
                      <span className={styles.metaLabel}>{reviewerRoleLabelOf(row)}</span>
                      <span className={styles.metaValue}>{reviewerNameOf(row)}</span>
                    </div>
                  </div>

                  <div className={styles.cardFooter}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnCardAction} ${styles.btnFlex}`}
                      disabled={isLocked}
                      onClick={() => openWorkspace(row)}
                    >
                      <span>{actionLabelOf(row)}</span>
                      <ChevronRight size={16} />
                    </button>

                    {row.status === 'approved' && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnOutline}`}
                        disabled={Boolean(exportingRowId)}
                        onClick={() => handleExport(row)}
                        aria-label={`Export ${row.code} ${examType} TOS`}
                      >
                        {isBusyExport ? (
                          <MShimmerBar width={42} label="Preparing export" />
                        ) : (
                          <>
                            <Download size={16} />
                            <span>Export</span>
                          </>
                        )}
                      </button>
                    )}

                    {row.status !== 'draft' && (
                      <button
                        type="button"
                        className={styles.iconBtn}
                        onClick={() => setDetailRow(row)}
                        aria-label={`Workflow details for ${row.code}`}
                      >
                        <Info size={18} />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Workflow Details BottomSheet */}
      <BottomSheet
        open={Boolean(detailRow)}
        onClose={() => setDetailRow(null)}
        title={detailRow ? `${detailRow.code} · ${examType} Details` : 'TOS Details'}
      >
        {detailRow && (
          <div className={styles.metaList} style={{ gap: 10 }}>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>Course</span>
              <span className={styles.metaValue}>{detailRow.name}</span>
            </div>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>Submitted</span>
              <span className={styles.metaValue}>{fmtTosDate(detailRow.dateSubmitted)}</span>
            </div>
            {detailRow.deadline && (
              <div className={styles.metaRow}>
                <span className={styles.metaLabel}>Due date</span>
                <span className={styles.metaValue}>{fmtTosDate(detailRow.deadline)}</span>
              </div>
            )}
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>{reviewerRoleLabelOf(detailRow)}</span>
              <span className={styles.metaValue}>{reviewerNameOf(detailRow)}</span>
            </div>
            {detailRow.status === 'approved' && (
              <div className={styles.metaRow}>
                <span className={styles.metaLabel}>Approved</span>
                <span className={styles.metaValue}>{fmtTosDate(detailRow.dateStatus || detailRow.dateSubmitted)}</span>
              </div>
            )}
            {detailRow.status === 'returned' && (
              <>
                <div className={styles.metaRow}>
                  <span className={styles.metaLabel}>Returned</span>
                  <span className={styles.metaValue}>{fmtTosDate(detailRow.dateStatus || detailRow.dateSubmitted)}</span>
                </div>
                <div className={styles.metaRow}>
                  <span className={styles.metaLabel}>Review comments</span>
                  <span className={styles.metaValue}>
                    {detailRow.openComments > 0
                      ? `${detailRow.openComments} open ${detailRow.openComments === 1 ? 'comment' : 'comments'}`
                      : 'All comments resolved'}
                    {detailRow.returnCount >= 2 ? ` · Return ${detailRow.returnCount}` : ''}
                  </span>
                </div>
              </>
            )}
            {detailRow.status === 'pending' && (
              <div className={styles.metaRow}>
                <span className={styles.metaLabel}>Review status</span>
                <span className={styles.metaValue}>
                  {detailRow.returnCount >= 1
                    ? `Resubmitted (${detailRow.returnCount} prior ${detailRow.returnCount === 1 ? 'return' : 'returns'})`
                    : 'Pending review'}
                </span>
              </div>
            )}
            {detailRow.nteIssuedAt && (
              <div className={styles.metaRow}>
                <span className={styles.metaLabel}>Notice to Explain</span>
                <span className={styles.metaValue}>
                  Issued {fmtTosDate(detailRow.nteIssuedAt)}
                  {detailRow.nteIssuedByName ? ` by ${detailRow.nteIssuedByName}` : ''}
                </span>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Export / Print Preview Sheet */}
      <MobileExportDocumentSheet
        open={Boolean(docFile || pendingDoc)}
        file={docFile}
        kind={pendingDoc?.title || 'Table of Specifications'}
        loading={Boolean(pendingDoc && !docFile)}
        onClose={closeDoc}
      />
    </MobileShell>
  );
}
