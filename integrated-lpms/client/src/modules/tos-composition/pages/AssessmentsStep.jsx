import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import {
    X, FileText, Plus, ChevronDown, ChevronUp, ChevronLeft, ChevronRight,
    Upload, Trash2, ExternalLink, RefreshCw, Edit3, Paperclip, AlertCircle, AlertTriangle, RotateCcw,
    CheckCircle, MessageCircle, Sliders
} from "react-feather";
import { useSearchParams } from "react-router-dom";
import layout from "../styles/QuestionCognitiveMapping.module.sass";
import builderStyles from "../styles/AssessmentBuilder.module.sass";
import { ShimmerProgressBar } from "../components/LoadingSkeleton.jsx";
import {
    uploadAttachment,
    replaceAttachment,
    fetchAttachments,
    deleteAttachment,
    checkAssessmentAlignment,
    fetchAlignmentResults,
    ACTIVE_PERIOD
} from '../services/api.js';
import AttachmentPreviewModal, { canPreviewFile, getNewTabUrl } from "../components/AttachmentPreviewModal.jsx";
import ConfirmModal from '../components/ConfirmModal.jsx';
import AutoResizeTextarea from '../components/AutoResizeTextarea.jsx';
import AssessmentBuilder from '../components/AssessmentBuilder.jsx';
import OutputAssessmentBuilder from '../components/OutputAssessmentBuilder.jsx';
import AiAlignmentPanel, { AlignmentStatusPill } from '../components/AiAlignmentPanel.jsx';
import { getAllowedCognitiveLevels, isOpenEndedItemType } from '../utils/assessmentTool.js';
import { getIloEffectiveMode, buildPresetIloModes } from '../utils/bloomUtils.js';
import {
    computeLocalIloChecks,
    computeIloContentHash,
    computeFileContentHash,
    validateOutputAssessment
} from '../utils/localAlignment.js';

export { AutoResizeTextarea };

let _uid = 0;
const uid = () => `${++_uid}_${Math.random().toString(36).slice(2, 6)}`;
const fmtPts = (n) => `${n} ${Number(n) === 1 ? 'pt' : 'pts'}`;

const normalizeTopics = (topics) => {
    if (!Array.isArray(topics)) return [];
    return topics
        .map(t => {
            if (typeof t === 'string') return { title: t, subtopics: [] };
            if (t && typeof t === 'object') {
                const subs = t.subtopics || t.children || [];
                return {
                    title: t.title || t.name || '',
                    subtopics: subs.map(s => (typeof s === 'string' ? s : (s?.title || s?.name || ''))).filter(Boolean)
                };
            }
            return null;
        })
        .filter(t => t && t.title);
};

/**
 * Compact Context Drawer: shows ILO statement directly at all times,
 * while CO statement + Topics sit in a collapsible drawer that resets closed on ILO switch.
 */
const IloContextCard = ({ activeCoData, activeIloData, topicsList, heroClass = '', children }) => {
    const [open, setOpen] = useState(false);
    const [expandedTopics, setExpandedTopics] = useState({});

    // Auto-collapse when switching to another CO/ILO so it never pushes content offscreen
    useEffect(() => {
        setOpen(false);
        setExpandedTopics({});
    }, [activeCoData?.co, activeIloData?.id]);

    if (!activeCoData || !activeIloData) return null;

    const coDesc = activeCoData.description || 'No Course Outcome description provided';
    const iloDesc = activeIloData.description || 'No Intended Learning Outcome description provided';
    const count = (topicsList || []).length;

    return (
        <div className={`${builderStyles.iloHeroCard} ${heroClass}`}>
            <div className={builderStyles.iloStatementRow}>
                <span className={layout.outcomeTagIlo}>ILO</span>
                <p className={builderStyles.iloStatementText}>{iloDesc}</p>
                <button
                    type="button"
                    className={builderStyles.contextToggleBtn}
                    onClick={() => setOpen(o => !o)}
                    aria-expanded={open}
                >
                    <span>Course Outcome &amp; Topics</span>
                    {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
            </div>

            {open && (
                <div className={builderStyles.contextDrawerBody}>
                    <div className={builderStyles.contextCoRow}>
                        <span className={layout.outcomeTagCo}>{activeCoData.co}</span>
                        <span className={builderStyles.contextCoText}>{coDesc}</span>
                    </div>

                    <div>
                        <div className={layout.outcomeSectionLabel}>
                            Topics <span className={layout.outcomeCount}>{count}</span>
                        </div>
                        {count === 0 ? (
                            <div style={{ fontSize: 13, color: '#9CA3AF' }}>No topics defined for {activeCoData.co}.</div>
                        ) : (
                            <ol className={layout.topicsScroll}>
                                {topicsList.map((t, i) => {
                                    const hasSubs = t.subtopics.length > 0;
                                    const isOpen = !!expandedTopics[i];
                                    return (
                                        <li key={i}>
                                            <div
                                                className={layout.topicCardItemRow}
                                                style={{ cursor: hasSubs ? 'pointer' : 'default' }}
                                                onClick={() => hasSubs && setExpandedTopics(p => ({ ...p, [i]: !p[i] }))}
                                            >
                                                <span className={layout.topicNum}>{i + 1}</span>
                                                <span className={layout.topicTitleText}>{t.title}</span>
                                                {hasSubs && (isOpen ? <ChevronUp size={14} color="#9CA3AF" /> : <ChevronDown size={14} color="#9CA3AF" />)}
                                            </div>
                                            {hasSubs && isOpen && (
                                                <ul className={layout.subtopicsList}>
                                                    {t.subtopics.map((s, j) => <li key={j} className={layout.subtopicItem}>{s}</li>)}
                                                </ul>
                                            )}
                                        </li>
                                    );
                                })}
                            </ol>
                        )}
                    </div>
                </div>
            )}
            {children}
        </div>
    );
};

const UploadModal = ({ co, ilo, loading, onClose, onUpload, onNotice, title = 'Upload file', actionLabel = 'Upload', busyLabel = 'Uploading…', subtitle = null }) => {
    const [file, setFile] = useState(null);
    const [dragOver, setDragOver] = useState(false);
    const inputRef = useRef(null);
    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === 'Escape' && !loading) onClose?.();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [loading, onClose]);
    const valid = (f) => f && canPreviewFile(f.name);
    const pick = (f) => {
        if (!f) return;
        if (!valid(f)) {
            if (onNotice) {
                onNotice({
                    title: 'Unsupported File Format',
                    message: 'Please select a supported file (.pdf, .docx, .xlsx, .csv, image, or text).'
                });
            }
            return;
        }
        setFile(f);
    };
    const sizeLabel = file ? (file.size > 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`) : '';
    return (
        <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 8, width: 480, maxWidth: '92%', boxShadow: '0 8px 32px rgba(0,0,0,0.2)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid #E5E7EB' }}>
                    <div>
                        <div style={{ fontSize: 16, fontWeight: 600, color: '#1A1A1A' }}>{title}</div>
                        <div style={{ fontSize: 13, color: '#6B7280' }}>{subtitle || `${co} · ${ilo}`}</div>
                    </div>
                    <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', padding: 4, cursor: 'pointer', color: '#6B7280', display: 'flex' }}><X size={20} /></button>
                </div>

                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 20 }}>
                    <div
                        onClick={() => inputRef.current?.click()}
                        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={e => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files?.[0]); }}
                        style={{ border: `2px dashed ${dragOver ? '#19282C' : '#D1D5DB'}`, background: dragOver ? '#F3F4F6' : '#F9FAFB', borderRadius: 8, padding: '28px 16px', textAlign: 'center', cursor: 'pointer', transition: 'all 0.12s' }}
                    >
                        <input ref={inputRef} type="file" accept=".pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.txt" style={{ display: 'none' }} onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
                        {file ? (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                                <FileText size={22} color="#4B5563" />
                                <div style={{ textAlign: 'left', minWidth: 0 }}>
                                    <div style={{ fontSize: 14, fontWeight: 500, color: '#1A1A1A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 300 }}>{file.name}</div>
                                    <div style={{ fontSize: 12, color: '#6B7280' }}>{sizeLabel} · click to choose a different file</div>
                                </div>
                            </div>
                        ) : (
                            <>
                                <Upload size={24} color="#6B7280" style={{ marginBottom: 8 }} />
                                <div style={{ fontSize: 14, color: '#1A1A1A', fontWeight: 500 }}>Drag a file here, or <span style={{ textDecoration: 'underline' }}>browse</span></div>
                                <div style={{ fontSize: 12, color: '#6B7280', marginTop: 4 }}>PDF, DOCX, Spreadsheets, Images, or Text (up to 18 MB)</div>
                            </>
                        )}
                    </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '14px 20px', borderTop: '1px solid #E5E7EB' }}>
                    <button type="button" onClick={onClose} disabled={loading} style={{ padding: '8px 18px', borderRadius: 6, border: '1px solid #DDDFDF', background: '#fff', color: '#374151', fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>Cancel</button>
                    <button
                        type="button"
                        onClick={() => onUpload(file)}
                        disabled={!file || loading}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 22px', borderRadius: 6, border: '1px solid #19282C', background: '#19282C', color: '#fff', fontSize: 14, fontWeight: 500, cursor: (!file || loading) ? 'not-allowed' : 'pointer', opacity: (!file || loading) ? 0.5 : 1 }}
                    >
                        {loading && <ShimmerProgressBar inline width={24} label={busyLabel} />}
                        {loading ? busyLabel : actionLabel}
                    </button>
                </div>
            </div>
        </div>
    );
};

const AssessmentsStep = ({
    outcomeData,
    questions,
    setQuestions,
    selectedIlo: controlledSelectedIlo = undefined,
    onSelectIlo = null,
    pcOfferingId = null,
    courseCode,
    courseName = '',
    examType = ACTIVE_PERIOD,
    assessmentFormat = 'written',
    finalsFormatConfirmed = true,
    initialLoadSettled = true,
    onConfirmFinalsFormat = null,
    onBackToOverview = null,
    onChangeAssessmentFormat = null,
    formatModalTrigger = 0,
    iloModes = {},
    onApplyMixedPreset = null,
    onToggleIloMode = null,
    mixedSplitValid = true,
    parkedItemsCount = 0,
    outputSpec = {},
    onChangeOutputSpec = () => {},
    readOnly = false,
    targetScope = null,
    commentsOpen = false,
    openCommentsByIlo = {},
    openComments = [],
    onAttachmentsChange = () => {}
}) => {
    const scopeId = pcOfferingId || courseCode;
    const [, setSearchParams] = useSearchParams();
    const [attachments, setAttachments] = useState([]);
    const [attsLoaded, setAttsLoaded] = useState(false);
    const [internalSelectedIlo, setInternalSelectedIlo] = useState(null);
    const selectedIlo = controlledSelectedIlo !== undefined ? controlledSelectedIlo : internalSelectedIlo;
    const setSelectedIlo = onSelectIlo || setInternalSelectedIlo;
    const [activeStepId, setActiveStepId] = useState(null);
    const [activeOutputJumpId, setActiveOutputJumpId] = useState('output_guide');
    const [activeOutputCompactCo, setActiveOutputCompactCo] = useState(null);
    const [highlightedOutputId, setHighlightedOutputId] = useState(null);
    const [showFormatModal, setShowFormatModal] = useState(false);
    const [draftFormat, setDraftFormat] = useState('written');
    const [draftIloModes, setDraftIloModes] = useState({});
    const [loading, setLoading] = useState(false);
    const itemRefs = useRef({});
    const rightScrollRef = useRef(null);
    const undoTimerRef = useRef(null);
    const highlightTimerRef = useRef(null);
    const pendingScrollTargetRef = useRef(null);

    const effectiveFormat = (examType === 'Finals' && ['written', 'output', 'mixed'].includes(assessmentFormat))
        ? assessmentFormat
        : 'written';

    // Ensure a valid mixed split (at least 1 Written + 1 Output) for modal editing
    const ensureValidMixedModes = useCallback((baseModes) => {
        const allIlos = (outcomeData || []).flatMap(co => co.ilos || []);
        const map = baseModes && typeof baseModes === 'object' ? { ...baseModes } : {};
        const hasW = allIlos.some(ilo => getIloEffectiveMode('mixed', map, ilo) === 'written');
        const hasO = allIlos.some(ilo => getIloEffectiveMode('mixed', map, ilo) === 'output');
        if (!hasW || !hasO) {
            return buildPresetIloModes('preset2', outcomeData || []);
        }
        return map;
    }, [outcomeData]);

    const openFormatModal = useCallback(() => {
        if (readOnly || examType !== 'Finals') return;
        setDraftFormat(effectiveFormat);
        setDraftIloModes(ensureValidMixedModes(iloModes));
        setShowFormatModal(true);
    }, [readOnly, examType, effectiveFormat, iloModes, ensureValidMixedModes]);

    const prevFormatTriggerRef = useRef(formatModalTrigger);
    useEffect(() => {
        if (formatModalTrigger > 0 && formatModalTrigger !== prevFormatTriggerRef.current) {
            prevFormatTriggerRef.current = formatModalTrigger;
            openFormatModal();
        }
    }, [formatModalTrigger, openFormatModal]);

    useEffect(() => {
        if (typeof activeOutputJumpId === 'string' && activeOutputJumpId.startsWith('o|')) {
            const [, co] = activeOutputJumpId.split('|');
            if (co) setActiveOutputCompactCo(co);
        }
    }, [activeOutputJumpId]);

    // First-time opening Finals Assessments: automatically prompt instructor to pick format (+ Mixed split)
    const isFirstTimeFinalsSetup = examType === 'Finals' && !readOnly && initialLoadSettled && !finalsFormatConfirmed;
    useEffect(() => {
        if (isFirstTimeFinalsSetup && !showFormatModal) {
            setDraftFormat(effectiveFormat);
            setDraftIloModes(ensureValidMixedModes(iloModes));
            setShowFormatModal(true);
        }
    }, [isFirstTimeFinalsSetup]);

    useEffect(() => {
        if (!showFormatModal || isFirstTimeFinalsSetup) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setShowFormatModal(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [showFormatModal, isFirstTimeFinalsSetup]);

    // Split outcomeData into Written-assigned COs/ILOs and Output-assigned COs/ILOs for Finals Mixed/Output
    const { writtenOutcomeData, outputOutcomeData, outputIlos } = useMemo(() => {
        const wCos = [];
        const oCos = [];
        const outList = [];
        (outcomeData || []).forEach(co => {
            const wIlos = [];
            const oIlos = [];
            (co.ilos || []).forEach(ilo => {
                const m = getIloEffectiveMode(effectiveFormat, iloModes, ilo);
                if (m === 'output') {
                    const enriched = { ...ilo, co: co.co, coDescription: co.description || '' };
                    outList.push(enriched);
                    oIlos.push(enriched);
                } else {
                    wIlos.push(ilo);
                }
            });
            if (wIlos.length > 0) {
                wCos.push({ ...co, ilos: wIlos });
            }
            if (oIlos.length > 0) {
                oCos.push({ ...co, ilos: oIlos });
            }
        });
        return { writtenOutcomeData: wCos, outputOutcomeData: oCos, outputIlos: outList };
    }, [outcomeData, effectiveFormat, iloModes]);

    // Linear page steps for Previous / Next: each Written ILO + ONE unified Performance / Output page
    const navSteps = useMemo(() => {
        const steps = [];
        (writtenOutcomeData || []).forEach(co => {
            (co.ilos || []).forEach(ilo => {
                steps.push({
                    id: `w|${co.co}|${ilo.id}`,
                    kind: 'written',
                    co: co.co,
                    ilo: ilo.id,
                    iloDbId: ilo.iloDbId,
                    label: `${co.co} · ${ilo.id}`
                });
            });
        });
        if (effectiveFormat !== 'written' && (outputIlos || []).length > 0) {
            steps.push({
                id: 'output_page',
                kind: 'output_page',
                co: null,
                ilo: null,
                iloDbId: null,
                label: effectiveFormat === 'mixed' ? 'Part II · Output & Rubric' : 'Performance / Output'
            });
        }
        return steps;
    }, [writtenOutcomeData, outputIlos, effectiveFormat]);

    const activeStep = useMemo(
        () => navSteps.find(s => s.id === activeStepId) || navSteps[0] || null,
        [navSteps, activeStepId]
    );

    const selectStep = useCallback((step) => {
        if (!step) return;
        setActiveStepId(step.id);
        if (step.co && step.ilo) {
            setSelectedIlo({ co: step.co, ilo: step.ilo });
        } else if (step.kind === 'output_page') {
            setActiveOutputJumpId('output_guide');
            setSelectedIlo({ co: 'Performance / Output', ilo: 'Output', isOutputPage: true });
        }
    }, [setSelectedIlo]);

    const scrollToOutputElement = useCallback((domId, navId) => {
        const el = document.getElementById(domId);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        setHighlightedOutputId(navId);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => setHighlightedOutputId(null), 1600);
    }, []);

    // Jump smoothly to Output Guide, Scoring Rubric, or a specific Output ILO section on the single unified rubric page
    const jumpToOutputSection = useCallback((target) => {
        const isGuide = !target || target === 'output_guide';
        const isRubric = target === 'output_rubric';
        const navId = isGuide ? 'output_guide' : (isRubric ? 'output_rubric' : `o|${target.co}|${target.id || target.ilo}`);
        const domId = isGuide ? 'output-guide-section' : (isRubric ? 'output-rubric-section' : `output-ilo-${target.co}-${target.id || target.ilo}`);
        setActiveOutputJumpId(navId);
        if (!isGuide && !isRubric && target.co && (target.id || target.ilo)) {
            setSelectedIlo({ co: target.co, ilo: target.id || target.ilo });
        }
        if (activeStep?.kind !== 'output_page') {
            pendingScrollTargetRef.current = { domId, navId };
            setActiveStepId('output_page');
        } else {
            scrollToOutputElement(domId, navId);
        }
    }, [activeStep?.kind, setSelectedIlo, scrollToOutputElement]);

    useEffect(() => {
        if (pendingScrollTargetRef.current && activeStep?.kind === 'output_page') {
            const { domId, navId } = pendingScrollTargetRef.current;
            pendingScrollTargetRef.current = null;
            requestAnimationFrame(() => scrollToOutputElement(domId, navId));
            return;
        }
        if (rightScrollRef.current) {
            rightScrollRef.current.scrollTop = 0;
        }
    }, [activeStep?.id, activeStep?.kind, scrollToOutputElement]);

    useEffect(() => () => {
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    }, []);

    // Keep activeStepId synced when format, split, or outcomeData changes
    useEffect(() => {
        if (navSteps.length === 0) return;
        if (activeStepId && navSteps.some(s => s.id === activeStepId)) return;
        if (selectedIlo?.co && selectedIlo?.ilo) {
            const matchedWritten = navSteps.find(s => s.kind === 'written' && s.co === selectedIlo.co && s.ilo === selectedIlo.ilo);
            if (matchedWritten) {
                setActiveStepId(matchedWritten.id);
                return;
            }
            const isOutTarget = outputIlos.some(i => i.co === selectedIlo.co && i.id === selectedIlo.ilo);
            if (isOutTarget && navSteps.some(s => s.id === 'output_page')) {
                setActiveStepId('output_page');
                setActiveOutputJumpId(`o|${selectedIlo.co}|${selectedIlo.ilo}`);
                return;
            }
        }
        const first = navSteps[0];
        setActiveStepId(first.id);
        if (first.co && first.ilo) {
            setSelectedIlo({ co: first.co, ilo: first.ilo });
        }
    }, [navSteps, activeStepId, selectedIlo, outputIlos, setSelectedIlo]);

    const lastHandledTargetTsRef = useRef(null);

    useEffect(() => {
        if (!targetScope) return;
        const targetKey = targetScope._ts || JSON.stringify({
            co: targetScope.co,
            ilo: targetScope.ilo,
            itemId: targetScope.itemId,
            cognitiveLevel: targetScope.cognitiveLevel,
            outputSection: targetScope.outputSection || ''
        });
        if (lastHandledTargetTsRef.current === targetKey) return;
        const outputSection = targetScope.outputSection || (
            targetScope.cognitiveLevel === 'Output Instructions'
                ? 'instructions'
                : (targetScope.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
        );
        if (outputSection === 'instructions' || outputSection === 'rubric') {
            lastHandledTargetTsRef.current = targetKey;
            jumpToOutputSection(outputSection === 'instructions' ? 'output_guide' : 'output_rubric');
            return;
        }
        let targetCo = targetScope.co;
        let targetIlo = targetScope.ilo;
        if ((!targetCo || !targetIlo) && targetScope.itemId && (questions || []).length > 0) {
            const match = questions.find(q => String(q.id) === String(targetScope.itemId));
            if (match) {
                targetCo = targetCo || match.co;
                targetIlo = targetIlo || match.ilo;
            }
        }
        if (targetCo && targetIlo && targetIlo !== '\u2014') {
            lastHandledTargetTsRef.current = targetKey;
            const matchedWritten = navSteps.find(s => s.kind === 'written' && s.co === targetCo && s.ilo === targetIlo);
            if (matchedWritten) {
                setActiveStepId(matchedWritten.id);
                setSelectedIlo({ co: targetCo, ilo: targetIlo });
            } else {
                const matchedOut = outputIlos.find(i => i.co === targetCo && i.id === targetIlo);
                if (matchedOut) {
                    jumpToOutputSection(matchedOut);
                }
            }
        }
    }, [targetScope, questions, navSteps, outputIlos, setSelectedIlo, jumpToOutputSection]);

    const [showUpload, setShowUpload] = useState(false);
    const [replaceTarget, setReplaceTarget] = useState(null);
    const [previewFile, setPreviewFile] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [modalNotice, setModalNotice] = useState(null);
    const [alignmentByIlo, setAlignmentByIlo] = useState({});
    const [alignmentOpenByIlo, setAlignmentOpenByIlo] = useState({});
    const [fileAlignmentById, setFileAlignmentById] = useState({});
    const [fileAlignmentOpenById, setFileAlignmentOpenById] = useState({});
    const [undoToast, setUndoToast] = useState(null);

    const triggerUndoToast = useCallback((message, onUndo) => {
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        setUndoToast({ message, onUndo });
        undoTimerRef.current = setTimeout(() => {
            setUndoToast(null);
        }, 6500);
    }, []);

    useEffect(() => () => {
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    }, []);

    useEffect(() => {
        if (scopeId) {
            fetchAttachments(scopeId, examType).then(data => {
                const list = data || [];
                setAttachments(list);
                setAttsLoaded(true);
                onAttachmentsChange(list);
            }).catch(console.error);
        }
    }, [scopeId, examType]);

    // Load persisted alignment results from DB so they survive page reload and are visible to reviewers
    useEffect(() => {
        if (!scopeId || !outcomeData || outcomeData.length === 0) return;
        let cancelled = false;
        fetchAlignmentResults(scopeId, examType).then(saved => {
            if (cancelled || !saved) return;
            const idToKey = {};
            outcomeData.forEach(co => {
                (co.ilos || []).forEach(ilo => {
                    if (ilo.iloDbId) idToKey[ilo.iloDbId] = `${co.co}|${ilo.id}`;
                });
            });
            const nextIloMap = {};
            Object.entries(saved.ilo || {}).forEach(([iloDbId, entry]) => {
                const key = idToKey[Number(iloDbId)];
                if (key && entry?.result) {
                    nextIloMap[key] = {
                        loading: false,
                        result: entry.result,
                        contentHash: entry.contentHash || entry.result.contentHash || '',
                        error: ''
                    };
                }
            });
            const nextFileMap = {};
            Object.entries(saved.files || {}).forEach(([attId, entry]) => {
                if (entry?.result) {
                    nextFileMap[Number(attId)] = {
                        loading: false,
                        result: entry.result,
                        contentHash: entry.contentHash || entry.result.contentHash || '',
                        error: ''
                    };
                }
            });
            setAlignmentByIlo(nextIloMap);
            setFileAlignmentById(nextFileMap);
        }).catch(console.error);
        return () => { cancelled = true; };
    }, [scopeId, examType, outcomeData]);

    const activeWrittenCo = activeStep?.kind === 'written' ? activeStep.co : selectedIlo?.co;
    const activeWrittenIloId = activeStep?.kind === 'written' ? activeStep.ilo : selectedIlo?.ilo;
    const activeCoData = writtenOutcomeData?.find(c => c.co === activeWrittenCo) || writtenOutcomeData?.[0] || null;
    const activeIloData = activeCoData?.ilos?.find(i => i.id === activeWrittenIloId) || activeCoData?.ilos?.[0] || null;

    const getCognitiveLevelsForIlo = (iloObjOrLabel) => getAllowedCognitiveLevels(iloObjOrLabel);

    const activeOutputIloDbIdSet = useMemo(
        () => new Set((outputIlos || []).map(i => Number(i.iloDbId)).filter(Boolean)),
        [outputIlos]
    );
    const activeOutputCoIloSet = useMemo(
        () => new Set((outputIlos || []).map(i => `${i.co}|${i.id}`)),
        [outputIlos]
    );
    const isItemInActiveOutputIlos = useCallback((q) => {
        if (q.iloId && activeOutputIloDbIdSet.has(Number(q.iloId))) return true;
        if (q.co && q.ilo && activeOutputCoIloSet.has(`${q.co}|${q.ilo}`)) return true;
        return false;
    }, [activeOutputIloDbIdSet, activeOutputCoIloSet]);

    const writtenQuestions = useMemo(
        () => (questions || []).filter(q => (q.modeBucket || 'written') !== 'output' && q.itemType !== 'output_criterion'),
        [questions]
    );
    const outputCriteriaItems = useMemo(
        () => (questions || []).filter(q => (q.modeBucket === 'output' || q.itemType === 'output_criterion') && isItemInActiveOutputIlos(q)),
        [questions, isItemInActiveOutputIlos]
    );

    // Compute Tier 1 local checks (Scoring, Bloom, Completeness) + content hash for EVERY written ILO synchronously
    const { localChecksByIloKey, contentHashByIloKey } = useMemo(() => {
        const map = {};
        const hashes = {};
        (writtenOutcomeData || []).forEach(co => {
            (co.ilos || []).forEach(ilo => {
                const key = `${co.co}|${ilo.id}`;
                const bItems = writtenQuestions.filter(q =>
                    q.source === 'builder' &&
                    ((q.co === co.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
                );
                const fRows = writtenQuestions.filter(q =>
                    q.source !== 'builder' &&
                    ((q.co === co.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
                );
                const referencedTaskAttIds = new Set();
                bItems.forEach(b => {
                    if (b.details?.instructionAttachmentId) referencedTaskAttIds.add(Number(b.details.instructionAttachmentId));
                    if (b.details?.rubricAttachmentId) referencedTaskAttIds.add(Number(b.details.rubricAttachmentId));
                });
                const iloAtts = attachments.filter(a =>
                    (a.modeBucket || 'written') !== 'output' &&
                    Number(a.iloId) === Number(ilo.iloDbId) &&
                    (!a.role || a.role === 'assessment' || referencedTaskAttIds.has(Number(a.id)))
                );
                map[key] = computeLocalIloChecks({
                    iloData: ilo,
                    allowedLevels: getAllowedCognitiveLevels(ilo),
                    builderItems: bItems,
                    fileRows: fRows,
                    attachments: iloAtts
                });
                hashes[key] = computeIloContentHash({
                    iloData: ilo,
                    builderItems: bItems,
                    fileRows: fRows,
                    attachments: iloAtts
                });
            });
        });
        return { localChecksByIloKey: map, contentHashByIloKey: hashes };
    }, [writtenOutcomeData, writtenQuestions, attachments]);

    const addPointRow = (attachmentId) => {
        if (readOnly || !activeCoData || !activeIloData) return;
        const coName = activeCoData.co;
        const iloName = activeIloData.id;
        const iloTarget = Number(activeIloData.items) || 0;
        const defaultLevel = getCognitiveLevelsForIlo(activeIloData)[0] || '';
        setQuestions(prev => {
            const allocated = prev
                .filter(q => (q.modeBucket || 'written') !== 'output' && ((q.co === coName && q.ilo === iloName) || (activeIloData.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId))))
                .reduce((s, q) => s + (Number(q.points) || 0), 0);
            const unallocated = Math.max(0, iloTarget - allocated);
            return [...prev, {
                id: uid(),
                co: coName,
                ilo: iloName,
                iloId: activeIloData.iloDbId,
                source: 'file',
                modeBucket: 'written',
                instruction: '',
                points: unallocated > 0 ? String(unallocated) : '',
                cognitiveLevel: defaultLevel,
                span: 1,
                attachmentId
            }];
        });
    };

    const runFileAlignmentCheck = async (att, coObj, iloObj) => {
        if (!att?.id || !coObj || !iloObj) return;
        const fHash = computeFileContentHash({ iloData: iloObj, att });
        setFileAlignmentOpenById(prev => ({ ...prev, [att.id]: true }));
        setFileAlignmentById(prev => ({ ...prev, [att.id]: { loading: true, result: prev[att.id]?.result || null, contentHash: fHash, error: '' } }));
        try {
            const res = await checkAssessmentAlignment({
                pcOfferingId: scopeId,
                courseCode,
                courseName,
                examPeriod: examType,
                co: coObj.co,
                coDescription: coObj.description || '',
                ilo: iloObj.id,
                iloId: iloObj.iloDbId,
                iloDescription: iloObj.description || '',
                topics: normalizeTopics(coObj.topics),
                allowedCognitiveLevels: getCognitiveLevelsForIlo(iloObj),
                targetPoints: Number(iloObj.items) || 0,
                items: [],
                attachmentIds: [att.id],
                fileOnly: true,
                contentHash: fHash
            });
            setFileAlignmentById(prev => ({ ...prev, [att.id]: { loading: false, result: res, contentHash: fHash, error: '' } }));
        } catch (err) {
            setFileAlignmentById(prev => ({ ...prev, [att.id]: { loading: false, result: null, contentHash: '', error: err.message || 'File check failed' } }));
        }
    };

    const handleUpload = async (file) => {
        if (!file || !activeIloData) return;
        if (!activeIloData.iloDbId) {
            setModalNotice({
                title: "Cannot Upload",
                message: "Please select an Intended Learning Outcome (ILO) first and try again."
            });
            return;
        }
        setLoading(true);
        try {
            const att = await uploadAttachment(scopeId, examType, activeIloData.iloDbId, file, 'assessment');
            const knownIds = new Set(attachments.filter(a => !a.role || a.role === 'assessment').map(a => Number(a.id)));
            const nextAtts = [...attachments, att];
            setAttachments(nextAtts);
            onAttachmentsChange(nextAtts);

            const isOrphan = q => q.source !== 'builder' && Number(q.iloId) === Number(activeIloData.iloDbId) && !knownIds.has(Number(q.attachmentId));
            const hasOrphans = (questions || []).some(isOrphan);

            const coName = activeCoData.co;
            const iloName = activeIloData.id;
            const iloTarget = Number(activeIloData.items) || 0;
            const defaultLevel = getCognitiveLevelsForIlo(activeIloData)[0] || '';

            const isWrittenItem = (q) => (q.modeBucket || 'written') !== 'output' && q.itemType !== 'output_criterion';

            if (hasOrphans) {
                setQuestions(prev => {
                    let currentAllocated = prev
                        .filter(q => isWrittenItem(q) && !isOrphan(q) && ((q.co === coName && q.ilo === iloName) || (activeIloData.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId))))
                        .reduce((s, q) => s + (Number(q.points) || 0), 0);

                    let didAllocate = false;
                    const updated = prev.map(q => {
                        if (!isOrphan(q)) return q;
                        let pts = q.points;
                        if (!pts || Number(pts) === 0) {
                            const unallocated = Math.max(0, iloTarget - currentAllocated);
                            if (unallocated > 0 && !didAllocate) {
                                pts = String(unallocated);
                                currentAllocated += unallocated;
                                didAllocate = true;
                            }
                        } else {
                            currentAllocated += Number(pts);
                        }
                        return {
                            ...q,
                            modeBucket: 'written',
                            attachmentId: att.id,
                            points: pts || q.points || '',
                            co: q.co || coName,
                            ilo: q.ilo || iloName
                        };
                    });

                    const totalNow = updated
                        .filter(q => isWrittenItem(q) && ((q.co === coName && q.ilo === iloName) || (activeIloData.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId))))
                        .reduce((s, q) => s + (Number(q.points) || 0), 0);

                    if (totalNow < iloTarget) {
                        const rem = iloTarget - totalNow;
                        return [...updated, {
                            id: uid(),
                            co: coName,
                            ilo: iloName,
                            iloId: activeIloData.iloDbId,
                            modeBucket: 'written',
                            source: 'file',
                            instruction: '',
                            points: String(rem),
                            cognitiveLevel: defaultLevel,
                            span: 1,
                            attachmentId: att.id
                        }];
                    }
                    return updated;
                });
            } else {
                setQuestions(prev => {
                    const allocated = prev
                        .filter(q => isWrittenItem(q) && ((q.co === coName && q.ilo === iloName) || (activeIloData.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId))))
                        .reduce((s, q) => s + (Number(q.points) || 0), 0);
                    const unallocated = Math.max(0, iloTarget - allocated);
                    return [...prev, {
                        id: uid(),
                        co: coName,
                        ilo: iloName,
                        iloId: activeIloData.iloDbId,
                        modeBucket: 'written',
                        source: 'file',
                        instruction: '',
                        points: unallocated > 0 ? String(unallocated) : '',
                        cognitiveLevel: defaultLevel,
                        span: 1,
                        attachmentId: att.id
                    }];
                });
            }
            setShowUpload(false);
            runFileAlignmentCheck(att, activeCoData, activeIloData);
        } catch (err) {
            setModalNotice({
                title: "Upload Failed",
                message: err.message || 'Failed to upload attachment. Please try again.'
            });
        } finally {
            setLoading(false);
        }
    };

    const handleReplace = async (file) => {
        if (!file || !replaceTarget || readOnly) return;
        setLoading(true);
        try {
            const updated = await replaceAttachment(scopeId, examType, replaceTarget.id, file);
            setAttachments(prev => {
                const next = prev.map(a => Number(a.id) === Number(updated.id) ? updated : a);
                onAttachmentsChange(next);
                return next;
            });
            setReplaceTarget(null);
            runFileAlignmentCheck(updated, activeCoData, activeIloData);
        } catch (err) {
            setModalNotice({
                title: "Replace Failed",
                message: err.message || 'Failed to replace attachment. Please try again.'
            });
        } finally {
            setLoading(false);
        }
    };

    const handleDeleteAttachment = (att) => {
        if (readOnly) return;
        setDeleteTarget(att);
    };

    const executeDeleteAttachment = async () => {
        const att = deleteTarget;
        if (!att) return;
        setDeleteTarget(null);
        const prevAttachments = attachments;
        const prevQuestions = questions;
        const prevFileAlign = fileAlignmentById;
        const nextAttachments = prevAttachments.filter(a => a.id !== att.id);
        // Strip deleted attachment & linked file rows synchronously BEFORE server DELETE
        // so any pending debounced autosave never sends a stale attachmentId (400).
        setAttachments(nextAttachments);
        onAttachmentsChange(nextAttachments);
        setQuestions(prev => prev.filter(q => Number(q.attachmentId) !== Number(att.id)));
        setFileAlignmentById(prev => {
            const copy = { ...prev };
            delete copy[att.id];
            return copy;
        });
        try {
            await deleteAttachment(scopeId, examType, att.id);
        } catch {
            setAttachments(prevAttachments);
            onAttachmentsChange(prevAttachments);
            setQuestions(prevQuestions);
            setFileAlignmentById(prevFileAlign);
            setModalNotice({
                title: "Delete Failed",
                message: "Could not delete the attachment. Please try again."
            });
        }
    };

    const updatePointRow = (rowId, field, value) => {
        if (readOnly) return;
        setQuestions(prev => prev.map(q => {
            if (q.id !== rowId) return q;
            const updated = { ...q, [field]: value };
            if (field === 'instruction') updated.question = value;
            return updated;
        }));
    };

    const deletePointRow = (rowId, label = 'item') => {
        if (readOnly) return;
        const targetIndex = (questions || []).findIndex(q => q.id === rowId);
        if (targetIndex === -1) return;
        const removedItem = questions[targetIndex];
        const unlinkedIds = (questions || [])
            .filter(q => q.id !== rowId && String(q.details?.rubricRef || '') === String(rowId))
            .map(q => q.id);
        setQuestions(prev => prev
            .filter(q => q.id !== rowId)
            .map(q => (
                String(q.details?.rubricRef || '') === String(rowId)
                    ? { ...q, details: { ...(q.details || {}), rubricRef: null } }
                    : q
            )));
        triggerUndoToast(`Deleted ${label}`, () => {
            setQuestions(prev => {
                if (prev.some(q => q.id === removedItem.id)) return prev;
                const copy = prev.map(q => (
                    unlinkedIds.includes(q.id)
                        ? { ...q, details: { ...(q.details || {}), rubricRef: String(removedItem.id) } }
                        : q
                ));
                copy.splice(Math.min(targetIndex, copy.length), 0, removedItem);
                return copy;
            });
        });
    };

    const writtenRequired = (writtenOutcomeData || []).reduce((s, co) => s + (co.ilos || []).reduce((is, ilo) => is + (ilo.items || 0), 0), 0);
    const writtenCurrent = Object.values(localChecksByIloKey).reduce((s, c) => s + c.allocated, 0);
    const outputRequired = (outputIlos || []).reduce((s, ilo) => s + (Number(ilo.items) || 0), 0);
    const outputCurrent = outputCriteriaItems.reduce((s, q) => s + (Number(q.points) || 0), 0);

    const totalRequired = writtenRequired + outputRequired;
    const totalCurrent = writtenCurrent + outputCurrent;
    const isOverflow = totalCurrent > totalRequired;

    const attachmentsById = useMemo(() => {
        const map = {};
        (attachments || []).forEach(a => { map[Number(a.id)] = a; });
        return map;
    }, [attachments]);

    const outputValidation = useMemo(() => {
        if (effectiveFormat === 'written' || (outputIlos || []).length === 0) return null;
        return validateOutputAssessment({
            outputSpec,
            criteria: outputCriteriaItems,
            outputIlos,
            attachmentsById
        });
    }, [effectiveFormat, outputSpec, outputCriteriaItems, outputIlos, attachmentsById]);

    const outputContentHashByIloKey = useMemo(() => {
        const hashes = {};
        if (effectiveFormat === 'written' || (outputIlos || []).length === 0) return hashes;
        const specSig = [
            (outputSpec?.title || '').trim(),
            (outputSpec?.instructions || '').trim(),
            outputSpec?.instructionAttachmentId || '',
            outputSpec?.rubricAttachmentId || ''
        ].join('|');
        const outAtts = [
            outputSpec?.instructionAttachmentId ? attachmentsById[Number(outputSpec.instructionAttachmentId)] : null,
            outputSpec?.rubricAttachmentId ? attachmentsById[Number(outputSpec.rubricAttachmentId)] : null
        ].filter(Boolean);
        (outputIlos || []).forEach(ilo => {
            const key = `${ilo.co}|${ilo.id}`;
            const scopedCriteria = outputCriteriaItems.filter(c =>
                (ilo.iloDbId && Number(c.iloId) === Number(ilo.iloDbId)) ||
                (c.co === ilo.co && c.ilo === ilo.id)
            );
            hashes[key] = `${computeIloContentHash({
                iloData: ilo,
                builderItems: scopedCriteria,
                fileRows: [],
                attachments: outAtts
            })}|${specSig}`;
        });
        return hashes;
    }, [effectiveFormat, outputIlos, outputCriteriaItems, outputSpec, attachmentsById]);

    const activeBuilderItems = writtenQuestions.filter(q =>
        q.source === 'builder' &&
        ((q.co === activeCoData?.co && q.ilo === activeIloData?.id) ||
            (activeIloData?.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId)))
    );
    const activeReferencedTaskAttIds = new Set();
    activeBuilderItems.forEach(b => {
        if (b.details?.instructionAttachmentId) activeReferencedTaskAttIds.add(Number(b.details.instructionAttachmentId));
        if (b.details?.rubricAttachmentId) activeReferencedTaskAttIds.add(Number(b.details.rubricAttachmentId));
    });
    const activeAllAttachments = attachments.filter(a =>
        (a.modeBucket || 'written') !== 'output' &&
        Number(a.iloId) === Number(activeIloData?.iloDbId) &&
        (!a.role || a.role === 'assessment' || activeReferencedTaskAttIds.has(Number(a.id)))
    );
    const activeAttachments = activeAllAttachments.filter(a => !a.role || a.role === 'assessment');
    const activeFileRows = writtenQuestions.filter(q =>
        q.source !== 'builder' &&
        ((q.co === activeCoData?.co && q.ilo === activeIloData?.id) ||
            (activeIloData?.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId)))
    );
    const activeAllIloItems = [...activeBuilderItems, ...activeFileRows];
    const activeIloKey = `${activeCoData?.co || ''}|${activeIloData?.id || ''}`;
    const activeLocal = localChecksByIloKey[activeIloKey] || {
        allocated: 0,
        target: activeIloData?.items || 0,
        builderPts: 0,
        filePts: 0,
        remaining: activeIloData?.items || 0,
        overBy: 0,
        scoring: { status: 'aligned', note: '' },
        bloom: { status: 'aligned', note: '' },
        completeness: { complete: false, issueCount: 0, issues: [], itemIssuesById: {}, fileIssuesById: {} }
    };

    const docAttachmentIdSet = new Set(attachments.filter(a => (a.modeBucket || 'written') !== 'output' && (!a.role || a.role === 'assessment')).map(a => Number(a.id)));
    const orphanRowCount = !attsLoaded ? 0 : writtenQuestions.filter(q => q.source !== 'builder' && Number(q.iloId) === Number(activeIloData?.iloDbId) && !docAttachmentIdSet.has(Number(q.attachmentId))).length;
    const activeRequired = activeIloData?.items || 0;
    const topicsList = normalizeTopics(activeCoData?.topics);

    const activeIloContentHash = useMemo(() => computeIloContentHash({
        iloData: activeIloData,
        builderItems: activeBuilderItems,
        fileRows: activeFileRows,
        attachments: activeAllAttachments
    }), [activeIloData, activeBuilderItems, activeFileRows, activeAllAttachments]);

    const activeAlignmentState = alignmentByIlo[activeIloKey] || null;
    const isAlignmentOutdated = Boolean(
        activeAlignmentState?.result &&
        activeAlignmentState.contentHash &&
        activeAlignmentState.contentHash !== activeIloContentHash
    );
    const isAlignmentPanelOpen = Boolean(alignmentOpenByIlo[activeIloKey]);

    const handleAddBuilderItems = (newItems) => {
        if (readOnly || !Array.isArray(newItems) || newItems.length === 0) return;
        setQuestions(prev => [...prev, ...newItems]);
    };

    const handleReplaceOutputCriteria = (nextCriteria) => {
        if (readOnly) return;
        setQuestions(prev => [
            ...prev.filter(q => {
                const isOut = q.modeBucket === 'output' || q.itemType === 'output_criterion';
                if (!isOut) return true;
                // Keep parked output criteria belonging to outcomes currently assigned to Written
                return !isItemInActiveOutputIlos(q);
            }),
            ...nextCriteria
        ]);
    };

    const handleUpdateOutputCriterion = (critId, patch) => {
        if (readOnly) return;
        setQuestions(prev => prev.map(q => (q.id === critId ? { ...q, ...patch } : q)));
    };

    const runOutputFileAlignmentCheck = async (att) => {
        if (!att?.id) return;
        const coveredCos = [...new Set((outputIlos || []).map(i => i.co).filter(Boolean))];
        const coSummary = (outcomeData || [])
            .filter(c => coveredCos.includes(c.co))
            .map(c => `${c.co}: ${c.description || ''}`)
            .join(' | ');
        const iloSummary = (outputIlos || [])
            .map(i => `${i.co} ${i.id}: ${i.description || ''}`)
            .join('; ');
        const allTopics = (outcomeData || [])
            .filter(c => coveredCos.includes(c.co))
            .flatMap(c => normalizeTopics(c.topics));
        const allowedSet = new Set();
        (outputIlos || []).forEach(i => getCognitiveLevelsForIlo(i).forEach(lvl => allowedSet.add(lvl)));
        const syntheticCo = {
            co: coveredCos.join(' & ') || 'CO3 & CO4',
            description: coSummary,
            topics: allTopics
        };
        const syntheticIlo = {
            id: (outputIlos || []).map(i => `${i.co} ${i.id}`).join(', ') || 'Output ILOs',
            iloDbId: outputIlos?.[0]?.iloDbId || null,
            description: iloSummary,
            allowedCognitiveLevels: [...allowedSet],
            items: (outputIlos || []).reduce((s, i) => s + (Number(i.items) || 0), 0)
        };
        await runFileAlignmentCheck(att, syntheticCo, syntheticIlo);
    };

    const handleUploadOutputFile = async (file, role) => {
        if (readOnly || !file) return null;
        if (!canPreviewFile(file.name)) {
            setModalNotice({
                title: 'Unsupported File Format',
                message: 'Please select a supported file (.pdf, .docx, .xlsx, .csv, image, or text).'
            });
            return null;
        }
        try {
            const att = await uploadAttachment(scopeId, examType, null, file, role, 'output');
            setAttachments(prev => {
                const next = [...prev, att];
                onAttachmentsChange(next);
                return next;
            });
            runOutputFileAlignmentCheck(att);
            return att;
        } catch (err) {
            setModalNotice({
                title: 'Upload Failed',
                message: err.message || 'Could not attach the file. Please try again.'
            });
            return null;
        }
    };

    const handleRemoveOutputFile = async (attId) => {
        if (readOnly || !attId) return;
        try {
            await deleteAttachment(scopeId, examType, attId);
            setAttachments(prev => {
                const next = prev.filter(a => Number(a.id) !== Number(attId));
                onAttachmentsChange(next);
                return next;
            });
        } catch {
            // ignore
        }
    };

    const handleReorderItem = (itemId, delta) => {
        if (readOnly || !delta) return;
        setQuestions(prev => {
            const idx = prev.findIndex(q => q.id === itemId);
            if (idx === -1) return prev;
            const target = prev[idx];
            const sameScopeIndices = [];
            prev.forEach((q, i) => {
                if (
                    q.source === 'builder' &&
                    (q.modeBucket || 'written') === (target.modeBucket || 'written') &&
                    q.co === target.co &&
                    q.ilo === target.ilo
                ) {
                    sameScopeIndices.push(i);
                }
            });
            const posInScope = sameScopeIndices.indexOf(idx);
            const swapPosInScope = posInScope + delta;
            if (posInScope === -1 || swapPosInScope < 0 || swapPosInScope >= sameScopeIndices.length) return prev;
            const swapIdx = sameScopeIndices[swapPosInScope];
            const next = [...prev];
            [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
            return next;
        });
    };

    const handleDuplicateItem = (itemId) => {
        if (readOnly) return;
        setQuestions(prev => {
            const idx = prev.findIndex(q => q.id === itemId);
            if (idx === -1) return prev;
            const original = prev[idx];
            const cloned = JSON.parse(JSON.stringify(original));
            cloned.id = uid();
            if (cloned.details?.isAiSuggested) delete cloned.details.isAiSuggested;
            const next = [...prev];
            next.splice(idx + 1, 0, cloned);
            return next;
        });
    };

    const handleUploadTaskFile = async (file, role) => {
        if (readOnly || !file || !activeIloData?.iloDbId) return null;
        if (!canPreviewFile(file.name)) {
            setModalNotice({
                title: 'Unsupported File Format',
                message: 'Please select a supported file (.pdf, .docx, .xlsx, .csv, image, or text).'
            });
            return null;
        }
        try {
            const att = await uploadAttachment(scopeId, examType, activeIloData.iloDbId, file, role);
            setAttachments(prev => {
                const next = [...prev, att];
                onAttachmentsChange(next);
                return next;
            });
            runFileAlignmentCheck(att, activeCoData, activeIloData);
            return att;
        } catch (err) {
            setModalNotice({
                title: 'Upload Failed',
                message: err.message || 'Could not attach the file. Please try again.'
            });
            return null;
        }
    };

    const handleRemoveTaskFile = async (attId) => {
        if (readOnly || !attId) return;
        // Only delete from backend if no other builder item still references this attachment
        const stillReferencedCount = (questions || []).filter(q =>
            q.source === 'builder' && (
                Number(q.details?.instructionAttachmentId) === Number(attId) ||
                Number(q.details?.rubricAttachmentId) === Number(attId)
            )
        ).length;
        if (stillReferencedCount > 1) return;
        try {
            await deleteAttachment(scopeId, examType, attId);
            setAttachments(prev => {
                const next = prev.filter(a => Number(a.id) !== Number(attId));
                onAttachmentsChange(next);
                return next;
            });
        } catch {
            // Silently ignore if already deleted; UI reference is already cleared
        }
    };

    // All configured rubrics across the entire TOS (for independent copy into any open-ended item)
    const tosRubricSources = useMemo(() => {
        const out = [];
        (writtenOutcomeData || []).forEach(co => {
            (co.ilos || []).forEach(ilo => {
                const iloTasks = writtenQuestions.filter(q =>
                    q.source === 'builder' &&
                    isOpenEndedItemType(q.itemType) &&
                    ((q.co === co.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
                );
                iloTasks.forEach((task, ti) => {
                    const d = task.details || {};
                    if (d.rubricRef) return;
                    const sm = d.scoringMethod || 'analytic';
                    const valid =
                        (sm === 'analytic' && Array.isArray(d.criteria) && d.criteria.length > 0) ||
                        (sm === 'holistic' && Array.isArray(d.holisticLevels) && d.holisticLevels.length > 0) ||
                        (sm === 'rubric_file' && Boolean(d.rubricAttachmentId));
                    if (!valid) return;
                    out.push({
                        id: task.id,
                        co: co.co,
                        ilo: ilo.id,
                        taskNum: ti + 1,
                        title: (d.title || '').trim(),
                        points: Number(task.points) || 0,
                        scoringMethod: sm,
                        details: d,
                        isSameIlo: co.co === activeCoData?.co && ilo.id === activeIloData?.id
                    });
                });
            });
        });
        return out.sort((a, b) => (b.isSameIlo ? 1 : 0) - (a.isSameIlo ? 1 : 0));
    }, [writtenOutcomeData, writtenQuestions, activeCoData?.co, activeIloData?.id]);

    const handleRunAlignmentCheck = async (forceRefresh = false) => {
        if (!activeCoData || !activeIloData) return;
        const key = activeIloKey;
        const hashAtRun = activeIloContentHash;
        setAlignmentOpenByIlo(prev => ({ ...prev, [key]: true }));
        setAlignmentByIlo(prev => ({
            ...prev,
            [key]: { loading: true, result: prev[key]?.result || null, contentHash: hashAtRun, error: '' }
        }));
        try {
            const res = await checkAssessmentAlignment({
                pcOfferingId: scopeId,
                courseCode,
                courseName,
                examPeriod: examType,
                co: activeCoData.co,
                coDescription: activeCoData.description || '',
                ilo: activeIloData.id,
                iloId: activeIloData.iloDbId,
                iloDescription: activeIloData.description || '',
                topics: topicsList,
                allowedCognitiveLevels: getCognitiveLevelsForIlo(activeIloData),
                targetPoints: activeRequired,
                items: activeAllIloItems.map(q => ({
                    source: q.source || 'file',
                    itemType: q.itemType || null,
                    attachmentId: q.attachmentId || null,
                    instruction: q.instruction || q.question || '',
                    points: Number(q.points) || 0,
                    cognitiveLevel: q.cognitiveLevel || '',
                    details: q.details || {}
                })),
                attachmentIds: activeAllAttachments.map(a => a.id),
                contentHash: hashAtRun,
                forceRefresh
            });
            setAlignmentByIlo(prev => ({
                ...prev,
                [key]: { loading: false, result: res, contentHash: hashAtRun, error: '' }
            }));
            // Sync any individual file checks that ran as part of the aggregate check
            if (res?.fileResults && typeof res.fileResults === 'object') {
                setFileAlignmentById(prev => {
                    const next = { ...prev };
                    Object.entries(res.fileResults).forEach(([attId, fRes]) => {
                        const attObj = activeAllAttachments.find(a => Number(a.id) === Number(attId));
                        next[Number(attId)] = {
                            loading: false,
                            result: fRes,
                            contentHash: fRes.contentHash || (attObj ? computeFileContentHash({ iloData: activeIloData, att: attObj }) : ''),
                            error: ''
                        };
                    });
                    return next;
                });
            }
        } catch (err) {
            setAlignmentByIlo(prev => ({
                ...prev,
                [key]: { loading: false, result: null, contentHash: '', error: err.message || 'Alignment check failed' }
            }));
        }
    };

    const handleHeaderAlignmentClick = () => {
        if (isAlignmentOutdated) {
            handleRunAlignmentCheck(true);
        } else if (activeAlignmentState?.result || activeAlignmentState?.error) {
            setAlignmentOpenByIlo(prev => ({ ...prev, [activeIloKey]: !prev[activeIloKey] }));
        } else {
            handleRunAlignmentCheck(false);
        }
    };

    const handleRunOutputIloAlignment = async (iloObj, forceRefresh = false) => {
        if (!iloObj) return;
        const key = `${iloObj.co}|${iloObj.id}`;
        const coObj = (outcomeData || []).find(c => c.co === iloObj.co);
        const scopedCriteria = outputCriteriaItems.filter(c =>
            (iloObj.iloDbId && Number(c.iloId) === Number(iloObj.iloDbId)) ||
            (c.co === iloObj.co && c.ilo === iloObj.id)
        );
        const outputAttIds = [
            outputSpec?.instructionAttachmentId,
            outputSpec?.rubricAttachmentId
        ].filter(Boolean).map(Number);
        const hashAtRun = outputContentHashByIloKey[key] || '';
        setAlignmentOpenByIlo(prev => ({ ...prev, [key]: true }));
        setAlignmentByIlo(prev => ({
            ...prev,
            [key]: { loading: true, result: prev[key]?.result || null, contentHash: hashAtRun, error: '' }
        }));
        try {
            const res = await checkAssessmentAlignment({
                pcOfferingId: scopeId,
                courseCode,
                courseName,
                examPeriod: examType,
                co: iloObj.co,
                coDescription: coObj?.description || iloObj.coDescription || '',
                ilo: iloObj.id,
                iloId: iloObj.iloDbId,
                iloDescription: iloObj.description || '',
                topics: normalizeTopics(coObj?.topics),
                allowedCognitiveLevels: getCognitiveLevelsForIlo(iloObj),
                targetPoints: Number(iloObj.items) || 0,
                items: scopedCriteria.map(q => ({
                    source: 'builder',
                    itemType: q.itemType || 'output_criterion',
                    instruction: q.instruction || q.details?.name || '',
                    points: Number(q.points) || 0,
                    cognitiveLevel: q.cognitiveLevel || '',
                    details: q.details || {}
                })),
                attachmentIds: outputAttIds,
                outputSpec: {
                    title: outputSpec?.title || '',
                    instructions: outputSpec?.instructions || ''
                },
                contentHash: hashAtRun,
                forceRefresh
            });
            setAlignmentByIlo(prev => ({
                ...prev,
                [key]: { loading: false, result: res, contentHash: hashAtRun, error: '' }
            }));
        } catch (err) {
            setAlignmentByIlo(prev => ({
                ...prev,
                [key]: { loading: false, result: null, contentHash: '', error: err.message || 'Alignment check failed' }
            }));
        }
    };

    const sidebarNavOrder = useMemo(() => {
        const list = [];
        (writtenOutcomeData || []).forEach(co => {
            (co.ilos || []).forEach(ilo => {
                list.push({ id: `w|${co.co}|${ilo.id}`, kind: 'written', co: co.co, ilo: ilo.id, iloDbId: ilo.iloDbId });
            });
        });
        if (effectiveFormat !== 'written' && (outputIlos || []).length > 0) {
            list.push({ id: 'output_guide', kind: 'output_guide' });
            (outputOutcomeData || []).forEach(co => {
                (co.ilos || []).forEach(ilo => {
                    list.push({ id: `o|${co.co}|${ilo.id}`, kind: 'output_ilo', co: co.co, ilo: ilo.id, iloDbId: ilo.iloDbId });
                });
            });
        }
        return list;
    }, [writtenOutcomeData, outputOutcomeData, outputIlos, effectiveFormat]);

    const handleStepKeyDown = (e, stepId) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const curIdx = sidebarNavOrder.findIndex(x => x.id === stepId);
        if (curIdx === -1) return;
        const targetIdx = e.key === 'ArrowDown' ? Math.min(sidebarNavOrder.length - 1, curIdx + 1) : Math.max(0, curIdx - 1);
        const target = sidebarNavOrder[targetIdx];
        if (target) {
            if (target.kind === 'written') {
                selectStep(target);
            } else if (target.kind === 'output_guide') {
                jumpToOutputSection('output_guide');
            } else {
                jumpToOutputSection(target);
            }
            itemRefs.current[target.id]?.focus();
        }
    };

    const curStepIdx = navSteps.findIndex(x => x.id === activeStep?.id);
    const prevStep = curStepIdx > 0 ? navSteps[curStepIdx - 1] : null;
    const isLastStep = curStepIdx !== -1 && curStepIdx === navSteps.length - 1;
    const nextStep = !isLastStep && curStepIdx !== -1 ? navSteps[curStepIdx + 1] : null;

    const handlePrevClick = () => {
        if (prevStep) selectStep(prevStep);
    };

    const handleNextClick = () => {
        if (isLastStep) {
            setSearchParams(prev => {
                const next = new URLSearchParams(prev);
                next.set('section', 'TOS Summary');
                return next;
            });
        } else if (nextStep) {
            selectStep(nextStep);
        }
    };

    const isCurrentStepComplete = activeStep?.kind === 'output_page'
        ? Boolean(outputValidation?.valid)
        : Boolean(activeLocal.completeness.complete);

    const budgetPct = activeRequired > 0 ? Math.min(100, (activeLocal.allocated / activeRequired) * 100) : 0;
    const builtPct = activeRequired > 0 ? Math.min(100, (activeLocal.builderPts / activeRequired) * 100) : 0;
    const filesPct = activeRequired > 0 ? Math.min(100 - builtPct, (activeLocal.filePts / activeRequired) * 100) : 0;

    const writtenIloCount = useMemo(
        () => (writtenOutcomeData || []).reduce((s, c) => s + (c.ilos?.length || 0), 0),
        [writtenOutcomeData]
    );
    const outputIloCount = (outputIlos || []).length;

    const formatSummaryLabel = effectiveFormat === 'output'
        ? 'Performance / Output'
        : effectiveFormat === 'mixed'
            ? 'Mixed (Written + Output)'
            : 'Written Exam';

    const renderFinalsTopBar = () => {
        if (examType !== 'Finals') return null;

        return (
            <div style={{
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginBottom: 10,
                padding: '8px 12px',
                background: '#FFFFFF',
                border: '1px solid #E5E7EB',
                borderRadius: 10
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Finals Format
                    </span>
                    <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '3px 10px',
                        borderRadius: 999,
                        fontSize: 12.5,
                        fontWeight: 600,
                        background: effectiveFormat === 'written' ? '#F3F4F6' : '#EEF2FF',
                        color: effectiveFormat === 'written' ? '#19282C' : '#3730A3',
                        border: `1px solid ${effectiveFormat === 'written' ? '#E5E7EB' : '#C7D2FE'}`
                    }}>
                        {formatSummaryLabel}
                    </span>
                    {effectiveFormat === 'mixed' && !mixedSplitValid && (
                        <span style={{ fontSize: 12, color: '#B91C1C', fontWeight: 500 }}>
                            Needs at least 1 Written and 1 Output outcome
                        </span>
                    )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {parkedItemsCount > 0 && !readOnly && (
                        <span style={{ fontSize: 11.5, color: '#475569', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 6, padding: '4px 9px' }}>
                            {parkedItemsCount} draft {parkedItemsCount === 1 ? 'item' : 'items'} saved in other format
                        </span>
                    )}
                    {!readOnly && (onConfirmFinalsFormat || onChangeAssessmentFormat) && (
                        <button
                            type="button"
                            onClick={openFormatModal}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '6px 12px',
                                borderRadius: 7,
                                border: '1px solid #19282C',
                                background: '#FFFFFF',
                                color: '#19282C',
                                fontSize: 12.5,
                                fontWeight: 600,
                                cursor: 'pointer',
                                boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
                            }}
                        >
                            <Sliders size={13} />
                            <span>{effectiveFormat === 'mixed' ? 'Change Format / Edit Split' : 'Change Finals Format'}</span>
                        </button>
                    )}
                </div>
            </div>
        );
    };

    const renderOutputSidebarButton = (co, ilo) => {
        const jumpId = `o|${co.co}|${ilo.id}`;
        const isSelected = activeStep?.kind === 'output_page' && activeOutputJumpId === jumpId;
        const iloKey = `${co.co}|${ilo.id}`;
        const st = outputValidation?.iloStatusById?.[Number(ilo.iloDbId)];
        const used = st?.allocated || 0;
        const target = Number(ilo.items) || 0;
        const overBy = Math.max(0, used - target);
        const remBy = Math.max(0, target - used);
        const hasIssues = Boolean(st?.hasCriterionIssues);
        const iloAiState = alignmentByIlo[iloKey];
        const isIloAiOutdated = Boolean(
            iloAiState?.result &&
            iloAiState.contentHash &&
            outputContentHashByIloKey[iloKey] &&
            iloAiState.contentHash !== outputContentHashByIloKey[iloKey]
        );
        const aiSt = isIloAiOutdated ? null : iloAiState?.result?.overallStatus;
        const openCommentCount = openCommentsByIlo[iloKey] || 0;
        const dotStatus = overBy > 0
            ? 'over'
            : (st?.ok && aiSt !== 'mismatch')
                ? 'ok'
                : 'under';
        const tooltipParts = [];
        if (openCommentCount > 0) tooltipParts.push(`${openCommentCount} open ${openCommentCount === 1 ? 'comment' : 'comments'}`);
        if (overBy > 0) tooltipParts.push(`Exceeds target by ${fmtPts(overBy)} (${used} of ${target} pts)`);
        else if (remBy > 0) tooltipParts.push(`${fmtPts(remBy)} remaining (${used} of ${target} pts)`);
        if (hasIssues) tooltipParts.push('Incomplete rubric criterion');
        if (aiSt === 'mismatch') tooltipParts.push('Alignment mismatch');
        const navTooltip = tooltipParts.length > 0
            ? `${co.co} · ${ilo.id}: ${tooltipParts.join(' · ')}`
            : `${co.co} · ${ilo.id} (${used} of ${target} pts) — jump to rubric section`;
        const showFlag = hasIssues || aiSt === 'mismatch';
        const flagBad = aiSt === 'mismatch';

        return (
            <button
                key={jumpId}
                ref={el => { itemRefs.current[jumpId] = el; }}
                type="button"
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => jumpToOutputSection({ co: co.co, id: ilo.id, iloDbId: ilo.iloDbId })}
                onKeyDown={e => handleStepKeyDown(e, jumpId)}
                title={navTooltip}
                className={`${layout.iloNavBtn} ${isSelected ? layout.iloNavBtnSelected : ''}`}
            >
                {dotStatus === 'ok' ? (
                    <CheckCircle size={13} strokeWidth={2.25} className={layout.trackerCheckIcon} aria-hidden="true" />
                ) : (
                    <span className={`${layout.trackerStatusDot} ${dotStatus === 'over' ? layout.statusDotOver : layout.statusDotAmber}`} aria-hidden="true" />
                )}
                <span style={{ flex: 1, textAlign: 'left', fontWeight: isSelected ? 600 : 500 }}>
                    {ilo.id}
                </span>
                {openCommentCount > 0 && (
                    <span className={layout.trackerCommentBadge} title={`${openCommentCount} open ${openCommentCount === 1 ? 'comment' : 'comments'}`}>
                        <MessageCircle size={12} strokeWidth={2.1} aria-hidden="true" />
                        <span>{openCommentCount}</span>
                    </span>
                )}
                {showFlag && (
                    <span
                        className={flagBad ? layout.navFlagBad : layout.navFlagWarn}
                        aria-label={tooltipParts.join(', ')}
                    >
                        !
                    </span>
                )}
                <span className={used > target ? layout.railCountOver : undefined} style={{ fontSize: 12, fontWeight: isSelected ? 600 : 400, opacity: isSelected ? 0.9 : 0.72, fontVariantNumeric: 'tabular-nums' }}>
                    {used}/{target}
                </span>
            </button>
        );
    };

    return (
        <div className={layout.assessmentsShell}>
            <div className={layout.mobileSelectWrap}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase', marginBottom: 6 }}>
                    Select Outcome
                </label>
                <select
                    value={activeStep?.kind === 'output_page' ? activeOutputJumpId : (activeStep?.id || '')}
                    onChange={e => {
                        const val = e.target.value;
                        if (val === 'output_guide') {
                            jumpToOutputSection('output_guide');
                            return;
                        }
                        if (val.startsWith('o|')) {
                            const [, co, ilo] = val.split('|');
                            const matchedOut = outputIlos.find(i => i.co === co && i.id === ilo);
                            if (matchedOut) jumpToOutputSection(matchedOut);
                            return;
                        }
                        const matched = navSteps.find(s => s.id === val);
                        if (matched) selectStep(matched);
                    }}
                    className={layout.mobileSelect}
                >
                    {(writtenOutcomeData || []).map(co => (
                        <optgroup key={`w-${co.co}`} label={effectiveFormat === 'mixed' ? `Written · ${co.co}` : co.co}>
                            {(co.ilos || []).map(ilo => {
                                const loc = localChecksByIloKey[`${co.co}|${ilo.id}`];
                                return (
                                    <option key={`w|${co.co}|${ilo.id}`} value={`w|${co.co}|${ilo.id}`}>
                                        {co.co} · {ilo.id} ({loc?.allocated || 0}/{ilo.items} pts)
                                    </option>
                                );
                            })}
                        </optgroup>
                    ))}
                    {effectiveFormat !== 'written' && outputIlos.length > 0 && (
                        <optgroup label="Performance / Output">
                            <option value="output_guide">
                                Output Guide ({outputValidation?.guideValid ? 'Ready' : 'Setup'})
                            </option>
                            {outputIlos.map(ilo => {
                                const st = outputValidation?.iloStatusById?.[Number(ilo.iloDbId)];
                                return (
                                    <option key={`o|${ilo.co}|${ilo.id}`} value={`o|${ilo.co}|${ilo.id}`}>
                                        {ilo.co} · {ilo.id} ({st?.allocated || 0}/{ilo.items} pts)
                                    </option>
                                );
                            })}
                        </optgroup>
                    )}
                </select>
            </div>

            <div className={`${layout.twoColLayout} ${commentsOpen ? layout.twoColLayoutStacked : ''}`}>
                {/* Left navigation (collapses into compact horizontal strip when Comments panel is open) */}
                {commentsOpen ? (() => {
                    const isOutputActive = activeStep?.kind === 'output_page';
                    const activeCoObj = activeCoData || writtenOutcomeData?.[0];
                    const isFullOutputMode = effectiveFormat === 'output' && (outputOutcomeData || []).length > 0;
                    const resolvedOutCo = (outputOutcomeData || []).find(c => c.co === activeOutputCompactCo)
                        || (outputOutcomeData || [])[0]
                        || null;
                    const guideCommentCount = (openCommentsByIlo.__output_instructions || 0) + (openCommentsByIlo.__output_rubric || 0);
                    return (
                    <div className={layout.compactIloBar} aria-label="ILO Point Tracker">
                        <div className={layout.compactCoSwitcher} role="tablist" aria-label="Course outcomes">
                            {isFullOutputMode ? (
                                <>
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={activeOutputJumpId === 'output_guide'}
                                        onClick={() => jumpToOutputSection('output_guide')}
                                        className={`${layout.compactCoTab} ${activeOutputJumpId === 'output_guide' ? layout.compactCoTabActive : ''}`}
                                        title="Performance / Output Guide"
                                    >
                                        {outputValidation?.guideValid ? (
                                            <CheckCircle size={13} strokeWidth={2.25} className={layout.trackerCheckIcon} aria-hidden="true" />
                                        ) : (
                                            <span className={`${layout.trackerStatusDot} ${layout.statusDotAmber}`} aria-hidden="true" />
                                        )}
                                        <span>Guide</span>
                                        {guideCommentCount > 0 && (
                                            <span className={layout.trackerCommentBadge}>
                                                <MessageCircle size={12} strokeWidth={2.1} aria-hidden="true" />
                                                <span>{guideCommentCount}</span>
                                            </span>
                                        )}
                                    </button>
                                    {(outputOutcomeData || []).map(co => {
                                        const isOutCoActive = activeOutputJumpId !== 'output_guide' && resolvedOutCo?.co === co.co;
                                        const coUsed = (co.ilos || []).reduce((s, ilo) => s + (outputValidation?.iloStatusById?.[Number(ilo.iloDbId)]?.allocated || 0), 0);
                                        const coTarget = (co.ilos || []).reduce((s, ilo) => s + (Number(ilo.items) || 0), 0);
                                        const coOver = coUsed > coTarget;
                                        return (
                                            <button
                                                key={`o-${co.co}`}
                                                type="button"
                                                role="tab"
                                                aria-selected={isOutCoActive}
                                                title={`${co.co} (${coUsed}/${coTarget} pts) · ${co.description}`}
                                                onClick={() => {
                                                    setActiveOutputCompactCo(co.co);
                                                    if (co.ilos?.length) {
                                                        jumpToOutputSection(co.ilos[0]);
                                                    }
                                                }}
                                                className={`${layout.compactCoTab} ${isOutCoActive ? layout.compactCoTabActive : ''}`}
                                            >
                                                <span>{co.co}</span>
                                                <span className={`${layout.compactCoPts} ${coOver ? layout.railCountOver : ''}`}>{coUsed}/{coTarget}</span>
                                            </button>
                                        );
                                    })}
                                </>
                            ) : (
                                <>
                                    {(writtenOutcomeData || []).map(co => {
                                        const isCoActive = !isOutputActive && activeCoObj?.co === co.co;
                                        const coUsed = (co.ilos || []).reduce((s, ilo) => s + (localChecksByIloKey[`${co.co}|${ilo.id}`]?.allocated || 0), 0);
                                        const coTarget = (co.ilos || []).reduce((s, ilo) => s + (Number(ilo.items) || 0), 0);
                                        const coOver = coUsed > coTarget;
                                        return (
                                            <button
                                                key={`w-${co.co}`}
                                                type="button"
                                                role="tab"
                                                aria-selected={isCoActive}
                                                title={`${co.co} (${coUsed}/${coTarget} pts) · ${co.description}`}
                                                onClick={() => {
                                                    if (co.ilos?.length) {
                                                        selectStep({ id: `w|${co.co}|${co.ilos[0].id}`, kind: 'written', co: co.co, ilo: co.ilos[0].id, iloDbId: co.ilos[0].iloDbId });
                                                    }
                                                }}
                                                className={`${layout.compactCoTab} ${isCoActive ? layout.compactCoTabActive : ''}`}
                                            >
                                                <span>{effectiveFormat === 'mixed' ? `Written · ${co.co}` : co.co}</span>
                                                <span className={`${layout.compactCoPts} ${coOver ? layout.railCountOver : ''}`}>{coUsed}/{coTarget}</span>
                                            </button>
                                        );
                                    })}
                                    {effectiveFormat !== 'written' && outputIlos.length > 0 && (
                                        <button
                                            type="button"
                                            role="tab"
                                            aria-selected={isOutputActive}
                                            onClick={() => {
                                                if (!isOutputActive) {
                                                    jumpToOutputSection('output_guide');
                                                }
                                            }}
                                            className={`${layout.compactCoTab} ${isOutputActive ? layout.compactCoTabActive : ''}`}
                                        >
                                            <span>Output</span>
                                            <span className={`${layout.compactCoPts} ${outputCurrent > outputRequired ? layout.railCountOver : ''}`}>
                                                {outputCurrent}/{outputRequired}
                                            </span>
                                        </button>
                                    )}
                                </>
                            )}
                        </div>

                        <div className={layout.compactIloTabs} role="tablist" aria-label="Intended learning outcomes">
                            {isFullOutputMode ? (
                                (resolvedOutCo?.ilos || []).map(ilo => {
                                    const jumpId = `o|${ilo.co}|${ilo.id}`;
                                    const isSelected = activeOutputJumpId === jumpId;
                                    const iloKey = `${ilo.co}|${ilo.id}`;
                                    const st = outputValidation?.iloStatusById?.[Number(ilo.iloDbId)];
                                    const used = st?.allocated || 0;
                                    const target = Number(ilo.items) || 0;
                                    const overBy = Math.max(0, used - target);
                                    const openCommentCount = openCommentsByIlo[iloKey] || 0;
                                    const pointStatus = overBy > 0 ? 'over' : st?.ok ? 'ok' : 'under';
                                    return (
                                        <button
                                            key={jumpId}
                                            type="button"
                                            role="tab"
                                            aria-selected={isSelected}
                                            onClick={() => jumpToOutputSection(ilo)}
                                            title={`${ilo.co} · ${ilo.id} (${used}/${target} pts)`}
                                            className={`${layout.compactIloTab} ${isSelected ? layout.compactIloTabActive : ''}`}
                                        >
                                            {pointStatus === 'ok' ? (
                                                <CheckCircle size={14} strokeWidth={2.25} className={layout.trackerCheckIcon} aria-hidden="true" />
                                            ) : (
                                                <span className={`${layout.trackerStatusDot} ${pointStatus === 'over' ? layout.statusDotOver : layout.statusDotAmber}`} aria-hidden="true" />
                                            )}
                                            <span className={layout.compactIloLabel}>{ilo.id}</span>
                                            <span className={`${layout.compactIloPts} ${used > target ? layout.railCountOver : ''}`}>{used}/{target}</span>
                                            {openCommentCount > 0 && (
                                                <span className={layout.trackerCommentBadge}>
                                                    <MessageCircle size={13} strokeWidth={2.1} aria-hidden="true" />
                                                    <span>{openCommentCount}</span>
                                                </span>
                                            )}
                                        </button>
                                    );
                                })
                            ) : isOutputActive ? (
                                <>
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={activeOutputJumpId === 'output_guide'}
                                        onClick={() => jumpToOutputSection('output_guide')}
                                        className={`${layout.compactIloTab} ${activeOutputJumpId === 'output_guide' ? layout.compactIloTabActive : ''}`}
                                    >
                                        {outputValidation?.guideValid ? (
                                            <CheckCircle size={14} strokeWidth={2.25} className={layout.trackerCheckIcon} aria-hidden="true" />
                                        ) : (
                                            <span className={`${layout.trackerStatusDot} ${layout.statusDotAmber}`} aria-hidden="true" />
                                        )}
                                        <span className={layout.compactIloLabel}>Guide</span>
                                        {guideCommentCount > 0 && (
                                            <span className={layout.trackerCommentBadge}>
                                                <MessageCircle size={13} strokeWidth={2.1} aria-hidden="true" />
                                                <span>{guideCommentCount}</span>
                                            </span>
                                        )}
                                    </button>
                                    {outputIlos.map(ilo => {
                                        const jumpId = `o|${ilo.co}|${ilo.id}`;
                                        const isSelected = activeOutputJumpId === jumpId;
                                        const iloKey = `${ilo.co}|${ilo.id}`;
                                        const st = outputValidation?.iloStatusById?.[Number(ilo.iloDbId)];
                                        const used = st?.allocated || 0;
                                        const target = Number(ilo.items) || 0;
                                        const overBy = Math.max(0, used - target);
                                        const openCommentCount = openCommentsByIlo[iloKey] || 0;
                                        const pointStatus = overBy > 0 ? 'over' : st?.ok ? 'ok' : 'under';
                                        const singleOutputCo = (outputOutcomeData || []).length === 1;
                                        return (
                                            <button
                                                key={jumpId}
                                                type="button"
                                                role="tab"
                                                aria-selected={isSelected}
                                                onClick={() => jumpToOutputSection(ilo)}
                                                title={`${ilo.co} · ${ilo.id} (${used}/${target} pts)`}
                                                className={`${layout.compactIloTab} ${isSelected ? layout.compactIloTabActive : ''}`}
                                            >
                                                {pointStatus === 'ok' ? (
                                                    <CheckCircle size={14} strokeWidth={2.25} className={layout.trackerCheckIcon} aria-hidden="true" />
                                                ) : (
                                                    <span className={`${layout.trackerStatusDot} ${pointStatus === 'over' ? layout.statusDotOver : layout.statusDotAmber}`} aria-hidden="true" />
                                                )}
                                                <span className={layout.compactIloLabel}>{singleOutputCo ? ilo.id : `${ilo.co} · ${ilo.id}`}</span>
                                                <span className={`${layout.compactIloPts} ${used > target ? layout.railCountOver : ''}`}>{used}/{target}</span>
                                                {openCommentCount > 0 && (
                                                    <span className={layout.trackerCommentBadge}>
                                                        <MessageCircle size={13} strokeWidth={2.1} aria-hidden="true" />
                                                        <span>{openCommentCount}</span>
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </>
                            ) : (
                                (activeCoObj?.ilos || []).map(ilo => {
                                    const co = activeCoObj;
                                    const stepId = `w|${co.co}|${ilo.id}`;
                                    const isSelected = activeStep?.id === stepId;
                                    const iloKey = `${co.co}|${ilo.id}`;
                                    const loc = localChecksByIloKey[iloKey];
                                    const used = loc?.allocated || 0;
                                    const overBy = Math.max(0, used - (Number(ilo.items) || 0));
                                    const hasIssues = (loc?.completeness?.issueCount || 0) > 0;
                                    const iloAiState = alignmentByIlo[iloKey];
                                    const isIloAiOutdated = Boolean(
                                        iloAiState?.result &&
                                        iloAiState.contentHash &&
                                        contentHashByIloKey[iloKey] &&
                                        iloAiState.contentHash !== contentHashByIloKey[iloKey]
                                    );
                                    const aiSt = isIloAiOutdated ? null : iloAiState?.result?.overallStatus;
                                    const openCommentCount = openCommentsByIlo[iloKey] || 0;
                                    const pointStatus = overBy > 0
                                        ? 'over'
                                        : (used === ilo.items && !hasIssues && aiSt !== 'mismatch')
                                            ? 'ok'
                                            : 'under';
                                    const tooltipParts = [`${used} of ${ilo.items} pts`];
                                    if (overBy > 0) tooltipParts.push(`over by ${overBy}`);
                                    else if (used < ilo.items) tooltipParts.push(`${ilo.items - used} remaining`);
                                    if (openCommentCount > 0) tooltipParts.push(`${openCommentCount} open ${openCommentCount === 1 ? 'comment' : 'comments'}`);
                                    return (
                                        <button
                                            key={stepId}
                                            ref={el => { itemRefs.current[stepId] = el; }}
                                            type="button"
                                            role="tab"
                                            aria-selected={isSelected}
                                            aria-current={isSelected ? 'true' : undefined}
                                            onClick={() => selectStep({ id: stepId, kind: 'written', co: co.co, ilo: ilo.id, iloDbId: ilo.iloDbId })}
                                            onKeyDown={e => handleStepKeyDown(e, stepId)}
                                            title={`${co.co} · ${ilo.id} — ${tooltipParts.join(' · ')}`}
                                            className={`${layout.compactIloTab} ${isSelected ? layout.compactIloTabActive : ''}`}
                                        >
                                            {pointStatus === 'ok' ? (
                                                <CheckCircle size={14} strokeWidth={2.25} className={layout.trackerCheckIcon} aria-hidden="true" />
                                            ) : (
                                                <span className={`${layout.trackerStatusDot} ${pointStatus === 'over' ? layout.statusDotOver : layout.statusDotAmber}`} aria-hidden="true" />
                                            )}
                                            <span className={layout.compactIloLabel}>{ilo.id}</span>
                                            <span className={`${layout.compactIloPts} ${used > ilo.items ? layout.railCountOver : ''}`}>{used}/{ilo.items}</span>
                                            {openCommentCount > 0 && (
                                                <span className={layout.trackerCommentBadge} title={`${openCommentCount} open ${openCommentCount === 1 ? 'comment' : 'comments'}`}>
                                                    <MessageCircle size={13} strokeWidth={2.1} aria-hidden="true" />
                                                    <span>{openCommentCount}</span>
                                                </span>
                                            )}
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    </div>
                    );
                })() : (
                <div className={layout.leftSidebar}>
                    <div style={{ marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid #E5E7EB', flexShrink: 0 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#6B7280', marginBottom: 4 }}>
                            Overall Points
                        </div>
                        <div className={`${layout.railTotal} ${isOverflow ? layout.railTotalOver : totalCurrent === totalRequired ? layout.railTotalOk : ''}`} style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                            {totalCurrent} of {totalRequired} pts
                        </div>
                        <div className={layout.stripTrack}>
                            <div
                                className={`${layout.stripFill} ${isOverflow ? layout.stripFillOver : totalCurrent === totalRequired ? layout.stripFillOk : layout.stripFillUnder}`}
                                style={{ width: `${totalRequired > 0 ? Math.min(100, (totalCurrent / totalRequired) * 100) : 0}%` }}
                            />
                        </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, overflowY: 'auto', paddingRight: 2 }}>
                        {/* Part I: Written ILOs */}
                        {(writtenOutcomeData || []).length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                                {effectiveFormat === 'mixed' && (
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
                                        <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#19282C' }}>
                                            Part I · Written
                                        </span>
                                        <span style={{ fontSize: 11, fontWeight: 600, color: writtenCurrent > writtenRequired ? '#B91C1C' : '#6B7280', fontVariantNumeric: 'tabular-nums' }}>
                                            {writtenCurrent}/{writtenRequired}
                                        </span>
                                    </div>
                                )}
                                {(writtenOutcomeData || []).map(co => (
                                    <div key={`w-${co.co}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                        <div
                                            style={{
                                                fontSize: 11,
                                                fontWeight: 700,
                                                color: '#6B7280',
                                                letterSpacing: '0.04em',
                                                textTransform: 'uppercase',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                padding: '2px 4px'
                                            }}
                                            title={`${co.co} · ${co.description}`}
                                        >
                                            {co.co}
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                            {(co.ilos || []).map(ilo => {
                                                const stepId = `w|${co.co}|${ilo.id}`;
                                                const isSelected = activeStep?.id === stepId;
                                                const iloKey = `${co.co}|${ilo.id}`;
                                                const loc = localChecksByIloKey[iloKey];
                                                const used = loc?.allocated || 0;
                                                const overBy = Math.max(0, used - (Number(ilo.items) || 0));
                                                const remBy = Math.max(0, (Number(ilo.items) || 0) - used);
                                                const incBuilder = loc?.completeness?.incompleteBuilderCount || 0;
                                                const incFiles = loc?.completeness?.incompleteFileCount || 0;
                                                const hasIssues = (loc?.completeness?.issueCount || 0) > 0;
                                                const iloAiState = alignmentByIlo[iloKey];
                                                const isIloAiOutdated = Boolean(
                                                    iloAiState?.result &&
                                                    iloAiState.contentHash &&
                                                    contentHashByIloKey[iloKey] &&
                                                    iloAiState.contentHash !== contentHashByIloKey[iloKey]
                                                );
                                                const aiSt = isIloAiOutdated ? null : iloAiState?.result?.overallStatus;
                                                const openCommentCount = openCommentsByIlo[iloKey] || 0;
                                                const dotStatus = overBy > 0
                                                    ? 'over'
                                                    : (used === ilo.items && !hasIssues && aiSt !== 'mismatch')
                                                        ? 'ok'
                                                        : 'under';
                                                const tooltipParts = [];
                                                if (openCommentCount > 0) tooltipParts.push(`${openCommentCount} open ${openCommentCount === 1 ? 'comment' : 'comments'}`);
                                                if (overBy > 0) tooltipParts.push(`Exceeds target by ${fmtPts(overBy)} (${used} of ${ilo.items} pts)`);
                                                else if (remBy > 0) tooltipParts.push(`${fmtPts(remBy)} remaining (${used} of ${ilo.items} pts)`);
                                                if (incBuilder > 0) tooltipParts.push(`${incBuilder} ${incBuilder === 1 ? 'item' : 'items'} incomplete`);
                                                if (incFiles > 0) tooltipParts.push(`${incFiles} ${incFiles === 1 ? 'file' : 'files'} missing points or labels`);
                                                if (aiSt === 'mismatch') tooltipParts.push('Alignment mismatch');
                                                const navTooltip = tooltipParts.length > 0
                                                    ? `${co.co} · ${ilo.id}: ${tooltipParts.join(' · ')}`
                                                    : `${co.co} · ${ilo.id} (${used} of ${ilo.items} pts)`;
                                                const showFlag = hasIssues || aiSt === 'mismatch';
                                                const flagBad = aiSt === 'mismatch';
                                                return (
                                                    <button
                                                        key={stepId}
                                                        ref={el => { itemRefs.current[stepId] = el; }}
                                                        type="button"
                                                        aria-current={isSelected ? 'true' : undefined}
                                                        onClick={() => selectStep({ id: stepId, kind: 'written', co: co.co, ilo: ilo.id, iloDbId: ilo.iloDbId })}
                                                        onKeyDown={e => handleStepKeyDown(e, stepId)}
                                                        title={navTooltip}
                                                        className={`${layout.iloNavBtn} ${isSelected ? layout.iloNavBtnSelected : ''}`}
                                                    >
                                                        {dotStatus === 'ok' ? (
                                                            <CheckCircle size={13} strokeWidth={2.25} className={layout.trackerCheckIcon} aria-hidden="true" />
                                                        ) : (
                                                            <span className={`${layout.trackerStatusDot} ${dotStatus === 'over' ? layout.statusDotOver : layout.statusDotAmber}`} aria-hidden="true" />
                                                        )}
                                                        <span style={{ flex: 1, textAlign: 'left', fontWeight: isSelected ? 600 : 500 }}>
                                                            {ilo.id}
                                                        </span>
                                                        {openCommentCount > 0 && (
                                                            <span className={layout.trackerCommentBadge} title={`${openCommentCount} open ${openCommentCount === 1 ? 'comment' : 'comments'}`}>
                                                                <MessageCircle size={12} strokeWidth={2.1} aria-hidden="true" />
                                                                <span>{openCommentCount}</span>
                                                            </span>
                                                        )}
                                                        {showFlag && (
                                                            <span
                                                                className={flagBad ? layout.navFlagBad : layout.navFlagWarn}
                                                                aria-label={tooltipParts.join(', ')}
                                                            >
                                                                !
                                                            </span>
                                                        )}
                                                        <span className={used > ilo.items ? layout.railCountOver : undefined} style={{ fontSize: 12, fontWeight: isSelected ? 600 : 400, opacity: isSelected ? 0.9 : 0.72, fontVariantNumeric: 'tabular-nums' }}>
                                                            {used}/{ilo.items}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Part II: Performance / Output (Guide + Output CO/ILOs) */}
                        {effectiveFormat !== 'written' && outputIlos.length > 0 && (
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 14,
                                    ...(effectiveFormat === 'mixed' && (writtenOutcomeData || []).length > 0
                                        ? { paddingTop: 12, borderTop: '1px solid #E5E7EB' }
                                        : {})
                                }}
                            >
                                {effectiveFormat === 'mixed' && (
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
                                        <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#19282C' }}>
                                            Part II · Output
                                        </span>
                                        <span style={{ fontSize: 11, fontWeight: 600, color: outputCurrent > outputRequired ? '#B91C1C' : '#6B7280', fontVariantNumeric: 'tabular-nums' }}>
                                            {outputCurrent}/{outputRequired}
                                        </span>
                                    </div>
                                )}

                                {/* Pinned Output Guide jump button */}
                                <button
                                    ref={el => { itemRefs.current.output_guide = el; }}
                                    type="button"
                                    aria-current={activeStep?.kind === 'output_page' && activeOutputJumpId === 'output_guide' ? 'true' : undefined}
                                    onClick={() => jumpToOutputSection('output_guide')}
                                    onKeyDown={e => handleStepKeyDown(e, 'output_guide')}
                                    title={outputValidation?.guideValid ? 'Output Guide: Title and instructions complete' : 'Output Guide: Add output title and instructions'}
                                    className={`${layout.iloNavBtn} ${activeStep?.kind === 'output_page' && activeOutputJumpId === 'output_guide' ? layout.iloNavBtnSelected : ''}`}
                                >
                                    {outputValidation?.guideValid ? (
                                        <CheckCircle size={13} strokeWidth={2.25} className={layout.trackerCheckIcon} aria-hidden="true" />
                                    ) : (
                                        <span className={`${layout.trackerStatusDot} ${layout.statusDotAmber}`} aria-hidden="true" />
                                    )}
                                    <span style={{ flex: 1, textAlign: 'left', fontWeight: activeStep?.kind === 'output_page' && activeOutputJumpId === 'output_guide' ? 600 : 500 }}>
                                        Output Guide
                                    </span>
                                    {((openCommentsByIlo.__output_instructions || 0) + (openCommentsByIlo.__output_rubric || 0)) > 0 && (
                                        <span className={layout.trackerCommentBadge}>
                                            <MessageCircle size={13} strokeWidth={2.1} aria-hidden="true" />
                                            <span>{(openCommentsByIlo.__output_instructions || 0) + (openCommentsByIlo.__output_rubric || 0)}</span>
                                        </span>
                                    )}
                                    <span style={{ fontSize: 11, fontWeight: 500, opacity: activeStep?.kind === 'output_page' && activeOutputJumpId === 'output_guide' ? 0.9 : 0.65 }}>
                                        {outputValidation?.guideValid ? 'Ready' : 'Setup'}
                                    </span>
                                </button>

                                {(outputOutcomeData || []).map(co => (
                                    <div key={`o-${co.co}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                        <div
                                            style={{
                                                fontSize: 11,
                                                fontWeight: 700,
                                                color: '#6B7280',
                                                letterSpacing: '0.04em',
                                                textTransform: 'uppercase',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                padding: '2px 4px'
                                            }}
                                            title={`${co.co} · ${co.description}`}
                                        >
                                            {co.co}
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                            {(co.ilos || []).map(ilo => renderOutputSidebarButton(co, ilo))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
                )}

                {/* Right content area */}
                <div className={layout.rightContent}>
                    <div ref={rightScrollRef} className={layout.rightScrollBody}>
                    {activeStep?.kind === 'output_page' ? (
                        <OutputAssessmentBuilder
                            outcomeData={outcomeData}
                            outputIlos={outputIlos}
                            outputSpec={outputSpec}
                            onChangeOutputSpec={onChangeOutputSpec}
                            criteriaItems={outputCriteriaItems}
                            attachmentsById={attachmentsById}
                            pcOfferingId={scopeId}
                            courseCode={courseCode}
                            courseName={courseName}
                            examType={examType}
                            readOnly={readOnly}
                            onAddCriteria={handleAddBuilderItems}
                            onReplaceCriteria={handleReplaceOutputCriteria}
                            onUpdateCriterion={handleUpdateOutputCriterion}
                            onDeleteCriterion={deletePointRow}
                            onUploadOutputFile={handleUploadOutputFile}
                            onRemoveOutputFile={handleRemoveOutputFile}
                            fileAlignmentById={fileAlignmentById}
                            fileAlignmentOpenById={fileAlignmentOpenById}
                            onToggleFileAlignment={(attId) => setFileAlignmentOpenById(prev => ({ ...prev, [attId]: !prev[attId] }))}
                            onRecheckFileAlignment={(att) => runOutputFileAlignmentCheck(att)}
                            alignmentByIlo={alignmentByIlo}
                            alignmentOpenByIlo={alignmentOpenByIlo}
                            outputContentHashByIloKey={outputContentHashByIloKey}
                            onToggleIloAlignment={(iloKey) => {
                                if (!iloKey) return;
                                setAlignmentOpenByIlo(prev => ({ ...prev, [iloKey]: !prev[iloKey] }));
                            }}
                            onRunIloAlignment={(iloObj, forceRefresh) => {
                                if (iloObj) handleRunOutputIloAlignment(iloObj, forceRefresh);
                            }}
                            highlightedSectionId={highlightedOutputId}
                        />
                    ) : (
                    <>
                    {/* 1. Compact ILO Header: Title + Bloom's badge + Alignment trigger */}
                    <div data-ilo-header={`${activeCoData?.co}|${activeIloData?.id}`} className={builderStyles.iloTopRow}>
                        <div className={builderStyles.iloTopLeft}>
                            <h3 className={builderStyles.iloTitleText}>
                                {activeCoData?.co} · {activeIloData?.id}
                            </h3>
                            {activeIloData && (() => {
                                const allowed = getCognitiveLevelsForIlo(activeIloData);
                                const primaryBloom = activeIloData.bloomLevel || allowed[allowed.length - 1] || '';
                                return primaryBloom ? (
                                    <span
                                        className={builderStyles.coaepPill}
                                        style={{ background: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE' }}
                                        title={`Allowed cognitive levels: ${allowed.join(' or ')}`}
                                    >
                                        {primaryBloom}
                                    </span>
                                ) : null;
                            })()}
                        </div>
                        {activeIloData && (
                            <div className={builderStyles.iloTopRight}>
                                <AlignmentStatusPill
                                    state={activeAlignmentState}
                                    isOutdated={isAlignmentOutdated}
                                    disabled={!activeLocal.hasAnyContent && !activeAlignmentState?.result}
                                    disabledTitle="Add an assessment item or upload a file first"
                                    onClick={handleHeaderAlignmentClick}
                                />
                            </div>
                        )}
                    </div>

                    {/* 2. Unified Top Context Card: ILO Statement + Collapsible CO & Topics + Points Progress */}
                    <IloContextCard
                        activeCoData={activeCoData}
                        activeIloData={activeIloData}
                        topicsList={topicsList}
                        heroClass={activeLocal.overBy > 0 ? builderStyles.iloHeroCardOver : activeLocal.allocated === activeRequired && activeLocal.completeness.issueCount === 0 ? builderStyles.iloHeroCardOk : ''}
                    >
                        {activeIloData && (
                            <div className={`${builderStyles.iloHeroBudgetStrip} ${activeLocal.overBy > 0 ? builderStyles.iloHeroBudgetStripOver : activeLocal.allocated === activeRequired && activeLocal.completeness.issueCount === 0 ? builderStyles.iloHeroBudgetStripOk : ''}`}>
                                <div className={builderStyles.budgetTop}>
                                    <div className={builderStyles.budgetBreakdown}>
                                        {activeLocal.builderPts > 0 && activeLocal.filePts > 0 ? (
                                            <>
                                                <span className={builderStyles.budgetPiece}>
                                                    <span className={builderStyles.swatchBuilt} />
                                                    In-App Items <strong>{activeLocal.builderPts}</strong>
                                                </span>
                                                <span className={builderStyles.budgetPlus}>+</span>
                                                <span className={builderStyles.budgetPiece}>
                                                    <span className={builderStyles.swatchFiles} />
                                                    Files <strong>{activeLocal.filePts}</strong>
                                                </span>
                                            </>
                                        ) : activeLocal.filePts > 0 ? (
                                            <span className={builderStyles.budgetPiece}>
                                                <span className={builderStyles.swatchFiles} />
                                                Uploaded Files <strong>{activeLocal.filePts}</strong>
                                            </span>
                                        ) : activeLocal.builderPts > 0 ? (
                                            <span className={builderStyles.budgetPiece}>
                                                <span className={builderStyles.swatchBuilt} />
                                                In-App Items <strong>{activeLocal.builderPts}</strong>
                                            </span>
                                        ) : (
                                            <span className={builderStyles.budgetPiece}>Point budget</span>
                                        )}
                                    </div>
                                    <div className={`${builderStyles.budgetTotal} ${activeLocal.overBy > 0 ? builderStyles.ptsOverText : activeLocal.allocated === activeRequired ? builderStyles.ptsOkText : ''}`}>
                                        {activeLocal.allocated} of {activeRequired} pts
                                        {activeLocal.overBy > 0 && <span className={builderStyles.budgetDelta}> · Exceeds target by {fmtPts(activeLocal.overBy)}</span>}
                                        {activeLocal.remaining > 0 && <span className={builderStyles.budgetDeltaMuted}> · {fmtPts(activeLocal.remaining)} remaining</span>}
                                    </div>
                                </div>
                                <div className={builderStyles.budgetTrack} aria-hidden="true">
                                    {activeLocal.overBy > 0 ? (
                                        <div className={builderStyles.budgetFillOver} style={{ width: '100%' }} />
                                    ) : (
                                        <>
                                            <div className={builderStyles.budgetFillBuilt} style={{ width: `${builtPct}%` }} />
                                            <div className={builderStyles.budgetFillFiles} style={{ width: `${filesPct}%` }} />
                                            {budgetPct === 0 && <div style={{ width: 0 }} />}
                                        </>
                                    )}
                                </div>
                                {(() => {
                                    const incB = activeLocal.completeness.incompleteBuilderCount || 0;
                                    const incF = activeLocal.completeness.incompleteFileCount || 0;
                                    const alertParts = [
                                        activeLocal.bloom.status !== 'aligned' ? activeLocal.bloom.note : null,
                                        incB > 0 ? `${incB} ${incB === 1 ? 'item is' : 'items are'} incomplete` : null,
                                        incF > 0 ? `${incF} ${incF === 1 ? 'file needs' : 'files need'} a point breakdown or section label` : null
                                    ].filter(Boolean);
                                    if (alertParts.length === 0) return null;
                                    return (
                                        <div className={builderStyles.localAlertRow}>
                                            <AlertCircle size={13} style={{ flexShrink: 0 }} />
                                            <span>{alertParts.join(' · ')}</span>
                                        </div>
                                    );
                                })()}
                            </div>
                        )}
                    </IloContextCard>

                    {/* 3. Expandable AI Alignment Scorecard (placed right above content so never hidden offscreen) */}
                    {isAlignmentPanelOpen && activeAlignmentState && (
                        <AiAlignmentPanel
                            loading={activeAlignmentState.loading}
                            result={activeAlignmentState.result}
                            error={activeAlignmentState.error}
                            isOutdated={isAlignmentOutdated}
                            onRecheck={() => handleRunAlignmentCheck(true)}
                            onClose={() => setAlignmentOpenByIlo(prev => ({ ...prev, [activeIloKey]: false }))}
                        />
                    )}

                    {/* 4. Unified Assessment Items Builder + Existing Assessment Documents */}
                    {(() => {
                        const filesFirst = activeAttachments.length > 0 && activeBuilderItems.length === 0;
                        const isCompactEmpty = filesFirst && activeBuilderItems.length === 0;

                        const builderBlock = (
                            <div
                                role="region"
                                className={builderStyles.workSection}
                                style={isCompactEmpty ? { marginTop: 12, marginBottom: 12 } : undefined}
                                aria-label="Assessment Items"
                            >
                                {!isCompactEmpty && (
                                    <div className={builderStyles.sectionHeader}>
                                        <div className={builderStyles.sectionHeaderLeft}>
                                            <Edit3 size={15} className={builderStyles.sectionIcon} />
                                            <h4 className={builderStyles.sectionTitle}>Assessment Items</h4>
                                            {activeBuilderItems.length > 0 && (
                                                <span className={builderStyles.sectionCount}>{activeBuilderItems.length}</span>
                                            )}
                                        </div>
                                    </div>
                                )}

                                <AssessmentBuilder
                                    coData={activeCoData}
                                    iloData={activeIloData}
                                    topicsList={topicsList}
                                    compactEmpty={isCompactEmpty}
                                    allowedLevels={getCognitiveLevelsForIlo(activeIloData)}
                                    builderItems={activeBuilderItems}
                                    tosRubricSources={tosRubricSources}
                                    allIloAllocated={activeLocal.allocated}
                                    iloTargetPoints={activeRequired}
                                    itemIssuesById={activeLocal.completeness.itemIssuesById}
                                    attachmentsById={attachmentsById}
                                    pcOfferingId={scopeId}
                                    examType={examType}
                                    courseCode={courseCode}
                                    courseName={courseName}
                                    readOnly={readOnly}
                                    onAddItems={handleAddBuilderItems}
                                    onUpdateItem={updatePointRow}
                                    onDeleteItem={deletePointRow}
                                    onReorderItem={handleReorderItem}
                                    onDuplicateItem={handleDuplicateItem}
                                    onUploadTaskFile={handleUploadTaskFile}
                                    onRemoveTaskFile={handleRemoveTaskFile}
                                    fileAlignmentById={fileAlignmentById}
                                    fileAlignmentOpenById={fileAlignmentOpenById}
                                    onToggleFileAlignment={(attId) => setFileAlignmentOpenById(prev => ({ ...prev, [attId]: !prev[attId] }))}
                                    onRecheckFileAlignment={(att) => runFileAlignmentCheck(att, activeCoData, activeIloData)}
                                    onUndoableAction={triggerUndoToast}
                                />
                            </div>
                        );

                        const documentsBlock = activeAttachments.length === 0 ? (
                            <div role="region" aria-label="Existing Assessment Documents" className={builderStyles.altModeBar}>
                                <span className={builderStyles.altModeText}>
                                    <Paperclip size={14} color="#6B7280" style={{ flexShrink: 0 }} />
                                    <span>
                                        {orphanRowCount > 0
                                            ? `${orphanRowCount} point ${orphanRowCount === 1 ? 'row isn\u2019t' : 'rows aren\u2019t'} attached to a file yet — upload a file to link ${orphanRowCount === 1 ? 'it' : 'them'}.`
                                            : activeBuilderItems.length > 0
                                                ? 'Have a ready-made quiz, exam paper, or task sheet to attach instead?'
                                                : 'Or upload an existing quiz, exam paper, or task sheet'}
                                    </span>
                                </span>
                                {!readOnly && (
                                    <button
                                        type="button"
                                        onClick={() => setShowUpload(true)}
                                        className={builderStyles.uploadQuietBtn}
                                    >
                                        <Upload size={13} /> Upload file
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div role="region" className={builderStyles.workSection} aria-label="Existing Assessment Documents">
                                <div className={builderStyles.sectionHeader}>
                                    <div className={builderStyles.sectionHeaderLeft}>
                                        <Paperclip size={15} className={builderStyles.sectionIcon} />
                                        <h4 className={builderStyles.sectionTitle}>Existing Assessment Documents</h4>
                                        <span className={builderStyles.sectionCount}>{activeAttachments.length}</span>
                                    </div>
                                    {!readOnly && (
                                        <button
                                            type="button"
                                            onClick={() => setShowUpload(true)}
                                            className={builderStyles.sectionActionBtn}
                                        >
                                            <Upload size={13} /> Upload file
                                        </button>
                                    )}
                                </div>

                                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                                    {activeAttachments.map(att => {
                                        const rows = (questions || []).filter(q => q.source !== 'builder' && Number(q.attachmentId) === Number(att.id));
                                        const attPoints = rows.reduce((s, r) => s + (Number(r.points) || 0), 0);
                                        const sizeStr = att.size ? (att.size > 1048576 ? `${(att.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(att.size / 1024))} KB`) : '';
                                        const canPreview = canPreviewFile(att.filename || att.filepath);
                                        const fileAiState = fileAlignmentById[att.id] || null;
                                        const fileAiOpen = Boolean(fileAlignmentOpenById[att.id]);
                                        const expectedFileHash = computeFileContentHash({ iloData: activeIloData, att });
                                        const isFileOutdated = Boolean(
                                            fileAiState?.result &&
                                            fileAiState.contentHash &&
                                            fileAiState.contentHash !== expectedFileHash
                                        );
                                        const isZeroPts = rows.length === 0 || attPoints <= 0;
                                        return (
                                            <div
                                                key={att.id}
                                                data-file-id={att.id}
                                                data-filename={att.filename}
                                                data-co={activeCoData?.co}
                                                data-ilo={activeIloData?.id}
                                                className={layout.fileCard}
                                            >
                                                <div className={layout.fileCardHeader}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                                                        <FileText size={16} color="#4B5563" style={{ flexShrink: 0 }} />
                                                        <span
                                                            title={att.filename}
                                                            style={{ fontWeight: 500, fontSize: 13.5, color: '#1F2937', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                                        >
                                                            {att.filename}
                                                        </span>
                                                        {sizeStr && (
                                                            <span style={{ fontSize: 12, color: '#9CA3AF', flexShrink: 0 }}>
                                                                {sizeStr}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className={layout.fileCardActions}>
                                                        {(fileAiState || !readOnly) && (
                                                            <AlignmentStatusPill
                                                                compact
                                                                state={fileAiState}
                                                                isOutdated={isFileOutdated}
                                                                idleLabel="Check Alignment"
                                                                onClick={() => {
                                                                    if (!fileAiState || isFileOutdated) runFileAlignmentCheck(att, activeCoData, activeIloData);
                                                                    else setFileAlignmentOpenById(prev => ({ ...prev, [att.id]: !prev[att.id] }));
                                                                }}
                                                            />
                                                        )}
                                                        {isZeroPts ? (
                                                            <span className={layout.zeroPtsBadge} title="Add a point row below so this file counts toward the TOS">
                                                                <AlertCircle size={12} /> 0 pts
                                                            </span>
                                                        ) : (
                                                            <span className={layout.ptsChip}>{fmtPts(attPoints)}</span>
                                                        )}
                                                        {canPreview && (
                                                            <a
                                                                href={getNewTabUrl(att, { allowDownload: false })}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className={layout.fileActionBtn}
                                                            >
                                                                <ExternalLink size={13} /> Open
                                                            </a>
                                                        )}
                                                        {!readOnly && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setReplaceTarget(att)}
                                                                className={layout.fileActionBtn}
                                                            >
                                                                <RefreshCw size={13} /> Replace
                                                            </button>
                                                        )}
                                                        {!readOnly && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteAttachment(att)}
                                                                className={`${layout.fileActionBtn} ${layout.fileActionBtnDanger}`}
                                                                title="Delete file"
                                                                aria-label="Delete file"
                                                            >
                                                                <Trash2 size={13} />
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>

                                                {fileAiOpen && fileAiState && (
                                                    <div style={{ padding: '10px 16px 0' }}>
                                                        <AiAlignmentPanel
                                                            title="File Alignment"
                                                            embedded
                                                            loading={fileAiState.loading}
                                                            result={fileAiState.result}
                                                            error={fileAiState.error}
                                                            isOutdated={isFileOutdated}
                                                            onRecheck={() => runFileAlignmentCheck(att, activeCoData, activeIloData)}
                                                            onClose={() => setFileAlignmentOpenById(prev => ({ ...prev, [att.id]: false }))}
                                                        />
                                                    </div>
                                                )}

                                                <div style={{ padding: '4px 16px 14px' }}>
                                                    <div className={layout.pointTable} role="table" aria-label="Point rows">
                                                        <div className={layout.pointHeadRow} role="row">
                                                            <span className={layout.pointTh} role="columnheader">Section / Items</span>
                                                            <span className={layout.pointTh} role="columnheader">Points</span>
                                                            <span className={layout.pointTh} role="columnheader">Cognitive level</span>
                                                            <span className={layout.pointTh} role="columnheader"></span>
                                                        </div>
                                                        {rows.map((row, rIdx) => {
                                                            const rowIssues = activeLocal.completeness.itemIssuesById[row.id];
                                                            return (
                                                                <div
                                                                    key={row._clientKey || row.id}
                                                                    className={`${layout.pointRow} ${rowIssues?.length ? layout.pointRowIncomplete : ''}`}
                                                                    role="row"
                                                                    data-item-id={row.id}
                                                                    data-co={activeCoData?.co}
                                                                    data-ilo={activeIloData?.id}
                                                                    data-cog={row.cognitiveLevel}
                                                                >
                                                                    <div className={layout.pointField} role="cell">
                                                                        <span className={layout.pointFieldLabel}>Section / Items</span>
                                                                        <input
                                                                            type="text"
                                                                            value={row.instruction || row.question || ''}
                                                                            onChange={e => updatePointRow(row.id, 'instruction', e.target.value)}
                                                                            placeholder="e.g. Test I: Multiple Choice (Items 1–5)"
                                                                            aria-label="Section or items"
                                                                            className={layout.pointCell}
                                                                            readOnly={readOnly}
                                                                        />
                                                                    </div>
                                                                    <div className={layout.pointField} role="cell">
                                                                        <span className={layout.pointFieldLabel}>Points</span>
                                                                        <input
                                                                            type="text"
                                                                            inputMode="numeric"
                                                                            value={row.points}
                                                                            onChange={e => updatePointRow(row.id, 'points', e.target.value.replace(/[^0-9]/g, ''))}
                                                                            placeholder="0"
                                                                            aria-label="Points"
                                                                            className={`${layout.pointCell} ${layout.pointCellNum}`}
                                                                            readOnly={readOnly}
                                                                        />
                                                                    </div>
                                                                    <div className={layout.pointField} role="cell">
                                                                        <span className={layout.pointFieldLabel}>Cognitive level</span>
                                                                        <select
                                                                            value={row.cognitiveLevel}
                                                                            onChange={e => updatePointRow(row.id, 'cognitiveLevel', e.target.value)}
                                                                            aria-label="Bloom's level"
                                                                            className={layout.pointSelect}
                                                                            disabled={readOnly}
                                                                        >
                                                                            <option value="">Select level…</option>
                                                                            {getCognitiveLevelsForIlo(activeIloData).map(lvl => (
                                                                                <option key={lvl} value={lvl}>{lvl}</option>
                                                                            ))}
                                                                        </select>
                                                                    </div>
                                                                    <div className={`${layout.pointField} ${layout.pointFieldActions}`} role="cell">
                                                                        {!readOnly && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => deletePointRow(row.id, `row ${rIdx + 1}`)}
                                                                                title="Remove row"
                                                                                aria-label="Remove row"
                                                                                className={layout.pointDelBtn}
                                                                            >
                                                                                <Trash2 size={14} />
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                        {rows.length === 0 && (
                                                            <div className={layout.pointEmptyRow} role="row">
                                                                <span role="cell">No point breakdown added yet.</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                    {!readOnly && (
                                                        <button
                                                            type="button"
                                                            onClick={() => addPointRow(att.id)}
                                                            className={layout.addRowQuiet}
                                                        >
                                                            <Plus size={14} /> Add point row
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );

                        return filesFirst ? (
                            <>
                                {documentsBlock}
                                {builderBlock}
                            </>
                        ) : (
                            <>
                                {builderBlock}
                                {documentsBlock}
                            </>
                        );
                    })()}
                    </>
                    )}
                    </div>

                    {/* 7. Docked Prev / Next Footer Bar */}
                    <div className={builderStyles.stickyFooterBar}>
                        <div>
                            {prevStep && (
                                <button
                                    type="button"
                                    onClick={handlePrevClick}
                                    className={builderStyles.prevNavBtn}
                                >
                                    <ChevronLeft size={16} />
                                    <span>Previous: {prevStep.label}</span>
                                </button>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={handleNextClick}
                            className={`${builderStyles.nextNavBtn} ${isCurrentStepComplete ? builderStyles.nextNavBtnDone : ''}`}
                        >
                            <span>
                                {isLastStep
                                    ? 'Continue to TOS Summary'
                                    : `Next: ${nextStep?.label || ''}`}
                            </span>
                            <ChevronRight size={16} />
                        </button>
                    </div>
                </div>
            </div>

            {/* Undo Toast */}
            {undoToast && (
                <div className={builderStyles.undoToast} role="status" aria-live="polite">
                    <span>{undoToast.message}</span>
                    <button
                        type="button"
                        className={builderStyles.undoToastBtn}
                        onClick={() => {
                            if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
                            const fn = undoToast.onUndo;
                            setUndoToast(null);
                            if (fn) fn();
                        }}
                    >
                        <RotateCcw size={13} /> Undo
                    </button>
                    <button
                        type="button"
                        className={builderStyles.undoToastClose}
                        aria-label="Dismiss"
                        onClick={() => {
                            if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
                            setUndoToast(null);
                        }}
                    >
                        <X size={14} />
                    </button>
                </div>
            )}

            {showUpload && (
                <UploadModal
                    ilo={activeIloData?.id}
                    co={activeCoData?.co}
                    loading={loading}
                    onClose={() => !loading && setShowUpload(false)}
                    onUpload={handleUpload}
                    onNotice={setModalNotice}
                />
            )}

            {replaceTarget && (
                <UploadModal
                    ilo={activeIloData?.id}
                    co={activeCoData?.co}
                    loading={loading}
                    title="Replace file"
                    subtitle={`${activeCoData?.co} · ${activeIloData?.id} · replacing ${replaceTarget.filename}`}
                    actionLabel="Replace"
                    busyLabel="Replacing…"
                    onClose={() => !loading && setReplaceTarget(null)}
                    onUpload={handleReplace}
                    onNotice={setModalNotice}
                />
            )}

            {previewFile && (
                <AttachmentPreviewModal
                    isOpen={!!previewFile}
                    file={previewFile}
                    allowDownload={false}
                    onClose={() => setPreviewFile(null)}
                />
            )}

            <ConfirmModal
                open={!!deleteTarget}
                tone="destructive"
                title="Delete attachment?"
                message={`Are you sure you want to delete "${deleteTarget?.filename || 'this file'}"? Any point rows linked to this file will also be deleted.`}
                confirmLabel="Delete"
                cancelLabel="Cancel"
                onConfirm={executeDeleteAttachment}
                onCancel={() => setDeleteTarget(null)}
            />

            <ConfirmModal
                open={!!modalNotice}
                tone={modalNotice?.tone || "default"}
                title={modalNotice?.title || "Notice"}
                message={modalNotice?.message || ""}
                confirmLabel="OK"
                cancelLabel={null}
                onConfirm={() => setModalNotice(null)}
                onCancel={() => setModalNotice(null)}
            />

            {showFormatModal && examType === 'Finals' && !readOnly && (() => {
                const isFirstSetup = !finalsFormatConfirmed;
                const formatTabs = [
                    {
                        value: 'written',
                        label: 'Written Exam',
                        desc: 'Individual test items or uploaded exam files for each learning outcome.'
                    },
                    {
                        value: 'output',
                        label: 'Performance / Output',
                        desc: 'One unified project, paper, or presentation with a single scoring rubric.'
                    },
                    {
                        value: 'mixed',
                        label: 'Mixed',
                        desc: 'Written exam for selected outcomes and a unified Performance / Output rubric for the rest.'
                    }
                ];
                const activeTabMeta = formatTabs.find(t => t.value === draftFormat) || formatTabs[0];
                const allModalIlos = (outcomeData || []).flatMap(co => (co.ilos || []).map(ilo => ({ ...ilo, co: co.co })));
                const modalWrittenIlos = allModalIlos.filter(ilo => getIloEffectiveMode('mixed', draftIloModes, ilo) === 'written');
                const modalOutputIlos = allModalIlos.filter(ilo => getIloEffectiveMode('mixed', draftIloModes, ilo) === 'output');
                const modalWrittenPts = modalWrittenIlos.reduce((s, i) => s + (Number(i.items) || 0), 0);
                const modalOutputPts = modalOutputIlos.reduce((s, i) => s + (Number(i.items) || 0), 0);
                const modalMixedValid = draftFormat !== 'mixed' || (modalWrittenIlos.length > 0 && modalOutputIlos.length > 0);

                const toggleDraftIlo = (iloDbId) => {
                    if (!iloDbId) return;
                    setDraftIloModes(prev => {
                        const key = String(iloDbId);
                        const cur = prev?.[key] === 'output' ? 'output' : 'written';
                        const nextVal = cur === 'output' ? 'written' : 'output';
                        const nextMap = { ...(prev || {}), [key]: nextVal };
                        const wCount = allModalIlos.filter(i => getIloEffectiveMode('mixed', nextMap, i) === 'written').length;
                        const oCount = allModalIlos.filter(i => getIloEffectiveMode('mixed', nextMap, i) === 'output').length;
                        if (allModalIlos.length >= 2 && (wCount === 0 || oCount === 0)) return prev;
                        return nextMap;
                    });
                };

                const handleConfirmModal = () => {
                    if (!modalMixedValid) return;
                    const finalModes = draftFormat === 'mixed' ? ensureValidMixedModes(draftIloModes) : draftIloModes;
                    if (onConfirmFinalsFormat) {
                        onConfirmFinalsFormat({ format: draftFormat, nextIloModes: finalModes });
                    } else if (onChangeAssessmentFormat) {
                        onChangeAssessmentFormat(draftFormat);
                    }
                    setShowFormatModal(false);
                };

                return (
                <div
                    onClick={() => { if (!isFirstSetup) setShowFormatModal(false); }}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(15, 23, 42, 0.45)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 1200,
                        padding: 20,
                        boxSizing: 'border-box'
                    }}
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label={isFirstSetup ? 'Choose Finals Assessment Format' : 'Change Finals Format'}
                        style={{
                            background: '#FFFFFF',
                            border: '1px solid #E5E7EB',
                            borderRadius: 12,
                            width: 620,
                            maxWidth: 'calc(100vw - 32px)',
                            maxHeight: 'calc(100dvh - 48px)',
                            display: 'flex',
                            flexDirection: 'column',
                            overflow: 'hidden',
                            boxShadow: '0 20px 48px rgba(0, 0, 0, 0.2)',
                            fontFamily: "var(--font-ui, 'Poppins', sans-serif)"
                        }}
                    >
                        {/* Clean Learning-Plan Style Header */}
                        <div style={{
                            flexShrink: 0,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '18px 24px',
                            borderBottom: '1px solid #E5E7EB',
                            gap: 12
                        }}>
                            <div style={{ fontSize: 16, fontWeight: 700, color: '#18191A', letterSpacing: '-0.01em' }}>
                                {isFirstSetup ? 'Choose Finals Assessment Format' : 'Change Finals Format'}
                            </div>
                            {!isFirstSetup && (
                                <button
                                    type="button"
                                    onClick={() => setShowFormatModal(false)}
                                    aria-label="Close"
                                    style={{
                                        width: 30,
                                        height: 30,
                                        borderRadius: 6,
                                        background: 'transparent',
                                        border: 'none',
                                        cursor: 'pointer',
                                        color: '#64748B',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center'
                                    }}
                                >
                                    <X size={18} />
                                </button>
                            )}
                        </div>

                        {/* Pinned Format Tabs + Center-Aligned Description */}
                        <div style={{
                            flexShrink: 0,
                            padding: '18px 24px 16px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 12,
                            background: '#FFFFFF'
                        }}>
                            <div
                                style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                                    background: '#F1F5F9',
                                    padding: 4,
                                    borderRadius: 9,
                                    gap: 4
                                }}
                                role="tablist"
                                aria-label="Finals Assessment Format"
                            >
                                {formatTabs.map(tab => {
                                    const selected = draftFormat === tab.value;
                                    return (
                                        <button
                                            key={tab.value}
                                            type="button"
                                            role="tab"
                                            aria-selected={selected}
                                            onClick={() => {
                                                setDraftFormat(tab.value);
                                                if (tab.value === 'mixed') {
                                                    setDraftIloModes(prev => ensureValidMixedModes(prev));
                                                }
                                            }}
                                            style={{
                                                width: '100%',
                                                height: 38,
                                                padding: '0 10px',
                                                borderRadius: 7,
                                                border: 'none',
                                                cursor: 'pointer',
                                                fontSize: 13,
                                                fontWeight: selected ? 600 : 500,
                                                textAlign: 'center',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                background: selected ? '#FFFFFF' : 'transparent',
                                                color: selected ? '#18191A' : '#64748B',
                                                boxShadow: selected ? '0 1px 3px rgba(0, 0, 0, 0.09)' : 'none',
                                                transition: 'background 0.14s ease, color 0.14s ease'
                                            }}
                                        >
                                            {tab.label}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Center-aligned description directly below the tabs */}
                            <p style={{
                                margin: '0 auto',
                                maxWidth: 480,
                                textAlign: 'center',
                                fontSize: 13,
                                color: '#475569',
                                lineHeight: 1.5
                            }}>
                                {activeTabMeta.desc}
                            </p>

                            {!isFirstSetup && (questions || []).length > 0 && draftFormat !== effectiveFormat && (
                                <div style={{
                                    textAlign: 'center',
                                    fontSize: 12,
                                    color: '#475569',
                                    background: '#F8FAFC',
                                    border: '1px solid #E2E8F0',
                                    borderRadius: 8,
                                    padding: '7px 12px'
                                }}>
                                    Your existing draft items stay saved if you switch back later.
                                </div>
                            )}

                            {(() => {
                                if (isFirstSetup || !Array.isArray(openComments) || openComments.length === 0) return null;
                                const allIlosList = (outcomeData || []).flatMap(co => (co.ilos || []).map(ilo => ({ ...ilo, co: co.co })));
                                const parkedCount = openComments.filter(c => {
                                    const s = c?.scope || {};
                                    const outSec = s.outputSection || (
                                        s.cognitiveLevel === 'Output Instructions'
                                            ? 'instructions'
                                            : (s.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
                                    );
                                    if (outSec === 'instructions' || outSec === 'rubric') {
                                        return draftFormat === 'written';
                                    }
                                    const rowId = s.assessmentItemId || s.rowId;
                                    if (rowId) {
                                        const item = (questions || []).find(q => String(q.id) === String(rowId));
                                        if (!item) return false;
                                        const isOutItem = item.modeBucket === 'output' || item.itemType === 'output_criterion';
                                        const matchedIlo = allIlosList.find(i =>
                                            (item.iloId && Number(i.iloDbId) === Number(item.iloId)) ||
                                            (i.co === item.co && i.id === item.ilo)
                                        );
                                        if (!matchedIlo) return false;
                                        const nextMode = getIloEffectiveMode(draftFormat, draftIloModes, matchedIlo);
                                        return isOutItem ? nextMode !== 'output' : nextMode === 'output';
                                    }
                                    if (s.fileId || s.filename) {
                                        const att = (attachments || []).find(a =>
                                            (s.fileId && Number(a.id) === Number(s.fileId)) ||
                                            (s.filename && a.filename === s.filename)
                                        );
                                        const matchedIlo = att
                                            ? allIlosList.find(i => Number(i.iloDbId) === Number(att.iloId))
                                            : (s.co && s.ilo ? allIlosList.find(i => i.co === s.co && i.id === s.ilo) : null);
                                        if (!matchedIlo) return false;
                                        const isOutAtt = att?.modeBucket === 'output' || att?.role === 'output_instructions' || att?.role === 'output_rubric';
                                        const nextMode = getIloEffectiveMode(draftFormat, draftIloModes, matchedIlo);
                                        return isOutAtt ? nextMode !== 'output' : nextMode === 'output';
                                    }
                                    if (s.co && s.ilo && s.ilo !== '\u2014' && s.ilo !== '-') {
                                        const matchedIlo = allIlosList.find(i => i.co === s.co && i.id === s.ilo);
                                        if (!matchedIlo) return false;
                                        const curMode = getIloEffectiveMode(effectiveFormat, iloModes, matchedIlo);
                                        const nextMode = getIloEffectiveMode(draftFormat, draftIloModes, matchedIlo);
                                        return curMode !== nextMode;
                                    }
                                    return false;
                                }).length;
                                if (parkedCount === 0) return null;
                                return (
                                    <div style={{
                                        display: 'flex',
                                        alignItems: 'flex-start',
                                        gap: 8,
                                        fontSize: 12,
                                        lineHeight: 1.45,
                                        color: '#92400E',
                                        background: '#FFFBEB',
                                        border: '1px solid #FDE68A',
                                        borderRadius: 8,
                                        padding: '8px 12px'
                                    }}>
                                        <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2, color: '#D97706' }} />
                                        <span>
                                            <strong>{parkedCount} open review {parkedCount === 1 ? 'comment' : 'comments'}</strong>{' '}
                                            {parkedCount === 1 ? 'points' : 'point'} to items in your previous format. You can still resolve {parkedCount === 1 ? 'it' : 'them'} in the Comments panel after switching, or keep that format to edit those items directly.
                                        </span>
                                    </div>
                                );
                            })()}
                        </div>

                        {/* Mixed Split Summary Bar (pinned) + Scrollable Outcome List */}
                        {draftFormat === 'mixed' && (
                            <>
                                <div style={{
                                    flexShrink: 0,
                                    padding: '10px 24px',
                                    background: '#F8FAFC',
                                    borderTop: '1px solid #E5E7EB',
                                    borderBottom: '1px solid #E5E7EB',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    flexWrap: 'wrap',
                                    gap: 10
                                }}>
                                    <span style={{ fontSize: 12.5, fontWeight: 600, color: '#334155' }}>
                                        Assign each outcome
                                    </span>
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 12, fontSize: 12, color: '#475569', fontVariantNumeric: 'tabular-nums' }}>
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#18191A', flexShrink: 0 }} />
                                            <span>Written</span>
                                            <strong style={{ color: '#18191A', fontWeight: 600 }}>{modalWrittenPts} pts</strong>
                                            <span style={{ color: '#94A3B8' }}>({modalWrittenIlos.length})</span>
                                        </span>
                                        <span style={{ width: 1, height: 14, background: '#CBD5E1' }} aria-hidden="true" />
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#4338CA', flexShrink: 0 }} />
                                            <span>Output</span>
                                            <strong style={{ color: '#18191A', fontWeight: 600 }}>{modalOutputPts} pts</strong>
                                            <span style={{ color: '#94A3B8' }}>({modalOutputIlos.length})</span>
                                        </span>
                                    </div>
                                </div>

                                <div style={{
                                    flex: '1 1 auto',
                                    minHeight: 0,
                                    overflowY: 'auto',
                                    overscrollBehavior: 'contain',
                                    padding: '14px 24px 18px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 14,
                                    background: '#FFFFFF'
                                }}>
                                    {(outcomeData || []).map(co => (
                                        <div key={co.co} style={{ display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
                                            <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                                {co.co}
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                                {(co.ilos || []).map(ilo => {
                                                    const isOut = getIloEffectiveMode('mixed', draftIloModes, ilo) === 'output';
                                                    const allowed = getCognitiveLevelsForIlo(ilo);
                                                    const bloom = ilo.bloomLevel || allowed[allowed.length - 1] || '';
                                                    const disableToWritten = isOut && modalOutputIlos.length <= 1;
                                                    const disableToOutput = !isOut && modalWrittenIlos.length <= 1;

                                                    return (
                                                        <div
                                                            key={ilo.iloDbId || ilo.id}
                                                            style={{
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'space-between',
                                                                gap: 14,
                                                                padding: '10px 12px',
                                                                borderRadius: 8,
                                                                border: '1px solid #E2E8F0',
                                                                background: '#FFFFFF'
                                                            }}
                                                        >
                                                            <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                                                                    <span style={{ fontSize: 13, fontWeight: 600, color: '#18191A' }}>{ilo.id}</span>
                                                                    {bloom && (
                                                                        <span style={{ fontSize: 11, fontWeight: 600, color: '#4338CA', background: '#EEF2FF', padding: '1px 8px', borderRadius: 999 }}>
                                                                            {bloom}
                                                                        </span>
                                                                    )}
                                                                    <span style={{ fontSize: 12, fontWeight: 500, color: '#64748B', fontVariantNumeric: 'tabular-nums' }}>
                                                                        {fmtPts(ilo.items || 0)}
                                                                    </span>
                                                                </div>
                                                                {ilo.description && (
                                                                    <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.4 }}>
                                                                        {ilo.description}
                                                                    </div>
                                                                )}
                                                            </div>

                                                            <div
                                                                style={{
                                                                    display: 'grid',
                                                                    gridTemplateColumns: '1fr 1fr',
                                                                    width: 144,
                                                                    background: '#F1F5F9',
                                                                    padding: 3,
                                                                    borderRadius: 7,
                                                                    gap: 2,
                                                                    flexShrink: 0
                                                                }}
                                                                role="group"
                                                                aria-label={`${co.co} ${ilo.id} assessment mode`}
                                                            >
                                                                <button
                                                                    type="button"
                                                                    disabled={disableToWritten}
                                                                    title={disableToWritten ? 'At least 1 Output outcome is required' : 'Assign to Written Exam'}
                                                                    onClick={() => { if (isOut && !disableToWritten) toggleDraftIlo(ilo.iloDbId); }}
                                                                    style={{
                                                                        height: 28,
                                                                        borderRadius: 5,
                                                                        border: 'none',
                                                                        fontSize: 12,
                                                                        fontWeight: !isOut ? 600 : 500,
                                                                        cursor: disableToWritten ? 'not-allowed' : 'pointer',
                                                                        opacity: disableToWritten ? 0.4 : 1,
                                                                        background: !isOut ? '#FFFFFF' : 'transparent',
                                                                        color: !isOut ? '#18191A' : '#64748B',
                                                                        boxShadow: !isOut ? '0 1px 2px rgba(0,0,0,0.08)' : 'none'
                                                                    }}
                                                                >
                                                                    Written
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={disableToOutput}
                                                                    title={disableToOutput ? 'At least 1 Written outcome is required' : 'Assign to Performance / Output'}
                                                                    onClick={() => { if (!isOut && !disableToOutput) toggleDraftIlo(ilo.iloDbId); }}
                                                                    style={{
                                                                        height: 28,
                                                                        borderRadius: 5,
                                                                        border: 'none',
                                                                        fontSize: 12,
                                                                        fontWeight: isOut ? 600 : 500,
                                                                        cursor: disableToOutput ? 'not-allowed' : 'pointer',
                                                                        opacity: disableToOutput ? 0.4 : 1,
                                                                        background: isOut ? '#FFFFFF' : 'transparent',
                                                                        color: isOut ? '#18191A' : '#64748B',
                                                                        boxShadow: isOut ? '0 1px 2px rgba(0,0,0,0.08)' : 'none'
                                                                    }}
                                                                >
                                                                    Output
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </>
                        )}

                        {/* Learning-Plan Style Full-Width 2-Button Footer */}
                        <div
                            style={{
                                flexShrink: 0,
                                display: 'grid',
                                gridTemplateColumns: (isFirstSetup && !onBackToOverview) ? '1fr' : '1fr 1fr',
                                gap: 12,
                                padding: '16px 24px',
                                borderTop: '1px solid #E5E7EB',
                                background: '#FFFFFF'
                            }}
                        >
                            {isFirstSetup ? (
                                onBackToOverview && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowFormatModal(false);
                                            onBackToOverview();
                                        }}
                                        style={{
                                            width: '100%',
                                            height: 42,
                                            borderRadius: 8,
                                            border: '1px solid #18191A',
                                            background: '#FFFFFF',
                                            color: '#18191A',
                                            fontSize: 13.5,
                                            fontWeight: 500,
                                            cursor: 'pointer'
                                        }}
                                    >
                                        Back to Outcome Overview
                                    </button>
                                )
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setShowFormatModal(false)}
                                    style={{
                                        width: '100%',
                                        height: 42,
                                        borderRadius: 8,
                                        border: '1px solid #18191A',
                                        background: '#FFFFFF',
                                        color: '#18191A',
                                        fontSize: 13.5,
                                        fontWeight: 500,
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cancel
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={!modalMixedValid}
                                onClick={handleConfirmModal}
                                style={{
                                    width: '100%',
                                    height: 42,
                                    borderRadius: 8,
                                    border: '1px solid #18191A',
                                    background: '#18191A',
                                    color: '#FFFFFF',
                                    fontSize: 13.5,
                                    fontWeight: 500,
                                    cursor: !modalMixedValid ? 'not-allowed' : 'pointer',
                                    opacity: !modalMixedValid ? 0.5 : 1
                                }}
                            >
                                {isFirstSetup ? 'Confirm & Continue' : 'Save Format'}
                            </button>
                        </div>
                    </div>
                </div>
                );
            })()}
        </div>
    );
};

export default AssessmentsStep;
