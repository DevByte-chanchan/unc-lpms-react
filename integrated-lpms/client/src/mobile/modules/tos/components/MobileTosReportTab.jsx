import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileText,
  MessageSquarePlus,
  Sparkles,
} from 'lucide-react';
import {
  BLOOM_ORDER,
  getAllowedCognitiveLevels,
  getIloEffectiveMode,
} from '../../../../modules/tos-composition/utils/bloomUtils.js';
import {
  getItemTypeLabel,
  isEssayItemType,
  isObjectiveItemType,
} from '../../../../modules/tos-composition/utils/assessmentTool.js';
import {
  ALIGNMENT_TAG_LABELS,
  buildFindingCommentDraft,
  resolveFindingTarget,
} from '../../../../modules/tos-composition/utils/alignmentComment.js';
import { formatFileSize } from '../utils/tosMobileHelpers.js';
import styles from '../styles/TosMobile.module.css';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

/**
 * Reviewer & Read-Only TOS Studio View:
 *   - section === 'Table of Specifications Report': mobile TOS distribution matrix cards
 *   - section === 'Assessments': mobile Assessment Instrument & Output review with tap-to-comment & attachment preview
 */
export default function MobileTosReportTab({
  section = 'Table of Specifications Report',
  rows = [],
  activeQuestions = [],
  attachments = [],
  examType = 'Midterm',
  assessmentFormat = 'written',
  iloModes = {},
  outputSpec = null,
  canComment = false,
  alignmentByIlo = {},
  onStartCommentScope,
  onPreviewAttachment,
}) {
  const [collapsedCos, setCollapsedCos] = useState(() => new Set());
  const [openAlignKey, setOpenAlignKey] = useState(null);

  const effectiveFormat =
    examType === 'Finals' && ['written', 'output', 'mixed'].includes(assessmentFormat)
      ? assessmentFormat
      : 'written';

  const attachmentsById = useMemo(
    () => Object.fromEntries((attachments || []).map((a) => [Number(a.id), a])),
    [attachments]
  );

  const aggregated = useMemo(() => {
    const map = {};
    rows.forEach((co) => {
      map[co.co] = {};
      (co.ilos || []).forEach((ilo) => {
        map[co.co][ilo.id] = {};
        BLOOM_ORDER.forEach((lvl) => {
          map[co.co][ilo.id][lvl] = 0;
        });
      });
    });
    (activeQuestions || []).forEach((q) => {
      if (q.co && q.ilo && q.cognitiveLevel && map[q.co]?.[q.ilo]?.[q.cognitiveLevel] !== undefined) {
        map[q.co][q.ilo][q.cognitiveLevel] += Number(q.points) || 0;
      }
    });
    return map;
  }, [rows, activeQuestions]);

  const totals = useMemo(() => {
    let hours = 0;
    let points = 0;
    const perLevel = Object.fromEntries(BLOOM_ORDER.map((lvl) => [lvl, 0]));
    rows.forEach((co) => {
      hours += Number(co.totalHours) || 0;
      (co.ilos || []).forEach((ilo) => {
        points += Number(ilo.items) || 0;
        BLOOM_ORDER.forEach((lvl) => {
          perLevel[lvl] += aggregated[co.co]?.[ilo.id]?.[lvl] || 0;
        });
      });
    });
    return { hours, points, perLevel };
  }, [rows, aggregated]);

  const toggleCo = (key) => {
    setCollapsedCos((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /* ── REPORT MATRIX VIEW ── */
  if (section === 'Table of Specifications Report') {
    return (
      <section className={styles.sectionBlock} aria-label="Table of Specifications Report">
        <div className={styles.heroCard}>
          <div className={styles.heroTopRow}>
            <div>
              <h3 className={styles.heroTitle}>TOS Summary Totals</h3>
              <p className={styles.heroSubtitle}>
                {totals.hours} hours · 100% · {totals.points} total points
              </p>
            </div>
            <span className={`${styles.pill} ${styles.pillApproved}`}>
              {totals.points} pts
            </span>
          </div>

          <div className={styles.bloomGrid}>
            {BLOOM_ORDER.map((lvl) => {
              const pts = totals.perLevel[lvl] || 0;
              return (
                <div key={lvl} className={`${styles.bloomTile} ${pts > 0 ? styles.bloomTileActive : ''}`}>
                  <span className={styles.bloomName}>{lvl}</span>
                  <span className={styles.bloomPts}>{pts > 0 ? `${pts} pts` : '—'}</span>
                </div>
              );
            })}
          </div>
        </div>

        {rows.map((co) => {
          const isCollapsed = collapsedCos.has(co.co);
          return (
            <div key={co.co} className={styles.coCard}>
              <button
                type="button"
                className={styles.coCardHeader}
                aria-expanded={!isCollapsed}
                onClick={() => toggleCo(co.co)}
              >
                <div className={styles.coHeaderLeft}>
                  <div className={styles.coBadgeLine}>
                    <span className={styles.coTag}>{co.co}</span>
                    <span className={styles.statChip}>{co.totalHours || 0} hrs</span>
                    <span className={styles.statChip}>{co.totalPercentage || 0}%</span>
                    <span className={styles.statChip}>{co.totalPoints || 0} pts</span>
                  </div>
                  {co.description && <span className={styles.coDesc}>{co.description}</span>}
                </div>
                {isCollapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
              </button>

              {!isCollapsed && (
                <div className={styles.iloList}>
                  {(co.ilos || []).map((ilo) => {
                    const allowed = getAllowedCognitiveLevels(ilo);
                    const iloMap = aggregated[co.co]?.[ilo.id] || {};
                    return (
                      <div key={ilo.iloDbId || ilo.id} className={styles.iloRow}>
                        <div className={styles.iloTop}>
                          <div className={styles.codeGroup}>
                            <span className={styles.courseCode}>{ilo.id}</span>
                            <span className={styles.statChip}>{ilo.hours || 0} hrs</span>
                            <span className={styles.statChip}>{ilo.percentage || 0}%</span>
                            <span className={`${styles.statChip} ${styles.statChipGood}`}>{ilo.items || 0} pts</span>
                          </div>
                          {canComment && (
                            <button
                              type="button"
                              className={styles.iconBtn}
                              aria-label={`Comment on ${co.co} ${ilo.id}`}
                              onClick={() =>
                                onStartCommentScope?.({
                                  co: co.co,
                                  ilo: ilo.id,
                                  cognitiveLevel: 'Points',
                                  courseOutcomeId: co.dbId || null,
                                  assessmentItemId: null,
                                })
                              }
                            >
                              <MessageSquarePlus size={17} />
                            </button>
                          )}
                        </div>

                        {ilo.description && <div className={styles.coDesc}>{ilo.description}</div>}

                        <div className={styles.bloomGrid}>
                          {BLOOM_ORDER.map((lvl) => {
                            const pts = iloMap[lvl] || 0;
                            const isAllowed = allowed.includes(lvl);
                            return (
                              <button
                                key={lvl}
                                type="button"
                                disabled={!canComment}
                                className={`${styles.bloomTile} ${
                                  pts > 0 ? styles.bloomTileActive : !isAllowed ? styles.bloomTileDim : ''
                                }`}
                                style={{ textAlign: 'left', cursor: canComment ? 'pointer' : 'default' }}
                                onClick={() => {
                                  if (!canComment) return;
                                  onStartCommentScope?.({
                                    co: co.co,
                                    ilo: ilo.id,
                                    cognitiveLevel: lvl,
                                    courseOutcomeId: co.dbId || null,
                                    assessmentItemId: null,
                                  });
                                }}
                              >
                                <span className={styles.bloomName}>{lvl}</span>
                                <span className={styles.bloomPts}>{pts > 0 ? pts : '—'}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </section>
    );
  }

  /* ── ASSESSMENTS & OUTPUT REVIEW VIEW ── */
  const writtenCos = [];
  const outputIlos = [];
  rows.forEach((co) => {
    const w = [];
    (co.ilos || []).forEach((ilo) => {
      const m = getIloEffectiveMode(effectiveFormat, iloModes, ilo);
      if (m === 'output') outputIlos.push({ ...ilo, co: co.co, coDbId: co.dbId });
      else w.push(ilo);
    });
    if (w.length > 0) writtenCos.push({ ...co, ilos: w });
  });

  const outputCriteria = (activeQuestions || []).filter(
    (q) => q.modeBucket === 'output' || q.itemType === 'output_criterion'
  );
  const spec = outputSpec && typeof outputSpec === 'object' ? outputSpec : {};
  const instFile = spec.instructionAttachmentId ? attachmentsById[Number(spec.instructionAttachmentId)] : null;
  const rubricFile = spec.rubricAttachmentId ? attachmentsById[Number(spec.rubricAttachmentId)] : null;

  return (
    <section className={styles.sectionBlock} aria-label="Assessments Review">
      {/* Written CO / ILO Items & Files */}
      {writtenCos.map((co) => (
        <div key={co.co} className={styles.coCard}>
          <div className={styles.coCardHeader} style={{ cursor: 'default' }}>
            <div className={styles.coHeaderLeft}>
              <div className={styles.coBadgeLine}>
                <span className={styles.coTag}>{co.co}</span>
                <span className={styles.statChip}>{co.totalPoints || 0} pts</span>
              </div>
              {co.description && <span className={styles.coDesc}>{co.description}</span>}
            </div>
          </div>

          <div className={styles.iloList}>
            {co.ilos.map((ilo) => {
              const iloKey = `${co.co}|${ilo.id}`;
              const iloItems = (activeQuestions || []).filter(
                (q) =>
                  (q.modeBucket || 'written') !== 'output' &&
                  q.itemType !== 'output_criterion' &&
                  ((q.co === co.co && q.ilo === ilo.id) ||
                    (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
              );
              const builderItems = iloItems.filter((q) => q.source === 'builder');
              const fileRows = iloItems.filter((q) => q.source !== 'builder');
              const iloFiles = (attachments || []).filter(
                (a) =>
                  (a.modeBucket || 'written') !== 'output' &&
                  (!a.role || a.role === 'assessment') &&
                  Number(a.iloId) === Number(ilo.iloDbId)
              );
              const alignResult = alignmentByIlo[iloKey]?.result || null;
              const alignOpen = openAlignKey === iloKey;

              return (
                <div key={ilo.iloDbId || ilo.id} className={styles.iloRow}>
                  <div className={styles.iloTop}>
                    <div className={styles.codeGroup}>
                      <span className={styles.courseCode}>{ilo.id}</span>
                      {ilo.bloomLevel && (
                        <span className={`${styles.pill} ${styles.pillBloom}`}>{ilo.bloomLevel}</span>
                      )}
                      <span className={styles.statChip}>{ilo.items || 0} pts</span>
                    </div>
                    <div className={styles.badgeRow}>
                      {alignResult && (
                        <button
                          type="button"
                          className={`${styles.pill} ${
                            alignResult.overallStatus === 'mismatch'
                              ? styles.pillDanger
                              : alignResult.overallStatus === 'warning'
                              ? styles.pillReturned
                              : styles.pillApproved
                          }`}
                          style={{ minHeight: 38, cursor: 'pointer' }}
                          onClick={() => setOpenAlignKey(alignOpen ? null : iloKey)}
                        >
                          <Sparkles size={12} />
                          <span>
                            {alignResult.overallStatus === 'aligned'
                              ? 'Aligned'
                              : `${(alignResult.findings || []).length || 1} note${(alignResult.findings || []).length === 1 ? '' : 's'}`}
                          </span>
                        </button>
                      )}
                      {canComment && (
                        <button
                          type="button"
                          className={styles.iconBtn}
                          aria-label={`Comment on ${co.co} ${ilo.id}`}
                          onClick={() =>
                            onStartCommentScope?.({
                              co: co.co,
                              ilo: ilo.id,
                              cognitiveLevel: '',
                              courseOutcomeId: co.dbId || null,
                              assessmentItemId: null,
                            })
                          }
                        >
                          <MessageSquarePlus size={17} />
                        </button>
                      )}
                    </div>
                  </div>

                  {ilo.description && <div className={styles.coDesc}>{ilo.description}</div>}

                  {/* Persisted AI Alignment Scorecard (read-only carryover) */}
                  {alignOpen && alignResult && (
                    <div className={styles.card} style={{ background: 'var(--m-canvas)', gap: 8 }}>
                      <div className={styles.badgeRow}>
                        {['co', 'ilo', 'topics', 'bloom', 'scoring'].map((cat) => {
                          const st = alignResult.categories?.[cat] || 'aligned';
                          return (
                            <span
                              key={cat}
                              className={`${styles.pill} ${
                                st === 'mismatch'
                                  ? styles.pillDanger
                                  : st === 'warning'
                                  ? styles.pillReturned
                                  : styles.pillApproved
                              }`}
                            >
                              {st === 'aligned' ? <CheckCircle2 size={11} /> : <AlertTriangle size={11} />}
                              <span>{ALIGNMENT_TAG_LABELS[cat] || cat}</span>
                            </span>
                          );
                        })}
                      </div>
                      {(alignResult.findings || []).slice(0, 5).map((f, fi) => (
                        <div key={fi} className={styles.commentCard} style={{ padding: '10px 12px' }}>
                          <div className={styles.itemCardHead}>
                            <span className={styles.pill}>{ALIGNMENT_TAG_LABELS[f.category] || 'Alignment'}</span>
                            {canComment && f.severity !== 'info' && (
                              <button
                                type="button"
                                className={`${styles.btn} ${styles.btnOutline}`}
                                style={{ minHeight: 38, padding: '4px 10px', fontSize: 12.5 }}
                                onClick={() => {
                                  const resolved = resolveFindingTarget({
                                    finding: f,
                                    co,
                                    ilo,
                                    iloBuilderItems: builderItems,
                                    iloFiles,
                                    outputCriteria,
                                    outputSpec: spec,
                                    outcomeData: rows,
                                  });
                                  onStartCommentScope?.(
                                    {
                                      co: co.co,
                                      ilo: ilo.id,
                                      cognitiveLevel:
                                        resolved?.kind === 'row'
                                          ? resolved.row?.cognitiveLevel || ''
                                          : resolved?.kind === 'file'
                                          ? resolved.att?.filename || ''
                                          : '',
                                      filename: resolved?.kind === 'file' ? resolved.att?.filename || '' : '',
                                      fileId: resolved?.kind === 'file' ? resolved.att?.id || null : null,
                                      courseOutcomeId: co.dbId || null,
                                      assessmentItemId:
                                        resolved?.kind === 'row' && Number.isInteger(resolved.row?.id)
                                          ? resolved.row.id
                                          : null,
                                    },
                                    {
                                      alignmentTag: f.category || '',
                                      draftBody: buildFindingCommentDraft(f),
                                    }
                                  );
                                }}
                              >
                                <MessageSquarePlus size={13} />
                                <span>Draft comment</span>
                              </button>
                            )}
                          </div>
                          <p className={styles.commentBody} style={{ fontSize: 13.5 }}>
                            {f.message}
                            {f.suggestion ? `\n→ ${f.suggestion}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Uploaded Files */}
                  {iloFiles.map((att) => {
                    const attRows = fileRows.filter((r) => String(r.attachmentId) === String(att.id));
                    return (
                      <div key={att.id} className={styles.itemCard} style={{ background: 'var(--m-canvas)' }}>
                        <div className={styles.fileRow} style={{ background: 'var(--m-surface)' }}>
                          <FileText size={18} style={{ flexShrink: 0 }} />
                          <div className={styles.fileMeta}>
                            <span className={styles.fileName}>{att.filename}</span>
                            <span className={styles.fileSub}>
                              Uploaded assessment file{att.size ? ` · ${formatFileSize(att.size)}` : ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnOutline}`}
                            style={{ padding: '6px 12px' }}
                            onClick={() => onPreviewAttachment?.(att)}
                          >
                            <Eye size={15} />
                            <span>View</span>
                          </button>
                          {canComment && (
                            <button
                              type="button"
                              className={styles.iconBtn}
                              aria-label={`Comment on ${att.filename}`}
                              onClick={() =>
                                onStartCommentScope?.({
                                  co: co.co,
                                  ilo: ilo.id,
                                  cognitiveLevel: att.filename || '',
                                  filename: att.filename,
                                  fileId: att.id,
                                  courseOutcomeId: co.dbId || null,
                                  assessmentItemId: null,
                                })
                              }
                            >
                              <MessageSquarePlus size={16} />
                            </button>
                          )}
                        </div>

                        {attRows.length > 0 && (
                          <div className={styles.metaList}>
                            {attRows.map((r, ri) => (
                              <div key={r.id || ri} className={styles.metaRow}>
                                <span className={styles.metaLabel}>
                                  {r.instruction || `Section ${ri + 1}`} · {r.cognitiveLevel}
                                </span>
                                <span className={styles.metaValue}>{r.points} pts</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* In-App Written Builder Items */}
                  {builderItems.map((item, idx) => {
                    const d = item.details || {};
                    const choices = Array.isArray(d.choices) ? d.choices.filter(Boolean) : [];
                    const criteria = Array.isArray(d.criteria) ? d.criteria : [];
                    const holistic = Array.isArray(d.holisticLevels) ? d.holisticLevels : [];
                    const pairs = Array.isArray(d.pairs) ? d.pairs.filter((p) => p?.prompt || p?.answer) : [];
                    const enumAns = Array.isArray(d.answers) ? d.answers.filter(Boolean) : [];
                    const accAns = Array.isArray(d.acceptedAnswers) ? d.acceptedAnswers.filter(Boolean) : [];
                    const itemInstFile = d.instructionAttachmentId ? attachmentsById[Number(d.instructionAttachmentId)] : null;
                    const itemRubricFile = d.rubricAttachmentId ? attachmentsById[Number(d.rubricAttachmentId)] : null;

                    return (
                      <div key={item.id || idx} className={styles.itemCard}>
                        <div className={styles.itemCardHead}>
                          <div className={styles.codeGroup}>
                            <span className={styles.itemBadge}>Item {idx + 1}</span>
                            <span className={styles.pill}>
                              {getItemTypeLabel(item.itemType)}
                              {item.itemType === 'true_false' && d.tfModified ? ' (Modified)' : ''}
                            </span>
                            {item.cognitiveLevel && (
                              <span className={`${styles.pill} ${styles.pillBloom}`}>{item.cognitiveLevel}</span>
                            )}
                          </div>
                          <div className={styles.codeGroup}>
                            <span className={styles.statChip}>{item.points || 0} pts</span>
                            {canComment && (
                              <button
                                type="button"
                                className={styles.iconBtn}
                                aria-label={`Comment on Item ${idx + 1}`}
                                onClick={() =>
                                  onStartCommentScope?.({
                                    co: co.co,
                                    ilo: ilo.id,
                                    cognitiveLevel: item.cognitiveLevel || '',
                                    courseOutcomeId: co.dbId || null,
                                    assessmentItemId: Number.isInteger(item.id) ? item.id : null,
                                    rowId: item.id,
                                  })
                                }
                              >
                                <MessageSquarePlus size={16} />
                              </button>
                            )}
                          </div>
                        </div>

                        {d.title && <strong style={{ fontSize: 14.5 }}>{d.title}</strong>}
                        <p className={styles.commentBody} style={{ fontSize: 14.5 }}>
                          {item.instruction || '—'}
                        </p>

                        {itemInstFile && (
                          <div className={styles.fileRow}>
                            <FileText size={16} />
                            <div className={styles.fileMeta}>
                              <span className={styles.fileName}>{itemInstFile.filename}</span>
                              <span className={styles.fileSub}>Instructions file</span>
                            </div>
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.btnOutline}`}
                              onClick={() => onPreviewAttachment?.(itemInstFile)}
                            >
                              <Eye size={15} />
                              <span>View</span>
                            </button>
                          </div>
                        )}

                        {item.itemType === 'multiple_choice' && choices.length > 0 && (
                          <div className={styles.metaList} style={{ gap: 6 }}>
                            {choices.map((ch, ci) => {
                              const letter = LETTERS[ci] || String(ci + 1);
                              const isCorrect = letter === String(d.answerKey || '').toUpperCase();
                              return (
                                <div
                                  key={ci}
                                  className={styles.fileRow}
                                  style={{
                                    padding: '8px 10px',
                                    background: isCorrect ? 'var(--m-good-soft)' : 'var(--m-canvas)',
                                    borderColor: isCorrect ? 'var(--m-good-line)' : 'var(--m-border)',
                                  }}
                                >
                                  <strong>{letter}.</strong>
                                  <span style={{ flex: 1, fontSize: 14 }}>{ch}</span>
                                  {isCorrect && <span className={`${styles.pill} ${styles.pillApproved}`}>Key</span>}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {item.itemType === 'true_false' && d.answerKey && (
                          <div className={styles.badgeRow}>
                            <span className={`${styles.pill} ${styles.pillApproved}`}>Answer: {d.answerKey}</span>
                            {d.tfModified && d.answerKey === 'False' && d.correction && (
                              <span className={styles.pill}>Correction: {d.correction}</span>
                            )}
                          </div>
                        )}

                        {item.itemType === 'identification' && (accAns.length > 0 || d.answerKey) && (
                          <div className={styles.badgeRow}>
                            {(accAns.length > 0 ? accAns : [d.answerKey]).map((ans, ai) => (
                              <span key={ai} className={`${styles.pill} ${styles.pillApproved}`}>
                                {ans}
                              </span>
                            ))}
                          </div>
                        )}

                        {item.itemType === 'matching' && pairs.length > 0 && (
                          <div className={styles.metaList}>
                            {pairs.map((p, pi) => (
                              <div key={pi} className={styles.metaRow}>
                                <span className={styles.metaLabel}>{pi + 1}. {p.prompt}</span>
                                <span className={styles.metaValue}>{LETTERS[pi] || pi + 1}. {p.answer}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {item.itemType === 'enumeration' && enumAns.length > 0 && (
                          <div className={styles.badgeRow}>
                            {enumAns.map((ans, ai) => (
                              <span key={ai} className={`${styles.pill} ${styles.pillApproved}`}>
                                {ai + 1}. {ans}
                              </span>
                            ))}
                          </div>
                        )}

                        {!isObjectiveItemType(item.itemType) && (
                          <>
                            {criteria.length > 0 && (
                              <div className={styles.metaList}>
                                {criteria.map((c, ci) => (
                                  <div key={ci} className={styles.metaRow}>
                                    <span className={styles.metaLabel}>
                                      <strong>{c.name || `Criterion ${ci + 1}`}</strong>
                                      {c.description ? ` — ${c.description}` : ''}
                                    </span>
                                    <span className={styles.metaValue}>{c.points} pts</span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {holistic.length > 0 && (
                              <div className={styles.metaList}>
                                {holistic.map((lv, li) => (
                                  <div key={li} className={styles.metaRow}>
                                    <span className={styles.metaLabel}>
                                      <strong>{lv.label || `Level ${li + 1}`}</strong>
                                      {lv.desc ? ` — ${lv.desc}` : ''}
                                    </span>
                                    <span className={styles.metaValue}>{lv.points} pts</span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {d.answerGuide && (
                              <div className={styles.lockNotice} style={{ background: 'var(--m-canvas)', borderColor: 'var(--m-border)', color: 'var(--m-ink-soft)' }}>
                                <span><strong>Answer guide:</strong> {d.answerGuide}</span>
                              </div>
                            )}
                            {itemRubricFile && (
                              <div className={styles.fileRow}>
                                <FileText size={16} />
                                <div className={styles.fileMeta}>
                                  <span className={styles.fileName}>{itemRubricFile.filename}</span>
                                  <span className={styles.fileSub}>Rubric file</span>
                                </div>
                                <button
                                  type="button"
                                  className={`${styles.btn} ${styles.btnOutline}`}
                                  onClick={() => onPreviewAttachment?.(itemRubricFile)}
                                >
                                  <Eye size={15} />
                                  <span>View</span>
                                </button>
                              </div>
                            )}
                            {isEssayItemType(item.itemType) && !criteria.length && !holistic.length && !d.answerGuide && !itemRubricFile && (
                              <span className={styles.fieldHint}>Points-only essay item</span>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}

                  {iloFiles.length === 0 && builderItems.length === 0 && (
                    <span className={styles.fieldHint}>No assessment items or files attached for this ILO.</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {/* Finals Performance / Output Section */}
      {outputIlos.length > 0 && (
        <div className={styles.coCard}>
          <div className={styles.coCardHeader} style={{ cursor: 'default' }}>
            <div className={styles.coHeaderLeft}>
              <div className={styles.coBadgeLine}>
                <span className={styles.coTag}>Performance / Output</span>
                <span className={styles.statChip}>
                  {outputIlos.reduce((s, i) => s + (Number(i.items) || 0), 0)} pts target
                </span>
              </div>
              {spec.title && <span className={styles.coDesc}>{spec.title}</span>}
            </div>
            {canComment && (
              <button
                type="button"
                className={styles.iconBtn}
                aria-label="Comment on Output Instructions"
                onClick={() =>
                  onStartCommentScope?.({
                    co: 'Performance / Output',
                    ilo: '—',
                    cognitiveLevel: 'Output Instructions',
                    outputSection: 'instructions',
                    courseOutcomeId: null,
                    assessmentItemId: null,
                  })
                }
              >
                <MessageSquarePlus size={17} />
              </button>
            )}
          </div>

          <div className={styles.iloList}>
            <div className={styles.iloRow}>
              <span className={styles.fieldLabel}>Student Instructions</span>
              {spec.instructions ? (
                <p className={styles.commentBody}>{spec.instructions}</p>
              ) : (
                <span className={styles.fieldHint}>No written instructions entered.</span>
              )}
              {instFile && (
                <div className={styles.fileRow}>
                  <FileText size={16} />
                  <div className={styles.fileMeta}>
                    <span className={styles.fileName}>{instFile.filename}</span>
                    <span className={styles.fileSub}>Output instructions file</span>
                  </div>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnOutline}`}
                    onClick={() => onPreviewAttachment?.(instFile)}
                  >
                    <Eye size={15} />
                    <span>View</span>
                  </button>
                </div>
              )}
            </div>

            <div className={styles.iloRow}>
              <div className={styles.iloTop}>
                <span className={styles.fieldLabel}>Scoring Rubric Criteria ({outputCriteria.length})</span>
                {canComment && (
                  <button
                    type="button"
                    className={styles.iconBtn}
                    aria-label="Comment on Scoring Rubric"
                    onClick={() =>
                      onStartCommentScope?.({
                        co: 'Performance / Output',
                        ilo: '—',
                        cognitiveLevel: 'Scoring Rubric',
                        outputSection: 'rubric',
                        courseOutcomeId: null,
                        assessmentItemId: null,
                      })
                    }
                  >
                    <MessageSquarePlus size={17} />
                  </button>
                )}
              </div>

              {rubricFile && (
                <div className={styles.fileRow}>
                  <FileText size={16} />
                  <div className={styles.fileMeta}>
                    <span className={styles.fileName}>{rubricFile.filename}</span>
                    <span className={styles.fileSub}>Scoring rubric file</span>
                  </div>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnOutline}`}
                    onClick={() => onPreviewAttachment?.(rubricFile)}
                  >
                    <Eye size={15} />
                    <span>View</span>
                  </button>
                </div>
              )}

              {outputCriteria.map((c, ci) => (
                <div key={c.id || ci} className={styles.itemCard}>
                  <div className={styles.itemCardHead}>
                    <div className={styles.codeGroup}>
                      <span className={styles.itemBadge}>Criterion {ci + 1}</span>
                      <span className={styles.courseCode}>{c.co} · {c.ilo}</span>
                      {c.cognitiveLevel && (
                        <span className={`${styles.pill} ${styles.pillBloom}`}>{c.cognitiveLevel}</span>
                      )}
                    </div>
                    <span className={styles.statChip}>{c.points || 0} pts</span>
                  </div>
                  <strong style={{ fontSize: 14.5 }}>{c.details?.criterionName || c.instruction || `Criterion ${ci + 1}`}</strong>
                  {c.details?.criterionName && c.instruction && (
                    <p className={styles.commentBody} style={{ fontSize: 13.5 }}>{c.instruction}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
