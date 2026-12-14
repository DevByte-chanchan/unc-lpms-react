import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
    Plus, Trash2, Copy, ArrowUp, ArrowDown, Upload, FileText, ExternalLink,
    X, Sliders, AlertCircle, CheckCircle, RefreshCw, Layers, Paperclip
} from 'react-feather';
import { ShimmerProgressBar, AiSuggestionsSkeleton } from './LoadingSkeleton.jsx';
import AutoResizeTextarea from './AutoResizeTextarea.jsx';
import AiAlignmentPanel, { AlignmentStatusPill, GeminiStar } from './AiAlignmentPanel.jsx';
import { getNewTabUrl } from './AttachmentPreviewModal.jsx';
import { suggestOutputRubric } from '../services/api.js';
import { getAllowedCognitiveLevels } from '../utils/assessmentTool.js';
import {
    getRubricPointBandList,
    getScaleLabels,
    normalizeCriteriaLevels,
    resolveScaleHeaders,
    validateOutputAssessment
} from '../utils/localAlignment.js';
import styles from '../styles/AssessmentBuilder.module.sass';
import aiStyles from '../styles/AiAssistant.module.sass';

let _outUid = 0;
const makeOutputUid = () => `out_${++_outUid}_${Math.random().toString(36).slice(2, 6)}`;

const OUTPUT_AI_STORAGE_KEY = 'lpms.tos_ai_output_suggestions.v1';
const OUTPUT_AI_MAX_ENTRIES = 30;
const outputAiAccountId = () => {
    try { return localStorage.getItem('userId') || '0'; } catch { return '0'; }
};
const readOutputAiStore = () => {
    try {
        const parsed = JSON.parse(localStorage.getItem(OUTPUT_AI_STORAGE_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
};
const outputAiCache = {
    get(cacheId) {
        const entry = readOutputAiStore()[`${outputAiAccountId()}|${cacheId}`];
        return entry && entry.result ? entry : null;
    },
    set(cacheId, entry) {
        try {
            const store = readOutputAiStore();
            store[`${outputAiAccountId()}|${cacheId}`] = { ...entry, savedAt: Date.now() };
            const keys = Object.keys(store).sort((a, b) => (store[b].savedAt || 0) - (store[a].savedAt || 0));
            for (const k of keys.slice(OUTPUT_AI_MAX_ENTRIES)) delete store[k];
            localStorage.setItem(OUTPUT_AI_STORAGE_KEY, JSON.stringify(store));
        } catch { /* ignore */ }
    },
    remove(cacheId) {
        try {
            const store = readOutputAiStore();
            delete store[`${outputAiAccountId()}|${cacheId}`];
            localStorage.setItem(OUTPUT_AI_STORAGE_KEY, JSON.stringify(store));
        } catch { /* ignore */ }
    },
};

function formatFileSize(bytes) {
    if (!bytes) return '';
    return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const OutputFileAttach = ({
    attachment,
    readOnly,
    uploading,
    placeholder,
    onUploadFile,
    onRemoveFile,
    alignmentState = null,
    alignmentOpen = false,
    onToggleAlignment,
    onRecheckAlignment
}) => {
    const inputRef = useRef(null);
    const fileExt = attachment?.filename?.includes('.')
        ? attachment.filename.split('.').pop().toUpperCase()
        : '';
    return (
        <div className={`${styles.inlineFileBox} ${attachment ? styles.inlineFileBoxAttached : ''}`}>
            <input
                ref={inputRef}
                type="file"
                accept=".pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.txt"
                style={{ display: 'none' }}
                onChange={e => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f && onUploadFile) onUploadFile(f);
                }}
            />
            {attachment ? (
                <>
                    <div className={styles.inlineFileAttached}>
                        <div className={styles.inlineFileIconBadge}>
                            <FileText size={16} />
                        </div>
                        <div className={styles.inlineFileMeta}>
                            <span className={styles.inlineFileName} title={attachment.filename}>{attachment.filename}</span>
                            <span className={styles.inlineFileSubMeta}>
                                {fileExt && <span className={styles.inlineFileExtTag}>{fileExt}</span>}
                                {attachment.size > 0 && (
                                    <span className={styles.inlineFileSize}>{formatFileSize(attachment.size)}</span>
                                )}
                            </span>
                        </div>
                        <div className={styles.inlineFileActions}>
                            {onRecheckAlignment && (
                                <AlignmentStatusPill
                                    compact
                                    state={alignmentState}
                                    idleLabel="Scan file"
                                    onClick={() => {
                                        if (alignmentState?.result || alignmentState?.error) {
                                            if (onToggleAlignment) onToggleAlignment(attachment.id);
                                        } else {
                                            onRecheckAlignment(attachment);
                                        }
                                    }}
                                />
                            )}
                            <a
                                href={getNewTabUrl(attachment, { allowDownload: false })}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.inlineFileLink}
                            >
                                <ExternalLink size={12} /> Open
                            </a>
                            {!readOnly && (
                                <>
                                    <button
                                        type="button"
                                        className={styles.inlineFileLink}
                                        disabled={uploading}
                                        onClick={() => inputRef.current?.click()}
                                    >
                                        Replace
                                    </button>
                                    <button
                                        type="button"
                                        className={`${styles.inlineFileLink} ${styles.inlineFileDanger}`}
                                        disabled={uploading}
                                        onClick={onRemoveFile}
                                        title="Remove attached file"
                                    >
                                        <X size={12} />
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                    {alignmentOpen && (alignmentState?.loading || alignmentState?.result || alignmentState?.error) && (
                        <div style={{ marginTop: 8 }}>
                            <AiAlignmentPanel
                                embedded
                                title={attachment.filename}
                                result={alignmentState?.result || null}
                                loading={Boolean(alignmentState?.loading)}
                                error={alignmentState?.error || ''}
                                onRecheck={onRecheckAlignment ? () => onRecheckAlignment(attachment) : undefined}
                                onClose={onToggleAlignment ? () => onToggleAlignment(attachment.id) : undefined}
                            />
                        </div>
                    )}
                </>
            ) : (
                <div className={styles.inlineFileEmpty}>
                    <span className={styles.inlineFileHint}>{placeholder}</span>
                    {!readOnly && (
                        <button
                            type="button"
                            className={styles.inlineUploadBtn}
                            disabled={uploading}
                            onClick={() => inputRef.current?.click()}
                        >
                            {uploading
                                ? <ShimmerProgressBar inline width={22} label="Uploading file…" />
                                : <Upload size={13} />} {uploading ? 'Uploading…' : 'Attach file'}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

export default function OutputAssessmentBuilder({
    outcomeData = [],
    outputIlos = [],
    outputSpec = {},
    onChangeOutputSpec,
    criteriaItems = [],
    attachmentsById = {},
    pcOfferingId = null,
    courseCode = '',
    courseName = '',
    examType = 'Finals',
    readOnly = false,
    onAddCriteria,
    onReplaceCriteria,
    onUpdateCriterion,
    onDeleteCriterion,
    onUploadOutputFile,
    onRemoveOutputFile,
    fileAlignmentById = {},
    fileAlignmentOpenById = {},
    onToggleFileAlignment,
    onRecheckFileAlignment,
    alignmentByIlo = {},
    alignmentOpenByIlo = {},
    outputContentHashByIloKey = {},
    onToggleIloAlignment,
    onRunIloAlignment,
    highlightedSectionId = null
}) {
    const hasExistingScale = outputSpec?.scaleEnabled === false
        ? false
        : (outputSpec?.scaleEnabled === true || criteriaItems.some(c => Array.isArray(c.details?.levels) && c.details.levels.some(lv => String(lv?.desc || '').trim())));
    const [showScale, setShowScale] = useState(hasExistingScale);
    const [uploadingRole, setUploadingRole] = useState('');
    const rubricFileInputRef = useRef(null);

    useEffect(() => {
        if (outputSpec?.scaleEnabled === true) setShowScale(true);
        else if (outputSpec?.scaleEnabled === false) setShowScale(false);
        else if (criteriaItems.some(c => Array.isArray(c.details?.levels) && c.details.levels.some(lv => String(lv?.desc || '').trim()))) {
            setShowScale(true);
        }
    }, [outputSpec?.scaleEnabled, criteriaItems.length]);

    // AI Suggest modal state
    const [showAiModal, setShowAiModal] = useState(false);
    const [aiScope, setAiScope] = useState('both'); // 'both' | 'guide_only' | 'rubric_only'
    const [aiHint, setAiHint] = useState('');
    const [aiFocus, setAiFocus] = useState('');
    const [aiIncludeScale, setAiIncludeScale] = useState(false);
    const [aiScale, setAiScale] = useState(Number(outputSpec?.scaleLevels) || 3);
    const [aiSelectedIloKeys, setAiSelectedIloKeys] = useState(() => new Set());
    const [aiSelectedCritIdx, setAiSelectedCritIdx] = useState(() => new Set());
    const [aiApplyGuide, setAiApplyGuide] = useState(true);
    const [aiConfigCollapsed, setAiConfigCollapsed] = useState(false);
    const [aiLoading, setAiLoading] = useState(false);
    const [aiError, setAiError] = useState('');
    const [aiResult, setAiResult] = useState(null);

    useEffect(() => {
        if (!showAiModal || aiLoading) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setShowAiModal(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [showAiModal, aiLoading]);

    const spec = outputSpec && typeof outputSpec === 'object' ? outputSpec : {};
    const instructionMode = spec.instructionMode === 'file' ? 'file' : 'text';
    const scaleCount = [3, 4, 5].includes(Number(spec.scaleLevels)) ? Number(spec.scaleLevels) : 3;
    const defaultHeaders = getScaleLabels(scaleCount);
    const scaleHeaders = resolveScaleHeaders(
        criteriaItems.map(c => c.details || {}),
        scaleCount,
        spec.scaleHeaderLabels
    );

    const iloByDbId = useMemo(() => {
        const m = new Map();
        (outputIlos || []).forEach(i => m.set(Number(i.iloDbId), i));
        return m;
    }, [outputIlos]);

    const validation = useMemo(() => validateOutputAssessment({
        outputSpec: spec,
        criteria: criteriaItems,
        outputIlos,
        attachmentsById
    }), [spec, criteriaItems, outputIlos, attachmentsById]);

    const updateSpec = (patch) => {
        if (readOnly || !onChangeOutputSpec) return;
        onChangeOutputSpec({ ...spec, ...patch });
    };

    const handleUpload = async (file, role) => {
        if (readOnly || !onUploadOutputFile || !file) return;
        setUploadingRole(role);
        try {
            const att = await onUploadOutputFile(file, role);
            if (att?.id) {
                if (role === 'output_instructions') updateSpec({ instructionAttachmentId: att.id });
                if (role === 'output_rubric') {
                    updateSpec({ rubricAttachmentId: att.id });
                }
            }
        } finally {
            setUploadingRole('');
        }
    };

    const handleRemoveFile = async (role) => {
        if (readOnly) return;
        const attId = role === 'output_instructions' ? spec.instructionAttachmentId : spec.rubricAttachmentId;
        if (role === 'output_instructions') updateSpec({ instructionAttachmentId: null });
        if (role === 'output_rubric') {
            updateSpec({ rubricAttachmentId: null });
        }
        if (attId && onRemoveOutputFile) {
            await onRemoveOutputFile(attId);
        }
    };

    const handleAddCriterionForIlo = (targetIlo = null) => {
        if (readOnly || !onAddCriteria || !outputIlos.length) return;
        const pick = targetIlo || outputIlos.find(i => {
            const st = validation.iloStatusById[Number(i.iloDbId)];
            return !st || st.allocated < st.target;
        }) || outputIlos[0];

        const st = validation.iloStatusById[Number(pick.iloDbId)];
        const remaining = st ? Math.max(1, st.target - st.allocated) : Math.max(1, Number(pick.items) || 5);
        const allowed = getAllowedCognitiveLevels(pick);
        const defaultLvl = allowed[allowed.length - 1] || allowed[0] || 'Applying';

        onAddCriteria([{
            id: makeOutputUid(),
            co: pick.co,
            ilo: pick.id,
            iloId: pick.iloDbId,
            attachmentId: null,
            source: 'builder',
            modeBucket: 'output',
            itemType: 'output_criterion',
            instruction: '',
            question: '',
            points: String(remaining),
            cognitiveLevel: defaultLvl,
            span: 1,
            details: {
                criterionName: '',
                description: '',
                levels: showScale ? normalizeCriteriaLevels([], scaleCount, scaleHeaders) : []
            }
        }]);
    };

    const handleCriterionIloChange = (crit, nextDbIloId) => {
        const nextIlo = iloByDbId.get(Number(nextDbIloId));
        if (!nextIlo) return;
        const allowed = getAllowedCognitiveLevels(nextIlo);
        const nextCog = allowed.includes(crit.cognitiveLevel)
            ? crit.cognitiveLevel
            : (allowed[allowed.length - 1] || allowed[0] || '');
        onUpdateCriterion(crit.id, {
            co: nextIlo.co,
            ilo: nextIlo.id,
            iloId: nextIlo.iloDbId,
            cognitiveLevel: nextCog
        });
    };

    const handleScaleChange = (nextScale) => {
        if (readOnly || nextScale === scaleCount) return;
        const nextHeaders = getScaleLabels(nextScale);
        updateSpec({ scaleLevels: nextScale, scaleHeaderLabels: nextHeaders });
        criteriaItems.forEach(c => {
            const d = c.details || {};
            onUpdateCriterion(c.id, {
                details: {
                    ...d,
                    levels: normalizeCriteriaLevels(d.levels, nextScale, nextHeaders)
                }
            });
        });
    };

    const handleScaleHeaderRename = (headerIdx, nextLabel) => {
        if (readOnly) return;
        const nextHeaders = scaleHeaders.map((lbl, i) => (i === headerIdx ? nextLabel : lbl));
        updateSpec({ scaleHeaderLabels: nextHeaders });
        if (onReplaceCriteria && criteriaItems.length > 0) {
            const updatedCriteria = criteriaItems.map(c => {
                const d = c.details || {};
                const lvls = normalizeCriteriaLevels(d.levels, scaleCount, scaleHeaders);
                const nextLvls = lvls.map((lv, i) => (i === headerIdx ? { ...lv, label: nextLabel } : lv));
                return { ...c, details: { ...d, levels: nextLvls } };
            });
            onReplaceCriteria(updatedCriteria);
        }
    };

    const handleReorderInList = (scopedList, localIdx, delta) => {
        if (readOnly || !onReplaceCriteria) return;
        const swapLocal = localIdx + delta;
        if (swapLocal < 0 || swapLocal >= scopedList.length) return;
        const aId = scopedList[localIdx].id;
        const bId = scopedList[swapLocal].id;
        const globalA = criteriaItems.findIndex(c => c.id === aId);
        const globalB = criteriaItems.findIndex(c => c.id === bId);
        if (globalA === -1 || globalB === -1) return;
        const next = [...criteriaItems];
        [next[globalA], next[globalB]] = [next[globalB], next[globalA]];
        onReplaceCriteria(next);
    };

    const handleDuplicateById = (critId) => {
        if (readOnly || !onReplaceCriteria) return;
        const globalIdx = criteriaItems.findIndex(c => c.id === critId);
        if (globalIdx === -1) return;
        const cloned = JSON.parse(JSON.stringify(criteriaItems[globalIdx]));
        cloned.id = makeOutputUid();
        const next = [...criteriaItems];
        next.splice(globalIdx + 1, 0, cloned);
        onReplaceCriteria(next);
    };

    const handleGenerateAiRubric = async () => {
        const chosenIlos = aiScope === 'guide_only'
            ? outputIlos
            : outputIlos.filter(ilo => aiSelectedIloKeys.has(`${ilo.co}|${ilo.id}`));
        if (chosenIlos.length === 0) {
            setAiError('Select at least one learning outcome to generate rubric criteria for.');
            return;
        }
        setAiLoading(true);
        setAiError('');
        try {
            const coDescByCo = {};
            const topicsByCo = {};
            (outcomeData || []).forEach(co => {
                coDescByCo[co.co] = co.description || '';
                topicsByCo[co.co] = (co.topics || []).map(t => (typeof t === 'string' ? t : t?.title || '')).filter(Boolean);
            });
            const coveredPayload = chosenIlos.map(ilo => {
                const st = validation.iloStatusById[Number(ilo.iloDbId)];
                const iloTarget = Number(ilo.items) || 0;
                const remaining = st ? Math.max(0, iloTarget - (st.allocated || 0)) : iloTarget;
                return {
                    co: ilo.co,
                    coDescription: coDescByCo[ilo.co] || '',
                    ilo: ilo.id,
                    iloId: ilo.iloDbId,
                    iloDescription: ilo.description || '',
                    topics: topicsByCo[ilo.co] || [],
                    allowedCognitiveLevels: getAllowedCognitiveLevels(ilo),
                    targetPoints: remaining > 0 ? remaining : iloTarget
                };
            });

            const data = await suggestOutputRubric({
                pcOfferingId,
                courseCode,
                courseName,
                examPeriod: examType,
                outputType: aiHint.trim() || spec.title || 'Final Project / Performance Output',
                generateScope: aiScope,
                includeScale: aiScope !== 'guide_only' && aiIncludeScale,
                scaleLevels: aiScale,
                focusNote: aiFocus.trim(),
                coveredIlos: coveredPayload
            });
            setAiResult(data);
            setAiConfigCollapsed(true);
            setAiApplyGuide((data?.generateScope || aiScope) !== 'rubric_only');
            const critCount = Array.isArray(data?.criteria) ? data.criteria.length : 0;
            setAiSelectedCritIdx(new Set(Array.from({ length: critCount }, (_, i) => i)));
            const cacheId = `${pcOfferingId || courseCode || ''}|${examType || 'Finals'}`;
            outputAiCache.set(cacheId, {
                result: data,
                settings: {
                    aiScope,
                    aiHint,
                    aiFocus,
                    aiIncludeScale,
                    aiScale,
                    selectedIloKeys: [...aiSelectedIloKeys]
                }
            });
        } catch (err) {
            setAiError(err.message || 'Could not generate suggestions right now.');
        } finally {
            setAiLoading(false);
        }
    };

    const handleApplyAiResult = () => {
        if (!aiResult || readOnly) return;
        const resScale = [3, 4, 5].includes(Number(aiResult.scaleLevels)) ? Number(aiResult.scaleLevels) : aiScale;
        const headers = getScaleLabels(resScale);
        const appliedScope = aiResult.generateScope || aiScope;

        const wantGuide = (appliedScope === 'both' || appliedScope === 'guide_only') && aiApplyGuide;
        const selectedCriteria = (appliedScope === 'both' || appliedScope === 'rubric_only') && Array.isArray(aiResult.criteria)
            ? aiResult.criteria.filter((_, idx) => aiSelectedCritIdx.has(idx))
            : [];

        if (!wantGuide && selectedCriteria.length === 0) return;

        const hasSelectedScale = selectedCriteria.some(c => Array.isArray(c.levels) && c.levels.length > 0);
        if (wantGuide) {
            updateSpec({
                title: aiResult.title || spec.title || '',
                instructionMode: 'text',
                instructions: aiResult.instructions || spec.instructions || '',
                scaleLevels: resScale,
                scaleHeaderLabels: headers,
                ...(hasSelectedScale ? { scaleEnabled: true } : {})
            });
        } else if (hasSelectedScale) {
            updateSpec({
                scaleLevels: resScale,
                scaleHeaderLabels: headers,
                scaleEnabled: true
            });
        }

        if (selectedCriteria.length > 0) {
            const hasLvls = selectedCriteria.some(c => Array.isArray(c.levels) && c.levels.length > 0);
            if (hasLvls) setShowScale(true);
            const built = selectedCriteria.reduce((acc, c) => {
                const matchedIlo = outputIlos.find(i =>
                    (c.iloId && Number(i.iloDbId) === Number(c.iloId)) ||
                    (i.co === c.co && i.id === c.ilo)
                );
                // Guard against cached criteria targeting an ILO that was switched back to Written in Mixed Finals
                if (!matchedIlo && (c.iloId || (c.co && c.ilo))) return acc;
                const targetIlo = matchedIlo || outputIlos[0];
                if (!targetIlo) return acc;
                const allowed = getAllowedCognitiveLevels(targetIlo);
                const safeCog = allowed.includes(c.cognitiveLevel) ? c.cognitiveLevel : (allowed[allowed.length - 1] || 'Applying');
                const name = String(c.name || '').trim();
                acc.push({
                    id: makeOutputUid(),
                    co: targetIlo?.co || c.co,
                    ilo: targetIlo?.id || c.ilo,
                    iloId: targetIlo?.iloDbId || c.iloId,
                    attachmentId: null,
                    source: 'builder',
                    modeBucket: 'output',
                    itemType: 'output_criterion',
                    instruction: name,
                    question: name,
                    points: String(Math.max(1, Number(c.points) || 1)),
                    cognitiveLevel: safeCog,
                    span: 1,
                    details: {
                        criterionName: name,
                        description: String(c.description || '').trim(),
                        levels: hasLvls ? normalizeCriteriaLevels(c.levels || [], resScale, headers) : [],
                        isAiSuggested: true
                    }
                });
                return acc;
            }, []);
            // Append into each CO · ILO container — never override existing rubric criteria
            if (built.length > 0) {
                if (onAddCriteria) onAddCriteria(built);
                else if (onReplaceCriteria) onReplaceCriteria([...criteriaItems, ...built]);
            }
        }
        const cacheId = `${pcOfferingId || courseCode || ''}|${examType || 'Finals'}`;
        outputAiCache.remove(cacheId);
        setAiResult(null);
        setAiSelectedCritIdx(new Set());
        setAiConfigCollapsed(false);
        setShowAiModal(false);
    };

    const instAtt = spec.instructionAttachmentId ? attachmentsById[Number(spec.instructionAttachmentId)] : null;
    const rubricAtt = spec.rubricAttachmentId ? attachmentsById[Number(spec.rubricAttachmentId)] : null;
    const totalAllocated = validation.totalAllocated;
    const totalTarget = validation.totalTarget;
    const totalOver = totalAllocated > totalTarget;
    const totalOk = totalAllocated === totalTarget && validation.valid;

    const openAiModal = (defaultScope = 'both') => {
        const cacheId = `${pcOfferingId || courseCode || ''}|${examType || 'Finals'}`;
        const cached = outputAiCache.get(cacheId);
        const allIloKeys = (outputIlos || []).map(i => `${i.co}|${i.id}`);
        const validIloSet = new Set(allIloKeys);
        setAiError('');
        if (cached?.result) {
            const s = cached.settings || {};
            const restoredScope = s.aiScope || cached.result.generateScope || defaultScope;
            const restoredIloKeys = Array.isArray(s.selectedIloKeys)
                ? s.selectedIloKeys.filter(k => validIloSet.has(k))
                : [];
            setAiScope(restoredScope);
            setAiHint(s.aiHint || '');
            setAiFocus(s.aiFocus || '');
            setAiIncludeScale(Boolean(s.aiIncludeScale));
            if ([3, 4, 5].includes(Number(s.aiScale))) setAiScale(Number(s.aiScale));
            setAiSelectedIloKeys(new Set(restoredIloKeys.length > 0 ? restoredIloKeys : allIloKeys));
            setAiResult(cached.result);
            setAiApplyGuide((cached.result.generateScope || restoredScope) !== 'rubric_only');
            const critCount = Array.isArray(cached.result.criteria) ? cached.result.criteria.length : 0;
            setAiSelectedCritIdx(new Set(Array.from({ length: critCount }, (_, i) => i)));
            setAiConfigCollapsed(true);
        } else {
            setAiScope(defaultScope);
            setAiResult(null);
            setAiApplyGuide(defaultScope !== 'rubric_only');
            setAiSelectedCritIdx(new Set());
            setAiSelectedIloKeys(new Set(allIloKeys));
            setAiConfigCollapsed(false);
        }
        setShowAiModal(true);
    };

    const completedIloCount = outputIlos.filter(i => validation.iloStatusById[Number(i.iloDbId)]?.ok).length;

    // Build global criterion numbering across the unified rubric so every criterion has a clear rubric number
    const globalNumberByCritId = useMemo(() => {
        const map = new Map();
        let seq = 0;
        (outputIlos || []).forEach(ilo => {
            const iloDbId = Number(ilo.iloDbId);
            const list = criteriaItems.filter(c =>
                (iloDbId && Number(c.iloId) === iloDbId) ||
                (c.co === ilo.co && c.ilo === ilo.id)
            );
            list.forEach(c => {
                seq += 1;
                map.set(c.id, seq);
            });
        });
        return map;
    }, [outputIlos, criteriaItems]);

    return (
        <div className={styles.builderWrap} style={{ gap: 18 }}>
            {/* Section 1: Performance / Output Guide (Unified on the same page) */}
            <div
                id="output-guide-section"
                data-output-section="instructions"
                className={styles.itemCard}
                style={{
                    padding: 0,
                    scrollMarginTop: 12,
                    ...(highlightedSectionId === 'output_guide'
                        ? { borderColor: '#19282C', boxShadow: '0 0 0 2px rgba(25, 40, 44, 0.12)' }
                        : {})
                }}
            >
                <div className={styles.itemCardHeader} style={{ padding: '12px 16px', background: '#F9FAFB' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Layers size={15} color="#19282C" />
                        <span style={{ fontSize: 13.5, fontWeight: 700, color: '#111827' }}>
                            Performance / Output Guide
                        </span>
                        <span
                            style={{
                                fontSize: 11.5,
                                fontWeight: 600,
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: validation.guideValid ? '#F0FDF4' : '#FFFBEB',
                                color: validation.guideValid ? '#15803D' : '#B45309',
                                border: `1px solid ${validation.guideValid ? '#BBF7D0' : '#FDE68A'}`
                            }}
                        >
                            {validation.guideValid ? 'Ready' : 'Setup needed'}
                        </span>
                    </div>
                    {!readOnly && (
                        <button
                            type="button"
                            className={aiStyles.aiBtn}
                            onClick={() => openAiModal('both')}
                        >
                            <span className={aiStyles.geminiSparkleIcon}><GeminiStar size={13} /></span>
                            Suggest with AI
                        </button>
                    )}
                </div>

                <div className={styles.itemCardBody} style={{ padding: '14px 16px', gap: 14 }}>
                    <div className={styles.taskSubBlock}>
                        <div className={styles.subBlockHeader}>
                            <span className={styles.subBlockLabel}>Output Title</span>
                        </div>
                        <AutoResizeTextarea
                            rows={1}
                            className={styles.titleInput}
                            readOnly={readOnly}
                            value={spec.title || ''}
                            placeholder="e.g., Final System Prototype & Defense, Research Paper, Capstone Presentation…"
                            onChange={e => updateSpec({ title: e.target.value })}
                        />
                    </div>

                    <div className={styles.taskSubBlock}>
                        <div className={styles.subBlockHeader}>
                            <span className={styles.subBlockLabel}>Instructions</span>
                            {!readOnly && (
                                <div className={styles.miniSeg} role="group" aria-label="Instruction input mode">
                                    <button
                                        type="button"
                                        className={`${styles.miniSegBtn} ${instructionMode === 'text' ? styles.miniSegBtnActive : ''}`}
                                        onClick={() => updateSpec({ instructionMode: 'text' })}
                                    >
                                        Write here
                                    </button>
                                    <button
                                        type="button"
                                        className={`${styles.miniSegBtn} ${instructionMode === 'file' ? styles.miniSegBtnActive : ''}`}
                                        onClick={() => updateSpec({ instructionMode: 'file' })}
                                    >
                                        Attach file
                                    </button>
                                </div>
                            )}
                        </div>
                        {instructionMode === 'file' ? (
                            <>
                                <OutputFileAttach
                                    attachment={instAtt}
                                    readOnly={readOnly}
                                    uploading={uploadingRole === 'output_instructions'}
                                    placeholder="Attach project guide, brief PDF, or instruction sheet"
                                    onUploadFile={f => handleUpload(f, 'output_instructions')}
                                    onRemoveFile={() => handleRemoveFile('output_instructions')}
                                    alignmentState={instAtt ? fileAlignmentById[instAtt.id] : null}
                                    alignmentOpen={Boolean(instAtt && fileAlignmentOpenById[instAtt.id])}
                                    onToggleAlignment={onToggleFileAlignment}
                                    onRecheckAlignment={onRecheckFileAlignment}
                                />
                                <AutoResizeTextarea
                                    className={styles.textarea}
                                    rows={1}
                                    readOnly={readOnly}
                                    value={spec.instructions || ''}
                                    placeholder="Short reminder or submission note for students…"
                                    onChange={e => updateSpec({ instructions: e.target.value })}
                                />
                            </>
                        ) : (
                            <AutoResizeTextarea
                                className={styles.textarea}
                                rows={3}
                                readOnly={readOnly}
                                value={spec.instructions || ''}
                                placeholder="Describe what students need to create, present, or submit, along with key expectations…"
                                onChange={e => updateSpec({ instructions: e.target.value })}
                            />
                        )}
                    </div>

                    <div className={styles.taskSubBlock}>
                        <div className={styles.subBlockHeader}>
                            <span className={styles.subBlockLabel}>Reference Rubric File (Optional)</span>
                            {!readOnly && !rubricAtt && (
                                <>
                                    <input
                                        ref={rubricFileInputRef}
                                        type="file"
                                        accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                                        style={{ display: 'none' }}
                                        onChange={e => {
                                            const f = e.target.files?.[0];
                                            if (f) handleUpload(f, 'output_rubric');
                                            e.target.value = '';
                                        }}
                                    />
                                    <button
                                        type="button"
                                        className={styles.quietLinkBtn}
                                        disabled={uploadingRole === 'output_rubric'}
                                        onClick={() => rubricFileInputRef.current?.click()}
                                    >
                                        {uploadingRole === 'output_rubric'
                                            ? <ShimmerProgressBar inline width={20} label="Uploading rubric file…" />
                                            : <Paperclip size={12} />} {uploadingRole === 'output_rubric' ? 'Uploading…' : 'Attach file'}
                                    </button>
                                </>
                            )}
                        </div>
                        {rubricAtt && (
                            <OutputFileAttach
                                attachment={rubricAtt}
                                readOnly={readOnly}
                                uploading={uploadingRole === 'output_rubric'}
                                placeholder="Attach an optional rubric PDF, DOCX, or spreadsheet"
                                onUploadFile={f => handleUpload(f, 'output_rubric')}
                                onRemoveFile={() => handleRemoveFile('output_rubric')}
                                alignmentState={rubricAtt ? fileAlignmentById[rubricAtt.id] : null}
                                alignmentOpen={Boolean(rubricAtt && fileAlignmentOpenById[rubricAtt.id])}
                                onToggleAlignment={onToggleFileAlignment}
                                onRecheckAlignment={onRecheckFileAlignment}
                            />
                        )}
                    </div>
                </div>
            </div>

            {/* Section 2: Unified Scoring Rubric (All Output ILOs on ONE page) */}
            <div
                id="output-rubric-section"
                data-output-section="rubric"
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    scrollMarginTop: 12,
                    borderRadius: 10
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <h4 className={styles.sectionTitle} style={{ margin: 0 }}>Scoring Rubric</h4>
                        <span className={styles.sectionCount}>{criteriaItems.length}</span>
                        <span
                            style={{
                                fontSize: 12,
                                fontWeight: 600,
                                padding: '2px 9px',
                                borderRadius: 999,
                                fontVariantNumeric: 'tabular-nums',
                                background: totalOver ? '#FEF2F2' : totalOk ? '#F0FDF4' : '#F3F4F6',
                                color: totalOver ? '#B91C1C' : totalOk ? '#15803D' : '#374151',
                                border: `1px solid ${totalOver ? '#FECACA' : totalOk ? '#BBF7D0' : '#E5E7EB'}`
                            }}
                        >
                            {totalAllocated} / {totalTarget} pts
                        </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        {showScale && !readOnly && (
                            <div className={styles.scalePicker} role="group" aria-label="Shared performance scale levels">
                                <span className={styles.scalePickerLabel}>Shared scale:</span>
                                {[3, 4, 5].map(n => (
                                    <button
                                        key={n}
                                        type="button"
                                        className={`${styles.scaleBtn} ${scaleCount === n ? styles.scaleBtnActive : ''}`}
                                        onClick={() => handleScaleChange(n)}
                                    >
                                        {n}
                                    </button>
                                ))}
                                <span className={styles.scalePickerLabel}>levels</span>
                            </div>
                        )}
                        {!readOnly && (() => {
                            const hasScaleDescriptors = criteriaItems.some(c =>
                                Array.isArray(c.details?.levels) && c.details.levels.some(lv => String(lv?.desc || '').trim())
                            );
                            return (
                                <button
                                    type="button"
                                    className={styles.quietLinkBtn}
                                    onClick={() => {
                                        const nextShow = !showScale;
                                        setShowScale(nextShow);
                                        updateSpec({ scaleEnabled: nextShow });
                                    }}
                                    title="Applies across all rubric criteria below"
                                >
                                    <Sliders size={12} /> {showScale
                                        ? 'Hide performance scale'
                                        : (hasScaleDescriptors ? `Show performance scale (${scaleCount} levels)` : `Add performance scale (${scaleCount} levels · optional)`)}
                                </button>
                            );
                        })()}
                    </div>
                </div>

                {showScale && !readOnly && (
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 8,
                            padding: '8px 12px',
                            borderRadius: 8,
                            background: '#F8FAFC',
                            border: '1px solid #E5E7EB'
                        }}
                    >
                        <span style={{ fontSize: 11.5, fontWeight: 600, color: '#64748B', whiteSpace: 'nowrap' }}>
                            Scale level names:
                        </span>
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: `repeat(${scaleHeaders.length}, minmax(100px, 1fr))`,
                                gap: 6,
                                flex: '1 1 280px'
                            }}
                        >
                            {scaleHeaders.map((h, hi) => (
                                <input
                                    key={hi}
                                    type="text"
                                    className={styles.matrixHeaderInput}
                                    style={{
                                        background: '#FFFFFF',
                                        border: '1px solid #D1D5DB',
                                        borderRadius: 6,
                                        padding: '4px 8px',
                                        fontSize: 12
                                    }}
                                    value={h}
                                    placeholder={defaultHeaders[hi] || `Level ${hi + 1}`}
                                    aria-label={`Shared level ${hi + 1} label`}
                                    onChange={e => handleScaleHeaderRename(hi, e.target.value)}
                                />
                            ))}
                        </div>
                    </div>
                )}

                {/* Outcome Rubric Groups — all Output ILOs editable on this single page */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {(outputIlos || []).map(ilo => {
                        const iloDbId = Number(ilo.iloDbId);
                        const iloKey = `${ilo.co}|${ilo.id}`;
                        const sectionDomId = `output-ilo-${ilo.co}-${ilo.id}`;
                        const sectionNavId = `o|${ilo.co}|${ilo.id}`;
                        const scopedCriteria = criteriaItems.filter(c =>
                            (iloDbId && Number(c.iloId) === iloDbId) ||
                            (c.co === ilo.co && c.ilo === ilo.id)
                        );
                        const st = validation.iloStatusById[iloDbId] || { target: Number(ilo.items) || 0, allocated: 0, count: 0, ok: false };
                        const iloAllocated = st.allocated;
                        const iloTarget = st.target;
                        const iloOver = iloAllocated > iloTarget;
                        const iloExact = iloAllocated === iloTarget && scopedCriteria.length > 0 && Boolean(st.ok);
                        const allowed = getAllowedCognitiveLevels(ilo);
                        const primaryBloom = ilo.bloomLevel || allowed[allowed.length - 1] || '';

                        const iloAiState = alignmentByIlo[iloKey] || null;
                        const iloAiOutdated = Boolean(
                            iloAiState?.result &&
                            iloAiState.contentHash &&
                            outputContentHashByIloKey[iloKey] &&
                            iloAiState.contentHash !== outputContentHashByIloKey[iloKey]
                        );
                        const iloAiOpen = Boolean(alignmentOpenByIlo[iloKey]);
                        const isHighlighted = highlightedSectionId === sectionNavId;

                        return (
                            <div
                                key={sectionNavId}
                                id={sectionDomId}
                                data-ilo-header={iloKey}
                                style={{
                                    background: '#FFFFFF',
                                    border: `1px solid ${isHighlighted ? '#19282C' : iloOver ? '#FECACA' : iloExact ? '#BBF7D0' : '#E5E7EB'}`,
                                    borderRadius: 10,
                                    overflow: 'hidden',
                                    scrollMarginTop: 12,
                                    boxShadow: isHighlighted ? '0 0 0 2px rgba(25, 40, 44, 0.12)' : 'none',
                                    transition: 'border-color 0.15s, box-shadow 0.15s'
                                }}
                            >
                                {/* Compact ILO Outcome Bar */}
                                <div
                                    style={{
                                        padding: '11px 14px',
                                        background: '#F9FAFB',
                                        borderBottom: '1px solid #E5E7EB',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 6
                                    }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                            {iloExact
                                                ? <CheckCircle size={14} color="#15803D" />
                                                : <AlertCircle size={14} color={iloOver ? '#B91C1C' : '#D97706'} />}
                                            <span style={{ fontSize: 13.5, fontWeight: 700, color: '#111827' }}>
                                                {ilo.co} · {ilo.id}
                                            </span>
                                            {primaryBloom && (
                                                <span style={{ fontSize: 11, fontWeight: 600, color: '#4338CA', background: '#EEF2FF', padding: '1px 8px', borderRadius: 999 }}>
                                                    {primaryBloom}
                                                </span>
                                            )}
                                            <span
                                                style={{
                                                    fontSize: 11.5,
                                                    fontWeight: 700,
                                                    padding: '2px 8px',
                                                    borderRadius: 999,
                                                    fontVariantNumeric: 'tabular-nums',
                                                    background: iloOver ? '#FEF2F2' : iloExact ? '#F0FDF4' : '#FFFFFF',
                                                    color: iloOver ? '#B91C1C' : iloExact ? '#15803D' : '#374151',
                                                    border: `1px solid ${iloOver ? '#FECACA' : iloExact ? '#BBF7D0' : '#E5E7EB'}`
                                                }}
                                            >
                                                {iloAllocated} / {iloTarget} pts
                                            </span>
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                            {onRunIloAlignment && scopedCriteria.length > 0 && (
                                                <AlignmentStatusPill
                                                    compact
                                                    state={iloAiState}
                                                    isOutdated={iloAiOutdated}
                                                    idleLabel="Check Alignment"
                                                    onClick={() => {
                                                        if (iloAiOutdated) {
                                                            onRunIloAlignment(ilo, true);
                                                        } else if (iloAiState?.result || iloAiState?.error) {
                                                            if (onToggleIloAlignment) onToggleIloAlignment(iloKey);
                                                        } else {
                                                            onRunIloAlignment(ilo, false);
                                                        }
                                                    }}
                                                />
                                            )}
                                            {!readOnly && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleAddCriterionForIlo(ilo)}
                                                    style={{
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: 4,
                                                        padding: '4px 10px',
                                                        borderRadius: 6,
                                                        border: '1px solid #D1D5DB',
                                                        background: '#FFFFFF',
                                                        color: '#19282C',
                                                        fontSize: 12,
                                                        fontWeight: 600,
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    <Plus size={13} /> Add Criterion
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {ilo.description && (
                                        <div style={{ fontSize: 12.5, color: '#4B5563', lineHeight: 1.4 }}>
                                            {ilo.description}
                                        </div>
                                    )}

                                    {iloAiOpen && (iloAiState?.loading || iloAiState?.result || iloAiState?.error) && (
                                        <div style={{ marginTop: 4 }}>
                                            <AiAlignmentPanel
                                                embedded
                                                title={`${ilo.co} · ${ilo.id} Alignment`}
                                                result={iloAiState?.result || null}
                                                loading={Boolean(iloAiState?.loading)}
                                                error={iloAiState?.error || ''}
                                                isOutdated={iloAiOutdated}
                                                onRecheck={onRunIloAlignment ? () => onRunIloAlignment(ilo, true) : undefined}
                                                onClose={onToggleIloAlignment ? () => onToggleIloAlignment(iloKey) : undefined}
                                            />
                                        </div>
                                    )}
                                </div>

                                {/* Criteria List Inside This Outcome Group */}
                                <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                                    {scopedCriteria.length === 0 ? (
                                        <div
                                            style={{
                                                padding: '8px 10px',
                                                borderRadius: 7,
                                                border: '1px dashed #D1D5DB',
                                                background: '#FAFAFA',
                                                fontSize: 12.5,
                                                color: '#6B7280'
                                            }}
                                        >
                                            No rubric criterion yet.
                                        </div>
                                    ) : (
                                        scopedCriteria.map((crit, idx) => {
                                            const d = crit.details || {};
                                            const critNum = globalNumberByCritId.get(crit.id) || (idx + 1);
                                            const issues = validation.criterionIssuesById[crit.id] || [];
                                            const lvls = normalizeCriteriaLevels(d.levels, scaleCount, scaleHeaders);
                                            const bandList = getRubricPointBandList(crit.points, scaleCount);

                                            return (
                                                <div
                                                    key={crit._clientKey || crit.id}
                                                    data-item-id={crit.id}
                                                    data-co={crit.co}
                                                    data-ilo={crit.ilo}
                                                    data-cog={crit.cognitiveLevel}
                                                    className={`${styles.itemCard} ${d.isAiSuggested ? styles.aiSuggestedItemCard : ''} ${issues.length > 0 ? styles.itemCardIncomplete : ''}`}
                                                >
                                                    <div className={styles.itemCardHeader}>
                                                        <span className={styles.itemNumberWrap}>
                                                            <span className={styles.itemNumber}>Criterion {critNum}</span>
                                                            {d.isAiSuggested && (
                                                                <span className={styles.aiItemBadge}>
                                                                    <GeminiStar size={10} /> AI-assisted
                                                                </span>
                                                            )}
                                                        </span>

                                                        <div className={styles.itemHeaderControls}>
                                                            <select
                                                                className={styles.inlineSelect}
                                                                value={crit.cognitiveLevel || ''}
                                                                disabled={readOnly}
                                                                aria-label="Cognitive level"
                                                                onChange={e => onUpdateCriterion(crit.id, { cognitiveLevel: e.target.value })}
                                                            >
                                                                <option value="">Select level…</option>
                                                                {allowed.map(lvl => (
                                                                    <option key={lvl} value={lvl}>{lvl}</option>
                                                                ))}
                                                            </select>

                                                            <label className={styles.ptsWrap}>
                                                                <span className={styles.ptsUnitLabel}>Points:</span>
                                                                <input
                                                                    type="text"
                                                                    inputMode="numeric"
                                                                    className={styles.ptsInput}
                                                                    readOnly={readOnly}
                                                                    value={crit.points}
                                                                    aria-label="Criterion points"
                                                                    onChange={e => {
                                                                        const digits = e.target.value.replace(/[^0-9]/g, '');
                                                                        onUpdateCriterion(crit.id, { points: digits === '' ? '' : String(Math.min(200, parseInt(digits, 10) || 0)) });
                                                                    }}
                                                                    placeholder="5"
                                                                />
                                                            </label>

                                                            {!readOnly && (
                                                                <div className={styles.cardActionGroup}>
                                                                    {scopedCriteria.length > 1 && (
                                                                        <>
                                                                            <button type="button" className={styles.subtleIconBtn} disabled={idx === 0} onClick={() => handleReorderInList(scopedCriteria, idx, -1)} title="Move up">
                                                                                <ArrowUp size={13} />
                                                                            </button>
                                                                            <button type="button" className={styles.subtleIconBtn} disabled={idx === scopedCriteria.length - 1} onClick={() => handleReorderInList(scopedCriteria, idx, 1)} title="Move down">
                                                                                <ArrowDown size={13} />
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                    <button type="button" className={styles.subtleIconBtn} onClick={() => handleDuplicateById(crit.id)} title="Duplicate criterion">
                                                                        <Copy size={13} />
                                                                    </button>
                                                                    <button type="button" className={styles.delBtn} onClick={() => onDeleteCriterion(crit.id, `Criterion ${critNum}`)} title="Delete criterion">
                                                                        <Trash2 size={14} />
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div className={styles.itemCardBody}>
                                                        <AutoResizeTextarea
                                                            rows={1}
                                                            className={styles.titleInput}
                                                            readOnly={readOnly}
                                                            value={d.criterionName ?? crit.instruction ?? ''}
                                                            placeholder="Criterion name (e.g., Technical Implementation, Analysis & Justification…)"
                                                            onChange={e => {
                                                                const v = e.target.value;
                                                                onUpdateCriterion(crit.id, {
                                                                    instruction: v,
                                                                    question: v,
                                                                    details: { ...d, criterionName: v }
                                                                });
                                                            }}
                                                        />
                                                        <AutoResizeTextarea
                                                            className={styles.textarea}
                                                            rows={1}
                                                            readOnly={readOnly}
                                                            value={d.description || ''}
                                                            placeholder="Describe what will be graded for this criterion…"
                                                            onChange={e => onUpdateCriterion(crit.id, {
                                                                details: { ...d, description: e.target.value }
                                                            })}
                                                        />

                                                        {showScale && (
                                                            <div
                                                                style={{
                                                                    marginTop: 6,
                                                                    border: '1px solid #E5E7EB',
                                                                    borderRadius: 8,
                                                                    overflow: 'hidden',
                                                                    background: '#FFFFFF'
                                                                }}
                                                            >
                                                                <div className={styles.rubricMatrixScroll}>
                                                                    <div
                                                                        className={styles.rubricMatrixHead}
                                                                        style={{ gridTemplateColumns: `repeat(${scaleHeaders.length}, minmax(145px, 1fr))` }}
                                                                    >
                                                                        {scaleHeaders.map((h, hi) => (
                                                                            <div
                                                                                key={hi}
                                                                                className={styles.rubricMatrixHeadCell}
                                                                            >
                                                                                <span style={{ fontWeight: 600, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                                                    {h || defaultHeaders[hi] || `Level ${hi + 1}`}
                                                                                </span>
                                                                                {bandList[hi] && (
                                                                                    <span className={styles.levelBand} style={{ flexShrink: 0 }}>{bandList[hi]}</span>
                                                                                )}
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                    <div
                                                                        className={styles.rubricMatrixRow}
                                                                        style={{ gridTemplateColumns: `repeat(${scaleHeaders.length}, minmax(145px, 1fr))` }}
                                                                    >
                                                                        {lvls.map((lv, li) => (
                                                                            <div key={li} className={styles.rubricMatrixCell}>
                                                                                <AutoResizeTextarea
                                                                                    className={styles.matrixTextarea}
                                                                                    rows={2}
                                                                                    readOnly={readOnly}
                                                                                    value={lv.desc || ''}
                                                                                    placeholder={`Describe ${lv.label.toLowerCase()} performance…`}
                                                                                    onChange={e => {
                                                                                        const nextLvls = lvls.map((x, j) => j === li ? { ...x, desc: e.target.value } : x);
                                                                                        onUpdateCriterion(crit.id, {
                                                                                            details: { ...d, levels: nextLvls }
                                                                                        });
                                                                                    }}
                                                                                />
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        )}

                                                        {issues.length > 0 && (
                                                            <div className={styles.itemIssueBar} role="status">
                                                                <AlertCircle size={13} style={{ flexShrink: 0 }} />
                                                                <span>{issues.join(' · ')}</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* AI Suggest Modal (Guide Only / Rubric Only / Both + Optional Performance Scale) */}
            {showAiModal && (
                <div className={aiStyles.modalOverlay} onClick={() => !aiLoading && setShowAiModal(false)}>
                    <div className={aiStyles.modalBox} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="AI Suggest Performance Output">
                        <div className={aiStyles.modalHeader}>
                            <div className={aiStyles.modalTitleWrap}>
                                <div className={aiStyles.geminiBadge}><GeminiStar size={15} /></div>
                                <div>
                                    <h3 className={aiStyles.modalTitle}>
                                        <span className={aiStyles.sparkleText}>AI Output &amp; Rubric Suggestions</span>
                                        <span className={aiStyles.headerContextPill}>{outputIlos.length} outcomes · {totalTarget} pts</span>
                                    </h3>
                                    <div className={aiStyles.metaLine}>
                                        Draft a student output guide, a scoring rubric, or both for your Finals outcomes.
                                    </div>
                                </div>
                            </div>
                            <button type="button" className={aiStyles.iconBtn} onClick={() => !aiLoading && setShowAiModal(false)} aria-label="Close">
                                <X size={18} />
                            </button>
                        </div>

                        <div className={aiStyles.modalBody}>
                            {aiConfigCollapsed && aiResult && !aiLoading ? (
                                <div className={aiStyles.configCollapsedBar}>
                                    <span className={aiStyles.configCollapsedSummary}>
                                        {aiScope === 'guide_only'
                                            ? 'Output Guide Only'
                                            : aiScope === 'rubric_only'
                                                ? `Rubric Only · ${aiSelectedIloKeys.size} outcome${aiSelectedIloKeys.size === 1 ? '' : 's'}${aiIncludeScale ? ` · ${aiScale}-level scale` : ''}`
                                                : `Output Guide & Rubric · ${aiSelectedIloKeys.size} outcome${aiSelectedIloKeys.size === 1 ? '' : 's'}${aiIncludeScale ? ` · ${aiScale}-level scale` : ''}`}
                                    </span>
                                    <div className={aiStyles.configCollapsedActions}>
                                        <button type="button" className={aiStyles.textActionBtn} onClick={() => setAiConfigCollapsed(false)}>
                                            <Sliders size={12} /> Edit
                                        </button>
                                        <button type="button" className={aiStyles.primaryBtnSm} onClick={handleGenerateAiRubric} disabled={aiLoading}>
                                            <RefreshCw size={12} /> Regenerate
                                        </button>
                                    </div>
                                </div>
                            ) : (
                            <div className={aiStyles.configGrid}>
                                <div className={aiStyles.stackedField}>
                                    <span className={aiStyles.stackedLabel}>What should AI suggest?</span>
                                    <div className={aiStyles.equalPillGrid}>
                                        {[
                                            { value: 'both', label: 'Output Guide & Rubric' },
                                            { value: 'guide_only', label: 'Output Guide Only' },
                                            { value: 'rubric_only', label: 'Rubric Only' }
                                        ].map(opt => (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                disabled={aiLoading}
                                                className={`${aiStyles.optionPill} ${aiScope === opt.value ? aiStyles.optionPillActive : ''}`}
                                                onClick={() => setAiScope(opt.value)}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <label className={aiStyles.stackedField}>
                                    <span className={aiStyles.stackedLabel}>Type of output (optional)</span>
                                    <input
                                        type="text"
                                        className={aiStyles.focusInput}
                                        value={aiHint}
                                        disabled={aiLoading}
                                        onChange={e => setAiHint(e.target.value)}
                                        placeholder="e.g., Working Prototype & Defense, Research Paper, Case Presentation…"
                                    />
                                </label>

                                {aiScope !== 'guide_only' && outputIlos.length > 0 && (
                                    <div className={aiStyles.stackedField}>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                                            <span className={aiStyles.stackedLabel}>Learning outcomes to include</span>
                                            <button
                                                type="button"
                                                disabled={aiLoading}
                                                className={aiStyles.textActionBtn}
                                                onClick={() => {
                                                    const allSelected = aiSelectedIloKeys.size === outputIlos.length;
                                                    if (allSelected) setAiSelectedIloKeys(new Set());
                                                    else setAiSelectedIloKeys(new Set(outputIlos.map(i => `${i.co}|${i.id}`)));
                                                }}
                                            >
                                                {aiSelectedIloKeys.size === outputIlos.length ? 'Deselect all' : 'Select all'}
                                            </button>
                                        </div>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, width: '100%' }}>
                                            {outputIlos.map(ilo => {
                                                const key = `${ilo.co}|${ilo.id}`;
                                                const active = aiSelectedIloKeys.has(key);
                                                return (
                                                    <button
                                                        key={key}
                                                        type="button"
                                                        disabled={aiLoading}
                                                        className={`${aiStyles.optionPill} ${active ? aiStyles.optionPillActive : ''}`}
                                                        style={{
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            whiteSpace: 'nowrap',
                                                            padding: '7px 12px',
                                                            boxSizing: 'border-box'
                                                        }}
                                                        onClick={() => {
                                                            setAiSelectedIloKeys(prev => {
                                                                const next = new Set(prev);
                                                                if (next.has(key)) next.delete(key);
                                                                else next.add(key);
                                                                return next;
                                                            });
                                                        }}
                                                    >
                                                        {ilo.co} · {ilo.id}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {aiScope !== 'guide_only' && (
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                                        <label className={aiStyles.inlineCheckRow} style={{ margin: 0 }}>
                                            <input
                                                type="checkbox"
                                                checked={aiIncludeScale}
                                                disabled={aiLoading}
                                                onChange={e => setAiIncludeScale(e.target.checked)}
                                            />
                                            <span>Include performance scale levels (optional)</span>
                                        </label>
                                        {aiIncludeScale && (
                                            <div className={aiStyles.scaleSegGroup}>
                                                {[3, 4, 5].map(n => (
                                                    <button
                                                        key={n}
                                                        type="button"
                                                        disabled={aiLoading}
                                                        className={`${aiStyles.scaleSegBtn} ${aiScale === n ? aiStyles.scaleSegBtnActive : ''}`}
                                                        onClick={() => setAiScale(n)}
                                                    >
                                                        {n} levels
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}

                                <div className={aiStyles.configFocusRow}>
                                    <input
                                        type="text"
                                        className={aiStyles.focusInput}
                                        style={{ flex: 1 }}
                                        value={aiFocus}
                                        disabled={aiLoading}
                                        onChange={e => setAiFocus(e.target.value)}
                                        placeholder="Optional focus or specific requirements…"
                                    />
                                    <button
                                        type="button"
                                        className={aiStyles.primaryBtn}
                                        disabled={aiLoading || outputIlos.length === 0 || (aiScope !== 'guide_only' && aiSelectedIloKeys.size === 0)}
                                        onClick={handleGenerateAiRubric}
                                    >
                                        {aiLoading ? <ShimmerProgressBar inline width={26} label="Drafting aligned output suggestions…" /> : (aiResult ? <RefreshCw size={14} /> : <GeminiStar size={13} />)}
                                        <span>{aiLoading ? 'Generating…' : (aiResult ? 'Regenerate' : 'Generate')}</span>
                                    </button>
                                </div>
                            </div>
                            )}

                            {aiLoading && (
                                <AiSuggestionsSkeleton
                                    count={3}
                                    label="Drafting aligned output suggestions…"
                                    sublabel="Generating output instructions, performance scale, and outcome-aligned rubric criteria"
                                />
                            )}

                            {aiError && (
                                <div className={`${aiStyles.coaepRow} ${aiStyles.coaepBad}`}>{aiError}</div>
                            )}

                            {aiResult && !aiLoading && (() => {
                                const resCriteria = Array.isArray(aiResult.criteria) ? aiResult.criteria : [];
                                const hasGuideRes = (aiResult.generateScope || aiScope) !== 'rubric_only' && Boolean(aiResult.title || aiResult.instructions);
                                const allCritsChecked = resCriteria.length > 0 && aiSelectedCritIdx.size === resCriteria.length;
                                return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 6 }}>
                                    {hasGuideRes && (
                                        <div
                                            className={`${aiStyles.suggestCard} ${aiApplyGuide ? aiStyles.suggestCardSelected : ''}`}
                                            onClick={() => setAiApplyGuide(v => !v)}
                                            style={{ cursor: 'pointer' }}
                                        >
                                            <input
                                                type="checkbox"
                                                className={aiStyles.checkboxInput}
                                                checked={aiApplyGuide}
                                                onChange={() => setAiApplyGuide(v => !v)}
                                                onClick={e => e.stopPropagation()}
                                                aria-label="Include suggested Output Guide"
                                            />
                                            <div className={aiStyles.suggestCardBody}>
                                                <div className={aiStyles.suggestMeta}>
                                                    <span className={aiStyles.metaPill}>Output Guide</span>
                                                </div>
                                                <div style={{ fontSize: 13.5, fontWeight: 700, color: '#111827' }}>{aiResult.title}</div>
                                                <div style={{ fontSize: 12.5, color: '#374151', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{aiResult.instructions}</div>
                                            </div>
                                        </div>
                                    )}
                                    {resCriteria.length > 0 && (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                                <span style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
                                                    Rubric criteria ({aiSelectedCritIdx.size} of {resCriteria.length} selected)
                                                </span>
                                                <button
                                                    type="button"
                                                    className={aiStyles.textActionBtn}
                                                    onClick={() => {
                                                        if (allCritsChecked) setAiSelectedCritIdx(new Set());
                                                        else setAiSelectedCritIdx(new Set(resCriteria.map((_, i) => i)));
                                                    }}
                                                >
                                                    {allCritsChecked ? 'Deselect all' : 'Select all'}
                                                </button>
                                            </div>
                                            {resCriteria.map((c, idx) => {
                                                const checked = aiSelectedCritIdx.has(idx);
                                                return (
                                                    <div
                                                        key={idx}
                                                        className={`${aiStyles.suggestCard} ${checked ? aiStyles.suggestCardSelected : ''}`}
                                                        onClick={() => {
                                                            setAiSelectedCritIdx(prev => {
                                                                const next = new Set(prev);
                                                                if (next.has(idx)) next.delete(idx);
                                                                else next.add(idx);
                                                                return next;
                                                            });
                                                        }}
                                                        style={{ cursor: 'pointer' }}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            className={aiStyles.checkboxInput}
                                                            checked={checked}
                                                            onChange={() => {
                                                                setAiSelectedCritIdx(prev => {
                                                                    const next = new Set(prev);
                                                                    if (next.has(idx)) next.delete(idx);
                                                                    else next.add(idx);
                                                                    return next;
                                                                });
                                                            }}
                                                            onClick={e => e.stopPropagation()}
                                                            aria-label={`Select criterion ${idx + 1}`}
                                                        />
                                                        <div className={aiStyles.suggestCardBody}>
                                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                                    <strong style={{ fontSize: 13, color: '#111827' }}>{c.name}</strong>
                                                                    <span className={aiStyles.metaPill}>{c.co} · {c.ilo}</span>
                                                                    <span className={`${aiStyles.metaPill} ${aiStyles.metaPillBloom}`}>{c.cognitiveLevel}</span>
                                                                </div>
                                                                <span className={`${aiStyles.metaPill} ${aiStyles.metaPillPts}`}>{c.points} {Number(c.points) === 1 ? 'pt' : 'pts'}</span>
                                                            </div>
                                                            <div style={{ fontSize: 12.5, color: '#4B5563', lineHeight: 1.45 }}>{c.description}</div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                                );
                            })()}
                        </div>

                        {(() => {
                            const appliedScope = aiResult?.generateScope || aiScope;
                            const wantGuide = Boolean(aiResult && (appliedScope === 'both' || appliedScope === 'guide_only') && aiApplyGuide);
                            const selCritCount = aiResult && (appliedScope === 'both' || appliedScope === 'rubric_only')
                                ? aiSelectedCritIdx.size
                                : 0;
                            const nothingSelected = !aiResult || (!wantGuide && selCritCount === 0);
                            const summaryText = !aiResult
                                ? 'Click Generate to preview'
                                : nothingSelected
                                    ? 'Select at least one suggestion to add'
                                    : wantGuide && selCritCount > 0
                                        ? `Updates Output Guide and adds ${selCritCount} ${selCritCount === 1 ? 'criterion' : 'criteria'} to your rubric`
                                        : wantGuide
                                            ? 'Updates Output Title and Instructions'
                                            : `Adds ${selCritCount} ${selCritCount === 1 ? 'criterion' : 'criteria'} without replacing existing ones`;
                            const ctaLabel = wantGuide && selCritCount > 0
                                ? `Apply Guide & Add ${selCritCount}`
                                : wantGuide
                                    ? 'Apply Output Guide'
                                    : selCritCount > 0
                                        ? `Add ${selCritCount} Selected`
                                        : 'Add Selected';
                            return (
                                <div className={aiStyles.modalFooter}>
                                    <div className={aiStyles.footerSummary}>{summaryText}</div>
                                    <div className={aiStyles.footerBtns}>
                                        <button type="button" className={aiStyles.secondaryBtn} onClick={() => setShowAiModal(false)} disabled={aiLoading}>
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            className={aiStyles.primaryBtn}
                                            disabled={nothingSelected || aiLoading}
                                            onClick={handleApplyAiResult}
                                        >
                                            <Plus size={14} /> {ctaLabel}
                                        </button>
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                </div>
            )}
        </div>
    );
}
