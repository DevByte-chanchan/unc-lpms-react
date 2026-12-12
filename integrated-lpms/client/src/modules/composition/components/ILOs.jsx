import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Inbox, Search } from "react-feather";
import { stripOutcomeBrackets } from '../../../shared/outcomeText.js';
import covStyles from '../styles/ILOs.module.sass';
import { CourseCoverageBoardSkeleton } from './LoadingSkeleton.jsx';

const CalendarIcon = () => (
    <svg className={`${covStyles.icon} ${covStyles.iconXs}`} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <line x1="16" y1="2" x2="16" y2="6" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
);

const ClockIcon = () => (
    <svg className={`${covStyles.icon} ${covStyles.iconXs}`} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
    </svg>
);

const FlagIcon = () => (
    <svg className={`${covStyles.icon} ${covStyles.iconXs}`} viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
        <line x1="4" y1="22" x2="4" y2="15" />
    </svg>
);

const ILOs = ({ offeringID, revisionNum, status, styles, fetchJson }) => {
    const navigate = useNavigate();
    const [iloData, setIloData] = useState({ course: null, courseOutcomes: [], ilos: [] });
    const [validationData, setValidationData] = useState(null);
    const [loading, setLoading] = useState(Boolean(offeringID && revisionNum));
    const [error, setError] = useState(null);
    const [commentCounts, setCommentCounts] = useState({});
    const [weekCommentBreakdown, setWeekCommentBreakdown] = useState({});
    const [searchTerm, setSearchTerm] = useState('');
    const [isWeek1MenuOpen, setIsWeek1MenuOpen] = useState(false);

    const week1AnchorRef = useRef(null);

    // 1. Fetch main ILO Data layer + live per-week validation slices in parallel
    useEffect(() => {
        if (!offeringID || !revisionNum) return;
        let mounted = true;

        async function fetchILOsAndValidation() {
            setLoading(true);
            setError(null);
            try {
                const [data, valRes] = await Promise.all([
                    fetchJson(`/api/ilos/${offeringID}/${revisionNum}`),
                    fetchJson(`/api/courses/${offeringID}/${revisionNum}/weekly-validation`).catch(() => null)
                ]);

                if (!mounted) return;
                const processedILOs = [];
                const processedCourseOutcomes = [];
                let coDisplayCounter = 1;

                for (const co of (data?.courseOutcomes || [])) {
                    const sortedIlos = [...(co.ilos || [])].sort((a, b) => a.id - b.id);
                    let iloDisplaySequence = 1;
                    const cleanCoDescription = (co.description || '').replace(/^CO\s*\d+\s*:\s*/i, '').trim();

                    sortedIlos.forEach((ilo) => {
                        const isOrientation = Boolean(ilo.isOrientation);
                        const iloNumber = isOrientation ? 0 : iloDisplaySequence;
                        const label = isOrientation ? "Course Orientation" : `CO ${coDisplayCounter} - ILO ${iloNumber}`;

                        const defaultOrientHours = data.course?.orientationHours ?? (data.course?.courseHasLab === false ? 1 : 2);
                        processedILOs.push({
                            ...ilo,
                            co_id: co.co_id,
                            coNumber: coDisplayCounter,
                            coDescription: cleanCoDescription,
                            iloNumber: iloNumber,
                            isOrientation: isOrientation,
                            entryLabel: label,
                            hours: isOrientation ? (ilo.hours ?? defaultOrientHours) : (ilo.hours || 0),
                            formattedWeekStr: isOrientation ? (ilo.formattedWeekStr || 'Week 1') : (ilo.formattedWeekStr || '')
                        });

                        if (!isOrientation) iloDisplaySequence++;
                    });

                    processedCourseOutcomes.push({
                        ...co,
                        coNumber: coDisplayCounter,
                        description: cleanCoDescription,
                        hours: co.hours ?? 0,
                        formattedWeekStr: co.formattedWeekStr || ''
                    });

                    coDisplayCounter++;
                }

                setIloData({ course: data?.course || null, courseOutcomes: processedCourseOutcomes, ilos: processedILOs });
                setValidationData(valRes || null);
            } catch (err) {
                console.error(err);
                if (!mounted) return;
                setError(err.message);
            } finally {
                if (mounted) setLoading(false);
            }
        }

        fetchILOsAndValidation();
        return () => { mounted = false; };
    }, [offeringID, revisionNum, fetchJson]);

    // Refresh weekly validation silently on window focus (matches SyllabusSections Submit check)
    const refreshValidation = useCallback(async () => {
        if (!offeringID || !revisionNum) return;
        try {
            const valRes = await fetchJson(`/api/courses/${offeringID}/${revisionNum}/weekly-validation`);
            setValidationData(valRes || null);
        } catch {
            // Keep existing validation state on transient refresh failure
        }
    }, [offeringID, revisionNum, fetchJson]);

    useEffect(() => {
        const onFocus = () => refreshValidation();
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [refreshValidation]);

    // 2. Dynamic Badge Counter: Fetches unresolved comment counts per week in a single batched request
    useEffect(() => {
        if (status !== 'returned' || !offeringID) {
            setCommentCounts({});
            setWeekCommentBreakdown({});
            return;
        }
        let mounted = true;

        async function gatherAllCommentCounts() {
            try {
                const res = await fetchJson(`/api/comments/unresolved-counts/${encodeURIComponent(offeringID)}/${encodeURIComponent(revisionNum || 1)}`);
                if (!mounted) return;
                const byWeek = res?.byWeek || {};
                const localCountsMap = {};
                const localBreakdown = {};
                Object.entries(byWeek).forEach(([weekId, counts]) => {
                    if (counts?.topics > 0) localCountsMap[`${weekId}_topics`] = Number(counts.topics);
                    if (counts?.tlas > 0) localCountsMap[`${weekId}_tlas`] = Number(counts.tlas);
                    if (counts?.references > 0) localCountsMap[`${weekId}_references`] = Number(counts.references);

                    const totalCount = Number(counts?.total) || (
                        (Number(counts?.topics) || 0) +
                        (Number(counts?.tlas) || 0) +
                        (Number(counts?.references) || 0)
                    );
                    const hasSplit = Boolean(counts?.orientation || counts?.regular);
                    localBreakdown[String(weekId)] = {
                        total: totalCount,
                        orientation: hasSplit ? (Number(counts?.orientation?.total) || 0) : 0,
                        regular: hasSplit ? (Number(counts?.regular?.total) || 0) : totalCount
                    };
                });
                setCommentCounts(localCountsMap);
                setWeekCommentBreakdown(localBreakdown);
            } catch (err) {
                console.error("Error fetching unresolved comment counts:", err);
            }
        }

        gatherAllCommentCounts();
        return () => { mounted = false; };
    }, [offeringID, revisionNum, status, fetchJson]);

    // Click-outside & Escape dismissal for the Week 1 Chooser Popover
    useEffect(() => {
        if (!isWeek1MenuOpen) return undefined;
        const handleClickOutside = (event) => {
            if (week1AnchorRef.current && !week1AnchorRef.current.contains(event.target)) {
                setIsWeek1MenuOpen(false);
            }
        };
        const handleEscape = (event) => {
            if (event.key === 'Escape') setIsWeek1MenuOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleEscape);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [isWeek1MenuOpen]);

    const getBadgeCount = useCallback((weekId, type) => {
        return commentCounts[`${weekId}_${type}`] || 0;
    }, [commentCounts]);

    const getTotalBadgeCount = useCallback((weekId) => {
        const splitTotal = weekCommentBreakdown[String(weekId)]?.total;
        if (splitTotal !== undefined) return splitTotal;
        return getBadgeCount(weekId, 'references') + getBadgeCount(weekId, 'topics') + getBadgeCount(weekId, 'tlas');
    }, [weekCommentBreakdown, getBadgeCount]);

    const getWeekSplitCommentCounts = useCallback((weekId) => {
        const entry = weekCommentBreakdown[String(weekId)];
        if (entry) return entry;
        const fallback = getBadgeCount(weekId, 'references') + getBadgeCount(weekId, 'topics') + getBadgeCount(weekId, 'tlas');
        return { total: fallback, orientation: 0, regular: fallback };
    }, [weekCommentBreakdown, getBadgeCount]);

    // Derive dynamic per-CO week tiles & validation states directly from backend schedule + weekly-validation
    const scheduleModel = useMemo(() => {
        const groups = Array.isArray(validationData?.groups) ? validationData.groups : [];
        const orientationGroup = groups.find((g) => g.isOrientation);
        const orientationSlice = orientationGroup?.weeks?.[0] || null;
        const orientationIlo = iloData.ilos.find((i) => i.isOrientation) || null;
        const hasOrientation = Boolean(orientationSlice || orientationIlo);
        const isOrientationValid = validationData ? Boolean(orientationSlice?.isValid) : false;

        const orientationWeekId = orientationSlice?.week_id
            || iloData.courseOutcomes[0]?.weeks?.[0]?.week_id
            || orientationIlo?.id
            || null;
        const orientationHours = orientationSlice?.hours
            ?? orientationIlo?.hours
            ?? iloData.course?.orientationHours
            ?? (iloData.course?.courseHasLab === false ? 1 : 2);

        const groupByCoId = new Map();
        const groupByCoNumber = new Map();
        groups.forEach((g) => {
            if (g.isOrientation) return;
            if (g.co_id != null) groupByCoId.set(Number(g.co_id), g);
            if (g.coNumber != null) groupByCoNumber.set(Number(g.coNumber), g);
        });

        // Mirror iloController's 18-week counter as fallback if validationData is unavailable
        let fallbackWeekCursor = 1;
        let totalInstructionalWeeks = 0;
        let accomplishedWeeksCount = 0;

        const coModels = iloData.courseOutcomes.map((co, coIndex) => {
            if (coIndex === 2 || fallbackWeekCursor === 9) {
                if (fallbackWeekCursor <= 9) fallbackWeekCursor = 10;
            }

            const coValGroup = groupByCoId.get(Number(co.co_id)) || groupByCoNumber.get(Number(co.coNumber)) || null;
            const rawWeeks = Array.isArray(co.weeks) ? co.weeks : [];
            const valWeeks = Array.isArray(coValGroup?.weeks) ? coValGroup.weeks : [];

            const weekTiles = rawWeeks.map((w, wIdx) => {
                const seqFallback = fallbackWeekCursor++;
                const matchedVal = valWeeks.find((vw) => Number(vw.week_id) === Number(w.week_id)) || valWeeks[wIdx] || null;
                const weekNumber = matchedVal?.weekNumber ?? seqFallback;
                const isWeek1 = (coIndex === 0 && wIdx === 0) || weekNumber === 1;
                const isContentValid = validationData ? Boolean(matchedVal?.isValid) : false;
                const isTileValid = isWeek1 && hasOrientation
                    ? (isOrientationValid && isContentValid)
                    : isContentValid;

                return {
                    week_id: w.week_id,
                    weekNumber,
                    paddedNumber: String(weekNumber).padStart(2, '0'),
                    hours: matchedVal?.hours ?? w.hours ?? null,
                    isWeek1,
                    isContentValid,
                    isTileValid,
                    invalidColumns: Array.isArray(matchedVal?.invalidColumns) ? matchedVal.invalidColumns : []
                };
            });

            const validWeeksInCo = weekTiles.filter((t) => t.isTileValid).length;
            totalInstructionalWeeks += weekTiles.length;
            accomplishedWeeksCount += validWeeksInCo;

            // Since Course Orientation is combined inside CO1's Week 1 tile on this board,
            // include its Week 1 orientation hours in CO1's displayed total (e.g. 18 + 2 = 20 Hrs, or 11 + 1 = 12 Hrs).
            const hasWeek1InCo = weekTiles.some((t) => t.isWeek1);
            const totalCoHours = hasWeek1InCo
                ? Math.round(((Number(co.hours) || 0) + (Number(orientationHours) || 0)) * 100) / 100
                : (Number(co.hours) || 0);

            return {
                ...co,
                hours: totalCoHours,
                weekTiles,
                validWeeksInCo,
                totalWeeksInCo: weekTiles.length
            };
        });

        return {
            coModels,
            hasOrientation,
            isOrientationValid,
            orientationWeekId,
            orientationHours,
            orientationIlo,
            totalInstructionalWeeks,
            accomplishedWeeksCount,
            emptyWeeksCount: Math.max(0, totalInstructionalWeeks - accomplishedWeeksCount),
            unresolvedCommentCount: status === 'returned' ? Number(validationData?.unresolvedCommentCount || 0) : 0
        };
    }, [iloData, validationData, status]);

    if (loading) {
        return (
            <section className={covStyles.plannerRoot}>
                <CourseCoverageBoardSkeleton cards={3} />
            </section>
        );
    }

    if (error) {
        return <div className={styles.errorContainer}>Error: {error}</div>;
    }

    // Client-side search filtering (matches CO number, ILO number, description, or "orientation")
    const lowerSearch = searchTerm.trim().toLowerCase();
    const filteredIlos = iloData.ilos.filter((ilo) => {
        if (!lowerSearch) return true;
        const matchLabel = (ilo.entryLabel || '').toLowerCase().includes(lowerSearch);
        const matchDesc = stripOutcomeBrackets(ilo.description || '').toLowerCase().includes(lowerSearch);
        const matchCoDesc = stripOutcomeBrackets(ilo.coDescription || '').toLowerCase().includes(lowerSearch);
        const matchCoTag = `co${ilo.coNumber}`.includes(lowerSearch) || `course outcome ${ilo.coNumber}`.includes(lowerSearch);
        return matchLabel || matchDesc || matchCoDesc || matchCoTag;
    });

    const coListForGrid = [];
    scheduleModel.coModels.forEach((co, coIndex) => {
        const currentIlos = filteredIlos.filter((i) => i.co_id === co.co_id && !i.isOrientation);
        const orientationMatches = coIndex === 0 && filteredIlos.some((i) => i.isOrientation);
        const fallbackIlos = orientationMatches
            ? iloData.ilos.filter((i) => i.co_id === co.co_id && !i.isOrientation)
            : [];
        const gridIlos = currentIlos.length > 0 ? currentIlos : fallbackIlos;

        if (gridIlos.length > 0 || (!lowerSearch && co.weekTiles.length > 0)) {
            coListForGrid.push({
                ...co,
                gridIlos
            });
        }
    });

    const renderExamMilestone = (key, title, meta) => {
        const hasExamWeekMeta = Boolean(meta);
        return (
            <div
                key={key}
                className={`${covStyles.msBarD} ${hasExamWeekMeta ? covStyles.msBarMajor : ''}`}
            >
                <span className={covStyles.msBarLeft}>
                    <FlagIcon />
                    <span>{title}</span>
                </span>
                {hasExamWeekMeta && (
                    <span className={covStyles.msRightTag}>{meta}</span>
                )}
            </div>
        );
    };

    const handleWeekTileClick = (tile) => {
        if (tile.isWeek1 && scheduleModel.hasOrientation) {
            setIsWeek1MenuOpen((prev) => !prev);
            return;
        }
        setIsWeek1MenuOpen(false);
        navigate(`/topics/form/${tile.week_id}/${status}`);
    };

    const openWeek1Orientation = () => {
        setIsWeek1MenuOpen(false);
        if (!scheduleModel.orientationWeekId) return;
        navigate(`/topics/form/${scheduleModel.orientationWeekId}/${status}?orientation=true`);
    };

    const openWeek1Content = (weekId) => {
        setIsWeek1MenuOpen(false);
        navigate(`/topics/form/${weekId}/${status}`);
    };

    const formatHoursLabel = (hrs) => {
        const num = Number(hrs);
        if (!Number.isFinite(num) || num <= 0) return '';
        return `${num} ${num === 1 ? 'Hr' : 'Hrs'}`;
    };

    return (
        <section className={covStyles.plannerRoot}>
            <div className={styles.iloHeader}>
                <div className={styles.iloSearchContainer}>
                    <Search color="#94A3B8" size={17} />
                    <input
                        type="text"
                        placeholder="Search ILO number, CO number, or description..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
            </div>

            {/* Top Summary Strip (Dynamic Counts from Existing Computations) */}
            {scheduleModel.totalInstructionalWeeks > 0 && (
                <div className={covStyles.statusStrip}>
                    <div className={covStyles.statusStripLeft}>
                        <CalendarIcon />
                        <span>
                            <strong>{scheduleModel.accomplishedWeeksCount} of {scheduleModel.totalInstructionalWeeks}</strong> weeks accomplished
                        </span>
                        {scheduleModel.emptyWeeksCount > 0 ? (
                            <span className={covStyles.emptyPill}>
                                {scheduleModel.emptyWeeksCount} empty week{scheduleModel.emptyWeeksCount === 1 ? '' : 's'} remaining
                            </span>
                        ) : scheduleModel.unresolvedCommentCount > 0 ? (
                            <span className={covStyles.emptyPill}>
                                {scheduleModel.unresolvedCommentCount} unresolved comment{scheduleModel.unresolvedCommentCount === 1 ? '' : 's'} remaining
                            </span>
                        ) : (
                            <span className={covStyles.donePill}>
                                All weeks accomplished &mdash; Ready to submit
                            </span>
                        )}
                    </div>
                    <span className={covStyles.statusStripHint}>
                        Click any week tile to open its weekly content form
                    </span>
                </div>
            )}

            <div className={styles['ilo-container']}>
                {coListForGrid.length === 0 ? (
                    <div className={styles.emptyStateContainer} style={{ padding: '40px' }}>
                        <Inbox size={40} strokeWidth={1} />
                        <span>No matching results found.</span>
                    </div>
                ) : (
                    <div className={covStyles.boardList}>
                        {coListForGrid.map((co, coIndex, array) => {
                            const gridExams = [];
                            const nextCo = array[coIndex + 1];

                            const examWeekHrs = iloData.course?.examWeekHours || iloData.course?.weeklyContactHours || 5;
                            const examHrUnit = Number(examWeekHrs) === 1 ? 'Hr' : 'Hrs';

                            if (co.coNumber === 1 && (!nextCo || nextCo.coNumber === 2) && !lowerSearch) {
                                gridExams.push(renderExamMilestone('grid-prelim', 'Prelim', null));
                            }
                            if (co.coNumber === 2 && (!nextCo || nextCo.coNumber === 3) && !lowerSearch) {
                                gridExams.push(renderExamMilestone('grid-midterm', 'Midterm', `Week 9 • ${examWeekHrs} ${examHrUnit}`));
                            }
                            if (co.coNumber === 3 && (!nextCo || nextCo.coNumber === 4) && !lowerSearch) {
                                gridExams.push(renderExamMilestone('grid-semifinal', 'Semifinal', null));
                            }
                            if (co.coNumber === 4 && (!nextCo || nextCo.coNumber > 4) && !lowerSearch) {
                                gridExams.push(renderExamMilestone('grid-finals', 'Final', `Week 18 • ${examWeekHrs} ${examHrUnit}`));
                            }

                            const hasEmptyWeeks = co.validWeeksInCo < co.totalWeeksInCo;
                            const hasWeek1InCo = co.weekTiles.some((t) => t.isWeek1);
                            const iloCount = co.gridIlos.length;
                            const iloGridModifier = iloCount === 1
                                ? covStyles.iloGrid1
                                : iloCount === 2
                                    ? covStyles.iloGrid2
                                    : '';

                            const coHoursUnit = Number(co.hours) === 1 ? 'Hr' : 'Hrs';
                            const orientHoursLabel = formatHoursLabel(scheduleModel.orientationHours);

                            return (
                                <React.Fragment key={`grid-frag-${co.co_id}`}>
                                    <section
                                        className={`${covStyles.splitCard} ${hasWeek1InCo && isWeek1MenuOpen ? covStyles.splitCardElevated : ''}`}
                                    >
                                        {/* LEFT: Textured Pinned Classroom Schedule Board (ONLY CO + Count Header & Week Grid) */}
                                        <div className={`${covStyles.splitLeft} ${covStyles.texDiag}`}>
                                            <div className={covStyles.vdHeadStrip}>
                                                <span className={covStyles.vdCoLabel}>{`CO${co.coNumber}`}</span>
                                                <span
                                                    className={`${covStyles.vdProgressPill} ${hasEmptyWeeks ? covStyles.isIncomplete : covStyles.isComplete}`}
                                                    title={
                                                        hasEmptyWeeks
                                                            ? `${co.validWeeksInCo} of ${co.totalWeeksInCo} weeks accomplished`
                                                            : `All ${co.totalWeeksInCo} weeks accomplished`
                                                    }
                                                >
                                                    {co.validWeeksInCo}/{co.totalWeeksInCo}
                                                </span>
                                            </div>

                                            <div className={covStyles.grid2x2}>
                                                {co.weekTiles.map((tile) => {
                                                    const weekCommentSplit = status === 'returned'
                                                        ? getWeekSplitCommentCounts(tile.week_id)
                                                        : { total: 0, orientation: 0, regular: 0 };
                                                    const weekCommentCount = weekCommentSplit.total;
                                                    const orientCommentCount = weekCommentSplit.orientation;
                                                    const regularCommentCount = weekCommentSplit.regular;
                                                    const isWeek1Chooser = tile.isWeek1 && scheduleModel.hasOrientation;
                                                    const wk1ContentHoursLabel = formatHoursLabel(tile.hours);

                                                    const wk1CommentParts = [];
                                                    if (orientCommentCount > 0) {
                                                        wk1CommentParts.push(`${orientCommentCount} in Course Orientation`);
                                                    }
                                                    if (regularCommentCount > 0) {
                                                        wk1CommentParts.push(`${regularCommentCount} in Week 1 Learning Content`);
                                                    }

                                                    const tileTitle = isWeek1Chooser
                                                        ? `Week ${tile.weekNumber} — Click to choose Course Orientation or Week 1 Learning Content${wk1CommentParts.length > 0 ? ` (${wk1CommentParts.join(', ')})` : (weekCommentCount > 0 ? ` (${weekCommentCount} unresolved comment${weekCommentCount === 1 ? '' : 's'})` : '')}`
                                                        : `Week ${tile.weekNumber}${tile.isTileValid ? ' (Accomplished)' : ' (Incomplete / Empty)'}${weekCommentCount > 0 ? ` • ${weekCommentCount} unresolved comment${weekCommentCount === 1 ? '' : 's'}` : ''}`;

                                                    return (
                                                        <div
                                                            key={tile.week_id}
                                                            className={covStyles.tileAnchor}
                                                            ref={isWeek1Chooser ? week1AnchorRef : undefined}
                                                        >
                                                            <button
                                                                type="button"
                                                                className={`${covStyles.vdTile} ${!tile.isTileValid ? covStyles.vdTileEmpty : ''} ${isWeek1Chooser && isWeek1MenuOpen ? covStyles.vdTileActive : ''}`}
                                                                onClick={() => handleWeekTileClick(tile)}
                                                                aria-haspopup={isWeek1Chooser ? 'menu' : undefined}
                                                                aria-expanded={isWeek1Chooser ? isWeek1MenuOpen : undefined}
                                                                title={tileTitle}
                                                            >
                                                                <span className={covStyles.vdPin} aria-hidden="true" />
                                                                <span className={covStyles.vaWk}>Week</span>
                                                                <span className={covStyles.vaNum}>{tile.paddedNumber}</span>
                                                                {weekCommentCount > 0 && (
                                                                    <span
                                                                        className={covStyles.tileCommentBadge}
                                                                        aria-label={`${weekCommentCount} unresolved comment${weekCommentCount === 1 ? '' : 's'}`}
                                                                    >
                                                                        {weekCommentCount}
                                                                    </span>
                                                                )}
                                                            </button>

                                                            {/* WEEK 1 ONLY: Clean Studio Chooser Popover */}
                                                            {isWeek1Chooser && isWeek1MenuOpen && (
                                                                <div className={covStyles.wk1Popover} role="menu" aria-label="Week 1 Options">
                                                                    <div className={covStyles.wk1PopoverHeader}>Week 1 Options</div>
                                                                    <button
                                                                        type="button"
                                                                        role="menuitem"
                                                                        className={`${covStyles.wk1Option} ${orientCommentCount > 0 ? covStyles.wk1OptionHasComments : ''}`}
                                                                        onClick={openWeek1Orientation}
                                                                    >
                                                                        <span className={covStyles.wk1OptionMain}>
                                                                            <span className={covStyles.wk1Title}>Course Orientation</span>
                                                                            <span className={covStyles.wk1Sub}>
                                                                                Syllabus &amp; course overview{orientHoursLabel ? ` · ${orientHoursLabel}` : ''}
                                                                            </span>
                                                                        </span>
                                                                        <span className={covStyles.wk1OptionMeta}>
                                                                            {orientCommentCount > 0 && (
                                                                                <span
                                                                                    className={covStyles.wk1CommentBadge}
                                                                                    title={`${orientCommentCount} unresolved reviewer comment${orientCommentCount === 1 ? '' : 's'} in Course Orientation`}
                                                                                >
                                                                                    {orientCommentCount} {orientCommentCount === 1 ? 'comment' : 'comments'}
                                                                                </span>
                                                                            )}
                                                                            <span
                                                                                className={`${covStyles.wk1Dot} ${scheduleModel.isOrientationValid ? covStyles.wk1DotDone : covStyles.wk1DotEmpty}`}
                                                                                title={scheduleModel.isOrientationValid ? 'Accomplished' : 'Incomplete / empty'}
                                                                            />
                                                                        </span>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        role="menuitem"
                                                                        className={`${covStyles.wk1Option} ${regularCommentCount > 0 ? covStyles.wk1OptionHasComments : ''}`}
                                                                        onClick={() => openWeek1Content(tile.week_id)}
                                                                    >
                                                                        <span className={covStyles.wk1OptionMain}>
                                                                            <span className={covStyles.wk1Title}>Week 1 Learning Content</span>
                                                                            <span className={covStyles.wk1Sub}>
                                                                                Weekly topics, TLAs &amp; references{wk1ContentHoursLabel ? ` · ${wk1ContentHoursLabel}` : ''}
                                                                            </span>
                                                                        </span>
                                                                        <span className={covStyles.wk1OptionMeta}>
                                                                            {regularCommentCount > 0 && (
                                                                                <span
                                                                                    className={covStyles.wk1CommentBadge}
                                                                                    title={`${regularCommentCount} unresolved reviewer comment${regularCommentCount === 1 ? '' : 's'} in Week 1 Learning Content`}
                                                                                >
                                                                                    {regularCommentCount} {regularCommentCount === 1 ? 'comment' : 'comments'}
                                                                                </span>
                                                                            )}
                                                                            <span
                                                                                className={`${covStyles.wk1Dot} ${tile.isContentValid ? covStyles.wk1DotDone : covStyles.wk1DotEmpty}`}
                                                                                title={tile.isContentValid ? 'Accomplished' : 'Incomplete / empty'}
                                                                            />
                                                                        </span>
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* RIGHT: Existing CO Details & Target ILOs (Preserves computed week range & hours pill) */}
                                        <div className={covStyles.splitRight}>
                                            <div>
                                                <div className={covStyles.coTitleRow}>
                                                    <strong className={covStyles.coTitleText}>
                                                        {`Course Outcome ${co.coNumber}`}
                                                    </strong>
                                                    <span className={covStyles.hrsPill}>
                                                        <ClockIcon />
                                                        <span>
                                                            {co.formattedWeekStr ? `${co.formattedWeekStr} \u2022 ` : ''}
                                                            {co.hours} {coHoursUnit}
                                                        </span>
                                                    </span>
                                                </div>
                                                {co.description && (
                                                    <p className={covStyles.coStatement}>
                                                        {stripOutcomeBrackets(co.description)}
                                                    </p>
                                                )}
                                            </div>

                                            {co.gridIlos.length > 0 && (
                                                <div>
                                                    <div className={covStyles.iloLabel}>Target Intended Learning Outcomes</div>
                                                    <div className={`${covStyles.iloGrid3} ${iloGridModifier}`.trim()}>
                                                        {co.gridIlos.map((ilo) => (
                                                            <div key={ilo.id} className={covStyles.iloBox}>
                                                                <span className={covStyles.iloTag}>
                                                                    ILO {ilo.iloNumber}
                                                                </span>
                                                                <div>{stripOutcomeBrackets(ilo.description)}</div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </section>
                                    {gridExams}
                                </React.Fragment>
                            );
                        })}
                    </div>
                )}
            </div>
        </section>
    );
};

export default ILOs;
