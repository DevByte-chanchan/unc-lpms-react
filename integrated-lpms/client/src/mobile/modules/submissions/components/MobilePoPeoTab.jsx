import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Edit3,
  FileText,
  Lock,
  Plus,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import unclogo from '../../../../assets/unclogo.png';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import { downloadFromApi } from '../../../../modules/submissions/utils/courseDocuments.js';
import { buildPoPeoHtml } from '../../../../modules/submissions/utils/syllabusPdfHtml.js';
import { SOURCE_LABEL } from '../../../../modules/submissions/utils/scanSource.js';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const MAX_PEO = 500;
const MAX_PO = 200;

const copyData = (data) => ({
  peos: (data?.peos || []).map((p) => ({
    statement: p.statement,
    missionAligned: p.missionAligned,
  })),
  outcomes: (data?.outcomes || []).map((o) => ({
    id: o.id,
    text: o.text,
    peos: [...(o.peos || [])],
    gas: [...(o.gas || [])],
  })),
});

const toggleNum = (list, value) =>
  list.includes(value)
    ? list.filter((v) => v !== value)
    : [...list, value].sort((a, b) => a - b);

/**
 * Mobile & Tablet PO and PEO Alignment Tab (mirrors PoPeoAlignment.jsx).
 * Converts wide alignment matrices into crisp stacked PEO & PO cards with tappable toggle chips.
 */
export function MobilePoPeoTab() {
  const [programs, setPrograms] = useState(null);
  const [programId, setProgramId] = useState('');
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [readKind, setReadKind] = useState('scan');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [exportFile, setExportFile] = useState(null);

  const importRef = useRef(null);
  const scanRef = useRef(null);

  useEffect(() => {
    let live = true;
    fetchJson('/api/program-outcomes/programs')
      .then((result) => {
        if (!live) return;
        setPrograms(result.programs || []);
        const first =
          (result.programs || []).find((p) => p.outcomes > 0) || (result.programs || [])[0];
        if (first) setProgramId(String(first.id));
      })
      .catch((err) => {
        if (live) {
          setPrograms([]);
          setError(apiErrorMessage(err, 'Could not load your programs.'));
        }
      });
    return () => {
      live = false;
    };
  }, []);

  const load = useCallback(async (id) => {
    try {
      const result = await fetchJson(`/api/program-outcomes/${id}`);
      setData(result);
      setDraft(copyData(result));
      setError('');
    } catch (err) {
      setData(null);
      setError(apiErrorMessage(err, 'Could not load this program.'));
    }
  }, []);

  useEffect(() => {
    if (programId) load(programId);
  }, [programId, load]);

  const sendFile = (path, method, file) =>
    fetchJson(`/api/program-outcomes/${programId}/${path}`, {
      method,
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: file,
    });

  const scanSheets = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const seen = (list, key, text) =>
        list.some(
          (x) =>
            x[key].toLowerCase().replace(/[^a-z0-9]/g, '') ===
            text.toLowerCase().replace(/[^a-z0-9]/g, '')
        );
      const peosRead = [];
      const outcomesRead = [];
      const sources = new Set();
      const warnings = new Set();
      for (const file of files) {
        const result = await fetchJson(`/api/program-outcomes/${programId}/scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        });
        sources.add(SOURCE_LABEL[result.source] || 'Scanned');
        (result.warnings || []).forEach((w) => warnings.add(w));
        (result.peos || []).forEach((p) => {
          if (!seen(peosRead, 'statement', p.statement)) peosRead.push(p);
        });
        (result.outcomes || []).forEach((o) => {
          if (!seen(outcomesRead, 'text', o.text)) outcomesRead.push(o);
        });
      }
      const current = data || { peos: [], outcomes: [] };
      const peosNext = peosRead.length ? peosRead : current.peos;
      setDraft({
        peos: peosNext,
        outcomes: (outcomesRead.length ? outcomesRead : current.outcomes).map((o, i) => ({
          id: current.outcomes?.[i]?.id ?? null,
          text: o.text,
          peos: (o.peos || []).filter((n) => n <= peosNext.length),
          gas: o.gas || [],
        })),
      });
      setEditing(true);
      setNotice(
        `${[...sources].join(', ')}: ${peosRead.length} PEOs, ${outcomesRead.length} POs. ${[
          ...warnings,
        ].join(' ')} Check, then Save.`.replace(/\s+/g, ' ')
      );
    } catch (err) {
      setError(apiErrorMessage(err, 'The file could not be scanned.'));
    } finally {
      setBusy(false);
      if (scanRef.current) scanRef.current.value = '';
    }
  };

  const importSheet = async (file) => {
    if (!file) return;
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      if (importRef.current) importRef.current.value = '';
      return scanSheets([file]);
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await sendFile('import', 'POST', file);
      setDraft({
        peos: result.peos,
        outcomes: result.outcomes.map((o, i) => ({
          id: data?.outcomes?.[i]?.id ?? null,
          text: o.text,
          peos: o.peos,
          gas: o.gas,
        })),
      });
      setEditing(true);
      setNotice(
        `Read ${result.peos.length} PEOs, ${result.outcomes.length} POs. Check, then Save.`
      );
    } catch (err) {
      setError(apiErrorMessage(err, 'The spreadsheet could not be read.'));
    } finally {
      setBusy(false);
      if (importRef.current) importRef.current.value = '';
    }
  };

  const rows = editing ? draft : data;
  const peos = rows?.peos || [];
  const outcomes = rows?.outcomes || [];
  const programName = data?.program?.name || '';
  const poLocked = Boolean(data?.locks?.['po-peo']);
  const canPo = Boolean(data?.canEdit) && !poLocked;
  const gaLabels = data?.graduateAttributes || ['EC', 'CL', 'ERC', 'LL'];

  const updateDraft = (fn) => setDraft((curr) => fn(curr));

  const removePeo = (index) =>
    updateDraft((curr) => ({
      peos: curr.peos.filter((_, i) => i !== index),
      outcomes: curr.outcomes.map((o) => ({
        ...o,
        peos: o.peos
          .filter((n) => n !== index + 1)
          .map((n) => (n > index + 1 ? n - 1 : n)),
      })),
    }));

  const executeSave = async () => {
    setConfirmSaveOpen(false);
    setBusy(true);
    setError('');
    try {
      const result = await fetchJson(`/api/program-outcomes/${programId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      setData(result);
      setDraft(copyData(result));
      setEditing(false);
      mobileToast('Program outcomes saved.');
    } catch (err) {
      setError(apiErrorMessage(err, 'The program outcomes were not saved.'));
    } finally {
      setBusy(false);
    }
  };

  const handleExport = () => {
    if (!data) return;
    const logoUrl = new URL(unclogo, window.location.origin).href;
    const html = buildPoPeoHtml(
      logoUrl,
      programName,
      outcomes.map((o) => ({ text: o.text, peos: o.peos, gas: o.gas })),
      { peos }
    );
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    setExportFile({
      title: `${programName || 'Program'} · PO & PEO Alignment`,
      file_name: `${programName || 'Program'}_PO_PEO_Alignment.html`,
      file_url: url,
    });
  };

  const closeExport = () => {
    if (exportFile?.file_url?.startsWith('blob:')) URL.revokeObjectURL(exportFile.file_url);
    setExportFile(null);
  };

  return (
    <div className={styles.pageStack}>
      {/* Program & Term Selectors */}
      <div className={styles.toolbarStack}>
        <div className={styles.fieldGroup}>
          <label htmlFor="m-popeo-program" className={styles.fieldLabel}>
            Program
          </label>
          <select
            id="m-popeo-program"
            className={styles.selectInput}
            value={programId}
            disabled={editing || !programs?.length}
            onChange={(e) => {
              setNotice('');
              setProgramId(e.target.value);
            }}
          >
            {(programs || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <MobileTermPicker fullWidth hidePlanned />

        {/* Action Buttons Row */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {!editing ? (
            <>
              {canPo && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSecondary}`}
                  style={{ flex: 1 }}
                  onClick={() => {
                    setNotice('');
                    setError('');
                    setDraft(copyData(data));
                    setEditing(true);
                  }}
                >
                  <Edit3 size={16} aria-hidden="true" />
                  <span>Edit</span>
                </button>
              )}
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ flex: 1 }}
                disabled={!data}
                onClick={handleExport}
              >
                <Download size={16} aria-hidden="true" />
                <span>Export</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                style={{ flex: 1 }}
                disabled={busy}
                onClick={() => {
                  setDraft(copyData(data));
                  setEditing(false);
                  setError('');
                }}
              >
                <X size={16} aria-hidden="true" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ flex: 1 }}
                disabled={busy}
                onClick={() => setConfirmSaveOpen(true)}
              >
                {busy ? <MShimmerBar inline width={24} label="Saving…" /> : <Check size={16} aria-hidden="true" />}
                <span>{busy ? 'Saving…' : 'Save'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Lock or Import Bar */}
      {data && data.canEdit && poLocked && (
        <div className={styles.docBarCard}>
          <div className={styles.docBarTop}>
            <span className={styles.docBarIcon} aria-hidden="true">
              <Lock size={18} />
            </span>
            <div>
              <strong style={{ fontSize: 14.5, color: 'var(--m-ink)' }}>PO and PEO table locked</strong>
              <div style={{ fontSize: 13.5, color: 'var(--m-ink-muted)', marginTop: 2 }}>
                An instructor is already assigned to a course of this program this term.
              </div>
            </div>
          </div>
        </div>
      )}

      {data && canPo && (
        <div className={styles.docBarCard}>
          <div className={styles.docBarTop}>
            <span className={styles.docBarIcon} aria-hidden="true">
              <FileText size={18} />
            </span>
            <div>
              <strong style={{ fontSize: 14.5, color: 'var(--m-ink)' }}>Import or Scan</strong>
              <div style={{ fontSize: 13.5, color: 'var(--m-ink-muted)', marginTop: 2 }}>
                {editing
                  ? 'Review imported values below, then tap Save.'
                  : 'Fill PEOs and POs from Excel, PDF, or photos.'}
              </div>
            </div>
          </div>
          <div className={styles.docBarActions}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
              onClick={() =>
                downloadFromApi('/api/program-outcomes/template.xlsx', 'PO-PEO-template.xlsx').catch(
                  () => setError('The template could not be downloaded.')
                )
              }
            >
              <Download size={14} aria-hidden="true" />
              <span>Template</span>
            </button>

            <input
              ref={importRef}
              type="file"
              accept=".xlsx,.xls,.pdf,application/pdf"
              hidden
              onChange={(e) => importSheet(e.target.files?.[0])}
            />
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
              disabled={busy || editing}
              onClick={() => {
                setReadKind('import');
                importRef.current?.click();
              }}
            >
              {busy && !editing && readKind === 'import' ? (
                <MShimmerBar inline width={22} label="Reading…" />
              ) : (
                <Upload size={14} aria-hidden="true" />
              )}
              <span>{busy && readKind === 'import' ? 'Reading…' : 'Upload Excel/PDF'}</span>
            </button>

            <input
              ref={scanRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf,.pdf"
              multiple
              hidden
              onChange={(e) => scanSheets(e.target.files)}
            />
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
              disabled={busy || editing}
              onClick={() => {
                setReadKind('scan');
                scanRef.current?.click();
              }}
            >
              {busy && !editing && readKind === 'scan' ? (
                <MShimmerBar inline width={22} label="Scanning…" />
              ) : (
                <Zap size={14} aria-hidden="true" />
              )}
              <span>{busy && readKind === 'scan' ? 'Reading…' : 'Scan'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Readiness, Error & Notice Banners */}
      {data?.readiness && (
        <MobileAlert tone={data.readiness.complete ? 'success' : 'error'}>
          {data.readiness.complete
            ? `Ready for learning plans: ${data.readiness.pos} POs, ${data.readiness.peos} PEOs.`
            : `Not ready — courses cannot be assigned yet. Missing: ${data.readiness.missing.join('; ')}.`}
        </MobileAlert>
      )}
      {error && <MobileAlert tone="error">{error}</MobileAlert>}
      {notice && <MobileAlert tone="success">{notice}</MobileAlert>}

      {/* Loading / Empty */}
      {!data && !error && !(programs !== null && programs.length === 0) && (
        <MCardSkeleton count={3} label="Loading program outcomes…" />
      )}

      {programs !== null && programs.length === 0 && !error && (
        <div className={styles.emptyBox}>
          <h3 className={styles.emptyTitle}>No program assigned</h3>
          <p className={styles.emptyHint}>Ask the Dean to assign a program to your account.</p>
        </div>
      )}

      {data && (
        <>
          {/* PEOs Section */}
          <section className={styles.sectionBlock}>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--m-ink)' }}>
              Program Educational Objectives (PEOs)
            </div>
            {peos.length === 0 ? (
              <div className={styles.emptyBox}>
                <p className={styles.emptyHint}>
                  No PEOs yet.{canPo ? ' Tap Edit above to add them.' : ''}
                </p>
              </div>
            ) : (
              <div className={styles.cardGrid}>
                {peos.map((peo, i) => (
                  <article key={i} className={styles.card}>
                    <div className={styles.cardTopRow}>
                      <span className={`${styles.pill} ${styles.pillNeutral}`}>PEO {i + 1}</span>
                      {editing ? (
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Remove PEO ${i + 1}`}
                          onClick={() => removePeo(i)}
                        >
                          <Trash2 size={16} color="var(--m-crimson)" aria-hidden="true" />
                        </button>
                      ) : (
                        <span
                          className={`${styles.pill} ${
                            peo.missionAligned ? styles.pillApproved : styles.pillNeutral
                          }`}
                        >
                          {peo.missionAligned ? 'Mission Aligned' : 'Not Aligned'}
                        </span>
                      )}
                    </div>

                    {editing ? (
                      <>
                        <textarea
                          className={styles.textArea}
                          rows={2}
                          maxLength={MAX_PEO}
                          aria-label={`PEO ${i + 1}`}
                          value={peo.statement}
                          onChange={(e) =>
                            updateDraft((c) => ({
                              ...c,
                              peos: c.peos.map((p, k) =>
                                k === i ? { ...p, statement: e.target.value } : p
                              ),
                            }))
                          }
                        />
                        <button
                          type="button"
                          className={`${styles.toggleMarkBtn} ${
                            peo.missionAligned ? styles.toggleMarkOn : ''
                          }`}
                          onClick={() =>
                            updateDraft((c) => ({
                              ...c,
                              peos: c.peos.map((p, k) =>
                                k === i ? { ...p, missionAligned: !p.missionAligned } : p
                              ),
                            }))
                          }
                        >
                          {peo.missionAligned && <Check size={15} aria-hidden="true" />}
                          <span>UNC Mission Aligned</span>
                        </button>
                      </>
                    ) : (
                      <div style={{ fontSize: 15, color: 'var(--m-ink)', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                        {peo.statement}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}

            {editing && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnBlock}`}
                onClick={() =>
                  updateDraft((c) => ({
                    ...c,
                    peos: [...c.peos, { statement: '', missionAligned: false }],
                  }))
                }
              >
                <Plus size={16} aria-hidden="true" />
                <span>Add PEO</span>
              </button>
            )}
          </section>

          {/* POs Section */}
          <section className={styles.sectionBlock}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--m-ink)' }}>
                Program Outcomes (POs)
              </div>
              <div style={{ fontSize: 13.5, color: 'var(--m-ink-muted)', marginTop: 2 }}>
                By graduation, students of <strong>{programName}</strong> shall have the ability to:
              </div>
            </div>

            {outcomes.length === 0 ? (
              <div className={styles.emptyBox}>
                <p className={styles.emptyHint}>
                  No program outcomes yet.{canPo ? ' Tap Edit above to add them.' : ''}
                </p>
              </div>
            ) : (
              <div className={styles.cardGrid}>
                {outcomes.map((po, i) => (
                  <article key={po.id ?? `new-${i}`} className={styles.card}>
                    <div className={styles.cardTopRow}>
                      <span className={`${styles.pill} ${styles.pillPending}`}>PO{i + 1}</span>
                      {editing && (
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Remove PO${i + 1}`}
                          onClick={() =>
                            updateDraft((c) => ({
                              ...c,
                              outcomes: c.outcomes.filter((_, k) => k !== i),
                            }))
                          }
                        >
                          <Trash2 size={16} color="var(--m-crimson)" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {editing ? (
                      <textarea
                        className={styles.textArea}
                        rows={2}
                        maxLength={MAX_PO}
                        aria-label={`PO ${i + 1}`}
                        value={po.text}
                        onChange={(e) =>
                          updateDraft((c) => ({
                            ...c,
                            outcomes: c.outcomes.map((o, k) =>
                              k === i ? { ...o, text: e.target.value } : o
                            ),
                          }))
                        }
                      />
                    ) : (
                      <div style={{ fontSize: 15, color: 'var(--m-ink)', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                        {po.text}
                      </div>
                    )}

                    {/* PEO Alignments */}
                    {peos.length > 0 && (
                      <div className={styles.fieldGroup}>
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-ink-muted)' }}>
                          Aligned PEOs
                        </span>
                        <div className={styles.toggleChipGrid}>
                          {peos.map((_, pi) => {
                            const on = (po.peos || []).includes(pi + 1);
                            if (!editing && !on) return null;
                            return editing ? (
                              <button
                                key={pi}
                                type="button"
                                className={`${styles.toggleMarkBtn} ${on ? styles.toggleMarkOn : ''}`}
                                onClick={() =>
                                  updateDraft((c) => ({
                                    ...c,
                                    outcomes: c.outcomes.map((o, k) =>
                                      k === i ? { ...o, peos: toggleNum(o.peos, pi + 1) } : o
                                    ),
                                  }))
                                }
                              >
                                PEO {pi + 1}
                              </button>
                            ) : (
                              <span key={pi} className={`${styles.pill} ${styles.pillApproved}`}>
                                PEO {pi + 1}
                              </span>
                            );
                          })}
                          {!editing && !(po.peos || []).length && (
                            <span style={{ fontSize: 13, color: 'var(--m-ink-faint)' }}>None</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Graduate Attributes */}
                    <div className={styles.fieldGroup}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-ink-muted)' }}>
                        Graduate Attributes
                      </span>
                      <div className={styles.toggleChipGrid}>
                        {gaLabels.map((label, gi) => {
                          const on = (po.gas || []).includes(gi + 1);
                          if (!editing && !on) return null;
                          return editing ? (
                            <button
                              key={label}
                              type="button"
                              className={`${styles.toggleMarkBtn} ${on ? styles.toggleMarkOn : ''}`}
                              onClick={() =>
                                updateDraft((c) => ({
                                  ...c,
                                  outcomes: c.outcomes.map((o, k) =>
                                    k === i ? { ...o, gas: toggleNum(o.gas, gi + 1) } : o
                                  ),
                                }))
                              }
                            >
                              {label}
                            </button>
                          ) : (
                            <span key={label} className={`${styles.pill} ${styles.pillNeutral}`}>
                              {label}
                            </span>
                          );
                        })}
                        {!editing && !(po.gas || []).length && (
                          <span style={{ fontSize: 13, color: 'var(--m-ink-faint)' }}>None</span>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {editing && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnBlock}`}
                onClick={() =>
                  updateDraft((c) => ({
                    ...c,
                    outcomes: [...c.outcomes, { text: '', peos: [], gas: [] }],
                  }))
                }
              >
                <Plus size={16} aria-hidden="true" />
                <span>Add Program Outcome</span>
              </button>
            )}
          </section>
        </>
      )}

      <MobileConfirmSheet
        open={confirmSaveOpen}
        title="Save PO and PEO table?"
        message="Once an instructor is assigned to a course of this program this term, the PO and PEO table locks automatically."
        confirmLabel="Save"
        cancelLabel="Cancel"
        busy={busy}
        onCancel={() => setConfirmSaveOpen(false)}
        onConfirm={executeSave}
      />

      <MobileExportDocumentSheet
        open={Boolean(exportFile)}
        file={exportFile}
        kind="PO & PEO Alignment"
        onClose={closeExport}
      />
    </div>
  );
}

export default MobilePoPeoTab;
