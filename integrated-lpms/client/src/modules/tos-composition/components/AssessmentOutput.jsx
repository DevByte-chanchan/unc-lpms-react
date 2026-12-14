import React, { useState, useEffect, useMemo } from "react";
import { ExternalLink, Download, ChevronDown, ChevronRight, FileText, Link2, Sliders, AlertTriangle, Check } from "react-feather";
import { AssessmentOutputSkeleton, ShimmerProgressBar } from "./LoadingSkeleton.jsx";
import layout from "../styles/TosPreview.module.sass";
import aiStyles from "../styles/AiAssistant.module.sass";
import { fetchAttachments, fetchAlignmentResults, getTosAttachmentDownloadUrl, ACTIVE_PERIOD } from "../services/api.js";
import { downloadIloInAppPdf, downloadFullAssessmentPdf } from "../utils/exportTos.js";
import AttachmentPreviewModal, { canPreviewFile, getNewTabUrl } from "./AttachmentPreviewModal.jsx";
import AiAlignmentPanel, { AlignmentStatusPill } from "./AiAlignmentPanel.jsx";
import {
    isObjectiveItemType,
    isOpenEndedItemType,
    isEssayItemType
} from "../utils/assessmentTool.js";
import { getIloEffectiveMode } from "../utils/bloomUtils.js";
import { getScaleLabels, normalizeCriteriaLevels, getRubricPointBandList, resolveScaleHeaders } from "../utils/localAlignment.js";
import {
    ALIGNMENT_TAG_LABELS,
    buildFindingCommentDraft,
    resolveFindingTarget,
    isTargetFindingCommented
} from "../utils/alignmentComment.js";

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const formatFileSize = (bytes) => {
    if (!bytes) return '';
    if (bytes > 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

const formatItemType = (t, details = {}) => {
    if (!t || t === 'rubric_criterion' || t === 'non_objective_task') return '';
    const map = {
        multiple_choice: 'Multiple Choice',
        identification: 'Identification',
        true_false: details?.tfModified ? 'Modified True / False' : 'True / False',
        matching: 'Matching Type',
        enumeration: 'Enumeration'
    };
    return map[t] || t;
};

const InlineAttChip = ({ att, label, allowDownload = false }) => {
    if (!att) return null;
    const canPreview = canPreviewFile(att.filename || att.filepath);
    const isRubric = /rubric/i.test(label || '') || /rubric/i.test(att.role || '');
    const ext = att.filename?.includes('.') ? att.filename.split('.').pop().toUpperCase() : '';
    const sizeText = formatFileSize(att.size);
    return (
        <div
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '9px 12px',
                borderRadius: 10,
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
                marginTop: 6,
                flexWrap: 'wrap',
                width: '100%',
                boxSizing: 'border-box'
            }}
        >
            <div
                style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    background: isRubric ? '#F5F3FF' : '#EFF6FF',
                    border: `1px solid ${isRubric ? '#DDD6FE' : '#DBEAFE'}`,
                    color: isRubric ? '#6D28D9' : '#2563EB',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                }}
            >
                <FileText size={16} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: '1 1 200px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {label && (
                        <span
                            style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                letterSpacing: '0.04em',
                                color: isRubric ? '#6D28D9' : '#1D4ED8',
                                background: isRubric ? '#F5F3FF' : '#EFF6FF',
                                padding: '1px 6px',
                                borderRadius: 4
                            }}
                        >
                            {label}
                        </span>
                    )}
                    {ext && !String(att.filename || '').toUpperCase().endsWith(`.${ext}`) && (
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: '#475569', background: '#F1F5F9', padding: '1px 6px', borderRadius: 4 }}>
                            {ext}
                        </span>
                    )}
                    {sizeText && <span style={{ fontSize: 11, color: '#64748B' }}>{sizeText}</span>}
                </div>
                <span
                    title={att.filename}
                    style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: '#0F172A',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                    }}
                >
                    {att.filename}
                </span>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto', flexShrink: 0 }}>
                {canPreview && (
                    <a
                        href={getNewTabUrl(att, { allowDownload })}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={e => e.stopPropagation()}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '5px 11px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#1E293B',
                            textDecoration: 'none',
                            fontSize: 12,
                            fontWeight: 600
                        }}
                    >
                        <ExternalLink size={12} /> Open
                    </a>
                )}
                {allowDownload && (
                    <a
                        href={getTosAttachmentDownloadUrl(att.filepath, { name: att.filename })}
                        download={att.filename}
                        target="_blank"
                        rel="noreferrer"
                        onClick={e => e.stopPropagation()}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '5px 11px',
                            borderRadius: 6,
                            border: '1px solid #E2E8F0',
                            background: '#F8FAFC',
                            color: '#334155',
                            textDecoration: 'none',
                            fontSize: 12,
                            fontWeight: 500
                        }}
                    >
                        <Download size={12} /> Download
                    </a>
                )}
            </div>
        </div>
    );
};

export default function AssessmentOutput({
    outcomeData = [],
    questions = [],
    pcOfferingId = null,
    courseCode,
    courseName = '',
    period = ACTIVE_PERIOD,
    examType,
    assessmentFormat = 'written',
    iloModes = {},
    outputSpec = null,
    targetScope = null,
    addingComment = false,
    activeScope = null,
    onFileClick = null,
    onRowClick = null,
    onOutputSectionClick = null,
    attachments: propAttachments = null,
    enableAiCheck = false,
    canCommentFromAlignment = false,
    openComments = [],
    onCommentFromAlignment = null,
    allowDownload = false,
    allowInAppDownload = false,
    semester = '',
    schoolYear = '',
    instructorName = '',
    approverName = '',
    submittedAt = '',
    approvedAt = ''
}) {
    const [attachments, setAttachments] = useState(propAttachments || []);
    const [attLoading, setAttLoading] = useState(propAttachments ? false : (!!courseCode));
    const [previewFile, setPreviewFile] = useState(null);
    const [collapsedCOs, setCollapsedCOs] = useState(new Set());
    const [collapsedILOs, setCollapsedILOs] = useState(new Set());
    const [expandedOutputCOs, setExpandedOutputCOs] = useState(new Set());
    const [expandedMatrixById, setExpandedMatrixById] = useState({});
    const [alignmentByIlo, setAlignmentByIlo] = useState({});
    const [alignmentOpenByIlo, setAlignmentOpenByIlo] = useState({});
    const [downloadingIloKey, setDownloadingIloKey] = useState(null);
    const [downloadingFull, setDownloadingFull] = useState(false);

    const handleDownloadFullCompilation = async () => {
        if (downloadingFull) return;
        setDownloadingFull(true);
        try {
            await downloadFullAssessmentPdf({
                courseCode,
                courseName,
                period: activePeriod,
                semester,
                schoolYear,
                outcomes: outcomeData,
                questions,
                attachments,
                assessmentFormat: effectiveFormat,
                iloModes,
                outputSpec,
            });
        } catch (err) {
            console.error('Failed to download assessment compilation PDF:', err);
        } finally {
            setDownloadingFull(false);
        }
    };

    const attachmentsById = useMemo(() => {
        const map = {};
        (attachments || []).forEach(a => { map[Number(a.id)] = a; });
        return map;
    }, [attachments]);

    const isCoExpanded = (coName) => !collapsedCOs.has(coName);
    const isIloExpanded = (coName, iloId) => !collapsedILOs.has(`${coName}|${iloId}`);

    const toggleCO = (coName) => {
        setCollapsedCOs(prev => {
            const next = new Set(prev);
            if (next.has(coName)) next.delete(coName);
            else next.add(coName);
            return next;
        });
    };

    const toggleILO = (coName, iloId) => {
        const key = `${coName}|${iloId}`;
        setCollapsedILOs(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const isOutputCoExpanded = (coName) => expandedOutputCOs.has(coName);
    const toggleOutputCO = (coName) => {
        setExpandedOutputCOs(prev => {
            const next = new Set(prev);
            if (next.has(coName)) next.delete(coName);
            else next.add(coName);
            return next;
        });
    };

    useEffect(() => {
        if (!targetScope) return;
        let targetCo = targetScope.co;
        let targetIlo = targetScope.ilo;
        if ((!targetCo || !targetIlo) && targetScope.itemId && questions.length > 0) {
            const match = questions.find(q => String(q.id) === String(targetScope.itemId));
            if (match) {
                targetCo = targetCo || match.co;
                targetIlo = targetIlo || match.ilo;
            }
        }
        if (targetCo) {
            setCollapsedCOs(prev => {
                if (!prev.has(targetCo)) return prev;
                const next = new Set(prev);
                next.delete(targetCo);
                return next;
            });
            setExpandedOutputCOs(prev => {
                if (prev.has(targetCo)) return prev;
                const next = new Set(prev);
                next.add(targetCo);
                return next;
            });
        }
        if (targetCo && targetIlo && targetIlo !== '\u2014') {
            const key = `${targetCo}|${targetIlo}`;
            setCollapsedILOs(prev => {
                if (!prev.has(key)) return prev;
                const next = new Set(prev);
                next.delete(key);
                return next;
            });
        }
    }, [targetScope, questions]);

    const activePeriod = period || examType || ACTIVE_PERIOD;

    const handleDownloadIloInApp = async (co, ilo, iloBuilderItems) => {
        const key = `${co.co}|${ilo.id}`;
        if (downloadingIloKey) return;
        setDownloadingIloKey(key);
        try {
            await downloadIloInAppPdf({
                courseCode,
                courseName,
                period: activePeriod,
                semester,
                schoolYear,
                instructorName,
                approverName,
                submittedAt,
                approvedAt,
                co,
                ilo,
                items: iloBuilderItems,
                attachments,
            });
        } catch (err) {
            console.error('Failed to download ILO in-app assessment PDF:', err);
        } finally {
            setDownloadingIloKey(null);
        }
    };

    useEffect(() => {
        if (propAttachments !== null && propAttachments !== undefined) {
            setAttachments(Array.isArray(propAttachments) ? propAttachments : []);
            setAttLoading(false);
            return;
        }
        const numericOfferingId = Number(pcOfferingId);
        if (Number.isInteger(numericOfferingId) && numericOfferingId > 0) {
            setAttLoading(true);
            fetchAttachments(numericOfferingId, activePeriod)
                .then(data => setAttachments(Array.isArray(data) ? data : []))
                .catch(() => setAttachments([]))
                .finally(() => setAttLoading(false));
        } else {
            setAttachments([]);
            setAttLoading(false);
        }
    }, [pcOfferingId, courseCode, activePeriod, propAttachments]);

    // Carry over the instructor's latest persisted pre-submission alignment checks (read-only, zero extra tokens)
    useEffect(() => {
        const numericOfferingId = Number(pcOfferingId);
        if (!enableAiCheck || !Number.isInteger(numericOfferingId) || numericOfferingId <= 0 || !outcomeData.length) return;
        let cancelled = false;
        fetchAlignmentResults(numericOfferingId, activePeriod).then(saved => {
            if (cancelled || !saved) return;
            const idToKey = {};
            outcomeData.forEach(co => {
                (co.ilos || []).forEach(ilo => {
                    if (ilo.iloDbId) idToKey[Number(ilo.iloDbId)] = `${co.co}|${ilo.id}`;
                });
            });
            const nextMap = {};
            Object.entries(saved.ilo || {}).forEach(([iloDbId, entry]) => {
                const key = idToKey[Number(iloDbId)];
                if (key && entry?.result) {
                    nextMap[key] = { loading: false, result: entry.result, error: '' };
                }
            });
            setAlignmentByIlo(nextMap);
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [enableAiCheck, pcOfferingId, courseCode, activePeriod, outcomeData]);

    const renderAlignFlags = (flags) => {
        if (!enableAiCheck || !canCommentFromAlignment || !onCommentFromAlignment || !Array.isArray(flags) || flags.length === 0) {
            return null;
        }
        return flags.map((entry, idx) => {
            const cat = entry.finding?.category || 'ilo';
            const catLabel = ALIGNMENT_TAG_LABELS[cat] || 'Alignment';
            const isCommented = isTargetFindingCommented({
                resolvedTarget: entry.resolvedTarget,
                category: cat,
                openComments,
                co: entry.co,
                ilo: entry.ilo
            });
            const isMismatch = entry.severity === 'mismatch';
            const tipMsg = String(entry.finding?.message || '').trim();
            const titleText = isCommented
                ? `${catLabel} already commented — click to draft another comment`
                : `${tipMsg ? `${tipMsg} — ` : ''}Click to draft a ${catLabel} review comment`;
            return (
                <button
                    key={`${cat}-${idx}`}
                    type="button"
                    className={`${aiStyles.itemAlignFlagBtn} ${isCommented ? aiStyles.itemAlignFlagDone : (isMismatch ? aiStyles.itemAlignFlagMismatch : '')}`}
                    title={titleText}
                    onClick={e => {
                        e.stopPropagation();
                        onCommentFromAlignment({
                            resolvedTarget: entry.resolvedTarget,
                            finding: entry.finding,
                            category: cat,
                            draft: buildFindingCommentDraft(entry.finding),
                            co: entry.co,
                            ilo: entry.ilo
                        });
                    }}
                >
                    {isCommented ? <Check size={10} /> : <AlertTriangle size={10} />}
                    <span>{catLabel}</span>
                </button>
            );
        });
    };

    const renderObjectiveRow = (row, qNum, co, ilo, alignFlags = []) => {
        const isRowActive = !!activeScope && activeScope.rowId !== undefined && String(activeScope.rowId) === String(row.id);
        const rowClass = `${layout.aoDocItem}${addingComment && onRowClick ? ` ${layout.aoRowSelectable}` : ''}${isRowActive ? ` ${layout.aoRowActiveComment}` : ''}`;
        const details = row.details || {};
        const choices = Array.isArray(details.choices) ? details.choices.filter(Boolean) : [];
        const acceptedAnswers = Array.isArray(details.acceptedAnswers) ? details.acceptedAnswers.filter(Boolean) : [];
        const pairs = Array.isArray(details.pairs) ? details.pairs.filter(p => p?.prompt || p?.answer) : [];
        const distractors = Array.isArray(details.distractors) ? details.distractors.filter(Boolean) : [];
        const enumAnswers = Array.isArray(details.answers) ? details.answers.filter(Boolean) : [];
        const typeBadge = formatItemType(row.itemType, details);
        const answerLetter = String(details.answerKey || '').toUpperCase();
        const ptsNum = Number(row.points) || 0;

        return (
            <div
                key={row.id}
                className={rowClass}
                data-item-id={row.id}
                data-co={co.co}
                data-ilo={ilo.id}
                data-cog={row.cognitiveLevel}
                onClick={e => {
                    if (addingComment && onRowClick) {
                        e.stopPropagation();
                        onRowClick(null, co, ilo, row);
                    }
                }}
            >
                <div className={layout.aoDocItemHead}>
                    <div className={layout.aoDocItemHeadLeft}>
                        <span className={layout.aoDocNum}>Item {qNum}</span>
                        {typeBadge && (
                            <span className={layout.aoMetaPill}>{typeBadge}</span>
                        )}
                        {row.cognitiveLevel && (
                            <span className={`${layout.aoMetaPill} ${layout.aoMetaPillBloom}`}>{row.cognitiveLevel}</span>
                        )}
                        {renderAlignFlags(alignFlags)}
                    </div>
                    <span className={layout.aoDocPts}>{ptsNum} {ptsNum === 1 ? 'pt' : 'pts'}</span>
                </div>

                <div className={layout.aoDocItemBody}>
                    <div className={layout.aoPromptText}>
                        {row.instruction || (row.itemType === 'matching' ? 'Match Column A with Column B.' : '—')}
                    </div>

                    {row.itemType === 'multiple_choice' && choices.length > 0 && (
                        <div className={layout.aoChoiceGrid} style={{ paddingLeft: 0 }}>
                            {choices.map((c, ci) => {
                                const letter = LETTERS[ci] || String(ci + 1);
                                const isAns = letter === answerLetter;
                                return (
                                    <span key={ci} className={`${layout.aoChoiceItem} ${isAns ? layout.aoChoiceCorrect : ''}`}>
                                        <strong>{letter}.</strong>
                                        <span>{c}</span>
                                    </span>
                                );
                            })}
                        </div>
                    )}

                    {row.itemType === 'true_false' && details.answerKey && (
                        <div className={layout.aoAnswerLine} style={{ paddingLeft: 0 }}>
                            <span className={layout.aoChip}>Answer: {details.answerKey}</span>
                            {details.tfModified && details.answerKey === 'False' && details.correction && (
                                <span style={{ color: '#374151' }}>
                                    Correction: <strong>{details.correction}</strong>
                                </span>
                            )}
                        </div>
                    )}

                    {row.itemType === 'identification' && (acceptedAnswers.length > 0 || details.answerKey) && (
                        <div className={layout.aoAnswerLine} style={{ paddingLeft: 0 }}>
                            <span style={{ color: '#6B7280' }}>Accepted:</span>
                            {(acceptedAnswers.length > 0 ? acceptedAnswers : [details.answerKey]).map((ans, ai) => (
                                <span key={ai} className={layout.aoChip}>{ans}</span>
                            ))}
                        </div>
                    )}

                    {row.itemType === 'matching' && pairs.length > 0 && (
                        <div className={layout.aoSubTable}>
                            <div className={layout.aoMatchHead}>
                                <span>Column A</span>
                                <span>Column B (Match)</span>
                            </div>
                            {pairs.map((p, pi) => (
                                <div key={pi} className={layout.aoMatchRow}>
                                    <span><strong>{pi + 1}.</strong> {p.prompt}</span>
                                    <span><strong>{LETTERS[pi] || pi + 1}.</strong> {p.answer}</span>
                                </div>
                            ))}
                            {distractors.length > 0 && (
                                <div style={{ padding: '5px 10px', fontSize: 11.5, color: '#64748B', background: '#FAFAFA', borderTop: '1px solid #F3F4F6' }}>
                                    Extra distractors: {distractors.join(', ')}
                                </div>
                            )}
                        </div>
                    )}

                    {row.itemType === 'enumeration' && enumAnswers.length > 0 && (
                        <div className={layout.aoAnswerLine} style={{ paddingLeft: 0 }}>
                            <span style={{ color: '#6B7280' }}>
                                Answers ({details.anyOrder !== false ? 'any order' : 'in order'}):
                            </span>
                            {enumAnswers.map((ans, ai) => (
                                <span key={ai} className={layout.aoChip}>{ai + 1}. {ans}</span>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        );
    };

    const renderTaskRow = (row, tNum, taskList, co, ilo, alignFlags = []) => {
        const isRowActive = !!activeScope && activeScope.rowId !== undefined && String(activeScope.rowId) === String(row.id);
        const rowClass = `${layout.aoDocItem}${addingComment && onRowClick ? ` ${layout.aoRowSelectable}` : ''}${isRowActive ? ` ${layout.aoRowActiveComment}` : ''}`;
        const details = row.details || {};
        const scoringMethod = details.scoringMethod || 'analytic';
        const criteria = Array.isArray(details.criteria) ? details.criteria : [];
        const holisticLevels = Array.isArray(details.holisticLevels) ? details.holisticLevels : [];
        const instAtt = details.instructionAttachmentId ? attachmentsById[Number(details.instructionAttachmentId)] : null;
        const rubricAtt = details.rubricAttachmentId ? attachmentsById[Number(details.rubricAttachmentId)] : null;
        const refTaskIdx = details.rubricRef ? taskList.findIndex(t => String(t.id) === String(details.rubricRef)) : -1;
        const hasMatrixDesc = criteria.some(c => Array.isArray(c.levels) && c.levels.some(l => String(l?.desc || '').trim()));
        const scaleCount = [3, 4, 5].includes(criteria[0]?.levels?.length) ? criteria[0].levels.length : (Number(details.scaleLevels) || 3);
        const defaultHeaders = getScaleLabels(scaleCount);
        const levelHeaders = resolveScaleHeaders(criteria, scaleCount, details.scaleHeaderLabels);
        const showMatrix = Boolean(expandedMatrixById[row.id]);
        const ptsNum = Number(row.points) || 0;

        const methodBadgeLabel = refTaskIdx >= 0
            ? ''
            : scoringMethod === 'holistic'
                ? 'Holistic rubric'
                : scoringMethod === 'rubric_file'
                    ? (rubricAtt ? '' : 'Rubric file')
                    : scoringMethod === 'points_guide'
                        ? (details.answerGuide ? 'Points + guide' : 'Points only')
                        : 'Analytic rubric';

        return (
            <div
                key={row.id}
                className={rowClass}
                data-item-id={row.id}
                data-co={co.co}
                data-ilo={ilo.id}
                data-cog={row.cognitiveLevel}
                onClick={e => {
                    if (addingComment && onRowClick) {
                        e.stopPropagation();
                        onRowClick(null, co, ilo, row);
                    }
                }}
            >
                <div className={layout.aoDocItemHead}>
                    <div className={layout.aoDocItemHeadLeft}>
                        <span className={layout.aoDocNum}>Item {tNum}</span>
                        {details.title && <span className={layout.aoDocTitle}>· {details.title}</span>}
                        {isEssayItemType(row.itemType) && (
                            <span className={layout.aoMetaPill}>Essay</span>
                        )}
                        {methodBadgeLabel && (
                            <span className={layout.aoMetaPill}>{methodBadgeLabel}</span>
                        )}
                        {row.cognitiveLevel && (
                            <span className={`${layout.aoMetaPill} ${layout.aoMetaPillBloom}`}>{row.cognitiveLevel}</span>
                        )}
                        {renderAlignFlags(alignFlags)}
                    </div>
                    <span className={layout.aoDocPts}>{ptsNum} {ptsNum === 1 ? 'pt' : 'pts'}</span>
                </div>

                <div className={layout.aoDocItemBody}>
                    {details.instructionMode === 'file' ? (
                        <>
                            <InlineAttChip att={instAtt} label="Instructions file" allowDownload={allowDownload} />
                            {row.instruction && <div className={layout.aoPromptText}>{row.instruction}</div>}
                        </>
                    ) : (
                        <div className={layout.aoPromptText}>{row.instruction || '—'}</div>
                    )}

                    {refTaskIdx >= 0 ? (
                        <div style={{ fontSize: 12, color: '#4338CA', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <Link2 size={12} /> Uses scoring rubric from Item {refTaskIdx + 1}
                        </div>
                    ) : scoringMethod === 'analytic' && criteria.length > 0 ? (
                        <div className={layout.aoSubTable}>
                            {!showMatrix ? (
                                <>
                                    <div className={layout.aoRubricHead}>
                                        <span>Criterion</span>
                                        <span>What is assessed</span>
                                        <span>Pts</span>
                                    </div>
                                    {criteria.map((c, ci) => (
                                        <div key={ci} className={layout.aoRubricRow}>
                                            <strong>{c.name || `Criterion ${ci + 1}`}</strong>
                                            <span>{c.description || '—'}</span>
                                            <span style={{ fontWeight: 600 }}>{c.points}</span>
                                        </div>
                                    ))}
                                </>
                            ) : (
                                <div className={layout.aoMatrixScroll}>
                                    <div
                                        className={layout.aoMatrixGridHead}
                                        style={{ gridTemplateColumns: `minmax(115px, 1.1fr) repeat(${levelHeaders.length}, minmax(105px, 1fr))` }}
                                    >
                                        <span>Criterion</span>
                                        {levelHeaders.map((lbl, hi) => <span key={hi}>{lbl || defaultHeaders[hi] || `Level ${hi + 1}`}</span>)}
                                    </div>
                                    {criteria.map((c, ci) => {
                                        const lvls = normalizeCriteriaLevels(c.levels, scaleCount, levelHeaders);
                                        const bandList = getRubricPointBandList(c.points, scaleCount);
                                        return (
                                            <div
                                                key={ci}
                                                className={layout.aoMatrixGridRow}
                                                style={{ gridTemplateColumns: `minmax(115px, 1.1fr) repeat(${levelHeaders.length}, minmax(105px, 1fr))` }}
                                            >
                                                <div>
                                                    <strong style={{ display: 'block', color: '#111827' }}>{c.name}</strong>
                                                    <span style={{ fontSize: 10.5, color: '#4338CA', fontWeight: 600 }}>{c.points} pts</span>
                                                </div>
                                                {lvls.map((lv, li) => (
                                                    <div key={li}>
                                                        {bandList[li] && (
                                                            <div style={{ fontSize: 10, fontWeight: 700, color: '#6D28D9', marginBottom: 2 }}>{bandList[li]}</div>
                                                        )}
                                                        <span>{lv.desc || '—'}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            {hasMatrixDesc && (
                                <div style={{ padding: '5px 10px', background: '#FAFAFA', borderTop: '1px solid #F3F4F6' }}>
                                    <button
                                        type="button"
                                        className={layout.aoMatrixToggleBtn}
                                        onClick={e => {
                                            e.stopPropagation();
                                            setExpandedMatrixById(p => ({ ...p, [row.id]: !p[row.id] }));
                                        }}
                                    >
                                        <Sliders size={11} />
                                        {showMatrix ? 'Hide rubric matrix' : `View ${scaleCount}-level rubric matrix`}
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : scoringMethod === 'holistic' && holisticLevels.length > 0 ? (
                        <div className={layout.aoSubTable}>
                            <div className={layout.aoRubricHead}>
                                <span>Level</span>
                                <span>Performance description</span>
                                <span>Pts</span>
                            </div>
                            {holisticLevels.map((lv, li) => (
                                <div key={li} className={layout.aoRubricRow}>
                                    <strong>{lv.label || `Level ${li + 1}`}</strong>
                                    <span>{lv.desc || '—'}</span>
                                    <span style={{ fontWeight: 600 }}>{lv.points}</span>
                                </div>
                            ))}
                        </div>
                    ) : scoringMethod === 'rubric_file' ? (
                        <InlineAttChip att={rubricAtt} label="Rubric file" allowDownload={allowDownload} />
                    ) : scoringMethod === 'points_guide' && details.answerGuide ? (
                        <div className={layout.aoGuideBox}>
                            <strong style={{ display: 'block', fontSize: 11, textTransform: 'uppercase', color: '#64748B', marginBottom: 2 }}>Answer guide</strong>
                            {details.answerGuide}
                        </div>
                    ) : null}
                </div>
            </div>
        );
    };

    const effectiveFormat = (activePeriod === 'Finals' && ['written', 'output', 'mixed'].includes(assessmentFormat))
        ? assessmentFormat
        : 'written';

    const writtenOutcomeData = useMemo(() => {
        if (effectiveFormat === 'output') return [];
        const out = [];
        (outcomeData || []).forEach(co => {
            const wIlos = (co.ilos || []).filter(ilo => getIloEffectiveMode(effectiveFormat, iloModes, ilo) === 'written');
            if (wIlos.length > 0) out.push({ ...co, ilos: wIlos });
        });
        return out;
    }, [outcomeData, effectiveFormat, iloModes]);

    const outputIlos = useMemo(() => {
        if (effectiveFormat === 'written') return [];
        const list = [];
        (outcomeData || []).forEach(co => {
            (co.ilos || []).forEach(ilo => {
                if (getIloEffectiveMode(effectiveFormat, iloModes, ilo) === 'output') {
                    list.push({ ...ilo, co: co.co, coDbId: co.dbId });
                }
            });
        });
        return list;
    }, [outcomeData, effectiveFormat, iloModes]);

    const outputCriteria = useMemo(() => {
        const outIdSet = new Set(outputIlos.map(i => Number(i.iloDbId)).filter(Boolean));
        const outCoIloSet = new Set(outputIlos.map(i => `${i.co}|${i.id}`));
        return (questions || []).filter(q => {
            if (q.modeBucket !== 'output' && q.itemType !== 'output_criterion') return false;
            if (outIdSet.size === 0 && outCoIloSet.size === 0) return false;
            return (q.iloId && outIdSet.has(Number(q.iloId))) || (q.co && q.ilo && outCoIloSet.has(`${q.co}|${q.ilo}`));
        });
    }, [questions, outputIlos]);

    const alignmentFlagMaps = useMemo(() => {
        const byItemId = {};
        const byFileId = {};
        const byOutputSection = { instructions: [], rubric: [] };
        if (!enableAiCheck || !canCommentFromAlignment) {
            return { byItemId, byFileId, byOutputSection };
        }
        const pushDedup = (arr, entry) => {
            const cat = entry.finding?.category || 'ilo';
            const existing = arr.find(x => (x.finding?.category || 'ilo') === cat);
            if (!existing) {
                arr.push(entry);
            } else if (existing.severity !== 'mismatch' && entry.severity === 'mismatch') {
                existing.severity = 'mismatch';
                existing.finding = entry.finding;
            }
        };

        (writtenOutcomeData || []).forEach(co => {
            (co.ilos || []).forEach(ilo => {
                const iloKey = `${co.co}|${ilo.id}`;
                const res = alignmentByIlo[iloKey]?.result;
                if (!res || !Array.isArray(res.findings) || res.findings.length === 0) return;
                const iloBuilderItems = (questions || []).filter(q =>
                    q.source === 'builder' &&
                    (q.modeBucket || 'written') !== 'output' &&
                    q.itemType !== 'output_criterion' &&
                    ((q.co === co.co && q.ilo === ilo.id) ||
                        (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
                );
                const iloFiles = (attachments || []).filter(a =>
                    (a.modeBucket || 'written') !== 'output' &&
                    Number(a.iloId) === Number(ilo.iloDbId) &&
                    (!a.role || a.role === 'assessment')
                );
                res.findings.forEach(f => {
                    if (!f || f.severity === 'info') return;
                    const resolvedTarget = resolveFindingTarget({
                        finding: f,
                        co,
                        ilo,
                        iloBuilderItems,
                        iloFiles,
                        outputCriteria,
                        outputSpec,
                        outcomeData
                    });
                    const catStatus = res.categories?.[f.category];
                    const severity = catStatus === 'mismatch' || f.severity === 'mismatch' ? 'mismatch' : 'warning';
                    const entry = { finding: f, resolvedTarget, severity, co, ilo };
                    if (resolvedTarget.kind === 'row' && resolvedTarget.row) {
                        const k = String(resolvedTarget.row.id);
                        if (!byItemId[k]) byItemId[k] = [];
                        pushDedup(byItemId[k], entry);
                    } else if (resolvedTarget.kind === 'file' && resolvedTarget.att) {
                        const k = String(resolvedTarget.att.id);
                        if (!byFileId[k]) byFileId[k] = [];
                        pushDedup(byFileId[k], entry);
                    }
                });
            });
        });

        (outputIlos || []).forEach(ilo => {
            const iloKey = `${ilo.co}|${ilo.id}`;
            const res = alignmentByIlo[iloKey]?.result;
            if (!res || !Array.isArray(res.findings) || res.findings.length === 0) return;
            const coObj = (outcomeData || []).find(c => c.co === ilo.co) || { co: ilo.co, dbId: ilo.coDbId };
            res.findings.forEach(f => {
                if (!f || f.severity === 'info') return;
                const resolvedTarget = resolveFindingTarget({
                    finding: f,
                    co: coObj,
                    ilo,
                    outputCriteria,
                    outputSpec,
                    outcomeData
                });
                const catStatus = res.categories?.[f.category];
                const severity = catStatus === 'mismatch' || f.severity === 'mismatch' ? 'mismatch' : 'warning';
                const entry = { finding: f, resolvedTarget, severity, co: coObj, ilo };
                if (resolvedTarget.kind === 'row' && resolvedTarget.row) {
                    const k = String(resolvedTarget.row.id);
                    if (!byItemId[k]) byItemId[k] = [];
                    pushDedup(byItemId[k], entry);
                } else if (resolvedTarget.kind === 'output_section' && byOutputSection[resolvedTarget.outputSection]) {
                    pushDedup(byOutputSection[resolvedTarget.outputSection], entry);
                }
            });
        });

        return { byItemId, byFileId, byOutputSection };
    }, [enableAiCheck, canCommentFromAlignment, writtenOutcomeData, outputIlos, alignmentByIlo, questions, attachments, outputCriteria, outputSpec, outcomeData]);

    const renderUnifiedOutputBlock = () => {
        if (effectiveFormat === 'written' || outputIlos.length === 0) return null;
        const spec = outputSpec && typeof outputSpec === 'object' ? outputSpec : {};
        const scoringMethod = spec.scoringMethod || 'analytic';
        const scaleCount = [3, 4, 5].includes(Number(spec.scaleLevels)) ? Number(spec.scaleLevels) : 3;
        const defaultHeaders = getScaleLabels(scaleCount);
        const levelHeaders = resolveScaleHeaders(outputCriteria.map(c => c.details || {}), scaleCount, spec.scaleHeaderLabels);
        const instAtt = spec.instructionAttachmentId ? attachmentsById[Number(spec.instructionAttachmentId)] : null;
        const rubricAtt = spec.rubricAttachmentId ? attachmentsById[Number(spec.rubricAttachmentId)] : null;
        const totalOutPts = outputCriteria.reduce((s, c) => s + (Number(c.points) || 0), 0);
        const hasMatrix = spec.scaleEnabled !== false && outputCriteria.some(c => Array.isArray(c.details?.levels) && c.details.levels.some(lv => String(lv?.desc || '').trim()));
        const showMatrix = hasMatrix && Boolean(expandedMatrixById.__unifiedOutput);

        const writtenCoSet = new Set((writtenOutcomeData || []).map(c => c.co));
        const outputByCo = [];
        const coMap = new Map();
        outputIlos.forEach(ilo => {
            if (!coMap.has(ilo.co)) {
                const coObj = outcomeData.find(c => c.co === ilo.co) || { co: ilo.co, description: ilo.coDescription || '' };
                const grp = { co: ilo.co, description: coObj.description || '', ilos: [] };
                coMap.set(ilo.co, grp);
                outputByCo.push(grp);
            }
            coMap.get(ilo.co).ilos.push(ilo);
        });
        const rubricCols = 'minmax(175px, 1fr) minmax(200px, 1.35fr) 105px 124px 64px';

        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: effectiveFormat === 'mixed' ? 16 : 0 }}>
                {effectiveFormat === 'mixed' && (
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: '0.04em', padding: '2px 2px 0' }}>
                        Part II: Performance / Output
                    </div>
                )}
                <div className={layout.coBlock}>
                    {/* Collapsible CO3 / CO4 Outcome Dropdowns (2 clean lines by default, expands to covered ILOs) */}
                    <div style={{ borderBottom: '1px solid #E5E7EB', background: '#FFFFFF' }}>
                        {outputByCo.map((grp, gIdx) => {
                            const expanded = isOutputCoExpanded(grp.co);
                            const coOutPts = grp.ilos.reduce((s, i) => s + (Number(i.items) || 0), 0);
                            return (
                                <div key={grp.co} style={{ borderTop: gIdx > 0 ? '1px solid #E5E7EB' : 'none' }}>
                                    <div
                                        id={writtenCoSet.has(grp.co) ? `output-co-header-${grp.co}` : `co-header-${grp.co}`}
                                        className={layout.coHeader}
                                        onClick={() => toggleOutputCO(grp.co)}
                                        style={{
                                            cursor: 'pointer',
                                            borderBottom: expanded ? '1px solid #F3F4F6' : 'none'
                                        }}
                                    >
                                        <div className={layout.coHeaderLeft}>
                                            <button
                                                type="button"
                                                className={layout.aoCollapseBtn}
                                                onClick={e => {
                                                    e.stopPropagation();
                                                    toggleOutputCO(grp.co);
                                                }}
                                                aria-expanded={expanded}
                                                aria-label={`${expanded ? 'Collapse' : 'Expand'} ${grp.co}`}
                                            >
                                                {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                            </button>
                                            <span className={layout.coTitle}>
                                                {grp.co}{grp.description ? ` · ${grp.description}` : ''}
                                            </span>
                                        </div>
                                        <span className={layout.coPts}>
                                            {coOutPts} {coOutPts === 1 ? 'pt' : 'pts'}
                                        </span>
                                    </div>
                                    {expanded && (
                                        <div style={{ background: '#FFFFFF', padding: '4px 16px 8px 40px' }}>
                                            {grp.ilos.map((ilo, iIdx) => {
                                                const iloKey = `${ilo.co}|${ilo.id}`;
                                                return (
                                                    <div
                                                        key={iloKey}
                                                        data-ilo-header={iloKey}
                                                        style={{
                                                            display: 'flex',
                                                            alignItems: 'flex-start',
                                                            justifyContent: 'space-between',
                                                            gap: 12,
                                                            padding: '8px 0',
                                                            borderTop: iIdx > 0 ? '1px solid #F3F4F6' : 'none'
                                                        }}
                                                    >
                                                        <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                                                                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#111827' }}>
                                                                    {ilo.id}
                                                                </span>
                                                                {ilo.bloomLevel && (
                                                                    <span className={`${layout.aoMetaPill} ${layout.aoMetaPillBloom}`}>
                                                                        {ilo.bloomLevel}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            {ilo.description && (
                                                                <div style={{ fontSize: 12.5, color: '#4B5563', lineHeight: 1.45 }}>
                                                                    {ilo.description}
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                                                            <span style={{ fontSize: 12, fontWeight: 600, color: '#374151', fontVariantNumeric: 'tabular-nums' }}>
                                                                {ilo.items} {Number(ilo.items) === 1 ? 'pt' : 'pts'}
                                                            </span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {/* Output Deliverable Body: Always-Visible Alignment Pills + Project Title + Instructions + Scoring Rubric */}
                    <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                        {enableAiCheck && (() => {
                            const checkedOutputIlos = outputIlos.filter(ilo => alignmentByIlo[`${ilo.co}|${ilo.id}`]?.result);
                            if (checkedOutputIlos.length === 0) return null;
                            return (
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        flexWrap: 'wrap',
                                        gap: '8px 10px',
                                        padding: '8px 12px',
                                        borderRadius: 8,
                                        background: '#F8FAFC',
                                        border: '1px solid #E2E8F0'
                                    }}
                                >
                                    <span style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
                                        Alignment Check
                                    </span>
                                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                                        {checkedOutputIlos.map(ilo => {
                                            const iloKey = `${ilo.co}|${ilo.id}`;
                                            const alignState = alignmentByIlo[iloKey];
                                            const isOpen = Boolean(alignmentOpenByIlo[iloKey]);
                                            return (
                                                <AlignmentStatusPill
                                                    key={`top-pill-${iloKey}`}
                                                    compact
                                                    labelPrefix={`${ilo.co} · ${ilo.id}`}
                                                    active={isOpen}
                                                    state={alignState}
                                                    onClick={() => setAlignmentOpenByIlo(prev => ({ ...prev, [iloKey]: !prev[iloKey] }))}
                                                />
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })()}
                        {enableAiCheck && outputIlos.map(ilo => {
                            const iloKey = `${ilo.co}|${ilo.id}`;
                            const alignState = alignmentByIlo[iloKey];
                            if (!alignState?.result || !alignmentOpenByIlo[iloKey]) return null;
                            const coObj = outcomeData.find(c => c.co === ilo.co) || { co: ilo.co, dbId: ilo.coDbId };
                            const handleCommentOutputFinding = canCommentFromAlignment && onCommentFromAlignment
                                ? (finding) => {
                                    const resolvedTarget = resolveFindingTarget({
                                        finding,
                                        co: coObj,
                                        ilo,
                                        outputCriteria,
                                        outputSpec,
                                        outcomeData
                                    });
                                    onCommentFromAlignment({
                                        resolvedTarget,
                                        finding,
                                        category: finding?.category || 'ilo',
                                        draft: buildFindingCommentDraft(finding),
                                        co: coObj,
                                        ilo
                                    });
                                }
                                : null;
                            const isOutputFindingCommented = canCommentFromAlignment
                                ? (finding) => {
                                    const resolvedTarget = resolveFindingTarget({
                                        finding,
                                        co: coObj,
                                        ilo,
                                        outputCriteria,
                                        outputSpec,
                                        outcomeData
                                    });
                                    return isTargetFindingCommented({
                                        resolvedTarget,
                                        category: finding?.category,
                                        openComments,
                                        co: coObj,
                                        ilo
                                    });
                                }
                                : null;
                            return (
                                <AiAlignmentPanel
                                    key={`align-${iloKey}`}
                                    title={`${ilo.co} · ${ilo.id} Alignment Scorecard`}
                                    result={alignState.result}
                                    onClose={() => setAlignmentOpenByIlo(prev => ({ ...prev, [iloKey]: false }))}
                                    onCommentFinding={handleCommentOutputFinding}
                                    isFindingCommented={isOutputFindingCommented}
                                />
                            );
                        })}

                        {/* Output Instructions / Guide (commentable as a whole when addingComment is active) */}
                        {(() => {
                            const isInstActive = Boolean(
                                activeScope && (
                                    activeScope.outputSection === 'instructions' ||
                                    activeScope.cognitiveLevel === 'Output Instructions'
                                )
                            );
                            const canSelectOutputSection = Boolean(addingComment && onOutputSectionClick);
                            const instFlags = alignmentFlagMaps.byOutputSection.instructions;
                            return (
                                <div
                                    data-output-section="instructions"
                                    className={`${layout.aoOutputSectionBlock}${canSelectOutputSection ? ` ${layout.aoOutputSectionSelectable}` : ''}${isInstActive ? ` ${layout.aoOutputSectionActive}` : ''}`}
                                    style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
                                    title={canSelectOutputSection ? 'Click to comment on the performance/output instructions' : undefined}
                                    onClick={e => {
                                        if (canSelectOutputSection) {
                                            e.stopPropagation();
                                            onOutputSectionClick('instructions');
                                        }
                                    }}
                                >
                                    {canSelectOutputSection && (
                                        <div className={layout.aoOutputCommentHint}>
                                            Click to comment on {spec.title ? `"${spec.title}"` : 'this output assessment'}
                                        </div>
                                    )}
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                                            <div style={{ fontSize: 14.5, fontWeight: 700, color: '#111827', lineHeight: 1.4 }}>
                                                {spec.title || 'Performance / Output Assessment'}
                                            </div>
                                            {renderAlignFlags(instFlags)}
                                        </div>
                                        <span className={layout.aoDocPts}>{totalOutPts} {totalOutPts === 1 ? 'pt' : 'pts'}</span>
                                    </div>

                                    {spec.instructionMode === 'file' ? (
                                        <>
                                            <InlineAttChip att={instAtt} label="Instructions file" allowDownload={allowDownload} />
                                            {spec.instructions && <div className={layout.aoPromptText}>{spec.instructions}</div>}
                                        </>
                                    ) : (
                                        <div className={layout.aoPromptText} style={{ whiteSpace: 'pre-wrap' }}>
                                            {spec.instructions || 'No instructions provided.'}
                                        </div>
                                    )}
                                </div>
                            );
                        })()}

                        {/* Whole Scoring Rubric Container (commentable as a whole, while individual criterion rows remain selectable) */}
                        {(() => {
                            const isRubricActive = Boolean(
                                activeScope && (
                                    activeScope.outputSection === 'rubric' ||
                                    activeScope.cognitiveLevel === 'Scoring Rubric'
                                )
                            );
                            const canSelectOutputSection = Boolean(addingComment && onOutputSectionClick);
                            const rubricFlags = alignmentFlagMaps.byOutputSection.rubric;
                            return (
                                <div
                                    data-output-section="rubric"
                                    className={`${layout.aoOutputSectionBlock}${canSelectOutputSection ? ` ${layout.aoOutputRubricSelectable}` : ''}${isRubricActive ? ` ${layout.aoOutputSectionActive}` : ''}`}
                                    style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
                                    title={canSelectOutputSection ? 'Click rubric header/frame to comment on the whole rubric, or click a specific criterion row' : undefined}
                                    onClick={e => {
                                        if (canSelectOutputSection) {
                                            e.stopPropagation();
                                            onOutputSectionClick('rubric');
                                        }
                                    }}
                                >
                                    {canSelectOutputSection && (
                                        <div className={layout.aoOutputCommentHint}>
                                            Scoring Rubric · Click here to comment on the whole rubric, or select a criterion below
                                        </div>
                                    )}
                                    {rubricFlags.length > 0 && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                            <span style={{ fontSize: 11.5, fontWeight: 600, color: '#4B5563' }}>Scoring Rubric:</span>
                                            {renderAlignFlags(rubricFlags)}
                                        </div>
                                    )}
                                    {rubricAtt && (
                                        <InlineAttChip att={rubricAtt} label="Scoring rubric file" allowDownload={allowDownload} />
                                    )}

                                    {/* Scoring Rubric Table — balanced widths, clean PTS alignment & airy matrix */}
                                    <div className={layout.aoSubTable}>
                                        {!showMatrix ? (
                                            <>
                                                <div
                                                    className={layout.aoRubricHead}
                                                    style={{ gridTemplateColumns: rubricCols, columnGap: 18, padding: '10px 14px' }}
                                                >
                                                    <span>Criterion</span>
                                                    <span>What is assessed</span>
                                                    <span>CO · ILO</span>
                                                    <span>Bloom&apos;s</span>
                                                    <span style={{ textAlign: 'right' }}>Pts</span>
                                                </div>
                                                {outputCriteria.map((crit, ci) => {
                                                    const d = crit.details || {};
                                                    const isRowActive = !!activeScope && activeScope.rowId !== undefined && String(activeScope.rowId) === String(crit.id);
                                                    const coObj = outcomeData.find(c => c.co === crit.co) || { co: crit.co };
                                                    const iloObj = coObj.ilos?.find(i => i.id === crit.ilo) || { id: crit.ilo };
                                                    const critFlags = alignmentFlagMaps.byItemId[String(crit.id)] || [];
                                                    return (
                                                        <div
                                                            key={crit.id}
                                                            data-item-id={crit.id}
                                                            data-co={crit.co}
                                                            data-ilo={crit.ilo}
                                                            data-cog={crit.cognitiveLevel}
                                                            className={`${layout.aoRubricRow}${addingComment && onRowClick ? ` ${layout.aoRowSelectable}` : ''}${isRowActive ? ` ${layout.aoRowActiveComment}` : ''}`}
                                                            style={{
                                                                gridTemplateColumns: rubricCols,
                                                                columnGap: 18,
                                                                padding: '10px 14px',
                                                                alignItems: 'start',
                                                                cursor: addingComment && onRowClick ? 'pointer' : 'default'
                                                            }}
                                                            onClick={e => {
                                                                if (addingComment && onRowClick) {
                                                                    e.stopPropagation();
                                                                    onRowClick(null, coObj, iloObj, crit);
                                                                }
                                                            }}
                                                        >
                                                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                                                                <strong style={{ color: '#111827', lineHeight: 1.45 }}>
                                                                    {d.criterionName || crit.instruction || `Criterion ${ci + 1}`}
                                                                </strong>
                                                                {critFlags.length > 0 && (
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                                                                        {renderAlignFlags(critFlags)}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <span style={{ color: '#374151', lineHeight: 1.5 }}>{d.description || '—'}</span>
                                                            <span style={{ whiteSpace: 'nowrap', color: '#4B5563' }}>{crit.co} · {crit.ilo}</span>
                                                            <span style={{ color: '#4338CA', fontWeight: 600, whiteSpace: 'nowrap' }}>{crit.cognitiveLevel || '—'}</span>
                                                            <span style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: '#111827', textAlign: 'right' }}>{crit.points || 0}</span>
                                                        </div>
                                                    );
                                                })}
                                            </>
                                        ) : (
                                            <div className={layout.aoMatrixScroll}>
                                                <div
                                                    className={layout.aoMatrixGridHead}
                                                    style={{ gridTemplateColumns: `minmax(180px, 1.2fr) repeat(${levelHeaders.length}, minmax(140px, 1fr))` }}
                                                >
                                                    <span>Criterion</span>
                                                    {levelHeaders.map((lbl, hi) => <span key={hi}>{lbl || defaultHeaders[hi]}</span>)}
                                                </div>
                                                {outputCriteria.map((crit, ci) => {
                                                    const d = crit.details || {};
                                                    const lvls = normalizeCriteriaLevels(d.levels, scaleCount, levelHeaders);
                                                    const bandList = getRubricPointBandList(crit.points, scaleCount);
                                                    const isRowActive = !!activeScope && activeScope.rowId !== undefined && String(activeScope.rowId) === String(crit.id);
                                                    const coObj = outcomeData.find(c => c.co === crit.co) || { co: crit.co };
                                                    const iloObj = coObj.ilos?.find(i => i.id === crit.ilo) || { id: crit.ilo };
                                                    const critFlags = alignmentFlagMaps.byItemId[String(crit.id)] || [];
                                                    return (
                                                        <div
                                                            key={crit.id}
                                                            data-item-id={crit.id}
                                                            data-co={crit.co}
                                                            data-ilo={crit.ilo}
                                                            data-cog={crit.cognitiveLevel}
                                                            className={`${layout.aoMatrixGridRow}${addingComment && onRowClick ? ` ${layout.aoRowSelectable}` : ''}${isRowActive ? ` ${layout.aoRowActiveComment}` : ''}`}
                                                            style={{
                                                                gridTemplateColumns: `minmax(180px, 1.2fr) repeat(${levelHeaders.length}, minmax(140px, 1fr))`,
                                                                cursor: addingComment && onRowClick ? 'pointer' : 'default'
                                                            }}
                                                            onClick={e => {
                                                                if (addingComment && onRowClick) {
                                                                    e.stopPropagation();
                                                                    onRowClick(null, coObj, iloObj, crit);
                                                                }
                                                            }}
                                                        >
                                                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                                                <strong style={{ color: '#111827', fontSize: 13, lineHeight: 1.4 }}>
                                                                    {d.criterionName || crit.instruction || `Criterion ${ci + 1}`}
                                                                </strong>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                                    <span style={{ fontSize: 11.5, fontWeight: 500, color: '#64748B', fontVariantNumeric: 'tabular-nums' }}>
                                                                        {crit.co} · {crit.ilo} · {crit.points} {Number(crit.points) === 1 ? 'pt' : 'pts'}
                                                                    </span>
                                                                    {crit.cognitiveLevel && (
                                                                        <span className={`${layout.aoMetaPill} ${layout.aoMetaPillBloom}`}>
                                                                            {crit.cognitiveLevel}
                                                                        </span>
                                                                    )}
                                                                    {renderAlignFlags(critFlags)}
                                                                </div>
                                                            </div>
                                                            {lvls.map((lv, li) => (
                                                                <div key={li} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                                                    {bandList[li] && (
                                                                        <span
                                                                            style={{
                                                                                alignSelf: 'flex-start',
                                                                                fontSize: 10.5,
                                                                                fontWeight: 600,
                                                                                color: '#4338CA',
                                                                                background: '#EEF2FF',
                                                                                padding: '1px 7px',
                                                                                borderRadius: 4,
                                                                                fontVariantNumeric: 'tabular-nums'
                                                                            }}
                                                                        >
                                                                            {bandList[li]}
                                                                        </span>
                                                                    )}
                                                                    <span style={{ color: '#334155', lineHeight: 1.5 }}>{lv.desc || '—'}</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                        {hasMatrix && (
                                            <div style={{ padding: '9px 14px', background: '#F8FAFC', borderTop: '1px solid #E5E7EB' }}>
                                                <button
                                                    type="button"
                                                    className={layout.aoMatrixToggleBtn}
                                                    onClick={e => {
                                                        e.stopPropagation();
                                                        setExpandedMatrixById(p => ({ ...p, __unifiedOutput: !p.__unifiedOutput }));
                                                    }}
                                                >
                                                    <Sliders size={12} />
                                                    {showMatrix ? 'Hide rubric matrix' : `View ${scaleCount}-level rubric matrix`}
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className={`${layout.assessmentBody} ${layout.tabContent}`}>
            {attLoading ? (
                <AssessmentOutputSkeleton sections={2} label="Loading assessment preview…" />
            ) : outcomeData.length === 0 ? (
                <div className={layout.emptyState}>
                    <div className={layout.emptyIcon}>
                        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                            <polyline points="14 2 14 8 20 8"/>
                            <line x1="16" y1="13" x2="8" y2="13"/>
                            <line x1="16" y1="17" x2="8" y2="17"/>
                            <polyline points="10 9 9 9 8 9"/>
                        </svg>
                    </div>
                    <p className={layout.emptyText}>No assessment points yet</p>
                </div>
            ) : (
                <div className={layout.coList}>
                    {allowInAppDownload && (() => {
                        const hasWrittenBuilder = effectiveFormat !== 'output' && writtenOutcomeData.some(co =>
                            (co.ilos || []).some(ilo => questions.some(q =>
                                q.source === 'builder' &&
                                (q.modeBucket || 'written') !== 'output' &&
                                q.itemType !== 'output_criterion' &&
                                ((q.co === co.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
                            ))
                        );
                        const hasOutputBuilder = effectiveFormat !== 'written' && outputCriteria.length > 0;
                        if (!hasWrittenBuilder && !hasOutputBuilder) return null;
                        const totalCos = outcomeData.length;
                        const totalIlos = outcomeData.reduce((s, c) => s + (c.ilos || []).length, 0);
                        const totalPts = outcomeData.reduce((s, c) => s + (c.ilos || []).reduce((si, i) => si + (Number(i.items) || 0), 0), 0);
                        return (
                            <div className={layout.aoTopBar}>
                                <div className={layout.aoTopMeta}>
                                    <span className={layout.aoTopHeading}>Assessment Items</span>
                                    <span className={layout.aoTopSummary}>
                                        {totalCos} {totalCos === 1 ? 'CO' : 'COs'} · {totalIlos} {totalIlos === 1 ? 'ILO' : 'ILOs'} · {totalPts} pts
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    className={layout.iloDownloadBtn}
                                    disabled={downloadingFull}
                                    onClick={handleDownloadFullCompilation}
                                    title="Download all in-app assessment items compiled into 1 PDF"
                                >
                                    {downloadingFull ? <ShimmerProgressBar inline width={24} label="Compiling assessment PDF…" /> : <Download size={13} />}
                                    <span>{downloadingFull ? 'Compiling PDF…' : 'Download Assessment Compilation'}</span>
                                </button>
                            </div>
                        );
                    })()}
                    {effectiveFormat === 'mixed' && writtenOutcomeData.length > 0 && (
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: '0.04em', padding: '2px 2px 0' }}>
                            Part I: Written Exam
                        </div>
                    )}
                    {writtenOutcomeData.map(co => (
                        <div key={co.co} className={layout.coBlock} id={`co-block-${co.co}`} data-co={co.co}>
                            <div className={layout.coHeader} id={`co-header-${co.co}`} data-co={co.co}>
                                <div className={layout.coHeaderLeft}>
                                    <button
                                        type="button"
                                        className={layout.aoCollapseBtn}
                                        onClick={() => toggleCO(co.co)}
                                        aria-expanded={isCoExpanded(co.co)}
                                        aria-label={`${isCoExpanded(co.co) ? 'Collapse' : 'Expand'} ${co.co}`}
                                    >
                                        {isCoExpanded(co.co) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                    </button>
                                    <span className={layout.coTitle}>{co.co}{co.description ? ` · ${co.description}` : ''}</span>
                                </div>
                                <span className={layout.coPts}>
                                    {(co.ilos || []).reduce((s, i) => s + (Number(i.items) || 0), 0)} pts
                                </span>
                            </div>
                            {isCoExpanded(co.co) && (
                            <div className={layout.iloList}>
                                {(co.ilos || []).map(ilo => {
                                    const iloBuilderItems = questions.filter(q =>
                                        q.source === 'builder' &&
                                        (q.modeBucket || 'written') !== 'output' &&
                                        q.itemType !== 'output_criterion' &&
                                        ((q.co === co.co && q.ilo === ilo.id) ||
                                            (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
                                    );
                                    const refTaskAttIds = new Set();
                                    iloBuilderItems.forEach(b => {
                                        if (b.details?.instructionAttachmentId) refTaskAttIds.add(Number(b.details.instructionAttachmentId));
                                        if (b.details?.rubricAttachmentId) refTaskAttIds.add(Number(b.details.rubricAttachmentId));
                                    });
                                    const iloAllFiles = attachments.filter(a =>
                                        (a.modeBucket || 'written') !== 'output' &&
                                        Number(a.iloId) === Number(ilo.iloDbId) &&
                                        (!a.role || a.role === 'assessment' || refTaskAttIds.has(Number(a.id)))
                                    );
                                    const iloFiles = iloAllFiles.filter(a => !a.role || a.role === 'assessment');
                                    const iloKey = `${co.co}|${ilo.id}`;
                                    const aiState = alignmentByIlo[iloKey] || null;
                                    const aiOpen = Boolean(alignmentOpenByIlo[iloKey]);
                                    const taskList = iloBuilderItems.filter(q => isOpenEndedItemType(q.itemType));

                                    return (
                                        <div key={ilo.id} className={layout.iloBlock} id={`ilo-block-${co.co}-${ilo.id}`} data-co={co.co} data-ilo={ilo.id}>
                                            <div className={layout.iloHeader} id={`ilo-header-${co.co}-${ilo.id}`} data-ilo-header={`${co.co}|${ilo.id}`} data-co={co.co} data-ilo={ilo.id} style={{ alignItems: 'center', flexWrap: 'nowrap', gap: 10 }}>
                                                <div className={layout.iloHeaderLeft} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                                                    <button
                                                        type="button"
                                                        className={layout.aoCollapseBtn}
                                                        onClick={() => toggleILO(co.co, ilo.id)}
                                                        aria-expanded={isIloExpanded(co.co, ilo.id)}
                                                        aria-label={`${isIloExpanded(co.co, ilo.id) ? 'Collapse' : 'Expand'} ${ilo.id}`}
                                                    >
                                                        {isIloExpanded(co.co, ilo.id) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                    </button>
                                                    <span className={layout.iloTitle} style={{ flex: '1 1 180px', minWidth: 0 }}>{ilo.id}{ilo.description ? ` · ${ilo.description}` : ''}</span>
                                                    {ilo.bloomLevel && (
                                                        <span className={`${layout.aoMetaPill} ${layout.aoMetaPillBloom}`}>
                                                            {ilo.bloomLevel}
                                                        </span>
                                                    )}
                                                </div>
                                                {allowInAppDownload && iloBuilderItems.length > 0 && (
                                                    <button
                                                        type="button"
                                                        className={layout.iloDownloadBtn}
                                                        disabled={downloadingIloKey === iloKey}
                                                        onClick={e => {
                                                            e.stopPropagation();
                                                            handleDownloadIloInApp(co, ilo, iloBuilderItems);
                                                        }}
                                                        title={`Download all ${iloBuilderItems.length} in-app ${iloBuilderItems.length === 1 ? 'item' : 'items'} in ${co.co} · ${ilo.id} as 1 PDF`}
                                                    >
                                                        {downloadingIloKey === iloKey
                                                            ? <ShimmerProgressBar inline width={22} label="Downloading ILO PDF…" />
                                                            : <Download size={13} />}
                                                        <span>{downloadingIloKey === iloKey ? 'Downloading…' : 'Download'}</span>
                                                    </button>
                                                )}
                                                {enableAiCheck && aiState?.result && (
                                                    <div style={{ flexShrink: 0 }}>
                                                        <AlignmentStatusPill
                                                            compact
                                                            state={aiState}
                                                            onClick={() => setAlignmentOpenByIlo(prev => ({ ...prev, [iloKey]: !prev[iloKey] }))}
                                                        />
                                                    </div>
                                                )}
                                            </div>

                                            {isIloExpanded(co.co, ilo.id) && (
                                            <>
                                                {aiOpen && aiState?.result && (
                                                    <div style={{ margin: '8px 0 4px' }}>
                                                        <AiAlignmentPanel
                                                            title="Pre-Submission Alignment Check"
                                                            result={aiState.result}
                                                            onClose={() => setAlignmentOpenByIlo(prev => ({ ...prev, [iloKey]: false }))}
                                                            onCommentFinding={canCommentFromAlignment && onCommentFromAlignment ? (finding) => {
                                                                const resolvedTarget = resolveFindingTarget({
                                                                    finding,
                                                                    co,
                                                                    ilo,
                                                                    iloBuilderItems,
                                                                    iloFiles,
                                                                    outputCriteria,
                                                                    outputSpec,
                                                                    outcomeData
                                                                });
                                                                onCommentFromAlignment({
                                                                    resolvedTarget,
                                                                    finding,
                                                                    category: finding?.category || 'ilo',
                                                                    draft: buildFindingCommentDraft(finding),
                                                                    co,
                                                                    ilo
                                                                });
                                                            } : null}
                                                            isFindingCommented={canCommentFromAlignment ? (finding) => {
                                                                const resolvedTarget = resolveFindingTarget({
                                                                    finding,
                                                                    co,
                                                                    ilo,
                                                                    iloBuilderItems,
                                                                    iloFiles,
                                                                    outputCriteria,
                                                                    outputSpec,
                                                                    outcomeData
                                                                });
                                                                return isTargetFindingCommented({
                                                                    resolvedTarget,
                                                                    category: finding?.category,
                                                                    openComments,
                                                                    co,
                                                                    ilo
                                                                });
                                                            } : null}
                                                        />
                                                    </div>
                                                )}

                                                {iloFiles.length === 0 && iloBuilderItems.length === 0 ? (
                                                    <div className={layout.noFiles}>No assessments for this ILO</div>
                                                ) : (
                                                    <div className={layout.fileCardsList}>
                                                        {iloBuilderItems.length > 0 && (
                                                            <div className={layout.aoDocList} data-co={co.co} data-ilo={ilo.id}>
                                                                {iloBuilderItems.map((item, idx) => {
                                                                    const itemFlags = alignmentFlagMaps.byItemId[String(item.id)] || [];
                                                                    return isOpenEndedItemType(item.itemType)
                                                                        ? renderTaskRow(item, idx + 1, iloBuilderItems, co, ilo, itemFlags)
                                                                        : renderObjectiveRow(item, idx + 1, co, ilo, itemFlags);
                                                                })}
                                                            </div>
                                                        )}

                                                        {iloFiles.map(att => {
                                                            const fileRows = questions.filter(q => q.source !== 'builder' && Number(q.attachmentId) === Number(att.id));
                                                            const filePoints = fileRows.reduce((sum, r) => sum + (Number(r.points) || 0), 0);
                                                            const sizeStr = formatFileSize(att.size);
                                                            const canPreview = canPreviewFile(att.filename || att.filepath);
                                                            const fileFlags = alignmentFlagMaps.byFileId[String(att.id)] || [];

                                                            const isFileActive = activeScope && !activeScope.rowId && !activeScope.assessmentItemId && (
                                                                (activeScope.fileId && Number(activeScope.fileId) === Number(att.id)) ||
                                                                (activeScope.filename && activeScope.filename === att.filename && activeScope.co === co.co && activeScope.ilo === ilo.id)
                                                            );
                                                            const fileCardClass = `${layout.fileCard}${addingComment ? ` ${layout.aoFileSelectable}` : ''}${isFileActive ? ` ${layout.aoFileActiveComment}` : ''}`;

                                                            return (
                                                                <div
                                                                    key={att.id}
                                                                    className={fileCardClass}
                                                                    data-file-id={att.id}
                                                                    data-filename={att.filename}
                                                                    data-co={co.co}
                                                                    data-ilo={ilo.id}
                                                                    onDoubleClick={() => {
                                                                        if (canPreview && !addingComment) {
                                                                            window.open(getNewTabUrl(att, { allowDownload }), '_blank', 'noopener,noreferrer');
                                                                        }
                                                                    }}
                                                                    title={canPreview && !addingComment ? 'Double-click to open in new tab' : undefined}
                                                                    onClick={() => {
                                                                        if (addingComment && onFileClick) {
                                                                            onFileClick(att, co, ilo, fileRows);
                                                                        }
                                                                    }}
                                                                >
                                                                    <div className={layout.fileCardHeader}>
                                                                        <div className={layout.fileCardLeft}>
                                                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4B5563" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                                                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                                                                                <polyline points="14 2 14 8 20 8"/>
                                                                            </svg>
                                                                            <span className={layout.fileName}>{att.filename}</span>
                                                                            {sizeStr && <span className={layout.fileSize}>{sizeStr}</span>}
                                                                            {renderAlignFlags(fileFlags)}
                                                                        </div>
                                                                        <div className={layout.fileCardRight}>
                                                                            <span className={layout.filePointsChip}>{filePoints} pts</span>
                                                                            {canPreview && (
                                                                                <a
                                                                                    href={getNewTabUrl(att, { allowDownload })}
                                                                                    target="_blank"
                                                                                    rel="noopener noreferrer"
                                                                                    title="Open in new tab"
                                                                                    aria-label="Open in new tab"
                                                                                    className={layout.iconBtn}
                                                                                    onClick={e => e.stopPropagation()}
                                                                                >
                                                                                    <ExternalLink size={16} />
                                                                                </a>
                                                                            )}
                                                                            {allowDownload && (
                                                                                <a
                                                                                    href={getTosAttachmentDownloadUrl(att.filepath, { name: att.filename })}
                                                                                    download={att.filename}
                                                                                    target="_blank"
                                                                                    rel="noreferrer"
                                                                                    title="Download original file"
                                                                                    aria-label="Download original file"
                                                                                    className={layout.iconBtn}
                                                                                    onClick={e => e.stopPropagation()}
                                                                                >
                                                                                    <Download size={16} />
                                                                                </a>
                                                                            )}
                                                                        </div>
                                                                    </div>

                                                                    <div className={layout.pointGrid}>
                                                                        <div className={layout.builderGridHeader}>
                                                                            <span>Section / Items</span>
                                                                            <span>Points</span>
                                                                            <span>Bloom&apos;s Level</span>
                                                                        </div>
                                                                        {fileRows.length === 0 ? (
                                                                            <div className={layout.emptyPointRows}>No point rows for this file</div>
                                                                        ) : (
                                                                            fileRows.map(row => {
                                                                                const isRowActive = !!activeScope && activeScope.rowId !== undefined && String(activeScope.rowId) === String(row.id);
                                                                                const rowClass = `${layout.builderGridRow}${addingComment && onRowClick ? ` ${layout.aoRowSelectable}` : ''}${isRowActive ? ` ${layout.aoRowActiveComment}` : ''}`;
                                                                                return (
                                                                                <div
                                                                                    key={row.id}
                                                                                    className={rowClass}
                                                                                    data-item-id={row.id}
                                                                                    data-co={co.co}
                                                                                    data-ilo={ilo.id}
                                                                                    data-cog={row.cognitiveLevel}
                                                                                    onClick={e => {
                                                                                        if (addingComment && onRowClick) {
                                                                                            e.stopPropagation();
                                                                                            onRowClick(att, co, ilo, row);
                                                                                        }
                                                                                    }}
                                                                                >
                                                                                    <span style={{ color: '#1F2937' }}>{row.instruction || row.question || '—'}</span>
                                                                                    <span className={layout.pointColPts} style={{ fontWeight: 600 }}>{row.points || 0}</span>
                                                                                    <span className={layout.pointColBloom}>{row.cognitiveLevel || '—'}</span>
                                                                                </div>
                                                                                );
                                                                            })
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                            )}
                        </div>
                    ))}
                    {renderUnifiedOutputBlock()}
                </div>
            )}
            <AttachmentPreviewModal
                isOpen={!!previewFile}
                file={previewFile}
                allowDownload={allowDownload}
                onClose={() => setPreviewFile(null)}
            />
        </div>
    );
}
