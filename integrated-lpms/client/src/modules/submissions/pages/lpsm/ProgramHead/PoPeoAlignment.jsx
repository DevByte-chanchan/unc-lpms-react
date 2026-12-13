import TermSelect from '../../../components/TermSelect.jsx'
import Select from '../../../components/Select.jsx'
import { alertDialog, confirmLockable } from '../../../utils/appDialog.jsx'
import { toast } from '../../../utils/toast.jsx'
import { useState, useEffect, useCallback, useRef } from 'react';
import { PenLine as Edit3, Check, X, Plus, Trash as Trash2, Upload, Zap, Download, Lock } from 'lucide-react';
import { SOURCE_LABEL } from '../../../utils/scanSource.js';
import { DocumentBar, TemplateButton } from '../../../components/CourseDocumentBar.jsx';
import SkeletonA from '../../../layouts/SkeletonA.jsx';
import { Loading, TableSkeleton, BarSkeleton, Bone, ShimmerProgressBar } from '../../../components/LoadingSkeleton.jsx';
import HeaderA from '../../../components/HeaderA.jsx';
import PDFViewerModal from '../../../components/PDFViewerModal.jsx';
import { buildPoPeoHtml } from '../../../utils/syllabusPdfHtml.js';
import { fetchJson, apiErrorMessage } from '../../../utils/api.js';
import unclogo from '../../../assets/unclogo.png';
import cc from '../../../styles/SyllabusPreview.module.sass';
import tbl from '../../../styles/AlignmentTables.module.sass';
import TableScrollRegion from '../../../components/TableScrollRegion.jsx';
import pageStyles from '../../../styles/ProgramHeadWorkspace.module.sass';
import styles from '../../../styles/PoPeoAlignment.module.sass';
import { titleClass } from '../../../../../shared/PageTitle.jsx';
import HeaderButton from '../../../../../shared/HeaderButton.jsx';

const MAX_PEO = 500;
const MAX_PO = 200;

const copyData = (data) => ({
  peos: data.peos.map(p => ({ statement: p.statement, missionAligned: p.missionAligned })),
  outcomes: data.outcomes.map(o => ({ id: o.id, text: o.text, peos: [...o.peos], gas: [...o.gas] }))
})


const toggle = (list, value) => (list.includes(value) ? list.filter(v => v !== value) : [...list, value].sort((a, b) => a - b))

// The program's master data, kept by its Program Head and read from the database: the program
// educational objectives (PEOs) with their relationship to the UNC mission statement, and the
// program outcomes (POs) with the PEOs and graduate attributes each supports.
// `tabs`: shown as the page header when this page is a tab of Program Documents.
const PoPeoAlignment = ({ tabs = null }) => {
  const [programs, setPrograms] = useState(null)
  const [programId, setProgramId] = useState('')
  const [data, setData] = useState(null)
  const [draft, setDraft] = useState(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  // The button that started the reading ('import' or 'scan'): that one shows the progress bar while the file is read.
  const [readKind, setReadKind] = useState('scan')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selectedFile, setSelectedFile] = useState(null)
  const importRef = useRef(null)
  const scanRef = useRef(null)

  useEffect(() => {
    let live = true
    fetchJson('/api/program-outcomes/programs')
      .then(result => {
        if (!live) return
        setPrograms(result.programs)
        const first = result.programs.find(program => program.outcomes > 0) || result.programs[0]
        if (first) setProgramId(String(first.id))
      })
      .catch(err => { if (live) { setPrograms([]); setError(apiErrorMessage(err, 'Could not load your programs.')) } })
    return () => { live = false }
  }, [])

  const load = useCallback(async (id) => {
    try {
      const result = await fetchJson(`/api/program-outcomes/${id}`)
      setData(result)
      setDraft(copyData(result))
      setError('')
    } catch (err) {
      setData(null)
      setError(apiErrorMessage(err, 'Could not load this program.'))
    }
  }, [])

  useEffect(() => {
    if (programId) load(programId)
  }, [programId, load])

  // A file as raw bytes to one of the program's document endpoints (controllers/programDocumentsController.js).
  const sendFile = (path, method, file) => fetchJson(`/api/program-outcomes/${programId}/${path}`, {
    method, headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file,
  })

  // The PO / PEO spreadsheet goes into the editor, not straight into the database: check it, then Save.
  const importSheet = async (file) => {
    if (!file) return
    // A PDF has no spreadsheet to import: it is read like a scan (its text exactly) into the same editor.
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      if (importRef.current) importRef.current.value = ''
      return scanSheets([file])
    }
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await sendFile('import', 'POST', file)
      setDraft({
        peos: result.peos,
        // Existing outcomes keep their ids by position, so course alignments to PO1, PO2... stay attached.
        outcomes: result.outcomes.map((o, i) => ({ id: data?.outcomes?.[i]?.id ?? null, text: o.text, peos: o.peos, gas: o.gas })),
      })
      setEditing(true)
      setNotice(`Read ${result.peos.length} PEOs, ${result.outcomes.length} POs. Check, then Save.`)
    } catch (err) {
      alertDialog(apiErrorMessage(err, 'The spreadsheet could not be read.'), { title: 'Import failed' })
    } finally {
      setBusy(false)
      if (importRef.current) importRef.current.value = ''
    }
  }

  // Scan photos or PDFs of the PEO / PO tables (one page per photo is fine): what is read goes into the editor,
  // like the spreadsheet import. Pages are read in order; PEOs and POs found on any of them are kept, once each.
  const scanSheets = async (fileList) => {
    const files = Array.from(fileList || [])
    if (!files.length) return
    setBusy(true); setError(''); setNotice('')
    try {
      const seen = (list, key, text) => list.some(x => x[key].toLowerCase().replace(/[^a-z0-9]/g, '') === text.toLowerCase().replace(/[^a-z0-9]/g, ''))
      const peosRead = []
      const outcomesRead = []
      const sources = new Set()
      const warnings = new Set()
      for (const file of files) {
        const result = await fetchJson(`/api/program-outcomes/${programId}/scan`, {
          method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
        })
        sources.add(SOURCE_LABEL[result.source] || 'Scanned')
        ;(result.warnings || []).forEach(w => warnings.add(w))
        result.peos.forEach(p => { if (!seen(peosRead, 'statement', p.statement)) peosRead.push(p) })
        result.outcomes.forEach(o => { if (!seen(outcomesRead, 'text', o.text)) outcomesRead.push(o) })
      }
      const current = data || { peos: [], outcomes: [] }
      const peosNext = peosRead.length ? peosRead : current.peos
      setDraft({
        peos: peosNext,
        // Existing outcomes keep their ids by position, so course alignments to PO1, PO2... stay attached; a page
        // with only PEOs (or only POs) leaves the other table as it was.
        outcomes: (outcomesRead.length ? outcomesRead : current.outcomes).map((o, i) => ({
          id: current.outcomes?.[i]?.id ?? null, text: o.text,
          peos: (o.peos || []).filter(n => n <= peosNext.length), gas: o.gas || [],
        })),
      })
      setEditing(true)
      setNotice(`${[...sources].join(', ')}: ${peosRead.length} PEOs, ${outcomesRead.length} POs. ${[...warnings].join(' ')} Check, then Save.`.replace(/\s+/g, ' '))
    } catch (err) {
      alertDialog(apiErrorMessage(err, 'The file could not be scanned.'), { title: 'Scan failed' })
    } finally {
      setBusy(false)
      if (scanRef.current) scanRef.current.value = ''
    }
  }

  const rows = editing ? draft : data
  const peos = rows?.peos || []
  const outcomes = rows?.outcomes || []
  const programName = data?.program?.name || ''
  // Locked by themselves once an instructor is assigned to a course of this program this term (server:
  // programOutcomeFilesController.programLocked): no edit then.
  const poLocked = Boolean(data?.locks?.['po-peo'])
  const canPo = Boolean(data?.canEdit) && !poLocked
  const LockMark = ({ what }) => (
    <span role="img" aria-label={`Locked: the ${what}`} title={`Locked: an instructor is already assigned to a course of this program this term, so the ${what} can no longer be changed`}
      style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--ink-muted, #64748B)', padding: '0 4px', cursor: 'help' }}><Lock size={15} /></span>
  )
  const gaLabels = data?.graduateAttributes || ['EC', 'CL', 'ERC', 'LL']

  const update = (change) => setDraft(current => change(current))

  const removePeo = (index) => update(current => ({
    peos: current.peos.filter((_, i) => i !== index),
    // Marks follow the PEO numbers: drop the removed one and shift the ones after it.
    outcomes: current.outcomes.map(o => ({ ...o, peos: o.peos.filter(n => n !== index + 1).map(n => (n > index + 1 ? n - 1 : n)) }))
  }))

  const startEdit = () => { setNotice(''); setError(''); setDraft(copyData(data)); setEditing(true) }
  const cancelEdit = () => { setDraft(copyData(data)); setEditing(false); setError('') }

  const save = async () => {
    if (!(await confirmLockable('PO and PEO table'))) return
    setBusy(true)
    setError('')
    try {
      const result = await fetchJson(`/api/program-outcomes/${programId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft)
      })
      setData(result)
      setDraft(copyData(result))
      setEditing(false)
      toast('Program outcomes saved.')
    } catch (err) {
      alertDialog(apiErrorMessage(err, 'The program outcomes were not saved.'), { title: 'Not saved' })
    } finally {
      setBusy(false)
    }
  }

  const handleView = () => {
    if (!data) return
    const logoUrl = new URL(unclogo, window.location.origin).href
    const html = buildPoPeoHtml(logoUrl, programName, outcomes.map(o => ({ text: o.text, peos: o.peos, gas: o.gas })), { peos })
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    setSelectedFile({ name: `${programName || 'Program'}_PO_PEO_Alignment.html`, file_url: url })
  }

  const markCell = (on, canToggle, onClick, key) => (
    <td key={key} className={`${cc.mappingCell} ${canToggle ? tbl.clickable : ''}`} onClick={canToggle ? onClick : undefined}>
      {on ? '✔' : (canToggle ? '☐' : '')}
    </td>
  )

  const content = (
    <div className={`${pageStyles.page} ${pageStyles.flowPage}`}>
      <div className={pageStyles.pageHeader}>
        {tabs || <h2 className={titleClass}>Program Outcomes &amp; PEO Alignment</h2>}
        <div className={pageStyles.pageHeaderActions}>
          {!editing ? (
            <>
              {canPo && (
                <HeaderButton onClick={startEdit} icon={<Edit3 />}>Edit</HeaderButton>
              )}
              <HeaderButton variant="primary" onClick={handleView} disabled={!data} icon={<Download />}>Export</HeaderButton>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-secondary" onClick={cancelEdit} disabled={busy}>
                <X size={16} /> Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
                {busy ? <ShimmerProgressBar inline width={28} label="Saving the PO and PEO" /> : <Check size={16} />} {busy ? 'Saving…' : 'Save'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className={pageStyles.toolbarControls}>
        <Select variant="pill" prefix="Program:" value={programId} onChange={event => { setNotice(''); setProgramId(event.target.value) }} disabled={editing} aria-label="Select program">
            {(programs || []).map(program => <option key={program.id} value={program.id}>{program.name}</option>)}
          </Select>
        {/* the term the lock is counted for (an instructor assigned this term locks PO / PEO) */}
        <TermSelect />
      </div>

      {/* Until the programs and the chosen program are in (not when there is no program at all: that says so below). */}
      {!data && !error && !(programs !== null && programs.length === 0) && (
        <Loading label="Loading the program…">
          <BarSkeleton buttons={3} />
          <Bone w={420} h={18} style={{ margin: '18px 0 12px' }} />
          <TableSkeleton form rows={3} cols={[56, '1fr', 160]} rowHeight={56} />
          <Bone w={420} h={18} style={{ margin: '22px 0 12px' }} />
          <TableSkeleton form rows={4} cols={[56, '1fr', 60, 60, 60, 60, 60, 60, 60]} rowHeight={56} />
        </Loading>
      )}

      {data && data.canEdit && poLocked && (
        <DocumentBar label="PO and PEO table" status="locked: an instructor is assigned this term."><LockMark what="PO and PEO table" /></DocumentBar>
      )}
      {data && canPo && (
        <DocumentBar label="Import" status={editing ? 'check, then Save.' : 'Excel or PDF fills the tables below.'}>
          <TemplateButton path="/api/program-outcomes/template.xlsx" name="PO-PEO-template.xlsx" onError={setError} />
          <input ref={importRef} type="file" accept=".xlsx,.xls,.pdf,application/pdf" hidden aria-label="PO and PEO spreadsheet" onChange={e => importSheet(e.target.files?.[0])} />
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setReadKind('import'); importRef.current?.click() }} disabled={busy || editing}>
            {busy && !editing && readKind === 'import' ? <ShimmerProgressBar inline width={24} label="Reading the file" /> : <Upload size={14} />} {busy && readKind === 'import' ? 'Reading…' : 'Upload Excel or PDF'}
          </button>
          <input ref={scanRef} type="file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" multiple hidden aria-label="Scan PO and PEO pages" onChange={e => scanSheets(e.target.files)} />
          <button type="button" className="btn btn-secondary btn-sm" title="Read photos or a PDF of the PEO / PO tables, then check them" onClick={() => { setReadKind('scan'); scanRef.current?.click() }} disabled={busy || editing}>
            {busy && !editing && readKind === 'scan' ? <ShimmerProgressBar inline width={24} label="Reading the scanned pages" /> : <Zap size={14} />} {busy && readKind === 'scan' ? 'Reading…' : 'Scan'}
          </button>
        </DocumentBar>
      )}

      {/* Ready for learning plans? Courses of this program cannot be assigned until it is (server: utils/programReadiness.js). */}
      {data?.readiness && (
        <div role="status" className={data.readiness.complete ? styles.ok : styles.alert}>
          {data.readiness.complete
            ? `Ready: ${data.readiness.pos} POs, ${data.readiness.peos} PEOs.`
            : `Not ready, courses can't be assigned. Missing: ${data.readiness.missing.join('; ')}.`}
        </div>
      )}
      {/* Locked for the term once an instructor is assigned to one of the program's courses (server: programLocked). */}
      {error && <div role="alert" className={styles.alert}>{error}</div>}
      {notice && <div role="status" className={styles.ok}>{notice}</div>}

      {programs !== null && programs.length === 0 && !error && (
        <div className={pageStyles.contextBar}><span>No program is assigned to you yet. Ask the Dean to assign one.</span></div>
      )}

      {data && (
        <>
          {editing && <p className={pageStyles.contextLine}>Save or cancel these changes before switching programs.</p>}

          <h3 className={styles.sectionTitle}>Program educational objectives (PEOs) and the UNC mission statement</h3>
          <div style={{ minWidth: 0 }}><TableScrollRegion label="PEOs and the UNC Mission Statement" minWidth={640} className={`${cc.tableScrollWrapper} ${tbl.plainWrap} ${pageStyles.flowTable}`}>
            <table className={`${cc.alignmentTable} ${tbl.plain}`}>
              <colgroup>
                <col style={{ width: 56 }} />
                <col />
                <col style={{ width: 130 }} />
                {editing && <col style={{ width: 56 }} />}
              </colgroup>
              <thead>
                <tr>
                  <th className={cc.poHeader}>#</th>
                  <th className={cc.firstColHeader}>PROGRAM EDUCATIONAL OBJECTIVES (PEOs)</th>
                  <th className={cc.poHeader} style={{ whiteSpace: 'normal', width: 130 }}>UNC MISSION STATEMENT</th>
                  {editing && <th className={cc.poHeader} aria-label="Remove" style={{ width: 56, minWidth: 56, maxWidth: 56, padding: 0 }} />}
                </tr>
              </thead>
              <tbody>
                {peos.length === 0 && (
                  <tr><td colSpan={editing ? 4 : 3} className={styles.empty}>No PEOs yet.{data.canEdit ? ' Choose Edit to add them.' : ''}</td></tr>
                )}
                {peos.map((peo, i) => (
                  <tr key={i}>
                    <td className={cc.mappingCell}>{i + 1}</td>
                    <td className={cc.descCell}>
                      {editing
                        ? <textarea className={styles.textInput} rows={2} maxLength={MAX_PEO} value={peo.statement} aria-label={`PEO ${i + 1}`}
                            onChange={event => update(c => ({ ...c, peos: c.peos.map((p, k) => (k === i ? { ...p, statement: event.target.value } : p)) }))} />
                        : peo.statement}
                    </td>
                    {markCell(peo.missionAligned, editing, () => update(c => ({ ...c, peos: c.peos.map((p, k) => (k === i ? { ...p, missionAligned: !p.missionAligned } : p)) })))}
                    {editing && (
                      <td className={cc.mappingCell} style={{ width: 56, minWidth: 56, maxWidth: 56, padding: 0 }}>
                        <button type="button" className={styles.iconButton} onClick={() => removePeo(i)} title={`Remove PEO ${i + 1}`} aria-label={`Remove PEO ${i + 1}`}><Trash2 size={16} /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScrollRegion></div>
          {editing && (
            <button type="button" className={styles.addButton} onClick={() => update(c => ({ ...c, peos: [...c.peos, { statement: '', missionAligned: false }] }))}>
              <Plus size={16} /> Add PEO
            </button>
          )}

          <h3 className={styles.sectionTitle}>Program outcomes (POs)</h3>
          <div style={{ minWidth: 0 }}><TableScrollRegion label="Program outcomes and PEO alignment" minWidth={960} className={`${cc.tableScrollWrapper} ${tbl.plainWrap} ${pageStyles.flowTable}`}>
            <table className={`${cc.alignmentTable} ${tbl.plain}`}>
              <colgroup>
                {peos.map((_, i) => <col key={i} style={{ width: 40 }} />)}
                <col style={{ width: 56 }} />
                <col />
                {gaLabels.map(label => <col key={label} style={{ width: 48 }} />)}
                {editing && <col style={{ width: 56 }} />}
              </colgroup>
              <thead>
                <tr>
                  {peos.length > 0 && <th colSpan={peos.length} className={cc.poHeader}>PEOs</th>}
                  <th colSpan={2} className={cc.firstColHeader}>PROGRAM OUTCOMES (POs)</th>
                  <th colSpan={gaLabels.length} className={cc.poHeader}>GRADUATE ATTRIBUTES</th>
                  {editing && <th className={cc.poHeader} aria-label="Remove" style={{ width: 56, minWidth: 56, maxWidth: 56, padding: 0 }} />}
                </tr>
                <tr>
                  {peos.map((_, i) => <th key={i} className={cc.poHeader}>{i + 1}</th>)}
                  <th colSpan={2} className={cc.firstColHeader} style={{ fontWeight: 400 }}>
                    By the time of graduation, the students of the <strong>{programName}</strong> program shall have the ability to:
                  </th>
                  {gaLabels.map(label => <th key={label} className={cc.poHeader}>{label}</th>)}
                  {editing && <th className={cc.poHeader} style={{ width: 56, minWidth: 56, maxWidth: 56, padding: 0 }} />}
                </tr>
              </thead>
              <tbody>
                {outcomes.length === 0 && (
                  <tr><td colSpan={peos.length + gaLabels.length + (editing ? 3 : 2)} className={styles.empty}>No program outcomes yet.{data.canEdit ? ' Choose Edit to add them.' : ''}</td></tr>
                )}
                {outcomes.map((po, i) => (
                  <tr key={po.id ?? `new-${i}`}>
                    {peos.map((_, pi) => markCell(po.peos.includes(pi + 1), editing, () => update(c => ({ ...c, outcomes: c.outcomes.map((o, k) => (k === i ? { ...o, peos: toggle(o.peos, pi + 1) } : o)) })), `peo-${pi}`))}
                    <td className={cc.mappingCell}>PO{i + 1}</td>
                    <td className={cc.descCell}>
                      {editing
                        ? <textarea className={styles.textInput} rows={2} maxLength={MAX_PO} value={po.text} aria-label={`PO ${i + 1}`}
                            onChange={event => update(c => ({ ...c, outcomes: c.outcomes.map((o, k) => (k === i ? { ...o, text: event.target.value } : o)) }))} />
                        : po.text}
                    </td>
                    {gaLabels.map((label, gi) => markCell(po.gas.includes(gi + 1), editing, () => update(c => ({ ...c, outcomes: c.outcomes.map((o, k) => (k === i ? { ...o, gas: toggle(o.gas, gi + 1) } : o)) })), `ga-${gi}`))}
                    {editing && (
                      <td className={cc.mappingCell} style={{ width: 56, minWidth: 56, maxWidth: 56, padding: 0 }}>
                        <button type="button" className={styles.iconButton} onClick={() => update(c => ({ ...c, outcomes: c.outcomes.filter((_, k) => k !== i) }))} title={`Remove PO${i + 1}`} aria-label={`Remove PO${i + 1}`}><Trash2 size={16} /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScrollRegion></div>
          {editing && (
            <button type="button" className={styles.addButton} onClick={() => update(c => ({ ...c, outcomes: [...c.outcomes, { text: '', peos: [], gas: [] }] }))}>
              <Plus size={16} /> Add program outcome
            </button>
          )}
        </>
      )}

      {selectedFile && (
        <PDFViewerModal
          file={selectedFile}
          kind="PO & PEO Alignment"
          onClose={() => {
            if (selectedFile.file_url?.startsWith('blob:')) URL.revokeObjectURL(selectedFile.file_url)
            setSelectedFile(null)
          }}
          onExport={(f) => {
            if (f.file_url) {
              const a = document.createElement('a');
              a.href = f.file_url;
              a.download = f.name || 'document';
              a.click();
            }
          }}
        />
      )}
    </div>
  )

  return (
    <SkeletonA
      header={<HeaderA role="Program Head" />}
      content={content}
    />
  )
}

export default PoPeoAlignment
