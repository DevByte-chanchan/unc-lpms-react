/**
 * CreateMissingAccountsDialog — "Create missing accounts (N)" on the Departments (VPAA → Deans), Faculty
 * (Dean → faculty) and Industry Consultants (Program Head → consultants) pages (CA-REQ-19).
 *
 * Uploads and Add make each account at once; this is for rows from older uploads that still have none. The server
 * does the same work as for one row (an account, a temporary password, the account email), one record at a time:
 *
 *   confirm  the records without an account, each with a checkbox (name, detail, email); the others that cannot get
 *            one listed with why ("No email", "Not a UNC email", "No dean"); "Create and send N accounts".
 *   sending  "Sending 3 of 6" with the progress bar; each line (and its Access in the table, through onRowAccess)
 *            changes as it finishes.
 *   done     "5 created, 1 failed", the failures with their reason, and "Retry failed".
 *
 * The server checks every record again, so a stale page cannot make a second account.
 */
import React from 'react';
import { Send, Check, AlertCircle, MinusCircle, Clock } from 'react-feather';
import DialogShell from './DialogShell.jsx';
import { ShimmerProgressBar } from './LoadingSkeleton.jsx';
import { accessLabel } from './AccessChip.jsx';
import { DepartmentsAPI, FacultyAPI, ConsultantsAPI } from '../services/api.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isUnc = (email) => /@unc\.edu\.ph$/i.test(String(email || '').trim());

/** What each page lists. Keep in step with the server (services/recordAccounts.js). */
export const ACCOUNT_KINDS = {
  department: {
    person: 'dean', people: 'deans',
    name: (d) => d.dean, email: (d) => d.dean_email,
    title: (d) => d.name, detail: (d) => d.code,
    inForce: (s) => (s || 'Active') === 'Active',
    unc: true, noName: 'No dean',
    run: (ids, opts) => DepartmentsAPI.inviteAllDeans(ids, opts),
  },
  faculty: {
    person: 'faculty member', people: 'faculty members',
    name: (f) => f.name, email: (f) => f.email,
    title: (f) => f.name, detail: (f) => f.faculty_no,
    inForce: (s) => (s || 'Active') === 'Active',
    unc: true, noName: 'No name',
    run: (ids, opts) => FacultyAPI.inviteMissing(ids, opts),
  },
  consultant: {
    person: 'consultant', people: 'consultants',
    name: (c) => c.name, email: (c) => c.email,
    title: (c) => c.name, detail: (c) => c.company || '',
    inForce: (s) => ['Active', 'Available'].includes(s || 'Active'),
    unc: false, noName: 'No name',
    run: (ids, opts) => ConsultantsAPI.inviteMissing(ids, opts),
  },
};

/** Why a row is not in "Create missing accounts", or null when it is. 'Has an account' rows are only counted. */
export const missingAccountReason = (kind, row) => {
  const k = ACCOUNT_KINDS[kind];
  if (!row) return 'Not found';
  if (!k.inForce(row.status)) return 'Archived';
  if (!String(k.name(row) || '').trim()) return k.noName;
  const email = String(k.email(row) || '').trim();
  if (!EMAIL_RE.test(email)) return 'No email';
  if (k.unc && !isUnc(email)) return 'Not a UNC email';
  if (row.access && row.access.status !== 'none') return 'Has an account';
  return null;
};

/** The rows "Create missing accounts (N)" counts. */
export const missingAccountRows = (kind, rows) => (rows || []).filter((r) => !missingAccountReason(kind, r));

const btn = { height: 40, padding: '0 16px', borderRadius: 8, fontFamily: 'inherit', fontSize: 14, cursor: 'pointer' };
const secondaryBtn = { ...btn, background: '#FFFFFF', border: '1px solid #18191A', color: '#18191A' };
const primaryBtn = (disabled) => ({ ...btn, padding: '0 18px', background: disabled ? '#9CA3AF' : '#18191A', color: '#FFFFFF', border: 'none', fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 });

const STATUS_LOOK = {
  waiting: { Icon: Clock, color: '#6B7280', text: 'Waiting' },
  created: { Icon: Check, color: '#047857', text: 'Account created · email sent' },
  failed: { Icon: AlertCircle, color: '#B91C1C', text: 'Failed' },
  skipped: { Icon: MinusCircle, color: '#6B7280', text: 'Skipped' },
};

const Line = ({ k, row, children, right }) => {
  const detail = k.detail(row);
  const sub = [k.name(row) !== k.title(row) ? k.name(row) : null, k.email(row)].filter(Boolean).join(' · ');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderBottom: '1px solid #F3F4F6' }}>
      {children}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, color: '#111827', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={k.title(row)}>
          {k.title(row)}{detail ? <span style={{ fontWeight: 500, color: '#6B7280' }}> · {detail}</span> : null}
        </div>
        <div style={{ fontSize: 12.5, color: '#6B7280', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={k.email(row) || ''}>
          {sub || k.noName}
        </div>
      </div>
      {right}
    </div>
  );
};

const Heading = ({ children }) => (
  <div style={{ fontSize: 12, fontWeight: 600, color: '#6B7280', textTransform: 'uppercase', letterSpacing: '0.04em', margin: '12px 0 4px' }}>{children}</div>
);

const CreateMissingAccountsDialog = ({ open, kind, rows = [], onClose, onRowAccess }) => {
  const k = ACCOUNT_KINDS[kind];
  const eligible = React.useMemo(() => rows.filter((r) => !missingAccountReason(kind, r)), [rows, kind]);
  const leftOut = React.useMemo(() => rows.filter((r) => {
    const why = missingAccountReason(kind, r);
    return why && why !== 'Has an account' && why !== 'Archived';
  }), [rows, kind]);
  const withAccount = React.useMemo(() => rows.filter((r) => missingAccountReason(kind, r) === 'Has an account').length, [rows, kind]);
  const [phase, setPhase] = React.useState('confirm'); // confirm | sending | done
  const [checked, setChecked] = React.useState(() => new Set());
  const [run, setRun] = React.useState([]);            // the rows of this run, in order
  const [results, setResults] = React.useState({});    // id → result
  const [error, setError] = React.useState('');
  const live = React.useRef(true);
  // Set again on every mount: React's StrictMode (dev) mounts, unmounts and mounts once more.
  React.useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  // Each time the dialog opens: every eligible row ticked, nothing sent yet.
  React.useEffect(() => {
    if (!open) return;
    setPhase('confirm');
    setChecked(new Set(eligible.map((r) => r.id)));
    setRun([]);
    setResults({});
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggle = (id) => setChecked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const start = async (list, retry) => {
    setRun(list);
    setResults({});
    setError('');
    setPhase('sending');
    try {
      await k.run(list.map((r) => r.id), {
        retry,
        onResult: (r) => {
          if (!live.current) return;
          setResults((prev) => ({ ...prev, [r.id]: r }));
          if (r.access && onRowAccess) onRowAccess(r.id, r.access);
        },
      });
    } catch (err) {
      if (!live.current) return;
      setError(err.status === 403
        ? 'You can\'t create these accounts.'
        : (err.message || 'The accounts could not be created.') + (err.partial ? '' : ' Nothing was sent.'));
    }
    if (live.current) setPhase('done');
  };

  const chosen = eligible.filter((r) => checked.has(r.id));
  const finished = run.filter((r) => results[r.id]).length;
  const counts = Object.values(results).reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
  const failedRows = run.filter((r) => results[r.id] && results[r.id].status === 'failed');
  const busy = phase === 'sending';
  const summary = [
    counts.created ? `${counts.created} created` : '',
    counts.failed ? `${counts.failed} failed` : '',
    counts.skipped ? `${counts.skipped} skipped` : '',
  ].filter(Boolean).join(', ') || 'Nothing was created';

  return (
    <DialogShell open={open} onBackdropClick={() => !busy && onClose()} ariaLabel="Create missing accounts"
      panelStyle={{ width: 640, maxWidth: '94vw', maxHeight: '88vh', background: '#FFFFFF', borderRadius: 10, display: 'flex', flexDirection: 'column', boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}>
      <div style={{ padding: '20px 24px 12px', borderBottom: '1px solid #E5E7EB' }}>
        <div style={{ fontSize: 20, fontWeight: 600 }}>
          {phase === 'confirm' ? 'Create missing accounts' : phase === 'sending' ? 'Creating the accounts' : summary}
        </div>
        <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2, lineHeight: 1.45 }}>
          {phase === 'confirm'
            ? `Each ${k.person} gets an email with their login email, a temporary password and their role. They change the password when they first sign in. Untick anyone you want to leave for later.`
            : phase === 'sending'
              ? 'One email at a time. You can keep this open; each line changes when its account is done.'
              : failedRows.length
                ? 'The ones that failed are listed with the reason. Retry them now, or later with "Resend account details" on their row.'
                : `Every ${k.person} on the list has been emailed a temporary password.`}
        </div>
      </div>

      {busy && (
        <div role="status" style={{ padding: '10px 24px', display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, fontWeight: 600, color: '#334155', borderBottom: '1px solid #F3F4F6' }}>
          <ShimmerProgressBar width={160} label={`Sending ${Math.min(finished + 1, run.length)} of ${run.length}`} />
          Sending {Math.min(finished + 1, run.length)} of {run.length}
        </div>
      )}
      {error && (
        <div role="alert" style={{ margin: '10px 24px 0', padding: '10px 12px', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, color: '#991B1B', fontSize: 13 }}>{error}</div>
      )}

      <div style={{ padding: '0 24px 12px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}>
        {phase === 'confirm' && (
          <>
            <Heading>To create ({chosen.length} of {eligible.length})</Heading>
            {eligible.map((r) => (
              <label key={r.id} style={{ display: 'block', cursor: 'pointer' }}>
                <Line k={k} row={r}>
                  <input type="checkbox" checked={checked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Create the account of ${k.name(r)}`} />
                </Line>
              </label>
            ))}
            {leftOut.length > 0 && (
              <>
                <Heading>Left out ({leftOut.length})</Heading>
                {leftOut.map((r) => (
                  <Line key={r.id} k={k} row={r}
                    right={<span style={{ fontSize: 12, fontWeight: 600, color: '#4B5563', background: '#F3F4F6', borderRadius: 4, padding: '3px 8px', whiteSpace: 'nowrap' }}>{missingAccountReason(kind, r)}</span>}>
                    <MinusCircle size={16} color="#9CA3AF" aria-hidden="true" />
                  </Line>
                ))}
              </>
            )}
            {withAccount > 0 && (
              <div style={{ fontSize: 12.5, color: '#6B7280', marginTop: 12 }}>
                {withAccount} {withAccount === 1 ? k.person : k.people} already {withAccount === 1 ? 'has' : 'have'} an account and {withAccount === 1 ? 'is' : 'are'} not affected.
              </div>
            )}
          </>
        )}

        {phase !== 'confirm' && run.map((row, i) => {
          const r = results[row.id];
          const current = busy && !r && i === finished;
          const look = r ? STATUS_LOOK[r.status] || STATUS_LOOK.failed : STATUS_LOOK.waiting;
          const Icon = look.Icon;
          return (
            <Line key={row.id} k={k} row={row}
              right={(
                <span style={{ fontSize: 12.5, color: current ? '#334155' : look.color, textAlign: 'right', maxWidth: 260, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {current
                    ? <><ShimmerProgressBar inline width={24} label={`Sending to ${k.name(row)}`} /> Sending…</>
                    : (r && r.status !== 'created' ? `${look.text}: ${r.reason || (r.access ? accessLabel(r.access) : '')}` : look.text)}
                </span>
              )}>
              <Icon size={16} color={current ? '#334155' : look.color} aria-hidden="true" />
            </Line>
          );
        })}
      </div>

      <div style={{ padding: '12px 24px 20px', borderTop: '1px solid #E5E7EB', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        {phase === 'confirm' && (
          <>
            <button type="button" onClick={onClose} style={secondaryBtn}>Cancel</button>
            <button type="button" disabled={!chosen.length} onClick={() => start(chosen, false)} style={primaryBtn(!chosen.length)}>
              <Send size={15} aria-hidden="true" /> Create and send {chosen.length} {chosen.length === 1 ? 'account' : 'accounts'}
            </button>
          </>
        )}
        {phase === 'sending' && (
          <button type="button" disabled style={primaryBtn(true)}>
            <ShimmerProgressBar inline width={28} label="Creating the accounts" /> Sending…
          </button>
        )}
        {phase === 'done' && (
          <>
            {failedRows.length > 0 && (
              <button type="button" onClick={() => start(failedRows, true)} style={secondaryBtn}>
                Retry failed ({failedRows.length})
              </button>
            )}
            <button type="button" onClick={onClose} style={primaryBtn(false)}>Done</button>
          </>
        )}
      </div>
    </DialogShell>
  );
};

export default CreateMissingAccountsDialog;
