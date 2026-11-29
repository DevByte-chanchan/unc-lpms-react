import styles from '../styles/CoursesTable.module.sass';
import { Edit3 } from 'react-feather';
import { statusPillStyle } from '../services/statusPolicy.js';
import { displayName } from '../utils/nameCase.js';
import RowActionsMenu from './RowActionsMenu.jsx';
import AccessChip, { AccessLegend, inviteRowAction } from './AccessChip.jsx';
import dt, { TwoLine, EmptyTable } from '../../../shared/table/DataTable.jsx';

const DepartmentsTable = ({ departments = [], onEdit, onInvite, invitingId = null }) => {
  return (
    <div className={`${styles['table-container']} ${dt.card}`} style={{ flex: '0 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', overflowX: 'auto', overflowY: 'hidden' }}>
      <table className={dt.table}>
        <thead style={{ position: 'sticky', top: 0, background: '#FFFFFF', zIndex: 1 }}>
          <tr>
            <th width={300}>NAME</th>
            <th width={100}>CODE</th>
            <th width={260}>DEAN</th>
            <th width={120} style={{ paddingLeft: 24 }}>STATUS</th>
            <th width={230} style={{ overflow: 'visible' }}>ACCESS<AccessLegend /></th>
            <th className={styles.fill} style={{ flex: '1 0 240px', minWidth: 240, overflow: 'visible' }}></th>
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
                <td width={300}>{d.name}</td>
                <td width={100}>{d.code}</td>
                <td width={260}>
                  {d.dean ? <TwoLine primary={displayName(d.dean)} secondary={d.dean_email} title={d.dean_email || undefined} /> : ''}
                </td>
                <td width={120} style={{ paddingLeft: 24 }}>
                  <span style={{ ...statusPillStyle('department', status), padding: '4px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                    {status}
                  </span>
                </td>
                <td width={230}>
                  {/* Just the chip; the reason shows when you point at it. */}
                  {d.dean ? <AccessChip access={d.access} /> : <span style={{ color: '#9CA3AF', fontSize: 12, fontStyle: 'italic' }}>No Dean</span>}
                </td>
                <td className={styles.fill} style={{ flex: '1 0 240px', minWidth: 240, overflow: 'visible', paddingRight: 12, textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <RowActionsMenu
                    row={d}
                    inline={[
                      onEdit && { key: 'edit', label: 'Edit', icon: <Edit3 size={14} />, onClick: (r) => onEdit(r), primary: true },
                      accountAction,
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
