import React from 'react';
import styles from '../styles/LoadingSkeleton.module.sass';

/**
 * Shimmering skeleton primitives matching the LPMS Composition / Program Documents
 * skeleton libraries (#edf0f3 -> #f6f8fa, zero circular spinners).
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

export const Loading = ({ label = 'Loading…', fill = false, children }) => (
    <div
        role="status"
        aria-live="polite"
        className={fill ? styles.statusWrapFill : styles.statusWrap}
    >
        <span className={styles.srOnly}>{label}</span>
        {children}
    </div>
);

/**
 * Indeterminate shimmer progress bar.
 * - inline={true}: compact horizontal bar that sits inside buttons, badges, or status pills.
 * - inline={false}: full-width progress bar with optional label & sublabel.
 */
export const ShimmerProgressBar = ({
    label = 'Processing…',
    sublabel,
    inline = false,
    width,
    style,
}) => {
    if (inline) {
        return (
            <span
                role="status"
                aria-live="polite"
                className={styles.progressInline}
                style={{ width: width ?? 28, ...style }}
            >
                <span className={styles.srOnly}>{label}</span>
                <span className={styles.progressInlineFill} aria-hidden="true" />
            </span>
        );
    }

    return (
        <Loading label={label}>
            <div className={styles.progressWrap} style={style}>
                <div className={styles.progressTrack} aria-hidden="true">
                    <div className={styles.progressFill} />
                </div>
                {label && <div className={styles.progressLabel}>{label}</div>}
                {sublabel && <div className={styles.progressSublabel}>{sublabel}</div>}
            </div>
        </Loading>
    );
};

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
export const SkeletonRows = ({ cols = ['text', 'two', 'text', 'actions'], classes = [], rows = 5 }) =>
    Array.from({ length: rows }, (_, r) => (
        <tr key={`tos-skel-row-${r}`} aria-hidden="true">
            {cols.map((kind, c) => (
                <td key={c} className={classes[c]}>
                    {kind === 'two' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <Bone w={84} h={13} />
                            <Bone w={`${58 + (r % 3) * 11}%`} h={11} />
                        </div>
                    ) : kind === 'actions' ? (
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                            <Bone w={76} h={28} radius={7} />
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

// ───── Assigned TOS & Review Queue Card Grid Skeleton ─────
export const TosCourseGridSkeleton = ({
    count = 6,
    className,
    showInstructor = false,
    label = 'Loading tables of specifications…',
}) => (
    <Loading label={label}>
        <div className={className || styles.courseGrid} aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className={styles.courseCard}>
                    <div className={styles.cardTopRow}>
                        <Bone w={78} h={22} radius={9999} />
                        <Bone w={86} h={12} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                        <Bone w={i % 2 === 0 ? '88%' : '76%'} h={15} />
                        <Bone w={i % 2 === 0 ? '60%' : '48%'} h={12} />
                        {showInstructor && <Bone w="46%" h={11} />}
                    </div>
                    <div className={styles.cardFooterRow}>
                        <Bone w={96} h={28} radius={9999} />
                        <Bone w={26} h={26} round />
                    </div>
                </div>
            ))}
        </div>
    </Loading>
);

// ───── TOS Workspace Skeleton (Outcome Overview / TOS Report / Assessments) ─────
export const TosWorkspaceSkeleton = ({ mode = 'overview', label = 'Loading Table of Specifications…' }) => (
    <Loading label={label}>
        <div className={styles.workspaceWrap} aria-hidden="true">
            <div className={styles.metaStrip}>
                <div className={styles.metaRow}><Bone w={68} h={12} /><Bone w="62%" h={13} /></div>
                <div className={styles.metaRow}><Bone w={74} h={12} /><Bone w="48%" h={13} /></div>
                <div className={styles.metaRow}><Bone w={68} h={12} /><Bone w="54%" h={13} /></div>
                <div className={styles.metaRow}><Bone w={74} h={12} /><Bone w="42%" h={13} /></div>
            </div>
            {mode === 'report' ? (
                <TableSkeleton
                    form
                    rows={6}
                    cols={[62, '1fr', 56, 56, 58, 56, 56, 56, 56, 56, 56]}
                    rowHeight={56}
                />
            ) : mode === 'assessments' ? (
                <AssessmentOutputSkeleton sections={2} label={null} />
            ) : (
                <>
                    <div className={styles.summaryToolbar}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <Bone w={132} h={14} />
                            <Bone w={94} h={34} radius={8} />
                        </div>
                        <Bone w={164} h={22} radius={9999} />
                    </div>
                    <TableSkeleton
                        form
                        rows={6}
                        cols={[66, '1fr', 72, 72, 84, 92]}
                        rowHeight={58}
                    />
                </>
            )}
        </div>
    </Loading>
);

// ───── Assessment Preview / Output Sections Skeleton ─────
export const AssessmentOutputSkeleton = ({ sections = 2, label = 'Loading assessment preview…' }) => {
    const content = (
        <div className={styles.workspaceWrap} aria-hidden="true">
            {Array.from({ length: sections }, (_, s) => (
                <div key={s} className={styles.assessmentSectionCard}>
                    <div className={styles.assessmentSectionHead}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
                            <Bone w={54} h={22} radius={9999} />
                            <Bone w={s % 2 === 0 ? '54%' : '46%'} h={14} />
                        </div>
                        <Bone w={76} h={24} radius={9999} />
                    </div>
                    <div className={styles.assessmentSectionBody}>
                        {Array.from({ length: 2 }, (__, idx) => (
                            <div key={idx} className={styles.assessmentItemCard}>
                                <div className={styles.cardTopRow}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <Bone w={62} h={20} radius={9999} />
                                        <Bone w={96} h={20} radius={9999} />
                                    </div>
                                    <Bone w={52} h={18} radius={9999} />
                                </div>
                                <Bone w={idx === 0 ? '92%' : '84%'} h={13} />
                                <Bone w={idx === 0 ? '68%' : '58%'} h={12} />
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );

    if (!label) return content;
    return <Loading label={label}>{content}</Loading>;
};

// ───── AI Item / Output Rubric Suggestions Skeleton ─────
export const AiSuggestionsSkeleton = ({
    count = 3,
    label = 'Generating aligned suggestions…',
    sublabel = 'Grounding items in your course outcomes, ILOs, and approved references',
}) => (
    <Loading label={label}>
        <div className={styles.aiSkeletonWrap} aria-hidden="true">
            <ShimmerProgressBar label={label} sublabel={sublabel} />
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className={styles.aiSuggestionCard}>
                    <div className={styles.cardTopRow}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Bone w={16} h={16} radius={4} />
                            <Bone w={88} h={20} radius={9999} />
                            <Bone w={76} h={20} radius={9999} />
                        </div>
                        <Bone w={48} h={20} radius={9999} />
                    </div>
                    <Bone w={i % 2 === 0 ? '94%' : '82%'} h={13} />
                    <Bone w={i % 2 === 0 ? '72%' : '64%'} h={12} />
                    <div style={{ display: 'flex', gap: 10, paddingTop: 4 }}>
                        <Bone w={120} h={11} />
                        <Bone w={96} h={11} />
                    </div>
                </div>
            ))}
        </div>
    </Loading>
);

// ───── Document Viewer Preview Skeleton (DOCX / XLSX / TXT / PDF) ─────
export const DocumentPreviewSkeleton = ({ label = 'Loading document preview…' }) => (
    <Loading label={label} fill>
        <div className={styles.docViewerWrap} aria-hidden="true">
            <div style={{ width: '100%', maxWidth: 720 }}>
                <ShimmerProgressBar label={label} />
            </div>
            <div className={styles.docViewerSheet}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <Bone w={44} h={44} round />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
                        <Bone w="55%" h={15} />
                        <Bone w="34%" h={11} />
                    </div>
                </div>
                <Bone w="48%" h={18} style={{ marginTop: 4 }} />
                <BlockSkeleton rows={6} />
                <TableSkeleton rows={4} cols={[64, '1fr', 90]} rowHeight={42} />
            </div>
        </div>
    </Loading>
);

export default Bone;
