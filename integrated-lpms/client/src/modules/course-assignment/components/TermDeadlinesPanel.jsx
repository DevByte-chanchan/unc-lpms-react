/**
 * Academic Terms → Deadlines (VPAA): how many days before the school calendar's
 * dates each item is due, per term, and the dates that gives.
 *
 *   Learning plan   approved N days before Start of classes
 *   TOS             N days before the Midterm and the Final exam
 *   Questionnaire   N days before the Midterm and the Final exam
 *   Program Head review window (guidance: "submit by … , approved by …")
 *
 * A new term starts with the previous term's numbers. The dates are worked out by
 * the server from the term's calendar dates (server/services/termDueDates.js); a
 * missing calendar date is said, never guessed. Late items stay editable everywhere:
 * they are only marked Overdue.
 */
import React from 'react';
import { Calendar, Save, AlertTriangle } from 'react-feather';
import { TermDeadlinesAPI } from '../services/api.js';
import { formatPeriodLabel } from '../services/periodLabel.js';

const SLATE900 = '#0F172A';
const SLATE700 = '#334155';
const SLATE500 = '#64748B';
const SLATE200 = '#E2E8F0';

const fmt = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const FIELDS = [
  { key: 'learning_plan', label: 'Learning plan', hint: 'approved this many days before Start of classes' },
  { key: 'tos', label: 'TOS', hint: 'due this many days before the Midterm and the Final exam' },
  { key: 'questionnaire', label: 'Questionnaire', hint: 'due this many days before the Midterm and the Final exam' },
  { key: 'program_head_review', label: 'Program Head review window', hint: 'days the Program Head has to approve (guidance)' },
];

const TermDeadlinesPanel = ({ terms }) => {
  const list = (terms || []).filter(Boolean);
  const [termId, setTermId] = React.useState(list[0] ? list[0].id : null);
  const [data, setData] = React.useState(null);
  const [draft, setDraft] = React.useState({});
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    if (!termId && list[0]) setTermId(list[0].id);
  }, [list, termId]);

  const load = React.useCallback(() => {
    if (!termId) return;
    setError(null);
    TermDeadlinesAPI.get(termId)
      .then((d) => { setData(d); setDraft(d.settings || {}); })
      .catch((err) => setError(err.message || 'Could not load the deadlines.'));
  }, [termId]);
  React.useEffect(() => { load(); }, [load]);

  const dirty = data && FIELDS.some((f) => String(draft[f.key]) !== String(data.settings[f.key]));
  const save = async () => {
    setSaving(true); setError(null); setSaved(false);
    try {
      const d = await TermDeadlinesAPI.save(termId, draft);
      setData(d); setDraft(d.settings); setSaved(true);
    } catch (err) {
      setError(err.message || 'Could not save the deadlines.');
    } finally {
      setSaving(false);
    }
  };

  if (!list.length) return null;
  return (
    <div role="region" aria-labelledby="term-deadlines-title" style={{ flexShrink: 0, marginTop: 16, border: '1px solid ' + SLATE200, borderRadius: 14, background: '#FFFFFF', padding: 20, boxShadow: '0 1px 3px rgba(15,23,42,0.05)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h3 id="term-deadlines-title" style={{ margin: 0, fontSize: 16, fontWeight: 700, color: SLATE900 }}>Deadlines</h3>
          <div style={{ fontSize: 13, color: SLATE500, marginTop: 4 }}>
            In days before the school calendar's dates. Late items stay editable; they are only marked Overdue.
          </div>
        </div>
        {list.length > 1 && (
          <div role="tablist" aria-label="Term" style={{ display: 'inline-flex', gap: 4, background: '#F1F5F9', borderRadius: 10, padding: 3 }}>
            {list.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={t.id === termId} onClick={() => { setTermId(t.id); setSaved(false); }}
                style={{ border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', background: t.id === termId ? '#FFFFFF' : 'transparent', color: t.id === termId ? SLATE900 : SLATE500 }}>
                {formatPeriodLabel(t)}{t.status === 'Upcoming' ? ' (upcoming)' : ''}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <div role="alert" style={{ color: '#B91C1C', fontSize: 13, marginTop: 10 }}>{error}</div>}
      {!data && !error && <div style={{ color: SLATE500, fontSize: 13, marginTop: 12 }}>Loading…</div>}

      {data && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20, marginTop: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {FIELDS.map((f) => (
              <label key={f.key} style={{ display: 'grid', gridTemplateColumns: '1fr 84px', gap: 10, alignItems: 'center' }}>
                <span>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: SLATE900 }}>{f.label}</span>
                  <span style={{ display: 'block', fontSize: 12, color: SLATE500 }}>{f.hint}</span>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <input type="number" min={0} max={120} step={1} value={draft[f.key] ?? ''} aria-label={f.label + ' (days)'}
                    onChange={(e) => { setDraft((d) => ({ ...d, [f.key]: e.target.value })); setSaved(false); }}
                    style={{ width: 56, height: 32, border: '1px solid #D1D5DB', borderRadius: 8, padding: '0 8px', fontSize: 14 }} />
                  <span style={{ fontSize: 12, color: SLATE500 }}>days</span>
                </span>
              </label>
            ))}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button type="button" onClick={save} disabled={!dirty || saving}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 34, padding: '0 14px', borderRadius: 8, border: 'none', background: '#18191A', color: '#FFFFFF', fontWeight: 600, fontSize: 13, cursor: dirty && !saving ? 'pointer' : 'not-allowed', opacity: dirty && !saving ? 1 : 0.5 }}>
                <Save size={14} /> {saving ? 'Saving…' : 'Save deadlines'}
              </button>
              {saved && <span role="status" style={{ fontSize: 13, color: '#047857' }}>Saved.</span>}
              {!saved && data.settings_source === 'previous' && <span style={{ fontSize: 12, color: SLATE500 }}>Copied from {data.copied_from}.</span>}
              {!saved && data.settings_source === 'default' && <span style={{ fontSize: 12, color: SLATE500 }}>Default values.</span>}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: SLATE500, marginBottom: 8 }}>Due dates for {data.term}</div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.items.map((i) => (
                <li key={i.item} style={{ border: '1px solid ' + SLATE200, borderRadius: 10, padding: '8px 12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 14, fontWeight: 600, color: SLATE900 }}>{i.label}</span>
                    <span style={{ fontSize: 14, fontWeight: 600, color: i.due_date ? SLATE900 : '#92400E', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      {i.due_date ? <><Calendar size={13} color={SLATE500} /> due {fmt(i.due_date)}</> : <><AlertTriangle size={13} /> no date</>}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: SLATE700, marginTop: 2 }}>
                    {i.missing || `${i.days_before} day${i.days_before === 1 ? '' : 's'} before ${i.anchor_label} (${fmt(i.anchor_date)})`}
                  </div>
                </li>
              ))}
            </ul>
            {data.review && data.review.submit_by && (
              <div style={{ fontSize: 13, color: SLATE700, marginTop: 10 }}>
                Guidance: submit the learning plan by <strong>{fmt(data.review.submit_by)}</strong>; the Program Head approves by <strong>{fmt(data.review.approve_by)}</strong>.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TermDeadlinesPanel;
