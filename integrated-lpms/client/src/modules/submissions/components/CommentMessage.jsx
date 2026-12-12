import React from 'react'
import { parseCommentType } from '../utils/reviewGate.js'

// The same colours as the pinned notes (shared/comments/CommentTags.module.sass).
const TYPE_TONE = {
  'revision': { background: '#fecaca', color: '#7f1d1d' },
  'note': { background: '#e2e8f0', color: '#334155' }
}
const DEFAULT_TONE = { background: '#fde68a', color: '#713f12' }

/**
 * Renders a review-comment message. If the message carries a
 * "Suggested reference(s): A — B; C — D" line (appended by the Director of
 * Libraries flow), it is split out into the same amber panel used in the
 * approver sidebar so suggestions are easy to spot.
 *
 * The comment's type (Revision required, Suggestion, …) comes from its
 * comment_type, or from an old "[Suggested TLA]" prefix; it renders as a chip.
 */
const CommentMessage = ({ message, commentType = null, className }) => {
  const parsed = parseCommentType(message, commentType)
  const m = String(parsed.text || '')
  const idx = m.search(/Suggested references?:/i)
  const text = idx >= 0 ? m.slice(0, idx).trim() : m
  const suggestions = idx >= 0
    ? m.slice(idx).replace(/^Suggested references?:\s*/i, '').split(';').map(s => s.trim()).filter(Boolean)
    : []

  return (
    <>
      {parsed.label && (
        <span style={{
          display: 'inline-block', marginBottom: 4, padding: '2px 8px', borderRadius: 4,
          fontSize: '0.7rem', fontWeight: 600, ...(TYPE_TONE[parsed.commentType] || DEFAULT_TONE)
        }}>
          {parsed.label}
        </span>
      )}
      {text && <p className={className} style={{ margin: 0 }}>{text}</p>}
      {suggestions.length > 0 && (
        <div style={{
          padding: '6px 10px', background: 'var(--warn-soft)', border: '1px solid var(--warn-line)',
          borderRadius: 4, fontSize: '0.78rem', marginTop: 6,
        }}>
          <div style={{ fontWeight: 600, color: 'var(--warn)', marginBottom: 2 }}>Suggested References:</div>
          {suggestions.map((s, i) => (
            <div key={i} style={{ color: 'var(--warn)' }}>{s}</div>
          ))}
        </div>
      )}
    </>
  )
}

export default CommentMessage
