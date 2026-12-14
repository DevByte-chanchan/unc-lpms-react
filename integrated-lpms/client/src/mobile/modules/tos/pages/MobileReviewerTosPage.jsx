import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronRight,
  Download,
  FileText,
  Info,
  MessageSquare,
  Search,
  User,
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
  filterCoursesByReviewerTier,
  fmtTosDate,
  formatPersonName,
  mapCourseForExamType,
  reviewerNameOf,
  TOS_REVIEWER_STATUS_LABELS,
} from '../utils/tosMobileHelpers.js';
import styles from '../styles/TosMobile.module.css';

const REVIEWER_TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'returned', label: 'Returned' },
  { key: 'approved', label: 'Approved' },
  { key: 'draft', label: 'Not Submitted' },
];

const PAST_TABS = [{ key: 'approved', label: 'Approved' }];

/**
 * Shared Mobile & Tablet TOS Review Queue for both Program Head (`/program-head/tos`)
 * and Dean (`/dean/tos`), strictly preserving the desktop escalation filter:
 *   - Dean reviews escalated TOS taught by a Program Head.
 *   - Program Head reviews non-escalated TOS in their program.
 */
export default function MobileReviewerTosPage({ reviewerTier = 'program_head' }) {
  const isDean = reviewerTier === 'dean';
  const basePath = isDean ? '/dean/tos' : '/program-head/tos';
  const roleHeader = isDean ? 'Dean' : 'Program Head';
  const apiScope = isDean ? 'dean' : 'program_head';

  const navigate = useNavigate();
  const location = useLocation();
  const { currentPeriod, isCurrentTermActive } = usePeriod();

  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [examType, setExamType] = useState(location.state?.examType || 'Midterm');
  const queryStatus = new URLSearchParams(location.search).get('status');
  const [selectedStatus, setSelectedStatus] = useState(
    !isCurrentTermActive ? 'approved' : (location.state?.initialStatus || queryStatus || 'pending')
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
    if (next && ['pending', 'returned', 'approved', 'draft'].includes(next)) {
      setSelectedStatus(next);
    }
  }, [isCurrentTermActive, currentPeriod?.id, location.state, location.search]);

  const appliedNavUpdateRef = useRef(false);
  useEffect(() => {
    if (!currentPeriod?.id) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    const navUpdate = !appliedNavUpdateRef.current ? location.state?.tosStatusUpdate : null;
    if (navUpdate) appliedNavUpdateRef.current = true;

    fetchCourses({ scope: apiScope, academicPeriodId: currentPeriod.id, roleHeader })
      .then((data) => {
        if (cancelled) return;
        let list = filterCoursesByReviewerTier(data, reviewerTier);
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
        console.error('Failed to load reviewer TOS queue:', err);
        setErrorMsg('Failed to load TOS submissions. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [currentPeriod?.id, apiScope, roleHeader, reviewerTier, location.state]);

  const mappedCourses = useMemo(
    () => courses.map((c) => mapCourseForExamType(c, examType)),
    [courses, examType]
  );

  const statusCounts = useMemo(() => {
    const counts = { pending: 0, returned: 0, approved: 0, draft: 0 };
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
          String(c.name || '').toLowerCase().includes(q) ||
          String(c.instructor || '').toLowerCase().includes(q)
        );
      });
  }, [mappedCourses, selectedStatus, searchQuery]);

  const openReview = (row) => {
    navigate(`${basePath}/${row.pcOfferingId}?period=${encodeURIComponent(examType)}`, {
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

  const tabs = isCurrentTermActive ? REVIEWER_TABS : PAST_TABS;

  return (
    <MobileShell title={isDean ? 'TOS Approvals' : 'TOS Review'}>
      <div className={styles.page}>
        <MobileTermPicker fullWidth />
        {isDean && (
          <MobileAlert tone="info" title="Escalated TOS approvals">
            Showing Table of Specifications authored by Program Heads that escalate to the Dean.
          </MobileAlert>
        )}

        {!isCurrentTermActive && (
          <MobileAlert tone="info" title="Past term archive">
            Viewing approved Table of Specifications from a previous term.
          </MobileAlert>
        )}

        {/* Midterm / Finals Toggle */}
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
        <div className={styles.chipRail} role="tablist" aria-label="TOS review status">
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
              placeholder="Search course code, title, or instructor…"
              aria-label="Search TOS submissions"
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
          <MobileAlert tone="danger" title="Could not load TOS queue">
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
              {searchQuery
                ? 'No matching TOS'
                : `No ${TOS_REVIEWER_STATUS_LABELS[selectedStatus]?.toLowerCase() || selectedStatus} ${examType} TOS`}
            </h3>
            <p className={styles.emptyHint}>
              {searchQuery
                ? `Nothing matched "${searchQuery}".`
                : `There are no ${examType} Table of Specifications in this queue for the selected term.`}
            </p>
          </div>
        ) : (
          <div className={styles.cardGrid}>
            {filteredCourses.map((row) => {
              const showOverdue = row.status !== 'approved' && row.isOverdue;
              const showLate = !showOverdue && row.isSubmittedLate;
              const isBusyExport = exportingRowId === (row.pcOfferingId || row.code);
              const canOpen = row.status !== 'draft';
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
                <article key={`${row.pcOfferingId}-${examType}`} className={styles.card}>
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
                      {TOS_REVIEWER_STATUS_LABELS[row.status] || row.status}
                    </span>
                  </div>

                  <h3 className={styles.courseTitle}>{row.name}</h3>

                  {(showOverdue || showLate || (row.status === 'returned' && row.openComments > 0) || (row.status === 'pending' && row.returnCount >= 1) || row.nteIssuedAt) && (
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

                  <div className={styles.metaList}>
                    <div className={styles.metaRow}>
                      <span className={styles.metaLabel}>
                        <User size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                        Faculty
                      </span>
                      <span className={styles.metaValue}>{formatPersonName(row.instructor)}</span>
                    </div>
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
                  </div>

                  <div className={styles.cardFooter}>
                    {canOpen ? (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnCardAction} ${styles.btnFlex}`}
                        onClick={() => openReview(row)}
                      >
                        <span>{row.status === 'pending' ? 'Review' : 'View'}</span>
                        <ChevronRight size={16} />
                      </button>
                    ) : (
                      <span className={styles.fieldHint} style={{ flex: 1 }}>
                        Awaiting faculty submission
                      </span>
                    )}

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

                    <button
                      type="button"
                      className={styles.iconBtn}
                      onClick={() => setDetailRow(row)}
                      aria-label={`Details for ${row.code}`}
                    >
                      <Info size={18} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Details BottomSheet */}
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
              <span className={styles.metaLabel}>Faculty</span>
              <span className={styles.metaValue}>{formatPersonName(detailRow.instructor)}</span>
            </div>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>Date assigned</span>
              <span className={styles.metaValue}>{fmtTosDate(detailRow.dateAssigned)}</span>
            </div>
            {detailRow.dateSubmitted && (
              <div className={styles.metaRow}>
                <span className={styles.metaLabel}>Date submitted</span>
                <span className={styles.metaValue}>{fmtTosDate(detailRow.dateSubmitted)}</span>
              </div>
            )}
            {detailRow.deadline && (
              <div className={styles.metaRow}>
                <span className={styles.metaLabel}>Due date</span>
                <span className={styles.metaValue}>{fmtTosDate(detailRow.deadline)}</span>
              </div>
            )}
            {detailRow.status === 'returned' && (
              <div className={styles.metaRow}>
                <span className={styles.metaLabel}>Open comments</span>
                <span className={styles.metaValue}>
                  {detailRow.openComments} {detailRow.returnCount >= 2 ? `· Return ${detailRow.returnCount}` : ''}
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
