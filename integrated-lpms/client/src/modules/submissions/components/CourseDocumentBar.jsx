import { useCallback, useEffect, useRef, useState } from 'react'
import { alertDialog, confirmDialog, confirmLockable } from '../utils/appDialog.jsx'
import { toast } from '../utils/toast.jsx'
import { Download, FileText, Lock, Upload, Zap } from 'lucide-react'
import { fetchJson, apiErrorMessage } from '../utils/api.js'
import { downloadFromApi } from '../utils/courseDocuments.js'
import { getSession } from '../utils/session.js'
import ScanReviewModal from './ScanReviewModal.jsx'
import { BarSkeleton, Loading, ShimmerProgressBar } from './LoadingSkeleton.jsx'
import pageStyles from '../styles/ProgramHeadWorkspace.module.sass'

// The Program Head's own file for one course offering, beside the table generated from the instructor's plan:
// kind 'co-po' or 'coaep' (server: /api/course-documents). When one is uploaded, the page's Export opens it
// instead of the generated table; the instructor's plan is never changed.

// The bar every Program Documents tab uses: what is uploaded, then its buttons (Template, Upload, View, Remove).
export const DocumentBar = ({ label, status, error, children }) => (
  <div className={pageStyles.docBar}>
    <span className={pageStyles.docBarIcon} aria-hidden="true"><FileText size={18} /></span>
    <span className={pageStyles.docBarText}>
      <span className={pageStyles.docBarLabel}>{label}</span>
      <span className={pageStyles.docBarStatus}>{status}</span>
    </span>
    {/* Buttons sit at the right edge on every tab, wherever the sentence ends. */}
    <div className={pageStyles.docBarActions}>{children}</div>
    {error && <span role="alert" style={{ color: 'var(--danger)', flexBasis: '100%' }}>{error}</span>}
  </div>
)

export const TemplateButton = ({ path, name, onError }) => (
  <button type="button" className="btn btn-secondary btn-sm" title="The spreadsheet layout to fill in"
    onClick={() => downloadFromApi(path, name).catch(() => onError?.('The template could not be downloaded.'))}>
    <Download size={14} /> Template
  </button>
)

// `onChange(doc)`: the uploaded file's { fileName, contentType, updatedAt, parsed }, or null when there is none.
// parsed: an Excel file read into the generated table's shape (server: utils/courseDocumentSheets.js).
// `onLoadingChange(bool)`: true until this course's first answer, so the page can hold its skeleton instead of
// showing "not uploaded yet" (onChange reports null while loading too).
const CourseDocumentBar = ({ pcId, kind, label, onChange, onLoadingChange }) => {
  const [doc, setDoc] = useState(undefined)
  // The first read failed: say so, rather than "not uploaded yet".
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  // Which button started the work in progress ('upload', 'scan' or 'remove'): that button shows the progress bar.
  const [busyAction, setBusyAction] = useState('')
  const [error, setError] = useState('')
  const fileRef = useRef(null)
  const scanRef = useRef(null)
  // A scan in review: { file, result }; saving: while "Use these" is sent.
  const [scan, setScan] = useState(null)
  const [saving, setSaving] = useState(false)
  const [scanError, setScanError] = useState('')
  const canEdit = getSession()?.role === 'program-head'
  // an instructor is assigned to the offering: the document stays as it is (no Upload, Replace, Scan or Remove)
  const [locked, setLocked] = useState(false)

  // `refresh`: after an upload, scan or remove. The current document stays on screen until the new answer is in
  // (no skeleton, no "not uploaded yet" in between), and a failed reload keeps it and shows the error.
  const load = useCallback(async ({ refresh = false } = {}) => {
    if (!pcId) return
    if (!refresh) { setDoc(undefined); setLoadFailed(false) }
    try {
      const info = await fetchJson(`/api/course-documents/${pcId}`)
      setDoc(info[kind] || null)
      setLocked(Boolean(info.locks?.[kind]))
      setLoadFailed(false)
    } catch (err) {
      if (refresh) setError(apiErrorMessage(err, `The ${label} could not be reloaded.`))
      else { setDoc(null); setLoadFailed(true) }
    }
  }, [pcId, kind, label])
  useEffect(() => { load() }, [load])
  useEffect(() => { onChange?.(doc ?? null) }, [doc, onChange])
  useEffect(() => { onLoadingChange?.(Boolean(pcId) && doc === undefined) }, [pcId, doc, onLoadingChange])

  const run = async (action, done, kind = '') => {
    setBusy(true); setBusyAction(kind); setError('')
    try { await action(); await load({ refresh: true }); toast(done) } catch (err) { alertDialog(apiErrorMessage(err, 'The change was not saved.'), { title: 'Not saved' }) } finally { setBusy(false); setBusyAction('') }
  }
  // Asked first: the document locks by itself once an instructor is assigned, so it is checked before it is saved.
  const upload = async (file) => {
    if (!file) return
    if (!(await confirmLockable(label))) { if (fileRef.current) fileRef.current.value = ''; return }
    return uploadNow(file)
  }
  const uploadNow = (file) => run(async () => {
    await fetchJson(`/api/course-documents/${pcId}/${kind}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file,
    })
    if (fileRef.current) fileRef.current.value = ''
  }, `${label} uploaded. View and Export now use it.`, 'upload')
  // Scan a picture or PDF of the form: what is read opens in "Check what was read"; nothing is saved yet.
  const startScan = async (file) => {
    if (!file) return
    setBusy(true); setBusyAction('scan'); setError('')
    try {
      const result = await fetchJson(`/api/course-documents/${pcId}/${kind}/scan`, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
      })
      setScanError('')
      setScan({ file, result })
    } catch (err) {
      alertDialog(apiErrorMessage(err, 'The file could not be scanned.'), { title: 'Scan failed' })
    } finally {
      setBusy(false); setBusyAction('')
      if (scanRef.current) scanRef.current.value = ''
    }
  }
  const saveScan = async (data) => {
    if (!(await confirmLockable(label))) return
    setSaving(true); setScanError('')
    try {
      await fetchJson(`/api/course-documents/${pcId}/${kind}/scanned`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }),
      })
      setScan(null)
      await load({ refresh: true })
      toast(`${label} saved from the scan.`)
    } catch (err) {
      setScanError(apiErrorMessage(err, 'The scan was not saved.'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!(await confirmDialog(`View and Export go back to the table generated from the plan.`, { title: `Remove the uploaded ${label}?`, confirmLabel: 'Remove', danger: true }))) return
    run(() => fetchJson(`/api/course-documents/${pcId}/${kind}`, { method: 'DELETE' }), `Uploaded ${label} removed.`, 'remove')
  }

  if (!pcId) return null
  if (doc === undefined) return <Loading label={`Loading the ${label}…`}><BarSkeleton /></Loading>
  return (
    <DocumentBar label={label} error={error} status={
      loadFailed ? 'could not be loaded. Reload the page to try again.'
        : !doc ? 'not uploaded yet.'
          : doc.parsed ? `${doc.fileName}, shown below.`
            : `${doc.fileName}, opened by Export.`
    }>
      {canEdit && <TemplateButton path={`/api/course-documents/template/${kind}`} name={`${kind === 'coaep' ? 'COAEP' : 'CO-PO'}-template.xlsx`} onError={setError} />}
      {canEdit && locked && (
        <span role="img" aria-label="Locked: an instructor is assigned" title="Locked: an instructor is already assigned to this course offering, so this document can no longer be changed"
          style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--ink-muted, #64748B)', padding: '0 4px', cursor: 'help' }}><Lock size={15} /></span>
      )}
      {canEdit && !locked && (
        <>
          <input ref={fileRef} type="file" accept=".pdf,.xlsx,.xls,application/pdf" hidden aria-label={`${label} file`} onChange={(e) => upload(e.target.files?.[0])} />
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busyAction === 'upload' ? <ShimmerProgressBar inline width={24} label={`Uploading the ${label}`} /> : <Upload size={14} />} {busy ? 'Checking…' : doc ? 'Replace' : 'Upload Excel or PDF'}
          </button>
          <input ref={scanRef} type="file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" hidden aria-label={`Scan ${label}`} onChange={(e) => startScan(e.target.files?.[0])} />
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} title="Read a photo or PDF of the form, then check it" onClick={() => scanRef.current?.click()}>
            {busyAction === 'scan' ? <ShimmerProgressBar inline width={24} label={`Reading the scanned ${label}`} /> : <Zap size={14} />} {busy ? 'Reading…' : 'Scan'}
          </button>
          {doc && <button type="button" className="btn btn-danger-outline btn-sm" disabled={busy} onClick={remove}>{busyAction === 'remove' && <ShimmerProgressBar inline width={24} label={`Removing the ${label}`} />} Remove</button>}
        </>
      )}
      {scan && <ScanReviewModal kind={kind} file={scan.file} result={scan.result} busy={saving} error={scanError}
        onCancel={() => setScan(null)} onUse={saveScan} />}
    </DocumentBar>
  )
}

export default CourseDocumentBar
