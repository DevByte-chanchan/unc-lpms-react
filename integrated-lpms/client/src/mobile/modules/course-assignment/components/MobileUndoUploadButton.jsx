import React, { useEffect, useState } from 'react';
import { CornerUpLeft } from 'lucide-react';
import { ImportsAPI } from '../../../../modules/course-assignment/services/api.js';
import { useUndoToastVisible } from '../../../../modules/course-assignment/services/undoToast.js';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

/**
 * Touch-friendly Undo Upload / Addition button synchronized with server-side 30s ImportBatch window.
 * Reuses ImportsAPI.latest and ImportsAPI.undo verbatim.
 */
export function MobileUndoUploadButton({
  entity,
  periodId,
  disabled = false,
  refreshKey = 0,
  onUndone,
  hideWhenEmpty = false,
}) {
  const [batch, setBatch] = useState(null);
  const [msLeft, setMsLeft] = useState(0);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  const toastVisible = useUndoToastVisible();

  useEffect(() => {
    if (!periodId) {
      setBatch(null);
      return undefined;
    }
    let cancelled = false;
    ImportsAPI.latest(entity, periodId)
      .then((res) => {
        if (cancelled) return;
        const found = res && res.batch ? res.batch : null;
        setBatch(found);
        setMsLeft(found ? found.ms_remaining : 0);
      })
      .catch(() => {
        if (!cancelled) setBatch(null);
      });
    return () => {
      cancelled = true;
    };
  }, [entity, periodId, refreshKey, tick]);

  useEffect(() => {
    if (!batch) return undefined;
    const deadline = Date.now() + batch.ms_remaining;
    setMsLeft(batch.ms_remaining);
    const id = setInterval(() => {
      const left = deadline - Date.now();
      if (left <= 0) {
        setBatch(null);
        setAsking(false);
        setMsLeft(0);
        return;
      }
      setMsLeft(left);
    }, 250);
    return () => clearInterval(id);
  }, [batch]);

  const doUndo = async () => {
    if (!batch || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await ImportsAPI.undo(batch.id);
      setBatch(null);
      setAsking(false);
      setTick((n) => n + 1);
      mobileToast(
        res?.filename ? 'Upload undone. Nothing was saved or sent.' : 'Change undone. Nothing was saved.',
        'success'
      );
      if (onUndone) await onUndone();
    } catch (err) {
      setError(err?.message || 'Undo failed.');
    } finally {
      setBusy(false);
    }
  };

  const nothingToUndo = !batch;
  const isDisabled = disabled || nothingToUndo || busy;
  const isAdd = Boolean(batch && batch.action === 'add');
  const secondsLeft = Math.max(0, Math.ceil(msLeft / 1000));
  const showCountdown = !nothingToUndo && (isAdd || !toastVisible);

  if (hideWhenEmpty && nothingToUndo && !asking && !busy) return null;

  return (
    <>
      <button
        type="button"
        className={`${styles.btn} ${styles.btnSecondary}`}
        disabled={isDisabled}
        onClick={() => {
          setError('');
          setAsking(true);
        }}
        title={
          nothingToUndo
            ? 'Nothing to undo — a change can be reversed for 30 seconds after you make it.'
            : `Undo (${secondsLeft}s left)`
        }
      >
        <CornerUpLeft size={16} aria-hidden="true" />
        <span>Undo</span>
        {showCountdown && (
          <span style={{ color: '#B91C1C', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            {secondsLeft}s
          </span>
        )}
      </button>

      <MobileConfirmSheet
        open={asking}
        title={isAdd ? 'Undo this addition?' : 'Undo this upload?'}
        tone="danger"
        confirmLabel="Undo"
        busyLabel="Undoing…"
        busy={busy}
        onConfirm={doUndo}
        onCancel={() => {
          if (!busy) {
            setAsking(false);
            setError('');
          }
        }}
      >
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
          {isAdd ? (
            <>
              This removes <strong>“{batch?.subject || 'the row you added'}”</strong> and restores the{' '}
              {batch?.label || 'list'} to how it was before you added it.
            </>
          ) : (
            <>
              This restores the {batch?.label || 'list'} to how it was before{' '}
              {batch?.filename ? `“${batch.filename}”` : 'the last file'} was uploaded.
            </>
          )}
        </p>
        <p style={{ margin: '10px 0 0', fontSize: 14, lineHeight: 1.45, color: '#111827', fontWeight: 600 }}>
          Any changes made since then will be lost.
        </p>
        {error && (
          <p style={{ margin: '10px 0 0', fontSize: 14, color: '#B91C1C', fontWeight: 500 }} role="alert">
            {error}
          </p>
        )}
      </MobileConfirmSheet>
    </>
  );
}

export default MobileUndoUploadButton;
