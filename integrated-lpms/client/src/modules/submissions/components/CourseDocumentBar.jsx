import { useCallback, useEffect, useRef, useState } from 'react'
import { alertDialog, confirmDialog, confirmLockable } from '../utils/appDialog.jsx'
import { toast } from '../utils/toast.jsx'
import { Download, FileText, Lock, Upload, Zap } from 'lucide-react'
import { fetchJson, apiErrorMessage } from '../utils/api.js'
import { downloadFromApi, openCourseDocument } from '../utils/courseDocuments.js'
import { getSession } from '../utils/session.js'
import ScanReviewModal from './ScanReviewModal.jsx'
import { BarSkeleton } from './LoadingSkeleton.jsx'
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
const CourseDocumentBar = ({ pcId, kind, label, onChange }) => {
  const [doc, setDoc] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef(null)
  const scanRef = useRef(null)
  // A scan in review: { file, result }; saving: while "Use these" is sent.
  const [scan, setScan] = useState(null)
  const [saving, setSaving] = useState(false)
  const [scanError, setScanError] = useState('')
  const canEdit = getSession()?.role === 'program-head'
  // the Program Head confirmed and locked it ("Confirm & lock"): it stays as it is (no Upload, Replace, Scan or Remove)
  const [locked, setLocked] = useState(false)
  const [planCos, setPlanCos] = useState(null)

  const load = useCallback(async () => {
    if (!pcId) return
    setDoc(undefined)
    try {
      const info = await fetchJson(`/api/course-documents/${pcId}`)
      setDoc(info[kind] || null)
      setLocked(Boolean(info.locks?.[kind]))
      setPlanCos(info.planCos || null)
    } catch {
      setDoc(null)
    }
  }, [pcId, kind])
  useEffect(() => { load() }, [load])
  useEffect(() => { onChange?.(doc ?? null) }, [doc, onChange])

  const run = async (action, done) => {
    setBusy(true); setError('')
    try { await action(); await load(); toast(done) } catch (err) { alertDialog(apiErrorMessage(err, 'The change was not saved.'), { title: 'Not saved' }) } finally { setBusy(false) }
  }
  const upload = (file) => file && run(async () => {
    await fetchJson(`/api/course-documents/${pcId}/${kind}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file,
    })
    if (fileRef.current) fileRef.current.value = ''
  }, `${label} uploaded. View and Export now use it.`)
  // Scan a picture or PDF of the form: what is read opens in "Check what was read"; nothing is saved yet.
  const startScan = async (file) => {
    if (!file) return
    setBusy(true); setError('')
    try {
      const result = await fetchJson(`/api/course-documents/${pcId}/${kind}/scan`, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
      })
      setScanError('')
      setScan({ file, result })
    } catch (err) {
      alertDialog(apiErrorMessage(err, 'The file could not be scanned.'), { title: 'Scan failed' })
    } finally {
      setBusy(false)
      if (scanRef.current) scanRef.current.value = ''
    }
  }
  const saveScan = async (data) => {
    setSaving(true); setScanError('')
    try {
      await fetchJson(`/api/course-documents/${pcId}/${kind}/scanned`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }),
      })
      setScan(null)
      await load()
      toast(`${label} saved from the scan.`)
    } catch (err) {
      setScanError(apiErrorMessage(err, 'The scan was not saved.'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!(await confirmDialog(`View and Export go back to the table generated from the plan.`, { title: `Remove the uploaded ${label}?`, confirmLabel: 'Remove', danger: true }))) return
    run(() => fetchJson(`/api/course-documents/${pcId}/${kind}`, { method: 'DELETE' }), `Uploaded ${label} removed.`)
  }

  if (!pcId) return null
  if (doc === undefined) return <BarSkeleton />
  return (
    <DocumentBar label={label} error={error} status={
      !doc ? 'none, built from the plan.'
          : doc.parsed ? `${doc.fileName}, shown below.`
            : `${doc.fileName}, opened by Export.`
    }>
      {canEdit && <TemplateButton path={`/api/course-documents/template/${kind}`} name={`${kind === 'coaep' ? 'COAEP' : 'CO-PO'}-template.xlsx`} onError={setError} />}
      {doc && <button type="button" className="btn btn-secondary btn-sm" onClick={() => openCourseDocument(pcId, kind, doc).catch(() => setError('The file could not be opened.'))}>View</button>}
      {canEdit && locked && (
        <span role="img" aria-label={`Locked: the ${label} is confirmed`} title={`Locked: the Program Head confirmed the ${label}, so it can no longer be changed`}
          style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--ink-muted, #64748B)', padding: '0 4px', cursor: 'help' }}><Lock size={15} /></span>
      )}
      {canEdit && !locked && (
        <>
          <input ref={fileRef} type="file" accept=".pdf,.xlsx,.xls,application/pdf" hidden aria-label={`${label} file`} onChange={(e) => upload(e.target.files?.[0])} />
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> {busy ? 'Checking…' : doc ? 'Replace' : 'Upload Excel or PDF'}
          </button>
          <input ref={scanRef} type="file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" hidden aria-label={`Scan ${label}`} onChange={(e) => startScan(e.target.files?.[0])} />
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} title="Read a photo or PDF of the form, then check it" onClick={() => scanRef.current?.click()}>
            <Zap size={14} /> {busy ? 'Reading…' : 'Scan'}
          </button>
          {doc && <button type="button" className="btn btn-danger-outline btn-sm" disabled={busy} onClick={remove}>Remove</button>}
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} title="Check it first: once locked it can no longer be changed"
            onClick={async () => { if (await confirmLockable(label)) run(() => fetchJson(`/api/course-documents/${pcId}/${kind}/lock`, { method: 'POST' }), `${label} confirmed and locked.`) }}>
            <Lock size={14} /> Confirm &amp; lock
          </button>
        </>
      )}
      {scan && <ScanReviewModal kind={kind} file={scan.file} result={scan.result} planCos={planCos} busy={saving} error={scanError}
        onCancel={() => setScan(null)} onUse={saveScan} />}
    </DocumentBar>
  )
}

export default CourseDocumentBar
