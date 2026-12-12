import styles from '../styles/CoursesTable.module.sass';
import { Edit3, Archive } from 'react-feather';
import { defaultArchiveStatus } from '../services/statusPolicy.js';
import { statusPillStyle } from '../services/statusPolicy.js';
import { displayName } from '../utils/nameCase.js';
import RowActionsMenu from './RowActionsMenu.jsx';
import AccessChip, { AccessLegend, inviteRowAction } from './AccessChip.jsx';
import dt, { TwoLine, EmptyTable, useTableFit } from '../../../shared/table/DataTable.jsx';

const DepartmentsTable = ({ departments = [], onEdit, onArchive, onInvite, invitingId = null }) => {
  const fit = useTableFit();
  return (
    <div className={`${styles['table-container']} ${dt.card}`}>
      <table ref={fit} className={dt.table}>
        <thead style={{ position: 'sticky', top: 0, background: '#FFFFFF', zIndex: 1 }}>
          <tr>
            <th className={dt.cMain}>NAME</th>
            <th className={dt.cCode}>CODE</th>
            <th className={dt.cHead}>DEAN</th>
            <th className={dt.cStatus}>STATUS</th>
            <th className={dt.cAccess} style={{ overflow: 'visible' }}>ACCESS<AccessLegend /></th>
            <th className={dt.cActions} aria-label="Actions"></th>
          </tr>
        </thead>
        <tbody>
          {departments.map((d) => {
            const status = d.status || 'Active';
            const busy = invitingId === d.id;
            // A Dean with an email but no account yet can be given one; a Dean who hasn't signed in can get a new temporary password.
            const accountAction = d.dean && d.dean_email ? inviteRowAction(d.access, onInvite, busy) : null;
            return (
              <tr key={d.id || (d.code + '-' + d.name)}>
                <td className={dt.cMain}>{d.name}</td>
                <td className={dt.cCode}>{d.code}</td>
                <td className={dt.cHead}>
                  {d.dean ? <TwoLine primary={displayName(d.dean)} secondary={d.dean_email} title={d.dean_email || undefined} /> : ''}
                </td>
                <td className={dt.cStatus}>
                  <span style={{ ...statusPillStyle('department', status), padding: '4px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                    {status}
                  </span>
                </td>
                <td className={dt.cAccess}>
                  {/* Just the chip; the reason shows when you point at it. */}
                  {d.dean ? <AccessChip access={d.access} /> : <span style={{ color: '#9CA3AF', fontSize: 12, fontStyle: 'italic' }}>No Dean</span>}
                </td>
                <td className={dt.cActions}>
                  <RowActionsMenu
                    row={d}
                    inline={[
                      onEdit && { key: 'edit', label: 'Edit', icon: <Edit3 size={14} />, onClick: (r) => onEdit(r), primary: true },
                      accountAction,
                    ].filter(Boolean)}
                    actions={[
                      onArchive && { key: 'archive', label: 'Archive', icon: <Archive size={16} />, onClick: (r) => onArchive(r, defaultArchiveStatus('department')), danger: true },
                    ].filter(Boolean)}
                  />
                </td>
              </tr>
            );
          })}
          {departments.length === 0 && <EmptyTable colSpan={8}>No departments match the search.</EmptyTable>}
        </tbody>
      </table>
    </div>
  );
};

export default DepartmentsTable;
