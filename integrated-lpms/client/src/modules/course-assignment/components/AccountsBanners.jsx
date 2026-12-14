/**
 * The account notices of the Departments, Faculty and Industry Consultants pages (CA-REQ-19/20).
 *
 *   <ImportAccountsSummary batchId noun onChange onDismiss />
 *     After "Confirm & Import": "7 departments saved · 6 accounts created · 1 existing account kept · 1 email failed".
 *     The emails go out after the undo window, one at a time, so it asks the server again until they are all done
 *     (GET /imports/:id/accounts), then lists the failures with their reason and "Retry failed emails".
 *     onChange() is called when the emails settle (the page refreshes its Access column).
 *
 *   <MissingAccountsBanner count people onCreate />
 *     Rows from older uploads that still have no account: one "Create missing accounts (N)" action.
 */
import React from 'react';
import { X, Send, AlertCircle, CheckCircle } from 'react-feather';
import { ShimmerProgressBar } from './LoadingSkeleton.jsx';
import { ImportsAPI } from '../services/api.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const POLL_MS = 3000;
const POLL_LIMIT_MS = 5 * 60 * 1000;

const box = (tone) => ({
  ...(tone === 'error' ? { background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B' }
    : tone === 'info' ? { background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#334155' }
      : { background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534' }),
  marginBottom: 12, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: 1.45,
});

const smallBtn = (disabled) => ({
  height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid #18191A', background: '#FFFFFF', color: '#18191A',
  fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer',
  display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', opacity: disabled ? 0.6 : 1,
});

/** The summary line: what Confirm saved and did to the accounts, and where the emails are. */
export function accountSummaryText(s, noun) {
  if (!s) return '';
  const parts = [`${s.saved} ${noun} saved`];
  const a = s.accounts || {};
  const e = s.emails || {};
  if (a.created) parts.push(plural(a.created, 'account created', 'accounts created'));
  if (a.kept) parts.push(plural(a.kept, 'existing account kept', 'existing accounts kept'));
  if (a.changed) parts.push(plural(a.changed, 'role/scope changed', 'roles/scopes changed'));
  if (!a.created && !a.kept && !a.changed) parts.push('no accounts to make');
  if (e.pending) parts.push(plural(e.pending, 'email waiting to send', 'emails waiting to send'));
  if (e.failed) parts.push(plural(e.failed, 'email failed', 'emails failed'));
  else if (!e.pending && e.sent) parts.push(e.sent === 1 ? 'email sent' : 'all emails sent');
  return parts.join(' · ');
}

export function ImportAccountsSummary({ batchId, noun, onChange, onDismiss }) {
  const [summary, setSummary] = React.useState(null);
  const [retrying, setRetrying] = React.useState(false);
  const [error, setError] = React.useState('');
  const [polls, setPolls] = React.useState(0); // bumped to ask again (after a retry)
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;

  React.useEffect(() => {
    if (!batchId) return undefined;
    let alive = true;
    let timer = null;
    const started = Date.now();
    let wasSettled = null;
    const tick = async () => {
      try {
        const s = await ImportsAPI.accounts(batchId);
        if (!alive) return;
        setSummary(s);
        setError('');
        if (s.settled && wasSettled === false && onChangeRef.current) onChangeRef.current();
        wasSettled = s.settled;
        if (!s.settled && Date.now() - started < POLL_LIMIT_MS) timer = setTimeout(tick, POLL_MS);
      } catch (err) {
        if (!alive) return;
        if (err.status === 404) { if (onDismiss) onDismiss(); return; }
        setError(err.message || 'The account summary could not be loaded.');
      }
    };
    tick();
    return () => { alive = false; if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchId, polls]);

  if (!batchId || (!summary && !error)) return null;
  const e = (summary && summary.emails) || {};
  const tone = error || e.failed ? 'error' : e.pending ? 'info' : 'ok';

  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await ImportsAPI.retryEmails(batchId);
      setPolls((n) => n + 1);
    } catch (err) {
      setError(err.message || 'The emails could not be queued again.');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div role="status" style={box(tone)}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        {tone === 'error' ? <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
          : tone === 'info' ? <ShimmerProgressBar inline width={20} label="Sending the account emails" />
            : <CheckCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{summary ? accountSummaryText(summary, noun) : error}</div>
          {summary && e.pending > 0 && (
            <div style={{ marginTop: 2 }}>The account emails go out once the 30-second Undo is over, one at a time.</div>
          )}
          {summary && summary.failures && summary.failures.length > 0 && (
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {summary.failures.map((f) => (
                <li key={f.user_id}><strong>{f.name}</strong> ({f.email}): {f.reason}</li>
              ))}
            </ul>
          )}
          {summary && error && <div style={{ marginTop: 4 }}>{error}</div>}
        </div>
        {summary && e.failed > 0 && (
          <button type="button" onClick={retry} disabled={retrying} style={smallBtn(retrying)}>
            {retrying ? <ShimmerProgressBar inline width={20} label="Queuing the emails again" /> : <Send size={14} aria-hidden="true" />}
            {retrying ? 'Retrying…' : 'Retry failed emails'}
          </button>
        )}
        {onDismiss && (
          <button type="button" onClick={onDismiss} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', display: 'inline-flex', padding: 2 }}>
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

export function MissingAccountsBanner({ count, people, person, onCreate }) {
  if (!count) return null;
  return (
    <div role="note" style={{ ...box('info'), display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <span style={{ flex: 1, minWidth: 220 }}>
        <strong>{count === 1 ? `1 ${person}` : `${count} ${people}`}</strong> from earlier lists {count === 1 ? 'has' : 'have'} no account yet.
        New uploads and Add create accounts at once.
      </span>
      <button type="button" onClick={onCreate} style={smallBtn(false)}>
        <Send size={14} aria-hidden="true" /> Create missing accounts ({count})
      </button>
    </div>
  );
}
