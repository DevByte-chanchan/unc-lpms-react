import styles from '../styles/CoursesTable.module.sass';
import { Edit3 } from 'react-feather';
import { statusPillStyle } from '../services/statusPolicy.js';
import { displayName } from '../utils/nameCase.js';
import RowActionsMenu from './RowActionsMenu.jsx';
import AccessChip, { AccessLegend, inviteRowAction } from './AccessChip.jsx';

const DepartmentsTable = ({ departments = [], onEdit, onInvite, invitingId = null }) => {
  return (
    <div className={styles['table-container']} style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', overflowX: 'auto', overflowY: 'hidden' }}>
      <table>
        <thead style={{ position: 'sticky', top: 0, background: '#FFFFFF', zIndex: 1 }}>
          <tr>
            <th width={380}>NAME</th>
            <th width={140} style={{ paddingLeft: 28 }}>CODE</th>
            <th width={260}>DEAN</th>
            <th width={120} style={{ paddingLeft: 24 }}>STATUS</th>
            <th width={230} style={{ overflow: 'visible' }}>ACCESS<AccessLegend /></th>
            <th className={styles.fill}></th>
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
                <td width={380}>{d.name}</td>
                <td width={140} style={{ paddingLeft: 28 }}>{d.code}</td>
                <td width={260}>
                  {d.dean ? displayName(d.dean) : ''}
                  {d.dean && d.dean_email && <div style={{ color: '#6B7280', fontSize: 12, marginTop: 2 }}>{d.dean_email}</div>}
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
                <td className={styles.fill} style={{ paddingRight: 12, textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <RowActionsMenu
                    row={d}
                    inline={[
                      onEdit && { key: 'edit', label: 'Edit', icon: <Edit3 size={16} />, onClick: (r) => onEdit(r) },
                      accountAction,
                    ].filter(Boolean)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default DepartmentsTable;
