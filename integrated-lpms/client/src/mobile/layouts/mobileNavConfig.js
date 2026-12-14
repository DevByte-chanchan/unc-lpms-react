import {
  Award,
  Book,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  Clipboard,
  FileText,
  Folder,
  Layers,
  LayoutGrid,
  ListChecks,
  Table2,
  UserCheck,
  Users,
} from 'lucide-react';
import { SIDEBAR_ITEMS } from '../../shared/navConfig.js';

export const MOBILE_NAV_ICONS = {
  award: Award,
  book: Book,
  bookOpen: BookOpen,
  briefcase: Briefcase,
  building: Building2,
  calendar: Calendar,
  clipboard: Clipboard,
  fileText: FileText,
  folder: Folder,
  grid: LayoutGrid,
  layers: Layers,
  listChecks: ListChecks,
  table: Table2,
  userCheck: UserCheck,
  users: Users,
};

const SHORT_LABELS = {
  '/vpaa/academic-terms': 'Terms',
  '/vpaa/departments': 'Depts',
  '/vpaa/university-vmgo': 'VMGO',
  '/vpaa/approved-plans': 'Plans',
  '/vpaa/approved-tos': 'TOS',

  '/dean/faculty': 'Faculty',
  '/dean/programs': 'Programs',
  '/dean/vision-mission': 'VMGO',
  '/dean/learning-plans': 'Plans',
  '/dean/tos': 'TOS',
  '/dean/faculty-compliance': 'Compliance',
  '/dean/user-accounts': 'Accounts',

  '/program-head/course-offerings': 'Offerings',
  '/program-head/program-documents': 'Docs',
  '/program-head/course-assignments': 'Assign',
  '/program-head/industry-consultants': 'Consultants',
  '/program-head/faculty-compliance': 'Compliance',
  '/program-head/learning-plans': 'Plans',
  '/program-head/tos': 'TOS',

  '/library/references': 'References',
  '/library/learning-plans': 'Plans',

  '/instructor/dashboard': 'Dashboard',
  '/instructor/assigned-courses': 'Plans',
  '/instructor/assigned-tos': 'TOS',

  '/consultant/learning-plans': 'Plans',
  '/admin/user-accounts': 'Accounts',
};

// Primary bottom-bar paths for roles that exceed 5 destinations (remaining destinations live in Drawer via "More")
const PRIMARY_BOTTOM_PATHS = {
  Dean: ['/dean/faculty', '/dean/programs', '/dean/learning-plans', '/dean/tos'],
  'Program Head': [
    '/program-head/course-offerings',
    '/program-head/course-assignments',
    '/program-head/learning-plans',
    '/program-head/tos',
  ],
};

export function isNavItemActive(item, pathname) {
  const paths = item.matchPaths || [item.path];
  return paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function getRoleNavItems(activeRole) {
  const raw = SIDEBAR_ITEMS[activeRole] || [];
  return raw.map((item) => ({
    ...item,
    shortLabel: SHORT_LABELS[item.path] || item.label,
    Icon: MOBILE_NAV_ICONS[item.icon] || FileText,
  }));
}

/**
 * Splits a role's destinations into bottom-bar tabs (up to 4 + More, or up to 5 direct tabs).
 * Roles with <= 1 destination omit the bottom bar to maximize screen real estate.
 */
export function getBottomNavConfig(activeRole) {
  const allItems = getRoleNavItems(activeRole);
  if (allItems.length <= 1) {
    return { showBottomNav: false, primaryItems: [], hasMore: false, overflowItems: [] };
  }

  const preferredPaths = PRIMARY_BOTTOM_PATHS[activeRole];
  if (preferredPaths && allItems.length > 5) {
    const preferredSet = new Set(preferredPaths);
    const primaryItems = preferredPaths
      .map((path) => allItems.find((item) => item.path === path))
      .filter(Boolean);
    const overflowItems = allItems.filter((item) => !preferredSet.has(item.path));
    return {
      showBottomNav: true,
      primaryItems,
      hasMore: overflowItems.length > 0,
      overflowItems,
    };
  }

  return {
    showBottomNav: true,
    primaryItems: allItems.slice(0, 5),
    hasMore: allItems.length > 5,
    overflowItems: allItems.slice(5),
  };
}

export function resolvePageTitle(activeRole, pathname, explicitTitle) {
  if (explicitTitle) return explicitTitle;
  if (pathname === '/profile') return 'My Profile';
  const items = getRoleNavItems(activeRole);
  const match = items.find((item) => isNavItemActive(item, pathname));
  return match ? match.label : 'UNC-LPMS';
}
