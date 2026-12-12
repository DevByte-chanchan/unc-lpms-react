// One list of review-comment types for the approver and instructor sides.
// A type says WHY the approver commented; WHAT it is about (topic, TLA,
// reference) lives in the comment's own `comment_for` field, so no type
// repeats it. The server stores the key in Comments.comment_type
// (migration 010); older messages carried the type as a leading "[Label]".

export const COMMENT_TYPES = [
    { key: 'revision', label: 'Revision required', hint: 'Must change before the plan can be approved.', actionable: true },
    { key: 'suggestion', label: 'Suggestion', hint: 'An optional improvement.', actionable: true },
    { key: 'clarification', label: 'Clarification needed', hint: 'A question for the instructor to answer.', actionable: true },
    { key: 'missing-info', label: 'Missing information', hint: 'Something the plan leaves out.', actionable: true },
    { key: 'alignment', label: 'Alignment issue', hint: "Doesn't match the course outcomes, CO-PO or the program of study.", actionable: true },
    { key: 'reference-issue', label: 'Reference issue', hint: 'Outdated, not available or in the wrong format.', actionable: true },
    { key: 'note', label: 'Note', hint: 'A general remark, nothing to act on.', actionable: false }
]

const BY_KEY = new Map(COMMENT_TYPES.map(t => [t.key, t]))

// Old keys and labels → new key. "Suggested TLA" was a suggestion about a TLA;
// the TLA part is already in comment_for.
export const LEGACY_COMMENT_TYPES = {
    'requested revision': 'revision',
    'suggested topic': 'suggestion',
    'suggested tla': 'suggestion',
    'suggested ai tool': 'suggestion',
    'suggestion for topic': 'suggestion',
    'suggestion for tla': 'suggestion',
    'suggestion for reference': 'suggestion',
    'suggest-topic': 'suggestion',
    'suggest-tla': 'suggestion',
    'suggest-ai-tool': 'suggestion'
}

export const normalizeCommentTypeKey = (raw) => {
    const v = String(raw || '').trim().toLowerCase()
    if (!v) return null
    if (BY_KEY.has(v)) return v
    if (LEGACY_COMMENT_TYPES[v]) return LEGACY_COMMENT_TYPES[v]
    const byLabel = COMMENT_TYPES.find(t => t.label.toLowerCase() === v)
    return byLabel ? byLabel.key : null
}

export const commentTypeMeta = (key) => BY_KEY.get(normalizeCommentTypeKey(key)) || null

// Split an old "[Label] body" message into its type and text. A bracket that
// is not a known type stays in the text (it shows as a chip).
export const splitLegacyTypePrefix = (message = '') => {
    const raw = String(message || '')
    const match = /^\s*\[([^\]]+)\]\s*/.exec(raw)
    const key = match ? normalizeCommentTypeKey(match[1]) : null
    if (!key) return { key: null, text: raw }
    const rest = raw.slice(match[0].length)
    // As migration 010 does: "[Suggested AI tool] x" is a suggestion whose text keeps "[AI tool]".
    return { key, text: match[1].trim().toLowerCase() === 'suggested ai tool' ? `[AI tool] ${rest}` : rest }
}

// The type of a comment row from the server, whichever format it came in.
export const resolveCommentType = (comment) => {
    const stored = normalizeCommentTypeKey(comment?.comment_type ?? comment?.commentType)
    const { key, text } = splitLegacyTypePrefix(comment?.message ?? comment?.comment ?? '')
    const typeKey = stored || key
    return { type: typeKey ? BY_KEY.get(typeKey) : null, text }
}

const CONTENT_LABELS = { topic: 'Topic', tla: 'TLA', reference: 'Reference', ref: 'Reference' }

// "topics" / "tlas" / "references" / "Topic" → "Topic" / "TLA" / "Reference".
export const contentTypeLabel = (commentFor) => {
    const v = String(commentFor || '').trim().toLowerCase().replace(/s$/, '')
    return CONTENT_LABELS[v] || null
}

// Text with "[Suggested AI tool]"-style labels split out, so they render as chips.
export const splitBracketLabels = (text = '') => {
    const parts = []
    const re = /\[([^\]\n]{1,40})\]/g
    let last = 0
    let m
    const s = String(text || '')
    while ((m = re.exec(s))) {
        if (m.index > last) parts.push({ kind: 'text', value: s.slice(last, m.index) })
        parts.push({ kind: 'label', value: m[1].trim() })
        last = m.index + m[0].length
    }
    if (last < s.length) parts.push({ kind: 'text', value: s.slice(last) })
    return parts
}
