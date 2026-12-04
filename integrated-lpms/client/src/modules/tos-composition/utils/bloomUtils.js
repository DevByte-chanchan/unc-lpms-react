/**
 * Client mirror of COAEP Bloom's Taxonomy extraction, allowed-level rules,
 * and shared CO-hours / ILO-(hours × %) point distribution math.
 */

export const BLOOM_ORDER = [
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

export function normalizeBloomLevel(raw) {
  if (!raw) return null;
  const key = String(raw).trim().toLowerCase();
  return BLOOM_SYNONYMS[key] || null;
}

export function extractBloomTag(description = '', explicitBloomLevel = null) {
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
 * Allowed Bloom's levels for an ILO:
 *   - If COAEP Bloom's level is known: [1 level below, extracted level] (or ['Remembering'] for Remembering)
 *   - Otherwise falls back cleanly to ILO1 -> R/U, ILO2 -> Ap/An, ILO3 -> Ev/Cr
 */
export function getAllowedCognitiveLevels(iloInput) {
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
    if (Array.isArray(iloInput.allowedCognitiveLevels) && iloInput.allowedCognitiveLevels.length > 0) {
      return iloInput.allowedCognitiveLevels;
    }
    bloomLevel = normalizeBloomLevel(iloInput.bloomLevel || iloInput.bloom_level);
    if (!bloomLevel && iloInput.description) {
      bloomLevel = extractBloomTag(iloInput.description).bloomLevel;
    }
    if (iloInput.id && /^ILO\d+$/i.test(String(iloInput.id))) {
      iloLabel = String(iloInput.id).toUpperCase();
    } else if (iloInput.iloNumber) {
      iloLabel = `ILO${iloInput.iloNumber}`;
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
 * Step A: Split total TOS points across COs proportionally by each CO's graded hours.
 *   Midterm 18h vs 20h on 100 pts -> [47, 53]
 *   Finals  20h vs 20h on 100 pts -> [50, 50]
 */
export function distributeCoPointsByHours(totalPoints, coHoursList = [], minPerCoList = []) {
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

/**
 * Step B: Distribute a CO's total points across its ILOs using (hours × percentage) weights.
 */
export function distributeIloPointsByHoursAndPct(ilos = [], coTotalPoints = 0) {
  const newIlos = ilos.map((ilo) => ({ ...ilo }));
  const total = Math.max(0, Math.round(Number(coTotalPoints) || 0));
  if (total <= 0 || newIlos.length === 0) {
    newIlos.forEach((ilo) => { ilo.items = 0; });
    return newIlos;
  }

  const weights = newIlos.map((ilo) => (Number(ilo.hours) || 0) * (Number(ilo.percentage) || 0));
  const weightSum = weights.reduce((s, w) => s + w, 0);

  if (weightSum > 0) {
    let runningSum = 0;
    newIlos.forEach((ilo, idx) => {
      if (idx < newIlos.length - 1) {
        const allocated = Math.round((weights[idx] / weightSum) * total);
        ilo.items = allocated;
        runningSum += allocated;
      } else {
        ilo.items = total - runningSum;
      }
    });
  } else {
    const even = Math.floor(total / newIlos.length);
    let runningSum = 0;
    newIlos.forEach((ilo, idx) => {
      if (idx < newIlos.length - 1) {
        ilo.items = even;
        runningSum += even;
      } else {
        ilo.items = total - runningSum;
      }
    });
  }

  if (newIlos.some((ilo) => ilo.items < 1) && total >= newIlos.length) {
    newIlos.forEach((ilo) => { if (ilo.items < 1) ilo.items = 1; });
    let diff = total - newIlos.reduce((s, ilo) => s + (ilo.items || 0), 0);
    while (diff !== 0) {
      if (diff > 0) {
        newIlos[newIlos.length - 1].items += 1;
        diff -= 1;
      } else {
        let maxIdx = -1;
        let maxVal = 1;
        newIlos.forEach((ilo, idx) => {
          if (ilo.items > maxVal) {
            maxVal = ilo.items;
            maxIdx = idx;
          }
        });
        if (maxIdx >= 0) {
          newIlos[maxIdx].items -= 1;
          diff += 1;
        } else {
          break;
        }
      }
    }
  }

  return newIlos;
}

/**
 * Compute default Finals Mixed ILO modes map from outcomes list and a preset:
 *   - 'preset1' / 'preset_1': ILO1 = written, ILO2 & ILO3 = output (across CO3 & CO4)
 *   - 'preset2' / 'preset_2': ILO1 & ILO2 = written, ILO3 = output (across CO3 & CO4)
 * Accepts either (preset, outcomes) or (outcomes, preset).
 */
export function buildPresetIloModes(arg1, arg2) {
  let preset = 'preset1';
  let outcomes = [];
  if (Array.isArray(arg1)) {
    outcomes = arg1;
    preset = String(arg2 || 'preset1');
  } else {
    preset = String(arg1 || 'preset1');
    outcomes = Array.isArray(arg2) ? arg2 : [];
  }
  const isPreset2 = preset === 'preset2' || preset === 'preset_2';
  const byIloId = {};
  (outcomes || []).forEach((co) => {
    (co.ilos || []).forEach((ilo, idx) => {
      const key = String(ilo.iloDbId || ilo.id);
      byIloId[key] = isPreset2
        ? (idx >= 2 ? 'output' : 'written')
        : (idx >= 1 ? 'output' : 'written');
    });
  });
  return byIloId;
}

/**
 * Determine which mode ('written' | 'output') an ILO belongs to.
 * Supports both:
 *   - getIloEffectiveMode(effectiveFormat, iloModes, iloIdOrObj)
 *   - getIloEffectiveMode({ examPeriod, assessmentFormat, iloModes, ilo })
 */
export function getIloEffectiveMode(arg1, iloModesArg = null, iloIdArg = null) {
  let effectiveFormat = 'written';
  let iloModes = iloModesArg;
  let iloRef = iloIdArg;

  if (arg1 && typeof arg1 === 'object') {
    const isFinals = String(arg1.examPeriod || 'Finals').toLowerCase().startsWith('final');
    effectiveFormat = isFinals ? (arg1.assessmentFormat || 'written') : 'written';
    iloModes = arg1.iloModes || null;
    iloRef = arg1.ilo || null;
  } else {
    effectiveFormat = String(arg1 || 'written');
  }

  if (effectiveFormat === 'output') return 'output';
  if (effectiveFormat === 'mixed') {
    const map = iloModes?.byIloId || iloModes || {};
    const key = iloRef && typeof iloRef === 'object'
      ? String(iloRef.iloDbId || iloRef.id || '')
      : String(iloRef || '');
    if (key && (map[key] === 'output' || map[key] === 'written')) {
      return map[key];
    }
    if (iloRef && typeof iloRef === 'object') {
      const num = Number(iloRef.iloNumber) || Number(String(iloRef.id || '').replace(/\D/g, '')) || 1;
      return num >= 2 ? 'output' : 'written';
    }
    return 'written';
  }
  return 'written';
}

/**
 * Filter a list of items to only those belonging to the active mode & active ILO assignments.
 * Supports both:
 *   - filterActiveModeItems(items, effectiveFormat, iloModes)
 *   - filterActiveModeItems(items, { examPeriod, assessmentFormat, iloModes, outcomes })
 */
export function filterActiveModeItems(items = [], formatOrOpts = 'written', iloModesArg = null) {
  let effectiveFormat = 'written';
  let iloModes = iloModesArg;
  let outcomes = [];

  if (formatOrOpts && typeof formatOrOpts === 'object') {
    const isFinals = String(formatOrOpts.examPeriod || 'Finals').toLowerCase().startsWith('final');
    effectiveFormat = isFinals ? (formatOrOpts.assessmentFormat || 'written') : 'written';
    iloModes = formatOrOpts.iloModes || null;
    outcomes = Array.isArray(formatOrOpts.outcomes) ? formatOrOpts.outcomes : [];
  } else {
    effectiveFormat = String(formatOrOpts || 'written');
  }

  const modeByIloDbId = new Map();
  const modeByCoIlo = new Map();
  outcomes.forEach((co) => {
    (co.ilos || []).forEach((ilo) => {
      const m = getIloEffectiveMode(effectiveFormat, iloModes, ilo);
      if (ilo.iloDbId) modeByIloDbId.set(Number(ilo.iloDbId), m);
      modeByCoIlo.set(`${co.co}|${ilo.id}`, m);
    });
  });

  return (items || []).filter((item) => {
    const bucket = (item.modeBucket === 'output' || item.itemType === 'output_criterion') ? 'output' : 'written';
    if (effectiveFormat === 'written') return bucket === 'written';
    if (effectiveFormat === 'output') return bucket === 'output';
    // Mixed: item must match the mode assigned to its ILO
    const iloMode = (item.iloId && modeByIloDbId.get(Number(item.iloId)))
      || (item.co && item.ilo && modeByCoIlo.get(`${item.co}|${item.ilo}`))
      || (item.iloId ? getIloEffectiveMode('mixed', iloModes, item.iloId) : 'written');
    return bucket === iloMode;
  });
}
