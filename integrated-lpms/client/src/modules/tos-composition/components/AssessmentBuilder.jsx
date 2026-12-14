import React, { useState, useRef } from 'react';
import {
    Plus, Trash2, CheckSquare, Clipboard, Sliders, AlertCircle,
    Copy, ArrowUp, ArrowDown, Upload, FileText, ExternalLink, X, Link2, ChevronDown, ChevronUp
} from 'react-feather';
import AutoResizeTextarea from './AutoResizeTextarea.jsx';
import { ShimmerProgressBar } from './LoadingSkeleton.jsx';
import {
    OBJECTIVE_ITEM_TYPES,
    WRITTEN_ITEM_TYPES,
    TASK_SCORING_METHODS,
    isOpenEndedItemType,
    isEssayItemType,
    sumRubricCriteriaPoints
} from '../utils/assessmentTool.js';
import {
    getRubricPointBandList,
    getScaleLabels,
    normalizeCriteriaLevels,
    resolveScaleHeaders
} from '../utils/localAlignment.js';
import { getNewTabUrl } from './AttachmentPreviewModal.jsx';
import AiAlignmentPanel, { AlignmentStatusPill, GeminiStar } from './AiAlignmentPanel.jsx';
import AiSuggestModal from './AiSuggestModal.jsx';
import styles from '../styles/AssessmentBuilder.module.sass';
import aiStyles from '../styles/AiAssistant.module.sass';
import { formatReferenceSource } from '../utils/referenceSource.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

let _bUid = 0;
const makeBuilderUid = () => `b_${++_bUid}_${Math.random().toString(36).slice(2, 6)}`;

const DEFAULT_LEVELS = (scaleCount = 3) => normalizeCriteriaLevels([], scaleCount);

function splitPointsEvenly(total, count) {
    const n = Math.max(1, count);
    const t = Math.max(0, Math.round(Number(total) || 0));
    if (t <= 0) return Array.from({ length: n }, () => 0);
    if (t < n) {
        return Array.from({ length: n }, (_, i) => (i < t ? 1 : 0));
    }
    const base = Math.floor(t / n);
    let rem = t - base * n;
    return Array.from({ length: n }, () => {
        const extra = rem > 0 ? 1 : 0;
        if (rem > 0) rem -= 1;
        return base + extra;
    });
}

function rescaleCriteriaToTotal(criteria = [], targetTotal) {
    if (!Array.isArray(criteria) || criteria.length === 0) return [];
    const target = Math.max(1, Math.round(Number(targetTotal) || 1));
    const currentSum = sumRubricCriteriaPoints(criteria);
    if (currentSum === target) return criteria;
    const n = criteria.length;
    if (target < n || currentSum <= 0) {
        const even = splitPointsEvenly(target, n);
        return criteria.map((c, idx) => ({ ...c, points: even[idx] }));
    }
    // Proportional rescale preserving relative weights and guaranteeing every criterion >= 1 and exact sum === target
    const raw = criteria.map(c => (Math.max(1, Number(c.points) || 1) / currentSum) * target);
    const floored = raw.map(v => Math.max(1, Math.floor(v)));
    let diff = target - floored.reduce((s, v) => s + v, 0);
    if (diff > 0) {
        const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac);
        for (let k = 0; k < diff; k++) {
            floored[order[k % n].i] += 1;
        }
    } else if (diff < 0) {
        const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => a.frac - b.frac);
        let remaining = -diff;
        for (let pass = 0; pass < n * 2 && remaining > 0; pass++) {
            const idx = order[pass % n].i;
            if (floored[idx] > 1) {
                floored[idx] -= 1;
                remaining -= 1;
            }
        }
    }
    return criteria.map((c, idx) => ({ ...c, points: floored[idx] }));
}

function rescaleHolisticToMax(levels = [], targetMax, scaleCount = 3) {
    const max = Math.max(1, Math.round(Number(targetMax) || 1));
    if (!Array.isArray(levels) || levels.length === 0) {
        return buildDefaultHolisticLevels(max, scaleCount);
    }
    const curMax = Math.max(...levels.map(l => Number(l.points) || 0), 0);
    if (curMax === max) return levels;
    const k = levels.length;
    const defaults = buildDefaultHolisticLevels(max, k);
    return levels.map((lv, idx) => {
        if (idx === 0) return { ...lv, points: max };
        if (curMax > 0 && Number.isFinite(Number(lv.points))) {
            const scaled = Math.round((Number(lv.points) / curMax) * max);
            const capped = Math.min(max - 1, Math.max(0, scaled));
            return { ...lv, points: capped };
        }
        return { ...lv, points: defaults[idx]?.points ?? 0 };
    });
}

function buildDefaultHolisticLevels(maxPts = 10, scaleCount = 3) {
    const labels = getScaleLabels(scaleCount);
    const max = Math.max(1, Math.round(Number(maxPts) || 10));
    const k = labels.length;
    return labels.map((label, idx) => {
        if (idx === 0) return { label, points: max, desc: '' };
        if (idx === k - 1) return { label, points: Math.max(0, Math.round(max * 0.25)), desc: '' };
        const pts = Math.max(1, Math.round(max * ((k - 1 - idx) / (k - 1))));
        return { label, points: Math.min(max - 1, pts), desc: '' };
    });
}

function formatFileSize(bytes) {
    if (!bytes) return '';
    return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const InlineFileAttach = ({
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
                            <span className={styles.inlineFileName} title={attachment.filename}>
                                {attachment.filename}
                            </span>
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

const AssessmentBuilder = ({
    coData,
    iloData,
    topicsList = [],
    allowedLevels = [],
    builderItems = [],
    tosRubricSources = [],
    allIloAllocated = 0,
    iloTargetPoints = 0,
    itemIssuesById = {},
    attachmentsById = {},
    compactEmpty = false,
    pcOfferingId = null,
    examType = 'Midterm',
    courseCode,
    courseName,
    readOnly = false,
    onAddItems,
    onUpdateItem,
    onDeleteItem,
    onReorderItem,
    onDuplicateItem,
    onUploadTaskFile,
    onRemoveTaskFile,
    fileAlignmentById = {},
    fileAlignmentOpenById = {},
    onToggleFileAlignment,
    onRecheckFileAlignment,
    onUndoableAction
}) => {
    const [showSuggestModal, setShowSuggestModal] = useState(false);
    const [expandedLevelsByTask, setExpandedLevelsByTask] = useState({});
    const [openCopyMenuId, setOpenCopyMenuId] = useState(null);
    const [uploadingKey, setUploadingKey] = useState('');
    const [chipDraftById, setChipDraftById] = useState({});
    const [distractorDraftById, setDistractorDraftById] = useState({});
    const builderItemsRef = useRef(builderItems);
    builderItemsRef.current = builderItems;

    const remainingPoints = Math.max(0, iloTargetPoints - allIloAllocated);

    const handleAddBlank = (defaultType = 'multiple_choice') => {
        if (readOnly || !coData || !iloData) return;
        const defaultLevel = allowedLevels[0] || 'Remembering';

        if (isOpenEndedItemType(defaultType)) {
            const isEssayType = isEssayItemType(defaultType);
            const taskPts = remainingPoints > 0
                ? remainingPoints
                : Math.max(1, Math.min(iloTargetPoints || 5, 5));

            onAddItems([{
                id: makeBuilderUid(),
                co: coData.co,
                ilo: iloData.id,
                iloId: iloData.iloDbId,
                attachmentId: null,
                source: 'builder',
                modeBucket: 'written',
                itemType: isEssayType ? 'essay' : 'non_objective_task',
                instruction: '',
                points: String(taskPts),
                cognitiveLevel: defaultLevel,
                span: 1,
                details: {
                    title: '',
                    subtype: isEssayType ? 'Essay' : 'Performance Task',
                    instructionMode: 'text',
                    instructionAttachmentId: null,
                    scoringMethod: 'points_guide',
                    showAnswerGuide: false,
                    scaleLevels: 3,
                    rubricRef: null,
                    criteria: [],
                    holisticLevels: [],
                    rubricAttachmentId: null,
                    answerGuide: ''
                }
            }]);
            return;
        }

        if (defaultType === 'matching') {
            onAddItems([{
                id: makeBuilderUid(),
                co: coData.co,
                ilo: iloData.id,
                iloId: iloData.iloDbId,
                attachmentId: null,
                source: 'builder',
                modeBucket: 'written',
                itemType: 'matching',
                instruction: 'Match each item in Column A with its correct description in Column B.',
                points: '3',
                cognitiveLevel: defaultLevel,
                span: 1,
                details: {
                    pairs: [
                        { prompt: '', answer: '' },
                        { prompt: '', answer: '' },
                        { prompt: '', answer: '' }
                    ],
                    distractors: [],
                    pointsPerPair: 1
                }
            }]);
            return;
        }

        if (defaultType === 'enumeration') {
            onAddItems([{
                id: makeBuilderUid(),
                co: coData.co,
                ilo: iloData.id,
                iloId: iloData.iloDbId,
                attachmentId: null,
                source: 'builder',
                modeBucket: 'written',
                itemType: 'enumeration',
                instruction: '',
                points: '3',
                cognitiveLevel: defaultLevel,
                span: 1,
                details: {
                    answers: ['', '', ''],
                    anyOrder: true,
                    pointsPerAnswer: 1
                }
            }]);
            return;
        }

        onAddItems([{
            id: makeBuilderUid(),
            co: coData.co,
            ilo: iloData.id,
            iloId: iloData.iloDbId,
            attachmentId: null,
            source: 'builder',
            modeBucket: 'written',
            itemType: defaultType,
            instruction: '',
            points: '1',
            cognitiveLevel: defaultLevel,
            span: 1,
            details: defaultType === 'true_false'
                ? { choices: ['True', 'False'], answerKey: '', tfModified: false, correction: '', tfSplitPoints: false }
                : defaultType === 'identification'
                    ? { choices: [], answerKey: '', acceptedAnswers: [] }
                    : { choices: ['', '', '', ''], answerKey: 'A' }
        }]);
    };

    const handleImportFromAi = (importedList) => {
        if (!coData || !iloData || !Array.isArray(importedList) || importedList.length === 0) return;
        const mapped = importedList.map(it => {
            const lvl = allowedLevels.includes(it.cognitiveLevel) ? it.cognitiveLevel : (allowedLevels[0] || 'Remembering');
            const isEssay = isEssayItemType(it.itemType);
            if (isOpenEndedItemType(it.itemType)) {
                const scoringMethod = TASK_SCORING_METHODS.some(m => m.value === it.details?.scoringMethod)
                    ? it.details.scoringMethod
                    : (isEssay ? 'points_guide' : 'analytic');
                const crits = Array.isArray(it.details?.criteria) && it.details.criteria.length > 0
                    ? it.details.criteria.map(c => ({
                        name: c.name || '',
                        description: c.description || '',
                        points: Number(c.points) || 1,
                        levels: Array.isArray(c.levels) && c.levels.length > 0 ? c.levels : []
                    }))
                    : [];
                const holisticLevels = Array.isArray(it.details?.holisticLevels) && it.details.holisticLevels.length > 0
                    ? it.details.holisticLevels
                    : buildDefaultHolisticLevels(Number(it.points) || 6, 3);
                const taskPoints = scoringMethod === 'analytic' && crits.length > 0
                    ? sumRubricCriteriaPoints(crits)
                    : scoringMethod === 'holistic'
                        ? Math.max(...holisticLevels.map(l => Number(l.points) || 0), 1)
                        : (Number(it.points) || 5);
                return {
                    id: makeBuilderUid(),
                    co: coData.co,
                    ilo: iloData.id,
                    iloId: iloData.iloDbId,
                    attachmentId: null,
                    source: 'builder',
                    modeBucket: 'written',
                    itemType: isEssay ? 'essay' : 'non_objective_task',
                    instruction: it.instruction || '',
                    points: String(taskPoints),
                    cognitiveLevel: lvl,
                    span: 1,
                    details: {
                        title: it.details?.title || '',
                        subtype: isEssay ? 'Essay' : (it.details?.subtype || 'Task / Output'),
                        instructionMode: 'text',
                        instructionAttachmentId: null,
                        scoringMethod,
                        showAnswerGuide: scoringMethod === 'points_guide' && Boolean(it.details?.answerGuide),
                        scaleLevels: [3, 4, 5].includes(crits[0]?.levels?.length) ? crits[0].levels.length : 3,
                        rubricRef: null,
                        criteria: crits,
                        holisticLevels,
                        rubricAttachmentId: null,
                        answerGuide: it.details?.answerGuide || '',
                        isAiSuggested: true
                    }
                };
            }
            const safeType = OBJECTIVE_ITEM_TYPES.some(t => t.value === it.itemType) ? it.itemType : 'multiple_choice';
            if (safeType === 'matching') {
                const pairs = Array.isArray(it.details?.pairs) && it.details.pairs.length >= 2
                    ? it.details.pairs.map(p => ({ prompt: p.prompt || '', answer: p.answer || '' }))
                    : [{ prompt: '', answer: '' }, { prompt: '', answer: '' }];
                const perPair = Math.max(1, Math.min(5, Number(it.details?.pointsPerPair) || 1));
                return {
                    id: makeBuilderUid(),
                    co: coData.co,
                    ilo: iloData.id,
                    iloId: iloData.iloDbId,
                    attachmentId: null,
                    source: 'builder',
                    modeBucket: 'written',
                    itemType: 'matching',
                    instruction: it.instruction || 'Match each item in Column A with its correct match in Column B.',
                    points: String(pairs.length * perPair),
                    cognitiveLevel: lvl,
                    span: 1,
                    details: {
                        pairs,
                        distractors: Array.isArray(it.details?.distractors) ? it.details.distractors.filter(Boolean) : [],
                        pointsPerPair: perPair,
                        isAiSuggested: true
                    }
                };
            }
            if (safeType === 'enumeration') {
                const answers = Array.isArray(it.details?.answers) && it.details.answers.length >= 2
                    ? it.details.answers.map(a => String(a || ''))
                    : ['', ''];
                const perAns = Math.max(1, Math.min(5, Number(it.details?.pointsPerAnswer) || 1));
                return {
                    id: makeBuilderUid(),
                    co: coData.co,
                    ilo: iloData.id,
                    iloId: iloData.iloDbId,
                    attachmentId: null,
                    source: 'builder',
                    modeBucket: 'written',
                    itemType: 'enumeration',
                    instruction: it.instruction || '',
                    points: String(answers.length * perAns),
                    cognitiveLevel: lvl,
                    span: 1,
                    details: {
                        answers,
                        anyOrder: it.details?.anyOrder !== false,
                        pointsPerAnswer: perAns,
                        isAiSuggested: true
                    }
                };
            }
            const clampedPts = Math.max(1, Math.min(5, Number(it.points) || 1));
            const rawAccepted = Array.isArray(it.details?.acceptedAnswers)
                ? it.details.acceptedAnswers.filter(Boolean)
                : (it.details?.answerKey ? [it.details.answerKey] : []);
            return {
                id: makeBuilderUid(),
                co: coData.co,
                ilo: iloData.id,
                iloId: iloData.iloDbId,
                attachmentId: null,
                source: 'builder',
                modeBucket: 'written',
                itemType: safeType,
                instruction: it.instruction || '',
                points: String(clampedPts),
                cognitiveLevel: lvl,
                span: 1,
                details: safeType === 'true_false'
                    ? {
                        choices: ['True', 'False'],
                        answerKey: it.details?.answerKey || '',
                        tfModified: Boolean(it.details?.tfModified),
                        correction: it.details?.correction || '',
                        tfSplitPoints: Boolean(it.details?.tfSplitPoints),
                        isAiSuggested: true
                    }
                    : safeType === 'identification'
                        ? {
                            choices: [],
                            answerKey: rawAccepted[0] || '',
                            acceptedAnswers: rawAccepted,
                            isAiSuggested: true
                        }
                        : {
                            choices: Array.isArray(it.details?.choices) && it.details.choices.length >= 2
                                ? it.details.choices.slice(0, 6)
                                : ['', '', '', ''],
                            answerKey: it.details?.answerKey || 'A',
                            isAiSuggested: true
                        }
            };
        });
        // Keep the course reference each suggestion was based on (shown beside the item, not in its text)
        const withSources = mapped.map((m, i) => {
            const src = importedList[i]?.details?.referenceSource;
            return src ? { ...m, details: { ...m.details, referenceSource: src } } : m;
        });
        onAddItems(withSources);
    };

    const updateDetails = (item, patch) => {
        onUpdateItem(item.id, 'details', { ...(item.details || {}), ...patch });
    };

    const handleItemTypeChange = (item, nextType) => {
        const prevType = item.itemType || 'multiple_choice';
        if (prevType === nextType) return;
        const curDetails = item.details || {};
        const nextDetails = { ...curDetails };

        if (prevType === 'multiple_choice' && nextType !== 'multiple_choice') {
            nextDetails._mcqBackup = {
                choices: Array.isArray(curDetails.choices) ? [...curDetails.choices] : ['', '', '', ''],
                answerKey: curDetails.answerKey || 'A'
            };
        }

        if (isOpenEndedItemType(nextType)) {
            const targetIsEssay = isEssayItemType(nextType);
            nextDetails.title = curDetails.title || '';
            nextDetails.subtype = targetIsEssay ? 'Essay' : 'Task / Output';
            nextDetails.instructionMode = targetIsEssay ? 'text' : (curDetails.instructionMode === 'file' ? 'file' : 'text');
            nextDetails.scoringMethod = TASK_SCORING_METHODS.some(m => m.value === curDetails.scoringMethod)
                ? curDetails.scoringMethod
                : 'points_guide';
            nextDetails.scaleLevels = curDetails.scaleLevels || 3;
            nextDetails.criteria = Array.isArray(curDetails.criteria) ? curDetails.criteria : [];
            nextDetails.holisticLevels = Array.isArray(curDetails.holisticLevels) ? curDetails.holisticLevels : [];
            nextDetails.answerGuide = curDetails.answerGuide || '';
            const curPts = Number(item.points) || 0;
            if (nextDetails.scoringMethod === 'analytic' && nextDetails.criteria.length > 0) {
                onUpdateItem(item.id, 'points', String(sumRubricCriteriaPoints(nextDetails.criteria)));
            } else if (nextDetails.scoringMethod === 'holistic' && nextDetails.holisticLevels.length > 0) {
                onUpdateItem(item.id, 'points', String(Math.max(...nextDetails.holisticLevels.map(l => Number(l.points) || 0), 1)));
            } else if (curPts <= 1 && remainingPoints > 1) {
                onUpdateItem(item.id, 'points', String(Math.min(remainingPoints + curPts, 10)));
            }
            onUpdateItem(item.id, 'itemType', targetIsEssay ? 'essay' : 'non_objective_task');
            onUpdateItem(item.id, 'details', nextDetails);
            return;
        }

        if (nextType === 'multiple_choice') {
            const isTf = Array.isArray(curDetails.choices) && curDetails.choices.length === 2
                && curDetails.choices[0] === 'True' && curDetails.choices[1] === 'False';
            if (curDetails._mcqBackup?.choices?.length >= 2) {
                nextDetails.choices = [...curDetails._mcqBackup.choices];
                nextDetails.answerKey = curDetails._mcqBackup.answerKey || 'A';
            } else if (!isTf && Array.isArray(curDetails.choices) && curDetails.choices.length >= 2) {
                nextDetails.choices = curDetails.choices;
                nextDetails.answerKey = LETTERS.includes(curDetails.answerKey) ? curDetails.answerKey : 'A';
            } else {
                nextDetails.choices = ['', '', '', ''];
                nextDetails.answerKey = 'A';
            }
            onUpdateItem(item.id, 'points', String(Math.min(5, Math.max(1, Number(item.points) || 1))));
        } else if (nextType === 'true_false') {
            nextDetails.choices = ['True', 'False'];
            nextDetails.answerKey = (curDetails.answerKey === 'True' || curDetails.answerKey === 'False')
                ? curDetails.answerKey
                : '';
            nextDetails.tfModified = Boolean(curDetails.tfModified);
            nextDetails.correction = curDetails.correction || '';
            nextDetails.tfSplitPoints = Boolean(curDetails.tfSplitPoints);
            onUpdateItem(item.id, 'points', String(Math.min(5, Math.max(1, Number(item.points) || 1))));
        } else if (nextType === 'identification') {
            nextDetails.choices = [];
            if (prevType === 'multiple_choice' || prevType === 'true_false') {
                nextDetails.answerKey = '';
                nextDetails.acceptedAnswers = [];
            } else if (!Array.isArray(nextDetails.acceptedAnswers)) {
                nextDetails.acceptedAnswers = nextDetails.answerKey ? [nextDetails.answerKey] : [];
            }
            onUpdateItem(item.id, 'points', String(Math.min(5, Math.max(1, Number(item.points) || 1))));
        } else if (nextType === 'matching') {
            const pairs = Array.isArray(curDetails.pairs) && curDetails.pairs.length >= 2
                ? curDetails.pairs
                : [{ prompt: '', answer: '' }, { prompt: '', answer: '' }, { prompt: '', answer: '' }];
            const perPair = Math.max(1, Math.min(5, Number(curDetails.pointsPerPair) || 1));
            nextDetails.pairs = pairs;
            nextDetails.distractors = Array.isArray(curDetails.distractors) ? curDetails.distractors : [];
            nextDetails.pointsPerPair = perPair;
            onUpdateItem(item.id, 'points', String(pairs.length * perPair));
        } else if (nextType === 'enumeration') {
            const answers = Array.isArray(curDetails.answers) && curDetails.answers.length >= 2
                ? curDetails.answers
                : ['', '', ''];
            const perAns = Math.max(1, Math.min(5, Number(curDetails.pointsPerAnswer) || 1));
            nextDetails.answers = answers;
            nextDetails.anyOrder = curDetails.anyOrder !== false;
            nextDetails.pointsPerAnswer = perAns;
            onUpdateItem(item.id, 'points', String(answers.length * perAns));
        }
        onUpdateItem(item.id, 'itemType', nextType);
        onUpdateItem(item.id, 'details', nextDetails);
    };

    const handleObjPtsChange = (item, rawVal) => {
        const digits = rawVal.replace(/[^0-9]/g, '');
        if (digits === '') {
            onUpdateItem(item.id, 'points', '');
            return;
        }
        const clamped = Math.min(5, Math.max(0, parseInt(digits, 10) || 0));
        onUpdateItem(item.id, 'points', String(clamped));
    };

    const handleTaskDirectPtsChange = (item, rawVal) => {
        const digits = rawVal.replace(/[^0-9]/g, '');
        if (digits === '') {
            onUpdateItem(item.id, 'points', '');
            return;
        }
        const clamped = Math.min(100, Math.max(0, parseInt(digits, 10) || 0));
        onUpdateItem(item.id, 'points', String(clamped));
    };

    const renderIssueBanner = (itemId) => {
        const issues = itemIssuesById[itemId];
        if (!issues || issues.length === 0) return null;
        return (
            <div className={styles.itemIssueBar} role="status">
                <AlertCircle size={13} style={{ flexShrink: 0 }} />
                <span>{issues.join(' · ')}</span>
            </div>
        );
    };

    const renderCardActionButtons = (item, idx, total, label) => {
        if (readOnly) return null;
        return (
            <div className={styles.cardActionGroup}>
                {onReorderItem && total > 1 && (
                    <>
                        <button
                            type="button"
                            className={styles.subtleIconBtn}
                            disabled={idx === 0}
                            onClick={() => onReorderItem(item.id, -1)}
                            title="Move up"
                            aria-label={`Move ${label} up`}
                        >
                            <ArrowUp size={13} />
                        </button>
                        <button
                            type="button"
                            className={styles.subtleIconBtn}
                            disabled={idx === total - 1}
                            onClick={() => onReorderItem(item.id, 1)}
                            title="Move down"
                            aria-label={`Move ${label} down`}
                        >
                            <ArrowDown size={13} />
                        </button>
                    </>
                )}
                {onDuplicateItem && (
                    <button
                        type="button"
                        className={styles.subtleIconBtn}
                        onClick={() => onDuplicateItem(item.id)}
                        title={`Duplicate ${label}`}
                        aria-label={`Duplicate ${label}`}
                    >
                        <Copy size={13} />
                    </button>
                )}
                <button
                    type="button"
                    className={styles.delBtn}
                    onClick={() => onDeleteItem(item.id, label)}
                    title={`Delete ${label}`}
                    aria-label={`Delete ${label}`}
                >
                    <Trash2 size={14} />
                </button>
            </div>
        );
    };

    // Render objective questions cleanly in order without auto-inventing test sections
    const renderObjectiveList = () => builderItems.map((item, idx) => renderObjectiveCard(item, idx));

    const renderObjectiveCard = (item, idx) => {
        const itemKey = item._clientKey || item.id;
        const itemType = OBJECTIVE_ITEM_TYPES.some(t => t.value === item.itemType) ? item.itemType : 'multiple_choice';
        const details = item.details || {};
        const choices = Array.isArray(details.choices) && details.choices.length >= 2
            ? details.choices.slice(0, 6)
            : ['', '', '', ''];
        const hasIssues = (itemIssuesById[item.id] || []).length > 0;

        const trimmedChoices = choices.map(c => String(c || '').trim().toLowerCase());
        const dupCounts = {};
        trimmedChoices.forEach(c => { if (c) dupCounts[c] = (dupCounts[c] || 0) + 1; });

        const isAiItem = Boolean(details.isAiSuggested);
        const isAutoPtsType = itemType === 'matching' || itemType === 'enumeration';

        // Accepted answers list for Identification
        const acceptedAnswers = Array.isArray(details.acceptedAnswers) && details.acceptedAnswers.length > 0
            ? details.acceptedAnswers
            : (details.answerKey ? [details.answerKey] : []);

        const addAcceptedAnswer = (raw) => {
            const clean = String(raw || '').trim();
            if (!clean) return;
            if (acceptedAnswers.some(a => a.toLowerCase() === clean.toLowerCase())) {
                setChipDraftById(prev => ({ ...prev, [itemKey]: '' }));
                return;
            }
            const next = [...acceptedAnswers, clean];
            updateDetails(item, { acceptedAnswers: next, answerKey: next[0] || '' });
            setChipDraftById(prev => ({ ...prev, [itemKey]: '' }));
        };

        const removeAcceptedAnswer = (idxToRemove) => {
            const next = acceptedAnswers.filter((_, i) => i !== idxToRemove);
            updateDetails(item, { acceptedAnswers: next, answerKey: next[0] || '' });
        };

        // Matching helpers
        const pairs = Array.isArray(details.pairs) && details.pairs.length >= 2
            ? details.pairs
            : [{ prompt: '', answer: '' }, { prompt: '', answer: '' }];
        const distractors = Array.isArray(details.distractors) ? details.distractors : [];
        const pointsPerPair = Math.max(1, Math.min(5, Number(details.pointsPerPair) || 1));

        const commitMatching = (nextPairs, nextPerPair = pointsPerPair, nextDistractors = distractors) => {
            onUpdateItem(item.id, 'details', {
                ...(item.details || {}),
                pairs: nextPairs,
                distractors: nextDistractors,
                pointsPerPair: nextPerPair
            });
            onUpdateItem(item.id, 'points', String(nextPairs.length * nextPerPair));
        };

        // Enumeration helpers
        const enumAnswers = Array.isArray(details.answers) && details.answers.length >= 2
            ? details.answers
            : ['', ''];
        const pointsPerAnswer = Math.max(1, Math.min(5, Number(details.pointsPerAnswer) || 1));

        const commitEnumeration = (nextAnswers, nextPerAns = pointsPerAnswer, nextAnyOrder = details.anyOrder !== false) => {
            onUpdateItem(item.id, 'details', {
                ...(item.details || {}),
                answers: nextAnswers,
                anyOrder: nextAnyOrder,
                pointsPerAnswer: nextPerAns
            });
            onUpdateItem(item.id, 'points', String(nextAnswers.length * nextPerAns));
        };

        return (
            <div
                key={item._clientKey || item.id}
                className={`${styles.itemCard} ${isAiItem ? styles.aiSuggestedItemCard : ''} ${hasIssues ? styles.itemCardIncomplete : ''}`}
                data-item-id={item.id}
                data-co={coData?.co}
                data-ilo={iloData?.id}
                data-cog={item.cognitiveLevel}
            >
                <div className={styles.itemCardHeader}>
                    <span className={styles.itemNumberWrap}>
                        <span className={styles.itemNumber}>Item {idx + 1}</span>
                        {isAiItem && (
                            <span className={styles.aiItemBadge} title="Generated with AI — you can edit freely">
                                <GeminiStar size={10} /> AI-assisted
                            </span>
                        )}
                        {details.referenceSource?.title && (
                            <span className={styles.referenceBadge} title={`Based on: ${formatReferenceSource(details.referenceSource)}`}>
                                {formatReferenceSource(details.referenceSource)}
                            </span>
                        )}
                    </span>

                    <div className={styles.itemHeaderControls}>
                        {isAutoPtsType ? (
                            <span className={styles.ptsAutoPill} title="Auto-calculated from item count × points each">
                                {Number(item.points) || 0} {Number(item.points) === 1 ? 'point' : 'points'}
                            </span>
                        ) : (
                            <label className={styles.ptsWrap} title="1 to 5 points max per objective question">
                                <span className={styles.ptsUnitLabel}>Points:</span>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    className={styles.ptsInput}
                                    readOnly={readOnly}
                                    value={item.points}
                                    aria-label="Points (1 to 5 max)"
                                    onChange={e => handleObjPtsChange(item, e.target.value)}
                                    placeholder="1"
                                />
                            </label>
                        )}

                        <select
                            className={styles.inlineSelect}
                            value={itemType}
                            disabled={readOnly}
                            aria-label="Item type"
                            onChange={e => handleItemTypeChange(item, e.target.value)}
                        >
                            {WRITTEN_ITEM_TYPES.map(t => (
                                <option key={t.value} value={t.value}>{t.label}</option>
                            ))}
                        </select>

                        <select
                            className={styles.inlineSelect}
                            value={item.cognitiveLevel || ''}
                            disabled={readOnly}
                            aria-label="Cognitive level"
                            onChange={e => onUpdateItem(item.id, 'cognitiveLevel', e.target.value)}
                        >
                            <option value="">Select level…</option>
                            {allowedLevels.map(lvl => (
                                <option key={lvl} value={lvl}>{lvl}</option>
                            ))}
                        </select>

                        {renderCardActionButtons(item, idx, builderItems.length, `Item ${idx + 1}`)}
                    </div>
                </div>

                <div className={styles.itemCardBody}>
                    <AutoResizeTextarea
                        className={styles.textarea}
                        rows={1}
                        readOnly={readOnly}
                        value={item.instruction || ''}
                        onChange={e => onUpdateItem(item.id, 'instruction', e.target.value)}
                        placeholder={
                            itemType === 'matching'
                                ? 'Write instructions or a heading for this matching set…'
                                : itemType === 'enumeration'
                                    ? 'e.g., List three core principles of human-computer interaction…'
                                    : 'Write your question here…'
                        }
                    />

                    {/* MULTIPLE CHOICE (2–6 variable choices) */}
                    {itemType === 'multiple_choice' && (
                        <div>
                            {(!details.answerKey || (!readOnly && choices.length < 6)) && (
                                <div className={styles.fieldHintRow}>
                                    {!details.answerKey ? (
                                        <span className={styles.fieldHint}>Select a letter to set the answer key</span>
                                    ) : (
                                        <span />
                                    )}
                                    {!readOnly && choices.length < 6 && (
                                        <button
                                            type="button"
                                            className={styles.quietLinkBtn}
                                            onClick={() => updateDetails(item, { choices: [...choices, ''] })}
                                        >
                                            <Plus size={12} /> Add choice
                                        </button>
                                    )}
                                </div>
                            )}
                            <div className={styles.choicesGrid}>
                                {choices.map((ch, ci) => {
                                    const letter = LETTERS[ci];
                                    const isKey = String(details.answerKey || '').toUpperCase() === letter;
                                    const isDup = Boolean(trimmedChoices[ci] && dupCounts[trimmedChoices[ci]] > 1);
                                    return (
                                        <div key={ci} className={styles.choiceRow}>
                                            <button
                                                type="button"
                                                disabled={readOnly}
                                                className={`${styles.choiceKeyBtn} ${isKey ? styles.choiceKeyActive : ''}`}
                                                title={isKey ? 'Correct answer' : `Mark ${letter} as correct`}
                                                aria-pressed={isKey}
                                                onClick={() => updateDetails(item, { answerKey: letter })}
                                            >
                                                {letter}
                                            </button>
                                            <AutoResizeTextarea
                                                rows={1}
                                                className={`${styles.textarea} ${styles.compactTextarea} ${isDup ? styles.textInputWarn : ''}`}
                                                readOnly={readOnly}
                                                value={ch}
                                                placeholder={`Choice ${letter}`}
                                                onChange={e => {
                                                    const next = [...choices];
                                                    next[ci] = e.target.value;
                                                    updateDetails(item, { choices: next });
                                                }}
                                            />
                                            {!readOnly && choices.length > 2 && (
                                                <button
                                                    type="button"
                                                    className={styles.choiceRemoveBtn}
                                                    title={`Remove choice ${letter}`}
                                                    aria-label={`Remove choice ${letter}`}
                                                    onClick={() => {
                                                        const next = choices.filter((_, i) => i !== ci);
                                                        const keyIdx = LETTERS.indexOf(String(details.answerKey || '').toUpperCase());
                                                        let nextKey = details.answerKey || 'A';
                                                        if (keyIdx === ci) nextKey = '';
                                                        else if (keyIdx > ci) nextKey = LETTERS[keyIdx - 1];
                                                        updateDetails(item, { choices: next, answerKey: nextKey });
                                                    }}
                                                >
                                                    <X size={12} />
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* TRUE / FALSE (with Modified True/False support) */}
                    {itemType === 'true_false' && (
                        <div className={styles.tfStack}>
                            <div className={styles.answerRow}>
                                <span className={styles.answerLabel}>Correct answer:</span>
                                <div className={styles.tfGroup}>
                                    {['True', 'False'].map(opt => (
                                        <button
                                            key={opt}
                                            type="button"
                                            disabled={readOnly}
                                            aria-pressed={details.answerKey === opt}
                                            className={`${styles.tfBtn} ${details.answerKey === opt ? styles.tfBtnActive : ''}`}
                                            onClick={() => updateDetails(item, { choices: ['True', 'False'], answerKey: opt })}
                                        >
                                            {opt}
                                        </button>
                                    ))}
                                </div>
                                <label className={styles.inlineToggleCheck}>
                                    <input
                                        type="checkbox"
                                        disabled={readOnly}
                                        checked={Boolean(details.tfModified)}
                                        onChange={e => {
                                            const nextMod = e.target.checked;
                                            if (!nextMod) {
                                                updateDetails(item, { tfModified: false, tfSplitPoints: false });
                                                if (details.tfSplitPoints && Number(item.points) === 2) {
                                                    onUpdateItem(item.id, 'points', '1');
                                                }
                                            } else {
                                                updateDetails(item, { tfModified: true });
                                            }
                                        }}
                                    />
                                    <span>Modified (student corrects False)</span>
                                </label>
                            </div>

                            {details.tfModified && details.answerKey === 'False' && (
                                <div className={styles.modifiedCorrectionRow}>
                                    <span className={styles.answerLabel}>Correction:</span>
                                    <AutoResizeTextarea
                                        rows={1}
                                        className={`${styles.textarea} ${styles.compactTextarea}`}
                                        style={{ flex: 1, minWidth: 0 }}
                                        readOnly={readOnly}
                                        value={details.correction || ''}
                                        placeholder="Word or phrase that makes the statement true"
                                        onChange={e => updateDetails(item, { correction: e.target.value })}
                                    />
                                    <label className={styles.inlineToggleCheck} title="Award 1 pt for identifying False + 1 pt for the correction">
                                        <input
                                            type="checkbox"
                                            disabled={readOnly}
                                            checked={Boolean(details.tfSplitPoints)}
                                            onChange={e => {
                                                const split = e.target.checked;
                                                updateDetails(item, { tfSplitPoints: split });
                                                if (split && Number(item.points) < 2) {
                                                    onUpdateItem(item.id, 'points', '2');
                                                } else if (!split && Number(item.points) === 2) {
                                                    onUpdateItem(item.id, 'points', '1');
                                                }
                                            }}
                                        />
                                        <span>+1 pt for correction</span>
                                    </label>
                                </div>
                            )}
                        </div>
                    )}

                    {/* IDENTIFICATION (Accepted Answer Chips) */}
                    {itemType === 'identification' && (
                        <div className={styles.idAnswerBox}>
                            <div className={styles.fieldHintRow}>
                                <span className={styles.answerLabel}>Accepted answers</span>
                                <span className={styles.fieldHint}>Case-insensitive</span>
                            </div>
                            <div className={styles.chipsWrap}>
                                {acceptedAnswers.map((ans, ai) => (
                                    <span key={ai} className={`${styles.answerChip} ${ai === 0 ? styles.answerChipPrimary : ''}`}>
                                        <span>{ans}</span>
                                        {!readOnly && (
                                            <button
                                                type="button"
                                                className={styles.chipDelBtn}
                                                onClick={() => removeAcceptedAnswer(ai)}
                                                aria-label={`Remove accepted answer ${ans}`}
                                            >
                                                <X size={11} />
                                            </button>
                                        )}
                                    </span>
                                ))}
                                {!readOnly && (
                                    <div className={styles.chipInputWrap}>
                                        <input
                                            type="text"
                                            className={styles.chipInput}
                                            value={chipDraftById[itemKey] ?? ''}
                                            placeholder={acceptedAnswers.length === 0 ? 'Type expected answer and press Enter…' : 'Add variant (e.g., acronym)…'}
                                            onChange={e => setChipDraftById(prev => ({ ...prev, [itemKey]: e.target.value }))}
                                            onKeyDown={e => {
                                                if (e.key === 'Enter' || e.key === ',') {
                                                    e.preventDefault();
                                                    addAcceptedAnswer(chipDraftById[itemKey]);
                                                }
                                            }}
                                            onBlur={() => {
                                                if ((chipDraftById[itemKey] || '').trim()) {
                                                    addAcceptedAnswer(chipDraftById[itemKey]);
                                                }
                                            }}
                                        />
                                        {(chipDraftById[itemKey] || '').trim() && (
                                            <button
                                                type="button"
                                                className={styles.quietLinkBtn}
                                                onMouseDown={e => { e.preventDefault(); addAcceptedAnswer(chipDraftById[itemKey]); }}
                                            >
                                                Add
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* MATCHING TYPE */}
                    {itemType === 'matching' && (
                        <div className={styles.structuredBox}>
                            <div className={styles.matchingHead}>
                                <span>Column A (Item)</span>
                                <span>Column B (Match)</span>
                                <span></span>
                            </div>
                            {pairs.map((p, pi) => (
                                <div key={pi} className={styles.matchingRow}>
                                    <AutoResizeTextarea
                                        rows={1}
                                        className={`${styles.textarea} ${styles.compactTextarea}`}
                                        readOnly={readOnly}
                                        value={p.prompt || ''}
                                        placeholder={`Item ${pi + 1}`}
                                        onChange={e => {
                                            const next = pairs.map((x, i) => i === pi ? { ...x, prompt: e.target.value } : x);
                                            commitMatching(next);
                                        }}
                                    />
                                    <AutoResizeTextarea
                                        rows={1}
                                        className={`${styles.textarea} ${styles.compactTextarea}`}
                                        readOnly={readOnly}
                                        value={p.answer || ''}
                                        placeholder={`Match ${LETTERS[pi] || pi + 1}`}
                                        onChange={e => {
                                            const next = pairs.map((x, i) => i === pi ? { ...x, answer: e.target.value } : x);
                                            commitMatching(next);
                                        }}
                                    />
                                    {!readOnly && pairs.length > 2 ? (
                                        <button
                                            type="button"
                                            className={styles.delBtn}
                                            onClick={() => commitMatching(pairs.filter((_, i) => i !== pi))}
                                            title="Remove pair"
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    ) : <span />}
                                </div>
                            ))}

                            <div className={styles.distractorBar}>
                                <span className={styles.fieldHint}>Column B distractors (optional):</span>
                                <div className={styles.chipsWrap}>
                                    {distractors.map((d, di) => (
                                        <span key={di} className={styles.answerChip}>
                                            <span>{d}</span>
                                            {!readOnly && (
                                                <button
                                                    type="button"
                                                    className={styles.chipDelBtn}
                                                    aria-label={`Remove distractor ${d}`}
                                                    onClick={() => commitMatching(pairs, pointsPerPair, distractors.filter((_, i) => i !== di))}
                                                >
                                                    <X size={11} />
                                                </button>
                                            )}
                                        </span>
                                    ))}
                                    {!readOnly && (
                                        <div className={styles.chipInputWrap}>
                                            <input
                                                type="text"
                                                className={styles.chipInput}
                                                value={distractorDraftById[itemKey] ?? ''}
                                                placeholder="Add distractor + Enter…"
                                                onChange={e => setDistractorDraftById(prev => ({ ...prev, [itemKey]: e.target.value }))}
                                                onKeyDown={e => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        const v = (distractorDraftById[itemKey] || '').trim();
                                                        if (v) {
                                                            if (!distractors.some(d => d.toLowerCase() === v.toLowerCase())) {
                                                                commitMatching(pairs, pointsPerPair, [...distractors, v]);
                                                            }
                                                            setDistractorDraftById(prev => ({ ...prev, [itemKey]: '' }));
                                                        }
                                                    }
                                                }}
                                                onBlur={() => {
                                                    const v = (distractorDraftById[itemKey] || '').trim();
                                                    if (v) {
                                                        if (!distractors.some(d => d.toLowerCase() === v.toLowerCase())) {
                                                            commitMatching(pairs, pointsPerPair, [...distractors, v]);
                                                        }
                                                        setDistractorDraftById(prev => ({ ...prev, [itemKey]: '' }));
                                                    }
                                                }}
                                            />
                                            {(distractorDraftById[itemKey] || '').trim() && (
                                                <button
                                                    type="button"
                                                    className={styles.quietLinkBtn}
                                                    onMouseDown={e => {
                                                        e.preventDefault();
                                                        const v = (distractorDraftById[itemKey] || '').trim();
                                                        if (v) {
                                                            if (!distractors.some(d => d.toLowerCase() === v.toLowerCase())) {
                                                                commitMatching(pairs, pointsPerPair, [...distractors, v]);
                                                            }
                                                            setDistractorDraftById(prev => ({ ...prev, [itemKey]: '' }));
                                                        }
                                                    }}
                                                >
                                                    Add
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className={styles.rubricFooter}>
                                {!readOnly ? (
                                    <button
                                        type="button"
                                        className={styles.quietLinkBtn}
                                        onClick={() => commitMatching([...pairs, { prompt: '', answer: '' }])}
                                    >
                                        <Plus size={13} /> Add pair
                                    </button>
                                ) : <span />}
                                <label className={styles.ptsWrap}>
                                    <span className={styles.ptsUnitLabel}>Points per pair:</span>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        className={styles.ptsInput}
                                        readOnly={readOnly}
                                        value={pointsPerPair}
                                        aria-label="Points per matching pair (1 to 5)"
                                        onChange={e => {
                                            const raw = e.target.value.replace(/[^0-9]/g, '');
                                            commitMatching(pairs, Math.max(1, Math.min(5, parseInt(raw, 10) || 1)));
                                        }}
                                    />
                                </label>
                            </div>
                        </div>
                    )}

                    {/* ENUMERATION */}
                    {itemType === 'enumeration' && (
                        <div className={styles.structuredBox}>
                            <div className={styles.enumList}>
                                {enumAnswers.map((ans, ei) => (
                                    <div key={ei} className={styles.enumRow}>
                                        <span className={styles.enumNum}>{ei + 1}.</span>
                                        <AutoResizeTextarea
                                            rows={1}
                                            className={`${styles.textarea} ${styles.compactTextarea}`}
                                            readOnly={readOnly}
                                            value={ans}
                                            placeholder={`Expected answer ${ei + 1}`}
                                            onChange={e => {
                                                const next = enumAnswers.map((x, i) => i === ei ? e.target.value : x);
                                                commitEnumeration(next);
                                            }}
                                        />
                                        {!readOnly && enumAnswers.length > 2 && (
                                            <button
                                                type="button"
                                                className={styles.delBtn}
                                                onClick={() => commitEnumeration(enumAnswers.filter((_, i) => i !== ei))}
                                                title="Remove answer"
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                            <div className={styles.rubricFooter}>
                                {!readOnly ? (
                                    <button
                                        type="button"
                                        className={styles.quietLinkBtn}
                                        onClick={() => commitEnumeration([...enumAnswers, ''])}
                                    >
                                        <Plus size={13} /> Add answer
                                    </button>
                                ) : <span />}
                                <div className={styles.rubricFooterRight}>
                                    <label className={styles.inlineToggleCheck}>
                                        <input
                                            type="checkbox"
                                            disabled={readOnly}
                                            checked={details.anyOrder !== false}
                                            onChange={e => commitEnumeration(enumAnswers, pointsPerAnswer, e.target.checked)}
                                        />
                                        <span>Any order accepted</span>
                                    </label>
                                    <label className={styles.ptsWrap}>
                                        <span className={styles.ptsUnitLabel}>Points each:</span>
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            className={styles.ptsInput}
                                            readOnly={readOnly}
                                            value={pointsPerAnswer}
                                            aria-label="Points per enumeration answer (1 to 5)"
                                            onChange={e => {
                                                const raw = e.target.value.replace(/[^0-9]/g, '');
                                                commitEnumeration(enumAnswers, Math.max(1, Math.min(5, parseInt(raw, 10) || 1)));
                                            }}
                                        />
                                    </label>
                                </div>
                            </div>
                        </div>
                    )}

                    {renderIssueBanner(item.id)}
                </div>
            </div>
        );
    };

    const renderTaskCard = (item, idx) => {
        const details = item.details || {};
        const isLegacyCriterion = item.itemType === 'rubric_criterion' && !Array.isArray(details.criteria);
        const scoringMethod = TASK_SCORING_METHODS.some(m => m.value === details.scoringMethod)
            ? details.scoringMethod
            : 'analytic';
        const instructionMode = details.instructionMode === 'file' ? 'file' : 'text';

        // Shared rubric support: if rubricRef points to another Task in builderItems, mirror its rubric!
        const refTask = details.rubricRef
            ? builderItems.find(t => String(t.id) === String(details.rubricRef) && String(t.id) !== String(item.id))
            : null;
        const effectiveDetails = refTask ? (refTask.details || {}) : details;
        const effectiveScoringMethod = refTask
            ? (effectiveDetails.scoringMethod || 'analytic')
            : scoringMethod;

        const criteria = isLegacyCriterion
            ? [{
                name: item.instruction || 'Criterion',
                description: details.criteriaDescription || '',
                points: Number(item.points) || 0,
                levels: Array.isArray(details.levels) ? details.levels : DEFAULT_LEVELS(3)
            }]
            : (Array.isArray(effectiveDetails.criteria) ? effectiveDetails.criteria : []);

        const itemKey = item._clientKey || item.id;
        const showMatrix = Boolean(expandedLevelsByTask[itemKey]);
        const promptValue = isLegacyCriterion ? (details.taskPrompt || '') : (item.instruction || '');
        const hasIssues = (itemIssuesById[item.id] || []).length > 0;
        const rawScale = Number(effectiveDetails.scaleLevels) || (criteria[0]?.levels?.length) || (effectiveDetails.holisticLevels?.length) || 3;
        const scaleCount = [3, 4, 5].includes(rawScale) ? rawScale : 3;
        const defaultScaleHeaders = getScaleLabels(scaleCount);
        const scaleHeaders = resolveScaleHeaders(criteria, scaleCount, effectiveDetails.scaleHeaderLabels);

        const holisticLevels = Array.isArray(effectiveDetails.holisticLevels) && effectiveDetails.holisticLevels.length > 0
            ? effectiveDetails.holisticLevels
            : buildDefaultHolisticLevels(Number(item.points) || 6, scaleCount);

        const instructionAtt = details.instructionAttachmentId
            ? attachmentsById[Number(details.instructionAttachmentId)]
            : null;
        const rubricAtt = details.rubricAttachmentId
            ? attachmentsById[Number(details.rubricAttachmentId)]
            : null;

        // All configured rubrics across the TOS (excluding this task) available for independent copy
        const copyableRubrics = (tosRubricSources || []).filter(src => String(src.id) !== String(item.id));

        const commitCriteria = (nextCriteria, extraDetailsPatch = null) => {
            if (isLegacyCriterion) {
                onUpdateItem(item.id, 'itemType', 'non_objective_task');
                onUpdateItem(item.id, 'instruction', promptValue);
            }
            const total = sumRubricCriteriaPoints(nextCriteria);
            onUpdateItem(item.id, 'details', {
                ...(item.details || {}),
                ...(extraDetailsPatch || {}),
                criteria: nextCriteria
            });
            onUpdateItem(item.id, 'points', String(total));
            // Sync any tasks that share this task's rubric
            builderItems.forEach(other => {
                if (String(other.details?.rubricRef) === String(item.id)) {
                    onUpdateItem(other.id, 'points', String(total));
                }
            });
        };

        const commitHolistic = (nextLevels, extraPatch = null) => {
            const maxPts = Math.max(...nextLevels.map(l => Number(l.points) || 0), 0);
            onUpdateItem(item.id, 'details', {
                ...(item.details || {}),
                ...(extraPatch || {}),
                holisticLevels: nextLevels
            });
            onUpdateItem(item.id, 'points', String(maxPts));
            builderItems.forEach(other => {
                if (String(other.details?.rubricRef) === String(item.id)) {
                    onUpdateItem(other.id, 'points', String(maxPts));
                }
            });
        };

        const handleScaleChange = (nextScale) => {
            if (readOnly || nextScale === scaleCount) return;
            const nextDefaultHeaders = getScaleLabels(nextScale);
            if (scoringMethod === 'holistic') {
                const curMax = Math.max(...holisticLevels.map(l => Number(l.points) || 0), Number(item.points) || 6);
                const defaults = buildDefaultHolisticLevels(curMax, nextScale);
                const prevMap = new Map(holisticLevels.map(l => [String(l.label).toLowerCase(), l]));
                const resized = defaults.map((d, idx) => {
                    const old = prevMap.get(d.label.toLowerCase()) || holisticLevels[idx];
                    return old ? { ...d, desc: old.desc || '' } : d;
                });
                commitHolistic(resized, { scaleLevels: nextScale });
                return;
            }
            const resized = criteria.map(c => ({
                ...c,
                levels: normalizeCriteriaLevels(c.levels, nextScale, nextDefaultHeaders)
            }));
            commitCriteria(resized, { scaleLevels: nextScale, scaleHeaderLabels: nextDefaultHeaders });
        };

        const handleScaleHeaderRename = (headerIdx, nextLabel) => {
            if (readOnly) return;
            const nextHeaders = scaleHeaders.map((h, i) => (i === headerIdx ? nextLabel : h));
            const nextCriteria = criteria.map(c => ({
                ...c,
                levels: normalizeCriteriaLevels(c.levels, scaleCount, nextHeaders)
            }));
            commitCriteria(nextCriteria, { scaleHeaderLabels: nextHeaders });
        };

        const handleScoringMethodChange = (nextMethod) => {
            if (readOnly) return;
            const patch = { scoringMethod: nextMethod, rubricRef: null };
            const taskPts = Math.max(1, Number(item.points) || 6);
            if (nextMethod === 'analytic') {
                let curCrits = Array.isArray(details.criteria) && details.criteria.length > 0
                    ? rescaleCriteriaToTotal(details.criteria, taskPts)
                    : null;
                if (!curCrits) {
                    const critCount = taskPts >= 3 ? 3 : taskPts === 2 ? 2 : 1;
                    const ptsArr = splitPointsEvenly(taskPts, critCount);
                    const defaultNames = ['Conceptual Accuracy', 'Execution & Completeness', 'Clarity & Organization'];
                    curCrits = ptsArr.map((p, i) => ({
                        name: defaultNames[i] || `Criterion ${i + 1}`,
                        description: '',
                        points: p,
                        levels: []
                    }));
                }
                patch.criteria = curCrits;
                onUpdateItem(item.id, 'details', { ...details, ...patch });
                onUpdateItem(item.id, 'points', String(sumRubricCriteriaPoints(curCrits)));
            } else if (nextMethod === 'holistic') {
                const curHol = Array.isArray(details.holisticLevels) && details.holisticLevels.length > 0
                    ? rescaleHolisticToMax(details.holisticLevels, taskPts, scaleCount)
                    : buildDefaultHolisticLevels(taskPts, scaleCount);
                patch.holisticLevels = curHol;
                onUpdateItem(item.id, 'details', { ...details, ...patch });
                onUpdateItem(item.id, 'points', String(Math.max(...curHol.map(l => Number(l.points) || 0), 1)));
            } else if (nextMethod === 'points_guide') {
                patch.showAnswerGuide = true;
                onUpdateItem(item.id, 'details', { ...details, ...patch });
            } else {
                onUpdateItem(item.id, 'details', { ...details, ...patch });
            }
        };

        const handleClearRubric = () => {
            if (readOnly) return;
            onUpdateItem(item.id, 'details', {
                ...details,
                scoringMethod: 'points_guide',
                showAnswerGuide: false,
                rubricRef: null,
                answerGuide: ''
            });
        };

        const handleCopyRubricFromSource = (src) => {
            if (readOnly || !src) return;
            const sd = src.details || {};
            const sm = src.scoringMethod || sd.scoringMethod || 'analytic';
            setOpenCopyMenuId(null);

            if (sm === 'analytic') {
                const clonedCriteria = JSON.parse(JSON.stringify(sd.criteria || []));
                const nextScale = Number(sd.scaleLevels) || (clonedCriteria[0]?.levels?.length) || 3;
                const nextHeaders = resolveScaleHeaders(clonedCriteria, nextScale, sd.scaleHeaderLabels);
                onUpdateItem(item.id, 'details', {
                    ...details,
                    scoringMethod: 'analytic',
                    rubricRef: null,
                    scaleLevels: nextScale,
                    scaleHeaderLabels: nextHeaders,
                    criteria: clonedCriteria
                });
                onUpdateItem(item.id, 'points', String(sumRubricCriteriaPoints(clonedCriteria)));
                return;
            }
            if (sm === 'holistic') {
                const clonedLevels = JSON.parse(JSON.stringify(sd.holisticLevels || []));
                const nextScale = Number(sd.scaleLevels) || clonedLevels.length || 3;
                const maxPts = Math.max(...clonedLevels.map(l => Number(l.points) || 0), 1);
                onUpdateItem(item.id, 'details', {
                    ...details,
                    scoringMethod: 'holistic',
                    rubricRef: null,
                    scaleLevels: nextScale,
                    holisticLevels: clonedLevels
                });
                onUpdateItem(item.id, 'points', String(maxPts));
                return;
            }
            if (sm === 'rubric_file') {
                onUpdateItem(item.id, 'details', {
                    ...details,
                    scoringMethod: 'rubric_file',
                    rubricRef: null,
                    rubricAttachmentId: sd.rubricAttachmentId || null
                });
                if (!Number(item.points) && src.points > 0) {
                    onUpdateItem(item.id, 'points', String(src.points));
                }
            }
        };

        const handleUploadForTask = async (file, role) => {
            if (!onUploadTaskFile) return;
            const key = `${item.id}_${role}`;
            setUploadingKey(key);
            try {
                const att = await onUploadTaskFile(file, role);
                if (att?.id) {
                    if (role === 'task_instructions') {
                        updateDetails(item, { instructionMode: 'file', instructionAttachmentId: att.id });
                    } else {
                        updateDetails(item, { scoringMethod: 'rubric_file', rubricAttachmentId: att.id });
                    }
                }
            } finally {
                setUploadingKey('');
            }
        };

        const handleRemoveTaskAttachment = async (role) => {
            const attId = role === 'task_instructions' ? details.instructionAttachmentId : details.rubricAttachmentId;
            if (role === 'task_instructions') {
                updateDetails(item, { instructionAttachmentId: null });
            } else {
                updateDetails(item, { rubricAttachmentId: null });
            }
            if (attId && onRemoveTaskFile) {
                await onRemoveTaskFile(attId);
            }
        };

        const handleRemoveCriterion = (ci) => {
            const prevCriteria = criteria;
            const removed = criteria[ci];
            const next = criteria.filter((_, i) => i !== ci);
            const targetItemId = item.id;
            commitCriteria(next);
            if (onUndoableAction) {
                onUndoableAction(
                    `Removed criterion "${removed?.name || `#${ci + 1}`}"`,
                    () => {
                        const latestList = builderItemsRef.current || [];
                        const latestItem = latestList.find(x => x.id === targetItemId);
                        if (!latestItem) return;
                        const total = sumRubricCriteriaPoints(prevCriteria);
                        onUpdateItem(targetItemId, 'details', {
                            ...(latestItem.details || {}),
                            criteria: prevCriteria
                        });
                        onUpdateItem(targetItemId, 'points', String(total));
                        latestList.forEach(other => {
                            if (String(other.details?.rubricRef) === String(targetItemId)) {
                                onUpdateItem(other.id, 'points', String(total));
                            }
                        });
                    }
                );
            }
        };

        const isAiItem = Boolean(details.isAiSuggested);
        const directPtsEditable = !refTask && (scoringMethod === 'rubric_file' || scoringMethod === 'points_guide');

        return (
            <div
                key={item._clientKey || item.id}
                className={`${styles.itemCard} ${isAiItem ? styles.aiSuggestedItemCard : ''} ${hasIssues ? styles.itemCardIncomplete : ''}`}
                data-item-id={item.id}
                data-co={coData?.co}
                data-ilo={iloData?.id}
                data-cog={item.cognitiveLevel}
            >
                <div className={styles.itemCardHeader}>
                    <span className={styles.itemNumberWrap}>
                        <span className={styles.itemNumber}>Item {idx + 1}</span>
                        {isAiItem && (
                            <span className={styles.aiItemBadge} title="Generated with AI — you can edit freely">
                                <GeminiStar size={10} /> AI-assisted
                            </span>
                        )}
                        {details.referenceSource?.title && (
                            <span className={styles.referenceBadge} title={`Based on: ${formatReferenceSource(details.referenceSource)}`}>
                                {formatReferenceSource(details.referenceSource)}
                            </span>
                        )}
                    </span>

                    <div className={styles.itemHeaderControls}>
                        {directPtsEditable ? (
                            <label className={styles.ptsWrap}>
                                <span className={styles.ptsUnitLabel}>Points:</span>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    className={styles.ptsInput}
                                    readOnly={readOnly}
                                    value={item.points}
                                    aria-label="Item total points"
                                    onChange={e => handleTaskDirectPtsChange(item, e.target.value)}
                                    placeholder="5"
                                />
                            </label>
                        ) : (
                            <span className={styles.ptsAutoPill} title={refTask ? 'Synced with shared rubric' : 'Auto-summed from rubric'}>
                                {Number(item.points) || 0} {Number(item.points) === 1 ? 'point' : 'points'}
                            </span>
                        )}

                        <select
                            className={styles.inlineSelect}
                            value={isEssayItemType(item.itemType) ? 'essay' : 'non_objective_task'}
                            disabled={readOnly}
                            aria-label="Item type"
                            onChange={e => handleItemTypeChange(item, e.target.value)}
                        >
                            {WRITTEN_ITEM_TYPES.map(t => (
                                <option key={t.value} value={t.value}>{t.label}</option>
                            ))}
                        </select>

                        <select
                            className={styles.inlineSelect}
                            value={item.cognitiveLevel || ''}
                            disabled={readOnly}
                            aria-label="Cognitive level"
                            onChange={e => onUpdateItem(item.id, 'cognitiveLevel', e.target.value)}
                        >
                            <option value="">Select level…</option>
                            {allowedLevels.map(lvl => (
                                <option key={lvl} value={lvl}>{lvl}</option>
                            ))}
                        </select>

                        {renderCardActionButtons(item, idx, builderItems.length, `Item ${idx + 1}`)}
                    </div>
                </div>

                <div className={styles.itemCardBody}>
                    {(() => {
                        const isEssayCard = isEssayItemType(item.itemType);
                        return (
                            <>
                                {(!isEssayCard || Boolean(details.title)) && (
                                    <AutoResizeTextarea
                                        rows={1}
                                        className={styles.titleInput}
                                        readOnly={readOnly}
                                        value={details.title || ''}
                                        placeholder={isEssayCard ? 'Essay title (optional)' : 'Task / output title (optional)'}
                                        onChange={e => updateDetails(item, { title: e.target.value })}
                                    />
                                )}

                                <div className={styles.taskSubBlock}>
                                    <div className={styles.subBlockHeader}>
                                        <span className={styles.subBlockLabel}>{isEssayCard ? 'Essay Question' : 'Instructions'}</span>
                                        {!readOnly && !isEssayCard && (
                                            <div className={styles.miniSeg} role="group" aria-label="Instruction input mode">
                                                <button
                                                    type="button"
                                                    className={`${styles.miniSegBtn} ${instructionMode === 'text' ? styles.miniSegBtnActive : ''}`}
                                                    onClick={() => updateDetails(item, { instructionMode: 'text' })}
                                                >
                                                    Write here
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`${styles.miniSegBtn} ${instructionMode === 'file' ? styles.miniSegBtnActive : ''}`}
                                                    onClick={() => updateDetails(item, { instructionMode: 'file' })}
                                                >
                                                    Attach file
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    {!isEssayCard && instructionMode === 'file' ? (
                                        <>
                                            <InlineFileAttach
                                                attachment={instructionAtt}
                                                readOnly={readOnly}
                                                uploading={uploadingKey === `${item.id}_task_instructions`}
                                                placeholder="Attach lab manual, case PDF, or task sheet"
                                                onUploadFile={f => handleUploadForTask(f, 'task_instructions')}
                                                onRemoveFile={() => handleRemoveTaskAttachment('task_instructions')}
                                                alignmentState={instructionAtt ? fileAlignmentById[instructionAtt.id] : null}
                                                alignmentOpen={Boolean(instructionAtt && fileAlignmentOpenById[instructionAtt.id])}
                                                onToggleAlignment={onToggleFileAlignment}
                                                onRecheckAlignment={onRecheckFileAlignment}
                                            />
                                            <AutoResizeTextarea
                                                className={styles.textarea}
                                                rows={1}
                                                readOnly={readOnly}
                                                value={promptValue}
                                                onChange={e => onUpdateItem(item.id, 'instruction', e.target.value)}
                                                placeholder="Optional short summary or note for students…"
                                            />
                                        </>
                                    ) : (
                                        <AutoResizeTextarea
                                            className={styles.textarea}
                                            rows={2}
                                            readOnly={readOnly}
                                            value={promptValue}
                                            onChange={e => {
                                                if (isLegacyCriterion) {
                                                    onUpdateItem(item.id, 'itemType', isEssayCard ? 'essay' : 'non_objective_task');
                                                    onUpdateItem(item.id, 'details', { ...details, criteria });
                                                }
                                                onUpdateItem(item.id, 'instruction', e.target.value);
                                            }}
                                            placeholder={isEssayCard ? 'Write the essay question or instructions…' : 'Describe what students should do or submit…'}
                                        />
                                    )}
                                </div>
                            </>
                        );
                    })()}

                    {/* 3. Optional Rubric / Scoring section (starts uncluttered until user adds a rubric or guide) */}
                    {(() => {
                        const isSimplePointsOnly = !refTask && scoringMethod === 'points_guide' && !details.showAnswerGuide && !String(details.answerGuide || '').trim();
                        return (
                    <div className={styles.taskSubBlock}>
                        <div className={styles.subBlockHeader}>
                            <span className={styles.subBlockLabel}>
                                {isSimplePointsOnly ? 'Rubric / Scoring' : 'Scoring'}
                            </span>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                {!readOnly && !isSimplePointsOnly && !refTask && (
                                    <button
                                        type="button"
                                        className={styles.quietLinkBtn}
                                        onClick={handleClearRubric}
                                        title="Grade by total points only without a rubric or answer guide"
                                    >
                                        {scoringMethod === 'points_guide' ? 'Remove answer guide' : 'Remove rubric'}
                                    </button>
                                )}
                            </div>
                        </div>

                        {refTask ? (
                            <div className={styles.sharedRubricBanner}>
                                <Link2 size={14} style={{ flexShrink: 0 }} />
                                <span>
                                    Sharing scoring rubric from{' '}
                                    <strong>
                                        Item {builderItems.findIndex(t => String(t.id) === String(refTask.id)) + 1}
                                    </strong>{' '}
                                    ({Number(refTask.points) || 0} pts · {effectiveScoringMethod === 'holistic' ? 'Holistic rubric' : effectiveScoringMethod === 'rubric_file' ? 'Rubric file' : `${criteria.length} criteria`}). Edits on that item update this one automatically.
                                </span>
                                {!readOnly && (
                                    <button
                                        type="button"
                                        className={styles.quietLinkBtn}
                                        onClick={() => updateDetails(item, { rubricRef: null })}
                                    >
                                        Unlink
                                    </button>
                                )}
                            </div>
                        ) : isSimplePointsOnly ? (
                            !readOnly ? (
                                <>
                                <div className={styles.optInRubricBar}>
                                    <button
                                        type="button"
                                        className={styles.optInRubricBtn}
                                        onClick={() => handleScoringMethodChange('analytic')}
                                    >
                                        <Plus size={12} /> Analytic rubric
                                    </button>
                                    <button
                                        type="button"
                                        className={styles.optInRubricBtn}
                                        onClick={() => handleScoringMethodChange('holistic')}
                                    >
                                        <Plus size={12} /> Holistic rubric
                                    </button>
                                    <button
                                        type="button"
                                        className={styles.optInRubricBtn}
                                        onClick={() => handleScoringMethodChange('rubric_file')}
                                    >
                                        <Upload size={12} /> Rubric file
                                    </button>
                                    <button
                                        type="button"
                                        className={styles.optInRubricBtn}
                                        onClick={() => handleScoringMethodChange('points_guide')}
                                    >
                                        <Plus size={12} /> Answer guide
                                    </button>
                                    {copyableRubrics.length === 1 && (
                                        <button
                                            type="button"
                                            className={`${styles.optInRubricBtn} ${styles.optInRubricLinkBtn}`}
                                            onClick={() => handleCopyRubricFromSource(copyableRubrics[0])}
                                            title="Copies this rubric so you can edit it independently without affecting the source item"
                                        >
                                            <Copy size={12} /> Copy from {copyableRubrics[0].isSameIlo
                                                ? `Item ${copyableRubrics[0].taskNum}`
                                                : `${copyableRubrics[0].co} · ${copyableRubrics[0].ilo} · Item ${copyableRubrics[0].taskNum}`}
                                        </button>
                                    )}
                                    {copyableRubrics.length > 1 && (
                                        <button
                                            type="button"
                                            className={`${styles.optInRubricBtn} ${styles.optInRubricLinkBtn}`}
                                            aria-expanded={openCopyMenuId === itemKey}
                                            onClick={() => setOpenCopyMenuId(prev => prev === itemKey ? null : itemKey)}
                                            title="Copy a rubric from any item in this TOS and customize it independently"
                                        >
                                            <Copy size={12} /> Copy existing rubric
                                            {openCopyMenuId === itemKey ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                        </button>
                                    )}
                                </div>
                                {openCopyMenuId === itemKey && copyableRubrics.length > 1 && (
                                    <div className={styles.copyRubricPicker} role="menu" aria-label="Choose a rubric to copy">
                                        <div className={styles.copyRubricPickerHint}>
                                            Copies criteria &amp; levels into this item so you can adjust points independently.
                                        </div>
                                        {copyableRubrics.map(src => {
                                            const methodLabel = src.scoringMethod === 'holistic'
                                                ? 'Holistic rubric'
                                                : src.scoringMethod === 'rubric_file'
                                                    ? 'Rubric file'
                                                    : 'Analytic rubric';
                                            return (
                                                <button
                                                    key={`${src.co}_${src.ilo}_${src.id}`}
                                                    type="button"
                                                    role="menuitem"
                                                    className={styles.copyRubricOption}
                                                    onClick={() => handleCopyRubricFromSource(src)}
                                                >
                                                    <div className={styles.copyRubricOptionMain}>
                                                        <span className={styles.copyRubricScope}>
                                                            {src.isSameIlo ? 'This ILO' : `${src.co} · ${src.ilo}`}
                                                        </span>
                                                        <strong className={styles.copyRubricTaskLabel}>
                                                            Item {src.taskNum}{src.title ? ` · ${src.title}` : ''}
                                                        </strong>
                                                    </div>
                                                    <span className={styles.copyRubricMeta}>
                                                        {methodLabel} · {src.points} {src.points === 1 ? 'pt' : 'pts'}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                                </>
                            ) : (
                                <div className={styles.fieldHint}>Graded by total points ({Number(item.points) || 0} pts)</div>
                            )
                        ) : (
                            <>
                                {!readOnly && (
                                    <div className={styles.scoringMethodGrid} role="group" aria-label="Task scoring method">
                                        {TASK_SCORING_METHODS.map(m => (
                                            <button
                                                key={m.value}
                                                type="button"
                                                className={`${styles.scoringMethodBtn} ${scoringMethod === m.value ? styles.scoringMethodBtnActive : ''}`}
                                                onClick={() => handleScoringMethodChange(m.value)}
                                            >
                                                {m.label}
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {/* Method 1: Analytic Rubric */}
                                {scoringMethod === 'analytic' && (
                                    <div className={styles.rubricBox}>
                                        {!showMatrix ? (
                                            <>
                                                <div className={styles.rubricHeader}>
                                                    <span>Criterion</span>
                                                    <span>What is assessed</span>
                                                    <span>Points</span>
                                                    <span></span>
                                                </div>

                                                {criteria.map((c, ci) => (
                                                    <div key={ci} className={styles.rubricRowWrap}>
                                                        <div className={styles.rubricRow}>
                                                            <AutoResizeTextarea
                                                                rows={1}
                                                                className={`${styles.textarea} ${styles.compactTextarea}`}
                                                                readOnly={readOnly}
                                                                value={c.name || ''}
                                                                placeholder="Criterion name"
                                                                onChange={e => {
                                                                    const next = criteria.map((x, i) => i === ci ? { ...x, name: e.target.value } : x);
                                                                    commitCriteria(next);
                                                                }}
                                                            />
                                                            <AutoResizeTextarea
                                                                rows={1}
                                                                className={`${styles.textarea} ${styles.compactTextarea}`}
                                                                readOnly={readOnly}
                                                                value={c.description || ''}
                                                                placeholder="What skill or quality is assessed…"
                                                                onChange={e => {
                                                                    const next = criteria.map((x, i) => i === ci ? { ...x, description: e.target.value } : x);
                                                                    commitCriteria(next);
                                                                }}
                                                            />
                                                            <input
                                                                type="text"
                                                                inputMode="numeric"
                                                                className={styles.ptsInput}
                                                                style={{ width: '100%', boxSizing: 'border-box' }}
                                                                readOnly={readOnly}
                                                                value={c.points ?? ''}
                                                                aria-label="Criterion points"
                                                                onChange={e => {
                                                                    const num = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10);
                                                                    const next = criteria.map((x, i) => i === ci ? { ...x, points: Number.isNaN(num) ? 0 : num } : x);
                                                                    commitCriteria(next);
                                                                }}
                                                            />
                                                            {!readOnly && criteria.length > 1 ? (
                                                                <button
                                                                    type="button"
                                                                    className={styles.delBtn}
                                                                    onClick={() => handleRemoveCriterion(ci)}
                                                                    title="Remove criterion"
                                                                    aria-label="Remove criterion"
                                                                >
                                                                    <Trash2 size={13} />
                                                                </button>
                                                            ) : <span />}
                                                        </div>
                                                    </div>
                                                ))}
                                            </>
                                        ) : (
                                            <div className={styles.rubricMatrixScroll}>
                                                <div
                                                    className={styles.rubricMatrixHead}
                                                    style={{ gridTemplateColumns: `minmax(130px, 1.15fr) 64px repeat(${scaleHeaders.length}, minmax(115px, 1fr)) 34px` }}
                                                >
                                                    <span>Criterion</span>
                                                    <span>Points</span>
                                                    {scaleHeaders.map((lbl, hi) => (
                                                        <div key={hi} className={styles.rubricMatrixHeadInputCell}>
                                                            {readOnly ? (
                                                                <span>{lbl || defaultScaleHeaders[hi] || `Level ${hi + 1}`}</span>
                                                            ) : (
                                                                <input
                                                                    type="text"
                                                                    className={styles.matrixHeaderInput}
                                                                    value={lbl}
                                                                    placeholder={defaultScaleHeaders[hi] || `Level ${hi + 1}`}
                                                                    aria-label={`Level ${hi + 1} label`}
                                                                    onChange={e => handleScaleHeaderRename(hi, e.target.value)}
                                                                />
                                                            )}
                                                        </div>
                                                    ))}
                                                    <span></span>
                                                </div>

                                                {criteria.map((c, ci) => {
                                                    const levels = normalizeCriteriaLevels(c.levels, scaleCount, scaleHeaders);
                                                    const bandList = getRubricPointBandList(c.points, scaleCount);
                                                    return (
                                                        <div
                                                            key={ci}
                                                            className={styles.rubricMatrixRow}
                                                            style={{ gridTemplateColumns: `minmax(130px, 1.15fr) 64px repeat(${scaleHeaders.length}, minmax(115px, 1fr)) 34px` }}
                                                        >
                                                            <div className={styles.rubricMatrixCell}>
                                                                <AutoResizeTextarea
                                                                    className={styles.matrixCritInput}
                                                                    rows={1}
                                                                    readOnly={readOnly}
                                                                    value={c.name || ''}
                                                                    placeholder="Criterion name"
                                                                    onChange={e => {
                                                                        const next = criteria.map((x, i) => i === ci ? { ...x, name: e.target.value } : x);
                                                                        commitCriteria(next);
                                                                    }}
                                                                />
                                                            </div>
                                                            <div className={`${styles.rubricMatrixCell} ${styles.rubricMatrixPtsCell}`}>
                                                                <input
                                                                    type="text"
                                                                    inputMode="numeric"
                                                                    className={styles.matrixPtsInput}
                                                                    readOnly={readOnly}
                                                                    value={c.points ?? ''}
                                                                    aria-label="Criterion points"
                                                                    onChange={e => {
                                                                        const num = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10);
                                                                        const next = criteria.map((x, i) => i === ci ? { ...x, points: Number.isNaN(num) ? 0 : num } : x);
                                                                        commitCriteria(next);
                                                                    }}
                                                                />
                                                            </div>
                                                            {levels.map((lv, li) => (
                                                                <div key={li} className={styles.rubricMatrixCell}>
                                                                    {bandList[li] && (
                                                                        <span className={styles.levelBand}>{bandList[li]}</span>
                                                                    )}
                                                                    <AutoResizeTextarea
                                                                        className={styles.matrixTextarea}
                                                                        rows={2}
                                                                        readOnly={readOnly}
                                                                        value={lv.desc || ''}
                                                                        placeholder="Describe performance for this level…"
                                                                        onChange={e => {
                                                                            const nextLevels = levels.map((l, idx2) => idx2 === li ? { ...l, desc: e.target.value } : l);
                                                                            const next = criteria.map((x, i) => i === ci ? { ...x, levels: nextLevels } : x);
                                                                            commitCriteria(next);
                                                                        }}
                                                                    />
                                                                </div>
                                                            ))}
                                                            <div className={`${styles.rubricMatrixCell} ${styles.rubricMatrixActCell}`}>
                                                                {!readOnly && criteria.length > 1 ? (
                                                                    <button
                                                                        type="button"
                                                                        className={styles.delBtn}
                                                                        onClick={() => handleRemoveCriterion(ci)}
                                                                        title="Remove criterion"
                                                                        aria-label="Remove criterion"
                                                                    >
                                                                        <Trash2 size={13} />
                                                                    </button>
                                                                ) : null}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        <div className={styles.rubricFooter}>
                                            {!readOnly ? (
                                                <button
                                                    type="button"
                                                    className={styles.quietLinkBtn}
                                                    onClick={() => commitCriteria([...criteria, { name: '', description: '', points: 1, levels: normalizeCriteriaLevels([], scaleCount, scaleHeaders) }])}
                                                >
                                                    <Plus size={13} /> Add Criterion
                                                </button>
                                            ) : <span />}

                                            <div className={styles.rubricFooterRight}>
                                                {showMatrix && !readOnly && (
                                                    <div className={styles.scalePicker} role="group" aria-label="Rubric scale levels">
                                                        <span className={styles.scalePickerLabel}>Scale:</span>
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
                                                {(() => {
                                                    const hasMatrixDesc = criteria.some(c =>
                                                        Array.isArray(c.levels) && c.levels.some(lv => String(lv?.desc || '').trim())
                                                    );
                                                    return (
                                                        <button
                                                            type="button"
                                                            className={styles.quietLinkBtn}
                                                            onClick={() => setExpandedLevelsByTask(prev => ({ ...prev, [itemKey]: !prev[itemKey] }))}
                                                        >
                                                            <Sliders size={12} /> {showMatrix
                                                                ? 'Hide performance scale'
                                                                : (hasMatrixDesc ? `Show performance scale (${scaleCount} levels)` : `Add performance scale (${scaleCount} levels · optional)`)}
                                                        </button>
                                                    );
                                                })()}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Method 2: Holistic Rubric */}
                                {scoringMethod === 'holistic' && (
                                    <div className={styles.rubricBox}>
                                        <div className={styles.holisticHeader}>
                                            <span>Level</span>
                                            <span>Points</span>
                                            <span>Performance description</span>
                                        </div>
                                        {holisticLevels.map((lv, li) => (
                                            <div key={li} className={styles.holisticRow}>
                                                {readOnly ? (
                                                    <span className={styles.holisticLevelName}>{lv.label || defaultScaleHeaders[li] || `Level ${li + 1}`}</span>
                                                ) : (
                                                    <input
                                                        type="text"
                                                        className={styles.holisticLevelInput}
                                                        value={lv.label ?? ''}
                                                        placeholder={defaultScaleHeaders[li] || `Level ${li + 1}`}
                                                        aria-label={`Level ${li + 1} label`}
                                                        onChange={e => {
                                                            const next = holisticLevels.map((x, i) => i === li ? { ...x, label: e.target.value } : x);
                                                            commitHolistic(next);
                                                        }}
                                                    />
                                                )}
                                                <input
                                                    type="text"
                                                    inputMode="numeric"
                                                    className={styles.ptsInput}
                                                    style={{ width: '100%', textAlign: 'left', padding: '5px 9px' }}
                                                    readOnly={readOnly}
                                                    value={lv.points ?? ''}
                                                    aria-label={`${lv.label || `Level ${li + 1}`} points`}
                                                    onChange={e => {
                                                        const num = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10);
                                                        const next = holisticLevels.map((x, i) => i === li ? { ...x, points: Number.isNaN(num) ? 0 : num } : x);
                                                        commitHolistic(next);
                                                    }}
                                                />
                                                <AutoResizeTextarea
                                                    className={styles.textarea}
                                                    rows={1}
                                                    readOnly={readOnly}
                                                    value={lv.desc || ''}
                                                    placeholder={lv.label ? `Describe ${lv.label.toLowerCase()} performance for this item…` : 'Describe performance for this level…'}
                                                    onChange={e => {
                                                        const next = holisticLevels.map((x, i) => i === li ? { ...x, desc: e.target.value } : x);
                                                        commitHolistic(next);
                                                    }}
                                                />
                                            </div>
                                        ))}
                                        {!readOnly && (
                                            <div className={styles.rubricFooter}>
                                                <span className={styles.fieldHint}>Item points equal the highest level</span>
                                                <div className={styles.scalePicker} role="group" aria-label="Holistic scale levels">
                                                    <span className={styles.scalePickerLabel}>Scale:</span>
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
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Method 3: Rubric File */}
                                {scoringMethod === 'rubric_file' && (
                                    <InlineFileAttach
                                        attachment={rubricAtt}
                                        readOnly={readOnly}
                                        uploading={uploadingKey === `${item.id}_task_rubric`}
                                        placeholder="Attach an existing rubric PDF, DOCX, or spreadsheet"
                                        onUploadFile={f => handleUploadForTask(f, 'task_rubric')}
                                        onRemoveFile={() => handleRemoveTaskAttachment('task_rubric')}
                                        alignmentState={rubricAtt ? fileAlignmentById[rubricAtt.id] : null}
                                        alignmentOpen={Boolean(rubricAtt && fileAlignmentOpenById[rubricAtt.id])}
                                        onToggleAlignment={onToggleFileAlignment}
                                        onRecheckAlignment={onRecheckFileAlignment}
                                    />
                                )}

                                {/* Method 4: Points + Answer Guide (No rubric required!) */}
                                {scoringMethod === 'points_guide' && (
                                    <AutoResizeTextarea
                                        className={styles.textarea}
                                        rows={2}
                                        readOnly={readOnly}
                                        value={details.answerGuide || ''}
                                        onChange={e => updateDetails(item, { answerGuide: e.target.value })}
                                        placeholder="Expected solution, key points, or grading checklist…"
                                    />
                                )}
                            </>
                        )}
                    </div>
                        );
                    })()}

                    {renderIssueBanner(item.id)}
                </div>
            </div>
        );
    };

    return (
        <div className={styles.builderWrap}>
            {builderItems.length === 0 ? (
                compactEmpty ? (
                    <div className={styles.altModeBar} style={{ marginTop: 0 }}>
                        <span className={styles.altModeText}>
                            <CheckSquare size={15} color="#6B7280" />
                            <span>Want to author items directly here too?</span>
                        </span>
                        {!readOnly && (
                            <div className={styles.altModeActions}>
                                <button type="button" className={styles.sectionActionBtn} onClick={() => handleAddBlank('multiple_choice')}>
                                    <Plus size={13} /> Add Item
                                </button>
                                <button type="button" className={aiStyles.aiBtn} onClick={() => setShowSuggestModal(true)}>
                                    <span className={aiStyles.geminiSparkleIcon}>
                                        <GeminiStar size={13} />
                                    </span>
                                    Suggest with AI
                                </button>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className={styles.emptyCard}>
                        <CheckSquare size={20} color="#9CA3AF" />
                        <div className={styles.emptyTitle}>No assessment items created yet</div>
                        {!readOnly && (
                            <div className={styles.emptyActions}>
                                <button type="button" className={styles.addPrimaryBtn} onClick={() => handleAddBlank('multiple_choice')}>
                                    <Plus size={14} /> Add Item
                                </button>
                                <button type="button" className={aiStyles.aiBtn} onClick={() => setShowSuggestModal(true)}>
                                    <span className={aiStyles.geminiSparkleIcon}>
                                        <GeminiStar size={13} />
                                    </span>
                                    Suggest with AI
                                </button>
                            </div>
                        )}
                    </div>
                )
            ) : (
                <>
                    {builderItems.map((item, idx) =>
                        isOpenEndedItemType(item.itemType)
                            ? renderTaskCard(item, idx)
                            : renderObjectiveCard(item, idx)
                    )}

                    {!readOnly && (
                        <div className={styles.builderFooterBar}>
                            <button type="button" className={styles.addPrimaryBtn} onClick={() => handleAddBlank('multiple_choice')}>
                                <Plus size={14} /> Add Item
                            </button>
                            <button type="button" className={aiStyles.aiBtn} onClick={() => setShowSuggestModal(true)}>
                                <span className={aiStyles.geminiSparkleIcon}>
                                    <GeminiStar size={13} />
                                </span>
                                Suggest with AI
                            </button>
                        </div>
                    )}
                </>
            )}

            <AiSuggestModal
                isOpen={showSuggestModal}
                onClose={() => setShowSuggestModal(false)}
                onImport={handleImportFromAi}
                pcOfferingId={pcOfferingId}
                examType={examType}
                courseCode={courseCode}
                courseName={courseName}
                co={coData?.co}
                coDescription={coData?.description}
                ilo={iloData?.id}
                iloId={iloData?.iloDbId}
                iloDescription={iloData?.description}
                bloomLevel={iloData?.bloomLevel || ''}
                topics={topicsList}
                allowedLevels={allowedLevels}
                remainingPoints={remainingPoints}
                allocatedPoints={allIloAllocated}
                targetPoints={iloTargetPoints}
                existingItems={builderItems}
            />
        </div>
    );
};

export default AssessmentBuilder;
