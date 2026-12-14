import React from 'react'
import { CircleCheck as CheckCircle } from 'lucide-react'
import MissingSubmissionsTable from './MissingSubmissionsTable.jsx'
import EmptyState from './EmptyState.jsx'
import { Loading } from './LoadingSkeleton.jsx'
import { fetchJson, apiErrorMessage } from '../utils/api.js'
import { alertDialog } from '../utils/appDialog.jsx'
import { toast } from '../utils/toast.jsx'
import { sortMissing } from '../utils/missingSubmissions.js'
import useBusyIds from '../../../shared/useBusyIds.js'

// The learning plans that are still waiting on their instructor, as the "Not submitted" tab of the Learning Plan
// Approval page: who, since when, against the system-computed term due date (1 week before start of classes), and
// when they were last reminded. Stays mounted while another tab is shown so the tab's count stays in sync via `onCount`.
// readOnly: the Dean sees who has not submitted for their department; the Program Head can also remind or pause reminders.
const NotSubmittedPanel = ({ active, schoolYear, semester, query = '', onCount, readOnly = false }) => {
  const [data, setData] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  // Per row: pausing or reminding one plan does not lock the others.
  const rowBusy = useBusyIds()

  const load = React.useCallback(async () => {
    setError('')
    try {
      const missing = await fetchJson('/api/missing-submissions')
      setData(missing)
    } catch (err) {
      setError(apiErrorMessage(err, 'The list could not be loaded.'))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const rows = data?.missing || []
  const needle = query.trim().toLowerCase()
  const visible = sortMissing(rows.filter(row => row.schoolYear === schoolYear && row.semester === semester
    && (!needle || [row.courseCode, row.courseTitle, row.instructorName, row.programName].some(v => String(v || '').toLowerCase().includes(needle)))))

  React.useEffect(() => { if (!loading && !error) onCount?.(visible.length) }, [loading, error, visible.length, onCount])

  const pause = (row) => rowBusy.run(row.offeringId, async () => {
    setError('')
    try {
      await fetchJson(`/api/missing-submissions/${row.offeringId}/pause`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paused: !row.remindersPaused })
      })
      await load()
      toast(row.remindersPaused ? `Reminders resumed for ${row.courseCode || 'the course'}.` : `Reminders paused for ${row.courseCode || 'the course'}.`)
    } catch (err) {
      alertDialog(apiErrorMessage(err, 'The reminders could not be changed.'), { title: 'Not changed' })
    }
  })

  // The Program Head reminds one instructor now (once a day per plan; the server refuses a second one).
  const remindNow = (row) => rowBusy.run(row.offeringId, async () => {
    try {
      await fetchJson(`/api/missing-submissions/${row.offeringId}/remind`, { method: 'POST' })
      await load()
      toast(`${row.instructorName ? 'The instructor of ' : ''}${row.courseCode} was reminded.`)
    } catch (err) {
      // 409: someone (or the system) reminded this plan today already; reload so the row shows "Reminded".
      if (err?.status === 409) load()
      alertDialog(apiErrorMessage(err, 'The reminder was not sent.'), { title: 'Not sent' })
    }
  })

  const empty = !loading && !error && visible.length === 0

  return (
    <div style={{ display: active ? 'flex' : 'none', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, gap: 12 }}>
      {error && <div role="alert" style={{ color: 'var(--danger)' }}>{error} <button type="button" className="btn btn-secondary btn-sm" onClick={load} style={{ marginLeft: 8 }}>Try again</button></div>}

      {loading ? (
        <Loading label="Loading the list…"><MissingSubmissionsTable rows={[]} loading /></Loading>
      ) : empty ? (
        <EmptyState
          icon={<CheckCircle size={22} strokeWidth={1.6} />}
          title={rows.length === 0 ? 'Every assigned plan has been submitted' : 'Nothing matches these filters'}
          hint={rows.length === 0 ? 'Plans that are not submitted, or were returned and not resubmitted, appear here until the instructor submits them.' : 'Change the school year, the semester or the search.'}
        />
      ) : !error && (
        <MissingSubmissionsTable rows={visible} onPause={readOnly ? null : pause} onRemind={readOnly ? null : remindNow} isBusy={rowBusy.isBusy} today={data?.today} />
      )}
    </div>
  )
}

export default NotSubmittedPanel
