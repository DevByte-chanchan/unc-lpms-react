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
import { useAuth } from '../../../shared/AuthContext.jsx';
import { fetchJson } from '../utils/api.js';
import headerStyles from '../styles/Header.module.sass';
import styles from '../styles/NotificationBell.module.sass';

const POLL_MS = 45000;

const KIND = {
  course_assigned: { tag: 'Assigned', tone: 'blue', title: 'New Assignment', Icon: UserPlus },
  assignment: { tag: 'Assigned', tone: 'blue', title: 'New Assignment', Icon: UserPlus },
  course_unassigned: { tag: 'Unassigned', tone: 'grey', title: 'Assignment Removed', Icon: UserMinus },
  plan_submitted: { tag: 'Submitted', tone: 'blue', title: 'Plan Submitted', Icon: Send },
  submitted: { tag: 'Submitted', tone: 'blue', title: 'Plan Submitted', Icon: Send },
  plan_returned: { tag: 'Returned', tone: 'red', title: 'Plan Returned', Icon: RotateCcw },
  returned: { tag: 'Returned', tone: 'red', title: 'Plan Returned', Icon: RotateCcw },
  plan_ready_for_dean: { tag: 'Endorsed', tone: 'teal', title: 'Ready for the Dean', Icon: ShieldCheck },
  dean_review: { tag: 'Endorsed', tone: 'teal', title: 'Endorsed', Icon: ShieldCheck },
  endorsed: { tag: 'Endorsed', tone: 'teal', title: 'Endorsed', Icon: ShieldCheck },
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

const normalizeWorkflowToItem = (w) => {
  const act = String(w.action_type || '').toUpperCase();
  const role = String(w.actor_role || '').toUpperCase();
  const courseLabel = [w.course_no, w.course_title].filter(Boolean).join(' — ');
  const rev = w.revision_number || 1;
  const pcId = w.pc_offering_id || null;

  let type = 'course_assigned';
  let statusWord = 'Updated';
  let statusParam = 'draft';
  if (act === 'ASSIGNED') {
    type = 'course_assigned';
    statusWord = 'New Assignment';
    statusParam = 'draft';
  } else if (act === 'RETURNED' || act === 'FORWARDED') {
    type = 'plan_returned';
    statusWord = 'Plan Returned';
    statusParam = 'returned';
  } else if (act === 'APPROVED' || (act === 'ACCEPTED' && role === 'DEAN')) {
    type = 'plan_approved';
    statusWord = 'Learning Plan Approved';
    statusParam = 'approved';
  } else if (act === 'ACCEPTED') {
    type = 'endorsed';
    statusWord = 'Plan Endorsed';
    statusParam = 'pending';
  } else if (act === 'SUGGEST' || role === 'INDUSTRY_CONSULTANT') {
    type = 'suggestion';
    statusWord = 'Future Suggestion';
    statusParam = 'approved';
  }

  return {
    key: `log-${w.log_id}`,
    source: 'log',
    log_id: w.log_id,
    type,
    title: w.title || (courseLabel ? `${statusWord}: ${w.course_no || courseLabel}` : statusWord),
    message: w.message || w.note || (w.actor_name ? `${w.actor_name} updated ${courseLabel || 'your learning plan'}.` : `Status updated for ${courseLabel || 'your learning plan'}.`),
    link_url: w.target_url || (pcId ? `/courses/${pcId}/${rev}/${statusParam}` : '/instructor/assigned-courses'),
    pc_offering_id: pcId,
    isRead: Boolean(w.is_viewed ?? w.is_read),
    createdAt: w.createdAt || w.created_at || new Date().toISOString(),
  };
};

const isTosNotification = (item) =>
  /\/(?:instructor|program-head|dean)\/tos(?:\/|$|\?)|\/vpaa\/approved-tos/i.test(String(item?.link_url || item?.link || item?.target_url || '')) ||
  /\bTOS\b|\bTable of Specifications\b/i.test(`${item?.title || ''} ${item?.message || ''}`);

const normalizeBaseNotification = (n) => {
  const pcId = n.offering_id || n.pc_offering_id || null;
  const rawType = String(n.type || 'update').toLowerCase();
  const statusParam = rawType.includes('return') ? 'returned' : (rawType.includes('approv') ? 'approved' : 'draft');
  const directLink = n.target_url || n.link || n.link_url || null;
  const isTos = isTosNotification(n);
  const periodMatch = /\b(Finals?|Midterm)\b/i.exec(`${n.title || ''} ${n.message || ''}`);
  const period = periodMatch && /final/i.test(periodMatch[1]) ? 'Finals' : 'Midterm';
  return {
    key: `notif-${n.id}`,
    source: 'notif',
    id: n.id,
    type: rawType,
    title: n.title || '',
    message: n.message || n.body || '',
    link_url: directLink || (isTos && pcId ? `/instructor/tos/${pcId}?period=${period}` : (pcId ? `/courses/${pcId}/1/${statusParam}` : null)),
    pc_offering_id: pcId,
    entity_id: n.entity_id || null,
    isRead: Boolean(n.is_read ?? n.isRead),
    createdAt: n.created_at || n.createdAt || new Date().toISOString(),
  };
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

const targetForNotification = (role, item) => {
  if (item.link_url && String(item.link_url).startsWith('/')) return item.link_url;
  const pcId = item.pc_offering_id || item.entity_id;
  if (isTosNotification(item)) {
    const periodMatch = /\b(Finals?|Midterm)\b/i.exec(`${item.title || ''} ${item.message || ''}`);
    const period = periodMatch && /final/i.test(periodMatch[1]) ? 'Finals' : 'Midterm';
    if (role === 'VPAA') return '/vpaa/approved-tos';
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
  if (pcId) {
    if (role === 'Instructor') {
      const statusParam = /return/.test(item.type || '') ? 'returned' : (/approv/.test(item.type || '') ? 'approved' : 'draft');
      return `/courses/${pcId}/1/${statusParam}`;
    }
    return `/submissions/review/${pcId}`;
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
          : /\/(courses|submissions\/review|composition\/course)\//.test(target)
            ? 'View Learning Plan'
            : 'Open';

const NotificationBell = () => {
  const navigate = useNavigate();
  const { activeRole } = useAuth();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [items, setItems] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const trigger = useRef(null);
  const panel = useRef(null);

  const refreshCount = useCallback(async () => {
    try {
      const res = await fetchJson('/api/notifications/unread-count');
      setCount(Number(res?.count ?? res?.unreadCount ?? 0));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const refreshList = useCallback(async () => {
    try {
      const res = await fetchJson('/api/notifications');
      const baseRows = (Array.isArray(res?.notifications) ? res.notifications : []).map(normalizeBaseNotification);
      const wfRows = (Array.isArray(res?.workflowNotifications) ? res.workflowNotifications : []).map(normalizeWorkflowToItem);
      const merged = [...baseRows, ...wfRows].sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      setItems(merged);
      setCount(
        typeof res?.unreadCount === 'number'
          ? res.unreadCount
          : merged.filter((r) => !r.isRead).length
      );
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    refreshList();
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (open) refreshList();
      else refreshCount();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [open, refreshCount, refreshList]);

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
      refreshList();
    }
    setOpen(!open);
  };

  const openItem = (item) => {
    if (!item.isRead) {
      setItems((list) => list.map((n) => (n.key === item.key ? { ...n, isRead: true } : n)));
      setCount((c) => Math.max(0, c - 1));
      const endpoint = item.source === 'log'
        ? `/api/notifications/${item.log_id}/view`
        : `/api/notifications/${item.id}/read`;
      fetchJson(endpoint, { method: 'PATCH' }).catch(refreshCount);
    }
    const target = targetForNotification(activeRole, item);
    if (target) {
      close(false);
      navigate(target);
    }
  };

  const readAll = async () => {
    setItems((list) => list.map((n) => ({ ...n, isRead: true })));
    setCount(0);
    try {
      await fetchJson('/api/notifications/read-all', { method: 'PATCH' });
    } catch {
      refreshList();
    }
  };

  const label = count > 0 ? `Notifications, ${count} unread` : 'Notifications';
  const shown = filter === 'unread' ? items.filter((item) => !item.isRead) : items;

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
                disabled={count === 0}
              >
                Mark all as read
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
                All ({items.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'unread'}
                className={`${styles.tab} ${filter === 'unread' ? styles.tabOn : ''}`}
                onClick={() => setFilter('unread')}
              >
                Unread ({count})
              </button>
            </div>

            <div className={styles.list}>
              {failed && (
                <div role="alert" className={styles.note}>
                  Notifications could not be loaded.{' '}
                  <button type="button" className={styles.markAll} onClick={refreshList}>
                    Try again
                  </button>
                </div>
              )}
              {!failed && loadingList && shown.length === 0 && (
                <div className={styles.empty}>
                  <Bell size={22} strokeWidth={1.6} aria-hidden="true" />
                  <strong>Loading notifications...</strong>
                </div>
              )}
              {!failed && !loadingList && shown.length === 0 && (
                <div className={styles.empty}>
                  <Bell size={22} strokeWidth={1.6} aria-hidden="true" />
                  <strong>{filter === 'unread' ? 'Nothing unread' : 'No notifications yet'}</strong>
                </div>
              )}
              {shown.map((item) => {
                const info = describe(item);
                const target = targetForNotification(activeRole, item);
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`${styles.item} ${item.isRead ? '' : styles.unread}`}
                    onClick={() => openItem(item)}
                    aria-label={`${item.isRead ? '' : 'Unread. '}${info.tag}: ${info.heading}`}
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
                      {info.sentence && <span className={styles.sentence}>{info.sentence}</span>}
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

export default NotificationBell;
