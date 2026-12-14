import React, { useMemo, useRef, useState } from 'react';
import { Check, Lock, Trash2, UploadCloud } from 'lucide-react';
import {
  addToLogoLibrary,
  assignLogoToDept,
  getBundledLogos,
  getCurrentLogoKey,
  getLogoLibrary,
  getUsedLogoKeys,
  removeDeptLogo,
  removeFromLogoLibrary,
} from '../../../../modules/course-assignment/services/deptLogos.js';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const MAX_BYTES = 2 * 1024 * 1024;

const fileToDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });

/**
 * Dedicated Mobile & Tablet Department Logo picker & uploader for VPAA.
 * Mirrors desktop LogoUploadModal with identical deptLogos.js storage rules.
 */
export function MobileLogoUploadSheet({ open, dept, departments, onClose, onSaved }) {
  const [library, setLibrary] = useState(() => getLogoLibrary());
  const [bundled, setBundled] = useState(() => getBundledLogos());
  const [currentKey, setCurrentKey] = useState(() => getCurrentLogoKey(dept?.code));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null);
  const inputRef = useRef(null);

  React.useEffect(() => {
    if (!open || !dept?.code) return;
    setLibrary(getLogoLibrary());
    setBundled(getBundledLogos());
    setCurrentKey(getCurrentLogoKey(dept.code));
    setErr('');
    setPendingDelete(null);
  }, [open, dept?.code]);

  const usedElsewhere = useMemo(
    () => getUsedLogoKeys(departments, dept?.code),
    [departments, dept, currentKey, library, bundled]
  );

  const usageByKey = useMemo(() => {
    const map = {};
    (departments || []).forEach((d) => {
      if (!d?.code) return;
      const key = getCurrentLogoKey(d.code);
      if (key && !map[key]) map[key] = d.code;
    });
    return map;
  }, [departments, currentKey, library, bundled]);

  const tiles = useMemo(
    () => [
      { kind: 'none', key: '__none__', name: 'None' },
      ...bundled.map((b) => ({
        kind: 'system',
        key: `bundled:${b.code}`,
        src: b.url,
        name: b.file || b.code,
        code: b.code,
      })),
      ...library.map((e) => ({
        kind: 'uploaded',
        key: e.id,
        src: e.dataUrl,
        name: e.name,
        code: e.code,
        id: e.id,
      })),
    ],
    [bundled, library]
  );

  const refresh = () => {
    setLibrary(getLogoLibrary());
    setBundled(getBundledLogos());
  };

  const handleFiles = async (files) => {
    setErr('');
    if (!files || !files[0] || !dept?.code) return;
    const f = files[0];
    if (!/^image\//.test(f.type)) {
      setErr('Please select an image file (PNG, JPG, SVG, or WebP).');
      return;
    }
    if (f.size > MAX_BYTES) {
      setErr('Logo must be 2 MB or smaller.');
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await fileToDataUrl(f);
      const entry = addToLogoLibrary(f.name, dataUrl, dept.code);
      assignLogoToDept(dept.code, entry.id);
      setCurrentKey(entry.id);
      refresh();
      onSaved?.();
      mobileToast('Department logo updated.');
    } catch (e) {
      setErr(e?.message || 'Could not read the file.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const pickTile = (tile) => {
    if (!dept?.code || busy) return;
    if (tile.kind === 'none') {
      if (currentKey === null) return;
      removeDeptLogo(dept.code);
      setCurrentKey(null);
    } else {
      if (tile.key === currentKey || usedElsewhere.has(tile.key)) return;
      assignLogoToDept(dept.code, tile.key);
      setCurrentKey(tile.key);
    }
    onSaved?.();
    mobileToast(tile.kind === 'none' ? 'Department logo cleared.' : 'Department logo updated.');
  };

  const confirmDeleteUpload = () => {
    if (!pendingDelete || !dept?.code) return;
    removeFromLogoLibrary(pendingDelete.id);
    if (currentKey === pendingDelete.key) setCurrentKey(getCurrentLogoKey(dept.code));
    refresh();
    onSaved?.();
    setPendingDelete(null);
    mobileToast('Logo deleted from library.');
  };

  return (
    <>
      <FullScreenSheet
        open={open}
        onClose={onClose}
        title="Department Logo"
        subtitle={dept ? `${dept.code} · ${dept.name}` : ''}
        preventDismiss={busy}
        footer={
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`}
            onClick={onClose}
            disabled={busy}
          >
            Done
          </button>
        }
      >
        <div className={styles.pageStack}>
          <button
            type="button"
            className={styles.logoDropzone}
            onClick={() => !busy && inputRef.current?.click()}
            disabled={busy}
          >
            <span className={styles.logoDropIcon} aria-hidden="true">
              <UploadCloud size={22} />
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span
                style={{
                  display: 'block',
                  fontSize: 15,
                  fontWeight: 700,
                  color: 'var(--m-ink)',
                }}
              >
                Upload a new logo
              </span>
              {busy ? (
                <MShimmerBar label="Uploading logo…" style={{ marginTop: 6 }} />
              ) : (
                <span
                  style={{
                    display: 'block',
                    fontSize: 13,
                    color: 'var(--m-ink-muted)',
                    marginTop: 2,
                  }}
                >
                  Tap to choose a PNG, JPG, SVG, or WebP file (max 2 MB).
                </span>
              )}
            </span>
          </button>

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => handleFiles(e.target.files)}
          />

          {err && <MobileAlert tone="error">{err}</MobileAlert>}

          <div className={styles.sectionBlock}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--m-ink)' }}>
                Logo Library
              </div>
              <div style={{ fontSize: 13, color: 'var(--m-ink-muted)', marginTop: 2 }}>
                Tap a tile to assign it. Locked logos are already used by another department.
              </div>
            </div>

            <div className={styles.logoGrid}>
              {tiles.map((t) => {
                const isNone = t.kind === 'none';
                const isSystem = t.kind === 'system';
                const isUploaded = t.kind === 'uploaded';
                const isSelected = isNone ? currentKey === null : t.key === currentKey;
                const isLocked = !isNone && !isSelected && usedElsewhere.has(t.key);
                const usingCode = isSelected ? dept?.code : usageByKey[t.key];

                return (
                  <div key={t.key} className={styles.logoTileWrap}>
                    <button
                      type="button"
                      disabled={isLocked || busy}
                      onClick={() => pickTile(t)}
                      className={`${styles.logoTileBtn} ${isNone ? styles.logoTileNone : ''} ${
                        isSelected ? styles.logoTileSelected : ''
                      } ${isLocked ? styles.logoTileLocked : ''}`}
                      aria-label={isNone ? 'No logo' : `Select ${t.name}`}
                      aria-pressed={isSelected}
                    >
                      {isNone ? (
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 600,
                            color: 'var(--m-ink-muted)',
                          }}
                        >
                          No logo
                        </span>
                      ) : (
                        <img
                          src={t.src}
                          alt={t.name}
                          className={`${styles.logoTileImg} ${
                            isLocked ? styles.logoTileImgLocked : ''
                          }`}
                        />
                      )}

                      {isSelected && (
                        <span className={styles.logoBadgeLeft} aria-hidden="true">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}

                      {isLocked ? (
                        <span
                          className={`${styles.logoBadgeRight} ${styles.logoBadgeLocked}`}
                          title="Used by another department"
                        >
                          <Lock size={11} aria-hidden="true" />
                        </span>
                      ) : isSystem ? (
                        <span className={styles.logoBadgeRight} title="System logo — permanent">
                          <Lock size={11} aria-hidden="true" />
                        </span>
                      ) : null}
                    </button>

                    {isUploaded && !isLocked && (
                      <button
                        type="button"
                        className={styles.logoDeleteBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingDelete(t);
                        }}
                        aria-label={`Delete ${t.name} from library`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}

                    <div className={styles.logoTileLabel} title={t.name}>
                      {t.name}
                    </div>
                    {!isNone && usingCode && <span className={styles.logoOwnerTag}>{usingCode}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </FullScreenSheet>

      <MobileConfirmSheet
        open={Boolean(pendingDelete)}
        title="Delete logo?"
        message={
          pendingDelete
            ? `Permanently delete "${pendingDelete.name}" from the logo library? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        zIndex={3600}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteUpload}
      />
    </>
  );
}

export default MobileLogoUploadSheet;
