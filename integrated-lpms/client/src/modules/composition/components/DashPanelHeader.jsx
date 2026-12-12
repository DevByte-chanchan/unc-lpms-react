import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, ExternalLink, Check, Lock } from 'react-feather';
import { usePeriod, rankPeriod, termName } from '../../../shared/period.jsx';
import styles from '../styles/Dashboard.module.sass';

/**
 * DASH-10: Document Sheet Folder Tabs header shared by the Instructor Dashboard's
 * Assigned Learning Plans and Assigned TOS panels.
 *
 * Preserves 100% of app-wide term selection (shared/period.jsx), dynamic status tabs,
 * live counts, and full-page navigation while keeping the header compact and seamless.
 */
const DashPanelHeader = ({
    title,
    totalCount = 0,
    statusTabs = [],
    selectedStatus,
    onSelectStatus,
    onExpand,
    expandTitle = 'Open full page',
}) => {
    const { periods, currentPeriod, activeTerm, isCurrentTermActive, setCurrentPeriodId } = usePeriod();
    const empty = !Array.isArray(periods) || periods.length === 0;

    const orderedPeriods = useMemo(() => {
        if (!Array.isArray(periods)) return [];
        const rest = periods
            .filter((p) => !activeTerm || p.id !== activeTerm.id)
            .sort((a, b) => rankPeriod(b) - rankPeriod(a));
        return activeTerm ? [activeTerm, ...rest] : rest;
    }, [periods, activeTerm]);

    const [ddOpen, setDdOpen] = useState(false);
    const ddRef = useRef(null);
    const listId = useId();

    useEffect(() => {
        if (!ddOpen) return undefined;
        const onMouseDown = (e) => {
            if (ddRef.current && !ddRef.current.contains(e.target)) {
                setDdOpen(false);
            }
        };
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setDdOpen(false);
        };
        document.addEventListener('mousedown', onMouseDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onMouseDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [ddOpen]);

    const selectedTermLabel = empty
        ? 'No terms yet'
        : (currentPeriod ? termName(currentPeriod) : 'Select term');

    const handlePickPeriod = (id) => {
        setCurrentPeriodId(id);
        setDdOpen(false);
    };

    return (
        <div className={styles.h10}>
            {/* Top Row: Title + Count Pill (Left) | Compact Term Picker + Expand Button (Right) */}
            <div className={styles.h10Top}>
                <div className={styles.h10Left}>
                    <h3 className={styles.panelTitle}>{title}</h3>
                    <span className={styles.countPill} title={`Total: ${totalCount}`}>
                        {totalCount}
                    </span>
                </div>

                <div className={styles.h10Right}>
                    {currentPeriod && !isCurrentTermActive && (
                        <span className={styles.pastTermTag} title="Past term — view only">
                            <Lock size={10} aria-hidden="true" />
                            Past term
                        </span>
                    )}

                    <div className={styles.ddWrap} ref={ddRef}>
                        <button
                            type="button"
                            className={`${styles.termTrigger} ${ddOpen ? styles.termTriggerOpen : ''}`}
                            onClick={() => !empty && setDdOpen((v) => !v)}
                            disabled={empty}
                            aria-haspopup="listbox"
                            aria-expanded={ddOpen}
                            aria-controls={ddOpen ? listId : undefined}
                            aria-label={`Academic term: ${selectedTermLabel}`}
                            title={selectedTermLabel}
                        >
                            <Calendar size={12.5} className={styles.calIco} aria-hidden="true" />
                            <span className={styles.termTriggerLabel}>{selectedTermLabel}</span>
                            <ChevronDown size={12.5} className={styles.chevIco} aria-hidden="true" />
                        </button>

                        {ddOpen && !empty && (
                            <div
                                id={listId}
                                role="listbox"
                                aria-label="Academic terms"
                                className={styles.ddMenu}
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
                                            className={`${styles.ddItem} ${isSelected ? styles.ddItemActive : ''}`}
                                            onClick={() => handlePickPeriod(p.id)}
                                            title={isCurrent ? 'Current term' : 'Past term — view only'}
                                        >
                                            <span className={styles.ddItemLeft}>
                                                {isSelected ? (
                                                    <Check size={13} className={styles.ddCheck} aria-hidden="true" />
                                                ) : (
                                                    <span className={styles.ddCheckSpacer} />
                                                )}
                                                <span>{termName(p)}</span>
                                            </span>
                                            {isCurrent ? (
                                                <span className={styles.ddCurrentBadge}>Current</span>
                                            ) : (
                                                <Lock size={12} className={styles.ddLockIcon} aria-hidden="true" />
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        className={styles.btnExpand}
                        onClick={onExpand}
                        title={expandTitle}
                        aria-label={expandTitle}
                    >
                        <ExternalLink size={15} aria-hidden="true" />
                    </button>
                </div>
            </div>

            {/* Bottom Row: Compact Attached Document-Sheet Status Tabs */}
            <div className={styles.h10Tabs} role="tablist" aria-label={`${title} status filter`}>
                {statusTabs.map((tab) => {
                    const active = selectedStatus === tab.key;
                    return (
                        <button
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            className={`${styles.h10Tab} ${active ? styles.h10TabActive : ''}`}
                            onClick={() => onSelectStatus(tab.key)}
                        >
                            <span>{tab.label}</span>
                            <span className={styles.fNum}>{tab.count ?? 0}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
};

export default DashPanelHeader;
