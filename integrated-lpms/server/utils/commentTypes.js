'use strict';

// Server copy of client/src/shared/comments/commentTypes.js: the comment type
// says WHY an approver commented; WHAT it is about stays in comment_for.

const COMMENT_TYPE_KEYS = ['revision', 'suggestion', 'clarification', 'missing-info', 'alignment', 'reference-issue', 'note'];

const LABELS = {
  'revision required': 'revision',
  'suggestion': 'suggestion',
  'clarification needed': 'clarification',
  'missing information': 'missing-info',
  'alignment issue': 'alignment',
  'reference issue': 'reference-issue',
  'note': 'note',
};

// Old keys and labels → new key.
const LEGACY = {
  'requested revision': 'revision',
  'suggested topic': 'suggestion',
  'suggested tla': 'suggestion',
  'suggested ai tool': 'suggestion',
  'suggestion for topic': 'suggestion',
  'suggestion for tla': 'suggestion',
  'suggestion for reference': 'suggestion',
  'suggest-topic': 'suggestion',
  'suggest-tla': 'suggestion',
  'suggest-ai-tool': 'suggestion',
};

function normalizeCommentType(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return null;
  if (COMMENT_TYPE_KEYS.includes(v)) return v;
  return LABELS[v] || LEGACY[v] || null;
}

// "[Suggested TLA] body" → { type: 'suggestion', message: 'body' }.
// "[Suggested AI tool] body" keeps "[AI tool] " so the reader still sees what it was.
// "REVISION REQUIRED: body" → { type: 'revision', message: 'body' }.
const SHOUTY = /^\s*(REVISION REQUIRED|ACTION NEEDED|UPDATE REQUIRED|ACTION REQUIRED|REQUIRED CHANGE|SECURITY FLAW DETECTED)\s*:\s*/;

function splitLegacyMessage(message) {
  const raw = String(message || '');
  const m = /^\s*\[([^\]]+)\]\s*/.exec(raw);
  if (m) {
    const label = m[1].trim().toLowerCase();
    const type = normalizeCommentType(label);
    if (type) {
      const body = raw.slice(m[0].length);
      return { type, message: label === 'suggested ai tool' ? `[AI tool] ${body}` : body };
    }
  }
  const s = SHOUTY.exec(raw);
  if (s) return { type: 'revision', message: raw.slice(s[0].length) };
  return { type: null, message: raw };
}

module.exports = { COMMENT_TYPE_KEYS, normalizeCommentType, splitLegacyMessage };
