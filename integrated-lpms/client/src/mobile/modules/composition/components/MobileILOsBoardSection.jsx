import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flag,
  Inbox,
  Search,
  X,
} from 'lucide-react';
import { stripOutcomeBrackets } from '../../../../shared/outcomeText.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/CompositionMobile.module.css';

const formatHoursLabel = (hrs) => {
  const num = Number(hrs);
  if (!Number.isFinite(num) || num <= 0) return '';
  return `${num} ${num === 1 ? 'Hr' : 'Hrs'}`;
};

export function MobileILOsBoardSection({ offeringID, revisionNum, status, fetchJson }) {
  const navigate = useNavigate();
  const [iloData, setIloData] = useState({ course: null, courseOutcomes: [], ilos: [] });
  const [validationData, setValidationData] = useState(null);
  const [loading, setLoading] = useState(Boolean(offeringID && revisionNum));
  const [error, setError] = useState(null);
  const [commentCounts, setCommentCounts] = useState({});
  const [weekCommentBreakdown, setWeekCommentBreakdown] = useState({});
  const [searchTerm, setSearchTerm] = useState('');
  const [week1Sheet, setWeek1Sheet] = useState(null);

  useEffect(() => {
    if (!offeringID || !revisionNum) return undefined;
    let mounted = true;
    setLoading(true);
    setError(null);

    Promise.all([
      fetchJson(`/api/ilos/${offeringID}/${revisionNum}`),
      fetchJson(`/api/courses/${offeringID}/${revisionNum}/weekly-validation`).catch(() => null),
    ])
      .then(([data, valRes]) => {
        if (!mounted) return;
        const processedILOs = [];
        const processedCourseOutcomes = [];
        let coDisplayCounter = 1;

        for (const co of data?.courseOutcomes || []) {
          const sortedIlos = [...(co.ilos || [])].sort((a, b) => a.id - b.id);
          let iloDisplaySequence = 1;
          const cleanCoDescription = (co.description || '').replace(/^CO\s*\d+\s*:\s*/i, '').trim();

          sortedIlos.forEach((ilo) => {
            const isOrientation = Boolean(ilo.isOrientation);
            const iloNumber = isOrientation ? 0 : iloDisplaySequence;
            const label = isOrientation
              ? 'Course Orientation'
              : `CO ${coDisplayCounter} - ILO ${iloNumber}`;
            const defaultOrientHours =
              data.course?.orientationHours ?? (data.course?.courseHasLab === false ? 1 : 2);
            processedILOs.push({
              ...ilo,
              co_id: co.co_id,
              coNumber: coDisplayCounter,
              coDescription: cleanCoDescription,
              iloNumber,
              isOrientation,
              entryLabel: label,
              hours: isOrientation ? ilo.hours ?? defaultOrientHours : ilo.hours || 0,
              formattedWeekStr: isOrientation
                ? ilo.formattedWeekStr || 'Week 1'
                : ilo.formattedWeekStr || '',
            });
            if (!isOrientation) iloDisplaySequence += 1;
          });

          processedCourseOutcomes.push({
            ...co,
            coNumber: coDisplayCounter,
            description: cleanCoDescription,
            hours: co.hours ?? 0,
            formattedWeekStr: co.formattedWeekStr || '',
          });
          coDisplayCounter += 1;
        }

        setIloData({
          course: data?.course || null,
          courseOutcomes: processedCourseOutcomes,
          ilos: processedILOs,
        });
        setValidationData(valRes || null);
      })
      .catch((err) => {
        if (mounted) setError(err?.message || 'Failed to load course coverage.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [offeringID, revisionNum, fetchJson]);

  const refreshValidation = useCallback(async () => {
    if (!offeringID || !revisionNum) return;
    try {
      const valRes = await fetchJson(`/api/courses/${offeringID}/${revisionNum}/weekly-validation`);
      setValidationData(valRes || null);
    } catch {
      /* keep current */
    }
  }, [offeringID, revisionNum, fetchJson]);

  useEffect(() => {
    const onFocus = () => refreshValidation();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshValidation]);

  useEffect(() => {
    if (status !== 'returned' || !offeringID) {
      setCommentCounts({});
      setWeekCommentBreakdown({});
      return undefined;
    }
    let mounted = true;
    fetchJson(
      `/api/comments/unresolved-counts/${encodeURIComponent(offeringID)}/${encodeURIComponent(
        revisionNum || 1
      )}`
    )
      .then((res) => {
        if (!mounted) return;
        const byWeek = res?.byWeek || {};
        const countsMap = {};
        const breakdown = {};
        Object.entries(byWeek).forEach(([weekId, counts]) => {
          if (counts?.topics > 0) countsMap[`${weekId}_topics`] = Number(counts.topics);
          if (counts?.tlas > 0) countsMap[`${weekId}_tlas`] = Number(counts.tlas);
          if (counts?.references > 0) countsMap[`${weekId}_references`] = Number(counts.references);
          const totalCount =
            Number(counts?.total) ||
            (Number(counts?.topics) || 0) +
              (Number(counts?.tlas) || 0) +
              (Number(counts?.references) || 0);
          const hasSplit = Boolean(counts?.orientation || counts?.regular);
          breakdown[String(weekId)] = {
            total: totalCount,
            orientation: hasSplit ? Number(counts?.orientation?.total) || 0 : 0,
            regular: hasSplit ? Number(counts?.regular?.total) || 0 : totalCount,
          };
        });
        setCommentCounts(countsMap);
        setWeekCommentBreakdown(breakdown);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [offeringID, revisionNum, status, fetchJson]);

  const getWeekSplitCommentCounts = useCallback(
    (weekId) => {
      const entry = weekCommentBreakdown[String(weekId)];
      if (entry) return entry;
      const fallback =
        (commentCounts[`${weekId}_references`] || 0) +
        (commentCounts[`${weekId}_topics`] || 0) +
        (commentCounts[`${weekId}_tlas`] || 0);
      return { total: fallback, orientation: 0, regular: fallback };
    },
    [weekCommentBreakdown, commentCounts]
  );

  const scheduleModel = useMemo(() => {
    const groups = Array.isArray(validationData?.groups) ? validationData.groups : [];
    const orientationGroup = groups.find((g) => g.isOrientation);
    const orientationSlice = orientationGroup?.weeks?.[0] || null;
    const orientationIlo = iloData.ilos.find((i) => i.isOrientation) || null;
    const hasOrientation = Boolean(orientationSlice || orientationIlo);
    const isOrientationValid = validationData ? Boolean(orientationSlice?.isValid) : false;

    const orientationWeekId =
      orientationSlice?.week_id ||
      iloData.courseOutcomes[0]?.weeks?.[0]?.week_id ||
      orientationIlo?.id ||
      null;
    const orientationHours =
      orientationSlice?.hours ??
      orientationIlo?.hours ??
      iloData.course?.orientationHours ??
      (iloData.course?.courseHasLab === false ? 1 : 2);

    const groupByCoId = new Map();
    const groupByCoNumber = new Map();
    groups.forEach((g) => {
      if (g.isOrientation) return;
      if (g.co_id != null) groupByCoId.set(Number(g.co_id), g);
      if (g.coNumber != null) groupByCoNumber.set(Number(g.coNumber), g);
    });

    let fallbackWeekCursor = 1;
    let totalInstructionalWeeks = 0;
    let accomplishedWeeksCount = 0;

    const coModels = iloData.courseOutcomes.map((co, coIndex) => {
      if (coIndex === 2 || fallbackWeekCursor === 9) {
        if (fallbackWeekCursor <= 9) fallbackWeekCursor = 10;
      }
      const coValGroup =
        groupByCoId.get(Number(co.co_id)) || groupByCoNumber.get(Number(co.coNumber)) || null;
      const rawWeeks = Array.isArray(co.weeks) ? co.weeks : [];
      const valWeeks = Array.isArray(coValGroup?.weeks) ? coValGroup.weeks : [];

      const weekTiles = rawWeeks.map((w, wIdx) => {
        const seqFallback = fallbackWeekCursor++;
        const matchedVal =
          valWeeks.find((vw) => Number(vw.week_id) === Number(w.week_id)) || valWeeks[wIdx] || null;
        const weekNumber = matchedVal?.weekNumber ?? seqFallback;
        const isWeek1 = (coIndex === 0 && wIdx === 0) || weekNumber === 1;
        const isContentValid = validationData ? Boolean(matchedVal?.isValid) : false;
        const isTileValid =
          isWeek1 && hasOrientation ? isOrientationValid && isContentValid : isContentValid;

        return {
          week_id: w.week_id,
          weekNumber,
          paddedNumber: String(weekNumber).padStart(2, '0'),
          hours: matchedVal?.hours ?? w.hours ?? null,
          isWeek1,
          isContentValid,
          isTileValid,
          invalidColumns: Array.isArray(matchedVal?.invalidColumns)
            ? matchedVal.invalidColumns
            : [],
        };
      });

      const validWeeksInCo = weekTiles.filter((t) => t.isTileValid).length;
      totalInstructionalWeeks += weekTiles.length;
      accomplishedWeeksCount += validWeeksInCo;

      const hasWeek1InCo = weekTiles.some((t) => t.isWeek1);
      const totalCoHours = hasWeek1InCo
        ? Math.round(((Number(co.hours) || 0) + (Number(orientationHours) || 0)) * 100) / 100
        : Number(co.hours) || 0;

      return {
        ...co,
        hours: totalCoHours,
        weekTiles,
        validWeeksInCo,
        totalWeeksInCo: weekTiles.length,
      };
    });

    return {
      coModels,
      hasOrientation,
      isOrientationValid,
      orientationWeekId,
      orientationHours,
      totalInstructionalWeeks,
      accomplishedWeeksCount,
      emptyWeeksCount: Math.max(0, totalInstructionalWeeks - accomplishedWeeksCount),
      unresolvedCommentCount:
        status === 'returned' ? Number(validationData?.unresolvedCommentCount || 0) : 0,
    };
  }, [iloData, validationData, status]);

  if (loading) return <MCardSkeleton count={3} />;
  if (error) return <MobileAlert tone="error">{error}</MobileAlert>;

  const lowerSearch = searchTerm.trim().toLowerCase();
  const filteredIlos = iloData.ilos.filter((ilo) => {
    if (!lowerSearch) return true;
    const matchLabel = (ilo.entryLabel || '').toLowerCase().includes(lowerSearch);
    const matchDesc = stripOutcomeBrackets(ilo.description || '').toLowerCase().includes(lowerSearch);
    const matchCoDesc = stripOutcomeBrackets(ilo.coDescription || '')
      .toLowerCase()
      .includes(lowerSearch);
    const matchCoTag =
      `co${ilo.coNumber}`.includes(lowerSearch) ||
      `course outcome ${ilo.coNumber}`.includes(lowerSearch);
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
      coListForGrid.push({ ...co, gridIlos });
    }
  });

  const handleWeekTileTap = (tile) => {
    if (tile.isWeek1 && scheduleModel.hasOrientation) {
      setWeek1Sheet(tile);
      return;
    }
    navigate(`/topics/form/${tile.week_id}/${status}`);
  };

  const examWeekHrs = iloData.course?.examWeekHours || iloData.course?.weeklyContactHours || 5;
  const examHrUnit = Number(examWeekHrs) === 1 ? 'Hr' : 'Hrs';
  const pct =
    scheduleModel.totalInstructionalWeeks > 0
      ? Math.round(
          (scheduleModel.accomplishedWeeksCount / scheduleModel.totalInstructionalWeeks) * 100
        )
      : 0;

  return (
    <div className={styles.pageStack}>
      {/* Search & Readiness Summary */}
      <section className={`${styles.card} ${styles.cardCompact}`}>
        <div className={styles.searchWrap}>
          <span className={styles.searchIcon} aria-hidden="true">
            <Search size={17} />
          </span>
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search ILO, CO number, or description…"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button
              type="button"
              className={styles.searchClearBtn}
              onClick={() => setSearchTerm('')}
              aria-label="Clear search"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {scheduleModel.totalInstructionalWeeks > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className={styles.panelHeader}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                <Calendar size={15} color="#475569" aria-hidden="true" />
                <span>
                  <strong>
                    {scheduleModel.accomplishedWeeksCount} of{' '}
                    {scheduleModel.totalInstructionalWeeks}
                  </strong>{' '}
                  weeks accomplished
                </span>
              </div>
              {scheduleModel.emptyWeeksCount > 0 ? (
                <span className={`${styles.pill} ${styles.pillOverdue}`}>
                  {scheduleModel.emptyWeeksCount} remaining
                </span>
              ) : scheduleModel.unresolvedCommentCount > 0 ? (
                <span className={`${styles.pill} ${styles.pillReturned}`}>
                  {scheduleModel.unresolvedCommentCount} open{' '}
                  {scheduleModel.unresolvedCommentCount === 1 ? 'comment' : 'comments'}
                </span>
              ) : (
                <span className={`${styles.pill} ${styles.pillApproved}`}>Ready to submit</span>
              )}
            </div>
            <div className={styles.progressTrack}>
              <div
                className={`${styles.progressFill} ${
                  scheduleModel.emptyWeeksCount === 0 ? styles.progressFillGood : ''
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span style={{ fontSize: 12.5, color: '#64748B' }}>
              Tap any week tile below to edit its Topics, TLAs, and References.
            </span>
          </div>
        )}
      </section>

      {coListForGrid.length === 0 ? (
        <div className={styles.stateCard}>
          <div className={styles.stateIcon}>
            <Inbox size={24} aria-hidden="true" />
          </div>
          <h2 className={styles.stateTitle}>No matching results</h2>
          <p className={styles.stateText}>Try clearing your search term.</p>
        </div>
      ) : (
        <div className={styles.pageStack}>
          {coListForGrid.map((co, idx, arr) => {
            const nextCo = arr[idx + 1];
            const hasEmptyWeeks = co.validWeeksInCo < co.totalWeeksInCo;
            const coHoursUnit = Number(co.hours) === 1 ? 'Hr' : 'Hrs';

            const milestone =
              !lowerSearch && co.coNumber === 1 && (!nextCo || nextCo.coNumber === 2)
                ? { title: 'Prelim Examination', meta: null }
                : !lowerSearch && co.coNumber === 2 && (!nextCo || nextCo.coNumber === 3)
                  ? { title: 'Midterm Examination', meta: `Week 9 · ${examWeekHrs} ${examHrUnit}` }
                  : !lowerSearch && co.coNumber === 3 && (!nextCo || nextCo.coNumber === 4)
                    ? { title: 'Semifinal Examination', meta: null }
                    : !lowerSearch && co.coNumber === 4 && (!nextCo || nextCo.coNumber > 4)
                      ? { title: 'Final Examination', meta: `Week 18 · ${examWeekHrs} ${examHrUnit}` }
                      : null;

            return (
              <React.Fragment key={co.co_id}>
                <article className={styles.card}>
                  <div className={styles.panelHeader}>
                    <div className={styles.chipRow}>
                      <span className={styles.codeBadge}>CO {co.coNumber}</span>
                      <span
                        className={`${styles.pill} ${
                          hasEmptyWeeks ? styles.pillOverdue : styles.pillApproved
                        }`}
                      >
                        {co.validWeeksInCo}/{co.totalWeeksInCo} weeks
                      </span>
                    </div>
                    <span className={`${styles.pill} ${styles.pillDue}`}>
                      <Clock size={12} aria-hidden="true" />
                      <span>
                        {co.formattedWeekStr ? `${co.formattedWeekStr} · ` : ''}
                        {co.hours} {coHoursUnit}
                      </span>
                    </span>
                  </div>

                  {co.description && (
                    <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5, color: '#1E293B' }}>
                      {stripOutcomeBrackets(co.description)}
                    </p>
                  )}

                  {/* Week Tiles Grid */}
                  <div className={styles.weekTileGrid}>
                    {co.weekTiles.map((tile) => {
                      const split =
                        status === 'returned'
                          ? getWeekSplitCommentCounts(tile.week_id)
                          : { total: 0, orientation: 0, regular: 0 };
                      const isWeek1Chooser = tile.isWeek1 && scheduleModel.hasOrientation;

                      return (
                        <button
                          key={tile.week_id}
                          type="button"
                          className={`${styles.weekTile} ${
                            !tile.isTileValid ? styles.weekTileIncomplete : ''
                          }`}
                          onClick={() => handleWeekTileTap(tile)}
                        >
                          <div className={styles.weekTileTop}>
                            <span className={styles.weekTileNum}>Week {tile.paddedNumber}</span>
                            {split.total > 0 ? (
                              <span
                                className={styles.commentDotBadge}
                                aria-label={`${split.total} unresolved comments`}
                              >
                                {split.total}
                              </span>
                            ) : tile.isTileValid ? (
                              <CheckCircle2 size={16} aria-hidden="true" />
                            ) : null}
                          </div>
                          <span className={styles.weekTileMeta}>
                            {isWeek1Chooser
                              ? 'Orientation + Content'
                              : tile.isTileValid
                                ? 'Accomplished'
                                : 'Needs content'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Target ILOs */}
                  {co.gridIlos.length > 0 && (
                    <div
                      style={{
                        paddingTop: 10,
                        borderTop: '1px solid #F1F5F9',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: '#64748B',
                          textTransform: 'uppercase',
                          letterSpacing: '0.03em',
                        }}
                      >
                        Target Intended Learning Outcomes
                      </span>
                      {co.gridIlos.map((ilo) => (
                        <div
                          key={ilo.id}
                          style={{
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: '#F8FAFC',
                            border: '1px solid #E5E7EB',
                            fontSize: 14,
                            lineHeight: 1.45,
                            color: '#1E293B',
                          }}
                        >
                          <strong style={{ color: '#0F172A', marginRight: 6 }}>
                            ILO {ilo.iloNumber}:
                          </strong>
                          <span>{stripOutcomeBrackets(ilo.description)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </article>

                {milestone && (
                  <div
                    className={`${styles.examMilestoneBar} ${
                      milestone.meta ? styles.examMilestoneMajor : ''
                    }`}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <Flag size={14} aria-hidden="true" />
                      <span>{milestone.title}</span>
                    </span>
                    {milestone.meta && <span>{milestone.meta}</span>}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}

      {/* Week 1 Chooser BottomSheet */}
      <BottomSheet
        open={Boolean(week1Sheet)}
        onClose={() => setWeek1Sheet(null)}
        title="Week 1 Options"
        subtitle="Choose which part of Week 1 to edit"
      >
        {week1Sheet && (() => {
          const split =
            status === 'returned'
              ? getWeekSplitCommentCounts(week1Sheet.week_id)
              : { total: 0, orientation: 0, regular: 0 };
          const orientHoursLabel = formatHoursLabel(scheduleModel.orientationHours);
          const contentHoursLabel = formatHoursLabel(week1Sheet.hours);

          return (
            <div className={styles.menuList}>
              <button
                type="button"
                className={styles.menuItemBtn}
                onClick={() => {
                  const id = scheduleModel.orientationWeekId;
                  setWeek1Sheet(null);
                  if (id) navigate(`/topics/form/${id}/${status}?orientation=true`);
                }}
              >
                <span
                  className={styles.menuItemIcon}
                  style={{
                    background: scheduleModel.isOrientationValid ? '#ECFDF5' : '#FEF2F2',
                    color: scheduleModel.isOrientationValid ? '#047857' : '#B91C1C',
                  }}
                >
                  <BookOpen size={18} aria-hidden="true" />
                </span>
                <span className={styles.menuItemText}>
                  <span className={styles.menuItemTitle}>Course Orientation</span>
                  <span className={styles.menuItemSub}>
                    Syllabus &amp; course overview
                    {orientHoursLabel ? ` · ${orientHoursLabel}` : ''}
                    {scheduleModel.isOrientationValid ? ' · Accomplished' : ' · Incomplete'}
                  </span>
                </span>
                {split.orientation > 0 && (
                  <span className={styles.commentDotBadge}>{split.orientation}</span>
                )}
                <ChevronRight size={18} color="#94A3B8" aria-hidden="true" />
              </button>

              <button
                type="button"
                className={styles.menuItemBtn}
                onClick={() => {
                  const id = week1Sheet.week_id;
                  setWeek1Sheet(null);
                  navigate(`/topics/form/${id}/${status}`);
                }}
              >
                <span
                  className={styles.menuItemIcon}
                  style={{
                    background: week1Sheet.isContentValid ? '#ECFDF5' : '#FEF2F2',
                    color: week1Sheet.isContentValid ? '#047857' : '#B91C1C',
                  }}
                >
                  <Calendar size={18} aria-hidden="true" />
                </span>
                <span className={styles.menuItemText}>
                  <span className={styles.menuItemTitle}>Week 1 Learning Content</span>
                  <span className={styles.menuItemSub}>
                    Weekly topics, TLAs &amp; references
                    {contentHoursLabel ? ` · ${contentHoursLabel}` : ''}
                    {week1Sheet.isContentValid ? ' · Accomplished' : ' · Incomplete'}
                  </span>
                </span>
                {split.regular > 0 && (
                  <span className={styles.commentDotBadge}>{split.regular}</span>
                )}
                <ChevronRight size={18} color="#94A3B8" aria-hidden="true" />
              </button>
            </div>
          );
        })()}
      </BottomSheet>
    </div>
  );
}

export default MobileILOsBoardSection;
