import React from 'react';
import { Eye, Edit3, Archive } from 'react-feather';
import { defaultArchiveStatus } from '../services/statusPolicy.js';
import styles from '../styles/CoursesTable.module.sass';
import { statusPillStyle } from '../services/statusPolicy.js';
import { sortRows, statusRank, nextSort } from '../services/tableSort.js';
import RowActionsMenu from './RowActionsMenu.jsx';
import SortableTh from './SortableTh.jsx';
import AccessChip, { AccessLegend, ACCESS_RANK, inviteRowAction } from './AccessChip.jsx';
import { Loading, SkeletonRows } from './LoadingSkeleton.jsx';
import dt, { EmptyTable, useTableFit } from '../../../shared/table/DataTable.jsx';

const FacultyTable = ({ faculty = [], onView, onEdit, onArchive, onInvite, isInviting = () => false, hideDepartment = false, showAccess = false, loading = false }) => {
  const columns = React.useMemo(() => [
    { key: 'name', label: 'NAME', className: dt.cMain, type: 'text' },
    { key: 'faculty_no', label: 'FACULTY ID', className: dt.cId, type: 'text' },
    ...(!hideDepartment ? [{ key: 'department', label: 'DEPARTMENT', className: dt.cHead, type: 'text' }] : []),
    { key: 'role', label: 'ROLE', className: dt.cRole, type: 'text' },
    { key: 'status', label: 'STATUS', className: dt.cStatus, type: 'number', sortValue: (r) => statusRank('faculty', r.status || 'Active') },
    ...(showAccess ? [{ key: 'access', label: 'ACCESS', className: dt.cAccess, type: 'number', sortValue: (r) => ACCESS_RANK[r.access ? r.access.status : 'none'] ?? 9, extra: <AccessLegend /> }] : []),
  ], [hideDepartment, showAccess]);

  const fit = useTableFit();
  const [sort, setSort] = React.useState({ sortKey: 'name', sortDir: 'asc' });
  const onSort = (key) => setSort((s) => nextSort(s, key));
  const rows = sortRows(faculty, columns, sort.sortKey, sort.sortDir);

  return (
    <div className={`${styles['table-container']} ${dt.card}`}>
      {loading && <Loading label="Loading faculty…" />}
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
          {!loading && rows.map((f, idx) => {
            const status = f.status || 'Active';
            return (
              <tr key={f.id || idx}>
                <td className={dt.cMain}>{f.name}</td>
                <td className={dt.cId}>{f.faculty_no || <span style={{ color: '#9CA3AF', fontStyle: 'italic' }}>Not set</span>}</td>
                {!hideDepartment && <td className={dt.cHead}>{f.department}</td>}
                <td className={dt.cRole}>{f.role}</td>
                <td className={dt.cStatus}>
                  <span style={{ ...statusPillStyle('faculty', status), padding: '4px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                    {status}
                  </span>
                </td>
                {showAccess && (
                  <td className={dt.cAccess}><AccessChip access={f.access} /></td>
                )}
                <td className={dt.cActions}>
                  <RowActionsMenu
                    row={f}
                    inline={[
                      onView && { key: 'view', label: 'View', icon: <Eye size={16} />, onClick: onView },
                      onEdit && { key: 'edit', label: 'Edit', icon: <Edit3 size={14} />, onClick: onEdit, primary: true },
                      showAccess && inviteRowAction(f.access, onInvite, isInviting(f.id), { canCreate: false }),
                    ].filter(Boolean)}
                    actions={[
                      onArchive && { key: 'archive', label: 'Set Inactive (archive)', icon: <Archive size={16} />, onClick: (r) => onArchive(r, defaultArchiveStatus('faculty')), danger: true },
                    ].filter(Boolean)}
                  />
                </td>
              </tr>
            );
          })}
          {!loading && rows.length === 0 && <EmptyTable colSpan={8}>No faculty match the search or filter.</EmptyTable>}
        </tbody>
      </table>
    </div>
  )
}

export default FacultyTable
