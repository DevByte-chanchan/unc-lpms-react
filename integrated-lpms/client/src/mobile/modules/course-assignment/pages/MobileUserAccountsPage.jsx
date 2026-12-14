import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Key, RefreshCw, Search, Send, Users, X } from 'lucide-react';
import { ScopedPeriodProvider } from '../../../../modules/course-assignment/services/period.jsx';
import { UserAccountsAPI } from '../../../../modules/course-assignment/services/api.js';
import { useAuth } from '../../../../shared/AuthContext.jsx';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import {
  MobileAccessChip,
  MobileAccessLegendButton,
  accessAction,
  accessLabel,
} from '../components/MobileAccessChip.jsx';
import styles from '../styles/CourseAssignmentMobile.module.css';

const ROLE_ORDER = [
  'Superuser',
  'VPAA',
  'Dean',
  'Program Head',
  'Instructor',
  'Director of Libraries',
  'Industry Consultant',
];
const ROLE_CHIP = {
  Superuser: { bg: '#FEE2E2', fg: '#991B1B', border: '#FECACA' },
  VPAA: { bg: '#FCE7F3', fg: '#9D174D', border: '#FBCFE8' },
  Dean: { bg: '#EDE9FE', fg: '#5B21B6', border: '#DDD6FE' },
  'Program Head': { bg: '#DBEAFE', fg: '#1E40AF', border: '#BFDBFE' },
  Instructor: { bg: '#F1F5F9', fg: '#334155', border: '#E2E8F0' },
  'Director of Libraries': { bg: '#ECFDF5', fg: '#065F46', border: '#A7F3D0' },
  'Industry Consultant': { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
};

const sortedRoles = (roles) =>
  [...(roles || [])].sort((a, b) => {
    const ia = ROLE_ORDER.indexOf(a);
    const ib = ROLE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });

// Exact desktop UserAccounts.jsx rowAction logic:
// - sent / expired / failed -> Send new temporary password (Superuser & Dean)
// - active -> Send password reset (Dean only)
function resolveAccountAction(access, deanMode) {
  const action = accessAction(access, { canCreate: false });
  if (action) return action;
  if (deanMode && access && access.status === 'active') {
    return { kind: 'reset', label: 'Send password reset' };
  }
  return null;
}

function MobileUserAccountsContent() {
  const { user, activeRole } = useAuth();
  const deanMode = activeRole === 'Dean';

  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [notice, setNotice] = useState(null); // { tone: 'success'|'error', text }
  const [pendingAction, setPendingAction] = useState(null); // { account, kind: 'resend'|'reset' }
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const list = deanMode ? await UserAccountsAPI.listMine() : await UserAccountsAPI.list();
        setAccounts(Array.isArray(list) ? list : []);
      } catch (err) {
        setError(err?.message || 'Could not load user accounts.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [deanMode]
  );

  useEffect(() => {
    load();
  }, [load]);

  const roleCounts = useMemo(() => {
    const counts = {};
    let multi = 0;
    for (const a of accounts) {
      const r = a.roles || [];
      if (r.length > 1) multi += 1;
      for (const name of r) counts[name] = (counts[name] || 0) + 1;
    }
    return { counts, multi };
  }, [accounts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return accounts.filter((a) => {
      const roles = a.roles || [];
      if (roleFilter === 'multi' && roles.length <= 1) return false;
      if (roleFilter !== 'all' && roleFilter !== 'multi' && !roles.includes(roleFilter)) return false;
      if (!q) return true;
      return (
        String(a.display_name || '').toLowerCase().includes(q) ||
        String(a.email || '').toLowerCase().includes(q) ||
        roles.some((r) => String(r).toLowerCase().includes(q)) ||
        accessLabel(a.access).toLowerCase().includes(q)
      );
    });
  }, [accounts, query, roleFilter]);

  const handleConfirmAction = async () => {
    if (!pendingAction || busy) return;
    const { account, kind } = pendingAction;
    const isReset = kind === 'reset';
    setBusy(true);
    setNotice(null);
    try {
      const res = deanMode
        ? isReset
          ? await UserAccountsAPI.reset(account.id)
          : await UserAccountsAPI.resend(account.id)
        : await UserAccountsAPI.sendTempPassword(account.id);
      const msg =
        res?.message ||
        (isReset
          ? `Password reset link sent to ${account.email}.`
          : `New temporary password sent to ${account.email}.`);
      setNotice({ tone: 'success', text: msg });
      mobileToast(msg, 'success');
      setPendingAction(null);
      await load({ silent: true });
    } catch (err) {
      const errMsg =
        err?.message ||
        (isReset ? 'Could not send a password reset link.' : 'Could not send a new temporary password.');
      setNotice({ tone: 'error', text: errMsg });
      mobileToast(errMsg, 'warning');
      setPendingAction(null);
    } finally {
      setBusy(false);
    }
  };

  const subtitle = deanMode
    ? "Accounts in your faculty list. Send a new temporary password before first sign-in, or a password reset after."
    : 'Every LPMS account and its access status across departments, faculty, programs, and consultants.';

  return (
    <MobileShell title="User Accounts" topBarTitle="User Accounts" subtitle={subtitle}>
      <div className={styles.pageStack}>
        {notice && (
          <MobileAlert tone={notice.tone === 'error' ? 'error' : 'success'}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  cursor: 'pointer',
                  padding: 4,
                  margin: '-4px -4px -4px 0',
                  display: 'inline-flex',
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </MobileAlert>
        )}

        {/* Search + Refresh + Role Filter Rail */}
        <section className={`${styles.sectionBlock} ${styles.controlsCard}`} aria-label="Search and filters">
          <div className={styles.searchRow}>
            <div className={styles.searchWrap}>
              <span className={styles.searchIcon} aria-hidden="true">
                <Search size={17} />
              </span>
              <input
                type="search"
                className={styles.searchInput}
                placeholder="Search name, email, role, or access…"
                aria-label="Search user accounts"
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
            <button
              type="button"
              className={styles.iconTouchBtn}
              onClick={() => load({ silent: true })}
              disabled={loading || refreshing}
              aria-label="Refresh user accounts"
              title="Refresh"
            >
              <RefreshCw
                size={18}
                aria-hidden="true"
                style={refreshing ? { opacity: 0.5 } : undefined}
              />
            </button>
          </div>

          <div className={styles.pillRail} role="group" aria-label="Filter by role">
            <button
              type="button"
              className={`${styles.filterPill} ${roleFilter === 'all' ? styles.filterPillActive : ''}`}
              aria-pressed={roleFilter === 'all'}
              onClick={() => setRoleFilter('all')}
            >
              <span>All</span>
              <span className={styles.pillCount}>{accounts.length}</span>
            </button>

            {sortedRoles(Object.keys(roleCounts.counts)).map((r) => (
              <button
                key={r}
                type="button"
                className={`${styles.filterPill} ${roleFilter === r ? styles.filterPillActive : ''}`}
                aria-pressed={roleFilter === r}
                onClick={() => setRoleFilter(r)}
              >
                <span>{r}</span>
                <span className={styles.pillCount}>{roleCounts.counts[r]}</span>
              </button>
            ))}

            {roleCounts.multi > 0 && (
              <button
                type="button"
                className={`${styles.filterPill} ${roleFilter === 'multi' ? styles.filterPillActive : ''}`}
                aria-pressed={roleFilter === 'multi'}
                onClick={() => setRoleFilter('multi')}
              >
                <span>Several roles</span>
                <span className={styles.pillCount}>{roleCounts.multi}</span>
              </button>
            )}
          </div>
        </section>

        {/* Count + Access Legend Sheet Trigger */}
        <div className={styles.metaRow}>
          <span className={styles.metaCount}>
            {loading
              ? 'Loading accounts…'
              : `Showing ${filtered.length} of ${accounts.length} ${
                  accounts.length === 1 ? 'account' : 'accounts'
                }`}
          </span>
          <MobileAccessLegendButton />
        </div>

        {/* List / Loading / Error / Empty */}
        {loading && <MCardSkeleton count={4} />}

        {!loading && error && (
          <div className={styles.stateCard} role="alert">
            <div className={`${styles.stateIcon} ${styles.stateIconError}`}>
              <Users size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>Couldn&apos;t load user accounts</h2>
            <p className={styles.stateText}>{error}</p>
            <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={() => load()}>
              Try again
            </button>
          </div>
        )}

        {!loading && !error && filtered.length === 0 && (
          <div className={styles.stateCard} role="status">
            <div className={styles.stateIcon}>
              <Users size={24} aria-hidden="true" />
            </div>
            <h2 className={styles.stateTitle}>
              {accounts.length === 0
                ? deanMode
                  ? 'No faculty accounts yet'
                  : 'No user accounts yet'
                : 'No matching accounts'}
            </h2>
            <p className={styles.stateText}>
              {accounts.length === 0
                ? 'Accounts are automatically created when personnel are added from the Department, Faculty, Program, or Consultant lists.'
                : 'Try clearing your search term or switching the role filter.'}
            </p>
            {(query || roleFilter !== 'all') && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                onClick={() => {
                  setQuery('');
                  setRoleFilter('all');
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className={styles.cardGrid}>
            {filtered.map((a) => {
              const isSelf = Boolean(user && Number(a.id) === Number(user.id));
              const action = isSelf ? null : resolveAccountAction(a.access, deanMode);
              const roles = sortedRoles(a.roles);
              const active = a.is_active !== false;

              return (
                <article key={a.id} className={styles.entityCard}>
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.cardTitle}>
                        {a.display_name || '—'}
                        {isSelf && (
                          <span
                            style={{
                              marginLeft: 6,
                              fontSize: 12,
                              fontWeight: 600,
                              color: '#6B7280',
                            }}
                          >
                            (You)
                          </span>
                        )}
                      </h2>
                      <p className={styles.cardSub}>{a.email || 'No email'}</p>
                    </div>
                    <span
                      className={styles.statusPill}
                      style={
                        active
                          ? { background: '#ECFDF5', color: '#047857' }
                          : { background: '#FEE2E2', color: '#B91C1C' }
                      }
                    >
                      {active ? 'Active' : 'Disabled'}
                    </span>
                  </div>

                  {/* Roles + Access Badges */}
                  <div className={styles.chipRow}>
                    {roles.length === 0 ? (
                      <span
                        className={styles.statusPill}
                        style={{ background: '#F3F4F6', color: '#6B7280' }}
                      >
                        No role
                      </span>
                    ) : (
                      roles.map((r) => {
                        const c = ROLE_CHIP[r] || { bg: '#F3F4F6', fg: '#374151', border: '#E5E7EB' };
                        return (
                          <span
                            key={r}
                            className={styles.statusPill}
                            style={{
                              background: c.bg,
                              color: c.fg,
                              border: `1px solid ${c.border}`,
                            }}
                          >
                            {r}
                          </span>
                        );
                      })
                    )}
                    <MobileAccessChip access={a.access} />
                  </div>

                  {a.access?.detail && (
                    <div style={{ fontSize: 13, color: '#6B7280', lineHeight: 1.4 }}>
                      {a.access.detail}
                    </div>
                  )}

                  {action && (
                    <div className={styles.cardFooter}>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`}
                        onClick={() => setPendingAction({ account: a, kind: action.kind })}
                      >
                        {action.kind === 'reset' ? (
                          <>
                            <Key size={15} aria-hidden="true" />
                            <span>{action.label}</span>
                          </>
                        ) : (
                          <>
                            <Send size={15} aria-hidden="true" />
                            <span>{action.label}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Confirm Password / Reset Email Sheet */}
      <MobileConfirmSheet
        open={Boolean(pendingAction)}
        title={
          pendingAction?.kind === 'reset'
            ? 'Send password reset?'
            : 'Send new temporary password?'
        }
        confirmLabel={pendingAction?.kind === 'reset' ? 'Send reset link' : 'Send temporary password'}
        busyLabel="Sending…"
        busy={busy}
        onConfirm={handleConfirmAction}
        onCancel={() => {
          if (!busy) setPendingAction(null);
        }}
      >
        {pendingAction && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#374151' }}>
            {pendingAction.kind === 'reset' ? (
              <>
                Email a password-reset link to <strong>{pendingAction.account.email}</strong>? The link
                works for 1 hour and lets <strong>{pendingAction.account.display_name}</strong> choose a
                new password.
              </>
            ) : (
              <>
                Email a new temporary password to <strong>{pendingAction.account.email}</strong>? Any
                earlier temporary password stops working.{' '}
                <strong>{pendingAction.account.display_name}</strong> will be asked to choose their own
                password on sign-in.
              </>
            )}
          </p>
        )}
      </MobileConfirmSheet>
    </MobileShell>
  );
}

export default function MobileUserAccountsPage() {
  return (
    <ScopedPeriodProvider>
      <MobileUserAccountsContent />
    </ScopedPeriodProvider>
  );
}
