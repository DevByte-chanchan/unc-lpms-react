import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Flag, Inbox } from 'lucide-react';
import { stripOutcomeBrackets } from '../../../../shared/outcomeText.js';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/CompositionMobile.module.css';

const PHASES = [
  { key: 'Pre-class', title: 'PRE-CLASS' },
  { key: 'In-class', title: 'IN-CLASS' },
  { key: 'Post-class', title: 'POST-CLASS' },
  { key: 'Asynchronous', title: 'ASYNCHRONOUS' },
  { key: 'Synchronous', title: 'SYNCHRONOUS' },
];

const getRefId = (refString) => (refString || '').split(' - ')[0];

function WeekCoverageCard({
  title,
  allocatedTime,
  iloText,
  topics = [],
  tlas = [],
  assessments = [],
  references = [],
  unresolvedCount = 0,
  defaultExpanded = false,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const groupedTlas = PHASES.map((p) => ({
    ...p,
    items: (tlas || []).filter(
      (t) => t.classPhase && t.classPhase.toLowerCase() === p.key.toLowerCase()
    ),
  })).filter((g) => g.items.length > 0);

  return (
    <div
      style={{
        borderRadius: 12,
        border: '1px solid #E5E7EB',
        background: '#FFFFFF',
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        style={{
          width: '100%',
          minHeight: 54,
          padding: '12px 14px',
          border: 'none',
          background: expanded ? '#F8FAFC' : '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'inherit',
        }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15, color: '#0F172A' }}>{title}</strong>
            {allocatedTime && (
              <span className={`${styles.pill} ${styles.pillDue}`}>{allocatedTime}</span>
            )}
            {unresolvedCount > 0 && (
              <span className={styles.commentDotBadge}>{unresolvedCount}</span>
            )}
          </div>
          {!expanded && topics.length > 0 && (
            <div
              style={{
                fontSize: 13,
                color: '#64748B',
                marginTop: 3,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {topics.map((t) => t.title).filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
        {expanded ? (
          <ChevronUp size={18} color="#64748B" aria-hidden="true" />
        ) : (
          <ChevronDown size={18} color="#64748B" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div
          style={{
            padding: '12px 14px 14px',
            borderTop: '1px solid #F1F5F9',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {iloText && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B', marginBottom: 4 }}>
                INTENDED LEARNING OUTCOME
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.5, color: '#1E293B' }}>
                {stripOutcomeBrackets(iloText)}
              </div>
            </div>
          )}

          {/* Topics */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B', marginBottom: 6 }}>
              TOPICS
            </div>
            {topics.length === 0 ? (
              <div style={{ fontSize: 13.5, color: '#94A3B8', fontStyle: 'italic' }}>
                No topics listed.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {topics.map((t, i) => (
                  <div
                    key={t.id || i}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 9,
                      background: '#F8FAFC',
                      border: '1px solid #E5E7EB',
                    }}
                  >
                    <div style={{ fontSize: 14.5, fontWeight: 600, color: '#0F172A' }}>
                      {t.title}
                    </div>
                    {Array.isArray(t.subtopics) && t.subtopics.length > 0 && (
                      <ul
                        style={{
                          margin: '6px 0 0',
                          paddingLeft: 18,
                          fontSize: 13.5,
                          lineHeight: 1.5,
                          color: '#334155',
                        }}
                      >
                        {t.subtopics.map((sub, si) => (
                          <li key={sub.id || si}>{sub.value}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* TLAs */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B', marginBottom: 6 }}>
              TEACHING &amp; LEARNING ACTIVITIES (TLAs)
            </div>
            {groupedTlas.length === 0 ? (
              <div style={{ fontSize: 13.5, color: '#94A3B8', fontStyle: 'italic' }}>
                No activities listed.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {groupedTlas.map((grp) => (
                  <div key={grp.key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 700,
                        letterSpacing: '0.04em',
                        color: '#9B1C1C',
                      }}
                    >
                      {grp.title}
                    </span>
                    {grp.items.map((tla, ti) => (
                      <div
                        key={tla.id || ti}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 9,
                          background: '#F8FAFC',
                          border: '1px solid #E5E7EB',
                        }}
                      >
                        <div style={{ fontSize: 14, fontWeight: 600, color: '#0F172A' }}>
                          <span style={{ color: '#475569', marginRight: 4 }}>
                            {tla.performedBy === 'Instructor' ? '[I]' : '[S]'}
                          </span>
                          <span>{tla.tlaName}</span>
                          {tla.laboratory && (
                            <span style={{ color: '#B45309', marginLeft: 5 }}>(Lab)</span>
                          )}
                        </div>
                        {tla.tlaDescription && (
                          <div
                            style={{
                              fontSize: 13.5,
                              color: '#475569',
                              marginTop: 4,
                              lineHeight: 1.45,
                            }}
                          >
                            {tla.tlaDescription}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Assessments */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B', marginBottom: 6 }}>
              ASSESSMENT
            </div>
            {assessments.length === 0 ? (
              <div style={{ fontSize: 13.5, color: '#94A3B8', fontStyle: 'italic' }}>
                No assessments listed.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {assessments.map((a, i) => (
                  <div
                    key={a.id || i}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 9,
                      background: '#FFFBEB',
                      border: '1px solid #FDE68A',
                    }}
                  >
                    <div style={{ fontSize: 14, fontWeight: 600, color: '#0F172A' }}>
                      {a.assessmentMethod}
                    </div>
                    {a.description && (
                      <div style={{ fontSize: 13.5, color: '#475569', marginTop: 2 }}>
                        {a.description}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Resources */}
          {references.length > 0 && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B', marginBottom: 6 }}>
                RESOURCES
              </div>
              <div className={styles.chipRow}>
                {references.map((ref, i) => (
                  <span key={i} className={styles.codeBadge}>
                    {getRefId(ref)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MobileCourseCoverageReadOnly({ offeringID, revisionNum, status, fetchJson }) {
  const [coverageData, setCoverageData] = useState({
    orientation: null,
    courseOutcomes: [],
  });
  const [loading, setLoading] = useState(true);
  const [commentCounts, setCommentCounts] = useState({});

  useEffect(() => {
    if (!offeringID || !revisionNum) return undefined;
    let mounted = true;
    setLoading(true);
    fetchJson(`/api/course-coverage/${offeringID}/${revisionNum}`)
      .then((data) => {
        if (mounted) {
          setCoverageData(data || { orientation: null, courseOutcomes: [] });
        }
      })
      .catch(() => {
        if (mounted) setCoverageData({ orientation: null, courseOutcomes: [] });
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [offeringID, revisionNum, fetchJson]);

  useEffect(() => {
    if (status !== 'returned' || !offeringID) {
      setCommentCounts({});
      return undefined;
    }
    let mounted = true;
    fetchJson(
      `/api/comments/unresolved-counts/${encodeURIComponent(offeringID)}/${encodeURIComponent(
        revisionNum || 1
      )}`
    )
      .then((res) => {
        if (!mounted) return;
        const byWeek = res?.byWeek || {};
        const map = {};
        Object.entries(byWeek).forEach(([weekId, counts]) => {
          map[weekId] =
            (Number(counts?.topics) || 0) +
            (Number(counts?.tlas) || 0) +
            (Number(counts?.references) || 0);
        });
        setCommentCounts(map);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [offeringID, revisionNum, status, fetchJson]);

  if (loading) return <MCardSkeleton count={4} />;

  const orientation = coverageData.orientation || null;
  const courseOutcomes = coverageData.courseOutcomes || [];
  const hasData = Boolean(orientation) || courseOutcomes.length > 0;

  if (!hasData) {
    return (
      <div className={styles.stateCard}>
        <div className={styles.stateIcon}>
          <Inbox size={24} aria-hidden="true" />
        </div>
        <h2 className={styles.stateTitle}>No coverage data available</h2>
        <p className={styles.stateText}>No weekly course coverage records were found.</p>
      </div>
    );
  }

  return (
    <div className={styles.pageStack}>
      {orientation && (
        <section className={styles.card}>
          <span className={styles.codeBadge} style={{ alignSelf: 'flex-start' }}>
            Course Orientation
          </span>
          <WeekCoverageCard
            title={orientation.deliveryWeek || 'Week 1 (Orientation)'}
            allocatedTime={orientation.allocatedTime}
            iloText={orientation.intendedLearningOutcome}
            topics={orientation.topics}
            tlas={orientation.tlas}
            assessments={orientation.assessments}
            references={orientation.references}
            defaultExpanded
          />
        </section>
      )}

      {courseOutcomes.map((co) => {
        const coWeeks = Array.isArray(co.weeks) ? co.weeks : [];
        const coIlos = Array.isArray(co.ilos) ? co.ilos : [];
        return (
          <React.Fragment key={co.co_id || co.coNumber}>
            <section className={styles.card}>
              <div className={styles.panelHeader}>
                <span className={styles.codeBadge}>{co.coLabel || `CO${co.coNumber}`}</span>
                <span style={{ fontSize: 13, color: '#64748B', fontWeight: 600 }}>
                  {coWeeks.length} {coWeeks.length === 1 ? 'week' : 'weeks'}
                </span>
              </div>

              {coIlos.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {coIlos.map((ilo, idx) => (
                    <div
                      key={ilo.id || idx}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 9,
                        background: '#F8FAFC',
                        border: '1px solid #E5E7EB',
                        fontSize: 13.5,
                        lineHeight: 1.45,
                        color: '#1E293B',
                      }}
                    >
                      <strong style={{ marginRight: 6 }}>{ilo.label || `ILO${idx + 1}`}:</strong>
                      <span>{stripOutcomeBrackets(ilo.description)}</span>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {coWeeks.map((week, wIdx) => (
                  <WeekCoverageCard
                    key={week.week_id || wIdx}
                    title={week.deliveryWeek || `Week ${wIdx + 1}`}
                    allocatedTime={week.allocatedTime}
                    topics={week.topics}
                    tlas={week.tlas}
                    assessments={week.assessments}
                    references={week.references}
                    unresolvedCount={
                      status === 'returned' ? commentCounts[week.week_id] || 0 : 0
                    }
                    defaultExpanded={wIdx === 0}
                  />
                ))}
              </div>
            </section>

            {co.examDivider && (
              <div
                className={`${styles.examMilestoneBar} ${
                  co.examDivider.deliveryWeek ? styles.examMilestoneMajor : ''
                }`}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Flag size={14} aria-hidden="true" />
                  <span>{co.examDivider.label}</span>
                </span>
                {(co.examDivider.deliveryWeek || co.examDivider.allocatedTime) && (
                  <span>
                    {[co.examDivider.deliveryWeek, co.examDivider.allocatedTime]
                      .filter(Boolean)
                      .join(' ')}
                  </span>
                )}
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default MobileCourseCoverageReadOnly;
