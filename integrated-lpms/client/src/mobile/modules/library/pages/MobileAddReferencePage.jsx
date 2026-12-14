import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useReferenceForm } from '../../../../modules/submissions/components/useReferenceForm.js';
import { loadReference } from '../../../../modules/submissions/utils/referenceStore.js';
import { apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import { MobileReferenceFields } from '../components/MobileReferenceFields.jsx';
import styles from '../styles/LibraryMobile.module.css';

/**
 * Dedicated Mobile & Tablet standalone Add / Edit Reference page
 * (/role/director-of-libraries/add-reference & /edit-reference/:refId).
 */
export function MobileAddReferencePage() {
  const navigate = useNavigate();
  const { refId: id } = useParams();
  const isEditMode = Boolean(id);

  const [record, setRecord] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(!isEditMode);
  const [saveError, setSaveError] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);

  const form = useReferenceForm(record);

  useEffect(() => {
    if (!isEditMode) return undefined;
    let live = true;
    setLoaded(false);
    setLoadError('');
    loadReference(id)
      .then((found) => {
        if (live) {
          setRecord(found);
          setLoaded(true);
        }
      })
      .catch((err) => {
        if (live) {
          setLoadError(apiErrorMessage(err, 'Reference not found.'));
          setLoaded(true);
        }
      });
    return () => {
      live = false;
    };
  }, [id, isEditMode]);

  const handleBack = () => {
    if (form.dirty) setDiscardOpen(true);
    else navigate(-1);
  };

  const handleSave = async () => {
    setSaveError('');
    const result = await form.save();
    if (!result.ok) {
      setSaveError(result.message);
      return;
    }
    mobileToast(isEditMode ? 'Reference updated.' : 'Reference added.');
    navigate('/library/references');
  };

  const saveDisabled = form.saving || !loaded || Boolean(loadError) || !form.typesReady || !form.values?.type;

  return (
    <MobileShell
      title={isEditMode ? 'Edit Reference' : 'Add Reference'}
      topBarTitle={isEditMode ? 'Edit Reference' : 'Add Reference'}
      onBack={handleBack}
      backLabel="Back to library"
      hideBottomNav
    >
      <div className={styles.pageStack}>
        {(loadError || form.typesError) && (
          <MobileAlert tone="error">{loadError || form.typesError}</MobileAlert>
        )}
        {saveError && <MobileAlert tone="error">{saveError}</MobileAlert>}

        {!loaded || (!form.typesReady && !form.typesError) ? (
          <MCardSkeleton count={3} label="Loading reference form…" />
        ) : !loadError ? (
          <>
            <div className={styles.card}>
              <MobileReferenceFields
                value={form.values}
                errors={form.errors}
                onChange={form.change}
                onBlur={form.check}
              />
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                style={{ flex: 1 }}
                disabled={form.saving}
                onClick={handleBack}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ flex: 1.4 }}
                disabled={saveDisabled}
                onClick={handleSave}
              >
                {form.saving ? <MShimmerBar inline width={26} label="Saving…" /> : null}
                <span>{form.saving ? 'Saving…' : isEditMode ? 'Update' : 'Save'}</span>
              </button>
            </div>
          </>
        ) : null}
      </div>

      <MobileConfirmSheet
        open={discardOpen}
        title="Discard unsaved changes?"
        message="The reference details you entered will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="danger"
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => {
          setDiscardOpen(false);
          navigate(-1);
        }}
      />
    </MobileShell>
  );
}

export default MobileAddReferencePage;
