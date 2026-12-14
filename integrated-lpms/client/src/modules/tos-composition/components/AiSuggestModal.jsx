import React, { useState, useEffect } from 'react';
import { X, RefreshCw, Plus, Sliders, AlertCircle } from 'react-feather';
import { ShimmerProgressBar, AiSuggestionsSkeleton } from './LoadingSkeleton.jsx';
import lpAi from '../../composition/styles/AiTopicSuggestModal.module.sass';
import { suggestAssessmentItems } from '../services/api.js';
import {
    WRITTEN_ITEM_TYPES,
    OBJECTIVE_ITEM_TYPES,
    isOpenEndedItemType,
    isEssayItemType,
    recommendTypesForIlo
} from '../utils/assessmentTool.js';
import { formatReferenceSource } from '../utils/referenceSource.js';
import { getRubricPointBands, getScaleLabels, normalizeCriteriaLevels } from '../utils/localAlignment.js';
import { GeminiStar } from './AiAlignmentPanel.jsx';
import AutoResizeTextarea from './AutoResizeTextarea.jsx';
import styles from '../styles/AiAssistant.module.sass';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const TYPE_LABEL_MAP = Object.fromEntries(WRITTEN_ITEM_TYPES.map(t => [t.value, t.label]));
const fmtPts = (n) => `${n} ${Number(n) === 1 ? 'pt' : 'pts'}`;

const AI_OPEN_ENDED_SCORING_OPTIONS = [
    { value: 'points_guide', label: 'Points + answer guide' },
    { value: 'analytic', label: 'Analytic rubric' },
    { value: 'holistic', label: 'Holistic rubric' }
];

const STORAGE_KEY = 'lpms.tos_ai_suggestions.v2';
const MAX_ENTRIES = 40;
const keyOf = (value) => JSON.stringify(value);
const accountId = () => {
    try { return localStorage.getItem('userId') || '0'; } catch { return '0'; }
};
const readStore = () => {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
};
const lastSuggestions = {
    get(cacheId) {
        const entry = readStore()[`${accountId()}|${cacheId}`];
        return entry && Array.isArray(entry.items) ? entry : undefined;
    },
    set(cacheId, entry) {
        try {
            const store = readStore();
            store[`${accountId()}|${cacheId}`] = { ...entry, savedAt: Date.now() };
            const keys = Object.keys(store).sort((a, b) => (store[b].savedAt || 0) - (store[a].savedAt || 0));
            for (const k of keys.slice(MAX_ENTRIES)) delete store[k];
            localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
        } catch { /* ignore */ }
    },
    remove(cacheId) {
        try {
            const store = readStore();
            delete store[`${accountId()}|${cacheId}`];
            localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
        } catch { /* ignore */ }
    },
};

const selectFittingIndices = (items, budgetPts) => {
    const list = Array.isArray(items) ? items : [];
    const budget = Number(budgetPts) || 0;
    if (budget <= 0) return new Set(list.map((_, i) => i));
    const totalPts = list.reduce((s, it) => s + (Number(it.points) || 0), 0);
    if (totalPts <= budget) return new Set(list.map((_, i) => i));
    const picked = new Set();
    let acc = 0;
    list.forEach((it, i) => {
        const pts = Number(it.points) || 0;
        if (acc + pts <= budget) {
            picked.add(i);
            acc += pts;
        }
    });
    if (picked.size === 0 && list.length > 0) picked.add(0);
    return picked;
};

const AiSuggestModal = ({
    isOpen,
    onClose,
    onImport,
    pcOfferingId = null,
    examType = 'Midterm',
    courseCode,
    courseName,
    co,
    coDescription,
    ilo,
    iloId = null,
    iloDescription,
    bloomLevel = '',
    topics = [],
    allowedLevels = [],
    remainingPoints = 0,
    allocatedPoints = 0,
    targetPoints = 0,
    existingItems = []
}) => {
    const iloRec = recommendTypesForIlo(iloDescription, bloomLevel || allowedLevels[allowedLevels.length - 1] || '', ilo);
    const allocNum = Number(allocatedPoints) || 0;
    const targetNum = Number(targetPoints) || 0;
    const remNum = Math.max(0, Number(remainingPoints) || 0);

    // Unified item type selection (either 1+ objective types, OR 'essay', OR 'non_objective_task')
    const [selectedTypes, setSelectedTypes] = useState(['multiple_choice']);
    const isOpenEnded = selectedTypes.length === 1 && isOpenEndedItemType(selectedTypes[0]);
    const openEndedType = isOpenEnded ? selectedTypes[0] : 'non_objective_task';
    const isEssay = isOpenEnded && isEssayItemType(openEndedType);

    // Objective controls
    const [objCount, setObjCount] = useState(3);
    const [ptsPerItem, setPtsPerItem] = useState(1);
    const [tfModified, setTfModified] = useState(false);

    // Open-ended (Essay / Task) controls
    const [taskCount, setTaskCount] = useState(1);
    const [taskTotalPts, setTaskTotalPts] = useState(6);
    const [scoringMethod, setScoringMethod] = useState('points_guide');
    const [criteriaPerTask, setCriteriaPerTask] = useState(2);
    const [criteriaCustomized, setCriteriaCustomized] = useState(false);
    const [includeScale, setIncludeScale] = useState(false);
    const [scaleLevels, setScaleLevels] = useState(3);

    // Shared controls
    const [bloomFocus, setBloomFocus] = useState('balanced');
    const [focusNote, setFocusNote] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [suggestions, setSuggestions] = useState([]);
    const [demoMode, setDemoMode] = useState(false);
    const [referencesInfo, setReferencesInfo] = useState(null);
    const [selectedIdx, setSelectedIdx] = useState(new Set());
    const [configCollapsed, setConfigCollapsed] = useState(false);
    const [showLevelsIdx, setShowLevelsIdx] = useState({});
    const [fromCache, setFromCache] = useState(false);

    const cacheId = `${pcOfferingId || courseCode || ''}|${examType || 'Midterm'}|${iloId || ilo}|${co}`;
    const existingTextsBase = existingItems.map(q => q.instruction || q.question || '').filter(Boolean);
    const existingNormSet = new Set(existingTextsBase.map(t => String(t).replace(/\s+/g, ' ').trim().toLowerCase()));
    const contextKey = keyOf({
        pcOfferingId, examType, courseCode, co, coDescription, ilo, iloId, iloDescription, topics,
        bloomLevel, allowedLevels, remNum, targetNum, existing: existingTextsBase,
    });

    const restoreCached = (cached) => {
        const s = cached.settings || {};
        const freshItems = (cached.items || []).filter(it => {
            const norm = String(it?.instruction || '').replace(/\s+/g, ' ').trim().toLowerCase();
            return !norm || !existingNormSet.has(norm);
        });
        if (freshItems.length === 0) {
            lastSuggestions.remove(cacheId);
            return false;
        }
        setSelectedTypes(s.selectedTypes || ['multiple_choice']);
        if (s.objCount !== undefined) setObjCount(s.objCount);
        if (s.ptsPerItem !== undefined) setPtsPerItem(s.ptsPerItem);
        setTfModified(Boolean(s.tfModified));
        if (s.taskCount !== undefined) setTaskCount(s.taskCount);
        if (s.taskTotalPts !== undefined) setTaskTotalPts(s.taskTotalPts);
        if (s.scoringMethod) setScoringMethod(s.scoringMethod);
        if (s.criteriaPerTask !== undefined) setCriteriaPerTask(s.criteriaPerTask);
        setIncludeScale(Boolean(s.includeScale));
        if (s.scaleLevels !== undefined) setScaleLevels(s.scaleLevels);
        if (s.bloomFocus) setBloomFocus(s.bloomFocus);
        setFocusNote(s.focusNote || '');
        setSuggestions(freshItems);
        setDemoMode(Boolean(cached.demoMode));
        setReferencesInfo(cached.references || null);
        setSelectedIdx(selectFittingIndices(freshItems, remNum));
        setShowLevelsIdx({});
        setConfigCollapsed(freshItems.length > 0);
        setError('');
        setFromCache(true);
        return true;
    };

    useEffect(() => {
        if (!isOpen) return;
        // Keep unimported suggestions across modal close/refresh until imported or Regenerate is clicked
        const cached = lastSuggestions.get(cacheId);
        if (cached && Array.isArray(cached.items) && cached.items.length > 0 && restoreCached(cached)) {
            return;
        }
        setFromCache(false);
        const rec = recommendTypesForIlo(iloDescription, bloomLevel || allowedLevels[allowedLevels.length - 1] || '', ilo);
        const initTypes = Array.isArray(rec.defaultTypes) && rec.defaultTypes.length > 0 ? rec.defaultTypes : ['multiple_choice'];
        // If rec mixed an objective + essay, start with the primary recommendation cleanly
        const cleanInitTypes = initTypes.some(t => isOpenEndedItemType(t)) ? [initTypes[0]] : initTypes;
        const initIsOpen = cleanInitTypes.length === 1 && isOpenEndedItemType(cleanInitTypes[0]);
        const budget = remNum > 0 ? remNum : Math.max(1, targetNum || (initIsOpen ? 5 : 3));
        const initPtsPer = !initIsOpen && budget > 12 ? 2 : 1;
        const initCount = !initIsOpen ? Math.max(1, Math.min(15, Math.floor(budget / initPtsPer))) : 1;

        setSelectedTypes(cleanInitTypes);
        setPtsPerItem(initPtsPer);
        setObjCount(initCount);
        setTfModified(false);
        setTaskCount(1);
        setTaskTotalPts(Math.max(1, Math.min(100, budget)));
        setScoringMethod(cleanInitTypes[0] === 'essay' ? 'points_guide' : 'analytic');
        setCriteriaPerTask(budget >= 15 ? 3 : 2);
        setCriteriaCustomized(false);
        setIncludeScale(false);
        setScaleLevels(3);
        setBloomFocus('balanced');
        setFocusNote('');
        setSuggestions([]);
        setReferencesInfo(null);
        setSelectedIdx(new Set());
        setConfigCollapsed(false);
        setShowLevelsIdx({});
        setError('');
    }, [isOpen, cacheId]);

    useEffect(() => {
        if (!isOpen || loading) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [isOpen, loading, onClose]);

    if (!isOpen) return null;

    const handleToggleItemType = (val) => {
        if (loading) return;
        const clickedOpen = isOpenEndedItemType(val);
        if (clickedOpen) {
            setSelectedTypes([val]);
            setScoringMethod(val === 'essay' ? 'points_guide' : 'analytic');
            const budget = remNum > 0 ? remNum : Math.max(1, targetNum || 5);
            setTaskTotalPts(Math.max(1, Math.min(100, budget)));
            setCriteriaPerTask(budget >= 15 ? 3 : 2);
            setCriteriaCustomized(false);
            return;
        }
        // Clicked an objective type
        setSelectedTypes(prev => {
            const objOnly = prev.filter(t => !isOpenEndedItemType(t));
            if (objOnly.includes(val)) {
                return objOnly.length > 1 ? objOnly.filter(x => x !== val) : objOnly;
            }
            return [...objOnly, val];
        });
    };

    const hasBlockObjType = !isOpenEnded && (selectedTypes.includes('matching') || selectedTypes.includes('enumeration'));
    const effectiveObjTotal = Math.max(1, objCount) * Math.max(1, Math.min(5, ptsPerItem));
    const effectiveTargetPts = isOpenEnded ? Math.max(1, Number(taskTotalPts) || 1) : effectiveObjTotal;

    const handleGenerate = async (force = false) => {
        const settings = {
            selectedTypes, objCount, ptsPerItem, tfModified,
            taskCount, taskTotalPts, scoringMethod, criteriaPerTask,
            includeScale, scaleLevels, bloomFocus, focusNote
        };
        const requestKey = keyOf({ contextKey, settings });
        const cached = lastSuggestions.get(cacheId);
        if (!force && cached && cached.requestKey === requestKey && restoreCached(cached)) {
            return;
        }

        setLoading(true);
        setError('');
        try {
            const existingTexts = [
                ...existingTextsBase,
                ...suggestions.map(s => s.instruction || '')
            ].filter(Boolean);

            const data = await suggestAssessmentItems({
                pcOfferingId,
                examPeriod: examType,
                courseCode,
                courseName,
                co,
                coDescription,
                ilo,
                iloId,
                iloDescription,
                topics,
                sectionMode: isOpenEnded ? 'rubric' : 'objective',
                openEndedType: isOpenEnded ? openEndedType : 'non_objective_task',
                allowedCognitiveLevels: allowedLevels,
                bloomFocus,
                allowedTypes: selectedTypes,
                tfModified: !isOpenEnded && selectedTypes.includes('true_false') ? tfModified : false,
                scoringMethod: isOpenEnded ? scoringMethod : 'analytic',
                includeScale: isOpenEnded ? (scoringMethod === 'holistic' || includeScale) : false,
                remainingPoints: remNum,
                targetPoints: effectiveTargetPts,
                pointsPerItem: isOpenEnded ? 0 : Math.max(1, Math.min(5, Number(ptsPerItem) || 1)),
                desiredCount: isOpenEnded ? Math.max(1, Math.min(5, Number(taskCount) || 1)) : Math.max(1, Math.min(15, Number(objCount) || 1)),
                criteriaPerTask: isOpenEnded && scoringMethod === 'analytic' ? Math.max(2, Math.min(5, Number(criteriaPerTask) || 3)) : 0,
                scaleLevels: isOpenEnded ? scaleLevels : 3,
                focusNote,
                existingItems: existingTexts
            });

            const list = Array.isArray(data?.items) ? data.items : [];
            setSuggestions(list);
            setDemoMode(Boolean(data?.demoMode));
            setReferencesInfo(data?.references || null);
            setSelectedIdx(selectFittingIndices(list, remNum));
            setShowLevelsIdx({});
            setFromCache(false);
            if (list.length > 0) setConfigCollapsed(true);
            lastSuggestions.set(cacheId, {
                contextKey,
                requestKey,
                settings,
                items: list,
                demoMode: Boolean(data?.demoMode),
                references: data?.references || null,
            });
        } catch (err) {
            setError(err.message || 'Failed to generate suggestions.');
        } finally {
            setLoading(false);
        }
    };

    const toggleIndex = (idx) => {
        setSelectedIdx(prev => {
            const next = new Set(prev);
            if (next.has(idx)) next.delete(idx);
            else next.add(idx);
            return next;
        });
    };

    const allSelected = suggestions.length > 0 && selectedIdx.size === suggestions.length;
    const toggleAll = () => {
        if (allSelected) setSelectedIdx(new Set());
        else setSelectedIdx(new Set(suggestions.map((_, i) => i)));
    };

    const updateSuggestedPrompt = (idx, nextText) => {
        setSuggestions(prev => {
            const next = prev.map((it, i) => i === idx ? { ...it, instruction: nextText } : it);
            const cached = lastSuggestions.get(cacheId);
            if (cached) lastSuggestions.set(cacheId, { ...cached, items: next });
            return next;
        });
    };

    const excludedRefs = referencesInfo?.used && Array.isArray(referencesInfo.excluded) ? referencesInfo.excluded : [];
    const unverifiedTextbooks = excludedRefs.filter(r => r.isTextbook);
    const unverifiedSupporting = excludedRefs.filter(r => !r.isTextbook);

    const selectedItems = suggestions.filter((_, i) => selectedIdx.has(i));
    const selectedPoints = selectedItems.reduce((s, it) => s + (Number(it.points) || 0), 0);
    const projectedTotal = allocNum + selectedPoints;
    const projectedOver = targetNum > 0 ? Math.max(0, projectedTotal - targetNum) : 0;
    const projectedExact = targetNum > 0 && projectedTotal === targetNum && selectedItems.length > 0;

    const handleImport = () => {
        if (selectedItems.length === 0) return;
        onImport(selectedItems);
        const remainingItems = suggestions.filter((_, i) => !selectedIdx.has(i));
        if (remainingItems.length === 0) {
            lastSuggestions.remove(cacheId);
            setSuggestions([]);
            setSelectedIdx(new Set());
            setConfigCollapsed(false);
        } else {
            const cached = lastSuggestions.get(cacheId);
            if (cached) lastSuggestions.set(cacheId, { ...cached, items: remainingItems });
            setSuggestions(remainingItems);
            setSelectedIdx(new Set());
        }
        onClose();
    };

    const itemNoun = (n) => (n === 1 ? 'item' : 'items');
    const scoringLabel = AI_OPEN_ENDED_SCORING_OPTIONS.find(o => o.value === scoringMethod)?.label || 'Points + answer guide';
    const configSummaryText = isOpenEnded
        ? `${taskCount} ${TYPE_LABEL_MAP[openEndedType] || 'Item'} · ${fmtPts(taskTotalPts)} · ${scoringLabel}${scoringMethod === 'analytic' ? ` (${criteriaPerTask} criteria${includeScale ? `, ${scaleLevels}-level scale` : ''})` : scoringMethod === 'holistic' ? ` (${scaleLevels} levels)` : ''} · ${bloomFocus === 'balanced' ? 'Balanced' : bloomFocus}`
        : `${objCount} ${selectedTypes.map(t => TYPE_LABEL_MAP[t] || t).join(' / ')} ${itemNoun(objCount)} · ${fmtPts(ptsPerItem)} each · ${bloomFocus === 'balanced' ? 'Balanced' : bloomFocus}`;

    const footerBudgetText = (() => {
        if (selectedItems.length === 0) return 'Select items to add';
        const ptsLabel = `${fmtPts(selectedPoints)} total`;
        if (targetNum <= 0) return ptsLabel;
        if (projectedOver > 0) return `${ptsLabel} · Exceeds target by ${fmtPts(projectedOver)}`;
        if (projectedExact) return `${ptsLabel} · Matches target`;
        const leftAfter = Math.max(0, targetNum - projectedTotal);
        return `${ptsLabel} · ${fmtPts(leftAfter)} remaining`;
    })();

    return (
        <div className={styles.modalOverlay} onClick={onClose}>
            <div className={styles.modalBox} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="AI Suggestions">
                <div className={styles.modalHeader}>
                    <div className={styles.modalTitleWrap}>
                        <div className={styles.geminiBadge}>
                            <GeminiStar size={15} />
                        </div>
                        <div>
                            <h3 className={styles.modalTitle}>
                                <span className={styles.sparkleText}>AI Assessment Suggestions</span>
                                <span className={styles.headerContextPill}>{co} · {ilo}</span>
                                {bloomLevel && (
                                    <span className={styles.headerContextPill} style={{ background: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE' }}>
                                        {bloomLevel}
                                    </span>
                                )}
                            </h3>
                            <div className={styles.metaLine}>
                                <span>{iloDescription || 'Aligned to this learning outcome and course topics'}</span>
                            </div>
                        </div>
                    </div>
                    <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="Close">
                        <X size={18} />
                    </button>
                </div>

                <div className={styles.modalBody}>
                    {configCollapsed && suggestions.length > 0 && !loading ? (
                        <div className={styles.configCollapsedBar}>
                            <span className={styles.configCollapsedSummary}>{configSummaryText}</span>
                            <div className={styles.configCollapsedActions}>
                                <button type="button" className={styles.textActionBtn} onClick={() => setConfigCollapsed(false)}>
                                    <Sliders size={12} /> Edit
                                </button>
                                <button type="button" className={styles.primaryBtnSm} onClick={() => handleGenerate(true)} disabled={loading}>
                                    <RefreshCw size={12} /> Regenerate
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className={styles.configGrid}>
                            {/* Unified Item Type Selector (clean wrapping pills, zero text clipping) */}
                            <div className={styles.stackedField}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                                    <span className={styles.stackedLabel}>Item types</span>
                                    {targetNum > 0 && (
                                        <span style={{ fontSize: 11.5, color: '#64748B', fontWeight: 500 }}>
                                            {remNum > 0 ? `${fmtPts(remNum)} remaining of ${fmtPts(targetNum)} target` : `Target: ${fmtPts(targetNum)} (allocated)`}
                                        </span>
                                    )}
                                </div>
                                <div className={styles.itemTypePillWrap}>
                                    {WRITTEN_ITEM_TYPES.map(t => {
                                        const active = selectedTypes.includes(t.value);
                                        return (
                                            <button
                                                key={t.value}
                                                type="button"
                                                disabled={loading}
                                                className={`${styles.optionPill} ${active ? styles.optionPillActive : ''}`}
                                                onClick={() => handleToggleItemType(t.value)}
                                            >
                                                {t.label}
                                            </button>
                                        );
                                    })}
                                </div>
                                {iloRec.reason &&
                                    Array.isArray(iloRec.types) &&
                                    iloRec.types.length === selectedTypes.length &&
                                    iloRec.types.every(t => selectedTypes.includes(t)) && (
                                    <span style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>{iloRec.reason}</span>
                                )}
                                {!isOpenEnded && selectedTypes.includes('true_false') && (
                                    <label className={styles.inlineCheckRow}>
                                        <input
                                            type="checkbox"
                                            checked={tfModified}
                                            disabled={loading}
                                            onChange={e => setTfModified(e.target.checked)}
                                        />
                                        <span>Use Modified True / False (student corrects False statements)</span>
                                    </label>
                                )}
                            </div>

                            {isOpenEnded ? (
                                <>
                                    <div className={styles.stackedField}>
                                        <span className={styles.stackedLabel}>Scoring format</span>
                                        <div className={styles.equalPillGrid}>
                                            {AI_OPEN_ENDED_SCORING_OPTIONS.map(opt => (
                                                <button
                                                    key={opt.value}
                                                    type="button"
                                                    disabled={loading}
                                                    className={`${styles.optionPill} ${scoringMethod === opt.value ? styles.optionPillActive : ''}`}
                                                    onClick={() => setScoringMethod(opt.value)}
                                                >
                                                    {opt.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div
                                        className={styles.configNumGrid3}
                                        style={scoringMethod === 'points_guide' ? { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } : undefined}
                                    >
                                        <label className={styles.stackedField}>
                                            <span className={styles.stackedLabel}>{isEssay ? 'Essays' : 'Items'}</span>
                                            <input
                                                type="number"
                                                min={1}
                                                max={5}
                                                className={styles.fullNumInput}
                                                value={taskCount}
                                                disabled={loading}
                                                onChange={e => setTaskCount(Math.max(1, Math.min(5, parseInt(e.target.value, 10) || 1)))}
                                            />
                                        </label>
                                        <label className={styles.stackedField}>
                                            <span className={styles.stackedLabel}>Total points</span>
                                            <input
                                                type="number"
                                                min={1}
                                                max={100}
                                                className={styles.fullNumInput}
                                                value={taskTotalPts}
                                                disabled={loading}
                                                onChange={e => {
                                                    const nextPts = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 1));
                                                    setTaskTotalPts(nextPts);
                                                    if (!criteriaCustomized) {
                                                        const perItem = Math.max(1, Math.round(nextPts / Math.max(1, taskCount)));
                                                        setCriteriaPerTask(perItem >= 15 ? 3 : 2);
                                                    }
                                                }}
                                            />
                                        </label>
                                        {scoringMethod === 'analytic' ? (
                                            <label className={styles.stackedField}>
                                                <span className={styles.stackedLabel}>Criteria per item</span>
                                                <input
                                                    type="number"
                                                    min={2}
                                                    max={5}
                                                    className={styles.fullNumInput}
                                                    value={criteriaPerTask}
                                                    disabled={loading}
                                                    onChange={e => {
                                                        setCriteriaCustomized(true);
                                                        setCriteriaPerTask(Math.max(2, Math.min(5, parseInt(e.target.value, 10) || 2)));
                                                    }}
                                                />
                                            </label>
                                        ) : scoringMethod === 'holistic' ? (
                                            <div className={styles.stackedField}>
                                                <span className={styles.stackedLabel}>Scale levels</span>
                                                <div className={styles.scaleSegGroup}>
                                                    {[3, 4, 5].map(n => (
                                                        <button
                                                            key={n}
                                                            type="button"
                                                            disabled={loading}
                                                            className={`${styles.scaleSegBtn} ${scaleLevels === n ? styles.scaleSegBtnActive : ''}`}
                                                            onClick={() => setScaleLevels(n)}
                                                        >
                                                            {n}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : null}
                                    </div>

                                    {scoringMethod === 'analytic' && (
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                                            <label className={styles.inlineCheckRow} style={{ margin: 0 }}>
                                                <input
                                                    type="checkbox"
                                                    checked={includeScale}
                                                    disabled={loading}
                                                    onChange={e => setIncludeScale(e.target.checked)}
                                                />
                                                <span>Include performance scale levels (optional)</span>
                                            </label>
                                            {includeScale && (
                                                <div className={styles.scaleSegGroup}>
                                                    {[3, 4, 5].map(n => (
                                                        <button
                                                            key={n}
                                                            type="button"
                                                            disabled={loading}
                                                            className={`${styles.scaleSegBtn} ${scaleLevels === n ? styles.scaleSegBtnActive : ''}`}
                                                            onClick={() => setScaleLevels(n)}
                                                        >
                                                            {n} levels
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </>
                            ) : (
                                <div className={styles.configNumGrid3}>
                                    <label className={styles.stackedField}>
                                        <span className={styles.stackedLabel}>Number of items</span>
                                        <input
                                            type="number"
                                            min={1}
                                            max={15}
                                            className={styles.fullNumInput}
                                            value={objCount}
                                            disabled={loading}
                                            onChange={e => setObjCount(Math.max(1, Math.min(15, parseInt(e.target.value, 10) || 1)))}
                                        />
                                    </label>
                                    <label className={styles.stackedField}>
                                        <span className={styles.stackedLabel}>
                                            {hasBlockObjType ? 'Points per item/pair' : 'Points each (max 5)'}
                                        </span>
                                        <input
                                            type="number"
                                            min={1}
                                            max={5}
                                            className={styles.fullNumInput}
                                            value={ptsPerItem}
                                            disabled={loading}
                                            onChange={e => setPtsPerItem(Math.max(1, Math.min(5, parseInt(e.target.value, 10) || 1)))}
                                        />
                                    </label>
                                    <div className={styles.stackedField}>
                                        <span className={styles.stackedLabel}>Total</span>
                                        <div className={styles.totalReadout}>
                                            {hasBlockObjType ? (remNum > 0 ? fmtPts(remNum) : 'Auto') : fmtPts(effectiveObjTotal)}
                                        </div>
                                    </div>
                                </div>
                            )}

                            <div className={styles.stackedField}>
                                <span className={styles.stackedLabel}>Cognitive level</span>
                                <div className={styles.equalPillGrid}>
                                    <button
                                        type="button"
                                        disabled={loading}
                                        className={`${styles.optionPill} ${bloomFocus === 'balanced' ? styles.optionPillActive : ''}`}
                                        onClick={() => setBloomFocus('balanced')}
                                    >
                                        Balanced
                                    </button>
                                    {allowedLevels.map(lvl => (
                                        <button
                                            key={lvl}
                                            type="button"
                                            disabled={loading}
                                            className={`${styles.optionPill} ${bloomFocus === lvl ? styles.optionPillActive : ''}`}
                                            onClick={() => setBloomFocus(lvl)}
                                        >
                                            {lvl}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className={styles.configFocusRow}>
                                <input
                                    type="text"
                                    className={styles.focusInput}
                                    style={{ flex: 1 }}
                                    value={focusNote}
                                    disabled={loading}
                                    onChange={e => setFocusNote(e.target.value)}
                                    placeholder="Optional focus (e.g., a specific topic or concept)…"
                                />
                                <button
                                    type="button"
                                    className={styles.primaryBtn}
                                    onClick={() => handleGenerate(suggestions.length > 0)}
                                    disabled={loading}
                                >
                                    {loading ? <ShimmerProgressBar inline width={26} label="Generating aligned assessment items…" /> : (suggestions.length ? <RefreshCw size={14} /> : <GeminiStar size={13} />)}
                                    <span>{loading ? 'Generating…' : (suggestions.length ? 'Regenerate' : 'Generate')}</span>
                                </button>
                            </div>
                        </div>
                    )}

                    {error && (
                        <div className={`${styles.coaepRow} ${styles.coaepBad}`}>{error}</div>
                    )}

                    {loading && (
                        <AiSuggestionsSkeleton
                            count={3}
                            label="Generating aligned assessment items…"
                            sublabel="Aligning suggested items with your CO, ILO, Bloom's level, and approved references"
                        />
                    )}

                    {!loading && suggestions.length > 0 && (
                        <>
                            <div className={styles.resultsToolbar}>
                                {(() => {
                                    const totalSugPts = suggestions.reduce((s, it) => s + (Number(it.points) || 0), 0);
                                    const hasExtraOptions = remNum > 0 && totalSugPts > remNum && suggestions.length > 1;
                                    const extraCount = Math.max(1, suggestions.length - selectFittingIndices(suggestions, remNum).size);
                                    return hasExtraOptions ? (
                                        <span style={{ fontSize: 12, color: '#64748B' }}>
                                            {suggestions.length} options · {extraCount} extra {extraCount === 1 ? 'option' : 'options'} included to choose from
                                        </span>
                                    ) : <span />;
                                })()}
                                <button type="button" className={styles.textActionBtn} onClick={toggleAll}>
                                    {allSelected ? 'Deselect all' : 'Select all'}
                                </button>
                            </div>

                            {excludedRefs.length > 0 && (
                                <div className={lpAi.honestExclusionBanner} style={{ marginBottom: 10 }}>
                                    <AlertCircle size={15} className={lpAi.honestExclusionIcon} />
                                    <div className={lpAi.honestExclusionText}>
                                        <strong>Unverified Reference Notice:</strong>{' '}
                                        {unverifiedTextbooks.length > 0 && (
                                            <span>
                                                {unverifiedTextbooks.length} Textbook{unverifiedTextbooks.length === 1 ? '' : 's'} ({unverifiedTextbooks.map(b => `"${b.title}"`).join(', ')})
                                            </span>
                                        )}
                                        {unverifiedTextbooks.length > 0 && unverifiedSupporting.length > 0 && ' and '}
                                        {unverifiedSupporting.length > 0 && (
                                            <span>
                                                {unverifiedSupporting.length} supporting resource{unverifiedSupporting.length === 1 ? '' : 's'}
                                            </span>
                                        )}{' '}
                                        could not be verified online and {excludedRefs.length === 1 ? 'is' : 'are'} excluded so chapters are never fabricated.
                                    </div>
                                </div>
                            )}

                            <div className={styles.suggestList}>
                                {suggestions.map((item, idx) => {
                                    const checked = selectedIdx.has(idx);
                                    const isTask = isOpenEndedItemType(item.itemType);
                                    const d = item.details || {};
                                    const choices = Array.isArray(d.choices) ? d.choices : [];
                                    const criteria = Array.isArray(d.criteria) ? d.criteria : [];
                                    const holisticLevels = Array.isArray(d.holisticLevels) ? d.holisticLevels : [];
                                    const pairs = Array.isArray(d.pairs) ? d.pairs : [];
                                    const distractors = Array.isArray(d.distractors) ? d.distractors : [];
                                    const enumAnswers = Array.isArray(d.answers) ? d.answers : [];
                                    const acceptedAnswers = Array.isArray(d.acceptedAnswers) ? d.acceptedAnswers : [];
                                    const typeLabel = TYPE_LABEL_MAP[item.itemType] || 'Multiple Choice';
                                    const hasMatrix = criteria.some(c => Array.isArray(c.levels) && c.levels.some(l => String(l?.desc || '').trim()));
                                    const showMatrix = Boolean(showLevelsIdx[idx]);
                                    const itemScaleCount = [3, 4, 5].includes(criteria[0]?.levels?.length) ? criteria[0].levels.length : (Number(d.scaleCount) || scaleLevels);
                                    const levelHeaders = getScaleLabels(itemScaleCount);
                                    const taskMethod = d.scoringMethod || 'analytic';

                                    return (
                                        <div key={idx} className={`${styles.suggestCard} ${checked ? styles.suggestCardSelected : ''}`}>
                                            <input
                                                type="checkbox"
                                                className={styles.checkboxInput}
                                                checked={checked}
                                                onChange={() => toggleIndex(idx)}
                                                aria-label={`Select item ${idx + 1}`}
                                            />
                                            <div className={styles.suggestCardBody}>
                                                <div className={styles.suggestMeta}>
                                                    <span className={`${styles.metaPill} ${styles.metaPillBloom}`}>{item.cognitiveLevel}</span>
                                                    <span className={`${styles.metaPill} ${styles.metaPillPts}`}>{fmtPts(item.points)}</span>
                                                    <span className={styles.metaPill}>
                                                        {typeLabel}{item.itemType === 'true_false' && d.tfModified ? ' (Modified)' : ''}
                                                    </span>
                                                    {d.referenceSource && (
                                                        <span className={`${styles.metaPill} ${styles.metaPillSource}`} title={`Source: ${formatReferenceSource(d.referenceSource)}`}>
                                                            {formatReferenceSource(d.referenceSource)}
                                                        </span>
                                                    )}
                                                </div>

                                                {isTask ? (
                                                    <>
                                                        {d.title && (
                                                            <div style={{ fontSize: 13.5, fontWeight: 600, color: '#111827' }}>{d.title}</div>
                                                        )}
                                                        <div className={styles.promptEditWrap}>
                                                            <label className={styles.promptEditLabel}>{isEssayItemType(item.itemType) ? 'Essay Question' : 'Instructions'}</label>
                                                            <AutoResizeTextarea
                                                                rows={2}
                                                                value={item.instruction || ''}
                                                                onChange={e => updateSuggestedPrompt(idx, e.target.value)}
                                                                className={styles.promptEditArea}
                                                            />
                                                        </div>

                                                        {taskMethod === 'analytic' && criteria.length > 0 && (
                                                            <div className={styles.suggestRubricGrid}>
                                                                {!showMatrix || !hasMatrix ? (
                                                                    <>
                                                                        <div className={styles.suggestRubricHead}>
                                                                            <span>Criterion</span>
                                                                            <span>What is assessed</span>
                                                                            <span>Pts</span>
                                                                        </div>
                                                                        {criteria.map((c, ci) => (
                                                                            <div key={ci} className={styles.suggestRubricRow}>
                                                                                <span className={styles.suggestRubricName}>{c.name}</span>
                                                                                <span className={styles.suggestRubricDesc}>{c.description}</span>
                                                                                <span className={styles.suggestRubricPts}>{c.points}</span>
                                                                            </div>
                                                                        ))}
                                                                    </>
                                                                ) : (
                                                                    <div className={styles.matrixScroll}>
                                                                        <div className={styles.matrixHead} style={{ gridTemplateColumns: `minmax(120px, 1.1fr) repeat(${levelHeaders.length}, minmax(115px, 1fr))` }}>
                                                                            <span>Criterion</span>
                                                                            {levelHeaders.map(lbl => <span key={lbl}>{lbl}</span>)}
                                                                        </div>
                                                                        {criteria.map((c, ci) => {
                                                                            const lvls = normalizeCriteriaLevels(c.levels, itemScaleCount);
                                                                            const bands = getRubricPointBands(c.points, itemScaleCount);
                                                                            return (
                                                                                <div key={ci} className={styles.matrixRow} style={{ gridTemplateColumns: `minmax(120px, 1.1fr) repeat(${levelHeaders.length}, minmax(115px, 1fr))` }}>
                                                                                    <div className={styles.matrixCritCell}>
                                                                                        <span className={styles.suggestRubricName}>{c.name}</span>
                                                                                        <span className={styles.matrixPtsTag}>{fmtPts(c.points)}</span>
                                                                                    </div>
                                                                                    {lvls.map((lv, li) => (
                                                                                        <div key={li} className={styles.matrixLevelCell}>
                                                                                            {bands[lv.label] && <span className={styles.matrixBandTag}>{bands[lv.label]}</span>}
                                                                                            <span>{lv.desc || '—'}</span>
                                                                                        </div>
                                                                                    ))}
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                                {hasMatrix && (
                                                                    <div className={styles.suggestRubricFoot}>
                                                                        <button
                                                                            type="button"
                                                                            className={styles.textActionBtn}
                                                                            onClick={() => setShowLevelsIdx(p => ({ ...p, [idx]: !p[idx] }))}
                                                                        >
                                                                            <Sliders size={11} />
                                                                            {showMatrix ? 'Hide performance scale' : `View performance scale (${itemScaleCount} levels)`}
                                                                        </button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}

                                                        {taskMethod === 'holistic' && holisticLevels.length > 0 && (
                                                            <div className={styles.suggestRubricGrid}>
                                                                <div className={styles.suggestRubricHead}>
                                                                    <span>Level</span>
                                                                    <span>Description</span>
                                                                    <span>Pts</span>
                                                                </div>
                                                                {holisticLevels.map((lv, li) => (
                                                                    <div key={li} className={styles.suggestRubricRow}>
                                                                        <span className={styles.suggestRubricName}>{lv.label}</span>
                                                                        <span className={styles.suggestRubricDesc}>{lv.desc}</span>
                                                                        <span className={styles.suggestRubricPts}>{lv.points}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}

                                                        {taskMethod === 'points_guide' && d.answerGuide && (
                                                            <div className={styles.suggestSubBox}>
                                                                <strong style={{ fontSize: 11, textTransform: 'uppercase', color: '#64748B' }}>Answer Guide</strong>
                                                                <span>{d.answerGuide}</span>
                                                            </div>
                                                        )}
                                                    </>
                                                ) : (
                                                    <>
                                                        {item.instruction && <p className={styles.suggestText}>{item.instruction}</p>}

                                                        {item.itemType === 'multiple_choice' && choices.length > 0 && (
                                                            <ul className={styles.suggestChoices}>
                                                                {choices.map((c, ci) => (
                                                                    <li key={ci}><strong>{LETTERS[ci] || ci + 1}.</strong> {c}</li>
                                                                ))}
                                                            </ul>
                                                        )}

                                                        {item.itemType === 'matching' && pairs.length > 0 && (
                                                            <div className={styles.suggestSubBox}>
                                                                {pairs.map((p, pi) => (
                                                                    <div key={pi} className={styles.suggestMatchingRow}>
                                                                        <span><strong>{pi + 1}.</strong> {p.prompt}</span>
                                                                        <span style={{ color: '#94A3B8', textAlign: 'center' }}>↔</span>
                                                                        <span><strong>{LETTERS[pi] || pi + 1}.</strong> {p.answer}</span>
                                                                    </div>
                                                                ))}
                                                                {distractors.length > 0 && (
                                                                    <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                                                                        Extra Column B distractors: {distractors.join(', ')}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}

                                                        {item.itemType === 'enumeration' && enumAnswers.length > 0 && (
                                                            <div className={styles.suggestSubBox}>
                                                                {enumAnswers.map((ans, ai) => (
                                                                    <div key={ai}><strong>{ai + 1}.</strong> {ans}</div>
                                                                ))}
                                                                <div style={{ fontSize: 11, color: '#64748B' }}>
                                                                    {d.anyOrder !== false ? 'Any order accepted' : 'Order matters'} · {fmtPts(d.pointsPerAnswer || 1)} each
                                                                </div>
                                                            </div>
                                                        )}

                                                        {item.itemType === 'identification' && acceptedAnswers.length > 0 ? (
                                                            <div className={styles.suggestChipsRow}>
                                                                {acceptedAnswers.map((a, ai) => (
                                                                    <span key={ai} className={styles.suggestChip}>{a}</span>
                                                                ))}
                                                            </div>
                                                        ) : d.answerKey && item.itemType !== 'matching' && item.itemType !== 'enumeration' && (
                                                            <div className={styles.suggestAnswer}>
                                                                Answer: {d.answerKey}
                                                                {item.itemType === 'true_false' && d.tfModified && d.answerKey === 'False' && d.correction
                                                                    ? ` — Correction: ${d.correction}`
                                                                    : ''}
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {fromCache && (
                                <p className={styles.demoNote}>Showing your last suggestions for this outcome. Click Regenerate for new ones.</p>
                            )}
                            {referencesInfo && !referencesInfo.used && referencesInfo.note && (
                                <p className={styles.demoNote}>{referencesInfo.note}</p>
                            )}
                            {demoMode && (
                                <p className={styles.demoNote}>Showing offline sample suggestions.</p>
                            )}
                        </>
                    )}
                </div>

                <div className={styles.modalFooter}>
                    <div className={styles.footerSummary}>
                        {suggestions.length > 0 && (
                            <span className={selectedItems.length > 0 ? (projectedOver > 0 ? styles.footerOver : projectedExact ? styles.footerExact : undefined) : undefined}>
                                {footerBudgetText}
                            </span>
                        )}
                    </div>
                    <div className={styles.footerBtns}>
                        <button type="button" className={styles.secondaryBtn} onClick={onClose}>Cancel</button>
                        <button
                            type="button"
                            className={styles.primaryBtn}
                            onClick={handleImport}
                            disabled={selectedItems.length === 0 || loading}
                        >
                            <Plus size={14} />
                            <span>
                                {selectedItems.length > 0
                                    ? `Add ${selectedItems.length} ${itemNoun(selectedItems.length)}`
                                    : 'Add items'}
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default AiSuggestModal;
