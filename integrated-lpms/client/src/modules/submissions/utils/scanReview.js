// Helpers for "Scan · Check what was read": OCR can read two table rows as one when a statement wraps onto a
// second line. These find where such a row joins two outcomes, so the window can offer to split it.

// Where a read statement seems to hold a second outcome: a second "CO2:" inside it, or a full stop followed by a
// new sentence, both halves long enough to be outcomes. Answers the index to split at, or -1.
// ponytail: a sentence heuristic; a real two-sentence CO is flagged too, so the window only suggests the split.
export const mergedAt = (text) => {
  const t = String(text || '')
  const second = t.slice(3).search(/\bCO\s*\d+\s*[:.]/i)
  if (second >= 0) return second + 3
  const stop = /\.\s+(?=[A-Z])/g
  let found
  while ((found = stop.exec(t))) {
    const at = found.index + 1
    if (at >= 25 && t.length - at >= 25) return at
  }
  return -1
}

// The two halves of a merged statement, trimmed.
export const splitAt = (text, at) => [String(text).slice(0, at).trim(), String(text).slice(at).trim()]
