import React from 'react'
import { Eye, Edit3, Archive, FileText } from 'react-feather'
import styles from '../styles/CoursesTable.module.sass'
import { statusPillStyle, defaultArchiveStatus } from '../services/statusPolicy.js'
import { sortRows, statusRank, nextSort } from '../services/tableSort.js'
import RowActionsMenu from './RowActionsMenu.jsx'
import SortableTh from './SortableTh.jsx'
import AccessChip, { AccessLegend, inviteRowAction } from './AccessChip.jsx'
import { Loading, SkeletonRows } from './LoadingSkeleton.jsx';
import dt, { EmptyTable, useTableFit } from '../../../shared/table/DataTable.jsx';

/**
 * Programs table.
 * Columns: CODE | NAME | FACULTY NAME | STATUS | (actions).
 *
 * Headers are click-to-sort (default: CODE ascending). FACULTY NAME sorts by
 * the head's name; STATUS sorts by the attention-first status order.
 *
 * If a `facultyNameSet` (Set of normalized names) is provided, any
 * program_head that isn't in the set gets a red "Unmatched" tag rendered
 * directly above the name in the cell.
 */
const headOf = (p) => p.program_head || p.head || p.faculty_name || '';

const COLUMNS = [
  { key: 'code',         label: 'CODE',         className: dt.cCode, type: 'text' },
  { key: 'name',         label: 'NAME',         className: dt.cMain, type: 'text' },
  { key: 'faculty_name', label: 'PROGRAM HEAD', className: dt.cHead, type: 'text', sortValue: headOf },
  { key: 'status',       label: 'STATUS',       className: dt.cStatus, type: 'number', sortable: false, sortValue: (r) => statusRank('program', r.status || 'Active') },
];
const ACCESS_COLUMN = { key: 'access', label: 'ACCESS', className: dt.cAccess, type: 'text', sortable: false, extra: <AccessLegend /> };

const ProgramsTable = ({ programs = [], onView, onEdit, onArchive, onViewProgramOfStudy, hasProgramOfStudy, facultyNameSet, normalizeFacultyName, showAccess = false, onInvite, isInviting = () => false, loading = false }) => {
  const columns = showAccess ? [...COLUMNS, ACCESS_COLUMN] : COLUMNS;
  const isUnmatched = (head) => {
    if (!facultyNameSet || !normalizeFacultyName) return false;
    if (!head) return false;
    return !facultyNameSet.has(normalizeFacultyName(head));
  };
  const [sort, setSort] = React.useState({ sortKey: COLUMNS[0].key, sortDir: 'asc' });
  const onSort = (key) => setSort((s) => nextSort(s, key));
  const rows = sortRows(programs, columns, sort.sortKey, sort.sortDir);
  const fit = useTableFit();

  return (
    <div className={`${styles['table-container']} ${dt.card}`}>
      {loading && <Loading label="Loading programs…" />}
      <table ref={fit} aria-busy={loading || undefined} className={dt.table}>
        <thead style={{ position: 'sticky', top: 0, background: '#FFFFFF', zIndex: 1 }}>
          <tr>
            {columns.map((col) => (
              <SortableTh key={col.key} col={col} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={onSort} />
            ))}
            <th className={dt.cActions} aria-label="Actions"></th>
          </tr>
        </thead>
        <tbody>
          {loading && <SkeletonRows rows={6} cols={[...columns.map((c) => (c.key === 'status' || c.key === 'access' ? 'mark' : 'text')), 'actions']} classes={[...columns.map((c) => c.className), dt.cActions]} />}
          {!loading && rows.map((p) => {
            const status = p.status || 'Active';
            const head = headOf(p);
            const unmatched = isUnmatched(head);
            return (
            <tr key={p.id || (p.code + '-' + p.name)}>
              <td className={dt.cCode}>{p.code}</td>
              <td className={dt.cMain}>{p.name}</td>
              <td className={dt.cHead}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', gap: 2, minWidth: 0 }}>
                  {unmatched && (
                    <span style={{ color: '#B91C1C', fontSize: 11, fontWeight: 600, lineHeight: 1.2 }}>
                      Unmatched
                    </span>
                  )}
                  <span style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>{head}</span>
                </div>
              </td>
              <td className={dt.cStatus}>
                <span style={{ ...statusPillStyle('program', status), padding: '4px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                  {status}
                </span>
              </td>
              {showAccess && (
                <td className={dt.cAccess}>
                  {head ? <AccessChip access={p.access} /> : <span style={{ color: '#9CA3AF', fontSize: 12, fontStyle: 'italic' }}>No Program Head</span>}
                </td>
              )}
              <td className={dt.cActions}>
                <RowActionsMenu
                  row={p}
                  inline={[
                    onView && { key: 'view', label: 'View', icon: <Eye size={16} />, onClick: onView },
                    onEdit && { key: 'edit', label: 'Edit', icon: <Edit3 size={14} />, onClick: onEdit, primary: true },
                    // The Program Head's account is made when they're set, so only a new temporary password is offered here.
                    showAccess && head && inviteRowAction(p.access, onInvite, isInviting(p.id), { canCreate: false }),
                  ].filter(Boolean)}
                  actions={[
                    // Only when this program has an uploaded Program of Study; otherwise the item isn't shown.
                    onViewProgramOfStudy && (!hasProgramOfStudy || hasProgramOfStudy(p)) && { key: 'pos', label: 'View Program of Study', icon: <FileText size={16} />, onClick: onViewProgramOfStudy },
                    onArchive && { key: 'archive', label: 'Archive', icon: <Archive size={16} />, onClick: (r) => onArchive(r, defaultArchiveStatus('program')), danger: true },
                  ].filter(Boolean)}
                />
              </td>
            </tr>
            );
          })}
          {!loading && rows.length === 0 && <EmptyTable colSpan={8}>No programs match the search.</EmptyTable>}
        </tbody>
      </table>
    </div>
  )
}

export default ProgramsTable
