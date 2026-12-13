import React, { useState, useEffect } from 'react';
import { CheckCircle, AlertTriangle, XCircle, RefreshCw, X, ArrowRight, Clock, MessageSquare, Check } from 'react-feather';
import styles from '../styles/AiAssistant.module.sass';
import { ShimmerProgressBar, Bone } from './LoadingSkeleton.jsx';

const ALIGNMENT_CATEGORIES = [
    { key: 'co', label: 'CO', fullName: 'Course Outcome' },
    { key: 'ilo', label: 'ILO', fullName: 'Intended Learning Outcome' },
    { key: 'topics', label: 'Topics', fullName: 'Syllabus Topics' },
    { key: 'bloom', label: "Bloom's", fullName: "Bloom's Level" },
    { key: 'scoring', label: 'Scoring', fullName: 'Scoring & Points' }
];

const CATEGORY_LABELS = Object.fromEntries(ALIGNMENT_CATEGORIES.map(c => [c.key, c.label]));
const CATEGORY_FULL = Object.fromEntries(ALIGNMENT_CATEGORIES.map(c => [c.key, c.fullName]));

export const GeminiStar = ({ size = 14, className, style }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        className={className}
        style={style}
        aria-hidden="true"
    >
        <path d="M12 0C12 6.627 6.627 12 0 12C6.627 12 12 17.373 12 24C12 17.373 17.373 12 24 12C17.373 12 12 6.627 12 0Z" />
    </svg>
);

export const AlignmentStatusPill = ({
    state,
    onClick,
    compact = false,
    idleLabel = 'Check Alignment',
    labelPrefix = '',
    active = false,
    isOutdated = false,
    disabled = false,
    disabledTitle = ''
}) => {
    const withPrefix = (txt) => (labelPrefix ? `${labelPrefix} · ${txt}` : txt);
    const activeStyle = active ? { boxShadow: '0 0 0 2px rgba(25, 40, 44, 0.22)' } : undefined;

    if (state?.loading) {
        return (
            <button type="button" className={`${styles.aiBtn} ${compact ? styles.aiBtnCompact : ''}`} disabled>
                <ShimmerProgressBar inline width={compact ? 22 : 28} label={withPrefix('Checking alignment…')} />
                <span>{withPrefix('Checking…')}</span>
            </button>
        );
    }

    if (state?.error) {
        return (
            <button
                type="button"
                className={`${styles.statusTrigger} ${styles.statusMismatch} ${compact ? styles.statusTriggerCompact : ''}`}
                style={activeStyle}
                onClick={onClick}
                title={state.error}
            >
                <AlertTriangle size={12} />
                <span>{withPrefix("Couldn't check")}</span>
            </button>
        );
    }

    if (state?.result) {
        if (isOutdated) {
            return (
                <button
                    type="button"
                    className={`${styles.statusTrigger} ${styles.statusOutdated} ${compact ? styles.statusTriggerCompact : ''}`}
                    style={activeStyle}
                    onClick={onClick}
                    title="Items changed since the last check — click to re-check"
                >
                    <Clock size={12} />
                    <span>{withPrefix('Needs re-check')}</span>
                </button>
            );
        }

        const overall = state.result.overallStatus || 'aligned';
        const findingsCount = Array.isArray(state.result.findings) ? state.result.findings.length : 0;
        const cls = overall === 'mismatch'
            ? styles.statusMismatch
            : overall === 'warning'
                ? styles.statusWarning
                : styles.statusAligned;
        const label = overall === 'aligned'
            ? 'Aligned'
            : overall === 'mismatch'
                ? (findingsCount > 0 ? `${findingsCount} issue${findingsCount === 1 ? '' : 's'} found` : 'Needs attention')
                : (findingsCount > 0 ? `${findingsCount} suggestion${findingsCount === 1 ? '' : 's'}` : 'Review');
        return (
            <button
                type="button"
                className={`${styles.statusTrigger} ${cls} ${compact ? styles.statusTriggerCompact : ''}`}
                style={activeStyle}
                aria-pressed={active}
                onClick={onClick}
                title="Toggle 5-category alignment scorecard"
            >
                {overall === 'aligned'
                    ? <CheckCircle size={12} />
                    : overall === 'mismatch'
                        ? <XCircle size={12} />
                        : <AlertTriangle size={12} />}
                <span>{withPrefix(label)}</span>
            </button>
        );
    }

    return (
        <button
            type="button"
            className={`${styles.aiBtn} ${compact ? styles.aiBtnCompact : ''}`}
            onClick={onClick}
            disabled={disabled}
            title={disabled && disabledTitle ? disabledTitle : undefined}
        >
            <span className={styles.geminiSparkleIcon}>
                <GeminiStar size={compact ? 12 : 13} />
            </span>
            <span>{idleLabel}</span>
        </button>
    );
};

const CategoryChips = ({ categories, categoryNotes, activeCat, onSelectCat }) => (
    <div className={styles.categoryRow}>
        {ALIGNMENT_CATEGORIES.map(({ key, label, fullName }) => {
            const st = categories?.[key] || 'aligned';
            const cls = st === 'mismatch'
                ? styles.catMismatch
                : st === 'warning'
                    ? styles.catWarning
                    : styles.catAligned;
            const isActive = activeCat === key;
            const hasNote = Boolean(categoryNotes?.[key]);
            return (
                <button
                    key={key}
                    type="button"
                    className={`${styles.catChip} ${styles.catChipBtn} ${cls} ${isActive ? styles.catChipActive : ''}`}
                    title={`${fullName}${hasNote ? ' — click for rationale' : ''}`}
                    aria-pressed={isActive}
                    onClick={() => onSelectCat(isActive ? null : key)}
                >
                    {st === 'mismatch' ? <XCircle size={11} /> : st === 'warning' ? <AlertTriangle size={11} /> : <CheckCircle size={11} />}
                    <span>{label}</span>
                </button>
            );
        })}
    </div>
);

const AiAlignmentPanel = ({
    result,
    loading = false,
    error = '',
    isOutdated = false,
    embedded = false,
    onRecheck,
    onClose,
    onCommentFinding = null,
    isFindingCommented = null,
    title = 'Alignment Scorecard'
}) => {
    const [activeCat, setActiveCat] = useState(null);
    useEffect(() => {
        setActiveCat(null);
    }, [result]);

    if (!loading && !error && !result) return null;

    if (loading) {
        return (
            <div className={styles.aiCompactStrip} style={{ borderColor: '#E5E7EB', background: '#F9FAFB', color: '#4B5563', flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                <ShimmerProgressBar label="Checking alignment…" />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} aria-hidden="true">
                    <Bone w={56} h={18} radius={9999} />
                    <Bone w={52} h={18} radius={9999} />
                    <Bone w={68} h={18} radius={9999} />
                    <Bone w={64} h={18} radius={9999} />
                    <Bone w={66} h={18} radius={9999} />
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className={styles.aiCompactStrip} style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B' }}>
                <div className={styles.aiCompactLeft}>
                    <AlertTriangle size={14} />
                    <span>{error}</span>
                </div>
                <div className={styles.aiPanelActions}>
                    {onRecheck && (
                        <button type="button" className={styles.textActionBtn} onClick={onRecheck}>
                            <RefreshCw size={12} /> Retry
                        </button>
                    )}
                    {onClose && (
                        <button type="button" className={styles.textActionBtn} onClick={onClose}>
                            Hide
                        </button>
                    )}
                </div>
            </div>
        );
    }

    const overall = result.overallStatus || 'aligned';
    const findings = Array.isArray(result.findings) ? result.findings : [];
    const categories = result.categories || {
        co: 'aligned',
        ilo: 'aligned',
        topics: 'aligned',
        bloom: 'aligned',
        scoring: 'aligned'
    };
    const categoryNotes = result.categoryNotes || {};

    const allAligned = !isOutdated && overall === 'aligned' && findings.length === 0 && ALIGNMENT_CATEGORIES.every(c => (categories[c.key] || 'aligned') === 'aligned');
    const selectedNote = activeCat
        ? (categoryNotes[activeCat] || findings.find(f => f.category === activeCat)?.message || `${CATEGORY_FULL[activeCat]}: ${categories[activeCat] || 'aligned'}.`)
        : '';

    // Compact scorecard when all 6 categories pass (clickable chips still reveal 1-line rationale!)
    if (allAligned) {
        return (
            <div className={styles.aiCompactWrap}>
                <div className={styles.aiCompactStrip}>
                    <div className={styles.aiCompactLeft} style={{ flexWrap: 'wrap' }}>
                        <CategoryChips
                            categories={categories}
                            categoryNotes={categoryNotes}
                            activeCat={activeCat}
                            onSelectCat={setActiveCat}
                        />
                    </div>
                    <div className={styles.aiPanelActions}>
                        {onRecheck && (
                            <button type="button" className={styles.textActionBtn} onClick={onRecheck}>
                                <RefreshCw size={12} /> Re-check
                            </button>
                        )}
                        {onClose && (
                            <button type="button" className={styles.textActionBtn} onClick={onClose}>
                                Hide
                            </button>
                        )}
                    </div>
                </div>
                {activeCat && (
                    <div className={styles.catRationaleBar}>
                        <strong>{CATEGORY_FULL[activeCat]}</strong>
                        <span>— {selectedNote}</span>
                    </div>
                )}
            </div>
        );
    }

    const panelMod = overall === 'mismatch'
        ? styles.aiPanelMismatch
        : overall === 'warning' || isOutdated
            ? styles.aiPanelWarning
            : styles.aiPanelAligned;

    return (
        <div className={`${styles.aiPanel} ${panelMod}`}>
            <div className={styles.aiPanelHeader}>
                <div className={styles.aiPanelHeaderLeft}>
                    <span className={styles.geminiBadgeSm}>
                        <GeminiStar size={11} />
                    </span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#1E293B' }}>
                        {embedded ? 'Alignment Scorecard' : title}
                    </span>
                    {isOutdated && !embedded && (
                        <span style={{ fontSize: 11.5, fontWeight: 600, color: '#B45309' }}>
                            · Edited since last check
                        </span>
                    )}
                </div>
                <div className={styles.aiPanelActions}>
                    {onRecheck && (
                        <button type="button" className={styles.textActionBtn} onClick={onRecheck}>
                            <RefreshCw size={12} /> Re-check
                        </button>
                    )}
                    {onClose && (
                        <button type="button" className={styles.textActionBtn} onClick={onClose}>
                            Hide
                        </button>
                    )}
                </div>
            </div>

            <div className={styles.aiPanelBody}>
                <CategoryChips
                    categories={categories}
                    categoryNotes={categoryNotes}
                    activeCat={activeCat}
                    onSelectCat={setActiveCat}
                />

                {activeCat && (
                    <div className={styles.catRationaleBar}>
                        <strong>{CATEGORY_FULL[activeCat]}</strong>
                        <span>— {selectedNote}</span>
                    </div>
                )}

                {findings.length === 0 && result.summary && (
                    <p className={styles.aiSummary}>{result.summary}</p>
                )}

                {findings.length > 0 && (() => {
                    const visible = findings.slice(0, 6);
                    const renderRow = (f, idx) => {
                        const tagged = f.taggedBloom || f.currentBloom || null;
                        const detected = f.detectedBloom || f.suggestedBloom || null;
                        const showShift = tagged && detected && tagged !== detected;
                        const catLabel = CATEGORY_LABELS[f.category] || 'ILO';
                        const catStatus = categories?.[f.category];
                        const tagTone = f.severity === 'info'
                            ? ''
                            : catStatus === 'mismatch'
                                ? styles.findingCatTagMismatch
                                : styles.findingCatTagWarning;
                        const canCommentRow = typeof onCommentFinding === 'function' && f.severity !== 'info';
                        const alreadyCommented = canCommentRow && typeof isFindingCommented === 'function'
                            ? Boolean(isFindingCommented(f))
                            : false;
                        return (
                            <div key={idx} className={styles.findingFlatRow}>
                                <span className={`${styles.findingCatTag} ${tagTone}`}>{catLabel}</span>
                                <div className={styles.findingFlatContent}>
                                    <div className={styles.findingFlatLine}>
                                        {f.message && <span className={styles.findingMsg}>{f.message}</span>}
                                        {showShift && (
                                            <span className={styles.bloomShift}>
                                                {tagged} <ArrowRight size={10} /> {detected}
                                            </span>
                                        )}
                                    </div>
                                    {f.suggestion && <p className={styles.findingSuggestion}>→ {f.suggestion}</p>}
                                </div>
                                {canCommentRow && (
                                    <button
                                        type="button"
                                        className={`${styles.findingCommentBtn} ${alreadyCommented ? styles.findingCommentBtnDone : ''}`}
                                        onClick={e => {
                                            e.stopPropagation();
                                            onCommentFinding(f);
                                        }}
                                        title={alreadyCommented ? 'Already has an open comment — click to draft another' : 'Draft a review comment from this finding'}
                                    >
                                        {alreadyCommented ? <Check size={11} /> : <MessageSquare size={11} />}
                                        <span>{alreadyCommented ? 'Commented' : 'Comment'}</span>
                                    </button>
                                )}
                            </div>
                        );
                    };

                    // Embedded inside a single file card: one unified flat list, no subcards and no repeated filename
                    if (embedded) {
                        return (
                            <div className={styles.findingsFlatList}>
                                {visible.map(renderRow)}
                                {findings.length > 6 && (
                                    <div style={{ fontSize: 11.5, color: '#64748B', padding: '4px 2px 0' }}>
                                        +{findings.length - 6} more {findings.length - 6 === 1 ? 'finding' : 'findings'}
                                    </div>
                                )}
                            </div>
                        );
                    }

                    // Top-level ILO scorecard: group findings by target so the same file/question is never repeated across multiple cards
                    const groups = [];
                    const groupMap = new Map();
                    visible.forEach(f => {
                        const key = f.target || 'General';
                        if (!groupMap.has(key)) {
                            const g = { target: key, items: [] };
                            groupMap.set(key, g);
                            groups.push(g);
                        }
                        groupMap.get(key).items.push(f);
                    });

                    return (
                        <div className={styles.findingsList}>
                            {groups.map((g, gi) => (
                                <div key={gi} className={styles.findingGroup}>
                                    <div className={styles.findingGroupHeader}>{g.target}</div>
                                    <div className={styles.findingsFlatList}>
                                        {g.items.map(renderRow)}
                                    </div>
                                </div>
                            ))}
                            {findings.length > 6 && (
                                <div style={{ fontSize: 11.5, color: '#64748B', padding: '2px 2px 0' }}>
                                    +{findings.length - 6} more {findings.length - 6 === 1 ? 'finding' : 'findings'}
                                </div>
                            )}
                        </div>
                    );
                })()}
            </div>
        </div>
    );
};

export default AiAlignmentPanel;
