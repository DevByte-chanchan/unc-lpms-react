import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Trash2, Upload } from 'lucide-react';
import { API_BASE, AuthAPI, api, getStoredToken } from '../../../shared/api.js';
import { useAuth } from '../../../shared/AuthContext.jsx';
import { MobileShell } from '../../layouts/MobileShell.jsx';
import { MobileAlert } from '../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../components/MobileConfirmSheet.jsx';
import { MBone, MShimmerBar } from '../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../components/MobileToast.jsx';
import styles from './MobileProfilePage.module.css';

function authHeaders() {
  const token = getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function MobileProfilePage() {
  const { user, refresh } = useAuth();
  const [profile, setProfile] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currPw, setCurrPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  const [sigUrl, setSigUrl] = useState(null);
  const [hasSig, setHasSig] = useState(false);
  const [sigBusy, setSigBusy] = useState(false);
  const [confirmRemoveSig, setConfirmRemoveSig] = useState(false);
  const fileRef = useRef(null);

  const fetchSignaturePreview = useCallback(async () => {
    try {
      const imgRes = await fetch(`${API_BASE}/api/profile/signature?t=${Date.now()}`, {
        credentials: 'include',
        headers: authHeaders(),
      });
      if (imgRes.ok) {
        const blob = await imgRes.blob();
        setSigUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
      } else {
        setSigUrl(null);
      }
    } catch {
      setSigUrl(null);
    }
  }, []);

  const load = useCallback(async () => {
    setLoadingProfile(true);
    try {
      const res = await api.get('/api/profile');
      const p = res?.user || res?.profile || res;
      setProfile(p);
      setName(p?.name || user?.name || '');
      setTitle(p?.title || p?.position || '');
      const present = Boolean(p?.has_signature || p?.hasSignature || p?.signature_mime);
      setHasSig(present);
      if (present) {
        await fetchSignaturePreview();
      } else {
        setSigUrl(null);
      }
    } catch (e) {
      setErr(e?.message || 'Could not load profile.');
    } finally {
      setLoadingProfile(false);
    }
  }, [user?.name, fetchSignaturePreview]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => () => {
    if (sigUrl) URL.revokeObjectURL(sigUrl);
  }, [sigUrl]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (savingProfile) return;
    setMsg('');
    setErr('');
    setSavingProfile(true);
    try {
      await api.put('/api/profile', { name, title });
      await refresh();
      setMsg('Profile updated.');
      mobileToast('Profile updated.', 'success');
    } catch (e2) {
      setErr(e2?.message || 'Could not update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePw = async (e) => {
    e.preventDefault();
    if (savingPw) return;
    setMsg('');
    setErr('');
    setSavingPw(true);
    try {
      await AuthAPI.changePassword(currPw, newPw);
      setCurrPw('');
      setNewPw('');
      setMsg('Password updated successfully.');
      mobileToast('Password updated successfully.', 'success');
    } catch (e2) {
      setErr(e2?.message || 'Could not update password.');
    } finally {
      setSavingPw(false);
    }
  };

  const handleUploadSig = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg('');
    setErr('');
    setSigBusy(true);
    const fd = new FormData();
    fd.append('signature', file);
    try {
      await api.post('/api/profile/signature', fd);
      setHasSig(true);
      await fetchSignaturePreview();
      setMsg('E-Signature uploaded.');
      mobileToast('E-Signature uploaded.', 'success');
    } catch (e2) {
      setErr(e2?.message || 'Could not upload signature.');
    } finally {
      setSigBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDeleteSig = async () => {
    setConfirmRemoveSig(false);
    setMsg('');
    setErr('');
    setSigBusy(true);
    try {
      await api.del('/api/profile/signature');
      setHasSig(false);
      setSigUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setMsg('E-Signature removed.');
      mobileToast('E-Signature removed.', 'success');
    } catch (e2) {
      setErr(e2?.message || 'Could not remove signature.');
    } finally {
      setSigBusy(false);
    }
  };

  return (
    <MobileShell
      title="My Profile & E-Signature"
      topBarTitle="My Profile"
      subtitle="Account settings, password security, and approval e-signature"
    >
      <div className={styles.wrap}>
        {msg && <MobileAlert tone="success">{msg}</MobileAlert>}
        {err && <MobileAlert tone="error">{err}</MobileAlert>}

        <div className={styles.grid}>
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Account Information</h2>
            {loadingProfile ? (
              <div className={styles.form} aria-hidden="true">
                <MBone w={92} h={14} />
                <MBone w="100%" h={48} radius={12} />
                <MBone w={72} h={14} />
                <MBone w="100%" h={48} radius={12} />
                <MBone w={140} h={14} />
                <MBone w="100%" h={48} radius={12} />
                <MBone w="100%" h={48} radius={12} />
              </div>
            ) : (
              <form className={styles.form} onSubmit={handleSaveProfile}>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="m-prof-name">
                    Full Name
                  </label>
                  <input
                    id="m-prof-name"
                    className={styles.input}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.label} htmlFor="m-prof-email">
                    Email
                  </label>
                  <input
                    id="m-prof-email"
                    className={styles.input}
                    value={profile?.email || user?.email || ''}
                    disabled
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.label} htmlFor="m-prof-title">
                    Academic Title / Position
                  </label>
                  <input
                    id="m-prof-title"
                    className={styles.input}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Associate Professor"
                  />
                </div>

                <button
                  type="submit"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  disabled={savingProfile}
                >
                  {savingProfile ? (
                    <>
                      <MShimmerBar inline label="Saving profile…" width={30} />
                      <span>Saving…</span>
                    </>
                  ) : (
                    'Save Profile'
                  )}
                </button>
              </form>
            )}
          </section>

          <section className={styles.card}>
            <div>
              <h2 className={styles.cardTitle}>Digital E-Signature</h2>
              <p className={styles.cardDesc} style={{ marginTop: 4 }}>
                Used on approved Learning Plan PDFs, endorsement records, and consultant sign-offs.
              </p>
            </div>

            <div className={styles.sigBox}>
              {loadingProfile ? (
                <MBone w={160} h={52} radius={10} />
              ) : hasSig && sigUrl ? (
                <img src={sigUrl} alt="My E-Signature" className={styles.sigImg} />
              ) : hasSig ? (
                <span className={styles.sigEmpty}>Signature on file</span>
              ) : (
                <span className={styles.sigEmpty}>No signature uploaded yet.</span>
              )}
            </div>

            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg"
              hidden
              aria-label="Upload PNG or JPG signature"
              onChange={handleUploadSig}
            />

            <div className={styles.btnRow}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={sigBusy}
                onClick={() => fileRef.current?.click()}
              >
                {sigBusy ? (
                  <>
                    <MShimmerBar inline label="Uploading…" width={28} />
                    <span>Working…</span>
                  </>
                ) : (
                  <>
                    <Upload size={17} aria-hidden="true" />
                    <span>Upload PNG/JPG</span>
                  </>
                )}
              </button>

              {hasSig && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnDangerOutline}`}
                  disabled={sigBusy}
                  onClick={() => setConfirmRemoveSig(true)}
                >
                  <Trash2 size={17} aria-hidden="true" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </section>

          <section className={`${styles.card} ${styles.spanFull}`}>
            <h2 className={styles.cardTitle}>Change Password</h2>
            <form className={styles.form} onSubmit={handleChangePw}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="m-prof-curr-pw">
                  Current Password
                </label>
                <div className={styles.inputWrap}>
                  <input
                    id="m-prof-curr-pw"
                    type={showPw ? 'text' : 'password'}
                    className={`${styles.input} ${styles.inputWithEye}`}
                    value={currPw}
                    onChange={(e) => setCurrPw(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className={styles.eyeBtn}
                    onClick={() => setShowPw((s) => !s)}
                    aria-label={showPw ? 'Hide passwords' : 'Show passwords'}
                    aria-pressed={showPw}
                  >
                    {showPw ? (
                      <EyeOff size={18} aria-hidden="true" />
                    ) : (
                      <Eye size={18} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="m-prof-new-pw">
                  New Password
                </label>
                <div className={styles.inputWrap}>
                  <input
                    id="m-prof-new-pw"
                    type={showPw ? 'text' : 'password'}
                    className={`${styles.input} ${styles.inputWithEye}`}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    autoComplete="new-password"
                    required
                    minLength={8}
                  />
                  <button
                    type="button"
                    className={styles.eyeBtn}
                    onClick={() => setShowPw((s) => !s)}
                    aria-label={showPw ? 'Hide passwords' : 'Show passwords'}
                    aria-pressed={showPw}
                  >
                    {showPw ? (
                      <EyeOff size={18} aria-hidden="true" />
                    ) : (
                      <Eye size={18} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={savingPw}
              >
                {savingPw ? (
                  <>
                    <MShimmerBar inline label="Updating password…" width={30} />
                    <span>Updating…</span>
                  </>
                ) : (
                  'Update Password'
                )}
              </button>
            </form>
          </section>
        </div>
      </div>

      <MobileConfirmSheet
        open={confirmRemoveSig}
        title="Remove E-Signature?"
        message="Approved Learning Plans and endorsement records will display only your name until you upload a new signature."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        tone="danger"
        onCancel={() => setConfirmRemoveSig(false)}
        onConfirm={handleDeleteSig}
      />
    </MobileShell>
  );
}

export default MobileProfilePage;
