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
import { AlertTriangle, Send, Check } from 'react-feather';
import TermBar from '../../../shared/TermBar.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import { ComplianceAPI } from '../services/api.js';
import { usePeriod } from '../services/period.jsx';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import dt, { shortDate, TwoLine, RowButton, TableToolbar, SearchBox, EmptyTable, useTableFit } from '../../../shared/table/DataTable.jsx';
import tableStyles from '../styles/CoursesTable.module.sass';
import { Bone, SkeletonRows, ShimmerProgressBar } from '../components/LoadingSkeleton.jsx';
import useBusyIds from '../../../shared/useBusyIds.js';

const SLATE900 = '#0F172A';
const SLATE700 = '#334155';
const SLATE500 = '#64748B';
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

const ItemCell = ({ cell, itemKey, canIssue, onIssue, busy }) => {
  if (!cell || !cell.state) return <span style={{ color: SLATE500 }} title="The TOS data could not be read.">—</span>;
  const tone = STATE_TONE[cell.state] || STATE_TONE.not_started;
  const isPlan = itemKey === 'learning_plan';
  // The same wording as the Learning Plan lists: "Submission due …", and on the Overdue pill
  // "Overdue — classes started … (submission due …)".
  const overdueTitle = isPlan && cell.overdue_date
    ? `Overdue — classes started ${fmt(cell.overdue_date)}${cell.due_date ? ` (submission due ${fmt(cell.due_date)})` : ''}`
    : (cell.due_date ? `Overdue — due ${fmt(cell.due_date)}` : 'Overdue');
  // Three lines, one look: the status pill; a deadline line (red with a warning icon when overdue); the NTE line,
  // either "NTE issued · date" in the same small text as the deadline, or the app's danger-outline button.
  const line = { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, lineHeight: '18px' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
      <span style={{ background: tone.bg, color: tone.fg, borderRadius: 4, padding: '4px 10px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{cell.label}</span>
      {cell.due_date && (
        <span title={cell.overdue ? overdueTitle : undefined} style={{ ...line, color: cell.overdue ? '#DC2626' : SLATE500 }}>
          {cell.overdue && <AlertTriangle size={13} aria-hidden="true" />}
          {cell.overdue ? 'Overdue since' : 'Due'} {fmt(cell.due_date)}
        </span>
      )}
      {cell.nte ? (
        <span title={'Issued by ' + (cell.nte.issued_by || '')} style={{ ...line, color: SLATE700 }}>
          <Check size={13} aria-hidden="true" color="#047857" /> NTE issued {fmt(cell.nte.issued_at)}
        </span>
      ) : (cell.overdue && canIssue && (
        <RowButton icon={busy ? <ShimmerProgressBar inline width={20} label="Issuing the Notice to Explain and emailing it" /> : <Send size={14} aria-hidden="true" />}
          onClick={onIssue} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Issuing…' : 'Issue NTE'}</RowButton>
      ))}
    </div>
  );
};

const FacultyCompliance = () => {
  const { currentPeriod, periodsLoaded } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;
  const [data, setData] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [programId, setProgramId] = React.useState('');
  const [deptId, setDeptId] = React.useState('');
  const [filter, setFilter] = React.useState('all');
  const [query, setQuery] = React.useState('');
  const [ask, setAsk] = React.useState(null);      // { faculty, course, item }
  // Per item (course + item): only the NTE being issued shows its progress; the others can be issued meanwhile.
  const issuing = useBusyIds();
  const nteKey = (course, item) => course.pc_offering_id + '|' + item.key;
  const [notice, setNotice] = React.useState(null);
  const fit = useTableFit();
  // Which (term, program, department) the table shows. Only for the skeleton: a new term or filter shows skeleton
  // rows until its answer arrives; reloading the same one (after an NTE) keeps the rows.
  const viewKey = periodId + '|' + programId + '|' + deptId;
  const [loadedKey, setLoadedKey] = React.useState(null);

  // Only the latest request may write: a late answer for a term or filter already left is ignored.
  const loadSeq = React.useRef(0);
  const loadedKeyRef = React.useRef(null);
  loadedKeyRef.current = loadedKey;
  const load = React.useCallback(() => {
    if (!periodId) return;
    const ticket = ++loadSeq.current;
    setError(null);
    const key = periodId + '|' + programId + '|' + deptId;
    ComplianceAPI.get({ period_id: periodId, program_id: programId || undefined, dept_id: deptId || undefined })
      .then((d) => { if (ticket !== loadSeq.current) return; setData(d); if (!deptId && d.dept_id) setDeptId(String(d.dept_id)); })
      .catch((err) => {
        if (ticket !== loadSeq.current) return;
        // Reloading the same view (after an NTE) keeps its rows; a new view that fails shows only the error.
        if (loadedKeyRef.current !== key) setData(null);
        setError(err.message || 'Could not load Faculty Compliance.');
      })
      .finally(() => { if (ticket === loadSeq.current) setLoadedKey(key); });
  }, [periodId, programId, deptId]);
  // Skeleton while the terms load too (no term yet is not "nobody assigned").
  const tableLoading = (!periodsLoaded && !periodId) || (!!periodId && loadedKey !== viewKey && !error);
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
    await issuing.run(nteKey(a.course, a.item), () => issueOne(a));
  };
  const issueOne = async (a) => {
    setNotice(null);
    try {
      const r = await ComplianceAPI.issueNte({ period_id: periodId, pc_offering_id: a.course.pc_offering_id, item: a.item.key });
      if (!issuing.alive()) return;
      const mailed = r.mail && ['sent', 'captured'].includes(r.mail.status);
      setNotice({ tone: mailed ? 'ok' : 'warn', text: mailed
        ? `Notice to Explain sent to ${a.faculty.name} for ${a.course.course_no}.`
        : `Notice to Explain recorded for ${a.faculty.name}; the email was not sent (${(r.mail && (r.mail.reason || r.mail.status)) || 'no email address'}).` });
      load();
    } catch (err) {
      if (!issuing.alive()) return;
      setNotice({ tone: 'error', text: err.message || 'The NTE was not issued.' });
      load();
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

      <TableToolbar>
        <SearchBox value={query} onChange={setQuery} placeholder="Search by name" />
        <div role="tablist" aria-label="Filter" style={{ display: 'inline-flex', gap: 4, background: '#F1F5F9', borderRadius: 10, padding: 3 }}>
          {FILTERS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              style={{ border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: filter === k ? '#FFFFFF' : 'transparent', color: filter === k ? SLATE900 : SLATE500 }}>
              {label}
            </button>
          ))}
        </div>
        {tableLoading && !data && <Bone w={220} h={36} style={{ borderRadius: 8 }} />}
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
      </TableToolbar>

      {notice && (
        <div role="status" style={{ marginBottom: 10, padding: '8px 12px', borderRadius: 8, fontSize: 13, background: notice.tone === 'ok' ? '#ECFDF5' : notice.tone === 'warn' ? '#FFFBEB' : '#FEF2F2', color: notice.tone === 'ok' ? '#047857' : notice.tone === 'warn' ? '#92400E' : RED }}>
          {notice.text}
        </div>
      )}
      {error && <div role="alert" style={{ color: RED, fontSize: 14 }}>{error}</div>}
      {!tableLoading && data && !data.tos_readable && (
        <div role="note" style={{ fontSize: 13, color: '#92400E', marginBottom: 8 }}>The TOS data could not be read, so the TOS columns show —.</div>
      )}
      {!tableLoading && data && data.due && !data.due.learning_plan && (
        <div role="note" style={{ fontSize: 13, color: SLATE700, marginBottom: 8 }}>
          No learning plan due date yet: the VPAA sets the deadlines on Academic Terms, and the school calendar needs a Start of classes date.
        </div>
      )}

      {(data || tableLoading) && (
        <div className={`${tableStyles['table-container']} ${dt.card}`}>
          <table ref={fit} className={dt.table} aria-label="Faculty compliance" aria-busy={tableLoading || undefined}>
            <thead style={{ position: 'sticky', top: 0, background: '#FFFFFF', zIndex: 1 }}>
              <tr>
                <th className={dt.cHead}>NAME</th>
                <th className={dt.cMain}>COURSE</th>
                {ITEMS.map((i) => <th key={i.key}>{i.label.toUpperCase()}</th>)}
              </tr>
            </thead>
            <tbody>
              {tableLoading && <SkeletonRows rows={8} cols={['two', 'two', ...ITEMS.map(() => 'text')]} classes={[dt.cHead, dt.cMain]} />}
              {!tableLoading && rows.flatMap((f) => f.courses.map((c, idx) => (
                <tr key={f.key + '-' + c.pc_offering_id}>
                  {idx === 0 && (
                    <td className={dt.cHead} rowSpan={f.courses.length} style={{ verticalAlign: 'middle' }}>
                      {f.name}
                      <div style={{ fontSize: 12, marginTop: 2, color: f.overdue ? RED : '#047857' }}>{f.overdue ? `${f.overdue} overdue` : 'Compliant'}</div>
                    </td>
                  )}
                  <td className={dt.cMain} style={{ paddingLeft: 16 }}><TwoLine primary={c.course_no} secondary={c.course_title} /></td>
                  {ITEMS.map((i) => (
                    <td key={i.key} style={{ verticalAlign: 'top' }}>
                      <ItemCell cell={c.items[i.key]} itemKey={i.key} canIssue={data.can_issue_nte} busy={issuing.isBusy(nteKey(c, i))}
                        onIssue={() => { if (!issuing.isBusy(nteKey(c, i))) setAsk({ faculty: f, course: c, item: i }); }} />
                    </td>
                  ))}
                </tr>
              )))}
              {!tableLoading && !rows.length && (
                <EmptyTable colSpan={5}>
                  {data.faculty.length ? 'Nobody matches this filter.' : (data.departments && !deptId ? 'Choose a department.' : 'No faculty are assigned in this term yet. Course Assignment assigns them.')}
                </EmptyTable>
              )}
            </tbody>
          </table>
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
