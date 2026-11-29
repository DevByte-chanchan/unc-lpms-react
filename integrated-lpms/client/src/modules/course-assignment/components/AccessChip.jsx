/**
 * AccessChip — the Access column on the Faculty, Departments (Dean), Programs
 * (Program Head), Industry Consultants and User Accounts lists: where this
 * person stands with their LPMS account, in plain words.
 *
 *   none     No account yet               the person has no account
 *   sent     Temporary password sent · date  emailed; they haven't signed in yet
 *   failed   Email not sent               the email failed or was skipped (point at it for why)
 *   expired  Password expired             7 days passed without signing in
 *   active   Account active               they signed in and set their own password
 *   disabled Disabled                     the account is switched off
 *
 * `access` is the server's { status, label?, reason?, sent_at?, expires_at? }
 * (server/services/accountService.js → accessFor). The labels here are the
 * source of truth for wording; the server's label is only a fallback.
 *
 * Also exported:
 *   AccessLegend              the "What do these mean?" button beside the Access header
 *   accessAction / inviteRowAction   the row action that fits the state
 *   ACCESS_RANK               sort order, who needs attention first
 */
import React from 'react';
import { Send, HelpCircle, X } from 'react-feather';

export const ACCESS_STATES = {
  none:     { label: 'No account yet',          tone: { background: '#F3F4F6', color: '#374151' }, means: 'This person has no LPMS account. One is created, with a temporary password, when they are added with an email address.' },
  sent:     { label: 'Temporary password sent', tone: { background: '#DBEAFE', color: '#1E40AF' }, means: 'Their account and temporary password were emailed on the date shown. They have not signed in yet.' },
  failed:   { label: 'Email not sent',          tone: { background: '#FEE2E2', color: '#991B1B' }, means: 'The account exists, but the email with the temporary password did not go out. Point at the label to see why, then send a new temporary password.' },
  expired:  { label: 'Password expired',        tone: { background: '#FEF3C7', color: '#92400E' }, means: 'Seven days passed without them signing in, so the temporary password stopped working. Send a new one.' },
  active:   { label: 'Account active',          tone: { background: '#DCFCE7', color: '#166534' }, means: 'They signed in and set their own password.' },
  disabled: { label: 'Disabled',                tone: { background: '#E5E7EB', color: '#4B5563' }, means: 'The account is switched off and cannot sign in.' },
};

const LEGEND_ORDER = ['none', 'sent', 'failed', 'expired', 'active', 'disabled'];

// Access column sort: who still needs attention first.
export const ACCESS_RANK = { failed: 0, expired: 1, none: 2, sent: 3, disabled: 4, active: 5 };

const fmtDate = (d) => {
  if (!d) return '';
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

/** The chip text: the plain label, plus the date for "Temporary password sent". */
export const accessLabel = (access) => {
  if (!access) return ACCESS_STATES.none.label;
  const state = ACCESS_STATES[access.status];
  const base = state ? state.label : (access.label || access.status);
  return access.status === 'sent' && access.sent_at ? `${base} · ${fmtDate(access.sent_at)}` : base;
};

/** The hover text: why (for "Email not sent"), or what the state means plus its dates. */
const accessTitle = (access) => {
  const state = ACCESS_STATES[access.status];
  if (access.status === 'failed') return 'Why: ' + (access.reason || 'the email could not be sent.');
  const parts = [state ? state.means : ''];
  if (access.status === 'sent' && access.expires_at) parts.push('The temporary password expires ' + fmtDate(access.expires_at) + '.');
  if (access.status === 'expired' && access.expired_at) parts.push('It expired ' + fmtDate(access.expired_at) + '.');
  return parts.filter(Boolean).join(' ');
};

const AccessChip = ({ access }) => {
  const a = access || { status: 'none' };
  const state = ACCESS_STATES[a.status] || ACCESS_STATES.none;
  return (
    <span title={accessTitle(a)} style={{ ...state.tone, padding: '4px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', display: 'inline-block', cursor: 'help' }}>
      {accessLabel(a)}
    </span>
  );
};

/** "What do these mean?" — a small button beside the Access header that explains every label. */
export const AccessLegend = () => {
  const [pos, setPos] = React.useState(null);
  const btnRef = React.useRef(null);

  React.useEffect(() => {
    if (!pos) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return;
      if (e.type === 'mousedown' && e.target.closest && e.target.closest('[data-access-legend]')) return;
      setPos(null);
    };
    const onScroll = () => setPos(null);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
      window.removeEventListener('resize', onScroll);
    };
  }, [pos]);

  const toggle = (e) => {
    e.stopPropagation();
    if (pos) { setPos(null); return; }
    const r = btnRef.current.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 32);
    setPos({ top: r.bottom + 6, left: Math.max(16, Math.min(r.left, window.innerWidth - width - 16)), width });
  };

  return (
    <span data-access-legend style={{ display: 'inline-flex', marginLeft: 6, verticalAlign: 'middle', textTransform: 'none', letterSpacing: 'normal' }}>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-expanded={Boolean(pos)}
        aria-label="What do these access labels mean?"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#2563EB', fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap' }}
      >
        <HelpCircle size={13} /> What do these mean?
      </button>
      {pos && (
        <div role="dialog" aria-label="Access labels" style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 300, background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 10, boxShadow: '0 10px 30px rgba(0,0,0,0.15)', padding: 14, textAlign: 'left', fontWeight: 400 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong style={{ fontSize: 13, color: '#18191A' }}>What the Access labels mean</strong>
            <button type="button" onClick={() => setPos(null)} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B7280', display: 'inline-flex', padding: 0 }}><X size={14} /></button>
          </div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {LEGEND_ORDER.map((key) => {
              const s = ACCESS_STATES[key];
              return (
                <li key={key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ ...s.tone, alignSelf: 'flex-start', padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{s.label}</span>
                  <span style={{ fontSize: 12, color: '#4B5563', lineHeight: 1.4, whiteSpace: 'normal' }}>{s.means}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </span>
  );
};

/**
 * The account row action for this access state, or null:
 *   none                    → { kind: 'create', label: 'Create account' }  (only where `canCreate`)
 *   sent / failed / expired → { kind: 'resend', label: 'Send new temporary password' }
 *   active / disabled       → null (they have signed in, or are switched off)
 */
export const accessAction = (access, { canCreate = true } = {}) => {
  if (!access) return null;
  if (access.status === 'none') return canCreate ? { kind: 'create', label: 'Create account' } : null;
  if (['sent', 'expired', 'failed'].includes(access.status)) return { kind: 'resend', label: 'Send new temporary password' };
  return null;
};

/**
 * The inline account action for RowActionsMenu, or null.
 * `onInvite(row, kind)` gets kind 'create' or 'resend'.
 */
export const inviteRowAction = (access, onInvite, busy, opts) => {
  const action = accessAction(access, opts);
  if (!action || !onInvite) return null;
  return { key: 'invite', label: busy ? 'Sending…' : action.label, icon: <Send size={16} />, onClick: (row) => { if (!busy) onInvite(row, action.kind); } };
};

export default AccessChip;
