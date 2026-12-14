import React, { useEffect, useMemo, useState } from 'react';
import { Eye, FileEdit, Plus, Trash2, Zap } from 'lucide-react';
import { SOURCE_LABEL } from '../../../../modules/submissions/utils/scanSource.js';
import { mergedAt, splitAt } from '../../../../modules/submissions/utils/scanReview.js';
import PdfViewer from '../../../../modules/submissions/components/PdfViewer.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileConfirmSheet } from '../../../components/MobileConfirmSheet.jsx';
import { MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const MARKS = ['', 'I', 'E', 'D'];
const deepCopy = (v) => JSON.parse(JSON.stringify(v));

function SplitHint({ text, onSplit }) {
  if (mergedAt(text) < 0) return null;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        padding: '8px 10px',
        borderRadius: 'var(--m-radius-sm)',
        background: 'var(--m-warn-soft)',
        border: '1px solid var(--m-warn-line)',
        fontSize: 13,
        color: 'var(--m-warn)',
        flexWrap: 'wrap',
      }}
    >
      <span>Looks like two outcomes read as one row.</span>
      <button
        type="button"
        className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
        onClick={onSplit}
      >
        Split into two
      </button>
    </div>
  );
}

/**
 * Dedicated Mobile & Tablet Scan Review Sheet (replaces ScanReviewModal).
 * Uses a clean 2-tab switch (Parsed Fields / Original File) for crisp handheld ergonomics.
 */
export function MobileScanReviewSheet({
  open,
  kind, // 'co-po' | 'coaep'
  file,
  result,
  onUse,
  onCancel,
  busy = false,
  error = '',
  planCos = null,
}) {
  const [data, setData] = useState(() => (result?.data ? deepCopy(result.data) : { cos: [] }));
  const [pane, setPane] = useState('fields'); // 'fields' | 'preview'
  const [discardOpen, setDiscardOpen] = useState(false);

  useEffect(() => {
    if (open && result?.data) {
      setData(deepCopy(result.data));
      setPane('fields');
      setDiscardOpen(false);
    }
  }, [open, result]);

  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url]
  );

  if (!open || !file || !result) return null;

  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const cos = data.cos || [];
  const width =
    kind === 'co-po' ? Math.max(1, ...cos.map((c) => (c.poMappings || []).length)) : 0;
  const countOff = Boolean(planCos) && cos.length !== planCos;

  const mutate = (fn) =>
    setData((prev) => {
      const next = deepCopy(prev);
      fn(next);
      return next;
    });

  const splitRow = (ci, field) =>
    mutate((d) => {
      const [first, rest] = splitAt(d.cos[ci][field], mergedAt(d.cos[ci][field]));
      const second =
        kind === 'co-po' && !/^CO\s*\d/i.test(rest) ? `CO${ci + 2}: ${rest}` : rest;
      d.cos[ci][field] = first;
      d.cos.splice(
        ci + 1,
        0,
        kind === 'co-po'
          ? { description: second, poMappings: Array(width).fill('') }
          : { statement: second, ilos: [{ outcome: '', assessments: [], performanceTarget: '' }] }
      );
    });

  const isDirty = JSON.stringify(data) !== JSON.stringify(result.data);
  const requestClose = () => {
    if (busy) return;
    if (isDirty) setDiscardOpen(true);
    else onCancel();
  };

  const handleUse = () => {
    onUse({
      cos:
        kind === 'coaep'
          ? cos.map((c) => ({
              ...c,
              ilos: (c.ilos || []).map((i) => ({
                ...i,
                assessments: (i.assessments || [])
                  .map((a) => ({ name: String(a.name || '').trim() }))
                  .filter((a) => a.name),
              })),
            }))
          : cos,
    });
  };

  return (
    <>
      <FullScreenSheet
        open={open}
        onClose={requestClose}
        title="Scan · Check What Was Read"
        subtitle={`${kind === 'coaep' ? 'COAEP' : 'CO & PO'} · ${
          SOURCE_LABEL[result.source] || 'Scanned'
        } · ${file.name}`}
        preventDismiss={busy}
        zIndex={3550}
        footer={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {error && <MobileAlert tone="error">{error}</MobileAlert>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                style={{ flex: 1 }}
                disabled={busy}
                onClick={requestClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ flex: 1.4 }}
                disabled={busy || !cos.length || countOff}
                onClick={handleUse}
              >
                {busy ? <MShimmerBar inline width={26} label="Saving…" /> : <Zap size={16} aria-hidden="true" />}
                <span>{busy ? 'Saving…' : 'Use these'}</span>
              </button>
            </div>
          </div>
        }
      >
        <div className={styles.pageStack}>
          <div className={styles.segmentedBar} role="tablist" aria-label="Scan review view">
            <button
              type="button"
              role="tab"
              aria-selected={pane === 'fields'}
              className={`${styles.segTab} ${pane === 'fields' ? styles.segTabActive : ''}`}
              onClick={() => setPane('fields')}
            >
              <FileEdit size={15} aria-hidden="true" />
              <span>Parsed Fields ({cos.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={pane === 'preview'}
              className={`${styles.segTab} ${pane === 'preview' ? styles.segTabActive : ''}`}
              onClick={() => setPane('preview')}
            >
              <Eye size={15} aria-hidden="true" />
              <span>Original File</span>
            </button>
          </div>

          {pane === 'preview' ? (
            <div className={styles.scanPreviewPane}>
              {isPdf ? (
                <div style={{ width: '100%', height: '65vh' }}>
                  <PdfViewer
                    bytes={file}
                    fileName={file.name}
                    kind="Scanned file"
                    title={file.name}
                    height="100%"
                  />
                </div>
              ) : (
                <img src={url} alt="Scanned document" className={styles.scanPreviewImg} />
              )}
            </div>
          ) : (
            <>
              {result.warnings?.length > 0 && (
                <MobileAlert tone="warning">{result.warnings.join(' ')}</MobileAlert>
              )}

              {countOff && (
                <MobileAlert tone="warning">
                  The plan has {planCos} course outcome{planCos === 1 ? '' : 's'}; {cos.length}{' '}
                  {cos.length === 1 ? 'was' : 'were'} read.
                  {cos.length < planCos
                    ? ' A row may hold two outcomes — split it below.'
                    : ' Remove the extra row.'}
                </MobileAlert>
              )}

              {kind === 'co-po' && (
                <>
                  {cos.map((co, ci) => (
                    <section key={ci} className={styles.card}>
                      <div className={styles.cardTopRow}>
                        <strong style={{ fontSize: 15, color: 'var(--m-ink)' }}>CO{ci + 1}</strong>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Remove CO${ci + 1}`}
                          onClick={() => mutate((d) => d.cos.splice(ci, 1))}
                        >
                          <Trash2 size={16} color="var(--m-crimson)" aria-hidden="true" />
                        </button>
                      </div>

                      <textarea
                        className={styles.textArea}
                        rows={2}
                        aria-label={`Course outcome ${ci + 1}`}
                        value={co.description || ''}
                        onChange={(e) =>
                          mutate((d) => {
                            d.cos[ci].description = e.target.value;
                          })
                        }
                      />

                      <SplitHint
                        text={co.description}
                        onSplit={() => splitRow(ci, 'description')}
                      />

                      <div className={styles.markGrid}>
                        {Array.from({ length: width }, (_, pi) => (
                          <label key={pi} className={styles.fieldGroup} style={{ gap: 4 }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--m-ink-muted)' }}>
                              PO{pi + 1}
                            </span>
                            <select
                              className={styles.selectInput}
                              style={{ minHeight: 44, padding: '8px 10px' }}
                              aria-label={`CO${ci + 1} PO${pi + 1}`}
                              value={co.poMappings?.[pi] || ''}
                              onChange={(e) =>
                                mutate((d) => {
                                  d.cos[ci].poMappings[pi] = e.target.value;
                                })
                              }
                            >
                              {MARKS.map((m) => (
                                <option key={m} value={m}>
                                  {m || '—'}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    </section>
                  ))}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                      onClick={() =>
                        mutate((d) =>
                          d.cos.push({
                            description: `CO${d.cos.length + 1}: `,
                            poMappings: Array(width).fill(''),
                          })
                        )
                      }
                    >
                      <Plus size={15} aria-hidden="true" />
                      <span>Add CO</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                      onClick={() =>
                        mutate((d) => {
                          d.cos.forEach((c) => c.poMappings.push(''));
                          if (!d.cos.length) d.cos.push({ description: 'CO1: ', poMappings: [''] });
                        })
                      }
                    >
                      <Plus size={15} aria-hidden="true" />
                      <span>Add PO column</span>
                    </button>
                  </div>
                </>
              )}

              {kind === 'coaep' && (
                <>
                  {cos.map((co, ci) => (
                    <section key={ci} className={styles.card}>
                      <div className={styles.cardTopRow}>
                        <strong style={{ fontSize: 15, color: 'var(--m-ink)' }}>CO{ci + 1}</strong>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Remove CO${ci + 1}`}
                          onClick={() => mutate((d) => d.cos.splice(ci, 1))}
                        >
                          <Trash2 size={16} color="var(--m-crimson)" aria-hidden="true" />
                        </button>
                      </div>

                      <textarea
                        className={styles.textArea}
                        rows={2}
                        aria-label={`CO${ci + 1} statement`}
                        value={co.statement || ''}
                        onChange={(e) =>
                          mutate((d) => {
                            d.cos[ci].statement = e.target.value;
                          })
                        }
                      />
                      <SplitHint text={co.statement} onSplit={() => splitRow(ci, 'statement')} />

                      {(co.ilos || []).map((ilo, ii) => (
                        <div key={ii} className={styles.iloNestedCard}>
                          <div className={styles.cardTopRow}>
                            <strong style={{ fontSize: 13.5, color: 'var(--m-ink-soft)' }}>
                              ILO{ii + 1}
                            </strong>
                            <button
                              type="button"
                              className={styles.iconBtn}
                              aria-label={`Remove CO${ci + 1} ILO${ii + 1}`}
                              onClick={() => mutate((d) => d.cos[ci].ilos.splice(ii, 1))}
                            >
                              <Trash2 size={15} color="var(--m-crimson)" aria-hidden="true" />
                            </button>
                          </div>

                          <div className={styles.fieldGroup}>
                            <label className={styles.fieldLabel}>Outcome</label>
                            <textarea
                              className={styles.textArea}
                              rows={2}
                              value={ilo.outcome || ''}
                              onChange={(e) =>
                                mutate((d) => {
                                  d.cos[ci].ilos[ii].outcome = e.target.value;
                                })
                              }
                            />
                          </div>

                          <div className={styles.fieldGroup}>
                            <label className={styles.fieldLabel}>
                              Assessment tools (separate with ;)
                            </label>
                            <input
                              type="text"
                              className={styles.textInput}
                              value={(ilo.assessments || []).map((a) => a.name).join('; ')}
                              onChange={(e) =>
                                mutate((d) => {
                                  d.cos[ci].ilos[ii].assessments = e.target.value
                                    .split(';')
                                    .map((name) => ({ name: name.trimStart() }));
                                })
                              }
                            />
                          </div>

                          <div className={styles.fieldGroup}>
                            <label className={styles.fieldLabel}>Performance target</label>
                            <input
                              type="text"
                              className={styles.textInput}
                              value={ilo.performanceTarget || ''}
                              onChange={(e) =>
                                mutate((d) => {
                                  d.cos[ci].ilos[ii].performanceTarget = e.target.value;
                                })
                              }
                            />
                          </div>
                        </div>
                      ))}

                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() =>
                          mutate((d) =>
                            d.cos[ci].ilos.push({
                              outcome: '',
                              assessments: [],
                              performanceTarget: '',
                            })
                          )
                        }
                      >
                        <Plus size={15} aria-hidden="true" />
                        <span>Add ILO</span>
                      </button>
                    </section>
                  ))}

                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSecondary} ${styles.btnBlock}`}
                    onClick={() =>
                      mutate((d) =>
                        d.cos.push({
                          statement: '',
                          ilos: [{ outcome: '', assessments: [], performanceTarget: '' }],
                        })
                      )
                    }
                  >
                    <Plus size={16} aria-hidden="true" />
                    <span>Add Course Outcome</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </FullScreenSheet>

      <MobileConfirmSheet
        open={discardOpen}
        title="Discard scan edits?"
        message="Your corrections to what was read will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="danger"
        zIndex={3650}
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => {
          setDiscardOpen(false);
          onCancel();
        }}
      />
    </>
  );
}

export default MobileScanReviewSheet;
