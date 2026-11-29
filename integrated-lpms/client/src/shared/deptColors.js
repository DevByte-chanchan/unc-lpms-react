// One colour per department, used by the OVPAA charts.
// Keyed by department code; a few older or alternate codes map to the same colour.
export const DEPT_COLORS = {
  SNAHS: '#EC4899', // Nursing & Allied Health Sciences: pink
  CEA: '#EAB308',   // Engineering & Architecture: yellow
  SCIS: '#F97316',  // Computer & Information Sciences: orange
  SBA: '#16A34A',   // Business & Accountancy: green
  CJE: '#6B7280',   // Criminal Justice Education: gray
  STE: '#2563EB',   // Teacher Education: blue
  SSNS: '#DC2626',  // Social & Natural Sciences: red
};

const ALIASES = { COE: 'STE', CTE: 'STE', CCJE: 'CJE', CRIM: 'CJE', SON: 'SNAHS', CON: 'SNAHS', COENG: 'CEA', CBA: 'SBA', CCS: 'SCIS', SAS: 'SSNS' };

const FALLBACK = '#94A3B8';

/** The department's colour from its code (case-insensitive), or a neutral grey. */
export function deptColor(code) {
  const c = String(code || '').trim().toUpperCase();
  return DEPT_COLORS[c] || DEPT_COLORS[ALIASES[c]] || FALLBACK;
}

/** hex mixed with white; amount 0 = hex, 1 = white. */
export function tint(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (v) => Math.round(v + (255 - v) * amount);
  const r = mix((n >> 16) & 255), g = mix((n >> 8) & 255), b = mix(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}
