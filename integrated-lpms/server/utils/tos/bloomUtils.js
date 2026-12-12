'use strict';

/**
 * COAEP Bloom's Taxonomy Extraction & Allowed Cognitive Level Rules
 *
 * Real UNC COAEP files prefix each CO and ILO statement with its Bloom's level, e.g.:
 *   "[UNDERSTANDING] Explain fundamental Java syntax..."
 *   "[ANALYZING] Analyze relational database schemas..."
 *   "[CREATING] Build a fully functional..."
 *
 * Rule (Dean consultation):
 *   - For any ILO with an extracted Bloom's level L (or explicit bloom_level column),
 *     the allowed Bloom's options in TOS are [1 level below L, L] (or ['Remembering'] for Remembering).
 *   - Fallback when an older/seeded ILO has no [BLOOM] tag yet:
 *     ILO1 -> ['Remembering', 'Understanding']
 *     ILO2 -> ['Applying', 'Analyzing']
 *     ILO3 -> ['Evaluating', 'Creating']
 */

const BLOOM_ORDER = [
  'Remembering',
  'Understanding',
  'Applying',
  'Analyzing',
  'Evaluating',
  'Creating',
];

const BLOOM_SYNONYMS = {
  remember: 'Remembering',
  remembering: 'Remembering',
  recall: 'Remembering',
  knowledge: 'Remembering',
  understand: 'Understanding',
  understanding: 'Understanding',
  comprehension: 'Understanding',
  apply: 'Applying',
  applying: 'Applying',
  application: 'Applying',
  analyze: 'Analyzing',
  analyse: 'Analyzing',
  analyzing: 'Analyzing',
  analysing: 'Analyzing',
  analysis: 'Analyzing',
  evaluate: 'Evaluating',
  evaluating: 'Evaluating',
  evaluation: 'Evaluating',
  create: 'Creating',
  creating: 'Creating',
  creation: 'Creating',
  synthesis: 'Creating',
};

const LEADING_BLOOM_RE = /^\s*[\[(]\s*([A-Za-z]+)\s*[\])]\s*[:\-–—]?\s*/;

function normalizeBloomLevel(raw) {
  if (!raw) return null;
  const key = String(raw).trim().toLowerCase();
  return BLOOM_SYNONYMS[key] || null;
}

/**
 * Extracts a leading [BLOOM] / (BLOOM) tag from a CO or ILO statement (or uses explicitBloomLevel).
 * Returns { bloomLevel: string | null, cleanDescription: string }.
 */
function extractBloomTag(description = '', explicitBloomLevel = null) {
  const rawDesc = String(description || '').trim();
  const explicit = normalizeBloomLevel(explicitBloomLevel);

  const m = rawDesc.match(LEADING_BLOOM_RE);
  if (m) {
    const parsed = normalizeBloomLevel(m[1]);
    if (parsed) {
      const cleaned = rawDesc.slice(m[0].length).trim() || rawDesc;
      return {
        bloomLevel: explicit || parsed,
        cleanDescription: cleaned,
      };
    }
  }

  return {
    bloomLevel: explicit,
    cleanDescription: rawDesc,
  };
}

/**
 * Returns allowed cognitive levels for an ILO:
 *   - If bloomLevel is known: [BLOOM_ORDER[idx - 1], BLOOM_ORDER[idx]] (or ['Remembering'] for Remembering)
 *   - Otherwise falls back to IED positional defaults (ILO1 -> R/U, ILO2 -> Ap/An, ILO3 -> Ev/Cr)
 */
function getAllowedCognitiveLevels(iloInput) {
  let bloomLevel = null;
  let iloLabel = '';

  if (typeof iloInput === 'string') {
    const asBloom = normalizeBloomLevel(iloInput);
    if (asBloom) {
      bloomLevel = asBloom;
    } else {
      iloLabel = iloInput.trim().toUpperCase();
    }
  } else if (iloInput && typeof iloInput === 'object') {
    bloomLevel = normalizeBloomLevel(iloInput.bloomLevel || iloInput.bloom_level);
    if (!bloomLevel && iloInput.description) {
      bloomLevel = extractBloomTag(iloInput.description).bloomLevel;
    }
    if (iloInput.id && /^ILO\d+$/i.test(String(iloInput.id))) {
      iloLabel = String(iloInput.id).toUpperCase();
    } else if (iloInput.iloNumber) {
      iloLabel = `ILO${iloInput.iloNumber}`;
    } else if (iloInput.ied_level || iloInput.iedLevel) {
      const ied = String(iloInput.ied_level || iloInput.iedLevel).toUpperCase();
      if (ied === 'I') iloLabel = 'ILO1';
      else if (ied === 'E') iloLabel = 'ILO2';
      else if (ied === 'D') iloLabel = 'ILO3';
    }
  }

  if (bloomLevel) {
    const idx = BLOOM_ORDER.indexOf(bloomLevel);
    if (idx === 0) return ['Remembering'];
    if (idx > 0) return [BLOOM_ORDER[idx - 1], BLOOM_ORDER[idx]];
  }

  if (iloLabel === 'ILO1') return ['Remembering', 'Understanding'];
  if (iloLabel === 'ILO2') return ['Applying', 'Analyzing'];
  if (iloLabel === 'ILO3') return ['Evaluating', 'Creating'];
  return [...BLOOM_ORDER];
}

/**
 * Splits totalTosPoints across COs proportionally by each CO's graded hours.
 * Example: Midterm 18h vs 20h (total 38h) on 100 pts -> [47, 53].
 * Example: Finals 20h vs 20h (total 40h) on 100 pts -> [50, 50].
 */
function distributeCoPointsByHours(totalPoints, coHoursList = [], minPerCoList = []) {
  const n = coHoursList.length;
  if (n === 0) return [];
  const total = Math.max(0, Math.round(Number(totalPoints) || 0));
  if (total <= 0) return Array(n).fill(0);

  const hours = coHoursList.map((h) => Math.max(0, Number(h) || 0));
  const hourSum = hours.reduce((s, v) => s + v, 0);
  const counts = Array(n).fill(0);

  if (hourSum > 0) {
    let running = 0;
    for (let i = 0; i < n; i++) {
      if (i < n - 1) {
        const alloc = Math.round((hours[i] / hourSum) * total);
        counts[i] = alloc;
        running += alloc;
      } else {
        counts[i] = total - running;
      }
    }
  } else {
    const base = Math.floor(total / n);
    const rem = total % n;
    for (let i = 0; i < n; i++) {
      counts[i] = base + (i < rem ? 1 : 0);
    }
  }

  // Respect per-CO minimum (e.g., at least 1 pt per ILO) when total allows
  const mins = Array.from({ length: n }, (_, i) => Math.max(0, Number(minPerCoList[i]) || 0));
  const minSum = mins.reduce((s, v) => s + v, 0);
  if (minSum > 0 && total >= minSum && counts.some((c, i) => c < mins[i])) {
    for (let i = 0; i < n; i++) {
      if (counts[i] < mins[i]) counts[i] = mins[i];
    }
    let diff = total - counts.reduce((s, v) => s + v, 0);
    while (diff !== 0) {
      if (diff > 0) {
        counts[n - 1] += 1;
        diff -= 1;
      } else {
        let maxIdx = -1;
        let maxSlack = 0;
        for (let i = 0; i < n; i++) {
          const slack = counts[i] - mins[i];
          if (slack > maxSlack) {
            maxSlack = slack;
            maxIdx = i;
          }
        }
        if (maxIdx >= 0) {
          counts[maxIdx] -= 1;
          diff += 1;
        } else {
          break;
        }
      }
    }
  }

  return counts;
}

module.exports = {
  BLOOM_ORDER,
  normalizeBloomLevel,
  extractBloomTag,
  getAllowedCognitiveLevels,
  distributeCoPointsByHours,
};
