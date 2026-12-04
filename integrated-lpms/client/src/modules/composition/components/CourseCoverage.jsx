import React, { useState, useEffect } from 'react';
import { stripOutcomeBrackets } from '../../../shared/outcomeText.js';

const TlaGroup = ({ title, tlas, stylesB }) => {
    if (!tlas || tlas.length === 0) return null;
    return (
        <div className={stylesB.tlaGroupBlock}>
            <div className={stylesB.tlaPhaseHeader}>{title}</div>
            {tlas.map(tla => (
                <div key={tla.id} className={stylesB.tlaItem}>
                    <div className={stylesB.tlaNameLine}>
                        <span className={stylesB.perfTag}>
                            {tla.performedBy === 'Instructor' ? '[I]' : '[S]'}
                        </span>
                        <span className={stylesB.boldText}> {tla.tlaName}</span>
                        {tla.laboratory && <span className={stylesB.labTag}> (Lab)</span>}
                    </div>
                    <div className={stylesB.descText}>{tla.tlaDescription}</div>
                </div>
            ))}
        </div>
    );
};

const CourseCoverage = ({ offeringID, revisionNum, status, selectedSection, styles, stylesB, fetchJson }) => {
    const [coverageData, setCoverageData] = useState({
        orientation: null,
        courseOutcomes: [],
        topics: [],
        assessments: []
    });
    const [isMatrixLoading, setIsMatrixLoading] = useState(true);
    const [coverageCommentCounts, setCoverageCommentCounts] = useState({});

    // 1. Fetch live coverage database records
    useEffect(() => {
        if (!offeringID || !revisionNum || selectedSection !== 'Course Coverage') return;
        let mounted = true;

        async function fetchLiveCoverageMatrix() {
            try {
                setIsMatrixLoading(true);
                const data = await fetchJson(`/api/course-coverage/${offeringID}/${revisionNum}`);
                if (!mounted) return;
                setCoverageData(data || { orientation: null, courseOutcomes: [], topics: [], assessments: [] });
            } catch (err) {
                console.error("Error communicating with dynamic course coverage components:", err);
            } finally {
                if (mounted) setIsMatrixLoading(false);
            }
        }

        fetchLiveCoverageMatrix();
        return () => { mounted = false; };
    }, [offeringID, revisionNum, selectedSection, fetchJson]);

    // 2. Fetch related workflow resolution badges per Week in a single batched request
    useEffect(() => {
        if (
            status !== 'returned' ||
            selectedSection !== 'Course Coverage' ||
            !offeringID
        ) {
            setCoverageCommentCounts({});
            return;
        }

        let mounted = true;

        async function gatherCoverageCommentCounts() {
            try {
                const res = await fetchJson(`/api/comments/unresolved-counts/${encodeURIComponent(offeringID)}/${encodeURIComponent(revisionNum || 1)}`);
                if (!mounted) return;
                const byWeek = res?.byWeek || {};
                const localCountsMap = {};
                Object.entries(byWeek).forEach(([weekId, counts]) => {
                    if (counts?.topics > 0) localCountsMap[`${weekId}_topics`] = Number(counts.topics);
                    if (counts?.tlas > 0) localCountsMap[`${weekId}_tlas`] = Number(counts.tlas);
                    if (counts?.references > 0) localCountsMap[`${weekId}_references`] = Number(counts.references);
                });
                setCoverageCommentCounts(localCountsMap);
            } catch (error) {
                console.error("Error fetching coverage unresolved comment counts:", error);
            }
        }

        gatherCoverageCommentCounts();
        return () => { mounted = false; };
    }, [offeringID, revisionNum, status, selectedSection, fetchJson]);

    if (isMatrixLoading) {
        return (
            <div className={stylesB.ccContainer}>
                <div style={{ padding: '40px', textAlign: 'center', color: '#64748b', fontSize: '0.95rem' }}>
                    Loading Course Coverage Data Matrix...
                </div>
            </div>
        );
    }

    const orientation = coverageData.orientation || null;
    const courseOutcomes = coverageData.courseOutcomes || [];

    const colWidths = {
        co: '60px',
        ilo: '220px',
        topic: '250px',
        period: '100px',
        tla: '350px',
        assess: '220px',
        ref: '100px'
    };

    const filterTLAsByPhase = (tlas, phase) => {
        if (!Array.isArray(tlas)) return [];
        return tlas.filter(t => t.classPhase && t.classPhase.toLowerCase() === phase.toLowerCase());
    };

    const getRefId = (refString) => (refString || '').split(' - ')[0];

    const getWeekUnresolvedTotal = (weekId) => {
        if (!weekId) return 0;
        const refCount = coverageCommentCounts[`${weekId}_references`] || 0;
        const topicCount = coverageCommentCounts[`${weekId}_topics`] || 0;
        const tlaCount = coverageCommentCounts[`${weekId}_tlas`] || 0;
        return refCount + topicCount + tlaCount;
    };

    const hasData = Boolean(orientation) || courseOutcomes.length > 0;

    return (
        <div className={stylesB.ccContainer}>
            <div className={stylesB.ccScrollWrapper}>
                <table className={stylesB.ccTable}>
                    <thead>
                    <tr>
                        <th className={stylesB.ccHeader} style={{ width: colWidths.co }}>CO</th>
                        <th className={stylesB.ccHeader} style={{ width: colWidths.ilo }}>ILO</th>
                        <th className={stylesB.ccHeader} style={{ width: colWidths.topic }}>TOPIC</th>
                        <th className={stylesB.ccHeader} style={{ width: colWidths.period }}>PERIOD</th>
                        <th className={stylesB.ccHeader} style={{ width: colWidths.tla }}>TEACHING & LEARNING ACTIVITIES (TLAs)</th>
                        <th className={stylesB.ccHeader} style={{ width: colWidths.assess }}>ASSESSMENT</th>
                        <th className={stylesB.ccHeader} style={{ width: colWidths.ref }}>RESOURCES</th>
                    </tr>
                    </thead>
                    <tbody>
                    {hasData ? (
                        <>
                            {/* 1. COURSE ORIENTATION ROW (1 Row) */}
                            {orientation && (() => {
                                const orientPreTLAs = filterTLAsByPhase(orientation.tlas, 'Pre-class');
                                const orientInTLAs = filterTLAsByPhase(orientation.tlas, 'In-class');
                                const orientPostTLAs = filterTLAsByPhase(orientation.tlas, 'Post-class');
                                const orientAsyncTLAs = filterTLAsByPhase(orientation.tlas, 'Asynchronous');
                                const orientSyncTLAs = filterTLAsByPhase(orientation.tlas, 'Synchronous');
                                const allOrientTLAs = [...orientPreTLAs, ...orientInTLAs, ...orientPostTLAs, ...orientAsyncTLAs, ...orientSyncTLAs];
                                const orientAssessments = orientation.assessments || [];
                                const orientTopics = orientation.topics || [];
                                const orientRefs = orientation.references || [];

                                return (
                                    <tr key={orientation.id || 'course-orientation-row'}>
                                        {/* CO COLUMN */}
                                        <td
                                            className={`${stylesB.ccCell} ${stylesB.centerText} ${stylesB.boldText}`}
                                            style={{ width: colWidths.co }}
                                        ></td>

                                        {/* ILO COLUMN */}
                                        <td className={stylesB.ccCell} style={{ width: colWidths.ilo }}>
                                            {stripOutcomeBrackets(orientation.intendedLearningOutcome)}
                                        </td>

                                        {/* TOPIC COLUMN */}
                                        <td className={stylesB.ccCell} style={{ width: colWidths.topic }}>
                                            {orientTopics.map(t => (
                                                <div key={t.id} className={stylesB.topicBlock}>
                                                    <div className={stylesB.topicTitle}>{t.title}</div>
                                                    <ul className={stylesB.subtopicList}>
                                                        {t.subtopics && t.subtopics.map(sub => (
                                                            <li key={sub.id}>{sub.value}</li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            ))}
                                        </td>

                                        {/* PERIOD COLUMN */}
                                        <td className={`${stylesB.ccCell} ${stylesB.centerText}`} style={{ width: colWidths.period }}>
                                            <div className={stylesB.boldText}>{orientation.deliveryWeek}</div>
                                            <div>{orientation.allocatedTime}</div>
                                        </td>

                                        {/* TEACHING & LEARNING ACTIVITIES (TLAs) COLUMN */}
                                        <td className={stylesB.ccCell} style={{ width: colWidths.tla }}>
                                            <TlaGroup title="PRE-CLASS" tlas={orientPreTLAs} stylesB={stylesB} />
                                            <TlaGroup title="IN-CLASS" tlas={orientInTLAs} stylesB={stylesB} />
                                            <TlaGroup title="POST-CLASS" tlas={orientPostTLAs} stylesB={stylesB} />
                                            <TlaGroup title="ASYNCHRONOUS" tlas={orientAsyncTLAs} stylesB={stylesB} />
                                            <TlaGroup title="SYNCHRONOUS" tlas={orientSyncTLAs} stylesB={stylesB} />
                                            {allOrientTLAs.length === 0 && <span className={stylesB.descText}>No activities listed.</span>}
                                        </td>

                                        {/* ASSESSMENT COLUMN */}
                                        <td className={stylesB.ccCell} style={{ width: colWidths.assess }}>
                                            {orientAssessments.map((assess, i) => (
                                                <div key={assess.id || i} className={stylesB.assessItem}>
                                                    <div className={stylesB.boldText}>{assess.assessmentMethod}</div>
                                                    {assess.description && (
                                                        <div className={stylesB.descText}>{assess.description}</div>
                                                    )}
                                                </div>
                                            ))}
                                            {orientAssessments.length === 0 && <span className={stylesB.descText}>No assessments listed.</span>}
                                        </td>

                                        {/* RESOURCES COLUMN */}
                                        <td className={`${stylesB.ccCell} ${stylesB.centerText}`} style={{ width: colWidths.ref }}>
                                            {orientRefs.map((ref, i) => (
                                                <div key={i}>{getRefId(ref)}</div>
                                            ))}
                                        </td>
                                    </tr>
                                );
                            })()}

                            {/* 2. 4 COURSE OUTCOME BLOCKS (Tall CO cell + Tall ILO cell + Weekly Sub-Rows + Period Divider Row) */}
                            {courseOutcomes.map((co) => {
                                const coWeeks = co.weeks && co.weeks.length > 0 ? co.weeks : [{
                                    week_id: `empty-${co.co_id}`,
                                    deliveryWeek: '',
                                    allocatedTime: '',
                                    topics: [],
                                    tlas: [],
                                    assessments: [],
                                    references: []
                                }];
                                const coRowSpan = coWeeks.length;
                                const coIlos = co.ilos || [];

                                return (
                                    <React.Fragment key={`co-block-${co.co_id}`}>
                                        {coWeeks.map((week, wIdx) => {
                                            const preTLAs = filterTLAsByPhase(week.tlas, 'Pre-class');
                                            const inTLAs = filterTLAsByPhase(week.tlas, 'In-class');
                                            const postTLAs = filterTLAsByPhase(week.tlas, 'Post-class');
                                            const asyncTLAs = filterTLAsByPhase(week.tlas, 'Asynchronous');
                                            const syncTLAs = filterTLAsByPhase(week.tlas, 'Synchronous');
                                            const allWeekTLAs = [...preTLAs, ...inTLAs, ...postTLAs, ...asyncTLAs, ...syncTLAs];
                                            const weekAssessments = week.assessments || [];
                                            const weekTopics = week.topics || [];
                                            const weekRefs = week.references || [];
                                            const totalWeekUnresolved = getWeekUnresolvedTotal(week.week_id);

                                            return (
                                                <tr key={`co-${co.co_id}-week-${week.week_id}`}>
                                                    {/* TALL 1-ROW CO COLUMN */}
                                                    {wIdx === 0 && (
                                                        <td
                                                            rowSpan={coRowSpan}
                                                            className={`${stylesB.ccCell} ${stylesB.boldText}`}
                                                            style={{ width: colWidths.co, textAlign: 'center', verticalAlign: 'top' }}
                                                        >
                                                            {co.coLabel || `CO${co.coNumber}`}
                                                        </td>
                                                    )}

                                                    {/* TALL 1-ROW ILO COLUMN (All 3 ILOs in 1 Spanned Cell) */}
                                                    {wIdx === 0 && (
                                                        <td
                                                            rowSpan={coRowSpan}
                                                            className={stylesB.ccCell}
                                                            style={{ width: colWidths.ilo }}
                                                        >
                                                            {coIlos.map((iloItem, idx) => (
                                                                <div
                                                                    key={iloItem.id || idx}
                                                                    style={{ marginBottom: idx < coIlos.length - 1 ? '16px' : '0' }}
                                                                >
                                                                    <div className={stylesB.boldText} style={{ marginBottom: '4px' }}>
                                                                        {iloItem.label || `ILO${idx + 1}`}
                                                                    </div>
                                                                    <div>{stripOutcomeBrackets(iloItem.description)}</div>
                                                                </div>
                                                            ))}
                                                        </td>
                                                    )}

                                                    {/* WEEKLY SUB-ROW: TOPIC COLUMN */}
                                                    <td className={stylesB.ccCell} style={{ width: colWidths.topic }}>
                                                        {weekTopics.map(t => (
                                                            <div key={t.id} className={stylesB.topicBlock}>
                                                                <div className={stylesB.topicTitle}>{t.title}</div>
                                                                <ul className={stylesB.subtopicList}>
                                                                    {t.subtopics && t.subtopics.map(sub => (
                                                                        <li key={sub.id}>{sub.value}</li>
                                                                    ))}
                                                                </ul>
                                                            </div>
                                                        ))}
                                                    </td>

                                                    {/* WEEKLY SUB-ROW: PERIOD COLUMN */}
                                                    <td className={`${stylesB.ccCell} ${stylesB.centerText}`} style={{ width: colWidths.period }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                                                            <span className={stylesB.boldText}>{week.deliveryWeek}</span>
                                                            {status === 'returned' && totalWeekUnresolved > 0 && (
                                                                <span className={styles['comment-badge']}>
                                                                    {totalWeekUnresolved}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div>{week.allocatedTime}</div>
                                                    </td>

                                                    {/* WEEKLY SUB-ROW: TEACHING & LEARNING ACTIVITIES (TLAs) COLUMN */}
                                                    <td className={stylesB.ccCell} style={{ width: colWidths.tla }}>
                                                        <TlaGroup title="PRE-CLASS" tlas={preTLAs} stylesB={stylesB} />
                                                        <TlaGroup title="IN-CLASS" tlas={inTLAs} stylesB={stylesB} />
                                                        <TlaGroup title="POST-CLASS" tlas={postTLAs} stylesB={stylesB} />
                                                        <TlaGroup title="ASYNCHRONOUS" tlas={asyncTLAs} stylesB={stylesB} />
                                                        <TlaGroup title="SYNCHRONOUS" tlas={syncTLAs} stylesB={stylesB} />
                                                        {allWeekTLAs.length === 0 && <span className={stylesB.descText}>No activities listed.</span>}
                                                    </td>

                                                    {/* WEEKLY SUB-ROW: ASSESSMENT COLUMN */}
                                                    <td className={stylesB.ccCell} style={{ width: colWidths.assess }}>
                                                        {weekAssessments.map((assess, i) => (
                                                            <div key={assess.id || i} className={stylesB.assessItem}>
                                                                <div className={stylesB.boldText}>{assess.assessmentMethod}</div>
                                                                {assess.description && (
                                                                    <div className={stylesB.descText}>{assess.description}</div>
                                                                )}
                                                            </div>
                                                        ))}
                                                        {weekAssessments.length === 0 && <span className={stylesB.descText}>No assessments listed.</span>}
                                                    </td>

                                                    {/* WEEKLY SUB-ROW: RESOURCES COLUMN */}
                                                    <td className={`${stylesB.ccCell} ${stylesB.centerText}`} style={{ width: colWidths.ref }}>
                                                        {weekRefs.map((ref, i) => (
                                                            <div key={i}>{getRefId(ref)}</div>
                                                        ))}
                                                    </td>
                                                </tr>
                                            );
                                        })}

                                        {/* 3. THIN EXAMINATION PERIOD DIVIDER ROW (PRELIM, MIDTERM, SEMIFINAL, FINAL) */}
                                        {co.examDivider && (
                                            <tr key={`exam-divider-${co.examDivider.id}`}>
                                                <td colSpan={7} className={stylesB.ccDividerCell}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                                                        <span className={stylesB.boldText} style={{ textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                            {co.examDivider.label}
                                                        </span>
                                                        {(co.examDivider.deliveryWeek || co.examDivider.allocatedTime) && (
                                                            <span className={stylesB.boldText} style={{ fontSize: '13px' }}>
                                                                {co.examDivider.deliveryWeek}
                                                                {co.examDivider.deliveryWeek && co.examDivider.allocatedTime ? ' ' : ''}
                                                                {co.examDivider.allocatedTime}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </React.Fragment>
                                );
                            })}
                        </>
                    ) : (
                        <tr><td colSpan={7} style={{ padding: '20px', textAlign: 'center' }}>No coverage data available.</td></tr>
                    )}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default CourseCoverage;
