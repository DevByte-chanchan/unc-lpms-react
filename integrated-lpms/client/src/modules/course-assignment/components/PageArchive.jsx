/**
 * PageArchive — per-page Archive modal opened by FloatingArchiveButton.
 *
 * Strictly scoped: each instance shows archived rows for ONE module only
 * (no tabs, no cross-module mixing), but spans every academic period so
 * users see the full history from a single place.
 *
 * Read-only: to restore a record, the user changes its status back on
 * its own page.
 */
import React from 'react';
import { X, Edit2 } from 'react-feather';
import { ArchiveAPI } from '../services/api.js';
import { statusPillStyle } from '../services/statusPolicy.js';
import { usePeriod } from '../services/period.jsx';
import { Loading, SkeletonRows, TableSkeleton, ShimmerProgressBar } from './LoadingSkeleton.jsx';
import dt, { useTableFit } from '../../../shared/table/DataTable.jsx';
import { prettifyLabel, formatSemester } from '../services/periodLabel.js';

// Per-module list of statuses an archived row can be RESTORED to via the
// Edit Status dropdown. Selecting any of these moves the row out of the
// archive and back into the main table.
const RESTORE_OPTIONS = {
  academic_terms:     ['Active'],
  departments:        ['Active'],
  programs:           ['Active'],
  faculty:            ['Active'],
  consultants:        ['Active'],
  course_offering_assignments: ['Active'],
};

// Modules whose archive row gets one direct button instead of the menu.
// Faculty: Inactive = not teaching this term; "Set Active" adds them back to the term's list.
const DIRECT_RESTORE = {
  faculty: { label: 'Set Active', status: 'Active' },
};

// moduleType slug → { title, entity (for pill styling), columns to render }.
// `cols` is [rowKey, headerLabel, columnType] triples; the row's value at rowKey is
// shown verbatim, or '—' when missing. columnType is a DataTable column class name.
const MODULES = {
  academic_terms: {
    title:  'Academic Terms',
    entity: 'academicterm',
    cols:   [['label', 'Term', 'cMain'], ['school_year', 'School Year', 'cShort'], ['semester', 'Semester', 'cShort']],
    // Academic Terms ARE the terms: a different subtitle.
    hidePeriodColumn: true,
  },
  departments: {
    title:  'Departments',
    entity: 'department',
    cols:   [['name', 'Name', 'cMain'], ['code', 'Code', 'cCode'], ['dean', 'Dean', 'cHead']],
  },
  faculty: {
    title:  'Faculty',
    entity: 'faculty',
    cols:   [['name', 'Name', 'cMain'], ['role', 'Role', 'cRole'], ['department', 'Department', 'cHead']],
  },
  programs: {
    title:  'Programs',
    entity: 'program',
    cols:   [['code', 'Code', 'cCode'], ['name', 'Name', 'cMain'], ['program_head', 'Program Head', 'cHead']],
  },
  consultants: {
    title:  'Industry Consultants',
    entity: 'consultant',
    cols:   [['name', 'Name', 'cMain'], ['assigned_course_code', 'Assigned Course', 'cCode']],
  },
  course_offering_assignments: {
    title:  'Course Assignments',
    entity: 'courseassign',
    cols:   [['course_code', 'Course ID', 'cCode'], ['course_name', 'Course Name', 'cMain'], ['faculty_name', 'Assigned Faculty', 'cHead']],
  },
};

const PageArchive = ({ moduleType, onClose, onEditStatus }) => {
  const cfg = MODULES[moduleType];
  const { currentPeriod } = usePeriod();
  const periodId = currentPeriod && currentPeriod.id;
  const [rows,    setRows]    = React.useState(null);
  const [error,   setError]   = React.useState(null);
  const [busyId,  setBusyId]  = React.useState(null);
  // { rowId, top, right } — viewport-relative; the menu renders as
  // position:fixed so no ancestor overflow can clip it.
  const [menu,    setMenu]    = React.useState(null);

  const restoreOptions = RESTORE_OPTIONS[moduleType] || [];
  const showActionColumn = !!onEditStatus && restoreOptions.length > 0;
  const fit = useTableFit();

  const load = React.useCallback(() => {
    if (!cfg) { setError('Unknown module: ' + moduleType); return; }
    setRows(null); setError(null);
    ArchiveAPI.list(moduleType, periodId)
      .then((d) => setRows(Array.isArray(d && d.rows) ? d.rows : []))
      .catch((e) => setError(e.message || 'Failed to load archive'));
  }, [moduleType, cfg, periodId]);

  React.useEffect(() => { load(); }, [load]);

  // Close the row-level status menu when clicking elsewhere, or on scroll.
  React.useEffect(() => {
    if (!menu) return;
    const onDoc = (e) => {
      if (!e.target.closest || !e.target.closest('[data-edit-status-menu]')) setMenu(null);
    };
    const onScrollOrResize = () => setMenu(null);
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [menu]);

  const toggleMenu = (row, e) => {
    if (menu && menu.rowId === row.id) { setMenu(null); return; }
    const rect = e.currentTarget.getBoundingClientRect();
    setMenu({ rowId: row.id, top: rect.bottom + 4, right: window.innerWidth - rect.right });
  };

  const pickStatus = async (row, newStatus) => {
    if (!onEditStatus || busyId) return;
    setMenu(null);
    setBusyId(row.id);
    try {
      await onEditStatus(row, newStatus);
      await load();
    } catch (e) {
      alert(e.message || 'Status update failed');
    } finally {
      setBusyId(null);
    }
  };

  const title = cfg ? cfg.title : moduleType;

  return (
    <>
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 70 }} onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        style={{
          position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
          width: 'min(1200px, 95vw)', height: 'min(820px, 90vh)', background: '#FFFFFF', borderRadius: 12,
          zIndex: 71, display: 'flex', flexDirection: 'column', boxShadow: '0 18px 50px rgba(0,0,0,0.28)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '20px 24px', borderBottom: '1px solid #E5E7EB' }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 600, color: '#18191A' }}>Archived {title}</div>
            <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }}>
              {cfg && cfg.hidePeriodColumn
                ? 'All closed terms. To restore a term, use the Edit Status button on its row.'
                : 'Archived ' + title.toLowerCase() + ' for '
                    + (currentPeriod ? prettifyLabel(currentPeriod.label) : 'this period')
                    + '. Change the Current Term to see other terms.'}
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}>
            <X size={22} color="#18191A" />
          </button>
        </div>

        <div style={{ padding: '16px 24px 24px', overflowY: 'auto' }}>
          {error && <div style={{ color: '#B91C1C', fontSize: 14 }}>{error}</div>}
          {!rows && !error && !cfg && <Loading label={'Loading archived ' + title.toLowerCase() + '…'}><TableSkeleton rows={5} cols={['1fr', 150, 130]} rowHeight={52} /></Loading>}
          {!rows && !error && cfg && <Loading label={'Loading archived ' + title.toLowerCase() + '…'} />}
          {rows && !error && rows.length === 0 && (
            <div className={dt.card}><div className={dt.empty}>No archived {title.toLowerCase()}.</div></div>
          )}
          {(!rows || rows.length > 0) && !error && cfg && (
            // The shared table layout (DataTable): real table, column types set the widths.
            <div className={dt.card}>
            <table ref={fit} className={dt.table} aria-busy={!rows || undefined}>
              <thead>
                <tr>
                  {cfg.cols.map(([k, label, type]) => (
                    <th key={k} className={dt[type]} style={archiveHeaderStyle}>{label}</th>
                  ))}
                  <th className={dt.cStatus} style={archiveHeaderStyle}>Status</th>
                  {showActionColumn && (
                    <th className={dt.cActions} style={archiveHeaderStyle}>{DIRECT_RESTORE[moduleType] ? 'Action' : 'Edit Status'}</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {!rows && (
                  <SkeletonRows rows={5}
                    cols={[...cfg.cols.map(() => 'text'), 'mark', ...(showActionColumn ? ['actions'] : [])]}
                    classes={[...cfg.cols.map(([, , type]) => dt[type]), dt.cStatus, ...(showActionColumn ? [dt.cActions] : [])]} />
                )}
                {rows && rows.map((r) => (
                  <tr key={r.id}>
                    {cfg.cols.map(([k, , type]) => {
                      // The Academic Terms archive renders the row's own
                      // `semester` column — format it with the ordinal label.
                      const val = k === 'semester' ? formatSemester(r[k])
                                : (r[k] != null && r[k] !== '' ? String(r[k]) : '—');
                      return (
                        <td key={k} className={dt[type]}>{val}</td>
                      );
                    })}
                    <td className={dt.cStatus}>
                      <span style={{ ...statusPillStyle(cfg.entity, r.status), padding: '4px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                        {r.status}
                      </span>
                    </td>
                    {showActionColumn && (
                      <td className={dt.cActions} data-edit-status-menu>
                        <button
                          onClick={(e) => (DIRECT_RESTORE[moduleType] ? pickStatus(r, DIRECT_RESTORE[moduleType].status) : toggleMenu(r, e))}
                          disabled={busyId === r.id}
                          title={DIRECT_RESTORE[moduleType] ? DIRECT_RESTORE[moduleType].label : 'Edit Status'}
                          className={`${dt.btn} ${DIRECT_RESTORE[moduleType] ? dt.btnSolid : dt.btnOutline}`}
                        >
                          {busyId === r.id ? <ShimmerProgressBar inline width={28} label="Saving the status" /> : <Edit2 size={13} />}
                          {busyId === r.id ? 'Saving…' : (DIRECT_RESTORE[moduleType] ? DIRECT_RESTORE[moduleType].label : 'Edit Status')}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
      </div>

      {/* Fixed-position dropdown — escapes every overflow ancestor. */}
      {menu && (() => {
        const r = (rows || []).find((row) => row.id === menu.rowId);
        if (!r) return null;
        return (
          <div
            data-edit-status-menu
            style={{
              position: 'fixed', top: menu.top, right: menu.right,
              background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: 6,
              boxShadow: '0 8px 24px rgba(0,0,0,0.18)', minWidth: 180, padding: 6, zIndex: 200,
            }}
          >
            <div style={{ padding: '4px 8px', fontSize: 12, color: '#6B7280', fontWeight: 600 }}>
              Restore to
            </div>
            {restoreOptions.map((opt) => (
              <button
                key={opt}
                onClick={() => pickStatus(r, opt)}
                style={{
                  width: '100%', textAlign: 'left', padding: '8px 10px',
                  background: 'transparent', border: 'none', cursor: 'pointer',
                  borderRadius: 4, fontSize: 14, color: '#18191A',
                }}
              >
                {opt}
              </button>
            ))}
          </div>
        );
      })()}
    </>
  );
};

// The header stays in view while the archive list scrolls. Everything else
// (layout, widths, colours, lines) comes from the shared table design.
const archiveHeaderStyle = {
  background: '#F8FAFC',
  position: 'sticky',
  top: 0,
  zIndex: 1,
};

export default PageArchive;
