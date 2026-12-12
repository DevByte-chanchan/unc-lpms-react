/**
 * Program Documents → "Program of Study": the built-in course classifications
 * and descriptions of the Program Head's program (server/services/courseCatalog.js).
 *
 * They come with the system (read from the registrar's Program of Study), so the
 * Program Head never uploads them for Course Offerings. When the registrar issues a
 * new revision, uploading it here updates them: a preview first (new / changed /
 * unchanged per course), then Save, with Undo like every other upload. Only this
 * program's courses and the shared GE / PE / NSTP courses change.
 */
import React from 'react';
import { Loading, BlockSkeleton } from './LoadingSkeleton.jsx';
import { Upload, FileText, Search } from 'react-feather';
import SkeletonA from '../../submissions/layouts/SkeletonA.jsx';
import HeaderA from '../../submissions/components/HeaderA.jsx';
import pageStyles from '../../submissions/styles/ProgramHeadWorkspace.module.sass';
import UploadPreviewFlow from './UploadPreviewFlow.jsx';
import UndoUploadButton from './UndoUploadButton.jsx';
import { CatalogAPI } from '../services/api.js';
import { usePeriod } from '../services/period.jsx';
import CurriculumRevisionView from './CurriculumRevisionView.jsx';

const SLATE9 = '#0F172A';
const SLATE7 = '#334155';
const SLATE5 = '#64748B';
const SLATE2 = '#E2E8F0';
const SLATE05 = '#F8FAFC';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—');

const ProgramOfStudyCatalog = ({ tabs = null }) => {
  const { currentPeriod } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;
  const [programs, setPrograms] = React.useState(null);
  const [programId, setProgramId] = React.useState(null);
  const [error, setError] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [pendingFile, setPendingFile] = React.useState(null);
  const [uploadCount, setUploadCount] = React.useState(0);
  const inputRef = React.useRef(null);

  const load = React.useCallback(() => {
    CatalogAPI.mine()
      .then((rows) => {
        setPrograms(rows);
        setProgramId((id) => (id && rows.some((p) => p.program_id === id) ? id : (rows[0] ? rows[0].program_id : null)));
        setError('');
      })
      .catch((err) => { setPrograms([]); setError(err.message || 'Could not load the Program of Study.'); });
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const program = (programs || []).find((p) => p.program_id === programId) || null;
  const q = query.trim().toLowerCase();
  const rows = program
    ? program.courses.filter((c) => !q || [c.course_code, c.classification, c.description].some((v) => String(v || '').toLowerCase().includes(q)))
    : [];

  const pick = (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) setPendingFile(f);
  };

  const content = (
    <div className={`${pageStyles.page} ${pageStyles.flowPage}`}>
      <div className={pageStyles.pageHeader}>
        {tabs}
        {program && (
          <div className={pageStyles.pageHeaderActions} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input ref={inputRef} type="file" accept=".xlsx,.xls,.docx" hidden aria-label="Program of Study file" onChange={pick} />
            <button type="button" className="btn btn-primary btn-sm" disabled={!periodId} onClick={() => inputRef.current && inputRef.current.click()}
              title="The registrar's Program of Study workbook (.xlsx): its Course Grouping and Course Description sheets">
              <Upload size={14} /> Upload new Program of Study
            </button>
            <UndoUploadButton entity="course_catalog" periodId={periodId} disabled={!periodId} refreshKey={uploadCount} onUndone={load} />
          </div>
        )}
      </div>

      {error && <div role="alert" style={{ color: '#B91C1C', fontSize: 14, margin: '8px 0' }}>{error}</div>}
      {programs === null && <Loading label="Loading programs"><BlockSkeleton rows={3} /></Loading>}
      {programs && !programs.length && !error && (
        <div style={{ color: SLATE5, fontSize: 14 }}>You are not the Program Head of a program yet.</div>
      )}

      {program && (
        <>
          <div style={{ border: '1px solid ' + SLATE2, borderRadius: 12, padding: 16, background: '#FFFFFF', marginTop: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 600, color: SLATE9 }}>
                  {program.code} · Course classifications and descriptions
                </div>
                <div style={{ fontSize: 13, color: SLATE5, marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <FileText size={13} />
                  {program.source_file || 'Not loaded yet'}
                  {program.revision && <span>· Revision {program.revision}</span>}
                  <span>· Updated {fmtDate(program.updated_at)}</span>
                  <span>· {program.courses.length} {program.code} courses, plus {program.shared_count} shared GE / PE / NSTP courses</span>
                </div>
              </div>
              {programs.length > 1 && (
                <select value={programId || ''} onChange={(e) => setProgramId(Number(e.target.value))} aria-label="Program"
                  style={{ height: 34, borderRadius: 8, border: '1px solid #D1D5DB', padding: '0 10px', fontSize: 13 }}>
                  {programs.map((p) => <option key={p.program_id} value={p.program_id}>{p.code}</option>)}
                </select>
              )}
            </div>
            <p style={{ fontSize: 13, color: SLATE7, margin: '12px 0 0', lineHeight: 1.5 }}>
              These come with the system, from the registrar&apos;s Program of Study, and show on Course Offerings and
              as the default Course Details of each learning plan. When the registrar issues a new revision, upload it here:
              you see what changes before anything is saved.
            </p>
            {Object.keys(program.byGroup).length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
                {Object.entries(program.byGroup).map(([g, n]) => (
                  <span key={g} style={{ fontSize: 12, padding: '3px 10px', borderRadius: 9999, background: SLATE05, border: '1px solid ' + SLATE2, color: SLATE7 }}>
                    {g} <strong style={{ color: SLATE9 }}>{n}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '16px 0 8px', maxWidth: 360, border: '1px solid #D1D5DB', borderRadius: 8, padding: '0 10px', height: 36, background: '#FFFFFF' }}>
            <Search size={15} color={SLATE5} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search code, classification, description"
              aria-label="Search courses" style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 14 }} />
          </div>

          <div style={{ border: '1px solid ' + SLATE2, borderRadius: 12, overflowX: 'auto', background: '#FFFFFF' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead>
                <tr style={{ background: SLATE05, textAlign: 'left', color: SLATE5, fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <th style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>Code</th>
                  <th style={{ padding: '10px 12px' }}>Classification</th>
                  <th style={{ padding: '10px 12px' }}>Description</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.course_code} style={{ borderTop: '1px solid ' + SLATE2, verticalAlign: 'top' }}>
                    <td style={{ padding: '10px 12px', fontWeight: 600, color: SLATE9, whiteSpace: 'nowrap' }}>{c.course_code}</td>
                    <td style={{ padding: '10px 12px', color: SLATE7, minWidth: 160 }}>
                      {c.classification || '—'}
                      {c.classification_group && <div style={{ fontSize: 12, color: SLATE5 }}>{c.classification_group}</div>}
                    </td>
                    <td style={{ padding: '10px 12px', color: SLATE7, lineHeight: 1.5 }}>
                      {c.description || <span style={{ color: SLATE5, fontStyle: 'italic' }}>No description in the Program of Study.</span>}
                    </td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr><td colSpan={3} style={{ padding: 16, color: SLATE5 }}>{q ? `Nothing matches “${query}”.` : 'No courses yet.'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* The revision's Summary of Changes and course → PO mapping (from the Program of Study workbook). */}
      {program && <CurriculumRevisionView programId={program.program_id} />}

      <UploadPreviewFlow
        file={pendingFile}
        entity="course_catalog"
        periodId={periodId}
        title={`Update ${program ? program.code + ' ' : ''}Program of Study`}
        preview={(f) => CatalogAPI.uploadPreview(f, periodId, programId)}
        commit={(f) => CatalogAPI.upload(f, periodId, programId)}
        onBack={() => { setPendingFile(null); if (inputRef.current) inputRef.current.click(); }}
        onCancel={() => setPendingFile(null)}
        onCommitted={() => { setPendingFile(null); setUploadCount((n) => n + 1); load(); }}
        onUndone={() => { load(); }}
        fileKindHint="Check that the file is the Program of Study workbook (.xlsx) with its Course Grouping and Course Description sheets, then try again."
      />
    </div>
  );

  return <SkeletonA header={<HeaderA role="Program Head" />} content={content} />;
};

export default ProgramOfStudyCatalog;
