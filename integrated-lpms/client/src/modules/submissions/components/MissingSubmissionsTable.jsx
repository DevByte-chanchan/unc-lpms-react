import React from 'react'
import styles from '../styles/CoursesTable.module.sass'
import { BellRing } from 'lucide-react'
import TableScrollRegion from './TableScrollRegion.jsx'
import dt, { TwoLine, useTableFit } from '../../../shared/table/DataTable.jsx'
import SortableTh from './SortableTh.jsx'
import { SkeletonRows } from './LoadingSkeleton.jsx'
import { nextSort, sortRows } from '../utils/tableSort.js'
import { shortDay, statusLabel, lastReminderShort, remindedToday, courseSubline, programCode, niceName } from '../utils/missingSubmissions.js'

// The plans still waiting on their instructor. One row per plan, with a tick to pick it for "Remind
// selected", where it stands against the due date, when the instructor was last reminded, and a switch for
// the automatic reminders of that plan. Kept short on purpose: a title that does not fit is cut with an
// ellipsis (the full text is the tooltip), dates leave out this year, and the program shows as its code and
// only when the rows come from more than one program.
const DOT = { overdue: '#E24B4A', 'due-soon': '#BA7517', 'on-track': '#1D9E75', 'no-deadline': '#94A3B8' }

const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }

const Standing = ({ row }) => (
  <span style={{ whiteSpace: 'nowrap' }}>
    <span aria-hidden="true" style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: DOT[row.status], marginRight: 6 }} />
    {statusLabel(row)}
  </span>
)

// A small on / off switch: on = the system reminds this instructor by itself.
const Switch = ({ on, disabled, label, onClick }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}
    style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: 0, border: 0, background: 'none', cursor: disabled ? 'wait' : 'pointer', color: 'var(--ink-muted)', font: 'var(--fw-normal) var(--fs-xs) var(--font-ui)' }}>
    <span aria-hidden="true" style={{ position: 'relative', width: 30, height: 17, borderRadius: 9, background: on ? 'var(--primary)' : 'var(--line)', transition: 'background var(--t-fast)' }}>
      <span style={{ position: 'absolute', top: 2, left: on ? 15 : 2, width: 13, height: 13, borderRadius: '50%', background: '#fff', transition: 'left var(--t-fast)' }} />
    </span>
    {on ? 'On' : 'Paused'}
  </button>
)

// The columns, sortable like the other lists (SortableTh + utils/tableSort.js). No column picked: the page's own
// order (most urgent first).
const columnsFor = (showProgram) => [
  { key: 'course', label: 'COURSE', className: dt.cMain, sortValue: r => r.courseCode },
  { key: 'instructor', label: 'INSTRUCTOR', className: dt.cHead, sortValue: r => r.instructorName || '' },
  ...(showProgram ? [{ key: 'program', label: 'PROGRAM', className: dt.cCode, sortValue: r => r.programName || '' }] : []),
  { key: 'due', label: 'DUE', className: dt.cShort, type: 'date', sortValue: r => r.syllabusDue },
  { key: 'standing', label: 'STANDING', className: dt.cRole, type: 'number', sortValue: r => (r.daysLeft == null ? Number.MAX_SAFE_INTEGER : r.daysLeft) },
  { key: 'last', label: 'LAST REMINDER', className: dt.cRole, type: 'date', sortValue: r => r.lastReminderAt },
  { key: 'reminders', label: 'REMINDERS', sortable: false, className: dt.cActions }
]

// `loading`: the real header with placeholder rows.
const MissingSubmissionsTable = ({ rows: given = [], onPause, onRemind = null, isBusy = () => false, today = '', loading = false }) => {
  const showProgram = new Set(given.map(row => row.programId)).size > 1
  const columns = columnsFor(showProgram)
  const [sort, setSort] = React.useState({ sortKey: null, sortDir: 'asc' })
  const rows = sort.sortKey ? sortRows(given, columns, sort.sortKey, sort.sortDir) : given
  const fit = useTableFit()
  return (
    <TableScrollRegion label="Learning plans not yet submitted" minWidth={0} className={`${styles['table-container']} ${dt.card}`}>
      <table ref={fit} className={dt.table}>
        <thead style={{ position: 'sticky', top: 0, zIndex: 1, whiteSpace: 'nowrap' }}>
          <tr>
            {columns.map(col => (
              <SortableTh key={col.key} col={col} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={(key) => setSort(current => nextSort(current, key))} />
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && <SkeletonRows rows={5} cols={columns.map(col => (col.key === 'course' ? 'two' : 'text'))} classes={columns.map(col => col.className)} />}
          {rows.map(row => (
            <tr key={row.offeringId}>
              <td className={dt.cMain}>
                <div style={{ minWidth: 0, width: '100%' }}>
                  <TwoLine primary={row.courseCode} secondary={row.courseTitle} title={`${row.courseCode} — ${row.courseTitle}`} />
                  <div style={{ ...clip, fontSize: 'var(--fs-2xs)', color: 'var(--ink-muted)' }} title={courseSubline(row, today)}>{courseSubline(row, today)}</div>
                  {/* onPause is given only to the Program Head, who assigns consultants (Industry Consultants page) */}
                  {row.noConsultant && (onPause
                    ? <a href="/program-head/industry-consultants" style={{ display: 'block', fontSize: 'var(--fs-2xs)', color: 'var(--danger)' }}
                        title="The plan cannot be submitted until an industry consultant is assigned to this course">No industry consultant · Assign</a>
                    : <div style={{ fontSize: 'var(--fs-2xs)', color: 'var(--danger)' }}>No industry consultant</div>)}
                </div>
              </td>
              <td className={dt.cHead}>
                <div style={{ minWidth: 0, width: '100%' }}>
                  <div style={clip} title={row.instructorName || ''}>{row.instructorName ? niceName(row.instructorName) : 'No instructor'}</div>
                  {row.instructorName && !row.instructorActive && <div style={{ fontSize: 'var(--fs-2xs)', color: 'var(--danger)' }}>Deactivated</div>}
                </div>
              </td>
              {showProgram && <td className={dt.cCode}><div title={row.programName}>{programCode(row.programName)}</div></td>}
              <td className={dt.cShort}><div style={{ whiteSpace: "nowrap" }}>{shortDay(row.syllabusDue, today)}</div></td>
              <td className={dt.cRole}><Standing row={row} /></td>
              <td className={dt.cRole}><div style={clip}>{lastReminderShort(row, today)}</div></td>
              <td className={dt.cActions}>
                <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: 14, verticalAlign: 'middle' }}>
                  {onRemind && (
                    <button type="button" className={`${dt.btn} ${dt.btnOutline}`}
                      disabled={isBusy(row.offeringId) || !row.instructorActive || remindedToday(row, today)}
                      title={!row.instructorActive ? 'No active instructor to remind' : remindedToday(row, today) ? 'Already reminded today' : `Remind the instructor of ${row.courseCode} now`}
                      onClick={() => onRemind(row)}>
                      <BellRing size={14} aria-hidden="true" /> {remindedToday(row, today) ? 'Reminded' : 'Remind now'}
                    </button>
                  )}
                  {row.status === 'no-deadline'
                    ? <span style={{ color: 'var(--ink-muted)', fontSize: 'var(--fs-xs)' }}>No due date</span>
                    : <Switch on={!row.remindersPaused} disabled={!onPause || isBusy(row.offeringId)} label={`Automatic reminders for ${row.courseCode}`} onClick={() => onPause(row)} />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScrollRegion>
  )
}

export default MissingSubmissionsTable
