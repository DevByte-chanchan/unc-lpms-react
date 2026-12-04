/**
 * Faculty Compliance: each faculty member assigned in the term, and per course the
 * learning plan and TOS (Midterm, Final) state against the VPAA's due dates
 * (server/services/complianceService.js). Overdue items are red.
 *
 * Program Head: their programs, and "Issue NTE" on an overdue item (once per item;
 * it emails the Notice to Explain form as a PDF). Dean: their department, read-only.
 * VPAA: one department at a time, read-only.
 */
import React from 'react';
import { Search, AlertTriangle, Send, Check } from 'react-feather';
import TermBar from '../../../shared/TermBar.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import { ComplianceAPI } from '../services/api.js';
import { usePeriod } from '../services/period.jsx';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import { shortDate } from '../../../shared/table/DataTable.jsx';

const SLATE900 = '#0F172A';
const SLATE700 = '#334155';
const SLATE500 = '#64748B';
const SLATE200 = '#E2E8F0';
const RED = '#B91C1C';

const ITEMS = [
  { key: 'learning_plan', label: 'Learning plan', noun: 'learning plan' },
  { key: 'tos_midterm', label: 'TOS Midterm', noun: 'TOS (Midterm)' },
  { key: 'tos_final', label: 'TOS Final', noun: 'TOS (Final)' },
];
const STATE_TONE = {
  not_started: { bg: '#F1F5F9', fg: SLATE700 },
  draft: { bg: '#FFFBEB', fg: '#92400E' },
  returned: { bg: '#FFF7ED', fg: '#9A3412' },
  submitted: { bg: '#EFF6FF', fg: '#1D4ED8' },
  approved: { bg: '#ECFDF5', fg: '#047857' },
};
// Dates and the Overdue pill as on the Learning Plan / TOS lists (shared/table/DataTable.jsx shortDate,
// the inlineOverduePill colours): one look for a deadline everywhere.
const fmt = (d) => (d ? shortDate(String(d).slice(0, 10)) : '');
const FILTERS = [['all', 'All'], ['overdue', 'Overdue'], ['compliant', 'Compliant']];
const FACULTY_COL = '220px';
const COURSE_COLS = 'minmax(220px, 1.4fr) repeat(3, minmax(160px, 1fr))';
const COLS = FACULTY_COL + ' ' + COURSE_COLS;

const ItemCell = ({ cell, itemKey, canIssue, onIssue, busy }) => {
  if (!cell || !cell.state) return <span style={{ color: SLATE500 }} title="The TOS data could not be read.">—</span>;
  const tone = STATE_TONE[cell.state] || STATE_TONE.not_started;
  const isPlan = itemKey === 'learning_plan';
  // The same wording as the Learning Plan lists: "Submission due …", and on the Overdue pill
  // "Overdue — classes started … (submission due …)".
  const overdueTitle = isPlan && cell.overdue_date
    ? `Overdue — classes started ${fmt(cell.overdue_date)}${cell.due_date ? ` (submission due ${fmt(cell.due_date)})` : ''}`
    : (cell.due_date ? `Overdue — due ${fmt(cell.due_date)}` : 'Overdue');
  // One status pill; the deadline line under it turns red with a warning icon when overdue; then the NTE
  // (issued date, or the Issue NTE button). No second Overdue pill: the red line says it once.
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
      <span style={{ background: tone.bg, color: tone.fg, borderRadius: 9999, padding: '2px 10px', fontSize: 12, fontWeight: 600 }}>{cell.label}</span>
      {cell.due_date && (
        <span title={cell.overdue ? overdueTitle : undefined}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: cell.overdue ? 600 : 400, color: cell.overdue ? '#DC2626' : SLATE500 }}>
          {cell.overdue && <AlertTriangle size={12} aria-hidden="true" />}
          {cell.overdue ? 'Overdue · due' : 'Due'} {fmt(cell.due_date)}
        </span>
      )}
      {cell.nte ? (
        <span title={'Issued by ' + (cell.nte.issued_by || '')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 6, background: '#F1F5F9', fontSize: 11.5, fontWeight: 600, color: SLATE700 }}>
          <Check size={12} aria-hidden="true" /> NTE issued {fmt(cell.nte.issued_at)}
        </span>
      ) : (cell.overdue && canIssue && (
        <button type="button" onClick={onIssue} disabled={busy}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 26, padding: '0 10px', borderRadius: 6, border: '1px solid #FECACA', background: '#FEF2F2', color: RED, fontSize: 12, fontWeight: 600, cursor: busy ? 'wait' : 'pointer' }}>
          <Send size={12} aria-hidden="true" /> Issue NTE
        </button>
      ))}
    </div>
  );
};

const FacultyCompliance = () => {
  const { currentPeriod, isCurrentTermActive } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;
  const [data, setData] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [programId, setProgramId] = React.useState('');
  const [deptId, setDeptId] = React.useState('');
  const [filter, setFilter] = React.useState('all');
  const [query, setQuery] = React.useState('');
  const [ask, setAsk] = React.useState(null);      // { faculty, course, item }
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState(null);

  const load = React.useCallback(() => {
    if (!periodId) return;
    setError(null);
    ComplianceAPI.get({ period_id: periodId, program_id: programId || undefined, dept_id: deptId || undefined })
      .then((d) => { setData(d); if (!deptId && d.dept_id) setDeptId(String(d.dept_id)); })
      .catch((err) => { setData(null); setError(err.message || 'Could not load Faculty Compliance.'); });
  }, [periodId, programId, deptId]);
  React.useEffect(() => { load(); }, [load]);

  const q = query.trim().toLowerCase();
  const rows = (data ? data.faculty : []).filter((f) => {
    if (q && !f.name.toLowerCase().includes(q)) return false;
    if (filter === 'overdue') return f.overdue > 0;
    if (filter === 'compliant') return f.overdue === 0;
    return true;
  });

  const issue = async () => {
    const a = ask;
    setAsk(null);
    if (!a) return;
    setBusy(true); setNotice(null);
    try {
      const r = await ComplianceAPI.issueNte({ period_id: periodId, pc_offering_id: a.course.pc_offering_id, item: a.item.key });
      const mailed = r.mail && ['sent', 'captured'].includes(r.mail.status);
      setNotice({ tone: mailed ? 'ok' : 'warn', text: mailed
        ? `Notice to Explain sent to ${a.faculty.name} for ${a.course.course_no}.`
        : `Notice to Explain recorded for ${a.faculty.name}; the email was not sent (${(r.mail && (r.mail.reason || r.mail.status)) || 'no email address'}).` });
      load();
    } catch (err) {
      setNotice({ tone: 'error', text: err.message || 'The NTE was not issued.' });
      load();
    } finally {
      setBusy(false);
    }
  };

  const programs = (data && data.programs) || [];
  return (
    <div style={{ background: '#FFFFFF', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ marginBottom: 12 }}>
        <h1 className={titleClass}>Faculty Compliance</h1>
        <div className={subtitleClass}>
          Learning plans and TOS of the faculty assigned this term, against the VPAA's due dates.
          {data && !data.can_issue_nte ? ' View only.' : ' On an overdue item you can issue a Notice to Explain (once per item).'}
        </div>
      </div>
      <TermBar compact />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', margin: '12px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid #D1D5DB', borderRadius: 8, padding: '0 10px', height: 36, minWidth: 240, background: '#FFFFFF' }}>
          <Search size={15} color={SLATE500} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" aria-label="Search by name"
            style={{ border: 0, outline: 'none', width: '100%', fontSize: 14, background: 'transparent' }} />
        </div>
        <div role="tablist" aria-label="Filter" style={{ display: 'inline-flex', gap: 4, background: '#F1F5F9', borderRadius: 10, padding: 3 }}>
          {FILTERS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              style={{ border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: filter === k ? '#FFFFFF' : 'transparent', color: filter === k ? SLATE900 : SLATE500 }}>
              {label}
            </button>
          ))}
        </div>
        {data && data.departments && (
          <select value={deptId} onChange={(e) => { setDeptId(e.target.value); setProgramId(''); }} aria-label="Department"
            style={{ height: 36, borderRadius: 8, border: '1px solid #D1D5DB', padding: '0 10px', fontSize: 13 }}>
            <option value="">Choose a department…</option>
            {data.departments.map((d) => <option key={d.dept_id} value={d.dept_id}>{d.code} — {d.name}</option>)}
          </select>
        )}
        {programs.length > 1 && (
          <select value={programId} onChange={(e) => setProgramId(e.target.value)} aria-label="Program"
            style={{ height: 36, borderRadius: 8, border: '1px solid #D1D5DB', padding: '0 10px', fontSize: 13 }}>
            <option value="">All programs</option>
            {programs.map((p) => <option key={p.program_id} value={p.program_id}>{p.code}</option>)}
          </select>
        )}
      </div>

      {data && data.faculty.length > 0 && (() => {
        const cells = data.faculty.flatMap((f) => f.courses.flatMap((c) => ITEMS.map((i) => c.items[i.key]).filter(Boolean)));
        const stats = [
          ['Faculty', data.faculty.length, SLATE900],
          ['Overdue items', cells.filter((x) => x.overdue).length, RED],
          ['NTEs issued', cells.filter((x) => x.nte).length, SLATE700],
          ['Compliant faculty', data.faculty.filter((f) => !f.overdue).length, '#047857'],
        ];
        return (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
            {stats.map(([label, n, color]) => (
              <div key={label} style={{ border: '1px solid ' + SLATE200, borderRadius: 10, padding: '10px 14px' }}>
                <div style={{ fontSize: 12, color: SLATE500 }}>{label}</div>
                <div style={{ fontSize: 22, fontWeight: 700, color }}>{n}</div>
              </div>
            ))}
          </div>
        );
      })()}
      {notice && (
        <div role="status" style={{ marginBottom: 10, padding: '8px 12px', borderRadius: 8, fontSize: 13, background: notice.tone === 'ok' ? '#ECFDF5' : notice.tone === 'warn' ? '#FFFBEB' : '#FEF2F2', color: notice.tone === 'ok' ? '#047857' : notice.tone === 'warn' ? '#92400E' : RED }}>
          {notice.text}
        </div>
      )}
      {error && <div role="alert" style={{ color: RED, fontSize: 14 }}>{error}</div>}
      {data && !data.tos_readable && (
        <div role="note" style={{ fontSize: 13, color: '#92400E', marginBottom: 8 }}>The TOS data could not be read, so the TOS columns show —.</div>
      )}
      {data && data.due && !data.due.learning_plan && (
        <div role="note" style={{ fontSize: 13, color: SLATE700, marginBottom: 8 }}>
          No learning plan due date yet: the VPAA sets the deadlines on Academic Terms, and the school calendar needs a Start of classes date.
        </div>
      )}

      {/* A grid, not a <table>: the app shell styles tables for its own lists. */}
      {data && (
        <div role="table" aria-label="Faculty compliance" style={{ border: '1px solid ' + SLATE200, borderRadius: 12, overflowX: 'auto' }}>
          <div style={{ minWidth: 860 }}>
            <div role="row" style={{ display: 'grid', gridTemplateColumns: COLS, background: '#F8FAFC', fontSize: 12, fontWeight: 600, color: SLATE500, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {['Faculty', 'Course', ...ITEMS.map((i) => i.label)].map((h) => <div key={h} role="columnheader" style={{ padding: '10px 16px' }}>{h}</div>)}
            </div>
            {rows.map((f) => (
              <div key={f.key} role="rowgroup" style={{ display: 'grid', gridTemplateColumns: FACULTY_COL + ' 1fr', borderTop: '1px solid ' + SLATE200 }}>
                <div role="rowheader" style={{ padding: '14px 16px', display: 'flex', gap: 10, alignItems: 'flex-start', borderRight: '1px solid ' + SLATE200 }}>
                  <span aria-hidden="true" style={{ flex: 'none', width: 32, height: 32, borderRadius: 9999, background: '#F1F5F9', color: SLATE700, fontSize: 12, fontWeight: 700, display: 'grid', placeItems: 'center' }}>
                    {f.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, color: SLATE900 }}>{f.name}</div>
                    <span style={{ display: 'inline-block', marginTop: 4, padding: '1px 8px', borderRadius: 9999, fontSize: 11.5, fontWeight: 600, background: f.overdue ? '#FEF2F2' : '#ECFDF5', color: f.overdue ? RED : '#047857' }}>
                      {f.overdue ? `${f.overdue} overdue` : 'Compliant'}
                    </span>
                  </div>
                </div>
                <div>
                  {f.courses.map((c, idx) => (
                    <div key={c.pc_offering_id} role="row" style={{ display: 'grid', gridTemplateColumns: COURSE_COLS, borderTop: idx ? '1px solid ' + SLATE200 : 'none' }}>
                      <div role="cell" style={{ padding: '14px 16px' }}>
                        <div style={{ fontWeight: 600, color: SLATE900 }}>{c.course_no}</div>
                        <div style={{ fontSize: 12, color: SLATE500 }}>{c.course_title}</div>
                      </div>
                      {ITEMS.map((i) => (
                        <div key={i.key} role="cell" style={{ padding: '14px 16px' }}>
                          <ItemCell cell={c.items[i.key]} itemKey={i.key} canIssue={data.can_issue_nte && isCurrentTermActive !== false} busy={busy}
                            onIssue={() => setAsk({ faculty: f, course: c, item: i })} />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {!rows.length && (
              <div style={{ padding: 16, color: SLATE500, borderTop: '1px solid ' + SLATE200, fontSize: 14 }}>
                {data.faculty.length ? 'Nobody matches this filter.' : (data.departments && !deptId ? 'Choose a department.' : 'No faculty are assigned in this term yet. Course Assignment assigns them.')}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!ask}
        title="Issue a Notice to Explain?"
        message={ask ? `Issue a Notice to Explain to ${ask.faculty.name} for ${ask.course.course_no} (${ask.item.noun} overdue since ${fmt(ask.course.items[ask.item.key].overdue_date || ask.course.items[ask.item.key].due_date)})? They get an email with the NTE form attached, and it can't be issued again for this item.` : ''}
        confirmLabel="Issue NTE"
        tone="destructive"
        onConfirm={issue}
        onCancel={() => setAsk(null)}
      />
    </div>
  );
};

export default FacultyCompliance;
