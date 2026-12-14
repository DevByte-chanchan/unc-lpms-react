import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Lock,
  PenLine,
  RotateCcw,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { useAuth } from '../../shared/AuthContext.jsx';
import { API_BASE, AuthAPI, fetchJson, getStoredToken } from '../../shared/api.js';
import { initialsOf } from '../../shared/initials.js';
import { cleanSignatureFile } from '../../shared/shell/signatureCleanup.js';
import { FullScreenSheet } from './FullScreenSheet.jsx';
import { MobileAlert } from './MobileAlert.jsx';
import { MobileConfirmSheet } from './MobileConfirmSheet.jsx';
import { MBone, MShimmerBar } from './MobileSkeleton.jsx';
import { mobileToast } from './MobileToast.jsx';
import styles from './MobileSettingsSheet.module.css';

const SIGNATURE_ROLES = new Set([
  'Instructor',
  'Industry Consultant',
  'Program Head',
  'Director of Libraries',
  'Dean',
]);

const TABS = [
  { key: 'account', label: 'Account', Icon: User },
  { key: 'security', label: 'Security', Icon: Lock },
  { key: 'signature', label: 'Signature', Icon: PenLine, requireSigRole: true },
];

function authHeaders() {
  const token = getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function MobileSecurityTab() {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const setField = (field) => (event) => {
    setDone(false);
    setForm((prev) => ({ ...prev, [field]: event.target.value }));
  };

  const rules = [
    { label: 'At least 8 characters', ok: form.newPassword.length >= 8 },
    {
      label: 'A letter and a number',
      ok: /[a-z]/i.test(form.newPassword) && /[0-9]/.test(form.newPassword),
    },
    {
      label: 'Different from the current password',
      ok: Boolean(form.newPassword) && form.newPassword !== form.currentPassword,
    },
    {
      label: 'Confirmation matches',
      ok: Boolean(form.confirm) && form.confirm === form.newPassword,
    },
  ];
  const ready = Boolean(form.currentPassword) && rules.every((r) => r.ok);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setDone(false);
    if (form.newPassword !== form.confirm) {
      setError('The new password and its confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      await AuthAPI.changePassword(form.currentPassword, form.newPassword);
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      setDone(true);
      mobileToast('Your password was changed.', 'success');
    } catch (err) {
      setError(err?.message || 'Could not change password.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => setShow((s) => !s);

  return (
    <div className={styles.card}>
      <div>
        <h3 className={styles.cardTitle}>Change Password</h3>
        <p className={styles.cardSub}>
          Use at least 8 characters with a letter and a number, different from your current
          password.
        </p>
      </div>

      <form className={styles.form} onSubmit={submit} noValidate>
        <div>
          <label className={styles.fieldLabel} htmlFor="m-sec-current">
            Current password
          </label>
          <div className={styles.inputWrap}>
            <input
              id="m-sec-current"
              className={styles.input}
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••"
              value={form.currentPassword}
              onChange={setField('currentPassword')}
            />
            <button
              type="button"
              className={styles.eyeBtn}
              onClick={toggle}
              aria-label={show ? 'Hide passwords' : 'Show passwords'}
              aria-pressed={show}
            >
              {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <div>
          <label className={styles.fieldLabel} htmlFor="m-sec-new">
            New password
          </label>
          <div className={styles.inputWrap}>
            <input
              id="m-sec-new"
              className={styles.input}
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="••••••••"
              value={form.newPassword}
              onChange={setField('newPassword')}
            />
            <button
              type="button"
              className={styles.eyeBtn}
              onClick={toggle}
              aria-label={show ? 'Hide passwords' : 'Show passwords'}
              aria-pressed={show}
            >
              {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {form.newPassword && (
          <ul className={styles.rules} aria-live="polite">
            {rules.map((rule) => (
              <li
                key={rule.label}
                className={`${styles.ruleItem} ${rule.ok ? styles.ruleGood : styles.ruleBad}`}
              >
                {rule.ok ? (
                  <CheckCircle2 size={15} aria-hidden="true" />
                ) : (
                  <Circle size={15} aria-hidden="true" />
                )}
                <span>{rule.label}</span>
              </li>
            ))}
          </ul>
        )}

        <div>
          <label className={styles.fieldLabel} htmlFor="m-sec-confirm">
            Confirm new password
          </label>
          <div className={styles.inputWrap}>
            <input
              id="m-sec-confirm"
              className={styles.input}
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="••••••••"
              value={form.confirm}
              onChange={setField('confirm')}
            />
            <button
              type="button"
              className={styles.eyeBtn}
              onClick={toggle}
              aria-label={show ? 'Hide passwords' : 'Show passwords'}
              aria-pressed={show}
            >
              {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {error && <MobileAlert tone="error">{error}</MobileAlert>}
        {done && <MobileAlert tone="success">Your password was changed.</MobileAlert>}

        <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={busy || !ready}>
          {busy ? (
            <>
              <MShimmerBar inline label="Saving…" width={32} />
              <span>Saving…</span>
            </>
          ) : (
            'Change password'
          )}
        </button>
      </form>
    </div>
  );
}

function MobileSignatureTab() {
  const [saved, setSaved] = useState(undefined); // undefined=loading, null=none, string=objectUrl
  const [file, setFile] = useState(null);
  const [strength, setStrength] = useState(50);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const inputRef = useRef(null);

  const loadSaved = useCallback(async () => {
    try {
      const res = await fetchJson('/api/profile');
      const profile = res?.profile || res?.user || res;
      if (!profile?.hasSignature && !profile?.has_signature) {
        setSaved(null);
        return;
      }
      const imgRes = await fetch(`${API_BASE}/api/profile/signature`, {
        credentials: 'include',
        headers: authHeaders(),
      });
      if (imgRes.status === 503) {
        setSaved(null);
        setError('Signatures are not set up on this server yet.');
        return;
      }
      setSaved(imgRes.ok ? URL.createObjectURL(await imgRes.blob()) : null);
    } catch (err) {
      setSaved(null);
      setError(err?.message || 'Your signature could not be loaded.');
    }
  }, []);

  useEffect(() => {
    loadSaved();
  }, [loadSaved]);

  useEffect(() => () => {
    if (typeof saved === 'string') URL.revokeObjectURL(saved);
  }, [saved]);

  useEffect(() => () => {
    if (draft?.url) URL.revokeObjectURL(draft.url);
  }, [draft]);

  useEffect(() => {
    if (!file) return undefined;
    let active = true;
    cleanSignatureFile(file, strength)
      .then((blob) => {
        if (!active) return;
        if (!blob) {
          setDraft(null);
          setError('No ink was found. Move the slider right, or use a darker photo on plain paper.');
          return;
        }
        setError('');
        setDraft({ blob, url: URL.createObjectURL(blob) });
      })
      .catch(() => {
        if (active) setError('This picture could not be read. Use a PNG or JPEG photo or scan.');
      });
    return () => {
      active = false;
    };
  }, [file, strength]);

  const handlePick = (chosen) => {
    setError('');
    if (!chosen) return;
    if (!/^image\/(png|jpeg)$/.test(chosen.type)) {
      setError('Use a PNG or JPEG picture.');
      return;
    }
    setFile(chosen);
  };

  const handleSave = async () => {
    if (!draft) return;
    if (draft.blob.size > 1024 * 1024) {
      setError('The cleaned picture is larger than 1 MB. Use a smaller or closer photo.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('signature', draft.blob, 'signature.png');
      const res = await fetch(`${API_BASE}/api/profile/signature`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: formData,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || `The signature was not saved (${res.status}).`);
      }
      setFile(null);
      setDraft(null);
      if (inputRef.current) inputRef.current.value = '';
      await loadSaved();
      mobileToast('Signature saved. It will appear on the plans you prepare or approve.', 'success');
    } catch (err) {
      setError(err?.message || 'The signature was not saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveConfirmed = async () => {
    setConfirmRemove(false);
    setBusy(true);
    setError('');
    try {
      await fetchJson('/api/profile/signature', { method: 'DELETE' });
      setSaved(null);
      mobileToast('Signature removed.', 'success');
    } catch (err) {
      setError(err?.message || 'The signature was not removed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={styles.footnote}>
        Your signature is printed above your name on the learning plans you prepared or approved,
        only for the steps you completed. It is stored encrypted and only you can see it here.
      </div>

      <div className={styles.card}>
        <h3 className={styles.cardTitle}>Current Signature</h3>
        <div className={styles.sigPreviewBox}>
          {saved === undefined ? (
            <MBone w={160} h={48} radius={10} />
          ) : typeof saved === 'string' ? (
            <img src={saved} alt="Current digital signature" className={styles.sigImg} />
          ) : (
            <span className={styles.sigEmpty}>No signature uploaded yet</span>
          )}
        </div>
        {typeof saved === 'string' && (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnDangerOutline}`}
            onClick={() => setConfirmRemove(true)}
            disabled={busy}
          >
            <Trash2 size={17} aria-hidden="true" />
            <span>Remove signature</span>
          </button>
        )}
      </div>

      <div className={styles.card}>
        <div>
          <h3 className={styles.cardTitle}>
            {typeof saved === 'string' ? 'Replace Signature' : 'Upload Signature'}
          </h3>
          <p className={styles.cardSub}>
            Sign on plain white paper with a dark pen, then take a straight, well-lit photo or scan
            (PNG or JPEG).
          </p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg"
          hidden
          aria-label="Signature picture"
          onChange={(e) => handlePick(e.target.files?.[0])}
        />

        <button
          type="button"
          className={`${styles.btn} ${styles.btnSecondary}`}
          onClick={() => inputRef.current?.click()}
          disabled={busy}
        >
          <Upload size={17} aria-hidden="true" />
          <span>Choose a picture</span>
        </button>

        {file && (
          <div className={styles.form}>
            <div className={styles.sigPreviewBox}>
              {draft?.url ? (
                <img src={draft.url} alt="Cleaned signature preview" className={styles.sigImg} />
              ) : (
                <span className={styles.sigEmpty}>Cleaning background…</span>
              )}
            </div>

            <div className={styles.sliderWrap}>
              <div className={styles.sliderHead}>
                <label htmlFor="m-sig-strength">Background removal</label>
                <span>{strength}%</span>
              </div>
              <p className={styles.fieldHint}>
                Lower removes more paper; higher keeps fainter ink strokes.
              </p>
              <input
                id="m-sig-strength"
                className={styles.rangeInput}
                type="range"
                min="0"
                max="100"
                value={strength}
                onChange={(e) => setStrength(Number(e.target.value))}
              />
            </div>

            <div className={styles.btnRow}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                disabled={busy}
                onClick={() => {
                  setFile(null);
                  setDraft(null);
                  if (inputRef.current) inputRef.current.value = '';
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={busy || !draft}
                onClick={handleSave}
              >
                {busy ? (
                  <>
                    <MShimmerBar inline label="Saving…" width={28} />
                    <span>Saving…</span>
                  </>
                ) : (
                  'Save signature'
                )}
              </button>
            </div>
          </div>
        )}

        {error && <MobileAlert tone="error">{error}</MobileAlert>}
      </div>

      <MobileConfirmSheet
        open={confirmRemove}
        title="Remove your signature?"
        message="Exports will show only your name again."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        tone="danger"
        onCancel={() => setConfirmRemove(false)}
        onConfirm={handleRemoveConfirmed}
      />
    </>
  );
}

export function MobileSettingsSheet({ open, onClose, initialTab = 'account' }) {
  const { user, activeRole, roles = [], logout } = useAuth();
  const [tab, setTab] = useState(initialTab);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setResetError('');
    }
  }, [open, initialTab]);

  const userRoles = roles.length ? roles : [activeRole].filter(Boolean);
  const hasSigRole = userRoles.some((r) => SIGNATURE_ROLES.has(r));
  const visibleTabs = TABS.filter((t) => !t.requireSigRole || hasSigRole);
  const current = visibleTabs.find((t) => t.key === tab) || visibleTabs[0];

  const handleConfirmReset = async () => {
    setConfirmingReset(false);
    if (resetting) return;
    setResetError('');
    setResetting(true);
    try {
      await AuthAPI.resetDatabase();
      try {
        await logout();
      } catch {
        // Session already cleared by resetDatabase
      }
      window.location.assign('/login');
    } catch (err) {
      setResetError(err?.message || 'Could not reset and reseed the database.');
      setResetting(false);
    }
  };

  return (
    <>
      <FullScreenSheet
        open={open}
        onClose={onClose}
        title="Settings"
        subtitle="Account details, password & signature"
        surface="canvas"
        noPadding
        tabletMode="modal"
        preventDismiss={resetting}
      >
        <div className={styles.tabsBar} role="tablist" aria-label="Settings sections">
          {visibleTabs.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={current.key === item.key}
              disabled={resetting}
              className={`${styles.tabBtn} ${
                current.key === item.key ? styles.tabBtnActive : ''
              }`}
              onClick={() => setTab(item.key)}
            >
              <item.Icon size={16} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className={styles.tabContent}>
          {current.key === 'account' && (
            <>
              <div className={styles.card}>
                <div className={styles.profileRow}>
                  <span className={styles.avatar} aria-hidden="true">
                    {initialsOf(user?.name)}
                  </span>
                  <div className={styles.profileText}>
                    <span className={styles.profileName}>{user?.name || '—'}</span>
                    <span className={styles.profileEmail}>{user?.email || '—'}</span>
                  </div>
                </div>

                <div>
                  <span className={styles.fieldLabel}>Assigned Roles</span>
                  <p className={styles.fieldHint}>
                    Switch between roles anytime from the top-right account menu.
                  </p>
                  <div className={styles.roleChips}>
                    {userRoles.map((role) => (
                      <span
                        key={role}
                        className={`${styles.roleChip} ${
                          role === activeRole ? styles.roleChipOn : ''
                        }`}
                      >
                        {role}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className={styles.footnote}>
                Your name, e-mail, and roles are managed under User Accounts.
              </div>

              {import.meta.env.DEV && user?.canResetDatabase && (
                <div className={styles.dangerCard}>
                  <div className={styles.dangerTitle}>Reset &amp; Reseed Database</div>
                  <p className={styles.dangerText}>
                    Wipe all database tables and reseed the initial UNC-LPMS data across all
                    modules. You will be signed out when finished.
                  </p>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnDanger}`}
                    disabled={resetting}
                    onClick={() => setConfirmingReset(true)}
                  >
                    <RotateCcw size={17} aria-hidden="true" />
                    <span>{resetting ? 'Resetting database…' : 'Wipe & Reseed Database'}</span>
                  </button>
                  {resetError && <MobileAlert tone="error">{resetError}</MobileAlert>}
                </div>
              )}
            </>
          )}

          {current.key === 'security' && <MobileSecurityTab />}
          {current.key === 'signature' && <MobileSignatureTab />}
        </div>
      </FullScreenSheet>

      <MobileConfirmSheet
        open={confirmingReset}
        title="Wipe and reseed database?"
        message="This will permanently erase all current changes in the database and restore the initial seeded data for all modules. You will be signed out when the reset finishes."
        confirmLabel="Wipe & Reseed"
        cancelLabel="Cancel"
        tone="danger"
        onCancel={() => setConfirmingReset(false)}
        onConfirm={handleConfirmReset}
      />
    </>
  );
}

export default MobileSettingsSheet;
