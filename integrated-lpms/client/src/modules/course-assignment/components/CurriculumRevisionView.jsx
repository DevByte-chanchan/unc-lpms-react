/**
 * Program Documents → Program of Study: a curriculum revision as uploaded with the
 * Program of Study workbook (server: GET /api/programs/:id/curricula/:cid): its
 * header, the (5) Summary of Changes, and the (7A)/(7B) Course Mapping, each course's
 * I / E / D under PO1…PO13. The course → PO mapping is the PROGRAM's; a course's own
 * CO–PO alignment (uploaded per course on the CO and PO tab) is separate and not changed.
 */
import React from 'react';
import { CurriculaAPI } from '../services/api.js';

const SLATE9 = '#0F172A';
const SLATE7 = '#334155';
const SLATE5 = '#64748B';
const SLATE2 = '#E2E8F0';
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th'];
const SEM = ['', '1st Sem', '2nd Sem', 'Summer'];
const MARK = { I: '#1D4ED8', E: '#047857', D: '#6D28D9' };

const CurriculumRevisionView = ({ programId }) => {
  const [list, setList] = React.useState(null);
  const [cid, setCid] = React.useState(null);
  const [rev, setRev] = React.useState(null);

  React.useEffect(() => {
    if (!programId) return;
    CurriculaAPI.get(programId, null)
      .then((d) => { const r = (d && d.revisions) || []; setList(r); setCid(r.length ? r[r.length - 1].curriculum_id : null); })
      .catch(() => setList([]));
  }, [programId]);
  React.useEffect(() => {
    if (!programId || !cid) { setRev(null); return; }
    CurriculaAPI.revision(programId, cid).then(setRev).catch(() => setRev(null));
  }, [programId, cid]);

  if (!list || !list.length) return null;
  const mapped = rev ? rev.courses.filter((c) => c.po_mapping && Object.keys(c.po_mapping).length) : [];
  const summary = rev && rev.summary_of_changes;
  return (
    <div style={{ marginTop: 20, border: '1px solid ' + SLATE2, borderRadius: 12, padding: 16, background: '#FFFFFF' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 16, fontWeight: 600, color: SLATE9 }}>Curriculum revision</div>
        {list.length > 1 && (
          <select value={cid || ''} onChange={(e) => setCid(Number(e.target.value))} aria-label="Revision"
            style={{ height: 32, borderRadius: 8, border: '1px solid #D1D5DB', padding: '0 8px', fontSize: 13 }}>
            {list.map((r) => <option key={r.curriculum_id} value={r.curriculum_id}>{r.label}{r.cmo ? ' · ' + r.cmo : ''}</option>)}
          </select>
        )}
      </div>
      {rev && (
        <>
          <div style={{ fontSize: 13, color: SLATE5, marginTop: 4 }}>
            {[rev.label, rev.cmo, rev.effective_term && 'Effective ' + rev.effective_term, rev.doc_control_no && 'Doc. Control No. ' + rev.doc_control_no, rev.source_file].filter(Boolean).join(' · ')}
          </div>

          {summary && summary.rows && summary.rows.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: SLATE5, marginBottom: 6 }}>Summary of changes (units)</div>
              <div style={{ overflowX: 'auto' }}>
                <div role="table" style={{ display: 'grid', gridTemplateColumns: `minmax(220px, 2fr) repeat(${summary.columns.length}, minmax(110px, 1fr))`, fontSize: 13, minWidth: 560 }}>
                  {['Courses', ...summary.columns].map((h) => <div key={h} role="columnheader" style={{ padding: '6px 8px', fontWeight: 600, color: SLATE5, borderBottom: '1px solid ' + SLATE2 }}>{h}</div>)}
                  {summary.rows.map((r) => (
                    <React.Fragment key={r.group}>
                      <div role="cell" style={{ padding: '6px 8px', color: SLATE9, fontWeight: /^total$/i.test(r.group) ? 700 : 500, borderBottom: '1px solid #F1F5F9' }}>{r.group}</div>
                      {summary.columns.map((h) => <div key={h} role="cell" style={{ padding: '6px 8px', color: SLATE7, borderBottom: '1px solid #F1F5F9' }}>{r.values[h] || '—'}</div>)}
                    </React.Fragment>
                  ))}
                </div>
              </div>
              {summary.notes && summary.notes.length > 0 && (
                <details style={{ marginTop: 8 }}>
                  <summary style={{ cursor: 'pointer', fontSize: 13, color: SLATE7, fontWeight: 600 }}>What changed</summary>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13, color: SLATE7 }}>{summary.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                </details>
              )}
            </div>
          )}

          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: SLATE5, marginBottom: 6 }}>Course mapping (course → program outcomes)</div>
            {mapped.length === 0 ? (
              <div style={{ fontSize: 13, color: SLATE5 }}>This revision has no course mapping yet. It comes from the Program of Study workbook's (7A)/(7B) Course Mapping sheets, uploaded on Course Offerings.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <div role="table" style={{ display: 'grid', gridTemplateColumns: `90px 110px minmax(200px, 2fr) repeat(${rev.program_outcomes.length}, 44px)`, fontSize: 12.5, minWidth: 420 + rev.program_outcomes.length * 44 }}>
                  {['Year', 'Code', 'Course', ...rev.program_outcomes].map((h) => <div key={h} role="columnheader" style={{ padding: '6px 6px', fontWeight: 600, color: SLATE5, borderBottom: '1px solid ' + SLATE2, textAlign: /^PO/.test(h) ? 'center' : 'left' }}>{h}</div>)}
                  {mapped.map((c) => (
                    <React.Fragment key={c.course_no}>
                      <div role="cell" style={{ padding: '5px 6px', color: SLATE5, borderBottom: '1px solid #F1F5F9' }}>{ORD[c.year_level] ? ORD[c.year_level] + ' · ' + (SEM[c.semester] || '') : '—'}</div>
                      <div role="cell" style={{ padding: '5px 6px', fontWeight: 600, color: SLATE9, borderBottom: '1px solid #F1F5F9' }}>{c.course_no}</div>
                      <div role="cell" style={{ padding: '5px 6px', color: SLATE7, borderBottom: '1px solid #F1F5F9' }}>{c.course_title}</div>
                      {rev.program_outcomes.map((po) => {
                        const m = (c.po_mapping || {})[po] || '';
                        return <div key={po} role="cell" style={{ padding: '5px 0', textAlign: 'center', fontWeight: 700, color: MARK[m] || SLATE7, borderBottom: '1px solid #F1F5F9' }}>{m}</div>;
                      })}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default CurriculumRevisionView;
