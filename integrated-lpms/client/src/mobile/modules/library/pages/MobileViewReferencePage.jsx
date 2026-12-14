import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Edit2, ExternalLink, FileText } from 'lucide-react';
import {
  loadReference,
  loadReferenceTypes,
} from '../../../../modules/submissions/utils/referenceStore.js';
import { typeLabel } from '../../../../modules/submissions/utils/referenceCatalog.js';
import { sanitizeUrl } from '../../../../modules/submissions/utils/sanitize.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/LibraryMobile.module.css';

/**
 * Dedicated Mobile & Tablet standalone View Reference page
 * (/role/director-of-libraries/view-reference/:refId).
 */
export function MobileViewReferencePage() {
  const { refId: id } = useParams();
  const navigate = useNavigate();
  const [ref, setRef] = useState(null);
  const [state, setState] = useState('loading'); // 'loading' | 'ready' | 'missing' | 'error'

  useEffect(() => {
    let live = true;
    setState('loading');
    loadReferenceTypes()
      .then(() => loadReference(id))
      .then((found) => {
        if (live) {
          setRef(found);
          setState(found ? 'ready' : 'missing');
        }
      })
      .catch((err) => {
        if (live) setState(err?.status === 404 ? 'missing' : 'error');
      });
    return () => {
      live = false;
    };
  }, [id]);

  const safeLink = sanitizeUrl(ref?.link);

  return (
    <MobileShell
      title="Reference Details"
      topBarTitle="Reference Details"
      onBack={() => navigate('/library/references')}
      backLabel="Back to library"
      hideBottomNav
    >
      <div className={styles.pageStack}>
        {state === 'loading' ? (
          <MCardSkeleton count={3} label="Loading reference…" />
        ) : !ref ? (
          <>
            <MobileAlert tone={state === 'error' ? 'error' : 'info'}>
              {state === 'error'
                ? 'The reference could not be loaded. Reload to try again.'
                : 'Reference not found.'}
            </MobileAlert>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnBlock}`}
              onClick={() => navigate('/library/references')}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to Library</span>
            </button>
          </>
        ) : (
          <>
            <div className={styles.card}>
              <div className={styles.cardTopRow}>
                <div className={styles.refTitle} style={{ flex: 1 }}>
                  {ref.title}
                </div>
                <span
                  className={`${styles.pill} ${styles.pillNoWrap} ${
                    ref.archived ? styles.pillNeutral : styles.pillGood
                  }`}
                >
                  {ref.archived ? 'Archived' : 'Active'}
                </span>
              </div>

              <dl className={styles.metaList}>
                {[
                  ['Authors', ref.authors || '—'],
                  ['Reference Type', typeLabel(ref.type) || '—'],
                  ['Publication Year', ref.year || '—'],
                  ['Publisher', ref.publisher || '—'],
                  [
                    'Status',
                    (ref.status || 'available').charAt(0).toUpperCase() +
                      (ref.status || 'available').slice(1),
                  ],
                  ['Copies in Library', ref.copies != null ? ref.copies : 'Not recorded'],
                  ['Subject / Category', ref.category || '—'],
                  ['Date Received', ref.received || '—'],
                  ['ISBN / DOI', ref.isbn || '—'],
                  ['Edition', ref.edition || '—'],
                  ...(ref.departments?.length
                    ? [['Department', ref.departments.join(', ')]]
                    : []),
                  [
                    'Upload Date',
                    ref.uploadDate
                      ? new Date(ref.uploadDate).toLocaleDateString('en-US', {
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                        })
                      : '—',
                  ],
                ].map(([label, val]) => (
                  <div key={label} className={styles.metaPair}>
                    <dt className={styles.metaTerm}>{label}</dt>
                    <dd className={styles.metaVal}>{val}</dd>
                  </div>
                ))}

                {safeLink && (
                  <div className={styles.metaPair}>
                    <dt className={styles.metaTerm}>Resource Link</dt>
                    <dd className={styles.metaVal}>
                      <a
                        href={safeLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                        style={{ textDecoration: 'none', marginTop: 4 }}
                      >
                        <ExternalLink size={15} aria-hidden="true" />
                        <span>Open resource</span>
                      </a>
                    </dd>
                  </div>
                )}
              </dl>

              {ref.filename && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 'var(--m-radius-sm)',
                    border: '1px solid var(--m-border)',
                    background: 'var(--m-canvas)',
                  }}
                >
                  <FileText size={18} color="var(--m-ink-muted)" aria-hidden="true" />
                  <span style={{ fontSize: 14, color: 'var(--m-ink)', flex: 1, overflowWrap: 'anywhere' }}>
                    {ref.filename}
                  </span>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                style={{ flex: 1 }}
                onClick={() => navigate('/library/references')}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ flex: 1.3 }}
                onClick={() => navigate(`/role/director-of-libraries/edit-reference/${ref.id}`)}
              >
                <Edit2 size={16} aria-hidden="true" />
                <span>Edit Reference</span>
              </button>
            </div>
          </>
        )}
      </div>
    </MobileShell>
  );
}

export default MobileViewReferencePage;
