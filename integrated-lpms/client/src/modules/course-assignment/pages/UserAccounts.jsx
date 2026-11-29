/**
 * User Accounts — VPAA (/vpaa/user-accounts).
 *
 * Every LPMS account with its plain Access state (the same labels as the
 * Faculty, Departments, Programs and Industry Consultants lists) and one row
 * action, while the person hasn't signed in yet:
 *   - Send new temporary password — emails a fresh one (the old one stops
 *     working), at most 5 per person per hour.
 *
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
import dt, { TwoLine, RowButton, EmptyTable, ShowingCount } from '../../../shared/table/DataTable.jsx';
import { Send } from 'react-feather';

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

const UserAccounts = () => {
  const [accounts, setAccounts] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState(null);
  const [query, setQuery] = React.useState('');
  const [roleFilter, setRoleFilter] = React.useState('all');
  const [confirm, setConfirm] = React.useState(null); // { account } for Send new temporary password
  const [busy, setBusy] = React.useState(false);
  const [banner, setBanner] = React.useState(null);   // { tone: 'ok'|'bad', text }

  const refresh = React.useCallback(async () => {
    setLoadError(null);
    try {
      const list = await UserAccountsAPI.list();
      setAccounts(Array.isArray(list) ? list : []);
    } catch (err) {
      setLoadError(err.message || 'Could not load the accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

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
      const r = await UserAccountsAPI.sendTempPassword(confirm.account.id);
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

  const confirmCopy = confirm && {
    title: 'Send a new temporary password?',
    message: 'Email ' + confirm.account.display_name + ' (' + confirm.account.email + ') a new temporary password. The one sent earlier stops working. They will be asked to change it when they sign in; it expires in 7 days.',
    label: 'Send new temporary password',
  };

  return (
    <div style={{ padding: 20, background: '#FFFFFF', height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0 }}>User Accounts</h2>
          <div style={{ fontSize: 13, color: '#6B7280', marginTop: 4 }}>
            Every LPMS account and whether the person has signed in yet.
          </div>
        </div>
        <button type="button" onClick={() => { setLoading(true); refresh(); }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 40, padding: '0 16px', background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 20, color: '#374151', fontFamily: 'inherit', fontSize: 14, cursor: 'pointer' }}>
          <RefreshCw size={16} /> Refresh
        </button>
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
        <ShowingCount count={visible.length} noun="accounts" singular="account" />
      </div>

      {loadError && <div style={{ color: '#B91C1C', fontSize: 14, marginBottom: 12 }}>{loadError}</div>}

      {loading ? (
        <div style={{ color: '#6B7280', fontSize: 14 }}>Loading accounts…</div>
      ) : (
        <div className={`${tableStyles['table-container']} ${dt.card}`} style={{ flex: '0 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', overflowX: 'auto', overflowY: 'auto' }}>
          <table className={dt.table}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
              <tr>
                <th width={320}>NAME</th>
                <th width={230}>ROLES</th>
                <th width={100}>STATUS</th>
                <th width={300} style={{ overflow: 'visible' }}>ACCESS<AccessLegend /></th>
                <th className={tableStyles.fill} style={{ flex: '1 0 240px', minWidth: 240 }}></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((a) => {
                const action = accessAction(a.access, { canCreate: false });
                return (
                  <tr key={a.id}>
                    <td width={320}><TwoLine primary={a.display_name} secondary={a.email} title={a.email} /></td>
                    <td width={230}><RoleChips roles={a.roles} /></td>
                    <td width={100}>{a.status}</td>
                    <td width={300}><AccessChip access={a.access} /></td>
                    <td className={tableStyles.fill} style={{ flex: '1 0 240px', minWidth: 240, overflow: 'visible', paddingRight: 12, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {action && (
                        <RowButton icon={<Send size={14} />} onClick={() => setConfirm({ account: a })}>
                          {action.label}
                        </RowButton>
                      )}
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <EmptyTable colSpan={5}>{query || roleFilter !== 'all' ? 'No accounts match.' : 'No accounts yet. One is made when a person is first added.'}</EmptyTable>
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
