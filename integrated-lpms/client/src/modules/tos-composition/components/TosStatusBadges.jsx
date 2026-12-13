import React from 'react';
import { AlertTriangle, CheckCircle, Lock, MessageSquare, RotateCw } from 'react-feather';
import { shortDate } from '../../../shared/table/DataTable.jsx';
import styles from '../styles/TosCourseList.module.sass';

// Badges shown beside a TOS in the course lists (instructor, Program Head, Dean). Same content and
// rules the lists always had; only gathered here so the three lists render them identically.

const TONES = {
    danger: styles.badgeDanger,
    info: styles.badgeInfo,
    neutral: styles.badgeNeutral,
    good: styles.badgeGood,
};

export const Badge = ({ tone = 'neutral', plain = false, title, children }) => (
    <span className={`${styles.badge} ${TONES[tone] || ''} ${plain ? styles.badgePlain : ''}`} title={title}>{children}</span>
);

export const OverdueBadge = ({ deadline }) => {
    const dueLabel = deadline ? shortDate(deadline) : '';
    return (
        <Badge tone="danger" title={dueLabel ? `Due ${dueLabel}` : 'Past due date'}>
            <AlertTriangle size={11} aria-hidden="true" />
            Overdue
        </Badge>
    );
};

/** Resubmitted / Return N / open comments / Overdue for one row. `long` uses the card wording. */
export const TosRowBadges = ({ row, selectedStatus, long = false, includeOverdue = true, includeLate = true }) => {
    const items = [];
    if (selectedStatus === 'pending' && row.returnCount >= 1) {
        items.push(
            <Badge key="resubmitted" tone="info" title={`Resubmitted after ${row.returnCount} ${row.returnCount === 1 ? 'return' : 'returns'}`}>
                <RotateCw size={11} aria-hidden="true" />
                Resubmitted
            </Badge>
        );
    }
    if (selectedStatus === 'returned') {
        items.push(
            <Badge key="comments" tone={row.openComments > 0 ? 'danger' : 'good'} plain>
                {row.openComments > 0
                    ? <MessageSquare size={12} aria-hidden="true" />
                    : <CheckCircle size={12} aria-hidden="true" />}
                {row.openComments > 0
                    ? (long ? `${row.openComments} open ${row.openComments === 1 ? 'comment' : 'comments'}` : `${row.openComments} open`)
                    : (long ? 'All comments resolved' : 'All resolved')}
            </Badge>
        );
        if (row.returnCount >= 2) items.push(<Badge key="return" tone="neutral">Return {row.returnCount}</Badge>);
    }
    if (includeLate && row.isSubmittedLate) {
        items.push(
            <Badge key="late" tone="danger" title={row.deadline ? `Submitted after due date (${shortDate(row.deadline)})` : 'Submitted past due date'}>
                <AlertTriangle size={11} aria-hidden="true" />
                Submitted Late
            </Badge>
        );
    }
    if (includeOverdue && row.isOverdue && !row.isSubmittedLate && selectedStatus !== 'approved') {
        items.push(<OverdueBadge key="overdue" deadline={row.deadline} />);
    }
    if (row.nteIssuedAt) {
        items.push(
            <Badge key="nte-issued" tone="neutral" title={`Notice to Explain issued on ${shortDate(row.nteIssuedAt)}${row.nteIssuedByName ? ` by ${row.nteIssuedByName}` : ''}`}>
                NTE Issued · {shortDate(row.nteIssuedAt)}
            </Badge>
        );
    }
    if (items.length === 0) return null;
    return <span className={styles.badges}>{items}</span>;
};

/** The "Learning Plan not approved" style lock in place of Compose. */
export const LockedNote = ({ reason, card = false }) => (
    <span className={card ? styles.lockCard : styles.lockRow} title={reason}>
        <Lock size={13} aria-hidden="true" />
        <span>{String(reason || '').replace(/^Locked:\s*/i, '')}</span>
    </span>
);
