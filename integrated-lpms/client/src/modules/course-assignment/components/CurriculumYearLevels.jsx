/**
 * Course Offerings → which curriculum revision each year level follows in this term
 * ("1st Year · Rev 5 · CMO …", "2nd–4th Year · Rev 4 · CMO …"), and the Program
 * Head's "Curriculum per year level" (four dropdowns, current or upcoming term only).
 * server/services/curriculumService.js does the rest: changing a year level rewrites
 * its courses from that revision (undoable).
 */
import React from 'react';
import { Layers, ChevronDown, ChevronUp } from 'react-feather';
import { Bone, Loading, ShimmerProgressBar } from './LoadingSkeleton.jsx';
import { CurriculaAPI } from '../services/api.js';

const SLATE9 = '#0F172A';
const SLATE7 = '#334155';
const SLATE5 = '#64748B';
const SLATE2 = '#E2E8F0';
const ORD = ['', '1st', '2nd', '3rd', '4th'];

const CurriculumYearLevels = ({ programId, periodId, refreshKey, onChanged }) => {
  const [data, setData] = React.useState(null);
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState({});
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState(null);
  // Which program + term the summary was last read for: until it matches, pill-shaped placeholders.
  const [loadedFor, setLoadedFor] = React.useState(null);
  const key = programId + '|' + periodId;

  const load = React.useCallback(() => {
    if (!programId || !periodId) { setData(null); return; }
    CurriculaAPI.get(programId, periodId)
      .then((d) => { setData(d); setDraft(d.mapping || {}); })
      .catch(() => setData(null))
      .finally(() => setLoadedFor(programId + '|' + periodId));
  }, [programId, periodId]);
  React.useEffect(() => { load(); }, [load, refreshKey]);

  if (programId && periodId && loadedFor !== key && !data) {
    return (
      <div style={{ marginTop: 8 }}>
        <Loading label="Loading the curriculum per year level">
          <div aria-hidden="true" style={{ display: 'flex', gap: 6 }}>
            <Bone w={190} h={24} style={{ borderRadius: 9999 }} /><Bone w={170} h={24} style={{ borderRadius: 9999 }} />
          </div>
        </Loading>
      </div>
    );
  }
  if (!data || !data.revisions || !data.revisions.length) return null;
  const dirty = [1, 2, 3, 4].some((y) => String(draft[y] || '') !== String((data.mapping || {})[y] || ''));
  const save = async () => {
    setSaving(true); setError(null);
    try {
      const d = await CurriculaAPI.setMapping(programId, periodId, draft);
      setData(d); setDraft(d.mapping || {});
      if (onChanged) onChanged(d);
    } catch (err) {
      setError(err.message || 'Could not change the curriculum per year level.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {(data.summary || []).map((g) => (
          <span key={g.years} title={g.effective_term ? 'Effective ' + g.effective_term : undefined}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, padding: '3px 10px', borderRadius: 9999, background: '#F8FAFC', border: '1px solid ' + SLATE2, color: SLATE7 }}>
            <Layers size={12} color={SLATE5} />
            <strong style={{ color: SLATE9 }}>{g.years}</strong> · {g.revision}{g.cmo ? ' · ' + g.cmo : ''}
          </span>
        ))}
        {data.editable && (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600, color: SLATE9, background: 'transparent', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
            Curriculum per year level {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        )}
      </div>
      {open && data.editable && (
        <div style={{ marginTop: 8, padding: 12, border: '1px solid ' + SLATE2, borderRadius: 10, background: '#FFFFFF', maxWidth: 640 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
            {[1, 2, 3, 4].map((y) => (
              <label key={y} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: SLATE5, fontWeight: 600 }}>
                {ORD[y]} Year
                <select value={draft[y] || ''} onChange={(e) => setDraft((d) => ({ ...d, [y]: Number(e.target.value) }))}
                  style={{ height: 32, borderRadius: 8, border: '1px solid #D1D5DB', padding: '0 8px', fontSize: 13, color: SLATE9 }}>
                  {data.revisions.map((r) => (
                    <option key={r.curriculum_id} value={r.curriculum_id}>{r.label}{r.cmo ? ' · ' + r.cmo : ''}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
            <button type="button" onClick={save} disabled={!dirty || saving}
              style={{ height: 32, padding: '0 14px', borderRadius: 8, border: 'none', background: '#18191A', color: '#FFFFFF', fontWeight: 600, fontSize: 13, cursor: dirty && !saving ? 'pointer' : 'not-allowed', opacity: dirty && !saving ? 1 : 0.5 }}>
              {saving && <ShimmerProgressBar inline width={28} label="Saving the curriculum per year level" style={{ marginRight: 8 }} />}
              {saving ? 'Saving…' : 'Save'}
            </button>
            <span style={{ fontSize: 12, color: SLATE5 }}>This term only. A changed year level's courses are taken from its revision.</span>
          </div>
          {error && <div role="alert" style={{ color: '#B91C1C', fontSize: 12, marginTop: 6 }}>{error}</div>}
        </div>
      )}
    </div>
  );
};

export default CurriculumYearLevels;
