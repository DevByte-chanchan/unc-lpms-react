import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle, Upload } from 'lucide-react';
import { CourseOfferingAssignmentsAPI } from '../../../../modules/course-assignment/services/api.js';
import { displayName } from '../../../../modules/course-assignment/utils/nameCase.js';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const GROUPS = [
  { key: 'differs', title: 'Differs', hint: 'Official list has different people.' },
  { key: 'new', title: 'New', hint: 'In official list, not pre-assigned.' },
  { key: 'not_offered', title: 'Not offered', hint: 'Pre-assigned, absent from official list.' },
  { key: 'confirmed', title: 'Confirmed', hint: 'Matches official list — confirmed on Apply.' },
];

const names = (list) => (list || []).map((p) => displayName(p.faculty_name)).filter(Boolean).join(', ');

const defaultAction = (row) => {
  if (row.case === 'not_offered') return 'keep';
  if (row.no_official_faculty) return 'skip';
  if (row.case === 'differs' && row.needs_lead) return 'skip';
  return 'accept';
};

function suggestion(row) {
  if (row.case === 'new') {
    return `Add with ${names(row.official) || 'no faculty'} as Contributors${row.official.length ? ' (Lead optional)' : ''}.`;
  }
  if (row.case === 'not_offered') return 'Keep it or archive it.';
  if (row.case === 'confirmed') return null;
  if (row.no_official_faculty) return "Offered, but the registrar hasn't named faculty yet.";
  const parts = [];
  if (row.add.length) parts.push(`Add Contributors: ${names(row.add)}.`);
  const removedOthers = row.remove.filter(
    (p) => !(row.lead_removed && row.current.lead && p.faculty_name === row.current.lead.faculty_name)
  );
  if (removedOthers.length) parts.push(`Remove: ${names(removedOthers)}.`);
  if (row.lead_removed) {
    parts.push(`Lead ${displayName(row.current.lead.faculty_name)} isn't in official list — pick a new Lead.`);
  } else if (!row.current.lead) {
    parts.push('No Lead yet — pick one from official faculty.');
  }
  return parts.join(' ');
}

/**
 * Full-screen mobile/tablet sheet replicating OfficialCompareModal verbatim.
 */
export function MobileOfficialCompareSheet({
  open,
  onClose,
  periodId,
  programId,
  programCode,
  onCommitted,
}) {
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [decisions, setDecisions] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showConfirmed, setShowConfirmed] = useState(false);
  const [showUnmatched, setShowUnmatched] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) {
      setFile(null);
      setResult(null);
      setDecisions({});
      setError('');
      setBusy(false);
      setShowConfirmed(false);
      setShowUnmatched(false);
    }
  }, [open]);

  const runPreview = async (f) => {
    if (!/\.(xlsx|xls|csv|pdf)$/i.test(f.name)) {
      setError("Use the Registrar's Subject Offerings as a PDF, Excel (.xls, .xlsx) or CSV file.");
      return;
    }
    setFile(f);
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const r = await CourseOfferingAssignmentsAPI.compareOfficial(f, periodId, programId);
      setResult(r);
      setDecisions(
        Object.fromEntries(
          (r.rows || []).map((row) => [row.course_code, { action: defaultAction(row), lead_name: null }])
        )
      );
    } catch (err) {
      setError(err?.message || 'Could not read the file.');
      setFile(null);
    } finally {
      setBusy(false);
    }
  };

  const rows = result?.rows || [];
  const byCase = (k) => rows.filter((r) => r.case === k);

  const acceptAll = (list) =>
    setDecisions((prev) => {
      const next = { ...prev };
      for (const r of list) {
        if (r.no_official_faculty || (r.case === 'differs' && r.needs_lead && !prev[r.course_code]?.lead_name)) {
          continue;
        }
        next[r.course_code] = { ...(prev[r.course_code] || {}), action: 'accept' };
      }
      return next;
    });

  const blocked = rows.some(
    (r) =>
      r.case === 'differs' &&
      r.needs_lead &&
      decisions[r.course_code]?.action === 'accept' &&
      !decisions[r.course_code]?.lead_name
  );

  const tally = rows.reduce(
    (t, r) => {
      const d = decisions[r.course_code] || {};
      if (r.case === 'confirmed') t.confirm += 1;
      else if (r.case === 'not_offered' && d.action === 'archive') t.archive += 1;
      else if (r.case === 'differs' && d.action === 'accept') t.update += 1;
      else if (r.case === 'new' && d.action === 'accept') t.add += 1;
      return t;
    },
    { confirm: 0, update: 0, add: 0, archive: 0 }
  );

  const apply = async () => {
    setBusy(true);
    setError('');
    try {
      const list = rows.map((r) => ({ course_code: r.course_code, ...(decisions[r.course_code] || {}) }));
      const out = await CourseOfferingAssignmentsAPI.compareOfficial(file, periodId, programId, list);
      mobileToast('Official subject offerings applied.', 'success');
      if (onCommitted) await onCommitted(out);
      onClose();
    } catch (err) {
      setError(err?.message || 'Apply failed.');
      setBusy(false);
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={() => !busy && onClose()}
      title="Compare with Official"
      subtitle={
        result
          ? `${result.filename} · ${result.program || programCode || ''}`
          : `Registrar Subject Offerings for ${programCode || 'your program'}`
      }
      preventDismiss={busy}
      footer={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
          {result && (
            <div style={{ fontSize: 12.5, color: '#374151', display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'center' }}>
              <CheckCircle size={14} color="#15803D" aria-hidden="true" />
              <span>
                Confirm {tally.confirm} · Update {tally.update} · Add {tally.add} · Archive {tally.archive}
              </span>
            </div>
          )}
          <div className={styles.sheetFooterRow}>
            {result ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                disabled={busy}
                onClick={() => {
                  setResult(null);
                  setFile(null);
                }}
              >
                Other File
              </button>
            ) : (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                disabled={busy}
                onClick={onClose}
              >
                Cancel
              </button>
            )}
            {result && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
                disabled={busy || blocked || rows.length === 0}
                onClick={apply}
              >
                {busy ? (
                  <>
                    <MShimmerBar inline width={26} label="Applying…" />
                    <span>Applying…</span>
                  </>
                ) : (
                  'Apply Changes'
                )}
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className={styles.pageStack}>
        {!result && (
          <div
            role="button"
            tabIndex={0}
            className={styles.dropzone}
            onClick={() => !busy && inputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !busy) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
          >
            <Upload size={32} color="#6B7280" aria-hidden="true" />
            <div style={{ fontSize: 15.5, fontWeight: 600, color: '#111827' }}>
              {busy ? `Reading ${file?.name || 'file'}…` : 'Tap to choose Subject Offerings file'}
            </div>
            {busy && <MShimmerBar label="Reading registrar file…" />}
            <div style={{ fontSize: 13, color: '#6B7280' }}>
              PDF, .xls, .xlsx or .csv with sections &amp; faculty. Nothing is saved until Apply.
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.csv,.xlsx,.xls"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) runPreview(f);
              }}
            />
          </div>
        )}

        {error && <MobileAlert tone="error">{error}</MobileAlert>}

        {result?.term_mismatch && (
          <MobileAlert tone="error">
            {result.term_mismatch} Check that you picked the right term&apos;s file before applying.
          </MobileAlert>
        )}

        {result?.unmatched?.length > 0 && (
          <MobileAlert tone="warning">
            <div>
              <strong>{result.unmatched.length}</strong> teacher(s) in the official list aren&apos;t in
              this term&apos;s Faculty list.{' '}
              <button
                type="button"
                onClick={() => setShowUnmatched((v) => !v)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  fontWeight: 700,
                  textDecoration: 'underline',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                {showUnmatched ? 'Hide names' : 'Show names'}
              </button>
              {showUnmatched && (
                <div style={{ marginTop: 6 }}>{result.unmatched.map(displayName).join(', ')}</div>
              )}
            </div>
          </MobileAlert>
        )}

        {Array.isArray(result?.schedule_conflicts) && result.schedule_conflicts.length > 0 && (
          <MobileAlert tone="warning">
            <div>
              <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={14} aria-hidden="true" /> Schedule conflicts ({result.schedule_conflicts.length})
              </div>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {result.schedule_conflicts.map((c) => (
                  <li key={c.text}>{c.text}</li>
                ))}
              </ul>
            </div>
          </MobileAlert>
        )}

        {result && rows.length === 0 && (
          <div className={styles.stateCard}>
            <p className={styles.stateText}>
              No {result.program} courses in this file, and nothing pre-assigned.
            </p>
          </div>
        )}

        {result &&
          GROUPS.map((g) => {
            const list = byCase(g.key);
            if (!list.length) return null;
            const collapsed = g.key === 'confirmed' && !showConfirmed;

            return (
              <div key={g.key} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <span style={{ fontSize: 13.5, fontWeight: 700, textTransform: 'uppercase', color: '#111827' }}>
                      {g.title} ({list.length})
                    </span>
                    <div style={{ fontSize: 12.5, color: '#6B7280' }}>{g.hint}</div>
                  </div>
                  {(g.key === 'differs' || g.key === 'new') && (
                    <button
                      type="button"
                      onClick={() => acceptAll(list)}
                      style={{ border: 'none', background: 'transparent', color: '#2563EB', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
                    >
                      Accept ready
                    </button>
                  )}
                  {g.key === 'confirmed' && (
                    <button
                      type="button"
                      onClick={() => setShowConfirmed((v) => !v)}
                      style={{ border: 'none', background: 'transparent', color: '#2563EB', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
                    >
                      {showConfirmed ? 'Hide' : 'Show'}
                    </button>
                  )}
                </div>

                {!collapsed &&
                  list.map((row) => {
                    const dec = decisions[row.course_code] || { action: defaultAction(row), lead_name: null };
                    const needsPick = row.case === 'differs' && row.needs_lead;
                    const leadOptional = row.case === 'new' && row.official.length > 0;
                    const missingLead = needsPick && dec.action === 'accept' && !dec.lead_name;
                    const opts =
                      row.case === 'not_offered'
                        ? [
                            { value: 'keep', label: 'Keep' },
                            { value: 'archive', label: 'Archive' },
                          ]
                        : [
                            { value: 'accept', label: 'Accept' },
                            { value: 'skip', label: 'Skip' },
                          ];

                    return (
                      <article key={row.course_code} className={styles.entityCard} style={{ gap: 8 }}>
                        <div>
                          <div className={styles.cardTitle}>
                            {row.course_code}{' '}
                            {row.course_name && (
                              <span style={{ fontWeight: 400, color: '#6B7280' }}>— {row.course_name}</span>
                            )}
                          </div>
                          {row.case !== 'new' && (
                            <div style={{ fontSize: 13, color: '#374151', marginTop: 4 }}>
                              <strong>Pre-assigned:</strong>{' '}
                              {row.current.lead ? displayName(row.current.lead.faculty_name) : '—'}
                              {row.current.contributors.length > 0 && ` · ${names(row.current.contributors)}`}
                            </div>
                          )}
                          {row.official.length > 0 && (
                            <div style={{ fontSize: 13, color: '#374151', marginTop: 2 }}>
                              <strong>Official:</strong> {names(row.official)}
                            </div>
                          )}
                          {suggestion(row) && (
                            <div style={{ fontSize: 13, color: '#1D4ED8', marginTop: 4 }}>
                              {suggestion(row)}
                            </div>
                          )}
                        </div>

                        {row.case !== 'confirmed' && !row.no_official_faculty && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div className={styles.segmented}>
                              {opts.map((o) => (
                                <button
                                  key={o.value}
                                  type="button"
                                  className={`${styles.segmentBtn} ${dec.action === o.value ? styles.segmentBtnActive : ''}`}
                                  onClick={() =>
                                    setDecisions((prev) => ({
                                      ...prev,
                                      [row.course_code]: { ...dec, action: o.value },
                                    }))
                                  }
                                >
                                  {o.label}
                                </button>
                              ))}
                            </div>

                            {(needsPick || leadOptional) && (
                              <select
                                className={`${styles.select} ${missingLead ? styles.inputInvalid : ''}`}
                                value={dec.lead_name || ''}
                                aria-label={`Lead for ${row.course_code}`}
                                onChange={(e) =>
                                  setDecisions((prev) => ({
                                    ...prev,
                                    [row.course_code]: {
                                      ...dec,
                                      lead_name: e.target.value || null,
                                      action: e.target.value ? 'accept' : dec.action,
                                    },
                                  }))
                                }
                              >
                                <option value="">{needsPick ? 'Pick a Lead…' : 'No Lead yet'}</option>
                                {row.official.map((p) => (
                                  <option key={p.faculty_name} value={p.faculty_name}>
                                    {displayName(p.faculty_name)}
                                  </option>
                                ))}
                              </select>
                            )}
                            {missingLead && <span className={styles.fieldError}>Pick a Lead to accept</span>}
                          </div>
                        )}
                      </article>
                    );
                  })}
              </div>
            );
          })}
      </div>
    </FullScreenSheet>
  );
}

export default MobileOfficialCompareSheet;
