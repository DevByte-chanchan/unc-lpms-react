import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  BookOpen,
  CheckCheck,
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
import { fetchJson } from '../../shared/api.js';

const POLL_MS = 45000;

export const NOTIFICATION_KINDS = {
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

export function formatTimeAgo(iso) {
  if (!iso) return '';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function isTosNotification(item) {
  return (
    /\/(?:instructor|program-head|dean)\/tos(?:\/|$|\?)|\/vpaa\/approved-tos/i.test(
      String(item?.link_url || item?.link || item?.target_url || '')
    ) || /\bTOS\b|\bTable of Specifications\b/i.test(`${item?.title || ''} ${item?.message || ''}`)
  );
}

function normalizeWorkflowLog(w) {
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
    message:
      w.message ||
      w.note ||
      (w.actor_name
        ? `${w.actor_name} updated ${courseLabel || 'your learning plan'}.`
        : `Status updated for ${courseLabel || 'your learning plan'}.`),
    link_url:
      w.target_url ||
      (pcId ? `/courses/${pcId}/${rev}/${statusParam}` : '/instructor/assigned-courses'),
    pc_offering_id: pcId,
    isRead: Boolean(w.is_viewed ?? w.is_read),
    createdAt: w.createdAt || w.created_at || new Date().toISOString(),
  };
}

function normalizeBaseNotification(n, isInstructor) {
  const pcId = n.offering_id || n.pc_offering_id || null;
  const rawType = String(n.type || 'update').toLowerCase();
  const statusParam = rawType.includes('return')
    ? 'returned'
    : rawType.includes('approv')
      ? 'approved'
      : 'draft';
  const directLink = n.target_url || n.link || n.link_url || null;
  const isTos = isTosNotification(n);
  const periodMatch = /\b(Finals?|Midterm)\b/i.exec(`${n.title || ''} ${n.message || ''}`);
  const period = periodMatch && /final/i.test(periodMatch[1]) ? 'Finals' : 'Midterm';

  const fallbackLink = isInstructor
    ? isTos && pcId
      ? `/instructor/tos/${pcId}?period=${period}`
      : pcId
        ? `/courses/${pcId}/1/${statusParam}`
        : null
    : null;

  return {
    key: `notif-${n.id}`,
    source: 'notif',
    id: n.id,
    type: rawType,
    title: n.title || '',
    message: n.message || n.body || '',
    link_url: directLink || fallbackLink,
    pc_offering_id: pcId,
    entity_id: n.entity_id || null,
    isRead: Boolean(n.is_read ?? n.isRead),
    createdAt: n.created_at || n.createdAt || new Date().toISOString(),
  };
}

export function describeNotification(item) {
  const kind = NOTIFICATION_KINDS[item.type] || {
    tag: 'Update',
    tone: 'grey',
    title: item.title || 'Update',
    Icon: Bell,
  };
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
}

export function targetForNotification(role, item) {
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
    return role === 'Instructor'
      ? '/instructor/assigned-tos'
      : role === 'Dean'
        ? '/dean/tos'
        : '/program-head/tos';
  }
  if (/reference|title_request/.test(item.type || '')) {
    return role === 'Director of Libraries' ? '/library/references' : null;
  }
  if (
    pcId &&
    (role === 'Instructor' ||
      /plan_|comment|revision_|approval_|return|submit|approv|dean_review|poke|reminder/.test(
        item.type || ''
      ))
  ) {
    if (role === 'Instructor') {
      const statusParam = /return/.test(item.type || '')
        ? 'returned'
        : /approv/.test(item.type || '')
          ? 'approved'
          : 'draft';
      return `/courses/${pcId}/1/${statusParam}`;
    }
    return `/submissions/review/${pcId}`;
  }
  if (item.type === 'missing_digest' || item.type === 'overdue_escalation') {
    if (role === 'Program Head') return '/program-head/learning-plans';
    if (role === 'Dean') return '/dean/learning-plans';
  }
  return null;
}

export function notificationLinkLabel(target) {
  if (/^\/topics\/form\//i.test(target)) return 'View Comment';
  if (/\/vpaa\/approved-tos/i.test(target)) return 'View Approved TOS';
  if (/\/(?:instructor|program-head|dean)\/tos(?:\/|$|\?)/i.test(target)) return 'View TOS';
  if (/reference/i.test(target)) return 'View References';
  if (/\/(courses|submissions\/review|composition\/course)\//.test(target)) return 'View Learning Plan';
  return 'Open';
}

/**
 * Unified notification state hook supporting both Instructor (base + workflow logs)
 * and non-Instructor (CoreNotificationBell) endpoints with 45s background polling.
 */
export function useMobileNotifications({ enabled, activeRole, isOpen }) {
  const isInstructor = activeRole === 'Instructor';
  const [count, setCount] = useState(0);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const refreshCount = useCallback(async () => {
    if (!enabled) return;
    try {
      const endpoint = isInstructor
        ? '/api/notifications/unread-count'
        : '/api/notifications/unread-count?only=notifications';
      const res = await fetchJson(endpoint);
      setCount(Number(res?.count ?? res?.unreadCount ?? 0));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [enabled, isInstructor]);

  const refreshList = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const res = await fetchJson('/api/notifications');
      const baseRows = (Array.isArray(res?.notifications) ? res.notifications : []).map((n) =>
        normalizeBaseNotification(n, isInstructor)
      );
      const wfRows = isInstructor
        ? (Array.isArray(res?.workflowNotifications) ? res.workflowNotifications : []).map(
            normalizeWorkflowLog
          )
        : [];
      const merged = [...baseRows, ...wfRows].sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      setItems(merged);
      setCount(
        isInstructor && typeof res?.unreadCount === 'number'
          ? res.unreadCount
          : merged.filter((r) => !r.isRead).length
      );
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [enabled, isInstructor]);

  useEffect(() => {
    if (!enabled) return undefined;
    refreshCount();
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (isOpen) refreshList();
      else refreshCount();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, isOpen, refreshCount, refreshList]);

  useEffect(() => {
    if (enabled && isOpen) {
      refreshList();
    }
  }, [enabled, isOpen, refreshList]);

  const markItemRead = useCallback(
    (item) => {
      if (!item || item.isRead) return;
      setItems((list) => list.map((n) => (n.key === item.key ? { ...n, isRead: true } : n)));
      setCount((c) => Math.max(0, c - 1));
      const endpoint =
        item.source === 'log'
          ? `/api/notifications/${item.log_id}/view`
          : `/api/notifications/${item.id}/read`;
      fetchJson(endpoint, { method: 'PATCH' }).catch(refreshCount);
    },
    [refreshCount]
  );

  const markAllRead = useCallback(async () => {
    setItems((list) => list.map((n) => ({ ...n, isRead: true })));
    setCount(0);
    try {
      await fetchJson('/api/notifications/read-all', { method: 'PATCH' });
    } catch {
      refreshList();
    }
  }, [refreshList]);

  return {
    count,
    items,
    loading,
    failed,
    refreshList,
    markItemRead,
    markAllRead,
  };
}
