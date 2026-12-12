'use strict';

/**
 * Grounds TOS AI (Suggest + Alignment Check) in the course references, using the same
 * verified-TOC mechanism as the Learning Plan's AI topic suggestions.
 *
 * Scope: references the Learning Plan attached to the weeks under this ILO's CO; when none of
 * those has a verified textbook, all of the course's references. Like the Learning Plan, a
 * verified textbook is the required basis; OER / online resources only supplement it.
 * Without a verified textbook the context is empty and callers fall back to topics only.
 */

const db = require('../../models');
const {
  loadCourseReferencesWithCache,
  formatReferenceWithToc,
  resolveCourseReferencesTocs,
  formatTocCitation,
  scoreKeywordOverlap,
} = require('../referenceTocService');

const EMPTY = Object.freeze({ scope: 'none', textbooks: [], supporting: [], all: [] });

async function resolveOfferingAndCo({ iloId, coId, pcOfferingId }) {
  let resolvedCoId = coId ? Number(coId) : null;
  if (!resolvedCoId && iloId) {
    const ilo = await db.IntendedLearningOutcome.findByPk(Number(iloId), { attributes: ['ilo_id', 'co_id'], raw: true });
    resolvedCoId = ilo?.co_id ? Number(ilo.co_id) : null;
  }
  let resolvedOfferingId = pcOfferingId && Number(pcOfferingId) > 0 ? Number(pcOfferingId) : null;
  if (resolvedCoId) {
    const co = await db.CourseOutcome.findByPk(resolvedCoId, { attributes: ['co_id', 'pc_offering_id'], raw: true });
    if (co?.pc_offering_id) resolvedOfferingId = Number(co.pc_offering_id);
  }
  return { coId: resolvedCoId, pcOfferingId: resolvedOfferingId };
}

async function referenceIdsForCoWeeks(coId) {
  if (!coId) return new Set();
  const weeks = await db.Week.findAll({ where: { co_id: coId }, attributes: ['week_id'], raw: true });
  const weekIds = weeks.map((w) => Number(w.week_id)).filter(Boolean);
  if (weekIds.length === 0) return new Set();
  const rows = await db.WeeklyReference.findAll({
    where: { week_id: weekIds, is_orientation: false },
    attributes: ['reference_id'],
    raw: true,
  });
  return new Set(rows.map((r) => Number(r.reference_id)).filter(Boolean));
}

/**
 * @returns {{ scope: 'co_weeks'|'course'|'none', textbooks: object[], supporting: object[], all: object[] }}
 */
async function loadTosReferenceContext({ iloId = null, coId = null, pcOfferingId = null } = {}) {
  try {
    const ids = await resolveOfferingAndCo({ iloId, coId, pcOfferingId });
    if (!ids.pcOfferingId) return EMPTY;

    let loaded = await loadCourseReferencesWithCache({ pcOfferingId: ids.pcOfferingId });
    if (loaded.references.length === 0) return EMPTY;

    // Same as the Learning Plan: look up TOCs once for references that were never checked.
    if (loaded.references.some((r) => !r.tocCache)) {
      await resolveCourseReferencesTocs({ pcOfferingId: ids.pcOfferingId, forceRefresh: false });
      loaded = await loadCourseReferencesWithCache({ pcOfferingId: ids.pcOfferingId });
    }

    const formatted = loaded.references.map((r) => formatReferenceWithToc(r, r.tocCache));
    const verified = formatted.filter((r) => r.is_verified);
    if (!verified.some((r) => r.is_textbook)) return EMPTY;

    const weekRefIds = await referenceIdsForCoWeeks(ids.coId);
    const inWeeks = verified.filter((r) => weekRefIds.has(r.reference_id));
    const useWeeks = inWeeks.some((r) => r.is_textbook);
    const chosen = useWeeks ? inWeeks : verified;

    // References in the same scope whose table of contents could not be verified: left out of the
    // prompt (the Learning Plan's "Anti-Hallucination Notice" reports the same thing).
    const inScope = useWeeks ? formatted.filter((r) => weekRefIds.has(r.reference_id)) : formatted;
    const excluded = inScope.filter((r) => !r.is_verified);

    const textbooks = chosen.filter((r) => r.is_textbook);
    const supporting = chosen.filter((r) => !r.is_textbook);
    return { scope: useWeeks ? 'co_weeks' : 'course', textbooks, supporting, all: [...textbooks, ...supporting], excluded };
  } catch (err) {
    console.error('[TOS AI] reference context failed:', err.message);
    return EMPTY;
  }
}

function hasReferences(ctx) {
  return Boolean(ctx && ctx.textbooks && ctx.textbooks.length > 0);
}

function refHeader(ref) {
  const year = ref.publication_year ? ` (${ref.publication_year})` : '';
  const by = ref.author ? ` by ${ref.author}` : '';
  return `"${ref.title}"${by}${year}`;
}

/**
 * Prompt section for item generation: chapter list + the source-field contract.
 */
function buildSuggestReferenceBlock(ctx) {
  if (!hasReferences(ctx)) return '';
  const lines = ['COURSE REFERENCES (verified tables of contents; base every item on these):'];
  for (const book of ctx.textbooks) {
    lines.push(`[TEXTBOOK reference_id=${book.reference_id}] ${refHeader(book)}`);
    for (const entry of (book.toc_entries || []).slice(0, 30)) {
      const secs = Array.isArray(entry.sections) && entry.sections.length > 0
        ? ` — Sections: ${entry.sections.slice(0, 8).join('; ')}`
        : '';
      lines.push(`   * ${formatTocCitation(entry)}${secs}`);
    }
  }
  if (ctx.supporting.length > 0) {
    lines.push('Supporting references (optional supplement, never the only basis):');
    for (const sup of ctx.supporting) {
      lines.push(`[${String(sup.type || 'REFERENCE').toUpperCase()} reference_id=${sup.reference_id}] ${refHeader(sup)}`);
      for (const entry of (sup.toc_entries || []).slice(0, 15)) {
        lines.push(`   * ${formatTocCitation(entry)}`);
      }
    }
  }
  lines.push('');
  lines.push('REFERENCE GROUNDING RULES:');
  lines.push('- Pick the chapter(s)/section(s) above that match this ILO and its relevant topics, and write each item from that content (concepts, terms, definitions, procedures, examples) so it is accurate to the course references.');
  lines.push('- For EVERY item, add a top-level "source" object: { "reference_id": <integer from the list above>, "chapter_or_section": "<copy one entry exactly as listed above>" }. Prefer a TEXTBOOK. Never invent a reference_id or a chapter.');
  lines.push('- NEVER mention the source in anything students will read: no book titles, authors, chapter or section numbers, and no phrases like "according to the textbook", "based on Chapter 3", "as discussed in the reading", or "in [book title]" inside "instruction", "title", choices, pairs, answers, criteria, levels, or the answer guide. Write questions and tasks as standalone exam content. The source belongs ONLY in the "source" field.');
  return lines.join('\n');
}

/**
 * Compact prompt line(s) for alignment audits.
 */
function buildAuditReferenceBlock(ctx, { maxEntries = 15, indent = '' } = {}) {
  if (!hasReferences(ctx)) return '';
  const lines = [`${indent}- Course References (verified tables of contents):`];
  for (const ref of ctx.all) {
    const kind = ref.is_textbook ? 'Textbook' : 'Supporting';
    const chapters = (ref.toc_entries || []).slice(0, maxEntries).map(formatTocCitation).filter(Boolean);
    lines.push(`${indent}  • [${kind}] ${refHeader(ref)}: ${chapters.join('; ')}`);
  }
  return lines.join('\n');
}

function normalizeLoose(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Chapter labels ("Chapter 3", "Section 2") say nothing about content; keep them out of matching.
const LABEL_WORDS = /\b(chapter|chap|ch|section|sec|part|unit|lesson|module)\b\.?\s*[\dIVX]*(\.\d+)*/gi;

function uniqueWords(text) {
  return [...new Set(String(text || '').replace(LABEL_WORDS, ' ').toLowerCase().split(/[^a-z0-9]+/))].join(' ');
}

function bestEntryFor(ref, text) {
  const entries = Array.isArray(ref.toc_entries) ? ref.toc_entries : [];
  if (entries.length === 0) return null;
  const needle = uniqueWords(text);
  let best = entries[0];
  let bestScore = -1;
  for (const entry of entries) {
    const sc = scoreKeywordOverlap(needle, uniqueWords(`${entry.title || ''} ${(entry.sections || []).join(' ')}`));
    if (sc > bestScore) {
      bestScore = sc;
      best = entry;
    }
  }
  return best;
}

/**
 * Validates an AI-returned `source` against the loaded references (never trusts invented ids or
 * chapters). Falls back to the best keyword match in the verified TOCs.
 */
function resolveItemSource(rawSource, ctx, itemText = '') {
  if (!hasReferences(ctx)) return null;
  const byId = new Map(ctx.all.map((r) => [r.reference_id, r]));
  const rawId = Number(rawSource?.reference_id ?? rawSource?.referenceId ?? 0);
  const rawChapter = String(rawSource?.chapter_or_section || rawSource?.chapter || '').trim();
  const matchText = `${itemText} ${rawChapter}`;

  let ref = rawId && byId.has(rawId) ? byId.get(rawId) : null;
  if (!ref) {
    let bestScore = -1;
    for (const book of ctx.textbooks) {
      const tocText = (book.toc_entries || []).map((e) => `${e.title || ''} ${(e.sections || []).join(' ')}`).join(' ');
      const sc = scoreKeywordOverlap(uniqueWords(matchText), uniqueWords(tocText));
      if (sc > bestScore) {
        bestScore = sc;
        ref = book;
      }
    }
  }
  if (!ref) return null;

  const entries = Array.isArray(ref.toc_entries) ? ref.toc_entries : [];
  const want = normalizeLoose(rawChapter);
  let entry = want
    ? entries.find((e) => {
      const cite = normalizeLoose(formatTocCitation(e));
      return cite === want || (cite && (cite.includes(want) || want.includes(cite)));
    })
    : null;
  if (!entry) entry = bestEntryFor(ref, matchText);

  return {
    referenceId: ref.reference_id,
    title: ref.title,
    author: ref.author || '',
    type: ref.is_textbook ? 'Textbook' : ref.type,
    chapter: entry ? formatTocCitation(entry) : '',
  };
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Safety net for the "never name the source in student-facing text" rule: strips lead-ins such as
 * "According to <book>," / "Based on Chapter 3," / "As discussed in the textbook,".
 */
function scrubSourceMentions(text, ctx) {
  if (!text || typeof text !== 'string') return text;
  const titles = (ctx?.all || []).map((r) => String(r.title || '').trim()).filter((t) => t.length >= 4);
  const refWords = [
    'the (?:course )?(?:text ?book|reference|reading|module|book|lecture notes?)',
    '(?:chapter|ch\\.|section|sec\\.|unit|lesson)\\s*[\\dIVX]+(?:\\.[\\d]+)*(?:\\s+of\\s+the\\s+(?:text ?book|book|reference))?',
    ...titles.map((t) => `["“]?${escapeRegex(t)}["”]?`),
  ];
  const leadIn = new RegExp(
    `(^|[\\n.!?]\\s*)(?:according to|based on|as (?:discussed|described|defined|explained|presented|stated) in|in|from|per|referring to)\\s+(?:${refWords.join('|')})\\s*[,:;-]\\s*([a-z])?`,
    'gi',
  );
  return text.replace(leadIn, (m, pre, ch) => pre + (ch ? ch.toUpperCase() : ''));
}

module.exports = {
  loadTosReferenceContext,
  hasReferences,
  buildSuggestReferenceBlock,
  buildAuditReferenceBlock,
  resolveItemSource,
  scrubSourceMentions,
};
