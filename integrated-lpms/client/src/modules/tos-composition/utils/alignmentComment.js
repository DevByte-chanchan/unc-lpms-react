export const ALIGNMENT_TAG_OPTIONS = [
    { key: 'co', label: 'CO', fullName: 'Course Outcome' },
    { key: 'ilo', label: 'ILO', fullName: 'Intended Learning Outcome' },
    { key: 'topics', label: 'Topics', fullName: 'Syllabus Topics' },
    { key: 'bloom', label: "Bloom's", fullName: "Bloom's Level" },
    { key: 'scoring', label: 'Scoring', fullName: 'Scoring Rigor & Points' },
];

export const ALIGNMENT_TAG_KEYS = new Set(ALIGNMENT_TAG_OPTIONS.map(o => o.key));

export const ALIGNMENT_TAG_LABELS = Object.fromEntries(
    ALIGNMENT_TAG_OPTIONS.map(o => [o.key, o.label])
);

export const ALIGNMENT_TAG_FULL = Object.fromEntries(
    ALIGNMENT_TAG_OPTIONS.map(o => [o.key, o.fullName])
);

const ALIGN_PREFIX = 'align:';

export function normalizeAlignmentTag(raw) {
    const k = String(raw || '').trim().toLowerCase();
    return ALIGNMENT_TAG_KEYS.has(k) ? k : '';
}

export function encodeCommentType(itemType = '', alignmentTag = '') {
    const cleanItem = String(itemType || '').trim();
    const cleanTag = normalizeAlignmentTag(alignmentTag);
    if (cleanItem && cleanTag) return `${cleanItem}|${ALIGN_PREFIX}${cleanTag}`;
    if (cleanTag) return `${ALIGN_PREFIX}${cleanTag}`;
    return cleanItem;
}

export function parseCommentType(rawType = '') {
    const raw = String(rawType || '').trim();
    if (!raw) return { itemType: '', alignmentTag: '' };
    const parts = raw.split('|').map(p => p.trim()).filter(Boolean);
    let itemType = '';
    let alignmentTag = '';
    for (const part of parts) {
        if (part.toLowerCase().startsWith(ALIGN_PREFIX)) {
            const candidate = normalizeAlignmentTag(part.slice(ALIGN_PREFIX.length));
            if (candidate) alignmentTag = candidate;
        } else if (!itemType) {
            itemType = part;
        }
    }
    return { itemType, alignmentTag };
}

function ensureSentenceEnd(str) {
    const trimmed = String(str || '').replace(/\s+/g, ' ').trim();
    if (!trimmed) return '';
    return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export function buildFindingCommentDraft(finding) {
    if (!finding) return '';
    const msg = String(finding.message || '').replace(/\s+/g, ' ').trim();
    const suggestion = String(finding.suggestion || '')
        .replace(/^[→\-•\s]+/, '')
        .replace(/\s+/g, ' ')
        .trim();
    const tagged = String(finding.taggedBloom || finding.currentBloom || '').trim();
    const detected = String(finding.detectedBloom || finding.suggestedBloom || '').trim();

    const parts = [];
    if (msg) {
        parts.push(ensureSentenceEnd(msg));
    } else if (tagged && detected && tagged !== detected) {
        parts.push(`Currently aligns with ${detected} rather than ${tagged}.`);
    }
    if (suggestion && (!msg || !msg.toLowerCase().includes(suggestion.toLowerCase().slice(0, 32)))) {
        parts.push(ensureSentenceEnd(suggestion));
    }
    return parts.join(' ').trim();
}

function normStr(v) {
    return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Resolve an AI alignment finding target string ("Item 2", "Criterion 1", "Output Instructions",
 * "Scoring Rubric", filename, or ILO-level general) to the concrete commentable target.
 */
export function resolveFindingTarget({
    finding,
    co = null,
    ilo = null,
    iloBuilderItems = [],
    iloFiles = [],
    outputCriteria = [],
    outputSpec = null,
    outcomeData = [],
}) {
    const rawTarget = String(finding?.target || '').trim();
    const tLow = normStr(rawTarget);
    const outTitleLow = normStr(outputSpec?.title);

    // 1. Performance / Output section targets
    if (
        tLow === 'output instructions' ||
        tLow === 'output instruction' ||
        tLow === 'performance / output' ||
        tLow === 'output guide' ||
        tLow === 'student instructions' ||
        (outTitleLow && tLow === outTitleLow)
    ) {
        return { kind: 'output_section', outputSection: 'instructions' };
    }
    if (
        tLow === 'scoring rubric' ||
        tLow === 'rubric' ||
        tLow === 'output rubric'
    ) {
        return { kind: 'output_section', outputSection: 'rubric' };
    }

    // 2. Output Rubric Criterion ("Criterion 2" or criterion name)
    if (Array.isArray(outputCriteria) && outputCriteria.length > 0) {
        const scopedCriteria = co && ilo
            ? outputCriteria.filter(c => c.co === co.co && c.ilo === ilo.id)
            : outputCriteria;
        const critMatch = rawTarget.match(/\bcriterion\s*#?\s*(\d+)\b/i);
        if (critMatch) {
            const idx = Number(critMatch[1]) - 1;
            const picked = scopedCriteria[idx] || outputCriteria[idx] || null;
            if (picked) {
                const pickedCo = outcomeData.find(c => c.co === picked.co) || co || { co: picked.co };
                const pickedIlo = pickedCo?.ilos?.find(i => i.id === picked.ilo) || ilo || { id: picked.ilo };
                return { kind: 'row', row: picked, co: pickedCo, ilo: pickedIlo, att: null };
            }
        }
        if (tLow) {
            const byName = scopedCriteria.find(c => {
                const nm = normStr(c.details?.criterionName || c.instruction);
                return nm && (tLow === nm || tLow.includes(nm) || nm.includes(tLow));
            }) || outputCriteria.find(c => {
                const nm = normStr(c.details?.criterionName || c.instruction);
                return nm && (tLow === nm || tLow.includes(nm));
            });
            if (byName) {
                const pickedCo = outcomeData.find(c => c.co === byName.co) || co || { co: byName.co };
                const pickedIlo = pickedCo?.ilos?.find(i => i.id === byName.ilo) || ilo || { id: byName.ilo };
                return { kind: 'row', row: byName, co: pickedCo, ilo: pickedIlo, att: null };
            }
        }
    }

    // 3. In-app written builder Item ("Item 2" / "Task 2" / "Question 2")
    if (Array.isArray(iloBuilderItems) && iloBuilderItems.length > 0) {
        const itemMatch = rawTarget.match(/\b(?:item|task|question)\s*#?\s*(\d+)\b/i);
        if (itemMatch) {
            const idx = Number(itemMatch[1]) - 1;
            const picked = iloBuilderItems[idx] || null;
            if (picked) {
                return { kind: 'row', row: picked, co, ilo, att: null };
            }
        }
        if (tLow) {
            const byTitle = iloBuilderItems.find(it => {
                const title = normStr(it.details?.title);
                return title && (tLow === title || tLow.includes(title));
            });
            if (byTitle) {
                return { kind: 'row', row: byTitle, co, ilo, att: null };
            }
        }
    }

    // 4. Uploaded assessment file
    if (Array.isArray(iloFiles) && iloFiles.length > 0 && tLow) {
        const matchedFile = iloFiles.find(att => {
            const fn = normStr(att.filename);
            return fn && (fn === tLow || tLow.includes(fn) || fn.includes(tLow));
        });
        if (matchedFile) {
            return { kind: 'file', att: matchedFile, co, ilo };
        }
    }

    // 5. General ILO-level fallback
    return { kind: 'ilo', co, ilo };
}

/**
 * Checks whether an open comment already exists for the given resolved target + alignment category.
 */
export function isTargetFindingCommented({ resolvedTarget, category, openComments = [], co = null, ilo = null }) {
    if (!Array.isArray(openComments) || openComments.length === 0) return false;
    const cat = normalizeAlignmentTag(category);
    return openComments.some(c => {
        if (!c || c.resolved) return false;
        const s = c.scope || {};
        const cTag = normalizeAlignmentTag(s.alignmentTag || parseCommentType(c.type).alignmentTag);
        if (cat && cTag !== cat) return false;

        if (resolvedTarget?.kind === 'output_section') {
            const outSec = s.outputSection || (
                s.cognitiveLevel === 'Output Instructions'
                    ? 'instructions'
                    : (s.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
            );
            return outSec === resolvedTarget.outputSection;
        }
        if (resolvedTarget?.kind === 'row' && resolvedTarget.row) {
            const rowId = s.assessmentItemId || s.rowId;
            return rowId != null && String(rowId) === String(resolvedTarget.row.id);
        }
        if (resolvedTarget?.kind === 'file' && resolvedTarget.att) {
            const matchesId = s.fileId && Number(s.fileId) === Number(resolvedTarget.att.id);
            const matchesName = s.filename && normStr(s.filename) === normStr(resolvedTarget.att.filename) && s.co === (resolvedTarget.co?.co || co?.co) && s.ilo === (resolvedTarget.ilo?.id || ilo?.id);
            return Boolean(!s.assessmentItemId && !s.rowId && (matchesId || matchesName));
        }
        const targetCo = resolvedTarget?.co?.co || co?.co || '';
        const targetIlo = resolvedTarget?.ilo?.id || ilo?.id || '';
        return Boolean(
            targetCo &&
            targetIlo &&
            s.co === targetCo &&
            s.ilo === targetIlo &&
            !s.assessmentItemId &&
            !s.rowId &&
            !s.fileId &&
            !s.filename &&
            !s.outputSection
        );
    });
}
