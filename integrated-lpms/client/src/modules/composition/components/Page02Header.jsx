import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, FileText, Search, List, Grid, Check, Lock } from 'react-feather';
import { usePeriod, rankPeriod, termName } from '../../../shared/period.jsx';
import { titleClass, subtitleClass } from '../../../shared/PageTitle.jsx';
import styles from '../styles/CoursesTable.module.sass';

/**
 * PAGE-02: Two-Tier Studio Header shared by Instructor Assigned Learning Plans
 * and Assigned Table of Specifications full pages.
 *
 * - Tier 1: Title + Subtitle (Left) | Compact Term Picker [+ optional Exam Period Picker] (Right)
 * - Tier 2: Underline Status Tabs (Left) | Compact Search + Showing Count + View Toggle (Right)
 */
const Page02Header = ({
    title,
    subtitle,
    statusTabs = [],
    selectedStatus,
    onSelectStatus,
    searchValue,
    onSearchChange,
    searchPlaceholder = 'Search course code or name...',
    searchLabel = 'Search course code or name',
    showCount = true,
    visibleCount = 0,
    unitNoun = 'courses',
    viewMode = 'grid',
    onViewModeChange,
    examPeriod = null,
    // optional: something shown left of the term picker (the VPAA's "N approved plans" count), and whether the
    // second row (tabs, search, count, view switch) is shown at all
    extra = null,
    showRail = true,
}) => {
    const { periods, currentPeriod, activeTerm, isCurrentTermActive, setCurrentPeriodId } = usePeriod();
    const emptyPeriods = !Array.isArray(periods) || periods.length === 0;

    const orderedPeriods = useMemo(() => {
        if (!Array.isArray(periods)) return [];
        const rest = periods
            .filter((p) => !activeTerm || p.id !== activeTerm.id)
            .sort((a, b) => rankPeriod(b) - rankPeriod(a));
        return activeTerm ? [activeTerm, ...rest] : rest;
    }, [periods, activeTerm]);

    const [termOpen, setTermOpen] = useState(false);
    const [examOpen, setExamOpen] = useState(false);
    const termRef = useRef(null);
    const examRef = useRef(null);
    const termListId = useId();
    const examListId = useId();

    useEffect(() => {
        if (!termOpen && !examOpen) return undefined;
        const onMouseDown = (e) => {
            if (termRef.current && !termRef.current.contains(e.target)) setTermOpen(false);
            if (examRef.current && !examRef.current.contains(e.target)) setExamOpen(false);
        };
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                setTermOpen(false);
                setExamOpen(false);
            }
        };
        document.addEventListener('mousedown', onMouseDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onMouseDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [termOpen, examOpen]);

    const selectedTermLabel = emptyPeriods
        ? 'No terms yet'
        : (currentPeriod ? termName(currentPeriod) : 'Select term');

    const examOptions = examPeriod?.options || [];
    const currentExamOption = examOptions.find((o) => String(o.value) === String(examPeriod?.value)) || examOptions[0];

    const unitLabel = visibleCount === 1 ? unitNoun.replace(/s$/, '') : unitNoun;

    return (
        <header className={styles.p02Head}>
            {/* Tier 1: Page Identity (Left) | Compact Term [+ Exam Period on TOS Only] (Right) */}
            <div className={styles.p02Top}>
                <div className={styles.p02TitleCol}>
                    <h1 className={titleClass}>{title}</h1>
                    {subtitle && <p className={subtitleClass}>{subtitle}</p>}
                </div>

                <div className={styles.p02Controls}>
                    {currentPeriod && !isCurrentTermActive && (
                        <span className={styles.p02PastTermTag} title="Past term — view only">
                            <Lock size={11} aria-hidden="true" />
                            Past term · view only
                        </span>
                    )}

                    {extra}
                    {/* Compact Term Selector */}
                    <div className={styles.p02DdWrap} ref={termRef}>
                        <button
                            type="button"
                            className={`${styles.p02SelectTrigger} ${termOpen ? styles.p02SelectTriggerOpen : ''}`}
                            onClick={() => !emptyPeriods && setTermOpen((v) => !v)}
                            disabled={emptyPeriods}
                            aria-haspopup="listbox"
                            aria-expanded={termOpen}
                            aria-controls={termOpen ? termListId : undefined}
                            aria-label={`Academic term: ${selectedTermLabel}`}
                            title={selectedTermLabel}
                        >
                            <Calendar size={12.5} className={styles.p02MutedIco} aria-hidden="true" />
                            <span className={styles.p02TriggerLabel}>{selectedTermLabel}</span>
                            <ChevronDown size={12.5} className={styles.p02ChevIco} aria-hidden="true" />
                        </button>

                        {termOpen && !emptyPeriods && (
                            <div
                                id={termListId}
                                role="listbox"
                                aria-label="Academic terms"
                                className={styles.p02DdMenu}
                            >
                                {orderedPeriods.map((p) => {
                                    const isSelected = Boolean(currentPeriod && p.id === currentPeriod.id);
                                    const isCurrent = Boolean(activeTerm && p.id === activeTerm.id);
                                    return (
                                        <button
                                            key={p.id}
                                            type="button"
                                            role="option"
                                            aria-selected={isSelected}
                                            className={`${styles.p02DdItem} ${isSelected ? styles.p02DdItemActive : ''}`}
                                            onClick={() => {
                                                setCurrentPeriodId(p.id);
                                                setTermOpen(false);
                                            }}
                                            title={isCurrent ? 'Current term' : 'Past term — view only'}
                                        >
                                            <span className={styles.p02DdItemLeft}>
                                                {isSelected ? (
                                                    <Check size={13} className={styles.p02DdCheck} aria-hidden="true" />
                                                ) : (
                                                    <span className={styles.p02DdCheckSpacer} />
                                                )}
                                                <span>{termName(p)}</span>
                                            </span>
                                            {isCurrent ? (
                                                <span className={styles.p02DdCurrentBadge}>Current</span>
                                            ) : (
                                                <Lock size={12} className={styles.p02DdLockIcon} aria-hidden="true" />
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* TOS PAGE ONLY: Exam Period Selector */}
                    {examPeriod && (
                        <div className={styles.p02DdWrap} ref={examRef}>
                            <button
                                type="button"
                                className={`${styles.p02SelectTrigger} ${examOpen ? styles.p02SelectTriggerOpen : ''}`}
                                onClick={() => setExamOpen((v) => !v)}
                                aria-haspopup="listbox"
                                aria-expanded={examOpen}
                                aria-controls={examOpen ? examListId : undefined}
                                aria-label={`Exam period: ${currentExamOption?.label || examPeriod.value}`}
                                title={currentExamOption?.label || examPeriod.value}
                            >
                                <FileText size={12.5} className={styles.p02MutedIco} aria-hidden="true" />
                                <span className={styles.p02TriggerLabel}>{currentExamOption?.label || examPeriod.value}</span>
                                <ChevronDown size={12.5} className={styles.p02ChevIco} aria-hidden="true" />
                            </button>

                            {examOpen && (
                                <div
                                    id={examListId}
                                    role="listbox"
                                    aria-label="Exam period"
                                    className={`${styles.p02DdMenu} ${styles.p02DdMenuCompact}`}
                                >
                                    {examOptions.map((opt) => {
                                        const isSelected = String(opt.value) === String(examPeriod.value);
                                        return (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                role="option"
                                                aria-selected={isSelected}
                                                className={`${styles.p02DdItem} ${isSelected ? styles.p02DdItemActive : ''}`}
                                                onClick={() => {
                                                    examPeriod.onChange(opt.value);
                                                    setExamOpen(false);
                                                }}
                                            >
                                                <span className={styles.p02DdItemLeft}>
                                                    {isSelected ? (
                                                        <Check size={13} className={styles.p02DdCheck} aria-hidden="true" />
                                                    ) : (
                                                        <span className={styles.p02DdCheckSpacer} />
                                                    )}
                                                    <span>{opt.label}</span>
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Tier 2: Underline Status Tabs (Left) | Compact Search + Showing Count + View Toggle (Right) */}
            {showRail && <div className={styles.p02Rail}>
                <div className={styles.p02Tabs} role="tablist" aria-label="Filter by status">
                    {statusTabs.map((tab) => {
                        const active = selectedStatus === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                className={`${styles.p02Tab} ${active ? styles.p02TabActive : ''}`}
                                onClick={() => onSelectStatus(tab.key)}
                            >
                                <span>{tab.label}</span>
                                <span className={styles.tCnt}>{tab.count}</span>
                            </button>
                        );
                    })}
                </div>

                <div className={styles.p02RailRight}>
                    <label className={styles.p02SearchBox}>
                        <Search size={14} className={styles.p02SearchIco} aria-hidden="true" />
                        <input
                            type="search"
                            className={styles.p02SearchInput}
                            value={searchValue}
                            onChange={(e) => onSearchChange(e.target.value)}
                            placeholder={searchPlaceholder}
                            aria-label={searchLabel}
                        />
                    </label>

                    <div className={styles.p02MetaControls}>
                        {showCount && (
                            <span className={styles.p02ShowingLabel} aria-live="polite">
                                Showing <strong>{visibleCount}</strong> {unitLabel}
                            </span>
                        )}

                        <div className={styles.p02ViewToggle}>
                            <button
                                type="button"
                                className={`${styles.p02ViewBtn} ${viewMode === 'list' ? styles.p02ViewBtnActive : ''}`}
                                onClick={() => onViewModeChange('list')}
                                title="List View"
                                aria-label="List View"
                                aria-pressed={viewMode === 'list'}
                            >
                                <List size={15} aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                className={`${styles.p02ViewBtn} ${viewMode === 'grid' ? styles.p02ViewBtnActive : ''}`}
                                onClick={() => onViewModeChange('grid')}
                                title="Grid View"
                                aria-label="Grid View"
                                aria-pressed={viewMode === 'grid'}
                            >
                                <Grid size={15} aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                </div>
            </div>}
        </header>
    );
};

export default Page02Header;
