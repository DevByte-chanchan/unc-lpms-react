import React, { useEffect, useState } from 'react';
import { Edit3, Save, X } from 'lucide-react';
import { fetchJson as defaultFetchJson } from '../../../../modules/composition/utils/api.js';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/CompositionMobile.module.css';

const MIN_DESCRIPTION_CHARS = 50;

const META_FIELDS = [
  { key: 'code', label: 'Course No.' },
  { key: 'name', label: 'Course Title', bold: true },
  { key: 'credits', label: 'Credit' },
  { key: 'contact', label: 'Contact Hours / Week' },
  { key: 'prerequisites', label: 'Pre-requisites' },
  { key: 'class', label: 'Classification / Field' },
  { key: 'cmo', label: 'CMO' },
  { key: 'revision', label: 'Syllabus Revision No.' },
  { key: 'year', label: 'Year Level' },
  { key: 'sem', label: 'Term' },
];

export function MobileCourseDetailsSection({
  offeringID,
  revisionNum,
  fetchJson = defaultFetchJson,
  isReadOnly = false,
}) {
  const [data, setData] = useState({
    code: '',
    name: '',
    description: '',
    credits: '',
    contact: '',
    prerequisites: '',
    class: '',
    cmo: '',
    revision: 0,
    year: '',
    sem: '',
  });
  const [loading, setLoading] = useState(Boolean(offeringID && revisionNum));
  const [error, setError] = useState(null);

  const [isEditing, setIsEditing] = useState(false);
  const [draftDesc, setDraftDesc] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!offeringID || !revisionNum) return undefined;
    let mounted = true;
    setLoading(true);
    setError(null);
    fetchJson(`/api/course-details/${offeringID}/${revisionNum}`)
      .then((res) => {
        if (!mounted || !res) return;
        setData({
          code: res.code ?? '',
          name: res.name ?? '',
          description: res.description ?? '',
          credits: res.credits ?? '',
          contact: res.contact ?? '',
          prerequisites: res.prerequisites ?? '',
          class: res.class ?? '',
          cmo: res.cmo ?? '',
          revision: res.revision ?? 0,
          year: res.year ?? '',
          sem: res.sem ?? '',
        });
      })
      .catch((err) => {
        if (mounted) setError(err?.message || 'Failed to load course details.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [offeringID, revisionNum, fetchJson]);

  if (loading) return <MCardSkeleton count={2} />;
  if (error) return <MobileAlert tone="error">{error}</MobileAlert>;

  const trimmed = String(draftDesc ?? '').trim();
  const charCount = trimmed.length;
  const isValid = charCount >= MIN_DESCRIPTION_CHARS;
  const hasChanges = (draftDesc ?? '') !== (data.description ?? '');
  const canSave = hasChanges && isValid;

  const handleSaveConfirm = async () => {
    setSaving(true);
    try {
      await fetchJson(`/api/course-details/${offeringID}/${revisionNum}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: draftDesc }),
      });
      setData((prev) => ({ ...prev, description: draftDesc }));
      setIsEditing(false);
      setShowConfirm(false);
      mobileToast('Course description saved.', 'success');
    } catch (err) {
      mobileToast(err?.message || 'Failed to save course description.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.pageStack}>
      {/* Course Description Card */}
      <section className={styles.card} aria-label="Course Description">
        <div className={styles.panelHeader}>
          <h2 className={styles.panelTitle}>Course Description</h2>
          {!isReadOnly && !isEditing && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() => {
                setDraftDesc(data.description || '');
                setIsEditing(true);
              }}
            >
              <Edit3 size={15} aria-hidden="true" />
              <span>Edit Description</span>
            </button>
          )}
        </div>

        {isEditing ? (
          <div className={styles.fieldGroup}>
            <textarea
              className={`${styles.textarea} ${!isValid ? styles.inputInvalid : ''}`}
              rows={6}
              value={draftDesc}
              onChange={(e) => setDraftDesc(e.target.value)}
              placeholder={`Enter course description (at least ${MIN_DESCRIPTION_CHARS} characters)…`}
              aria-label="Course Description"
            />
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 13,
                color: isValid ? '#047857' : '#B91C1C',
                fontWeight: 500,
                flexWrap: 'wrap',
              }}
            >
              <span>
                {isValid
                  ? `Minimum ${MIN_DESCRIPTION_CHARS} characters met`
                  : `Minimum ${MIN_DESCRIPTION_CHARS} characters required (${
                      MIN_DESCRIPTION_CHARS - charCount
                    } more needed)`}
              </span>
              <span>
                {charCount} / {MIN_DESCRIPTION_CHARS} min
              </span>
            </div>
            <div className={styles.sheetFooterRow} style={{ marginTop: 6 }}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                onClick={() => {
                  setIsEditing(false);
                  setShowConfirm(false);
                }}
              >
                <X size={15} aria-hidden="true" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                disabled={!canSave}
                onClick={() => setShowConfirm(true)}
              >
                <Save size={15} aria-hidden="true" />
                <span>Save Description</span>
              </button>
            </div>
          </div>
        ) : (
          <p
            style={{
              margin: 0,
              fontSize: 15,
              lineHeight: 1.6,
              color: data.description ? '#1E293B' : '#94A3B8',
              whiteSpace: 'pre-wrap',
            }}
          >
            {data.description || 'No course description provided yet.'}
          </p>
        )}
      </section>

      {/* Course Metadata Card */}
      <section className={styles.card} aria-label="Course Details">
        <h2 className={styles.panelTitle}>Course Information</h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 12,
          }}
        >
          {META_FIELDS.map((f) => {
            const val = data[f.key];
            return (
              <div
                key={f.key}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#F8FAFC',
                  border: '1px solid #E5E7EB',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 600, color: '#64748B' }}>{f.label}</span>
                <span
                  style={{
                    fontSize: 14.5,
                    fontWeight: f.bold ? 700 : 500,
                    color: '#0F172A',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {val !== '' && val !== null && val !== undefined ? String(val) : '—'}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <MobileConfirmSheet
        open={showConfirm}
        title="Confirm Changes"
        confirmLabel="Yes, Save Description"
        busyLabel="Saving…"
        busy={saving}
        onConfirm={handleSaveConfirm}
        onCancel={() => !saving && setShowConfirm(false)}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          Are you sure you want to update the course description for this syllabus? Once saved, this
          change will be recorded in the database.
        </p>
      </MobileConfirmSheet>
    </div>
  );
}

export default MobileCourseDetailsSection;
