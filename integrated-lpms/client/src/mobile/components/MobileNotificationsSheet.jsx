import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, ChevronRight } from 'lucide-react';
import { useAuth } from '../../shared/AuthContext.jsx';
import {
  describeNotification,
  formatTimeAgo,
  notificationLinkLabel,
  targetForNotification,
} from '../hooks/useMobileNotifications.js';
import { FullScreenSheet } from './FullScreenSheet.jsx';
import { MobileAlert } from './MobileAlert.jsx';
import { MBone, MLoading } from './MobileSkeleton.jsx';
import styles from './MobileNotificationsSheet.module.css';

export function MobileNotificationsSheet({ open, onClose, notifications }) {
  const { activeRole } = useAuth();
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    if (open) setFilter('all');
  }, [open]);

  const { count, items, loading, failed, refreshList, markItemRead, markAllRead } = notifications;
  const shown = filter === 'unread' ? items.filter((item) => !item.isRead) : items;

  const handleOpenItem = (item) => {
    markItemRead(item);
    const target = targetForNotification(activeRole, item);
    if (target) {
      onClose();
      navigate(target);
    }
  };

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title="Notifications"
      subtitle={count > 0 ? `${count} unread` : 'All caught up'}
      surface="white"
      noPadding
      tabletMode="modal"
      headerAction={
        <button
          type="button"
          className={styles.markAllBtn}
          onClick={markAllRead}
          disabled={count === 0}
        >
          Mark all read
        </button>
      }
    >
      <div className={styles.tabsBar} role="tablist" aria-label="Filter notifications">
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          className={`${styles.tabBtn} ${filter === 'all' ? styles.tabBtnActive : ''}`}
          onClick={() => setFilter('all')}
        >
          All ({items.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'unread'}
          className={`${styles.tabBtn} ${filter === 'unread' ? styles.tabBtnActive : ''}`}
          onClick={() => setFilter('unread')}
        >
          Unread ({count})
        </button>
      </div>

      <div className={styles.list}>
        {failed && (
          <MobileAlert tone="error">
            <div>Notifications could not be loaded.</div>
            <button type="button" className={styles.retryBtn} onClick={refreshList}>
              Try again
            </button>
          </MobileAlert>
        )}

        {!failed && loading && items.length === 0 && (
          <MLoading label="Loading notifications…">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden="true">
              {Array.from({ length: 4 }, (_, idx) => (
                <div key={idx} className={styles.skeletonRow}>
                  <MBone w={38} h={38} radius={11} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <MBone w={idx % 2 === 0 ? '64%' : '54%'} h={14} />
                      <MBone w={44} h={12} />
                    </div>
                    <MBone w="92%" h={13} />
                    <MBone w="62%" h={13} />
                  </div>
                </div>
              ))}
            </div>
          </MLoading>
        )}

        {!failed && !loading && shown.length === 0 && (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon} aria-hidden="true">
              <Bell size={24} strokeWidth={1.7} />
            </span>
            <span className={styles.emptyTitle}>
              {filter === 'unread' ? 'Nothing unread' : 'No notifications yet'}
            </span>
            <span className={styles.emptySub}>
              {filter === 'unread'
                ? 'You have read all of your latest updates.'
                : 'Learning plan, TOS, and review updates will appear here.'}
            </span>
          </div>
        )}

        {shown.map((item) => {
          const info = describeNotification(item);
          const target = targetForNotification(activeRole, item);
          return (
            <button
              key={item.key}
              type="button"
              className={`${styles.itemCard} ${item.isRead ? '' : styles.itemUnread}`}
              onClick={() => handleOpenItem(item)}
              aria-label={`${item.isRead ? '' : 'Unread. '}${info.tag}: ${info.heading}`}
            >
              <span
                className={`${styles.iconTile} ${styles[info.tone] || styles.grey}`}
                aria-hidden="true"
              >
                <info.Icon size={18} />
              </span>
              <span className={styles.itemBody}>
                <span className={styles.itemTop}>
                  <span className={styles.heading}>{info.heading}</span>
                  <span className={styles.metaRight}>
                    <time
                      className={styles.time}
                      dateTime={item.createdAt}
                      title={new Date(item.createdAt).toLocaleString()}
                    >
                      {formatTimeAgo(item.createdAt)}
                    </time>
                    {!item.isRead && <span className={styles.unreadDot} aria-hidden="true" />}
                  </span>
                </span>
                {info.sentence && <span className={styles.sentence}>{info.sentence}</span>}
                {target && (
                  <span className={styles.linkCta}>
                    {notificationLinkLabel(target)}
                    <ChevronRight size={15} aria-hidden="true" />
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </FullScreenSheet>
  );
}

export default MobileNotificationsSheet;
