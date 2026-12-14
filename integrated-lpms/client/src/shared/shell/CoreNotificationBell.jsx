import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  BellRing,
  BookOpen,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  GitBranch,
  Hourglass,
  ListTodo,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../AuthContext.jsx';
import { fetchJson } from '../api.js';
import { deptColor, tint } from '../deptColors.js';
import { resolveDeptLogo } from '../../modules/course-assignment/services/deptLogos.js';
import { Bone, Loading } from '../../modules/course-assignment/components/LoadingSkeleton.jsx';
import headerStyles from './CoreHeader.module.sass';
import styles from './NotificationPanel.module.sass';

const POLL_MS = 45000;
// The department filter's value for notices with no department.
const OTHER = 'other';

/** The department chip under a VPAA notification's title: logo (or initials) + code, full name on hover. */
const DeptChip = ({ department }) => {
  const code = String(department.code || '').toUpperCase();
  const logo = resolveDeptLogo(code);
  const color = deptColor(code);
  return (
    <span className={styles.deptChip} title={department.name || code}>
      {logo ? (
        <img className={styles.deptLogo} src={logo} alt="" aria-hidden="true" />
      ) : (
        <span className={styles.deptLogo} aria-hidden="true" style={{ background: tint(color, 0.8), color }}>
          {code.slice(0, 1)}
        </span>
      )}
      {code}
    </span>
  );
};

/** Rows in the size of notifications, while the list loads (VPAA). */
const ListSkeleton = () => (
  <Loading label="Loading notifications">
    {[0, 1, 2].map((i) => (
      <div key={i} className={styles.skeletonItem} aria-hidden="true">
        <Bone w={32} h={32} style={{ borderRadius: 8 }} />
        <span className={styles.body}>
          <Bone w="70%" h={13} />
          <Bone w={56} h={12} />
          <Bone w="90%" h={11} />
        </span>
      </div>
    ))}
  </Loading>
);

const KIND = {
  course_assigned: { tag: 'Assigned', tone: 'blue', title: 'New Assignment', Icon: UserPlus },
  assignment: { tag: 'Assigned', tone: 'blue', title: 'New Assignment', Icon: UserPlus },
  course_unassigned: { tag: 'Unassigned', tone: 'grey', title: 'Assignment Removed', Icon: UserMinus },
  plan_submitted: { tag: 'Submitted', tone: 'blue', title: 'Plan Submitted', Icon: Send },
  submitted: { tag: 'Submitted', tone: 'blue', title: 'Plan Submitted', Icon: Send },
  plan_returned: { tag: 'Returned', tone: 'red', title: 'Plan Returned', Icon: RotateCcw },
  returned: { tag: 'Returned', tone: 'red', title: 'Plan Returned', Icon: RotateCcw },
  dean_returned: { tag: 'Returned', tone: 'red', title: 'Dean Returned Plan', Icon: RotateCcw },
  plan_ready_for_dean: { tag: 'Endorsed', tone: 'teal', title: 'Ready for the Dean', Icon: ShieldCheck },
  dean_review: { tag: 'Endorsed', tone: 'teal', title: 'Ready for the Dean', Icon: ShieldCheck },
  endorsed: { tag: 'Endorsed', tone: 'teal', title: 'Plan Endorsed', Icon: ShieldCheck },
  plan_approved: { tag: 'Approved', tone: 'green', title: 'Learning Plan Approved', Icon: CircleCheck },
  approved: { tag: 'Approved', tone: 'green', title: 'Learning Plan Approved', Icon: CircleCheck },
  comment_added: { tag: 'Comment', tone: 'violet', title: 'New Comment', Icon: MessageSquare },
  comment: { tag: 'Comment', tone: 'violet', title: 'New Comment', Icon: MessageSquare },
  suggestion: { tag: 'Suggestion', tone: 'amber', title: 'Future Suggestion', Icon: MessageSquare },
  comment_resolved: { tag: 'Resolved', tone: 'green', title: 'Comments Resolved', Icon: CheckCheck },
  revision_started: { tag: 'Revision', tone: 'blue', title: 'Revision Started', Icon: GitBranch },
  poke: { tag: 'Reminder', tone: 'amber', title: 'Reminder', Icon: BellRing },
  reminder: { tag: 'Reminder', tone: 'amber', title: 'Reminder', Icon: BellRing },
  missing_digest: { tag: 'Reminder', tone: 'amber', title: 'Plans Not Submitted', Icon: ListTodo },
  overdue_escalation: { tag: 'Overdue', tone: 'red', title: 'Plans Overdue', Icon: ListTodo },
  approval_waiting: { tag: 'Waiting', tone: 'amber', title: 'Waiting for Your Review', Icon: Hourglass },
  returned_waiting: { tag: 'Waiting', tone: 'amber', title: 'Returned Plan Waiting', Icon: Hourglass },
  reference_health: { tag: 'Library', tone: 'teal', title: 'Reference Check', Icon: BookOpen },
  reference_flags: { tag: 'Library', tone: 'teal', title: 'References Flagged', Icon: BookOpen },
  reference_unavailable: { tag: 'Library', tone: 'teal', title: 'Reference Unavailable', Icon: BookOpen },
  title_request: { tag: 'Library', tone: 'teal', title: 'Title Requested', Icon: BookOpen },
  title_request_answered: { tag: 'Library', tone: 'teal', title: 'Title Request Answered', Icon: BookOpen },
};

const timeAgo = (iso) => {
  if (!iso) return '';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const describe = (item) => {
  const kind = KIND[item.type] || { tag: 'Update', tone: 'grey', title: item.title || 'Update', Icon: Bell };
  const rawMsg = String(item.message || '');
  const [code, ...rest] = rawMsg.split(' — ');
  const hasCode = rest.length > 0 && /^[A-Za-z0-9 ._-]{2,30}$/.test(code);
  const text = hasCode ? rest.join(' — ') : rawMsg;
  const sentence = text
    ? text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.')
    : '';
  return {
    ...kind,
    heading: item.title || (hasCode ? `${kind.title}: ${code}` : kind.title),
    sentence,
  };
};

const isTosNotification = (item) =>
  /\/(?:instructor|program-head|dean)\/tos(?:\/|$|\?)|\/vpaa\/approved-tos/i.test(String(item?.link_url || '')) ||
  /\bTOS\b|\bTable of Specifications\b/i.test(`${item?.title || ''} ${item?.message || ''}`);

const targetForNotification = (role, item) => {
  // VPAA, an older "Approved TOS" link without its department: open that department's view.
  if (role === 'VPAA' && item.department?.code && /^\/vpaa\/approved-tos\/?$/i.test(String(item.link_url || ''))) {
    return `/vpaa/approved-tos?dept=${encodeURIComponent(item.department.code)}`;
  }
  if (item.link_url && String(item.link_url).startsWith('/')) return item.link_url;
  const pcId = item.pc_offering_id || item.entity_id;
  if (isTosNotification(item)) {
    const periodMatch = /\b(Finals?|Midterm)\b/i.exec(`${item.title || ''} ${item.message || ''}`);
    const period = periodMatch && /final/i.test(periodMatch[1]) ? 'Finals' : 'Midterm';
    if (role === 'VPAA') return item.department?.code ? `/vpaa/approved-tos?dept=${encodeURIComponent(item.department.code)}` : '/vpaa/approved-tos';
    if (pcId) {
      if (role === 'Instructor') return `/instructor/tos/${pcId}?period=${period}`;
      if (role === 'Program Head') return `/program-head/tos/${pcId}?period=${period}`;
      if (role === 'Dean') return `/dean/tos/${pcId}?period=${period}`;
    }
    return role === 'Instructor' ? '/instructor/assigned-tos' : (role === 'Dean' ? '/dean/tos' : '/program-head/tos');
  }
  if (/reference|title_request/.test(item.type || '')) {
    return role === 'Director of Libraries' ? '/library/references' : null;
  }
  if (pcId && /plan_|comment|revision_|approval_|return|submit|approv|dean_review|poke|reminder/.test(item.type || '')) {
    if (role === 'Instructor') {
      const statusParam = /return/.test(item.type || '') ? 'returned' : (/approv/.test(item.type || '') ? 'approved' : 'draft');
      return `/courses/${pcId}/1/${statusParam}`;
    }
    return `/submissions/review/${pcId}`;
  }
  if (item.type === 'missing_digest' || item.type === 'overdue_escalation') {
    if (role === 'Program Head') return '/program-head/learning-plans';
    if (role === 'Dean') return '/dean/learning-plans';
  }
  return null;
};

const linkLabel = (target) =>
  /^\/topics\/form\//i.test(target)
    ? 'View Comment'
    : /\/vpaa\/approved-tos/i.test(target)
      ? 'View Approved TOS'
      : /\/(?:instructor|program-head|dean)\/tos(?:\/|$|\?)/i.test(target)
        ? 'View TOS'
        : /reference/i.test(target)
          ? 'View References'
          : /\/(courses|submissions\/review)\//.test(target)
            ? 'View Learning Plan'
            : 'Open';

const CoreNotificationBell = () => {
  const navigate = useNavigate();
  const { activeRole } = useAuth();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [items, setItems] = useState([]);
  const [failed, setFailed] = useState(false);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const trigger = useRef(null);
  const panel = useRef(null);
  // VPAA only: notices come from every department, so they are labelled and can be filtered.
  const isVpaa = activeRole === 'VPAA';
  const [dept, setDept] = useState(''); // '' = all departments; a code; or OTHER
  const [deptCounts, setDeptCounts] = useState(null); // { departments, other } once loaded
  const [listLoading, setListLoading] = useState(false);
  const listSeq = useRef(0);

  const refreshCount = useCallback(async () => {
    try {
      const res = await fetchJson('/api/notifications/unread-count?only=notifications');
      setCount(Number(res?.count ?? res?.unreadCount ?? 0));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const refreshCounts = useCallback(async () => {
    if (!isVpaa) return;
    try {
      const res = await fetchJson('/api/notifications/departments');
      setDeptCounts({
        departments: Array.isArray(res?.departments) ? res.departments : [],
        other: res?.other || null,
      });
    } catch {
      setDeptCounts((c) => c || { departments: [], other: null });
    }
  }, [isVpaa]);

  // `deptCode` (VPAA): only that department's notices, from the server.
  const refreshList = useCallback(async (deptCode = '') => {
    const seq = ++listSeq.current;
    try {
      const res = await fetchJson(deptCode ? `/api/notifications?dept=${encodeURIComponent(deptCode)}` : '/api/notifications');
      if (seq !== listSeq.current) return; // a newer filter's list is on its way
      const rows = (Array.isArray(res?.notifications) ? res.notifications : []).map((n) => ({
        id: n.id,
        type: String(n.type || 'update').toLowerCase(),
        title: n.title || '',
        message: n.message || '',
        link_url: n.target_url || n.link || n.link_url || null,
        pc_offering_id: n.offering_id || n.pc_offering_id || null,
        entity_id: n.entity_id || null,
        isRead: Boolean(n.is_read ?? n.isRead),
        createdAt: n.created_at || n.createdAt || new Date().toISOString(),
        department: n.department && n.department.code ? n.department : null,
      }));
      setItems(rows);
      // Count what this list shows (it doesn't list workflow logs). A department's
      // list is only part of it: the badge keeps counting every unread notice.
      if (!deptCode) setCount(rows.filter((r) => !r.isRead).length);
      setFailed(false);
    } catch {
      if (seq === listSeq.current) setFailed(true);
    } finally {
      if (seq === listSeq.current) setListLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshCount();
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (open) {
        refreshList(dept);
        if (dept) refreshCount();
        refreshCounts();
      } else refreshCount();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [open, dept, refreshCount, refreshList, refreshCounts]);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') close();
    };
    const onDown = (event) => {
      if (panel.current?.contains(event.target) || trigger.current?.contains(event.target)) return;
      close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, close]);

  const toggle = () => {
    if (!open) {
      setFilter('all');
      if (isVpaa) {
        setDept('');
        setListLoading(true);
        refreshCounts();
      }
      refreshList();
    }
    setOpen(!open);
  };

  // VPAA: show one department's notices (or all).
  const chooseDept = (code) => {
    setDept(code);
    setListLoading(true);
    refreshList(code);
  };

  // One fewer unread notice in `code`'s count (the dropdown's numbers).
  const dropUnread = (code, by = 1) => setDeptCounts((c) => {
    if (!c) return c;
    if (!code) return c.other ? { ...c, other: { ...c.other, unread: Math.max(0, c.other.unread - by) } } : c;
    return { ...c, departments: c.departments.map((d) => (d.code === code ? { ...d, unread: Math.max(0, d.unread - by) } : d)) };
  });

  const openItem = (item) => {
    if (!item.isRead) {
      setItems((list) => list.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
      setCount((c) => Math.max(0, c - 1));
      if (isVpaa) dropUnread(item.department?.code || '');
      fetchJson(`/api/notifications/${item.id}/read`, { method: 'PATCH' }).catch(refreshCount);
    }
    const target = targetForNotification(activeRole, item);
    if (target) {
      close(false);
      navigate(target);
    }
  };

  // A department chosen (VPAA): its unread notices only; the badge drops by that many.
  const deptEntry = isVpaa && dept && dept !== OTHER ? deptCounts?.departments.find((d) => d.code === dept) : null;
  const deptUnread = !isVpaa || !dept
    ? count
    : dept === OTHER
      ? Number(deptCounts?.other?.unread || 0)
      : Number(deptEntry?.unread || 0);

  const readAll = async () => {
    if (isVpaa && dept) {
      const code = dept;
      const by = deptUnread;
      setItems((list) => list.map((n) => ({ ...n, isRead: true })));
      setCount((c) => Math.max(0, c - by));
      dropUnread(code === OTHER ? '' : code, by);
      try {
        await fetchJson(`/api/notifications/read-all?dept=${encodeURIComponent(code)}`, { method: 'PATCH' });
      } catch {
        refreshList(code);
      }
      refreshCount();
      return;
    }
    setItems((list) => list.map((n) => ({ ...n, isRead: true })));
    setCount(0);
    if (isVpaa) setDeptCounts((c) => c && { departments: c.departments.map((d) => ({ ...d, unread: 0 })), other: c.other && { ...c.other, unread: 0 } });
    try {
      await fetchJson('/api/notifications/read-all', { method: 'PATCH' });
    } catch {
      refreshList();
    }
  };

  const label = count > 0 ? `Notifications, ${count} unread` : 'Notifications';
  const shown = filter === 'unread' ? items.filter((item) => !item.isRead) : items;
  const deptName = dept === OTHER ? 'Other' : dept;
  const markLabel = isVpaa && dept ? `Mark ${deptName} as read` : 'Mark all as read';
  const loadingView = isVpaa && listLoading && !failed;

  return (
    <div>
      <button
        ref={trigger}
        type="button"
        className={`${headerStyles.bell} ${open ? headerStyles.bellOpen : ''}`}
        title="Notifications"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
      >
        <Bell size={18} />
        {count > 0 && (
          <span className={headerStyles.badge} aria-hidden="true">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label="Notifications"
            className={styles.panel}
            style={{ top: pos.top, right: pos.right }}
          >
            <div className={styles.head}>
              <h2 className={styles.title}>Notifications</h2>
              {count > 0 && <span className={styles.newCount}>{count} New</span>}
              <button
                type="button"
                className={styles.markAll}
                onClick={readAll}
                disabled={deptUnread === 0 || loadingView}
              >
                {markLabel}
              </button>
            </div>

            <div className={styles.tabs} role="tablist" aria-label="Show">
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'all'}
                className={`${styles.tab} ${filter === 'all' ? styles.tabOn : ''}`}
                onClick={() => setFilter('all')}
              >
                All ({loadingView ? '…' : items.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'unread'}
                className={`${styles.tab} ${filter === 'unread' ? styles.tabOn : ''}`}
                onClick={() => setFilter('unread')}
              >
                Unread ({deptUnread})
              </button>
            </div>

            {isVpaa && (
              <div className={styles.deptBar}>
                <label htmlFor="notif-dept" className={styles.deptLabel}>Department:</label>
                {deptCounts ? (
                  <>
                    <select
                      id="notif-dept"
                      className={styles.deptSelect}
                      value={dept}
                      onChange={(e) => chooseDept(e.target.value)}
                    >
                      <option value="">All</option>
                      {deptCounts.departments.map((d) => (
                        <option key={d.code} value={d.code}>
                          {d.code} · {d.unread}
                        </option>
                      ))}
                      {deptCounts.other && <option value={OTHER}>Other · {deptCounts.other.unread}</option>}
                    </select>
                    {/* The unread counts at a glance (the dropdown's options say the same to screen readers). */}
                    <span className={styles.deptSummary} aria-hidden="true">
                      {deptCounts.departments.filter((d) => d.unread > 0).map((d) => `${d.code} ${d.unread}`).join(' · ')}
                    </span>
                  </>
                ) : (
                  <Loading label="Loading departments">
                    <Bone w={120} h={26} style={{ borderRadius: 8 }} />
                  </Loading>
                )}
              </div>
            )}

            <div className={styles.list} aria-busy={loadingView || undefined}>
              {loadingView && <ListSkeleton />}
              {!loadingView && failed && (
                <div role="alert" className={styles.note}>
                  Notifications could not be loaded.{' '}
                  <button type="button" className={styles.markAll} onClick={() => refreshList(dept)}>
                    Try again
                  </button>
                </div>
              )}
              {!loadingView && !failed && shown.length === 0 && (
                <div className={styles.empty}>
                  <Bell size={22} strokeWidth={1.6} aria-hidden="true" />
                  <strong>
                    {filter === 'unread'
                      ? (isVpaa && dept ? `Nothing unread from ${deptName}` : 'Nothing unread')
                      : (isVpaa && dept ? `No notifications from ${deptName}` : 'No notifications yet')}
                  </strong>
                </div>
              )}
              {!loadingView && shown.map((item) => {
                const info = describe(item);
                const target = targetForNotification(activeRole, item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`${styles.item} ${item.isRead ? '' : styles.unread}`}
                    onClick={() => openItem(item)}
                    aria-label={`${item.isRead ? '' : 'Unread. '}${info.tag}: ${info.heading}${isVpaa && item.department ? `. ${item.department.name || item.department.code}` : ''}`}
                  >
                    <span className={`${styles.icon} ${styles[info.tone]}`} aria-hidden="true">
                      <info.Icon size={16} />
                    </span>
                    <span className={styles.body}>
                      <span className={styles.itemTop}>
                        <span className={styles.heading}>{info.heading}</span>
                        <time
                          className={styles.time}
                          dateTime={item.createdAt}
                          title={new Date(item.createdAt).toLocaleString()}
                        >
                          {timeAgo(item.createdAt)}
                        </time>
                        {!item.isRead && <span className={styles.dot} aria-hidden="true" />}
                      </span>
                      {isVpaa && item.department && <DeptChip department={item.department} />}
                      {info.sentence &&<span className={styles.sentence}>{info.sentence}</span>}
                      {target && (
                        <span className={styles.link}>
                          {linkLabel(target)} <ChevronRight size={14} aria-hidden="true" />
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default CoreNotificationBell;
