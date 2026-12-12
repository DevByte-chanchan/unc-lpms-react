/**
 * Strips bracketed taxonomy tags (e.g. "[APPLYING]", "[ANALYZING]") from
 * Course Outcome and ILO descriptions for Learning Plan display without
 * mutating the underlying database payload.
 */
export function stripOutcomeBrackets(text) {
  if (text == null) return '';
  return String(text)
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^\S\r\n]{2,}/g, ' ')
    .replace(/^[^\S\r\n]+|[^\S\r\n]+$/gm, '')
    .trim();
}
