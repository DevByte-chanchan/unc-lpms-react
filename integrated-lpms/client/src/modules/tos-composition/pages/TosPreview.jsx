import React, { useState, useEffect, useRef } from "react";
import layout from "../styles/TosPreview.module.sass";
import { useNavigate } from "react-router-dom";
import { updateStatus, saveOutcomes, saveItems, updateCourse, checkTosAlignment, ACTIVE_PERIOD } from '../services/api.js';
import AssessmentOutput from "../components/AssessmentOutput.jsx";
import TosSuccessModal from "../components/TosSuccessModal.jsx";
import { GeminiStar } from "../components/AiAlignmentPanel.jsx";
import { getAllowedCognitiveLevels } from "../utils/assessmentTool.js";
import { trimBlankMcChoices, computeIloContentHash } from "../utils/localAlignment.js";
import { Send, X, CheckCircle, AlertTriangle, ChevronDown, ChevronUp, RefreshCw } from 'react-feather';
import { ShimmerProgressBar } from '../components/LoadingSkeleton.jsx';

const PRECHECK_STORAGE_KEY = 'lpms.tos_precheck_cache.v1';
const PRECHECK_MAX_ENTRIES = 30;
const preCheckAccountId = () => {
    try { return localStorage.getItem('userId') || '0'; } catch { return '0'; }
};
const hashPreviewPayload = (obj) => {
    const str = JSON.stringify(obj);
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return `${(h >>> 0).toString(16).padStart(8, '0')}_${str.length}`;
};
const readPreCheckStore = () => {
    try {
        const parsed = JSON.parse(localStorage.getItem(PRECHECK_STORAGE_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
};
const preCheckCache = {
    get(key) {
        const entry = readPreCheckStore()[`${preCheckAccountId()}|${key}`];
        return entry && entry.data && entry.hash ? entry : null;
    },
    set(key, hash, data) {
        try {
            const store = readPreCheckStore();
            store[`${preCheckAccountId()}|${key}`] = { hash, data, savedAt: Date.now() };
            const keys = Object.keys(store).sort((a, b) => (store[b].savedAt || 0) - (store[a].savedAt || 0));
            for (const k of keys.slice(PRECHECK_MAX_ENTRIES)) delete store[k];
            localStorage.setItem(PRECHECK_STORAGE_KEY, JSON.stringify(store));
        } catch { /* ignore */ }
    }
};

const TOSPreview = ({
    isOpen,
    onClose,
    outcomeData = [],
    questions = [],
    attachments = [],
    courseName = "Table of Specifications",
    semester = "1st Semester",
    schoolYear,
    pcOfferingId,
    courseCode,
    assessmentName,
    examType = ACTIVE_PERIOD,
    assessmentFormat = 'written',
    iloModes = {},
    outputSpec = null,
    isResubmission = false,
    reviewerRoleLabel = 'Program Head',
    parkedItemsCount = 0
}) => {
    
    const [showConfirm, setShowConfirm] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitDone, setSubmitDone] = useState(false);
    const [submitError, setSubmitError] = useState('');
    const [activeTab, setActiveTab] = useState('tosReport');
    const [preCheck, setPreCheck] = useState({ loading: false, data: null, error: '' });
    const [preCheckExpanded, setPreCheckExpanded] = useState(false);
    const navigate = useNavigate();
    const submittingRef = useRef(false);
    const preCheckRunIdRef = useRef(0);

    const runPreCheck = ({ force = false } = {}) => {
        if (!outcomeData.length) return;
        const ilosPayload = outcomeData.flatMap(co => (co.ilos || []).map(ilo => {
            const iloItems = questions.filter(q =>
                (q.co === co.co && q.ilo === ilo.id) ||
                (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId))
            );
            const refTaskAttIds = new Set();
            iloItems.forEach(q => {
                if (q.source === 'builder') {
                    if (q.details?.instructionAttachmentId) refTaskAttIds.add(Number(q.details.instructionAttachmentId));
                    if (q.details?.rubricAttachmentId) refTaskAttIds.add(Number(q.details.rubricAttachmentId));
                }
            });
            const iloAtts = attachments.filter(a =>
                Number(a.iloId) === Number(ilo.iloDbId) &&
                (!a.role || a.role === 'assessment' || refTaskAttIds.has(Number(a.id)))
            );
            const builderItemsForHash = iloItems.filter(q => q.source === 'builder');
            const fileRowsForHash = iloItems.filter(q => q.source !== 'builder');
            const iloContentHash = computeIloContentHash({
                iloData: ilo,
                builderItems: builderItemsForHash,
                fileRows: fileRowsForHash,
                attachments: iloAtts
            });
            return {
                co: co.co,
                coDescription: co.description || '',
                topics: co.topics || [],
                ilo: ilo.id,
                iloId: ilo.iloDbId || null,
                iloDescription: ilo.description || '',
                allowedCognitiveLevels: getAllowedCognitiveLevels(ilo),
                targetPoints: Number(ilo.items) || 0,
                contentHash: iloContentHash,
                items: iloItems.map(q => ({
                    source: q.source || 'file',
                    modeBucket: q.modeBucket || 'written',
                    itemType: q.itemType || null,
                    instruction: q.instruction || q.question || '',
                    points: Number(q.points) || 0,
                    cognitiveLevel: q.cognitiveLevel || '',
                    details: q.details || {}
                })),
                attachmentIds: iloAtts.map(a => a.id)
            };
        }));

        const outputAttachmentIds = [
            outputSpec?.instructionAttachmentId,
            outputSpec?.rubricAttachmentId
        ].map(Number).filter(n => Number.isInteger(n) && n > 0);

        const period = examType || ACTIVE_PERIOD;
        const cacheKey = `${pcOfferingId || courseCode || ''}|${period}`;
        const payloadHash = hashPreviewPayload({
            assessmentFormat,
            iloModes: iloModes || {},
            outputSpec: outputSpec || null,
            outputAttachmentIds,
            ilos: ilosPayload
        });

        if (!force) {
            const cached = preCheckCache.get(cacheKey);
            if (cached && cached.hash === payloadHash && cached.data && !cached.data.demoMode) {
                setPreCheck({ loading: false, data: cached.data, error: '' });
                setPreCheckExpanded(false);
                return;
            }
        }

        const runId = ++preCheckRunIdRef.current;
        setPreCheck({ loading: true, data: null, error: '' });
        setPreCheckExpanded(false);

        checkTosAlignment({
            pcOfferingId: pcOfferingId || courseCode,
            courseCode,
            courseName,
            examPeriod: period,
            assessmentFormat,
            iloModes,
            outputSpec,
            outputAttachmentIds,
            ilos: ilosPayload
        }).then(data => {
            if (preCheckRunIdRef.current !== runId) return;
            if (data && !data.demoMode) {
                preCheckCache.set(cacheKey, payloadHash, data);
            }
            setPreCheck({ loading: false, data, error: '' });
            setPreCheckExpanded(false);
        }).catch(err => {
            if (preCheckRunIdRef.current !== runId) return;
            setPreCheck({ loading: false, data: null, error: err.message || 'Check unavailable' });
        });
    };

    // Automatic advisory pre-submit constructive alignment check across all ILOs
    // (reuses cached result instantly when nothing changed since the last check)
    useEffect(() => {
        if (!isOpen) {
            preCheckRunIdRef.current += 1;
            setPreCheck({ loading: false, data: null, error: '' });
            setPreCheckExpanded(false);
            setSubmitError('');
            setShowConfirm(false);
            setIsSubmitting(false);
            setSubmitDone(false);
            submittingRef.current = false;
            return;
        }
        setActiveTab('tosReport');
        if (!outcomeData.length) return;
        runPreCheck({ force: false });
        return () => { preCheckRunIdRef.current += 1; };
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || submitDone) return;
        const onKeyDown = (e) => {
            if (e.key !== 'Escape' || isSubmitting) return;
            if (showConfirm) setShowConfirm(false);
            else onClose?.();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [isOpen, submitDone, showConfirm, isSubmitting, onClose]);

    const scopeId = pcOfferingId || courseCode;
    const goToTable = () => navigate("/instructor/assigned-tos", {
        state: {
            tosStatusUpdate: { pcOfferingId: scopeId, courseCode, courseName, examType: examType || ACTIVE_PERIOD, newStatus: 'pending' },
            initialStatus: 'pending',
            examType: examType || ACTIVE_PERIOD
        }
    });

    const handleSubmitApproval = () => {
        setSubmitError('');
        submittingRef.current = false;
        setShowConfirm(true);
    };

    const handleConfirm = async () => {
        if (submittingRef.current) return;
        submittingRef.current = true;
        setIsSubmitting(true);
        if (!scopeId) { goToTable(); return; }
        const outcomesPayload = outcomeData.map(r => ({
            id: r.dbId,
            co: r.co,
            description: r.description || '',
            totalItems: r.totalPoints || 0,
            ilos: (r.ilos || []).map(ilo => ({
                iloDbId: ilo.iloDbId,
                description: ilo.description || '',
                hours: ilo.hours || 0,
                percentage: ilo.percentage || 0,
                items: ilo.items || 0
            }))
        }));
        const cleanQuestions = questions.map(q => ({
            ...trimBlankMcChoices(q),
            rubricRows: (q.rubricRows || []).filter(r => (r.name || '').trim() || (r.description || '').trim()),
        }));
        const period = examType || ACTIVE_PERIOD;
        try {
            await Promise.all([
                saveOutcomes(scopeId, outcomesPayload, period),
                saveItems(scopeId, period, cleanQuestions),
                updateCourse(scopeId, {
                    ...(assessmentName ? { assessmentName } : {}),
                    examPeriod: period,
                    assessmentFormat,
                    iloModes,
                    outputSpec,
                })
            ]);
            await updateStatus(scopeId, period, 'pending');
            setShowConfirm(false);
            setIsSubmitting(false);
            setSubmitDone(true);
        } catch (err) {
            console.error('Final submit failed:', err);
            submittingRef.current = false;
            setIsSubmitting(false);
            setShowConfirm(false);
            setSubmitError(err?.message || 'Could not submit TOS. Please review all required fields and try again.');
        }
    };

    const cognitiveLevels = [
        'Remembering',
        'Understanding',
        'Applying',
        'Analyzing',
        'Evaluating',
        'Creating'
    ];

    // Aggregate cognitive data (list of items per CO-ILO-level)
    const getAggregatedData = () => {
        const data = {};
        outcomeData.forEach(co => {
            data[co.co] = {};
            co.ilos.forEach(ilo => {
                data[co.co][ilo.id] = {};
                cognitiveLevels.forEach(level => {
                    data[co.co][ilo.id][level] = [];
                });
            });
        });

        questions.forEach(q => {
            if (q.co && q.ilo && q.cognitiveLevel && q.points && data[q.co] && data[q.co][q.ilo] && Array.isArray(data[q.co][q.ilo][q.cognitiveLevel])) {
                data[q.co][q.ilo][q.cognitiveLevel].push({ span: q.span || 1, points: Number(q.points) });
            }
        });

        return data;
    };

    const aggregatedData = getAggregatedData();
    const totalHours = outcomeData.reduce((sum, co) => sum + (co.totalHours || 0), 0);
    const totalPercentage = Math.min(outcomeData.reduce((sum, co) => sum + (co.totalPercentage || 0), 0), 100);
    const totalPoints = outcomeData.reduce((sum, co) => sum + (co.totalPoints || 0), 0);

    const totalCognitive = cognitiveLevels.map(level => {
        return outcomeData.reduce((sum, co) => {
            return sum + co.ilos.reduce((iloSum, ilo) => {
                const items = aggregatedData[co.co][ilo.id][level];
                return iloSum + items.reduce((s, item) => s + item.points, 0);
            }, 0);
        }, 0);
    });

    if (submitDone) {
        return (
            <TosSuccessModal
                open
                title={isResubmission ? 'TOS resubmitted' : 'TOS submitted'}
                message={isResubmission
                    ? `Your revised TOS has been sent back for ${reviewerRoleLabel} review. You'll be notified when it is approved or returned.`
                    : `It has been sent for ${reviewerRoleLabel} review. You'll be notified when it is approved or returned.`}
                buttonLabel="Back to Assigned TOS"
                onAction={goToTable}
            />
        );
    }

    if (!isOpen) return null;

    return (
        <div className={layout.modalOverlay} onClick={onClose}>
            <div
                className={layout.modalContent}
                role="dialog"
                aria-modal="true"
                aria-label="TOS Document Preview"
                onClick={e => e.stopPropagation()}
            >
                <div className={layout.headerRow}>
                    <div>
                        <h2 className={layout.previewTitle}>TOS Document Preview</h2>
                    </div>
                    <div className={layout.headerRightGroup}>
                        <div className={layout.pillToggle}>
                            <div className={layout.pillSlider} style={{ transform: `translateX(${activeTab === 'tosReport' ? '0' : 'calc(100% + 2px)'})` }} />
                            <button type="button" className={`${layout.pillOption} ${activeTab === 'tosReport' ? layout.pillActive : ''}`} onClick={() => setActiveTab('tosReport')}>
                                TOS Report
                            </button>
                            <button type="button" className={`${layout.pillOption} ${activeTab === 'assessment' ? layout.pillActive : ''}`} onClick={() => setActiveTab('assessment')}>
                                Assessment
                            </button>
                        </div>
                        <button type="button" className={layout.closeButton} onClick={onClose} aria-label="Close Preview">
                            <X size={18} />
                        </button>
                    </div>
                </div>

                <div
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)',
                        gap: '8px 32px',
                        padding: '12px 18px',
                        marginBottom: 14,
                        borderRadius: 8,
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        fontSize: 13,
                        color: '#334155'
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>Course:</strong>
                        <span style={{ color: '#0F172A', fontWeight: 600 }}>
                            {courseCode ? `${courseCode}${courseName ? ` - ${courseName}` : ''}` : courseName}
                        </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>Type:</strong>
                        <span style={{ color: '#0F172A', fontWeight: 500 }}>{examType || assessmentName}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>Semester:</strong>
                        <span style={{ color: '#0F172A', fontWeight: 500 }}>{semester || '—'}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>School Year:</strong>
                        <span style={{ color: '#0F172A', fontWeight: 500 }}>{schoolYear || '—'}</span>
                    </div>
                </div>

                {activeTab === 'tosReport' ? (
                    <>
                <div className={layout.tableWrapper}>
                <table className={`${layout.qctable} ${layout.TOSTable}`} style={{ width: '100%' }}>
                    <thead>
                    <tr>
                        <th rowSpan={2} className={layout.headerCell}>COs & ILOs</th>
                        <th rowSpan={2} className={layout.headerCell}>No. of Hours</th>
                        <th rowSpan={2} className={layout.headerCell}>%</th>
                        <th rowSpan={2} className={layout.headerCell}>Points</th>
                        <th colSpan={6} className={layout.headerCell}>
                            Cognitive Levels
                        </th>
                    </tr>
                    <tr className={layout['sub-column']}>
                        {cognitiveLevels.map(level => (
                            <th key={level} className={layout.lighten}>{level}</th>
                        ))}
                    </tr>
                    </thead>
                    <tbody>
                    {outcomeData.map(co => (
                        <React.Fragment key={co.co}>
                            {/* CO Row */}
                            <tr style={{background: "#F9FAFB", height: '50px'}}>
                                <td>
                                    <div className={layout.cellBox} style={{fontWeight: "bold"}}>{co.co}</div>
                                </td>
                                <td>
                                    <div className={layout.cellBox}>{co.totalHours || 0}</div>
                                </td>
                                <td>
                                    <div className={layout.cellBox}>{co.totalPercentage || 0}</div>
                                </td>
                                <td>
                                    <div className={layout.cellBox}>{co.totalPoints || 0}</div>
                                </td>
                                {cognitiveLevels.map(level => (
                                    <td key={level} className={layout.mutedCell}>
                                    </td>
                                ))}
                            </tr>
                            {/* ILO Rows */}
                            {co.ilos.map(ilo => (
                                <tr key={ilo.id}>
                                    <td>
                                        <div className={layout.cellBox}>{ilo.id}</div>
                                    </td>
                                    <td>
                                        <div className={layout.cellBox}>{ilo.hours || 0}</div>
                                    </td>
                                    <td>
                                        <div className={layout.cellBox}>{ilo.percentage || 0}</div>
                                    </td>
                                    <td>
                                        <div className={layout.cellBox}>{ilo.items || 0}</div>
                                    </td>
                                    {cognitiveLevels.map(level => {
                                        const items = aggregatedData[co.co][ilo.id][level];
                                        return (
                                        <td key={level}>
                                            <div className={layout.cellBox}>
                                                {(() => {
                                                    const pts = items.reduce((s, item) => s + (Number(item.points) || 0), 0);
                                                    return pts > 0 ? (
                                                        <span className={layout.pointValue}>{pts}</span>
                                                    ) : (
                                                        <span className={layout.emptyDash}>—</span>
                                                    );
                                                })()}
                                            </div>
                                        </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </React.Fragment>
                    ))}
                    {/* Total Row */}
                    <tr style={{background: "#F9FAFB", height: '50px', fontWeight: '500'}} >
                        <td>
                            <div className={layout.cellBox}>Total</div>
                        </td>
                        <td>
                            <div className={layout.cellBox}>{totalHours}</div>
                        </td>
                        <td>
                            <div className={layout.cellBox}>{totalPercentage}</div>
                        </td>
                        <td>
                            <div className={layout.cellBox}>{totalPoints}</div>
                        </td>
                        {totalCognitive.map((total, index) => (
                            <td key={index}>
                                <div className={layout.cellBox}>{total}</div>
                            </td>
                        ))}
                    </tr>
                    </tbody>
                </table>
                </div>
                    </>
                ) : (
                    <AssessmentOutput
                        outcomeData={outcomeData}
                        questions={questions}
                        attachments={attachments}
                        pcOfferingId={pcOfferingId}
                        courseCode={courseCode}
                        courseName={courseName}
                        period={examType || ACTIVE_PERIOD}
                        assessmentFormat={assessmentFormat}
                        iloModes={iloModes}
                        outputSpec={outputSpec}
                        allowDownload={false}
                    />
                )}

                {/* Automatic Advisory Pre-Submit Alignment Check (shows details only for ILOs with warnings) */}
                {(preCheck.loading || preCheck.data || preCheck.error) && (() => {
                    const flaggedResults = (preCheck.data?.results || []).filter(r => r.status !== 'aligned');
                    const hasFlagged = flaggedResults.length > 0;
                    const bannerStatus = preCheck.loading
                        ? 'loading'
                        : preCheck.error
                            ? 'error'
                            : hasFlagged
                                ? (flaggedResults.some(r => r.status === 'mismatch') ? 'mismatch' : 'warning')
                                : 'aligned';
                    const CAT_LABELS = {
                        co: 'Course Outcome',
                        ilo: 'Intended Learning Outcome',
                        topics: 'Syllabus Topics',
                        bloom: "Bloom's Level",
                        scoring: 'Scoring & Points'
                    };
                    return (
                    <div style={{
                        margin: '12px 0 4px',
                        borderRadius: 8,
                        border: `1px solid ${bannerStatus === 'loading' || bannerStatus === 'error' ? '#E5E7EB' : bannerStatus === 'mismatch' ? '#FECACA' : bannerStatus === 'warning' ? '#FDE68A' : '#BBF7D0'}`,
                        background: bannerStatus === 'loading' || bannerStatus === 'error' ? '#F9FAFB' : bannerStatus === 'mismatch' ? '#FEF2F2' : bannerStatus === 'warning' ? '#FFFBEB' : '#F0FDF4',
                        padding: '8px 12px',
                        fontSize: 12.5
                    }}>
                        <div
                            style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, cursor: hasFlagged ? 'pointer' : 'default' }}
                            onClick={() => hasFlagged && setPreCheckExpanded(p => !p)}
                        >
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, color: '#1F2937', fontWeight: 500, lineHeight: 1.45, flex: preCheck.loading ? 1 : undefined }}>
                                {preCheck.loading ? (
                                    <div style={{ width: '100%' }}>
                                        <ShimmerProgressBar label="Running automatic pre-submit alignment check…" />
                                    </div>
                                ) : (
                                    <>
                                        {preCheck.error ? (
                                            <AlertTriangle size={14} color="#6B7280" style={{ flexShrink: 0, marginTop: 2 }} />
                                        ) : !hasFlagged ? (
                                            <CheckCircle size={14} color="#15803D" style={{ flexShrink: 0, marginTop: 2 }} />
                                        ) : (
                                            <AlertTriangle size={14} color={bannerStatus === 'mismatch' ? '#B91C1C' : '#B45309'} style={{ flexShrink: 0, marginTop: 2 }} />
                                        )}
                                        <span>
                                            {preCheck.error
                                                ? 'Pre-submit alignment check is temporarily unavailable — you may still review and submit.'
                                                : !hasFlagged
                                                    ? (preCheck.data?.summary || 'All Course Outcomes and ILOs are aligned.')
                                                    : `${flaggedResults.length} ILO${flaggedResults.length === 1 ? '' : 's'} with alignment ${flaggedResults.length === 1 ? 'note' : 'notes'} — ${preCheck.data?.summary || 'review below before submitting.'}`}
                                        </span>
                                    </>
                                )}
                            </div>
                            {!preCheck.loading && (
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexShrink: 0, marginTop: 1 }}>
                                    <button
                                        type="button"
                                        onClick={e => {
                                            e.stopPropagation();
                                            runPreCheck({ force: true });
                                        }}
                                        title="Re-run pre-submit alignment check"
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 4,
                                            padding: '2px 7px',
                                            borderRadius: 6,
                                            border: '1px solid rgba(0,0,0,0.12)',
                                            background: 'rgba(255,255,255,0.75)',
                                            color: '#374151',
                                            fontSize: 11.5,
                                            fontWeight: 500,
                                            cursor: 'pointer'
                                        }}
                                    >
                                        <RefreshCw size={11} />
                                        <span>Re-check</span>
                                    </button>
                                    {hasFlagged && (
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: '#4B5563' }}>
                                            <span>{preCheckExpanded ? 'Hide' : 'Details'}</span>
                                            {preCheckExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                        </span>
                                    )}
                                </div>
                            )}
                        </div>
                        {preCheckExpanded && hasFlagged && (
                            <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(0,0,0,0.08)', display: 'flex', flexDirection: 'column', gap: 7 }}>
                                {flaggedResults.map((r, idx) => (
                                    <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: 12.2, color: '#374151', lineHeight: 1.45 }}>
                                        <AlertTriangle size={13} color={r.status === 'mismatch' ? '#B91C1C' : '#B45309'} style={{ flexShrink: 0, marginTop: 2.5 }} />
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                <strong style={{ color: '#111827' }}>{r.co} · {r.ilo}</strong>
                                                {Array.isArray(r.flaggedCategories) && r.flaggedCategories.map(cat => (
                                                    <span
                                                        key={cat}
                                                        style={{
                                                            fontSize: 10.5,
                                                            fontWeight: 600,
                                                            padding: '1px 6px',
                                                            borderRadius: 999,
                                                            background: r.status === 'mismatch' ? '#FEE2E2' : '#FEF3C7',
                                                            color: r.status === 'mismatch' ? '#991B1B' : '#92400E'
                                                        }}
                                                    >
                                                        {CAT_LABELS[cat] || cat}
                                                    </span>
                                                ))}
                                            </div>
                                            <span>{r.note}</span>
                                        </div>
                                    </div>
                                ))}
                                <div style={{ fontSize: 11, color: '#6B7280', marginTop: 2 }}>
                                    Advisory only — you can submit now or close this preview to revise any flagged ILOs.
                                </div>
                            </div>
                        )}
                    </div>
                    );
                })()}

                {submitError && (
                    <div style={{ margin: '6px 0 2px', padding: '8px 12px', borderRadius: 8, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 12.5, lineHeight: 1.45, display: 'flex', alignItems: 'flex-start', gap: 7 }}>
                        <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>{submitError}</span>
                    </div>
                )}

                <div className={`${layout.exportButtonContainer} ${activeTab === 'assessment' ? layout.noBorderTop : ''}`}>
                    <button type="button" className={layout.cancelBtn} disabled={isSubmitting} onClick={onClose}>
                        Cancel
                    </button>
                    <button
                        type="button"
                        className={layout.export}
                        disabled={isSubmitting}
                        title={isResubmission ? 'Resubmit TOS for approval' : 'Submit TOS for approval'}
                        onClick={handleSubmitApproval}
                    >
                        <Send size={15} /> {isResubmission ? 'Resubmit for Approval' : 'Submit for Approval'}
                    </button>
                </div>
            </div>

            {showConfirm && (() => {
                const flaggedCount = (preCheck.data?.results || []).filter(r => r.status !== 'aligned').length;
                return (
                    <div className={layout.modalOverlay} onClick={e => { e.stopPropagation(); if (!isSubmitting) setShowConfirm(false); }}>
                        <div
                            className={layout.confirmPopup}
                            role="dialog"
                            aria-modal="true"
                            aria-label={isResubmission ? 'Confirm TOS Resubmission' : 'Confirm TOS Submission'}
                            onClick={e => e.stopPropagation()}
                            style={{ maxWidth: 420, width: '92%', padding: '22px 24px', alignItems: 'stretch', gap: 14, textAlign: 'left' }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#111827' }}>
                                    {isResubmission ? 'Resubmit Table of Specifications' : 'Submit Table of Specifications'}
                                </h3>
                                <button
                                    type="button"
                                    className={layout.closeButton}
                                    disabled={isSubmitting}
                                    onClick={() => setShowConfirm(false)}
                                    aria-label="Close"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                            <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563', lineHeight: 1.5 }}>
                                {isResubmission
                                    ? `Are you sure you want to resubmit this revised Table of Specifications for ${reviewerRoleLabel} review? Once resubmitted, it will be locked for review.`
                                    : `Are you sure you want to submit this Table of Specifications for ${reviewerRoleLabel} approval? Once submitted, it will be locked for review.`}
                            </p>
                            {parkedItemsCount > 0 && (
                                <div style={{ padding: '8px 10px', borderRadius: 6, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: 12, lineHeight: 1.45, display: 'flex', alignItems: 'flex-start', gap: 7 }}>
                                    <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                                    <span>{parkedItemsCount} draft {parkedItemsCount === 1 ? 'item' : 'items'} saved in another Finals format will be cleared when you submit.</span>
                                </div>
                            )}
                            {flaggedCount > 0 && (
                                <div style={{ padding: '8px 10px', borderRadius: 6, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: 12, lineHeight: 1.45, display: 'flex', alignItems: 'flex-start', gap: 7 }}>
                                    <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                                    <span>{flaggedCount} {flaggedCount === 1 ? 'ILO has' : 'ILOs have'} advisory alignment notes. You may still proceed.</span>
                                </div>
                            )}
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                                <button
                                    type="button"
                                    className={layout.cancelBtn}
                                    disabled={isSubmitting}
                                    onClick={() => setShowConfirm(false)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    className={layout.export}
                                    disabled={isSubmitting}
                                    onClick={handleConfirm}
                                >
                                    {isSubmitting ? (
                                        <><ShimmerProgressBar inline width={26} label={isResubmission ? 'Resubmitting Table of Specifications…' : 'Submitting Table of Specifications…'} /> {isResubmission ? 'Resubmitting…' : 'Submitting…'}</>
                                    ) : (
                                        <><Send size={14} /> {isResubmission ? 'Confirm Resubmit' : 'Confirm Submit'}</>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default TOSPreview;






