/**
 * User Accounts.
 *   - Superuser (/admin/user-accounts): every LPMS account.
 *   - Dean (/dean/user-accounts): only the people in the Dean's own faculty list.
 *
 * Each account with its plain Access state (the same labels as the Faculty,
 * Departments, Programs and Industry Consultants lists) and one row action:
 *   - Send new temporary password — while they haven't signed in yet; emails a
 *     fresh one (the old one stops working), at most 5 per person per hour.
 *   - Send password reset (Dean) — once they have set their own password;
 *     emails a link to choose a new one, at most 5 per person per hour.
 *
 * No create or edit form here: accounts come from the faculty and program lists.
 * Accounts are created when a person is first added (faculty, Dean, Program
 * Head, industry consultant), with a temporary password emailed once. Someone with several roles
 * (Program Head + Instructor) shows one chip per role and switches between
 * them from the account menu at the top right.
 */
import React from 'react';
import { Search, RefreshCw } from 'react-feather';
import ConfirmModal from '../components/ConfirmModal.jsx';
import tableStyles from '../styles/CoursesTable.module.sass';
import syllabusStyles from '../styles/SyllabusSections.module.sass';
import { UserAccountsAPI } from '../services/api.js';
import AccessChip, { AccessLegend, accessAction, accessLabel } from '../components/AccessChip.jsx';
import dt, { TwoLine, RowButton, EmptyTable, ShowingCount, useTableFit } from '../../../shared/table/DataTable.jsx';
import { Send, Key } from 'react-feather';
import { useAuth } from '../../../shared/AuthContext.jsx';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import HeaderButton, { HeaderActions } from '../../../shared/HeaderButton.jsx';
import { Bone, SkeletonRows } from '../components/LoadingSkeleton.jsx';

// Highest role first; each role its own colour so a mixed set reads at a glance.
const ROLE_ORDER = ['VPAA', 'Dean', 'Program Head', 'Instructor', 'Industry Consultant'];
const ROLE_CHIP = {
  VPAA:                  { bg: '#FCE7F3', fg: '#9D174D', border: '#FBCFE8' },
  Dean:                  { bg: '#EDE9FE', fg: '#5B21B6', border: '#DDD6FE' },
  'Program Head':        { bg: '#DBEAFE', fg: '#1E40AF', border: '#BFDBFE' },
  Instructor:            { bg: '#F1F5F9', fg: '#334155', border: '#E2E8F0' },
  'Industry Consultant': { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
};
const sortedRoles = (roles) => [...(roles || [])].sort((a, b) => {
  const ia = ROLE_ORDER.indexOf(a); const ib = ROLE_ORDER.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
});

const RoleChips = ({ roles }) => {
  const list = sortedRoles(roles);
  if (!list.length) return <span style={{ color: '#9CA3AF' }}>—</span>;
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}
      title={list.length > 1 ? 'Has ' + list.length + ' roles — they pick which one to use from the account menu (top right).' : undefined}>
      {list.map((r) => {
        const c = ROLE_CHIP[r] || ROLE_CHIP.Instructor;
        return (
          <span key={r} style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 9999, fontSize: 12, fontWeight: 600, lineHeight: '18px', whiteSpace: 'nowrap', background: c.bg, color: c.fg, border: '1px solid ' + c.border }}>
            {r}
          </span>
        );
      })}
    </span>
  );
};

const linkBtn = {
  background: 'transparent', border: 'none', padding: '4px 6px', fontFamily: 'inherit',
  fontSize: 13, fontWeight: 500, color: '#18191A', cursor: 'pointer', textDecoration: 'underline',
};

// The row action: a new temporary password before they sign in; for a Dean, a reset link after.
const rowAction = (access, deanMode) => {
  const action = accessAction(access, { canCreate: false });
  if (action) return action;
  if (deanMode && access && access.status === 'active') return { kind: 'reset', label: 'Send password reset' };
  return null;
};

const UserAccounts = () => {
  const { activeRole, user } = useAuth();
  const deanMode = activeRole === 'Dean';
  const fit = useTableFit();
  const [accounts, setAccounts] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState(null);
  const [query, setQuery] = React.useState('');
  const [roleFilter, setRoleFilter] = React.useState('all');
  const [confirm, setConfirm] = React.useState(null); // { account, kind: 'resend'|'reset' }
  const [busy, setBusy] = React.useState(false);
  const [banner, setBanner] = React.useState(null);   // { tone: 'ok'|'bad', text }

  const refresh = React.useCallback(async () => {
    setLoadError(null);
    try {
      const list = deanMode ? await UserAccountsAPI.listMine() : await UserAccountsAPI.list();
      setAccounts(Array.isArray(list) ? list : []);
    } catch (err) {
      setLoadError(err.message || 'Could not load the accounts.');
    } finally {
      setLoading(false);
    }
  }, [deanMode]);

  React.useEffect(() => { refresh(); }, [refresh]);

  // Role filter: each role present, plus "Several roles".
  const roleCounts = React.useMemo(() => {
    const counts = {};
    accounts.forEach((a) => (a.roles || []).forEach((r) => { counts[r] = (counts[r] || 0) + 1; }));
    return counts;
  }, [accounts]);
  const multiCount = accounts.filter((a) => (a.roles || []).length > 1).length;

  const visible = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return accounts.filter((a) => {
      const roles = a.roles || [];
      if (roleFilter === 'multi' ? roles.length < 2 : (roleFilter !== 'all' && !roles.includes(roleFilter))) return false;
      if (!q) return true;
      return [a.display_name, a.email, roles.join(' '), accessLabel(a.access)]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [accounts, query, roleFilter]);

  const run = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      const id = confirm.account.id;
      const r = !deanMode ? await UserAccountsAPI.sendTempPassword(id)
        : confirm.kind === 'reset' ? await UserAccountsAPI.reset(id) : await UserAccountsAPI.resend(id);
      const sent = r.mail && ['sent', 'captured'].includes(r.mail.status);
      setBanner({ tone: sent ? 'ok' : 'bad', text: r.message });
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Could not send the email.' });
    } finally {
      setBusy(false);
      setConfirm(null);
      refresh();
    }
  };

  const confirmCopy = confirm && (confirm.kind === 'reset' ? {
    title: 'Send a password reset?',
    message: 'Email ' + confirm.account.display_name + ' (' + confirm.account.email + ') a link to choose a new password. Their current password keeps working until they use it; the link expires in 60 minutes.',
    label: 'Send password reset',
  } : {
    title: 'Send a new temporary password?',
    message: 'Email ' + confirm.account.display_name + ' (' + confirm.account.email + ') a new temporary password. The one sent earlier stops working. They will be asked to change it when they sign in; it expires in 7 days.',
    label: 'Send new temporary password',
  });

  return (
    <div style={{ background: '#FFFFFF', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h1 className={titleClass}>User Accounts</h1>
          <div className={subtitleClass}>
            {deanMode
              ? 'The accounts of the people in your faculty list, and whether each has signed in yet.'
              : 'Every LPMS account and whether the person has signed in yet.'}
          </div>
        </div>
        <HeaderActions>
          <HeaderButton onClick={() => { setLoading(true); refresh(); }} icon={<RefreshCw />}>Refresh</HeaderButton>
        </HeaderActions>
      </div>

      {banner && (
        <div role="status" style={{
          marginBottom: 12, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: 1.4, display: 'flex', justifyContent: 'space-between', gap: 12,
          background: banner.tone === 'ok' ? '#F0FDF4' : '#FEF2F2', border: '1px solid ' + (banner.tone === 'ok' ? '#BBF7D0' : '#FECACA'), color: banner.tone === 'ok' ? '#166534' : '#B91C1C',
        }}>
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} style={{ ...linkBtn, color: 'inherit', padding: 0 }}>Dismiss</button>
        </div>
      )}

      <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div className={syllabusStyles['section-select']} style={{ display: 'flex', alignItems: 'center', padding: '6px 12px', height: 40, borderRadius: 9999, background: 'transparent', border: '1px solid #D1D5DB', flex: '0 1 360px', minWidth: 220, maxWidth: 420 }}>
          <Search size={16} style={{ marginRight: 8, color: '#374151' }} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, email, role or access" style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 14 }} />
        </div>
        {accounts.length > 0 && (
          <div role="group" aria-label="Filter by role" style={{ display: 'inline-flex', gap: 2, padding: 3, background: '#F3F4F6', borderRadius: 9999, flexWrap: 'wrap' }}>
            {[['all', 'All', accounts.length],
              ...sortedRoles(Object.keys(roleCounts)).map((r) => [r, r, roleCounts[r]]),
              ...(multiCount ? [['multi', 'Several roles', multiCount]] : [])].map(([key, text, n]) => (
              <button key={key} type="button" onClick={() => setRoleFilter(key)} aria-pressed={roleFilter === key}
                style={{ height: 32, padding: '0 12px', borderRadius: 9999, border: 'none', fontFamily: 'inherit', fontSize: 13, fontWeight: roleFilter === key ? 600 : 500, cursor: 'pointer',
                  background: roleFilter === key ? '#FFFFFF' : 'transparent', color: roleFilter === key ? '#111827' : '#6B7280',
                  boxShadow: roleFilter === key ? '0 1px 2px rgba(0,0,0,0.08)' : 'none' }}>
                {text} <span style={{ color: '#9CA3AF', fontWeight: 500 }}>{n}</span>
              </button>
            ))}
          </div>
        )}
        {loading ? <Bone w={96} h={12} /> : <ShowingCount count={visible.length} noun="accounts" singular="account" />}
      </div>

      {loadError && <div style={{ color: '#B91C1C', fontSize: 14, marginBottom: 12 }}>{loadError}</div>}

      {/* The real header stays while the accounts load; skeleton rows stand in for the body. */}
      {(
        <div className={`${tableStyles['table-container']} ${dt.card}`} style={{ overflowY: 'auto' }}
          role={loading ? 'status' : undefined} aria-live={loading ? 'polite' : undefined} aria-label={loading ? 'Loading accounts…' : undefined}>
          <table ref={fit} className={dt.table}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
              <tr>
                <th className={dt.cMain}>NAME</th>
                <th className={dt.cHead}>ROLES</th>
                <th className={dt.cShort}>STATUS</th>
                <th className={dt.cAccess} style={{ overflow: 'visible' }}>ACCESS<AccessLegend /></th>
                <th className={dt.cActions} aria-label="Actions"></th>
              </tr>
            </thead>
            <tbody>
              {loading && <SkeletonRows rows={8} cols={['two', 'text', 'text', 'text', 'actions']} classes={[dt.cMain, dt.cHead, dt.cShort, dt.cAccess, dt.cActions]} />}
              {!loading && visible.map((a) => {
                // Not on your own row: your own password is changed from Settings.
                const self = user && Number(a.id) === Number(user.id);
                const action = self ? null : rowAction(a.access, deanMode);
                return (
                  <tr key={a.id}>
                    <td className={dt.cMain}><TwoLine primary={a.display_name} secondary={a.email} title={a.email} /></td>
                    <td className={dt.cHead}><RoleChips roles={a.roles} /></td>
                    <td className={dt.cShort}>{a.status}</td>
                    <td className={dt.cAccess}><AccessChip access={a.access} /></td>
                    <td className={dt.cActions}>
                      {action && (
                        <RowButton icon={action.kind === 'reset' ? <Key size={14} /> : <Send size={14} />} onClick={() => setConfirm({ account: a, kind: action.kind })}>
                          {action.label}
                        </RowButton>
                      )}
                    </td>
                  </tr>
                );
              })}
              {/* A failed load shows its error above, not "No accounts yet". */}
              {!loading && !(loadError && accounts.length === 0) && visible.length === 0 && (
                <EmptyTable colSpan={5}>{query || roleFilter !== 'all' ? 'No accounts match.' : (deanMode ? 'No accounts yet. One is made when a person is added to your faculty list.' : 'No accounts yet. One is made when a person is first added.')}</EmptyTable>
              )}
            </tbody>
          </table>

        </div>
      )}

      <ConfirmModal
        open={!!confirm}
        title={confirmCopy ? confirmCopy.title : ''}
        message={confirmCopy ? confirmCopy.message : ''}
        confirmLabel={confirmCopy ? confirmCopy.label : 'Send'}
        busyLabel="Sending…"
        busy={busy}
        onConfirm={run}
        onCancel={() => { if (!busy) setConfirm(null); }}
      />
    </div>
  );
};

export default UserAccounts;
