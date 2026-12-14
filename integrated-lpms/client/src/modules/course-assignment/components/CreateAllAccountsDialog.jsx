/**
 * CreateAllAccountsDialog — "Create all accounts" on the VPAA's Departments page.
 *
 * The same work as each row's "Create account" (a Dean account, a temporary password, the account email), for every
 * department that can have one, done by the server one department at a time (POST /departments/invite-deans):
 *
 *   confirm  the eligible departments, each with a checkbox (name, code, email); the others listed with why they are
 *            left out ("Account active", "No email", "Inactive", "No dean"); "Create and send N accounts".
 *   sending  "Sending 3 of 6" with the progress bar; each department's line (and its Access in the table, through
 *            onRowAccess) changes as it finishes.
 *   done     "5 created, 1 failed", the failures with their reason, and "Retry failed".
 *
 * The server checks every department again, so a stale page cannot make a second account.
 */
import React from 'react';
import { Send, Check, AlertCircle, MinusCircle, Clock } from 'react-feather';
import DialogShell from './DialogShell.jsx';
import { ShimmerProgressBar } from './LoadingSkeleton.jsx';
import { accessLabel } from './AccessChip.jsx';
import { DepartmentsAPI } from '../services/api.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Why a department is not in "Create all accounts", or null when it is (the server checks the same again). */
export const deanAccountSkipReason = (d) => {
  if (!d) return 'Not found';
  if (d.status !== 'Active') return 'Inactive';
  if (!String(d.dean || '').trim()) return 'No dean';
  if (!EMAIL_RE.test(String(d.dean_email || '').trim())) return 'No email';
  if (d.access && d.access.status !== 'none') return d.access.status === 'active' ? 'Account active' : accessLabel(d.access);
  return null;
};

const btn = { height: 40, padding: '0 16px', borderRadius: 8, fontFamily: 'inherit', fontSize: 14, cursor: 'pointer' };
const secondaryBtn = { ...btn, background: '#FFFFFF', border: '1px solid #18191A', color: '#18191A' };
const primaryBtn = (disabled) => ({ ...btn, padding: '0 18px', background: disabled ? '#9CA3AF' : '#18191A', color: '#FFFFFF', border: 'none', fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 });

const STATUS_LOOK = {
  waiting: { Icon: Clock, color: '#6B7280', text: 'Waiting' },
  created: { Icon: Check, color: '#047857', text: 'Account created · email sent' },
  failed: { Icon: AlertCircle, color: '#B91C1C', text: 'Failed' },
  skipped: { Icon: MinusCircle, color: '#6B7280', text: 'Skipped' },
};

const DeptLine = ({ d, children, right }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderBottom: '1px solid #F3F4F6' }}>
    {children}
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 13.5, fontWeight: 600, color: '#111827', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={d.name}>
        {d.name} <span style={{ fontWeight: 500, color: '#6B7280' }}>· {d.code}</span>
      </div>
      <div style={{ fontSize: 12.5, color: '#6B7280', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={d.dean_email || ''}>
        {[d.dean, d.dean_email].filter(Boolean).join(' · ') || 'No dean'}
      </div>
    </div>
    {right}
  </div>
);

const CreateAllAccountsDialog = ({ open, departments = [], onClose, onRowAccess }) => {
  const eligible = React.useMemo(() => departments.filter((d) => !deanAccountSkipReason(d)), [departments]);
  const skipped = React.useMemo(() => departments.filter((d) => deanAccountSkipReason(d)), [departments]);
  const [phase, setPhase] = React.useState('confirm'); // confirm | sending | done
  const [checked, setChecked] = React.useState(() => new Set());
  const [run, setRun] = React.useState([]);            // the departments of this run, in order
  const [results, setResults] = React.useState({});    // dept_id → result
  const [error, setError] = React.useState('');
  const live = React.useRef(true);
  // Set again on every mount: React's StrictMode (dev) mounts, unmounts and mounts once more.
  React.useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  // Each time the dialog opens: every eligible department ticked, nothing sent yet.
  React.useEffect(() => {
    if (!open) return;
    setPhase('confirm');
    setChecked(new Set(eligible.map((d) => d.id)));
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
      await DepartmentsAPI.inviteAllDeans(list.map((d) => d.id), {
        retry,
        onResult: (r) => {
          if (!live.current) return;
          setResults((prev) => ({ ...prev, [r.dept_id]: r }));
          if (r.access && onRowAccess) onRowAccess(r.dept_id, r.access);
        },
      });
    } catch (err) {
      if (!live.current) return;
      setError(err.status === 403
        ? 'Only the VPAA can create the Deans\' accounts.'
        : (err.message || 'The accounts could not be created.') + (err.partial ? '' : ' Nothing was sent.'));
    }
    if (live.current) setPhase('done');
  };

  const chosen = eligible.filter((d) => checked.has(d.id));
  const finished = run.filter((d) => results[d.id]).length;
  const counts = Object.values(results).reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
  const failedDepts = run.filter((d) => results[d.id] && results[d.id].status === 'failed');
  const busy = phase === 'sending';
  const summary = [
    counts.created ? `${counts.created} created` : '',
    counts.failed ? `${counts.failed} failed` : '',
    counts.skipped ? `${counts.skipped} skipped` : '',
  ].filter(Boolean).join(', ') || 'Nothing was created';

  return (
    <DialogShell open={open} onBackdropClick={() => !busy && onClose()} ariaLabel="Create all accounts"
      panelStyle={{ width: 640, maxWidth: '94vw', maxHeight: '88vh', background: '#FFFFFF', borderRadius: 10, display: 'flex', flexDirection: 'column', boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}>
      <div style={{ padding: '20px 24px 12px', borderBottom: '1px solid #E5E7EB' }}>
        <div style={{ fontSize: 20, fontWeight: 600 }}>
          {phase === 'confirm' ? 'Create all accounts' : phase === 'sending' ? 'Creating the accounts' : summary}
        </div>
        <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2, lineHeight: 1.45 }}>
          {phase === 'confirm'
            ? 'Each dean gets an email with a temporary password to sign in to UNC LPMS. Untick anyone you want to leave for later.'
            : phase === 'sending'
              ? 'One email at a time. You can keep this open; each line changes when its account is done.'
              : failedDepts.length
                ? 'The ones that failed are listed with the reason. Retry them, or use Create account on their row later.'
                : 'Every dean on the list has been emailed a temporary password.'}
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

      <div style={{ padding: '8px 24px 12px', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}>
        {phase === 'confirm' && (
          <>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#6B7280', textTransform: 'uppercase', letterSpacing: '0.04em', margin: '8px 0 4px' }}>
              To create ({chosen.length} of {eligible.length})
            </div>
            {eligible.map((d) => (
              <label key={d.id} style={{ display: 'block', cursor: 'pointer' }}>
                <DeptLine d={d}>
                  <input type="checkbox" checked={checked.has(d.id)} onChange={() => toggle(d.id)} aria-label={`Create the account of ${d.dean} (${d.code})`} />
                </DeptLine>
              </label>
            ))}
            {skipped.length > 0 && (
              <>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#6B7280', textTransform: 'uppercase', letterSpacing: '0.04em', margin: '16px 0 4px' }}>
                  Left out ({skipped.length})
                </div>
                {skipped.map((d) => (
                  <DeptLine key={d.id} d={d}
                    right={<span style={{ fontSize: 12, fontWeight: 600, color: '#4B5563', background: '#F3F4F6', borderRadius: 4, padding: '3px 8px', whiteSpace: 'nowrap' }}>{deanAccountSkipReason(d)}</span>}>
                    <MinusCircle size={16} color="#9CA3AF" aria-hidden="true" />
                  </DeptLine>
                ))}
              </>
            )}
          </>
        )}

        {phase !== 'confirm' && run.map((d, i) => {
          const r = results[d.id];
          const current = busy && !r && i === finished;
          const look = r ? STATUS_LOOK[r.status] || STATUS_LOOK.failed : STATUS_LOOK.waiting;
          const Icon = look.Icon;
          return (
            <DeptLine key={d.id} d={d}
              right={(
                <span style={{ fontSize: 12.5, color: current ? '#334155' : look.color, textAlign: 'right', maxWidth: 260, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {current ? <><ShimmerProgressBar inline width={24} label={`Sending to ${d.dean}`} /> Sending…</> : (r && r.status !== 'created' ? `${look.text}: ${r.reason || ''}` : look.text)}
                </span>
              )}>
              <Icon size={16} color={current ? '#334155' : look.color} aria-hidden="true" />
            </DeptLine>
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
            {failedDepts.length > 0 && (
              <button type="button" onClick={() => start(failedDepts, true)} style={secondaryBtn}>
                Retry failed ({failedDepts.length})
              </button>
            )}
            <button type="button" onClick={onClose} style={primaryBtn(false)}>Done</button>
          </>
        )}
      </div>
    </DialogShell>
  );
};

export default CreateAllAccountsDialog;
