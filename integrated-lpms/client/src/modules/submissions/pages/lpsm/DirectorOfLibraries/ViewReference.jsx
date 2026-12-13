import { useParams, useNavigate } from 'react-router-dom';
import React, { useEffect, useState } from 'react';
import { ArrowLeft, Download, FileText } from 'lucide-react';
import SkeletonA from '../../../layouts/SkeletonA.jsx';
import HeaderA from '../../../components/HeaderA.jsx';
import styles from '../../../styles/ViewReference.module.scss';
import { loadReference, loadReferenceTypes } from '../../../utils/referenceStore.js';
import { typeLabel } from '../../../utils/referenceCatalog.js';
import { titleClass } from '../../../../../shared/PageTitle.jsx';
import { Loading, Bone } from '../../../components/LoadingSkeleton.jsx';

// The details page while the reference loads: the same title and label / value rows, with bones for the values.
const DetailsSkeleton = () => (
  <Loading label="Loading the reference…">
    <div className={styles.container}>
      <div className={styles.header}><h1 className={titleClass}>Reference Details</h1></div>
      <div className={styles.detailGrid} aria-hidden="true">
        {[['TITLE'], ['AUTHORS'], ['REFERENCE TYPE', 'PUBLICATION YEAR'], ['PUBLISHER'], ['STATUS', 'COPIES IN THE LIBRARY']].map((labels, i) => (
          labels.length === 1 ? (
            <div key={i} className={styles.detailRow}>
              <span className={styles.detailLabel}>{labels[0]}</span>
              <Bone w={i === 0 ? '70%' : '45%'} h={16} />
            </div>
          ) : (
            <div key={i} className={styles.detailRow2col}>
              {labels.map(label => (
                <div key={label}><span className={styles.detailLabel}>{label}</span><Bone w="50%" h={16} /></div>
              ))}
            </div>
          )
        ))}
      </div>
    </div>
  </Loading>
);


const ViewReference = () => {
  const { refId: id } = useParams();
  const navigate = useNavigate();
  const [ref, setRef] = useState(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    let live = true;
    loadReferenceTypes()
      .then(() => loadReference(id))
      .then(found => { if (live) { setRef(found); setState(found ? 'ready' : 'missing'); } })
      // A failed request is not "not found": say it could not be loaded.
      .catch(err => { if (live) setState(err && err.status === 404 ? 'missing' : 'error'); });
    return () => { live = false; };
  }, [id]);

  if (!ref) {
    return (
      <SkeletonA
        header={<HeaderA role="Director of Libraries" />}
        content={state === 'loading'
          ? <DetailsSkeleton />
          : <div style={{ background: 'white', height: '100%' }} role={state === 'error' ? 'alert' : undefined}>{state === 'error' ? 'The reference could not be loaded. Reload the page to try again.' : 'Reference not found.'}</div>}
      />
    );
  }

  const content = (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1 className={titleClass}>Reference Details</h1>
      </div>

      <div className={styles.detailGrid}>
        <div className={styles.detailRow}>
          <span className={styles.detailLabel}>TITLE</span>
          <span className={styles.detailValue}>{ref.title}</span>
        </div>
        <div className={styles.detailRow}>
          <span className={styles.detailLabel}>AUTHORS</span>
          <span className={styles.detailValue}>{ref.authors}</span>
        </div>
        <div className={styles.detailRow2col}>
          <div>
            <span className={styles.detailLabel}>REFERENCE TYPE</span>
            <span className={styles.detailValue}>{typeLabel(ref.type)}</span>
          </div>
          <div>
            <span className={styles.detailLabel}>PUBLICATION YEAR</span>
            <span className={styles.detailValue}>{ref.year}</span>
          </div>
        </div>
        <div className={styles.detailRow}>
          <span className={styles.detailLabel}>PUBLISHER</span>
          <span className={styles.detailValue}>{ref.publisher || '—'}</span>
        </div>
        <div className={styles.detailRow2col}>
          <div>
            <span className={styles.detailLabel}>STATUS</span>
            <span className={styles.detailValue}>{(ref.status || 'available').charAt(0).toUpperCase() + (ref.status || 'available').slice(1)}</span>
          </div>
          <div>
            <span className={styles.detailLabel}>COPIES IN THE LIBRARY</span>
            <span className={styles.detailValue}>{ref.copies != null ? ref.copies : 'Not recorded'}</span>
          </div>
        </div>
        <div className={styles.detailRow2col}>
          <div>
            <span className={styles.detailLabel}>SUBJECT / CATEGORY</span>
            <span className={styles.detailValue}>{ref.category || '—'}</span>
          </div>
          <div>
            <span className={styles.detailLabel}>DATE RECEIVED</span>
            <span className={styles.detailValue}>{ref.received || '—'}</span>
          </div>
        </div>
        <div className={styles.detailRow2col}>
          <div>
            <span className={styles.detailLabel}>ISBN / DOI</span>
            <span className={styles.detailValue}>{ref.isbn || '—'}</span>
          </div>
          <div>
            <span className={styles.detailLabel}>EDITION</span>
            <span className={styles.detailValue}>{ref.edition || '—'}</span>
          </div>
        </div>
        {(ref.departments || []).length > 0 && (
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>DEPARTMENT</span>
            <span className={styles.detailValue}>{(ref.departments || []).join(', ')}</span>
          </div>
        )}

        <div className={styles.detailRow}>
          <span className={styles.detailLabel}>UPLOAD DATE</span>
          <span className={styles.detailValue}>
            {ref.uploadDate
              ? new Date(ref.uploadDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
              : '—'}
          </span>
        </div>

        {/* File */}
        <div className={styles.fileSection}>
          <span className={styles.detailLabel}>UPLOADED FILE</span>
          <div className={styles.fileCard}>
            <FileText size={16} />
            <span className={styles.fileName}>{ref.filename}</span>
            <button className="btn btn-secondary btn-sm" type="button">
              <Download size={16} />
              Download
            </button>
          </div>
        </div>
      </div>

      <div className={styles.actions}>
        <button className="btn btn-secondary" type="button" onClick={() => navigate('/role/director-of-libraries/reference-library')}>
          <ArrowLeft size={16} />
          Back to Library
        </button>
        <button className="btn btn-primary" type="button" onClick={() => navigate(`/role/director-of-libraries/edit-reference/${ref.id}`)}>
          Edit Reference
        </button>
      </div>
    </div>
  );

  return (
    <SkeletonA
      header={<HeaderA role="Director of Libraries" />}
      content={content}
    />
  );
};

export default ViewReference;
