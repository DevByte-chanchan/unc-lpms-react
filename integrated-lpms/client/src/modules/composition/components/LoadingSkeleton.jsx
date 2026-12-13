import React from 'react';
import styles from '../styles/LoadingSkeleton.module.sass';

/**
 * Shimmering skeleton primitives matching the Program Documents / Facebook-style
 * loading grids used elsewhere in LPMS — zero circular spinners.
 */
export const Bone = ({ w = '100%', h = 14, round = false, inline = false, radius, style }) => (
    <span
        className={`${styles.bone} ${inline ? styles.boneInline : ''}`}
        aria-hidden="true"
        style={{
            width: w,
            height: h,
            borderRadius: radius != null ? radius : (round ? '50%' : 6),
            ...style,
        }}
    />
);

export const Loading = ({ label = 'Loading...', fill = false, children }) => (
    <div
        role="status"
        aria-live="polite"
        className={fill ? styles.statusWrapFill : styles.statusWrap}
    >
        <span className={styles.srOnly}>{label}</span>
        {children}
    </div>
);

export const ShimmerProgressBar = ({ label = 'Processing...', sublabel }) => (
    <Loading label={label}>
        <div className={styles.progressWrap}>
            <div className={styles.progressTrack} aria-hidden="true">
                <div className={styles.progressIndeterminateBar} />
            </div>
            <div className={styles.progressLabel}>{label}</div>
            {sublabel && (
                <div style={{ fontSize: 12, color: '#64748b', textAlign: 'center' }}>
                    {sublabel}
                </div>
            )}
        </div>
    </Loading>
);

export const BlockSkeleton = ({ rows = 4 }) => (
    <div className={styles.block} aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
            <Bone key={i} h={13} w={i === rows - 1 ? '62%' : i % 2 === 1 ? '88%' : '100%'} />
        ))}
    </div>
);

export const TableSkeleton = ({
    rows = 5,
    cols = [70, 200, '1fr', 130],
    rowHeight = 56,
    form = false,
}) => {
    const template = cols.map((col) => (typeof col === 'number' ? `${col}px` : col)).join(' ');
    const narrow = (col) => typeof col === 'number' && col < 75;

    if (form) {
        return (
            <div className={styles.formTable} aria-hidden="true" style={{ gridTemplateColumns: template }}>
                {cols.map((col, i) => (
                    <div key={`h-${i}`} className={styles.formHead}>
                        <Bone h={12} w={narrow(col) ? '60%' : '50%'} />
                    </div>
                ))}
                {Array.from({ length: rows }, (_, r) =>
                    cols.map((col, c) => (
                        <div key={`${r}-${c}`} className={styles.formCell} style={{ minHeight: rowHeight }}>
                            <Bone h={12} w={narrow(col) ? '50%' : `${72 + ((r + c) % 3) * 8}%`} />
                            {!narrow(col) && <Bone h={11} w={`${46 + ((r * 2 + c) % 3) * 10}%`} />}
                        </div>
                    ))
                )}
            </div>
        );
    }

    return (
        <div className={styles.table} aria-hidden="true">
            <div className={styles.tableHead} style={{ gridTemplateColumns: template }}>
                {cols.map((_, i) => (
                    <Bone key={i} h={12} w="55%" />
                ))}
            </div>
            {Array.from({ length: rows }, (_, r) => (
                <div
                    key={r}
                    className={styles.tableRow}
                    style={{ gridTemplateColumns: template, minHeight: rowHeight }}
                >
                    {cols.map((_, c) => (
                        <Bone
                            key={c}
                            h={13}
                            w={c === 0 ? '72%' : c === cols.length - 1 ? '55%' : `${68 + ((r + c) % 3) * 9}%`}
                        />
                    ))}
                </div>
            ))}
        </div>
    );
};

/**
 * Shimmer rows rendered inside an existing <table><tbody> while its real <thead> remains visible.
 */
export const SkeletonRows = ({ cols = ['text', 'two', 'actions'], classes = [], rows = 5 }) =>
    Array.from({ length: rows }, (_, r) => (
        <tr key={`skel-row-${r}`} aria-hidden="true">
            {cols.map((kind, c) => (
                <td key={c} className={classes[c]}>
                    {kind === 'two' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <Bone w={84} h={13} />
                            <Bone w={`${58 + (r % 3) * 11}%`} h={11} />
                        </div>
                    ) : kind === 'actions' ? (
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                            <Bone w={78} h={28} radius={7} />
                        </div>
                    ) : kind === 'mark' ? (
                        <Bone w={24} h={12} style={{ margin: '0 auto' }} />
                    ) : (
                        <Bone w={`${56 + ((r + c) % 3) * 14}%`} h={12} />
                    )}
                </td>
            ))}
        </tr>
    ));

// ───── Dashboard: Current Term Desk Calendar Skeleton ─────
export const TermCardSkeleton = () => (
    <Loading label="Loading current academic term..." fill>
        <div className={styles.termSkeletonCard} aria-hidden="true">
            <div className={styles.termSkeletonHead}>
                <Bone w={110} h={14} />
                <Bone w={64} h={22} radius={9999} />
            </div>
            <div className={styles.termSkeletonBody}>
                <div className={styles.termSkeletonCenter}>
                    <Bone w={196} h={42} radius={10} />
                    <Bone w={116} h={28} radius={9999} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div className={styles.termSkeletonBox}>
                        <Bone w={118} h={11} />
                        <div className={styles.termSkeletonRow}>
                            <Bone w={92} h={12} />
                            <Bone w={132} h={12} />
                        </div>
                        <div className={styles.termSkeletonRow}>
                            <Bone w={84} h={12} />
                            <Bone w={122} h={12} />
                        </div>
                        <div className={styles.termSkeletonRow}>
                            <Bone w={74} h={12} />
                            <Bone w={128} h={12} />
                        </div>
                    </div>
                    <div className={styles.termSkeletonBox}>
                        <Bone w={126} h={11} />
                        <Bone w="78%" h={13} />
                    </div>
                    <Bone w="100%" h={38} radius={10} />
                </div>
            </div>
        </div>
    </Loading>
);

// ───── Dashboard: Mini Assigned Learning Plans / TOS Card Grid Skeleton ─────
export const MiniCardGridSkeleton = ({ count = 2, label = 'Loading assigned items...' }) => (
    <Loading label={label}>
        <div className={styles.miniGrid} aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className={styles.miniCard}>
                    <div className={styles.cardTopRow}>
                        <Bone w={68} h={22} radius={9999} />
                        <Bone w={76} h={12} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <Bone w={i % 2 === 0 ? '86%' : '74%'} h={14} />
                        <Bone w={i % 2 === 0 ? '56%' : '44%'} h={12} />
                    </div>
                    <div className={styles.cardFooterRow}>
                        <Bone w={88} h={26} radius={9999} />
                    </div>
                </div>
            ))}
        </div>
    </Loading>
);

// ───── Assigned Courses: Full Grid Cards Skeleton ─────
export const CourseGridSkeleton = ({ count = 6, className, label = 'Loading assigned learning plans...' }) => (
    <Loading label={label}>
        <div className={className || styles.courseGrid} aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className={styles.courseCard}>
                    <div className={styles.cardTopRow}>
                        <Bone w={74} h={22} radius={9999} />
                        <Bone w={84} h={12} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                        <Bone w={i % 2 === 0 ? '88%' : '76%'} h={15} />
                        <Bone w={i % 2 === 0 ? '62%' : '52%'} h={12} />
                    </div>
                    <div className={styles.cardFooterRow}>
                        <Bone w={96} h={30} radius={9999} />
                        <Bone w={26} h={26} round />
                    </div>
                </div>
            ))}
        </div>
    </Loading>
);

// ───── Syllabus Section 1: Course Details Document Table Skeleton ─────
export const CourseDetailsSkeleton = ({ showAction = false }) => (
    <Loading label="Loading course details...">
        <div className={styles.detailsWrapper} aria-hidden="true">
            {showAction && (
                <div className={styles.sectionActionRow}>
                    <Bone w={146} h={34} radius={8} />
                </div>
            )}
            <table className={styles.detailsTable}>
                <tbody>
                    <tr>
                        <td className={styles.detailsLabelTd}><Bone w="68%" h={13} /></td>
                        <td className={styles.detailsValTd}><Bone w="55%" h={13} /></td>
                        <td className={styles.detailsLabelTd}><Bone w="64%" h={13} /></td>
                        <td className={styles.detailsValTd}><Bone w="62%" h={13} /></td>
                    </tr>
                    <tr>
                        <td className={styles.detailsLabelTd}><Bone w="60%" h={13} /></td>
                        <td colSpan={3} className={styles.detailsValTd}><Bone w="52%" h={14} /></td>
                    </tr>
                    <tr>
                        <td className={styles.detailsLabelTd}><Bone w="72%" h={13} /></td>
                        <td colSpan={3} className={styles.detailsValTd}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                <Bone w="96%" h={13} />
                                <Bone w="92%" h={13} />
                                <Bone w="68%" h={13} />
                            </div>
                        </td>
                    </tr>
                    <tr>
                        <td className={styles.detailsLabelTd}><Bone w="58%" h={13} /></td>
                        <td className={styles.detailsValTd}><Bone w="48%" h={13} /></td>
                        <td className={styles.detailsLabelTd}><Bone w="70%" h={13} /></td>
                        <td className={styles.detailsValTd}><Bone w="66%" h={13} /></td>
                    </tr>
                    <tr>
                        <td className={styles.detailsLabelTd}><Bone w="66%" h={13} /></td>
                        <td className={styles.detailsValTd}><Bone w="58%" h={13} /></td>
                        <td className={styles.detailsLabelTd}><Bone w="54%" h={13} /></td>
                        <td className={styles.detailsValTd}><Bone w="46%" h={13} /></td>
                    </tr>
                    <tr>
                        <td className={styles.detailsLabelTd}><Bone w="62%" h={13} /></td>
                        <td className={styles.detailsValTd}><Bone w="50%" h={13} /></td>
                        <td className={styles.detailsLabelTd}><Bone w="56%" h={13} /></td>
                        <td className={styles.detailsValTd}><Bone w="42%" h={13} /></td>
                    </tr>
                </tbody>
            </table>
        </div>
    </Loading>
);

// ───── Syllabus Section 2: CO–PO Alignment Matrix Skeleton ─────
export const OutcomeAlignmentSkeleton = ({ showAction = false }) => (
    <Loading label="Loading course and program outcome alignment...">
        <div className={styles.alignmentWrapper} aria-hidden="true">
            <div className={styles.alignmentTopBar}>
                <div className={styles.alignmentLegend}>
                    <Bone w={56} h={13} />
                    <Bone w={96} h={13} />
                    <Bone w={84} h={13} />
                    <Bone w={106} h={13} />
                </div>
                {showAction && <Bone w={144} h={34} radius={8} />}
            </div>
            <TableSkeleton
                form
                rows={4}
                cols={[64, '1fr', 56, 56, 56, 56, 56, 56]}
                rowHeight={76}
            />
        </div>
    </Loading>
);

// ───── Syllabus Section 3 (Draft/Returned): Course Coverage Planner Board Skeleton (COV13-D) ─────
export const CourseCoverageBoardSkeleton = ({ cards = 3 }) => (
    <Loading label="Loading course coverage planner...">
        <div className={styles.boardSkeletonWrap} aria-hidden="true">
            <div className={styles.boardSearchRow}>
                <Bone w="100%" h={40} radius={10} />
            </div>
            <div className={styles.boardStatusStrip}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Bone w={16} h={16} radius={4} />
                    <Bone w={175} h={14} />
                    <Bone w={140} h={22} radius={9999} />
                </div>
                <Bone w={215} h={12} />
            </div>

            {Array.from({ length: cards }, (_, idx) => (
                <React.Fragment key={idx}>
                    <div className={styles.boardSplitCard}>
                        <div className={styles.boardSplitLeft}>
                            <div className={styles.boardHeadStrip}>
                                <Bone w={34} h={14} />
                                <Bone w={40} h={20} radius={9999} />
                            </div>
                            <div className={styles.boardTileGrid}>
                                {Array.from({ length: 4 }, (_, tIdx) => (
                                    <div key={tIdx} className={styles.boardTile}>
                                        <Bone w={6} h={6} round />
                                        <Bone w={34} h={10} />
                                        <Bone w={28} h={22} />
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className={styles.boardSplitRight}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                <div className={styles.cardTopRow}>
                                    <Bone w={145} h={16} />
                                    <Bone w={118} h={24} radius={9999} />
                                </div>
                                <Bone w="94%" h={13} />
                                <Bone w="72%" h={13} />
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                <Bone w={195} h={11} />
                                <div className={styles.boardIloGrid}>
                                    {Array.from({ length: 3 }, (_, iIdx) => (
                                        <div key={iIdx} className={styles.boardIloBox}>
                                            <Bone w={44} h={18} radius={5} />
                                            <Bone w="95%" h={11} />
                                            <Bone w="88%" h={11} />
                                            <Bone w="64%" h={11} />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                    {idx < cards - 1 && (
                        <div className={styles.boardMilestoneBar}>
                            <Bone w={96} h={14} />
                            {idx === 1 && <Bone w={110} h={20} radius={9999} />}
                        </div>
                    )}
                </React.Fragment>
            ))}
        </div>
    </Loading>
);

// ───── Syllabus Section 3 (Approved/Pending/Preview): Course Coverage Matrix Table Skeleton ─────
export const CourseCoverageTableSkeleton = ({ rows = 5 }) => (
    <Loading label="Loading course coverage matrix...">
        <TableSkeleton
            form
            rows={rows}
            cols={[56, 175, 195, 84, '1fr', 170, 96]}
            rowHeight={86}
        />
    </Loading>
);

// ───── Syllabus Section 4: References Summary Table Skeleton ─────
export const ReferenceSummarySkeleton = ({ rows = 5 }) => (
    <Loading label="Loading references summary...">
        <div className={styles.refSummaryWrap} aria-hidden="true">
            <div className={styles.refSummaryBar}>
                <Bone w={210} h={36} radius={8} />
            </div>
            <TableSkeleton
                form
                rows={rows}
                cols={[64, '1fr', 190, 150, 82]}
                rowHeight={54}
            />
        </div>
    </Loading>
);

// ───── Syllabus Section 5: Criteria for Grading 8-Column Table Body Skeleton Rows ─────
export const CriteriaGradingSkeletonRows = ({ rows = 6 }) => (
    <>
        {Array.from({ length: rows }, (_, r) => (
            <tr key={`cfg-skel-${r}`} aria-hidden="true">
                {r % 2 === 0 && (
                    <td rowSpan={2} style={{ verticalAlign: 'middle', textAlign: 'center' }}>
                        <Bone w={38} h={13} style={{ margin: '0 auto' }} />
                    </td>
                )}
                <td style={{ textAlign: 'center' }}>
                    <Bone w={46} h={12} style={{ margin: '0 auto' }} />
                </td>
                <td>
                    <Bone w={`${68 + (r % 3) * 9}%`} h={12} />
                </td>
                <td><Bone w={36} h={12} style={{ margin: '0 auto' }} /></td>
                <td><Bone w={36} h={12} style={{ margin: '0 auto' }} /></td>
                <td><Bone w={36} h={12} style={{ margin: '0 auto' }} /></td>
                <td><Bone w={36} h={12} style={{ margin: '0 auto' }} /></td>
                <td><Bone w={44} h={12} style={{ margin: '0 auto' }} /></td>
            </tr>
        ))}
    </>
);

// ───── Weekly Content Form: Individual Column Skeleton (Topics / TLAs / References) ─────
export const WeeklyColumnSkeleton = ({ kind = 'topics', label = 'Loading column...' }) => (
    <Loading label={label} fill>
        <div className={styles.singleColSkeleton} aria-hidden="true">
            <div className={styles.plannerColHead}>
                <div className={styles.plannerColHeadTop}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Bone w={16} h={16} radius={4} />
                        <Bone w={kind === 'tlas' ? 195 : kind === 'references' ? 110 : 140} h={15} />
                    </div>
                    <Bone w={90} h={22} radius={9999} />
                </div>
                <div className={styles.plannerColHeadActions}>
                    <Bone w={104} h={32} radius={8} />
                    {kind === 'topics' && <Bone w={122} h={32} radius={8} />}
                    {kind === 'references' && (
                        <div className={styles.plannerRefTabs} style={{ marginLeft: 'auto' }}>
                            <Bone w={70} h={28} radius={7} />
                            <Bone w={48} h={28} radius={7} />
                            <Bone w={58} h={28} radius={7} />
                        </div>
                    )}
                </div>
            </div>
            <div className={styles.plannerColBody}>
                <div className={styles.plannerSearchItem}>
                    <Bone w={14} h={14} round />
                    <Bone w="62%" h={12} />
                </div>
                {kind === 'references' ? (
                    Array.from({ length: 5 }, (_, i) => (
                        <div key={i} className={styles.plannerRefRow}>
                            <Bone w={16} h={16} radius={4} />
                            <Bone w={20} h={20} radius={5} />
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                                <Bone w={i % 2 === 0 ? '86%' : '74%'} h={13} />
                                <Bone w={i % 2 === 0 ? '58%' : '48%'} h={11} />
                            </div>
                        </div>
                    ))
                ) : (
                    Array.from({ length: 2 }, (_, i) => (
                        <div key={i} className={styles.plannerCardItem}>
                            <div className={styles.plannerCardItemHead}>
                                <Bone w={i === 0 ? '68%' : '56%'} h={14} />
                                <Bone w={22} h={22} radius={6} />
                            </div>
                            <div className={styles.plannerCardItemBody}>
                                <Bone w="92%" h={32} radius={7} />
                                <Bone w="100%" h={kind === 'tlas' ? 56 : 32} radius={7} />
                                <Bone w="74%" h={28} radius={7} />
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    </Loading>
);

// ───── Weekly Content Form: Synchronized 3-Column Skeleton Overlay ─────
export const WeeklyPlannerSkeleton = ({ pinnedSteps = [true, true, true], showReviewSidebar = false }) => {
    const columns = [
        { idx: 0, kind: 'topics' },
        { idx: 1, kind: 'tlas' },
        { idx: 2, kind: 'references' },
    ].filter((c) => pinnedSteps[c.idx] !== false);

    const activeCols = columns.length > 0 ? columns : [
        { idx: 0, kind: 'topics' },
        { idx: 1, kind: 'tlas' },
        { idx: 2, kind: 'references' },
    ];

    return (
        <Loading label="Loading weekly content form..." fill>
            <div className={styles.plannerSkeletonOuter} aria-hidden="true">
                <div className={styles.plannerSkeletonMain}>
                    <div className={styles.plannerSkeletonGrid}>
                        {activeCols.map((col) => (
                            <div key={col.kind} className={styles.plannerSkeletonCol}>
                                <div className={styles.plannerColHead}>
                                    <div className={styles.plannerColHeadTop}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                            <Bone w={16} h={16} radius={4} />
                                            <Bone w={col.kind === 'tlas' ? 185 : col.kind === 'references' ? 105 : 138} h={14} />
                                        </div>
                                        <Bone w={84} h={22} radius={9999} />
                                    </div>
                                    <div className={styles.plannerColHeadActions}>
                                        <Bone w={98} h={30} radius={8} />
                                        {col.kind === 'topics' && <Bone w={116} h={30} radius={8} />}
                                        {col.kind === 'references' && (
                                            <div className={styles.plannerRefTabs}>
                                                <Bone w={68} h={26} radius={7} />
                                                <Bone w={46} h={26} radius={7} />
                                                <Bone w={56} h={26} radius={7} />
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className={styles.plannerColBody}>
                                    <div className={styles.plannerSearchItem}>
                                        <Bone w={14} h={14} round />
                                        <Bone w="58%" h={12} />
                                    </div>
                                    {col.kind === 'references' ? (
                                        Array.from({ length: 5 }, (_, i) => (
                                            <div key={i} className={styles.plannerRefRow}>
                                                <Bone w={16} h={16} radius={4} />
                                                <Bone w={20} h={20} radius={5} />
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                                                    <Bone w={i % 2 === 0 ? '84%' : '72%'} h={13} />
                                                    <Bone w={i % 2 === 0 ? '56%' : '46%'} h={11} />
                                                </div>
                                            </div>
                                        ))
                                    ) : (
                                        Array.from({ length: 2 }, (_, i) => (
                                            <div key={i} className={styles.plannerCardItem}>
                                                <div className={styles.plannerCardItemHead}>
                                                    <Bone w={i === 0 ? '66%' : '54%'} h={14} />
                                                    <Bone w={22} h={22} radius={6} />
                                                </div>
                                                <div className={styles.plannerCardItemBody}>
                                                    <Bone w="94%" h={32} radius={7} />
                                                    <Bone w="100%" h={col.kind === 'tlas' ? 58 : 32} radius={7} />
                                                    <Bone w="72%" h={28} radius={7} />
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
                {showReviewSidebar && (
                    <div className={styles.plannerSkeletonSidebar}>
                        <div className={styles.cardTopRow}>
                            <Bone w={132} h={15} />
                            <Bone w={24} h={24} radius={6} />
                        </div>
                        {Array.from({ length: 3 }, (_, idx) => (
                            <div key={idx} className={styles.suggestionCard}>
                                <div className={styles.cardTopRow}>
                                    <Bone w={110} h={12} />
                                    <Bone w={62} h={18} radius={9999} />
                                </div>
                                <Bone w="88%" h={11} />
                                <Bone w="72%" h={11} />
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </Loading>
    );
};

// ───── Import Previous Term Content 3-Column Modal Skeleton ─────
export const ImportPreviousSkeleton = () => (
    <Loading label="Loading previous term content..." fill>
        <div className={styles.importModalGrid} aria-hidden="true">
            {[0, 1, 2].map((col) => (
                <div key={col} className={styles.importModalCol}>
                    <div className={styles.importModalColHead}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Bone w={16} h={16} radius={4} />
                            <Bone w={col === 1 ? 82 : 96} h={13} />
                            <Bone w={24} h={18} radius={9999} />
                        </div>
                        <Bone w={62} h={24} radius={6} />
                    </div>
                    <div className={styles.importModalColBody}>
                        {Array.from({ length: 3 }, (_, r) => (
                            <div key={r} className={styles.importModalCard}>
                                <Bone w={16} h={16} radius={4} style={{ marginTop: 2 }} />
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                                    <Bone w={r % 2 === 0 ? '86%' : '72%'} h={13} />
                                    <Bone w="60%" h={11} />
                                    <Bone w="45%" h={10} />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    </Loading>
);

// ───── Revisions Modal: Revision Logs Accordion Skeleton ─────
export const RevisionHistorySkeleton = ({ count = 3 }) => (
    <Loading label="Loading revision history...">
        <div className={styles.accordionStack} aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className={styles.accordionCard}>
                    <div className={styles.cardTopRow}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                            <Bone w={104} h={14} />
                            <Bone w={146} h={11} />
                        </div>
                        <Bone w={68} h={22} radius={9999} />
                    </div>
                    {i === 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6, borderTop: '1px solid #f1f5f9' }}>
                            <Bone w="85%" h={12} />
                            <Bone w="70%" h={11} />
                            <Bone w="78%" h={12} />
                        </div>
                    )}
                </div>
            ))}
        </div>
    </Loading>
);

// ───── Future Suggestions Modal Skeleton ─────
export const SuggestionsListSkeleton = ({ count = 3 }) => (
    <Loading label="Loading future suggestions...">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className={styles.suggestionCard}>
                    <div className={styles.cardTopRow}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Bone w={128} h={13} />
                            <Bone w={96} h={18} radius={5} />
                        </div>
                        <Bone w={76} h={11} />
                    </div>
                    <Bone w="55%" h={12} />
                    <Bone w="100%" h={42} radius={6} />
                </div>
            ))}
        </div>
    </Loading>
);

// ───── Notifications Dropdown List Skeleton ─────
export const NotificationsSkeleton = ({ count = 4 }) => (
    <Loading label="Loading notifications...">
        <div className={styles.notifList} aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className={styles.notifRow}>
                    <Bone w={32} h={32} round />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7, flex: 1 }}>
                        <div className={styles.cardTopRow}>
                            <Bone w={i % 2 === 0 ? '64%' : '54%'} h={13} />
                            <Bone w={48} h={10} />
                        </div>
                        <Bone w="92%" h={11} />
                        <Bone w="66%" h={11} />
                    </div>
                </div>
            ))}
        </div>
    </Loading>
);

// ───── AI Topic Suggest Modal: TOC Verification Skeleton ─────
export const TocVerificationSkeleton = ({ count = 3 }) => (
    <Loading label="Verifying reference tables of contents...">
        <div className={styles.tocSkeletonList} aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className={styles.tocSkeletonCard}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                        <Bone w={i === 0 ? '78%' : '66%'} h={13} />
                        <Bone w="46%" h={11} />
                    </div>
                    <Bone w={88} h={24} radius={9999} />
                </div>
            ))}
        </div>
    </Loading>
);

export default Bone;
