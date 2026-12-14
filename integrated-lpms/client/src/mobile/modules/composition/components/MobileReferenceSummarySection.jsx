import React, { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, Globe, Inbox, Unlock } from 'lucide-react';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/CompositionMobile.module.css';

const REF_CATEGORIES = [
  { key: 'Textbook', short: 'Textbooks', prefix: 'TB', Icon: BookOpen },
  { key: 'Open Educational Resources', short: 'OER', prefix: 'OE', Icon: Unlock },
  { key: 'Online Resources', short: 'Online', prefix: 'OR', Icon: Globe },
];

export function MobileReferenceSummarySection({ offeringID, revisionNum, status, fetchJson }) {
  const [viewType, setViewType] = useState('Textbook');
  const [referenceData, setReferenceData] = useState(null);
  const [loading, setLoading] = useState(Boolean(offeringID && revisionNum));
  const [commentCounts, setCommentCounts] = useState({});

  const getDataByType = (payload, type) => {
    const src = payload || {};
    if (Array.isArray(src[type])) return src[type];
    if (src.data && Array.isArray(src.data[type])) return src.data[type];
    const fallback = src.references || src.data?.references;
    if (Array.isArray(fallback)) {
      return fallback.filter((r) => r.type?.toLowerCase() === type.toLowerCase());
    }
    return [];
  };

  useEffect(() => {
    if (!offeringID || !revisionNum) return undefined;
    let mounted = true;
    setLoading(true);
    fetchJson(`/api/courses/${offeringID}/${revisionNum}/references`)
      .then((data) => {
        if (mounted) setReferenceData(data || null);
      })
      .catch(() => {
        if (mounted) setReferenceData(null);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [offeringID, revisionNum, fetchJson]);

  useEffect(() => {
    if (status !== 'returned' || !referenceData) {
      setCommentCounts({});
      return undefined;
    }
    let mounted = true;
    const allItems = REF_CATEGORIES.flatMap((c) => getDataByType(referenceData, c.key));
    if (allItems.length === 0) return undefined;

    const map = {};
    Promise.all(
      allItems
        .filter((r) => r.id)
        .map((r) =>
          fetchJson(`/api/comments/filter/${r.id}/references`)
            .then((comments) => {
              if (!mounted || !Array.isArray(comments)) return;
              const open = comments.filter(
                (c) =>
                  c.resolved_status === false ||
                  c.resolved_status === 0 ||
                  String(c.resolved_status).toLowerCase() === 'false'
              ).length;
              if (open > 0) map[r.id] = open;
            })
            .catch(() => {})
        )
    ).then(() => {
      if (mounted) setCommentCounts(map);
    });

    return () => {
      mounted = false;
    };
  }, [referenceData, status, fetchJson]);

  if (loading) return <MCardSkeleton count={3} />;

  const activeCategory = REF_CATEGORIES.find((c) => c.key === viewType) || REF_CATEGORIES[0];
  const rows = getDataByType(referenceData, activeCategory.key);

  return (
    <div className={styles.pageStack}>
      <div className={styles.segmented3} role="tablist" aria-label="Reference category">
        {REF_CATEGORIES.map((cat) => {
          const count = getDataByType(referenceData, cat.key).length;
          const active = viewType === cat.key;
          return (
            <button
              key={cat.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`${styles.segBtn} ${active ? styles.segBtnActive : ''}`}
              onClick={() => setViewType(cat.key)}
            >
              <span>{cat.short}</span>
              <span className={styles.pillCount}>{count}</span>
            </button>
          );
        })}
      </div>

      {rows.length === 0 ? (
        <div className={styles.stateCard}>
          <div className={styles.stateIcon}>
            <Inbox size={22} aria-hidden="true" />
          </div>
          <h3 className={styles.stateTitle}>No {activeCategory.short.toLowerCase()}</h3>
          <p className={styles.stateText}>
            No {activeCategory.key.toLowerCase()} are listed for this learning plan.
          </p>
        </div>
      ) : (
        <div className={styles.cardGrid}>
          {rows.map((ref, idx) => {
            const unresolved = commentCounts[ref.id] || 0;
            return (
              <article key={ref.id || idx} className={`${styles.card} ${styles.cardCompact}`}>
                <div className={styles.courseCardHeader}>
                  <span className={styles.codeBadge}>
                    {activeCategory.prefix}
                    {idx + 1}
                  </span>
                  <div className={styles.chipRow}>
                    {ref.year && <span className={`${styles.pill} ${styles.pillDue}`}>{ref.year}</span>}
                    {status === 'returned' && unresolved > 0 && (
                      <span className={styles.commentDotBadge}>{unresolved}</span>
                    )}
                  </div>
                </div>

                <h3 className={styles.courseCardTitle}>{ref.title || 'Untitled Reference'}</h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13.5, color: '#475569' }}>
                  <div>
                    <strong style={{ color: '#64748B' }}>Author(s):</strong> {ref.authors || '—'}
                  </div>
                  {activeCategory.key === 'Textbook' && (
                    <div>
                      <strong style={{ color: '#64748B' }}>ISBN:</strong> {ref.isbn || '—'}
                    </div>
                  )}
                </div>

                {ref.link && (
                  <div className={styles.courseCardFooter}>
                    <a
                      href={ref.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
                    >
                      <ExternalLink size={15} aria-hidden="true" />
                      <span>
                        {activeCategory.key === 'Open Educational Resources'
                          ? 'Open Resource'
                          : 'Visit Link'}
                      </span>
                    </a>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default MobileReferenceSummarySection;
