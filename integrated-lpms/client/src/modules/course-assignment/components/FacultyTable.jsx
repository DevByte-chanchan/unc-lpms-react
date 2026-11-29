import React from 'react';
import { Eye, Edit3 } from 'react-feather';
import styles from '../styles/CoursesTable.module.sass';
import { statusPillStyle } from '../services/statusPolicy.js';
import { sortRows, statusRank, nextSort } from '../services/tableSort.js';
import RowActionsMenu from './RowActionsMenu.jsx';
import SortableTh from './SortableTh.jsx';
import AccessChip, { AccessLegend, ACCESS_RANK, inviteRowAction } from './AccessChip.jsx';
import dt, { EmptyTable } from '../../../shared/table/DataTable.jsx';

const FacultyTable = ({ faculty = [], onView, onEdit, onInvite, invitingId = null, hideDepartment = false, showAccess = false }) => {
  const columns = React.useMemo(() => [
    { key: 'name', label: 'NAME', width: hideDepartment ? 250 : 300, type: 'text' },
    { key: 'faculty_no', label: 'FACULTY ID', width: 140, type: 'text' },
    ...(!hideDepartment ? [{ key: 'department', label: 'DEPARTMENT', width: 180, type: 'text' }] : []),
    { key: 'role', label: 'ROLE', width: 170, type: 'text' },
    { key: 'status', label: 'STATUS', width: 120, type: 'number', sortValue: (r) => statusRank('faculty', r.status || 'Active') },
    ...(showAccess ? [{ key: 'access', label: 'ACCESS', width: 230, type: 'number', sortValue: (r) => ACCESS_RANK[r.access ? r.access.status : 'none'] ?? 9, extra: <AccessLegend /> }] : []),
  ], [hideDepartment, showAccess]);

  // Room for View, Edit and the account action as buttons.
  const actionsWidth = showAccess ? 350 : 190;
  const [sort, setSort] = React.useState({ sortKey: 'name', sortDir: 'asc' });
  const onSort = (key) => setSort((s) => nextSort(s, key));
  const rows = sortRows(faculty, columns, sort.sortKey, sort.sortDir);

  return (
    <div className={`${styles['table-container']} ${dt.card}`} style={{ flex: '0 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', overflowX: 'auto', overflowY: 'hidden' }}>
      <table className={dt.table}>
        <thead style={{ position: 'sticky', top: 0, background: '#FFFFFF', zIndex: 1 }}>
          <tr>
            {columns.map((col) => (
              <SortableTh key={col.key} col={col} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={onSort} />
            ))}
            <th className={styles.fill} style={{ flex: `1 0 ${actionsWidth}px`, minWidth: actionsWidth }}></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f, idx) => {
            const status = f.status || 'Active';
            return (
              <tr key={f.id || idx}>
                <td width={hideDepartment ? 250 : 300}>{f.name}</td>
                <td width={140}>{f.faculty_no || <span style={{ color: '#9CA3AF', fontStyle: 'italic' }}>Not set</span>}</td>
                {!hideDepartment && <td width={180}>{f.department}</td>}
                <td width={170}>{f.role}</td>
                <td width={120}>
                  <span style={{ ...statusPillStyle('faculty', status), padding: '4px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                    {status}
                  </span>
                </td>
                {showAccess && (
                  <td width={230}><AccessChip access={f.access} /></td>
                )}
                <td className={styles.fill} style={{ flex: `1 0 ${actionsWidth}px`, minWidth: actionsWidth, overflow: 'visible', paddingRight: 12, textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <RowActionsMenu
                    row={f}
                    inline={[
                      onView && { key: 'view', label: 'View', icon: <Eye size={16} />, onClick: onView },
                      onEdit && { key: 'edit', label: 'Edit', icon: <Edit3 size={14} />, onClick: onEdit, primary: true },
                      showAccess && inviteRowAction(f.access, onInvite, invitingId === f.id),
                    ].filter(Boolean)}
                  />
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && <EmptyTable colSpan={8}>No faculty match the search or filter.</EmptyTable>}
        </tbody>
      </table>
    </div>
  )
}

export default FacultyTable
