import React from 'react'
import styles from '../styles/CoursesTable.module.sass'
import { User, Archive } from 'react-feather'
import { defaultArchiveStatus } from '../services/statusPolicy.js'
import { statusPillStyle } from '../services/statusPolicy.js'
import { sortRows, nextSort } from '../services/tableSort.js'
import RowActionsMenu from './RowActionsMenu.jsx'
import SortableTh from './SortableTh.jsx'
import AccessChip, { AccessLegend, ACCESS_RANK, inviteRowAction } from './AccessChip.jsx'
import { Loading, SkeletonRows } from './LoadingSkeleton.jsx';
import dt, { TwoLine, EmptyTable, useTableFit } from '../../../shared/table/DataTable.jsx';

// An assigned course is either a plain code string (legacy) or { code, title }.
const courseCodeOf = (x) => (x && typeof x === 'object') ? (x.code || '') : (x || '');
const courseTitleOf = (x) => (x && typeof x === 'object') ? (x.title || '') : '';
const firstCourse = (c) => (Array.isArray(c.assignedCourse) ? courseCodeOf(c.assignedCourse[0]) : courseCodeOf(c.assignedCourse));

const ConsultantsTable = ({ consultants = [], onAssign, onArchive, onInvite, isInviting = () => false, hideDepartment = false, readOnly = false, showAccess = false, loading = false }) => {
  const columns = React.useMemo(() => [
    { key: 'name', label: 'NAME', className: dt.cHead, type: 'text' },
    ...(!hideDepartment ? [{ key: 'department', label: 'DEPARTMENT', className: dt.cHead, type: 'text' }] : []),
    // The main column: the course code and title, the longest text in the row.
    { key: 'assignedCourse', label: 'ASSIGNED COURSE OFFERING', className: dt.cMain, type: 'text', sortValue: firstCourse },
    { key: 'status', label: 'STATUS', className: dt.cStatus, type: 'number', sortable: false },
    ...(showAccess ? [{ key: 'access', label: 'ACCESS', className: dt.cAccess, type: 'number', sortValue: (r) => ACCESS_RANK[r.access ? r.access.status : 'none'] ?? 9, extra: <AccessLegend /> }] : []),
  ], [hideDepartment, showAccess]);

  const [sort, setSort] = React.useState({ sortKey: 'name', sortDir: 'asc' });
  const onSort = (key) => setSort((s) => nextSort(s, key));
  const rows = sortRows(consultants, columns, sort.sortKey, sort.sortDir);
  const fit = useTableFit();

  return (
    <div className={`${styles['table-container']} ${dt.card}`}>
      {loading && <Loading label="Loading consultants…" />}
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
          {loading && <SkeletonRows rows={6} cols={[...columns.map((c) => (c.key === 'assignedCourse' ? 'two' : c.key === 'status' || c.key === 'access' ? 'mark' : 'text')), 'actions']} classes={[...columns.map((c) => c.className), dt.cActions]} />}
          {!loading && rows.map((c, idx) => {
            // No default — blank status means the user hasn't picked one
            // in the Manage popup yet.
            const status = c.status || '';
            return (
              <tr key={c.id || idx}>
                <td className={dt.cHead}>{c.name}</td>
                {!hideDepartment && <td className={dt.cHead}>{c.department}</td>}
                <td className={dt.cMain}>
                  {Array.isArray(c.assignedCourse) ? (
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                      {c.assignedCourse.map((course, i) => (
                        <TwoLine key={i} primary={courseCodeOf(course)} secondary={courseTitleOf(course)} />
                      ))}
                    </span>
                  ) : (
                    (c.assignedCourse || '')
                  )}
                </td>
                <td className={dt.cStatus}>
                  {status ? (
                    <span style={{ ...statusPillStyle('consultant', status), padding: '4px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                      {status}
                    </span>
                  ) : (
                    <span style={{ color: '#9CA3AF', fontSize: 12, fontStyle: 'italic' }}>—</span>
                  )}
                </td>
                {showAccess && (
                  <td className={dt.cAccess}><AccessChip access={c.access} /></td>
                )}
                <td className={dt.cActions}>
                  {/* Manage opens the popup for both status and course
                      assignment in one place; "Send new temporary password"
                      is there until the person signs in. */}
                  {!readOnly && (
                    <RowActionsMenu
                      row={c}
                      inline={[
                        onAssign && { key: 'manage', label: 'Manage', icon: <User size={14} />, onClick: (r) => onAssign(r), primary: true },
                        // Consultants get their account when added, so the only action is a new temporary password.
                        showAccess && inviteRowAction(c.access, onInvite, isInviting(c.id), { canCreate: false }),
                      ].filter(Boolean)}
                      actions={[
                        onArchive && { key: 'archive', label: 'Archive', icon: <Archive size={16} />, onClick: (r) => onArchive(r, defaultArchiveStatus('consultant')), danger: true },
                      ].filter(Boolean)}
                    />
                  )}
                </td>
              </tr>
            );
          })}
          {!loading && rows.length === 0 && <EmptyTable colSpan={8}>No consultants match the search.</EmptyTable>}
        </tbody>
      </table>
    </div>
  )
}

export default ConsultantsTable
