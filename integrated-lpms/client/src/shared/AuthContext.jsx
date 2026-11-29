import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthAPI, setStoredToken } from './api.js';
import { normalizeRoleName } from './navConfig.js';

const AuthContext = createContext({
  user: null,
  role: null,
  roles: [],
  activeRole: null,
  isAuthenticated: false,
  loading: true,
  login: async () => {},
  logout: async () => {},
  switchRole: async () => {},
  refresh: async () => {},
});

// Everything a signed-in person leaves in this browser that the next person must not see.
// (Device preferences — department logos, the reference library settings, the spell-check
// dictionary, a panel's open state — are kept.)
const USER_LOCAL_KEYS = [
  'unc_lpms_token',            // the session token (shared/api.js)
  'user', 'userId',            // the submissions session snapshot (submissions/utils/session.js)
  'lpms.period_id',            // the chosen term (shared/period.jsx)
  'course_assignment.period_id', // the old course assignment term key
  'approval_comment_draft_v1', // an unsent review comment
  'approval_comments_v1',      // old cached review comments
  'lpms_syllabi_v2',           // cached learning plans
  'lpms_suggestions_v1',       // cached suggestions
];

function clearUserStorage() {
  for (const key of USER_LOCAL_KEYS) {
    try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
  }
  try { sessionStorage.clear(); } catch { /* storage unavailable */ }
}

// The one sign-out, for code outside React (the module session adapters).
let signOutHandler = null;
export function signOut() {
  return signOutHandler ? signOutHandler() : Promise.resolve();
}

function hydrateUser(raw) {
  if (!raw) return null;
  const rawRoles = Array.isArray(raw.roles) ? raw.roles : [raw.activeRole || raw.role].filter(Boolean);
  const roles = [...new Set(rawRoles.map((r) => normalizeRoleName(r)).filter(Boolean))];
  const activeRole = normalizeRoleName(raw.activeRole || raw.role) || roles[0] || null;
  const nameParts = String(raw.name || '').trim().split(/\s+/);
  const firstName = raw.firstName || nameParts[0] || '';
  const lastName = raw.lastName || (nameParts.length > 1 ? nameParts.slice(1).join(' ') : '');
  const displayName = raw.display_name || raw.name || `${firstName} ${lastName}`.trim() || raw.email || '';
  return {
    ...raw,
    id: raw.id || raw.user_id,
    user_id: raw.user_id || raw.id,
    name: raw.name || displayName,
    display_name: displayName,
    firstName,
    lastName,
    roles,
    activeRole,
    role: activeRole,
  };
}

function toSubmissionsRoleKey(role) {
  const s = String(role || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'vpaa' || s.includes('vp for academic') || s.includes('ovpaa')) return 'vpaa';
  if (s.includes('dean')) return 'dean';
  if (s.includes('program head') || s === 'program-head' || s === 'program_head') return 'program-head';
  if (s.includes('librar')) return 'director-of-libraries';
  if (s.includes('consultant')) return 'industry-consultant';
  if (s.includes('super')) return 'superuser';
  if (s.includes('instructor') || s.includes('faculty')) return 'instructor';
  return s.replace(/[\s_]+/g, '-');
}

function syncSubmissionsSession(hydrated) {
  try {
    if (!hydrated) {
      localStorage.removeItem('user');
      localStorage.removeItem('userId');
    } else {
      const role = toSubmissionsRoleKey(hydrated.activeRole || hydrated.role);
      const roles = [...new Set((hydrated.roles || [hydrated.activeRole]).map(toSubmissionsRoleKey).filter(Boolean))];
      const snap = {
        id: hydrated.id || hydrated.user_id || 0,
        name: hydrated.name || hydrated.display_name || hydrated.email || '',
        email: hydrated.email || '',
        role: role || roles[0] || '',
        roles: roles.length ? roles : (role ? [role] : []),
        roleLabel: hydrated.activeRole || hydrated.role || '',
        mustChangePassword: Boolean(hydrated.mustChangePassword || hydrated.must_change_password),
      };
      localStorage.setItem('user', JSON.stringify(snap));
      localStorage.setItem('userId', String(snap.id || 0));
    }
    window.dispatchEvent(new Event('lpsm-session-change'));
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  // Bumped by every sign-out: a session reply that started before it is ignored, so a
  // request still in flight can never bring the old session back.
  const sessionEpoch = useRef(0);

  const refresh = useCallback(async () => {
    const epoch = sessionEpoch.current;
    try {
      const res = await AuthAPI.me();
      if (epoch !== sessionEpoch.current) return;
      const hydrated = hydrateUser(res?.user || null);
      setUser(hydrated);
      syncSubmissionsSession(hydrated);
    } catch {
      if (epoch !== sessionEpoch.current) return;
      setUser(null);
      syncSubmissionsSession(null);
    } finally {
      if (epoch === sessionEpoch.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const signIn = useCallback((rawUser, token) => {
    if (token) setStoredToken(token);
    const hydrated = hydrateUser(rawUser || null);
    setUser(hydrated);
    syncSubmissionsSession(hydrated);
    if (hydrated) window.dispatchEvent(new Event('auth:signed-in'));
    return hydrated;
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await AuthAPI.login(email, password);
    if (res?.token) setStoredToken(res.token);
    const hydrated = hydrateUser(res?.user || null);
    setUser(hydrated);
    syncSubmissionsSession(hydrated);
    if (hydrated) window.dispatchEvent(new Event('auth:signed-in'));
    return hydrated;
  }, []);

  /**
   * THE sign-out (every button, dialog and module adapter ends here):
   *   1. POST /api/auth/logout;
   *   2. clear the client session even if that fails;
   *   3. clear the modules' session data (USER_LOCAL_KEYS, sessionStorage);
   *   4. go to /login with replace, so Back can't return to a signed-in page.
   * `redirectTo: null` stays on the current page (the set-password link page, which signs the
   * current person out so the link can be used).
   */
  const logout = useCallback(async ({ redirectTo = '/login' } = {}) => {
    sessionEpoch.current += 1;
    const epoch = sessionEpoch.current;
    try {
      await AuthAPI.logout();
    } catch {
      // clear the local session regardless
    }
    if (epoch !== sessionEpoch.current) return; // a newer sign-out already finished the job
    setStoredToken('');
    clearUserStorage();
    setUser(null);
    setLoading(false);
    syncSubmissionsSession(null);
    if (redirectTo) navigate(redirectTo, { replace: true });
  }, [navigate]);

  useEffect(() => {
    signOutHandler = logout;
    return () => { if (signOutHandler === logout) signOutHandler = null; };
  }, [logout]);

  const switchRole = useCallback(async (nextRole) => {
    const epoch = sessionEpoch.current;
    const res = await AuthAPI.switchRole(nextRole);
    if (epoch !== sessionEpoch.current) return null; // signed out meanwhile
    if (res?.token) setStoredToken(res.token);
    const hydrated = hydrateUser(res?.user || null);
    setUser(hydrated);
    syncSubmissionsSession(hydrated);
    return hydrated;
  }, []);

  const value = useMemo(
    () => ({
      user,
      role: user?.activeRole || null,
      roles: user?.roles || [],
      activeRole: user?.activeRole || null,
      isAuthenticated: Boolean(user),
      loading,
      login,
      signIn,
      logout,
      switchRole,
      setActiveRole: switchRole,
      refresh,
    }),
    [user, loading, login, signIn, logout, switchRole, refresh]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

// M2 Composition backward-compatible aliases
export const CurrentUserProvider = AuthProvider;
export const useCurrentUser = useAuth;
