import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, FileText } from 'lucide-react';
import { fetchJson } from '../../../../modules/composition/utils/api.js';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { MobileCourseDetailsSection } from './MobileCourseDetailsSection.jsx';
import { MobileOutcomeAlignmentSection } from './MobileOutcomeAlignmentSection.jsx';
import { MobileCourseCoverageReadOnly } from './MobileCourseCoverageReadOnly.jsx';
import { MobileReferenceSummarySection } from './MobileReferenceSummarySection.jsx';
import { MobileCriteriaForGradingSection } from './MobileCriteriaForGradingSection.jsx';
import styles from '../styles/CompositionMobile.module.css';

const PREVIEW_SECTIONS = [
  { key: 'Course Details', label: 'Details' },
  { key: 'Course and Program Outcome Alignment', label: 'CO–PO' },
  { key: 'Course Coverage', label: 'Coverage' },
  { key: 'References Summary', label: 'References' },
  { key: 'Criteria for Grading', label: 'Grading' },
];

/**
 * Full-screen mobile Syllabus Preview sheet (read-only across all 5 sections).
 */
export function MobileSyllabusPreviewSheet({ open, onClose, pcId, revNum, status }) {
  const [selectedSection, setSelectedSection] = useState('Course Details');

  useEffect(() => {
    if (open) setSelectedSection('Course Details');
  }, [open]);

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Syllabus Preview"
      subtitle={`Revision ${revNum || 1} · Read-only`}
      zIndex={3400}
      footer={
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
          onClick={onClose}
        >
          Close Preview
        </button>
      }
    >
      <div className={styles.pageStack}>
        <div className={styles.scrollTabRail} role="tablist" aria-label="Preview section">
          {PREVIEW_SECTIONS.map((s) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={selectedSection === s.key}
              className={`${styles.filterPill} ${
                selectedSection === s.key ? styles.filterPillActive : ''
              }`}
              onClick={() => setSelectedSection(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>

        {selectedSection === 'Course Details' && (
          <MobileCourseDetailsSection
            offeringID={pcId}
            revisionNum={revNum}
            fetchJson={fetchJson}
            isReadOnly
          />
        )}
        {selectedSection === 'Course and Program Outcome Alignment' && (
          <MobileOutcomeAlignmentSection
            offeringID={pcId}
            revisionNum={revNum}
            fetchJson={fetchJson}
            isReadOnly
          />
        )}
        {selectedSection === 'Course Coverage' && (
          <MobileCourseCoverageReadOnly
            offeringID={pcId}
            revisionNum={revNum}
            status={status}
            fetchJson={fetchJson}
          />
        )}
        {selectedSection === 'References Summary' && (
          <MobileReferenceSummarySection
            offeringID={pcId}
            revisionNum={revNum}
            status={status}
            fetchJson={fetchJson}
          />
        )}
        {selectedSection === 'Criteria for Grading' && (
          <MobileCriteriaForGradingSection
            offeringID={pcId}
            revisionNum={revNum}
            fetchJson={fetchJson}
            isReadOnly
          />
        )}
      </div>
    </FullScreenSheet>
  );
}

const fmtDate = (raw) => {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
};

/**
 * Full-screen mobile Revisions Tracking sheet with Snapshot Viewer + Revision Logs tabs.
 */
export function MobileRevisionsSheet({ open, onClose, pcId, revNum, status }) {
  const [paneTab, setPaneTab] = useState('logs'); // 'logs' | 'snapshot'
  const [selectedSection, setSelectedSection] = useState('Course Details');
  const [revisionsData, setRevisionsData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activePcId, setActivePcId] = useState(Number(pcId));
  const [selectedRevNum, setSelectedRevNum] = useState(Number(revNum || 1));
  const [expandedPcId, setExpandedPcId] = useState(Number(pcId));

  useEffect(() => {
    if (!open || !pcId) return undefined;
    let mounted = true;
    setLoading(true);
    setPaneTab('logs');
    fetchJson(`/api/revisions/${pcId}`)
      .then((data) => {
        if (!mounted) return;
        const revs = Array.isArray(data?.revisions) ? data.revisions : [];
        setRevisionsData(revs);
        if (revs.length > 0) {
          const match = revs.find((r) => Number(r.pcId) === Number(pcId)) || revs[0];
          setExpandedPcId(Number(match.pcId));
          setActivePcId(Number(match.pcId));
          setSelectedRevNum(Number(match.revNum));
        }
      })
      .catch(() => {
        if (mounted) setRevisionsData([]);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [open, pcId]);

  const activeRev = revisionsData.find((r) => Number(r.pcId) === Number(activePcId));
  const subtitle = loading
    ? 'Loading revision history…'
    : `Revision ${selectedRevNum}${activeRev?.termLabel ? ` · ${activeRev.termLabel}` : ''}`;

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Revisions Tracking"
      subtitle={subtitle}
      zIndex={3400}
      footer={
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
          onClick={onClose}
        >
          Close
        </button>
      }
    >
      <div className={styles.pageStack}>
        <div className={styles.segmented2} role="tablist" aria-label="Revisions view">
          <button
            type="button"
            role="tab"
            aria-selected={paneTab === 'logs'}
            className={`${styles.segBtn} ${paneTab === 'logs' ? styles.segBtnActive : ''}`}
            onClick={() => setPaneTab('logs')}
          >
            <Clock size={15} aria-hidden="true" />
            <span>Logs ({revisionsData.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={paneTab === 'snapshot'}
            className={`${styles.segBtn} ${paneTab === 'snapshot' ? styles.segBtnActive : ''}`}
            onClick={() => setPaneTab('snapshot')}
          >
            <FileText size={15} aria-hidden="true" />
            <span>Rev {selectedRevNum} Plan</span>
          </button>
        </div>

        {paneTab === 'logs' ? (
          loading ? (
            <MCardSkeleton count={3} />
          ) : revisionsData.length === 0 ? (
            <div className={styles.stateCard}>
              <h3 className={styles.stateTitle}>No revision history</h3>
              <p className={styles.stateText}>No saved revision logs are available yet.</p>
            </div>
          ) : (
            <div className={styles.pageStack}>
              {revisionsData.map((rev) => {
                const isExpanded = expandedPcId === Number(rev.pcId);
                const isActive = activePcId === Number(rev.pcId);
                return (
                  <article
                    key={`rev-${rev.pcId}-${rev.revNum}`}
                    className={styles.card}
                    style={isActive ? { borderColor: '#14171F' } : undefined}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const numId = Number(rev.pcId);
                        setExpandedPcId(isExpanded ? null : numId);
                        setActivePcId(numId);
                        setSelectedRevNum(Number(rev.revNum));
                      }}
                      aria-expanded={isExpanded}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        width: '100%',
                        textAlign: 'left',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 15.5, color: '#0F172A' }}>
                            Revision {rev.revNum}
                          </strong>
                          {rev.status && (
                            <span className={`${styles.pill} ${styles.pillDue}`}>
                              {rev.status}
                            </span>
                          )}
                        </div>
                        {rev.termLabel && (
                          <div style={{ fontSize: 13, color: '#64748B', marginTop: 2 }}>
                            {rev.termLabel}
                          </div>
                        )}
                      </div>
                      {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </button>

                    {isExpanded && (
                      <div className={styles.detailsBox}>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
                          onClick={() => {
                            setActivePcId(Number(rev.pcId));
                            setSelectedRevNum(Number(rev.revNum));
                            setPaneTab('snapshot');
                          }}
                        >
                          <FileText size={15} aria-hidden="true" />
                          <span>Inspect Revision {rev.revNum} Plan</span>
                        </button>

                        {(rev.timeline || []).map((ev, idx) => (
                          <div
                            key={ev.id || idx}
                            style={{
                              padding: 10,
                              borderRadius: 10,
                              background: '#F8FAFC',
                              border: '1px solid #E5E7EB',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 4,
                            }}
                          >
                            <div className={styles.panelHeader}>
                              <strong style={{ fontSize: 13.5, color: '#0F172A' }}>
                                {ev.actorName || ev.actor}
                                {ev.actorRole ? ` · ${ev.actorRole}` : ''}
                              </strong>
                              <span style={{ fontSize: 12, color: '#64748B' }}>
                                {fmtDate(ev.date)}
                              </span>
                            </div>
                            {ev.actionLabel && (
                              <span
                                className={`${styles.pill} ${styles.pillDue}`}
                                style={{ alignSelf: 'flex-start' }}
                              >
                                {ev.actionLabel}
                              </span>
                            )}
                            {ev.message && (
                              <div style={{ fontSize: 13.5, color: '#334155', lineHeight: 1.45 }}>
                                {ev.message}
                              </div>
                            )}
                            {Array.isArray(ev.comments) && ev.comments.length > 0 && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                                {ev.comments.map((c, ci) => (
                                  <div
                                    key={c.id || ci}
                                    style={{
                                      padding: '6px 9px',
                                      borderRadius: 8,
                                      background: '#FFFFFF',
                                      borderLeft: '3px solid #C81E1E',
                                      fontSize: 13,
                                      color: '#1E293B',
                                    }}
                                  >
                                    {c.targetName && (
                                      <div style={{ fontWeight: 600, fontSize: 12.5, color: '#475569' }}>
                                        {c.targetName}
                                      </div>
                                    )}
                                    <div>{c.text}</div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )
        ) : (
          <div className={styles.pageStack}>
            <div className={styles.scrollTabRail} role="tablist" aria-label="Snapshot section">
              {PREVIEW_SECTIONS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  role="tab"
                  aria-selected={selectedSection === s.key}
                  className={`${styles.filterPill} ${
                    selectedSection === s.key ? styles.filterPillActive : ''
                  }`}
                  onClick={() => setSelectedSection(s.key)}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {selectedSection === 'Course Details' && (
              <MobileCourseDetailsSection
                offeringID={activePcId}
                revisionNum={selectedRevNum}
                fetchJson={fetchJson}
                isReadOnly
              />
            )}
            {selectedSection === 'Course and Program Outcome Alignment' && (
              <MobileOutcomeAlignmentSection
                offeringID={activePcId}
                revisionNum={selectedRevNum}
                fetchJson={fetchJson}
                isReadOnly
              />
            )}
            {selectedSection === 'Course Coverage' && (
              <MobileCourseCoverageReadOnly
                offeringID={activePcId}
                revisionNum={selectedRevNum}
                status={status}
                fetchJson={fetchJson}
              />
            )}
            {selectedSection === 'References Summary' && (
              <MobileReferenceSummarySection
                offeringID={activePcId}
                revisionNum={selectedRevNum}
                status={status}
                fetchJson={fetchJson}
              />
            )}
            {selectedSection === 'Criteria for Grading' && (
              <MobileCriteriaForGradingSection
                offeringID={activePcId}
                revisionNum={selectedRevNum}
                fetchJson={fetchJson}
                isReadOnly
              />
            )}
          </div>
        )}
      </div>
    </FullScreenSheet>
  );
}
