import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ClipboardCheck, Search, Send, X } from 'lucide-react';
import {
  ScopedPeriodProvider,
  usePeriod,
} from '../../../../modules/course-assignment/services/period.jsx';
import { ComplianceAPI } from '../../../../modules/course-assignment/services/api.js';
import { shortDate } from '../../../../shared/table/DataTable.jsx';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const ITEMS = [
  { key: 'learning_plan', label: 'Learning Plan', noun: 'learning plan' },
  { key: 'tos_midterm', label: 'TOS Midterm', noun: 'TOS (Midterm)' },
  { key: 'tos_final', label: 'TOS Final', noun: 'TOS (Final)' },
];

const STATE_TONE = {
  not_started: { bg: '#F1F5F9', fg: '#334155' },
  draft: { bg: '#FFFBEB', fg: '#92400E' },
  returned: { bg: '#FFF7ED', fg: '#9A3412' },
  submitted: { bg: '#EFF6FF', fg: '#1D4ED8' },
  approved: { bg: '#ECFDF5', fg: '#047857' },
};

const FILTERS = [
  ['all', 'All'],
  ['overdue', 'Overdue'],
  ['compliant', 'Compliant'],
];

const fmt = (d) => (d ? shortDate(String(d).slice(0, 10)) : '');

function MobileFacultyComplianceContent() {
  const { currentPeriod, periodsLoaded } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;

  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [programId, setProgramId] = useState('');
  const [deptId, setDeptId] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [ask, setAsk] = useState(null); // { faculty, course, item }
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [loadedKey, setLoadedKey] = useState(null);

  const viewKey = `${periodId}|${programId}|${deptId}`;
  const loadSeq = useRef(0);
  const loadedKeyRef = useRef(null);
  loadedKeyRef.current = loadedKey;

  const load = useCallback(() => {
    if (!periodId) return;
    const ticket = ++loadSeq.current;
    setError('');
    const key = `${periodId}|${programId}|${deptId}`;
    ComplianceAPI.get({
      period_id: periodId,
      program_id: programId || undefined,
      dept_id: deptId || undefined,
    })
      .then((d) => {
        if (ticket !== loadSeq.current) return;
        setData(d);
        if (!deptId && d.dept_id) setDeptId(String(d.dept_id));
      })
      .catch((err) => {
        if (ticket !== loadSeq.current) return;
        if (loadedKeyRef.current !== key) setData(null);
        setError(err?.message || 'Could not load Faculty Compliance.');
      })
      .finally(() => {
        if (ticket === loadSeq.current) setLoadedKey(key);
      });
  }, [periodId, programId, deptId]);

  useEffect(() => {
    load();
  }, [load]);

  const loading = (!periodsLoaded && !periodId) || (Boolean(periodId) && loadedKey !== viewKey && !error);

  const q = query.trim().toLowerCase();
  const rows = (data?.faculty || []).filter((f) => {
    if (q && !f.name.toLowerCase().includes(q)) return false;
    if (filter === 'overdue') return f.overdue > 0;
    if (filter === 'compliant') return f.overdue === 0;
    return true;
  });

  const issueNte = async () => {
    if (!ask || busy) return;
    const target = ask;
    setBusy(true);
    setNotice(null);
    try {
      const r = await ComplianceAPI.issueNte({
        period_id: periodId,
        pc_offering_id: target.course.pc_offering_id,
        item: target.item.key,
      });
      const mailed = r.mail && ['sent', 'captured'].includes(r.mail.status);
      const text = mailed
        ? `Notice to Explain sent to ${target.faculty.name} for ${target.course.course_no}.`
        : `Notice to Explain recorded for ${target.faculty.name}; email was not sent (${
            r.mail?.reason || r.mail?.status || 'no email address'
          }).`;
      setNotice({ tone: mailed ? 'success' : 'warning', text });
      mobileToast(text, mailed ? 'success' : 'warning');
      setAsk(null);
      load();
    } catch (err) {
      const msg = err?.message || 'The NTE was not issued.';
      setNotice({ tone: 'error', text: msg });
      mobileToast(msg, 'warning');
      setAsk(null);
      load();
    } finally {
      setBusy(false);
    }
  };

  const programs = data?.programs || [];

  return (
    <MobileShell
      title="Faculty Compliance"
      topBarTitle="Compliance"
      subtitle={
        data && !data.can_issue_nte
          ? "Learning plan and TOS submission status against the VPAA's due dates (View only)."
          : "Track faculty Learning Plans & TOS deadlines and issue Notices to Explain for overdue items."
      }
    >
      <div className={styles.pageStack}>
        <MobileTermPicker fullWidth />

        {notice && (
          <MobileAlert tone={notice.tone === 'error' ? 'error' : notice.tone === 'warning' ? 'warning' : 'success'}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss"
                style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 4 }}
              >
                <X size={16} />
              </button>
            </div>
          </MobileAlert>
        )}

        {busy && <MShimmerBar label="Issuing Notice to Explain…" />}

        {!loading && data && !data.tos_readable && (
          <MobileAlert tone="warning">
            TOS status could not be read; TOS items are shown as —.
          </MobileAlert>
        )}

        {!loading && data?.due && !data.due.learning_plan && (
          <MobileAlert tone="info">
            No learning plan due date is set yet — the VPAA sets term deadlines on Academic Terms.
          </MobileAlert>
        )}

        {/* Search & Filters */}
        <section className={`${styles.sectionBlock} ${styles.controlsCard}`} aria-label="Compliance filters">
          <div className={styles.searchWrap}>
            <span className={styles.searchIcon} aria-hidden="true">
              <Search size={17} />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search faculty name…"
              aria-label="Search faculty compliance"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className={styles.searchClearBtn}
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            className={styles.segmented}
            style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}
            role="tablist"
            aria-label="Compliance filter"
          >
            {FILTERS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={filter === k}
                className={`${styles.segmentBtn} ${filter === k ? styles.segmentBtnActive : ''}`}
                onClick={() => setFilter(k)}
              >
                {label}
              </button>
            ))}
          </div>

          {data?.departments && (
            <div className={styles.fieldGroup}>
              <label htmlFor="m-comp-dept" className={styles.fieldLabel}>
                Department
              </label>
              <select
                id="m-comp-dept"
                className={styles.select}
                value={deptId}
                onChange={(e) => {
                  setDeptId(e.target.value);
                  setProgramId('');
                }}
              >
                <option value="">Choose a department…</option>
                {data.departments.map((d) => (
                  <option key={d.dept_id} value={d.dept_id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {programs.length > 1 && (
            <div className={styles.fieldGroup}>
              <label htmlFor="m-comp-prog" className={styles.fieldLabel}>
                Program
              </label>
              <select
                id="m-comp-prog"
                className={styles.select}
                value={programId}
                onChange={(e) => setProgramId(e.target.value)}
              >
                <option value="">All programs</option>
                {programs.map((p) => (
                  <option key={p.program_id} value={p.program_id}>
                    {p.code}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>

        {loading && <MCardSkeleton count={4} />}

        {!loading && error && (
          <div className={styles.stateCard} role="alert">
            <h2 className={styles.stateTitle}>Couldn&apos;t load compliance</h2>
            <p className={styles.stateText}>{error}</p>
            <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={load}>
              Try again
            </button>
          </div>
        )}

        {!loading && !error && data && rows.length === 0 && (
          <div className={styles.stateCard} role="status">
            <div className={styles.stateIcon}>
              <ClipboardCheck size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>
              {data.faculty?.length
                ? 'Nobody matches this filter'
                : data.departments && !deptId
                  ? 'Select a department'
                  : 'No assigned faculty yet'}
            </h2>
            <p className={styles.stateText}>
              {data.faculty?.length
                ? 'Try clearing your search or switching to All.'
                : 'Assigned faculty for this term will appear here once courses are assigned.'}
            </p>
          </div>
        )}

        {!loading && !error && rows.length > 0 && (
          <div className={styles.cardGrid}>
            {rows.map((f) => (
              <article key={f.key} className={styles.entityCard}>
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>{f.name}</h2>
                    <p className={styles.cardSub}>
                      {f.courses.length} {f.courses.length === 1 ? 'course' : 'courses'}
                    </p>
                  </div>
                  <span
                    className={styles.statusPill}
                    style={
                      f.overdue > 0
                        ? { background: '#FEE2E2', color: '#B91C1C' }
                        : { background: '#ECFDF5', color: '#047857' }
                    }
                  >
                    {f.overdue > 0 ? `${f.overdue} overdue` : 'Compliant'}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {f.courses.map((c) => (
                    <div
                      key={c.pc_offering_id}
                      style={{
                        background: '#F8FAFC',
                        border: '1px solid #E5E7EB',
                        borderRadius: 12,
                        padding: 12,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: '#111827' }}>{c.course_no}</div>
                        <div style={{ fontSize: 13, color: '#6B7280', marginTop: 1 }}>{c.course_title}</div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {ITEMS.map((item) => {
                          const cell = c.items?.[item.key];
                          const tone = cell?.state ? STATE_TONE[cell.state] || STATE_TONE.not_started : null;

                          return (
                            <div
                              key={item.key}
                              style={{
                                background: '#FFFFFF',
                                border: `1px solid ${cell?.overdue ? '#FECACA' : '#E5E7EB'}`,
                                borderRadius: 10,
                                padding: '10px 12px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 6,
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span style={{ fontSize: 13, fontWeight: 600, color: '#374151' }}>
                                  {item.label}
                                </span>
                                {cell?.state ? (
                                  <span
                                    className={styles.statusPill}
                                    style={{ background: tone.bg, color: tone.fg }}
                                  >
                                    {cell.label}
                                  </span>
                                ) : (
                                  <span style={{ fontSize: 13, color: '#9CA3AF' }}>—</span>
                                )}
                              </div>

                              {cell?.due_date && (
                                <div
                                  style={{
                                    fontSize: 12.5,
                                    color: cell.overdue ? '#DC2626' : '#64748B',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                    fontWeight: cell.overdue ? 600 : 400,
                                  }}
                                >
                                  {cell.overdue && <AlertTriangle size={13} aria-hidden="true" />}
                                  <span>
                                    {cell.overdue ? 'Overdue since' : 'Due'} {fmt(cell.due_date)}
                                  </span>
                                </div>
                              )}

                              {cell?.nte ? (
                                <div
                                  style={{
                                    fontSize: 12.5,
                                    color: '#047857',
                                    fontWeight: 600,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                  }}
                                >
                                  <Check size={13} aria-hidden="true" />
                                  <span>NTE issued {fmt(cell.nte.issued_at)}</span>
                                </div>
                              ) : (
                                cell?.overdue &&
                                data?.can_issue_nte && (
                                  <button
                                    type="button"
                                    className={`${styles.btn} ${styles.btnDanger}`}
                                    style={{ minHeight: 40, fontSize: 13.5, width: '100%', marginTop: 2 }}
                                    disabled={busy}
                                    onClick={() => setAsk({ faculty: f, course: c, item })}
                                  >
                                    <Send size={14} aria-hidden="true" />
                                    <span>Issue NTE</span>
                                  </button>
                                )
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Confirm Issue NTE Sheet */}
      <MobileConfirmSheet
        open={Boolean(ask)}
        title="Issue a Notice to Explain?"
        tone="danger"
        confirmLabel="Issue NTE"
        busyLabel="Sending…"
        busy={busy}
        onConfirm={issueNte}
        onCancel={() => !busy && setAsk(null)}
      >
        {ask && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            Issue a Notice to Explain to <strong>{ask.faculty.name}</strong> for{' '}
            <strong>{ask.course.course_no}</strong> ({ask.item.noun} overdue since{' '}
            {fmt(
              ask.course.items[ask.item.key]?.overdue_date || ask.course.items[ask.item.key]?.due_date
            )}
            )? They receive an email with the NTE PDF attached, and it can only be issued once per item.
          </p>
        )}
      </MobileConfirmSheet>
    </MobileShell>
  );
}

export default function MobileFacultyCompliancePage() {
  return (
    <ScopedPeriodProvider>
      <MobileFacultyComplianceContent />
    </ScopedPeriodProvider>
  );
}
