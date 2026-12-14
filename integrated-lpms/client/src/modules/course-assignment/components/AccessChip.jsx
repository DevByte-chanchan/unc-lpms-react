/**
 * AccessChip — the Access column on the Faculty, Departments (Dean), Programs
 * (Program Head), Industry Consultants and User Accounts lists: where this
 * person stands with their LPMS account, in plain words.
 *
 *   none     No account yet               the person has no account
 *   sent     Password sent                emailed; they haven't signed in yet (the date and
 *                                         "Temporary password sent" are in the hover text)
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
 *   AccessLegend              the "?" button beside the Access header (explains every label)
 *   accessAction / inviteRowAction   the row action that fits the state
 *   ACCESS_RANK               sort order, who needs attention first
 */
import React from 'react';
import { Send } from 'react-feather';
import Legend from './AccessLegend.jsx';
import { ShimmerProgressBar } from './LoadingSkeleton.jsx';

export const ACCESS_STATES = {
  none:     { label: 'No account yet',          tone: { background: '#F3F4F6', color: '#374151' }, means: 'This person has no LPMS account. One is created, with a temporary password, when they are added with an email address.' },
  // Short, so the chip fits the Access column on one line; the full wording and date are in the hover text.
  sent:     { label: 'Password sent',           full: 'Temporary password sent', tone: { background: '#DBEAFE', color: '#1E40AF' }, means: 'Their account and a temporary password were emailed. They have not signed in yet. Point at the label for the date.' },
  failed:   { label: 'Email not sent',          tone: { background: '#FEE2E2', color: '#991B1B' }, means: 'The account exists, but the email with the temporary password did not go out. Point at the label to see why, then use Resend account details.' },
  expired:  { label: 'Password expired',        tone: { background: '#FEF3C7', color: '#92400E' }, means: 'Seven days passed without them signing in, so the temporary password stopped working. Use Resend account details.' },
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

/** The chip text: the short plain label (one line in every table). */
export const accessLabel = (access) => {
  if (!access) return ACCESS_STATES.none.label;
  const state = ACCESS_STATES[access.status];
  return state ? state.label : (access.label || access.status);
};

/** The hover text: why (for "Email not sent"), or what the state means plus its dates. */
const accessTitle = (access) => {
  const state = ACCESS_STATES[access.status];
  if (access.status === 'failed') return 'Why: ' + (access.reason || 'the email could not be sent.');
  if (access.status === 'sent') {
    const sent = access.sent_at ? ` · ${fmtDate(access.sent_at)}` : '';
    const expires = access.expires_at ? ` It expires ${fmtDate(access.expires_at)}.` : '';
    return `${ACCESS_STATES.sent.full}${sent}. They have not signed in yet.${expires}`;
  }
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

/** The "?" button beside the Access header that explains every label (AccessLegend.jsx). */
export const AccessLegend = () => <Legend states={ACCESS_STATES} order={LEGEND_ORDER} />;

/**
 * The account row action for this access state, or null:
 *   none                    → { kind: 'create', label: 'Create account' }  (only where `canCreate`: the Departments,
 *                             Faculty and Industry Consultants pages use "Create missing accounts" instead)
 *   sent / failed / expired → { kind: 'resend', label: 'Resend account details' } (a new temporary password + email)
 *   active / disabled       → null (they have signed in, or are switched off)
 */
export const accessAction = (access, { canCreate = true } = {}) => {
  if (!access) return null;
  if (access.status === 'none') return canCreate ? { kind: 'create', label: 'Create account' } : null;
  if (['sent', 'expired', 'failed'].includes(access.status)) return { kind: 'resend', label: 'Resend account details' };
  return null;
};

/**
 * The inline account action for RowActionsMenu, or null.
 * `onInvite(row, kind)` gets kind 'create' or 'resend'.
 */
export const inviteRowAction = (access, onInvite, busy, opts) => {
  const action = accessAction(access, opts);
  if (!action || !onInvite) return null;
  return { key: 'invite', label: busy ? 'Sending…' : action.label, icon: busy ? <ShimmerProgressBar inline width={20} label="Sending the account email" /> : <Send size={16} />, onClick: (row) => { if (!busy) onInvite(row, action.kind); } };
};

export default AccessChip;
