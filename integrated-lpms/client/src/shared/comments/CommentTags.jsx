import React from 'react'
import styles from './CommentTags.module.sass'
import { splitBracketLabels } from './commentTypes.js'

// Sticky-note tags pinned over a comment item's top-left corner: the comment's
// type (why) and, when given, what it is about (Topic / TLA / Reference).
// The item that holds them needs `position: relative` and some top padding
// (see `.pinnedHost` in CommentTags.module.sass).
export const PinnedTags = ({ type, contentLabel, variant }) => {
    if (!type && !contentLabel) return null

    if (variant === 'dot') {
        const contentKey = String(contentLabel || '').toLowerCase()
        return (
            <div className={`${styles.pinned} ${styles.pinnedDot}`} aria-label="Comment tags">
                {contentLabel && (
                    <span className={`${styles.dotNote} ${styles[`dotContent_${contentKey}`] || ''}`}>
                        <i aria-hidden="true" />{contentLabel}
                    </span>
                )}
                {type && (
                    <span
                        className={`${styles.dotNote} ${styles[`dotType_${String(type.key).replace(/-/g, '_')}`] || ''}`}
                        title={type.hint}
                    >
                        <i aria-hidden="true" />{type.label}
                    </span>
                )}
            </div>
        )
    }

    return (
        <div className={styles.pinned} aria-label="Comment tags">
            {type && (
                <span
                    className={`${styles.note} ${styles.typeNote} ${type.key === 'revision' ? styles.typeRevision : ''} ${type.key === 'note' ? styles.typeQuiet : ''}`}
                    title={type.hint}
                >
                    {type.label}
                </span>
            )}
            {contentLabel && <span className={`${styles.note} ${styles.contentNote}`}>{contentLabel}</span>}
        </div>
    )
}

// Comment text with "[Label]" parts shown as small chips instead of raw brackets.
export const CommentText = ({ text, className }) => {
    const parts = splitBracketLabels(text)
    return (
        <p className={className}>
            {parts.map((p, i) => p.kind === 'label'
                ? <span key={i} className={styles.chip}>{p.value}</span>
                : <React.Fragment key={i}>{p.value}</React.Fragment>)}
        </p>
    )
}

export const pinnedHostClass = styles.pinnedHost
