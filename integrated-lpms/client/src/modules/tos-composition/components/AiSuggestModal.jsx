import React, { useState, useEffect } from 'react';
import { X, RefreshCw, Plus, Loader, Sliders, AlertCircle } from 'react-feather';
// The Anti-Hallucination Notice uses the Learning Plan AI suggestion styles, so both look the same.
import lpAi from '../../composition/styles/AiTopicSuggestModal.module.sass';
import { suggestAssessmentItems } from '../services/api.js';
import { OBJECTIVE_ITEM_TYPES } from '../utils/assessmentTool.js';
import { formatReferenceSource } from '../utils/referenceSource.js';
import { getRubricPointBands, getScaleLabels, normalizeCriteriaLevels } from '../utils/localAlignment.js';
import { GeminiStar } from './AiAlignmentPanel.jsx';
import AutoResizeTextarea from './AutoResizeTextarea.jsx';
import styles from '../styles/AiAssistant.module.sass';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const TYPE_LABEL_MAP = Object.fromEntries(OBJECTIVE_ITEM_TYPES.map(t => [t.value, t.label]));
const fmtPts = (n) => `${n} ${Number(n) === 1 ? 'pt' : 'pts'}`;

const AI_TASK_SCORING_OPTIONS = [
    { value: 'analytic', label: 'Analytic rubric' },
    { value: 'holistic', label: 'Holistic rubric' },
    { value: 'points_guide', label: 'Points + guide' }
];

// The last AI result per ILO and section. Same inputs show it again instead of asking the AI anew;
// Regenerate asks for new suggestions. An ILO's context (its items, points, outcome text) changing
// makes it stale. Kept in localStorage so it survives a page refresh; per signed-in account, and only
// the most recent entries are kept.
const STORAGE_KEY = 'lpms.tos_ai_suggestions.v1';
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
            // Drop the oldest entries beyond the cap.
            const keys = Object.keys(store).sort((a, b) => (store[b].savedAt || 0) - (store[a].savedAt || 0));
            for (const k of keys.slice(MAX_ENTRIES)) delete store[k];
            localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
        } catch { /* storage full or unavailable: the AI is simply asked again next time */ }
    },
};

const AiSuggestModal = ({
    isOpen,
    onClose,
    onImport,
    courseCode,
    courseName,
    co,
    coDescription,
    ilo,
    iloId = null,
    iloDescription,
    topics = [],
    toolInfo,
    allowedLevels = [],
    remainingPoints = 0,
    allocatedPoints = 0,
    targetPoints = 0,
    existingItems = []
}) => {
    const isRubric = toolInfo?.mode === 'rubric';
    const allocNum = Number(allocatedPoints) || 0;
    const targetNum = Number(targetPoints) || 0;
    const remNum = Math.max(0, Number(remainingPoints) || 0);

    // Objective controls
    const [objCount, setObjCount] = useState(3);
    const [ptsPerItem, setPtsPerItem] = useState(1);
    const [selectedObjTypes, setSelectedObjTypes] = useState(['multiple_choice']);
    const [tfModified, setTfModified] = useState(false);

    // Non-Objective controls
    const [taskCount, setTaskCount] = useState(1);
    const [taskTotalPts, setTaskTotalPts] = useState(6);
    const [scoringMethod, setScoringMethod] = useState('analytic');
    const [criteriaPerTask, setCriteriaPerTask] = useState(3);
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

    const cacheId = `${iloId || ilo}|${co}|${isRubric ? 'rubric' : 'objective'}`;
    const existingTextsBase = existingItems.map(q => q.instruction || q.question || '').filter(Boolean);
    const contextKey = keyOf({
        courseCode, co, coDescription, ilo, iloId, iloDescription, topics,
        tool: toolInfo?.toolName || '', isRubric, allowedLevels, remNum, targetNum, existing: existingTextsBase,
    });

    // Show a cached result: its form settings and suggestions, without calling the AI.
    const restoreCached = (cached) => {
        const s = cached.settings;
        setObjCount(s.objCount);
        setPtsPerItem(s.ptsPerItem);
        setSelectedObjTypes(s.selectedObjTypes);
        setTfModified(s.tfModified);
        setTaskCount(s.taskCount);
        setTaskTotalPts(s.taskTotalPts);
        setScoringMethod(s.scoringMethod);
        setCriteriaPerTask(s.criteriaPerTask);
        setScaleLevels(s.scaleLevels);
        setBloomFocus(s.bloomFocus);
        setFocusNote(s.focusNote);
        setSuggestions(cached.items);
        setDemoMode(cached.demoMode);
        setReferencesInfo(cached.references);
        setSelectedIdx(new Set(cached.items.map((_, i) => i)));
        setShowLevelsIdx({});
        setConfigCollapsed(cached.items.length > 0);
        setError('');
        setFromCache(true);
    };

    useEffect(() => {
        if (!isOpen) return;
        // Reopened with nothing changed for this ILO: show the last suggestions again.
        const cached = lastSuggestions.get(cacheId);
        if (cached && cached.contextKey === contextKey) {
            restoreCached(cached);
            return;
        }
        setFromCache(false);
        const budget = remNum > 0 ? remNum : Math.max(1, targetNum || (isRubric ? 6 : 3));
        const initPtsPer = !isRubric && budget > 12 ? 2 : 1;
        const initCount = !isRubric
            ? Math.max(1, Math.min(15, Math.floor(budget / initPtsPer)))
            : 1;
        setPtsPerItem(initPtsPer);
        setObjCount(initCount);
        setSelectedObjTypes(['multiple_choice']);
        setTfModified(false);
        setTaskCount(1);
        setTaskTotalPts(Math.max(1, Math.min(100, budget)));
        setScoringMethod('analytic');
        setCriteriaPerTask(budget >= 10 ? 4 : budget >= 4 ? 3 : 2);
        setScaleLevels(3);
        setBloomFocus('balanced');
        setFocusNote('');
        setSuggestions([]);
        setReferencesInfo(null);
        setSelectedIdx(new Set());
        setConfigCollapsed(false);
        setShowLevelsIdx({});
        setError('');
    }, [isOpen, ilo, co, isRubric, remNum, targetNum]);

    if (!isOpen) return null;

    const hasBlockObjType = selectedObjTypes.includes('matching') || selectedObjTypes.includes('enumeration');
    const effectiveObjTotal = Math.max(1, objCount) * Math.max(1, Math.min(5, ptsPerItem));
    const effectiveTargetPts = isRubric ? Math.max(1, Number(taskTotalPts) || 1) : effectiveObjTotal;

    const toggleObjType = (val) => {
        setSelectedObjTypes(prev => {
            if (prev.includes(val)) {
                return prev.length > 1 ? prev.filter(x => x !== val) : prev;
            }
            return [...prev, val];
        });
    };

    // force: Regenerate (always ask the AI). Otherwise identical inputs reuse the last result.
    const handleGenerate = async (force = false) => {
        const settings = { objCount, ptsPerItem, selectedObjTypes, tfModified, taskCount, taskTotalPts, scoringMethod, criteriaPerTask, scaleLevels, bloomFocus, focusNote };
        const requestKey = keyOf({ contextKey, settings });
        const cached = lastSuggestions.get(cacheId);
        if (!force && cached && cached.requestKey === requestKey) {
            restoreCached(cached);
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
                courseCode,
                courseName,
                co,
                coDescription,
                ilo,
                iloId,
                iloDescription,
                topics,
                assessmentTool: toolInfo?.toolName || '',
                sectionMode: isRubric ? 'rubric' : 'objective',
                allowedCognitiveLevels: allowedLevels,
                bloomFocus,
                allowedTypes: selectedObjTypes,
                tfModified: selectedObjTypes.includes('true_false') ? tfModified : false,
                scoringMethod: isRubric ? scoringMethod : 'analytic',
                remainingPoints: remNum,
                targetPoints: effectiveTargetPts,
                pointsPerItem: isRubric ? 0 : Math.max(1, Math.min(5, Number(ptsPerItem) || 1)),
                desiredCount: isRubric ? Math.max(1, Math.min(5, Number(taskCount) || 1)) : Math.max(1, Math.min(15, Number(objCount) || 1)),
                criteriaPerTask: isRubric && scoringMethod === 'analytic' ? Math.max(2, Math.min(5, Number(criteriaPerTask) || 3)) : 0,
                scaleLevels: isRubric ? scaleLevels : 3,
                focusNote,
                existingItems: existingTexts
            });

            const list = Array.isArray(data?.items) ? data.items : [];
            setSuggestions(list);
            setDemoMode(Boolean(data?.demoMode));
            setReferencesInfo(data?.references || null);
            setSelectedIdx(new Set(list.map((_, i) => i)));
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
            // Keep edits when the same result is shown again later.
            const cached = lastSuggestions.get(cacheId);
            if (cached && cached.contextKey === contextKey) lastSuggestions.set(cacheId, { ...cached, items: next });
            return next;
        });
    };

    // Same notice as the Learning Plan AI topic suggestions: references whose table of contents could
    // not be verified are left out so chapters are never made up.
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
        onClose();
    };

    const itemNoun = (n) => isRubric
        ? (n === 1 ? 'task' : 'tasks')
        : (n === 1 ? 'question' : 'questions');

    const scoringLabel = AI_TASK_SCORING_OPTIONS.find(o => o.value === scoringMethod)?.label || 'Analytic rubric';
    const configSummaryText = isRubric
        ? `${taskCount} ${itemNoun(taskCount)} · ${fmtPts(taskTotalPts)} · ${scoringLabel}${scoringMethod === 'analytic' ? ` (${criteriaPerTask} criteria, ${scaleLevels} levels)` : scoringMethod === 'holistic' ? ` (${scaleLevels} levels)` : ''} · ${bloomFocus === 'balanced' ? 'Balanced' : bloomFocus}`
        : `${objCount} ${selectedObjTypes.map(t => TYPE_LABEL_MAP[t] || t).join(' / ')} ${itemNoun(objCount)} · ${fmtPts(ptsPerItem)} each · ${bloomFocus === 'balanced' ? 'Balanced' : bloomFocus}`;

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
                                <span className={styles.sparkleText}>
                                    {isRubric ? 'AI Task Suggestions' : 'AI Question Suggestions'}
                                </span>
                                <span className={styles.headerContextPill}>{co} · {ilo}</span>
                            </h3>
                            <div className={styles.metaLine}>
                                <span>{toolInfo?.toolName}</span>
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
                                <button
                                    type="button"
                                    className={styles.textActionBtn}
                                    onClick={toggleAll}
                                >
                                    {allSelected ? 'Deselect all' : 'Select all'}
                                </button>
                                <button
                                    type="button"
                                    className={styles.textActionBtn}
                                    onClick={() => setConfigCollapsed(false)}
                                >
                                    <Sliders size={12} /> Edit
                                </button>
                                <button
                                    type="button"
                                    className={styles.primaryBtnSm}
                                    onClick={() => handleGenerate(true)}
                                    disabled={loading}
                                >
                                    <RefreshCw size={12} /> Regenerate
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className={styles.configGrid}>
                            {isRubric ? (
                                <>
                                    <div className={styles.stackedField}>
                                        <span className={styles.stackedLabel}>Scoring method</span>
                                        <div className={styles.equalPillGrid}>
                                            {AI_TASK_SCORING_OPTIONS.map(opt => (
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

                                    <div className={scoringMethod === 'analytic' ? styles.configNumGrid4 : styles.configNumGrid3}>
                                        <label className={styles.stackedField}>
                                            <span className={styles.stackedLabel}>Tasks</span>
                                            <input
                                                type="number"
                                                min={1}
                                                max={5}
                                                className={styles.fullNumInput}
                                                value={taskCount}
                                                disabled={loading}
                                                aria-label="Number of tasks"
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
                                                aria-label="Total points"
                                                onChange={e => setTaskTotalPts(Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 1)))}
                                            />
                                        </label>
                                        {scoringMethod === 'analytic' && (
                                            <label className={styles.stackedField}>
                                                <span className={styles.stackedLabel}>Criteria per task</span>
                                                <input
                                                    type="number"
                                                    min={2}
                                                    max={5}
                                                    className={styles.fullNumInput}
                                                    value={criteriaPerTask}
                                                    disabled={loading}
                                                    aria-label="Criteria per task"
                                                    onChange={e => setCriteriaPerTask(Math.max(2, Math.min(5, parseInt(e.target.value, 10) || 2)))}
                                                />
                                            </label>
                                        )}
                                        {scoringMethod !== 'points_guide' && (
                                            <div className={styles.stackedField}>
                                                <span className={styles.stackedLabel}>Rubric scale</span>
                                                <div className={styles.scaleSegGroup} role="group" aria-label="Rubric performance scale">
                                                    {[3, 4, 5].map(n => (
                                                        <button
                                                            key={n}
                                                            type="button"
                                                            disabled={loading}
                                                            className={`${styles.scaleSegBtn} ${scaleLevels === n ? styles.scaleSegBtnActive : ''}`}
                                                            onClick={() => setScaleLevels(n)}
                                                            title={`${n} fixed performance levels`}
                                                        >
                                                            {n} levels
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                        {scoringMethod === 'points_guide' && (
                                            <div className={styles.stackedField}>
                                                <span className={styles.stackedLabel}>Rubric</span>
                                                <div className={styles.totalReadout}>Not required</div>
                                            </div>
                                        )}
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className={styles.configNumGrid3}>
                                        <label className={styles.stackedField}>
                                            <span className={styles.stackedLabel}>Questions</span>
                                            <input
                                                type="number"
                                                min={1}
                                                max={15}
                                                className={styles.fullNumInput}
                                                value={objCount}
                                                disabled={loading}
                                                aria-label="Number of questions"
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
                                                aria-label="Points per question (max 5)"
                                                onChange={e => setPtsPerItem(Math.max(1, Math.min(5, parseInt(e.target.value, 10) || 1)))}
                                            />
                                        </label>
                                        <div className={styles.stackedField}>
                                            <span className={styles.stackedLabel}>Total</span>
                                            <div className={styles.totalReadout}>
                                                {hasBlockObjType ? (remNum > 0 ? fmtPts(remNum) : 'Auto by items') : fmtPts(effectiveObjTotal)}
                                            </div>
                                        </div>
                                    </div>

                                    <div className={styles.stackedField}>
                                        <span className={styles.stackedLabel}>Question types</span>
                                        <div className={styles.equalPillGrid}>
                                            {OBJECTIVE_ITEM_TYPES.map(t => {
                                                const active = selectedObjTypes.includes(t.value);
                                                return (
                                                    <button
                                                        key={t.value}
                                                        type="button"
                                                        disabled={loading}
                                                        className={`${styles.optionPill} ${active ? styles.optionPillActive : ''}`}
                                                        onClick={() => toggleObjType(t.value)}
                                                    >
                                                        {t.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        {selectedObjTypes.includes('true_false') && (
                                            <label className={styles.inlineCheckRow}>
                                                <input
                                                    type="checkbox"
                                                    checked={tfModified}
                                                    disabled={loading}
                                                    onChange={e => setTfModified(e.target.checked)}
                                                />
                                                <span>Use Modified True / False (include correction for False items)</span>
                                            </label>
                                        )}
                                    </div>
                                </>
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
                                    {loading ? <Loader size={14} className={styles.spin} /> : (suggestions.length ? <RefreshCw size={14} /> : <GeminiStar size={13} />)}
                                    <span>{loading ? 'Generating…' : (suggestions.length ? 'Regenerate' : 'Generate')}</span>
                                </button>
                            </div>
                        </div>
                    )}

                    {error && (
                        <div className={`${styles.coaepRow} ${styles.coaepBad}`}>
                            {error}
                        </div>
                    )}

                    {loading && (
                        <div className={styles.loadingBox}>
                            <div className={styles.m3LoaderWrapper}>
                                <svg className={styles.m3SvgLoader} viewBox="0 0 64 64">
                                    <defs>
                                        <linearGradient id="tosAiGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                                            <stop offset="0%" stopColor="#2563EB" />
                                            <stop offset="50%" stopColor="#8B5CF6" />
                                            <stop offset="100%" stopColor="#EC4899" />
                                        </linearGradient>
                                    </defs>
                                    <circle cx="32" cy="32" r="26" fill="none" stroke="#E2E8F0" strokeWidth="4" />
                                    <circle cx="32" cy="32" r="26" fill="none" stroke="url(#tosAiGrad)" strokeWidth="4" strokeLinecap="round" strokeDasharray="110 56" />
                                </svg>
                                <GeminiStar size={20} className={styles.m3LoaderCenterStar} />
                            </div>
                            <div style={{ fontSize: 13.5, fontWeight: 600, color: '#1E293B' }}>
                                Generating aligned {isRubric ? 'tasks' : 'questions'}…
                            </div>
                        </div>
                    )}

                    {!loading && suggestions.length > 0 && (
                        <>
                            {!configCollapsed && (
                                <div className={styles.resultsToolbar}>
                                    <span />
                                    <button
                                        type="button"
                                        className={styles.textActionBtn}
                                        onClick={toggleAll}
                                    >
                                        {allSelected ? 'Deselect all' : 'Select all'}
                                    </button>
                                </div>
                            )}

                            {excludedRefs.length > 0 && (
                                <div className={lpAi.honestExclusionBanner} style={{ marginBottom: 10 }}>
                                    <AlertCircle size={15} className={lpAi.honestExclusionIcon} />
                                    <div className={lpAi.honestExclusionText}>
                                        <strong>Anti-Hallucination Notice:</strong>{' '}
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
                                        could not be verified online and {excludedRefs.length === 1 ? 'is' : 'are'} excluded from AI generation so chapters are never fabricated.
                                    </div>
                                </div>
                            )}

                            <div className={styles.suggestList}>
                                {suggestions.map((item, idx) => {
                                    const checked = selectedIdx.has(idx);
                                    const isTask = item.itemType === 'non_objective_task';
                                    const d = item.details || {};
                                    const choices = Array.isArray(d.choices) ? d.choices : [];
                                    const criteria = Array.isArray(d.criteria) ? d.criteria : [];
                                    const holisticLevels = Array.isArray(d.holisticLevels) ? d.holisticLevels : [];
                                    const pairs = Array.isArray(d.pairs) ? d.pairs : [];
                                    const distractors = Array.isArray(d.distractors) ? d.distractors : [];
                                    const enumAnswers = Array.isArray(d.answers) ? d.answers : [];
                                    const acceptedAnswers = Array.isArray(d.acceptedAnswers) ? d.acceptedAnswers : [];
                                    const typeLabel = TYPE_LABEL_MAP[item.itemType] || 'Multiple Choice';
                                    const showMatrix = Boolean(showLevelsIdx[idx]);
                                    const itemScaleCount = [3, 4, 5].includes(criteria[0]?.levels?.length)
                                        ? criteria[0].levels.length
                                        : (Number(d.scaleCount) || scaleLevels);
                                    const levelHeaders = getScaleLabels(itemScaleCount);
                                    const taskMethod = d.scoringMethod || 'analytic';

                                    return (
                                        <div
                                            key={idx}
                                            className={`${styles.suggestCard} ${checked ? styles.suggestCardSelected : ''}`}
                                        >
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
                                                    {isTask ? (
                                                        <span className={styles.metaPill}>
                                                            {taskMethod === 'holistic' ? 'Holistic rubric' : taskMethod === 'points_guide' ? 'Points + guide' : 'Analytic rubric'}
                                                        </span>
                                                    ) : (
                                                        <span className={styles.metaPill}>
                                                            {typeLabel}{item.itemType === 'true_false' && d.tfModified ? ' (Modified)' : ''}
                                                        </span>
                                                    )}
                                                    {d.referenceSource && (
                                                        <span
                                                            className={`${styles.metaPill} ${styles.metaPillSource}`}
                                                            title={`Source: ${formatReferenceSource(d.referenceSource)}`}
                                                        >
                                                            {formatReferenceSource(d.referenceSource)}
                                                        </span>
                                                    )}
                                                </div>

                                                {isTask ? (
                                                    <>
                                                        {d.title && (
                                                            <div style={{ fontSize: 13.5, fontWeight: 600, color: '#111827' }}>
                                                                {d.title}
                                                            </div>
                                                        )}
                                                        <div className={styles.promptEditWrap}>
                                                            <label className={styles.promptEditLabel}>Student instructions</label>
                                                            <AutoResizeTextarea
                                                                rows={2}
                                                                value={item.instruction || ''}
                                                                onChange={e => updateSuggestedPrompt(idx, e.target.value)}
                                                                className={styles.promptEditArea}
                                                                aria-label="Edit task prompt before importing"
                                                            />
                                                        </div>

                                                        {taskMethod === 'analytic' && criteria.length > 0 && (
                                                            <div className={styles.suggestRubricGrid}>
                                                                {!showMatrix ? (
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
                                                                        <div
                                                                            className={styles.matrixHead}
                                                                            style={{ gridTemplateColumns: `minmax(120px, 1.1fr) repeat(${levelHeaders.length}, minmax(115px, 1fr))` }}
                                                                        >
                                                                            <span>Criterion</span>
                                                                            {levelHeaders.map(lbl => (
                                                                                <span key={lbl}>{lbl}</span>
                                                                            ))}
                                                                        </div>
                                                                        {criteria.map((c, ci) => {
                                                                            const lvls = normalizeCriteriaLevels(c.levels, itemScaleCount);
                                                                            const bands = getRubricPointBands(c.points, itemScaleCount);
                                                                            return (
                                                                                <div
                                                                                    key={ci}
                                                                                    className={styles.matrixRow}
                                                                                    style={{ gridTemplateColumns: `minmax(120px, 1.1fr) repeat(${levelHeaders.length}, minmax(115px, 1fr))` }}
                                                                                >
                                                                                    <div className={styles.matrixCritCell}>
                                                                                        <span className={styles.suggestRubricName}>{c.name}</span>
                                                                                        <span className={styles.matrixPtsTag}>{fmtPts(c.points)}</span>
                                                                                    </div>
                                                                                    {lvls.map((lv, li) => (
                                                                                        <div key={li} className={styles.matrixLevelCell}>
                                                                                            {bands[lv.label] && (
                                                                                                <span className={styles.matrixBandTag}>{bands[lv.label]}</span>
                                                                                            )}
                                                                                            <span>{lv.desc || '—'}</span>
                                                                                        </div>
                                                                                    ))}
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                                <div className={styles.suggestRubricFoot}>
                                                                    <button
                                                                        type="button"
                                                                        className={styles.textActionBtn}
                                                                        onClick={() => setShowLevelsIdx(p => ({ ...p, [idx]: !p[idx] }))}
                                                                    >
                                                                        <Sliders size={11} />
                                                                        {showMatrix ? 'Compact view' : `Rubric matrix (${itemScaleCount} levels)`}
                                                                    </button>
                                                                </div>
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
                                                                <strong style={{ fontSize: 11, textTransform: 'uppercase', color: '#64748B' }}>Expected Answer Guide</strong>
                                                                <span>{d.answerGuide}</span>
                                                            </div>
                                                        )}
                                                    </>
                                                ) : (
                                                    <>
                                                        {item.instruction && (
                                                            <p className={styles.suggestText}>{item.instruction}</p>
                                                        )}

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
                                <p className={styles.demoNote}>Showing your last suggestions for this ILO (nothing has changed since). Click Regenerate for new ones.</p>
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
                        <button type="button" className={styles.secondaryBtn} onClick={onClose}>
                            Cancel
                        </button>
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
                                    : `Add ${isRubric ? 'tasks' : 'questions'}`}
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default AiSuggestModal;
