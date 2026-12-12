import { AuthAPI } from '../api.js';

const CACHE_TTL_MS = 60 * 1000;
let cachedResult = null;
let cachedAt = 0;
let inflightPromise = null;

export function getCachedDemoConfig() {
  if (cachedResult && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedResult;
  }
  return null;
}

export function clearDemoConfigCache() {
  cachedResult = null;
  cachedAt = 0;
}

/**
 * Fetches /api/auth/demo-accounts once (shared between Login UAT flow & DevResetShortcut).
 * Returns { demoMode, canDevReset, accounts, error }.
 */
export function fetchDemoConfig({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedResult && now - cachedAt < CACHE_TTL_MS) {
    return Promise.resolve(cachedResult);
  }
  if (!force && inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = AuthAPI.demoAccounts()
    .then((res) => {
      const accounts = Array.isArray(res?.accounts) ? res.accounts : [];
      const demoMode = typeof res?.demoMode === 'boolean' ? res.demoMode : accounts.length > 0;
      const canDevReset = typeof res?.canDevReset === 'boolean' ? res.canDevReset : demoMode;
      cachedResult = { demoMode, canDevReset, accounts, error: false };
      cachedAt = Date.now();
      return cachedResult;
    })
    .catch(() => {
      // Do not cache transient network failures (e.g. cold-start retry)
      return { demoMode: false, canDevReset: false, accounts: [], error: true };
    })
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

const ROLE_ORDER = [
  'Instructor',
  'Program Head',
  'Dean',
  'Director of Libraries',
  'Industry Consultant',
  'VPAA',
  'Superuser',
];

function getPrimaryRoleLabel(acc) {
  const roles = Array.isArray(acc?.roles) && acc.roles.length > 0
    ? acc.roles
    : [acc?.role].filter(Boolean);
  // Dual-role accounts (e.g. Program Head + Instructor, Dean + Instructor):
  // Display only the first/primary role (not "/ Instructor"); after auto sign-in,
  // the app's existing role-selection screen will still ask the user which role to open.
  const primary = roles.find((r) => r && r !== 'Instructor') || roles[0] || '';
  return String(primary).trim();
}

/**
 * Builds role-only UAT selection tiles from demo accounts:
 * - Dual roles (Program Head/Instructor, Dean/Instructor) show only the primary role
 * - Multiple Instructor accounts keep only Rafael Mendoza
 * - Exposes only the role label for display (never user names)
 */
export function buildUatRoleOptions(accounts = []) {
  const byRole = new Map();

  for (const acc of accounts) {
    if (!acc || !acc.email) continue;
    const label = getPrimaryRoleLabel(acc);
    if (!label) continue;

    const emailLower = String(acc.email).toLowerCase();
    if (label === 'Instructor') {
      // Prefer Rafael Mendoza exclusively for the single Instructor option
      if (!byRole.has(label) || emailLower.includes('rafael.mendoza')) {
        byRole.set(label, { id: label, label, account: acc });
      }
      continue;
    }

    if (!byRole.has(label)) {
      byRole.set(label, { id: label, label, account: acc });
    }
  }

  return [...byRole.values()].sort((a, b) => {
    const ia = ROLE_ORDER.indexOf(a.label);
    const ib = ROLE_ORDER.indexOf(b.label);
    if (ia === -1 && ib === -1) return a.label.localeCompare(b.label);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}
