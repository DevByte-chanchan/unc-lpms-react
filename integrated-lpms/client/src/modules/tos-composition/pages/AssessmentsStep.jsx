import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import {
    X, FileText, Plus, ChevronDown, ChevronUp, ChevronLeft, ChevronRight,
    Upload, Trash2, ExternalLink, RefreshCw, Edit3, Paperclip, AlertCircle, RotateCcw,
    CheckCircle, MessageCircle
} from "react-feather";
import { useSearchParams } from "react-router-dom";
import layout from "../styles/QuestionCognitiveMapping.module.sass";
import builderStyles from "../styles/AssessmentBuilder.module.sass";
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
import AiAlignmentPanel, { AlignmentStatusPill } from '../components/AiAlignmentPanel.jsx';
import { classifyAssessmentTool, getAllowedCognitiveLevels, isObjectiveItemType } from '../utils/assessmentTool.js';
import {
    computeLocalIloChecks,
    computeIloContentHash,
    computeFileContentHash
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
                                <div style={{ fontSize: 12, color: '#6B7280', marginTop: 4 }}>PDF, DOCX, Spreadsheets, Images, or Text (up to 18 MB for AI check)</div>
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
                        style={{ padding: '8px 22px', borderRadius: 6, border: '1px solid #19282C', background: '#19282C', color: '#fff', fontSize: 14, fontWeight: 500, cursor: (!file || loading) ? 'not-allowed' : 'pointer', opacity: (!file || loading) ? 0.5 : 1 }}
                    >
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
    readOnly = false,
    targetScope = null,
    commentsOpen = false,
    openCommentsByIlo = {},
    onAttachmentsChange = () => {}
}) => {
    const scopeId = pcOfferingId || courseCode;
    const [, setSearchParams] = useSearchParams();
    const [attachments, setAttachments] = useState([]);
    const [attsLoaded, setAttsLoaded] = useState(false);
    const [internalSelectedIlo, setInternalSelectedIlo] = useState(null);
    const selectedIlo = controlledSelectedIlo !== undefined ? controlledSelectedIlo : internalSelectedIlo;
    const setSelectedIlo = onSelectIlo || setInternalSelectedIlo;
    const [loading, setLoading] = useState(false);
    const itemRefs = useRef({});
    const rightScrollRef = useRef(null);
    const undoTimerRef = useRef(null);

    useEffect(() => {
        if (rightScrollRef.current) {
            rightScrollRef.current.scrollTop = 0;
        }
    }, [selectedIlo?.co, selectedIlo?.ilo]);

    const flatIlos = useMemo(() => {
        if (!outcomeData || !outcomeData.length) return [];
        return outcomeData.flatMap(co => (co.ilos || []).map(ilo => ({ co: co.co, ilo: ilo.id, iloDbId: ilo.iloDbId })));
    }, [outcomeData]);

    useEffect(() => {
        if (outcomeData && outcomeData.length > 0 && outcomeData[0].ilos && outcomeData[0].ilos.length > 0) {
            const stillExists = selectedIlo && outcomeData.some(c => c.co === selectedIlo.co && c.ilos.some(i => i.id === selectedIlo.ilo));
            if (!stillExists) {
                setSelectedIlo({ co: outcomeData[0].co, ilo: outcomeData[0].ilos[0].id });
            }
        }
    }, [outcomeData, selectedIlo]);

    const lastHandledTargetTsRef = useRef(null);

    useEffect(() => {
        if (!targetScope) return;
        const targetKey = targetScope._ts || JSON.stringify({
            co: targetScope.co,
            ilo: targetScope.ilo,
            itemId: targetScope.itemId,
            cognitiveLevel: targetScope.cognitiveLevel
        });
        if (lastHandledTargetTsRef.current === targetKey) return;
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
            setSelectedIlo({ co: targetCo, ilo: targetIlo });
        }
    }, [targetScope, questions]);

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
    const [offFormatConfirm, setOffFormatConfirm] = useState(null);
    const [offFormatUnlockedByIlo, setOffFormatUnlockedByIlo] = useState({});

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
            setAlignmentByIlo(prev => ({ ...nextIloMap, ...prev }));
            setFileAlignmentById(prev => ({ ...nextFileMap, ...prev }));
        }).catch(console.error);
        return () => { cancelled = true; };
    }, [courseCode, examType, outcomeData]);

    const activeCoData = outcomeData?.find(c => c.co === selectedIlo?.co);
    const activeIloData = activeCoData?.ilos?.find(i => i.id === selectedIlo?.ilo);

    const getCognitiveLevelsForIlo = (iloId) => getAllowedCognitiveLevels(iloId);

    // Compute Tier 1 local checks (Scoring, COAEP, Bloom, Completeness) + content hash for EVERY ILO synchronously
    const { localChecksByIloKey, contentHashByIloKey } = useMemo(() => {
        const map = {};
        const hashes = {};
        (outcomeData || []).forEach(co => {
            (co.ilos || []).forEach(ilo => {
                const key = `${co.co}|${ilo.id}`;
                const bItems = (questions || []).filter(q =>
                    q.source === 'builder' &&
                    ((q.co === co.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
                );
                const fRows = (questions || []).filter(q =>
                    q.source !== 'builder' &&
                    ((q.co === co.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
                );
                const referencedTaskAttIds = new Set();
                bItems.forEach(b => {
                    if (b.details?.instructionAttachmentId) referencedTaskAttIds.add(Number(b.details.instructionAttachmentId));
                    if (b.details?.rubricAttachmentId) referencedTaskAttIds.add(Number(b.details.rubricAttachmentId));
                });
                const iloAtts = attachments.filter(a =>
                    Number(a.iloId) === Number(ilo.iloDbId) &&
                    (!a.role || a.role === 'assessment' || referencedTaskAttIds.has(Number(a.id)))
                );
                map[key] = computeLocalIloChecks({
                    iloData: ilo,
                    toolInfo: classifyAssessmentTool(ilo.assessmentTool, ilo.id),
                    allowedLevels: getAllowedCognitiveLevels(ilo.id),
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
    }, [outcomeData, questions, attachments]);

    const addPointRow = (attachmentId) => {
        if (readOnly || !activeCoData || !activeIloData) return;
        const coName = activeCoData.co;
        const iloName = activeIloData.id;
        const iloTarget = Number(activeIloData.items) || 0;
        const defaultLevel = getCognitiveLevelsForIlo(iloName)[0] || '';
        setQuestions(prev => {
            const allocated = prev
                .filter(q => (q.co === coName && q.ilo === iloName) || (activeIloData.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId)))
                .reduce((s, q) => s + (Number(q.points) || 0), 0);
            const unallocated = Math.max(0, iloTarget - allocated);
            return [...prev, {
                id: uid(),
                co: coName,
                ilo: iloName,
                iloId: activeIloData.iloDbId,
                source: 'file',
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
        const toolInfo = classifyAssessmentTool(iloObj.assessmentTool, iloObj.id);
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
                assessmentTool: toolInfo.toolName,
                allowedCognitiveLevels: getCognitiveLevelsForIlo(iloObj.id),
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
            const defaultLevel = getCognitiveLevelsForIlo(iloName)[0] || '';

            if (hasOrphans) {
                setQuestions(prev => {
                    let currentAllocated = prev
                        .filter(q => !isOrphan(q) && ((q.co === coName && q.ilo === iloName) || (activeIloData.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId))))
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
                            attachmentId: att.id,
                            points: pts || q.points || '',
                            co: q.co || coName,
                            ilo: q.ilo || iloName
                        };
                    });

                    const totalNow = updated
                        .filter(q => (q.co === coName && q.ilo === iloName) || (activeIloData.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId)))
                        .reduce((s, q) => s + (Number(q.points) || 0), 0);

                    if (totalNow < iloTarget) {
                        const rem = iloTarget - totalNow;
                        return [...updated, {
                            id: uid(),
                            co: coName,
                            ilo: iloName,
                            iloId: activeIloData.iloDbId,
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
                        .filter(q => (q.co === coName && q.ilo === iloName) || (activeIloData.iloDbId && Number(q.iloId) === Number(activeIloData.iloDbId)))
                        .reduce((s, q) => s + (Number(q.points) || 0), 0);
                    const unallocated = Math.max(0, iloTarget - allocated);
                    return [...prev, {
                        id: uid(),
                        co: coName,
                        ilo: iloName,
                        iloId: activeIloData.iloDbId,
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
        try {
            await deleteAttachment(scopeId, examType, att.id);
            const next = attachments.filter(a => a.id !== att.id);
            setAttachments(next);
            onAttachmentsChange(next);
            setQuestions(prev => prev.filter(q => Number(q.attachmentId) !== Number(att.id)));
            setFileAlignmentById(prev => {
                const copy = { ...prev };
                delete copy[att.id];
                return copy;
            });
        } catch {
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

    const totalRequired = (outcomeData || []).reduce((s, co) => s + (co.ilos || []).reduce((is, ilo) => is + (ilo.items || 0), 0), 0);
    const totalCurrent = Object.values(localChecksByIloKey).reduce((s, c) => s + c.allocated, 0);
    const isOverflow = totalCurrent > totalRequired;

    const attachmentsById = useMemo(() => {
        const map = {};
        (attachments || []).forEach(a => { map[Number(a.id)] = a; });
        return map;
    }, [attachments]);

    const activeBuilderItems = (questions || []).filter(q =>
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
        Number(a.iloId) === Number(activeIloData?.iloDbId) &&
        (!a.role || a.role === 'assessment' || activeReferencedTaskAttIds.has(Number(a.id)))
    );
    const activeAttachments = activeAllAttachments.filter(a => !a.role || a.role === 'assessment');
    const activeQuestionItems = activeBuilderItems.filter(q => isObjectiveItemType(q.itemType));
    const activeTaskItems = activeBuilderItems.filter(q => !isObjectiveItemType(q.itemType));
    const activeFileRows = (questions || []).filter(q =>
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
        coaep: { status: 'aligned', note: '' },
        bloom: { status: 'aligned', note: '' },
        completeness: { complete: false, issueCount: 0, issues: [], itemIssuesById: {}, fileIssuesById: {} }
    };

    const docAttachmentIdSet = new Set(attachments.filter(a => !a.role || a.role === 'assessment').map(a => Number(a.id)));
    const orphanRowCount = !attsLoaded ? 0 : (questions || []).filter(q => q.source !== 'builder' && Number(q.iloId) === Number(activeIloData?.iloDbId) && !docAttachmentIdSet.has(Number(q.attachmentId))).length;
    const activeRequired = activeIloData?.items || 0;
    const activeToolInfo = classifyAssessmentTool(activeIloData?.assessmentTool, activeIloData?.id);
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

    const handleReorderItem = (itemId, delta) => {
        if (readOnly || !delta) return;
        setQuestions(prev => {
            const idx = prev.findIndex(q => q.id === itemId);
            if (idx === -1) return prev;
            const target = prev[idx];
            const isObj = isObjectiveItemType(target.itemType);
            const sameScopeIndices = [];
            prev.forEach((q, i) => {
                if (
                    q.source === 'builder' &&
                    q.co === target.co &&
                    q.ilo === target.ilo &&
                    isObjectiveItemType(q.itemType) === isObj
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

    // All configured rubrics across the entire TOS (for independent copy into any task)
    const tosRubricSources = useMemo(() => {
        const out = [];
        (outcomeData || []).forEach(co => {
            (co.ilos || []).forEach(ilo => {
                const iloTasks = (questions || []).filter(q =>
                    q.source === 'builder' &&
                    !isObjectiveItemType(q.itemType) &&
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
    }, [outcomeData, questions, activeCoData?.co, activeIloData?.id]);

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
                assessmentTool: activeToolInfo.toolName,
                allowedCognitiveLevels: getCognitiveLevelsForIlo(activeIloData.id),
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

    const handleIloKeyDown = (e, coName, iloName) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const curIdx = flatIlos.findIndex(x => x.co === coName && x.ilo === iloName);
        if (curIdx === -1) return;
        const targetIdx = e.key === 'ArrowDown' ? Math.min(flatIlos.length - 1, curIdx + 1) : Math.max(0, curIdx - 1);
        const target = flatIlos[targetIdx];
        if (target) {
            setSelectedIlo({ co: target.co, ilo: target.ilo });
            const key = `${target.co}-${target.ilo}`;
            itemRefs.current[key]?.focus();
        }
    };

    const curIloIdx = flatIlos.findIndex(x => x.co === selectedIlo?.co && x.ilo === selectedIlo?.ilo);
    const prevIlo = curIloIdx > 0 ? flatIlos[curIloIdx - 1] : null;
    const isLastIlo = curIloIdx !== -1 && curIloIdx === flatIlos.length - 1;
    const nextIlo = !isLastIlo && curIloIdx !== -1 ? flatIlos[curIloIdx + 1] : null;

    const handlePrevClick = () => {
        if (!prevIlo) return;
        setSelectedIlo({ co: prevIlo.co, ilo: prevIlo.ilo });
    };

    const handleNextClick = () => {
        if (isLastIlo) {
            setSearchParams(prev => {
                const next = new URLSearchParams(prev);
                next.set('section', 'TOS Summary');
                return next;
            });
        } else if (nextIlo) {
            setSelectedIlo({ co: nextIlo.co, ilo: nextIlo.ilo });
        }
    };

    const budgetPct = activeRequired > 0 ? Math.min(100, (activeLocal.allocated / activeRequired) * 100) : 0;
    const builtPct = activeRequired > 0 ? Math.min(100, (activeLocal.builderPts / activeRequired) * 100) : 0;
    const filesPct = activeRequired > 0 ? Math.min(100 - builtPct, (activeLocal.filePts / activeRequired) * 100) : 0;

    return (
        <div className={layout.assessmentsShell}>
            <div className={layout.mobileSelectWrap}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase', marginBottom: 6 }}>
                    Select ILO
                </label>
                <select
                    value={`${selectedIlo?.co}-${selectedIlo?.ilo}`}
                    onChange={e => {
                        const [co, ilo] = e.target.value.split('-');
                        setSelectedIlo({ co, ilo });
                    }}
                    className={layout.mobileSelect}
                >
                    {(outcomeData || []).map(co => (
                        <optgroup key={co.co} label={co.co}>
                            {(co.ilos || []).map(ilo => {
                                const loc = localChecksByIloKey[`${co.co}|${ilo.id}`];
                                return (
                                    <option key={`${co.co}-${ilo.id}`} value={`${co.co}-${ilo.id}`}>
                                        {co.co} · {ilo.id} ({loc?.allocated || 0}/{ilo.items} pts)
                                    </option>
                                );
                            })}
                        </optgroup>
                    ))}
                </select>
            </div>

            <div className={`${layout.twoColLayout} ${commentsOpen ? layout.twoColLayoutStacked : ''}`}>
                {/* Left ILO navigation (collapses into compact horizontal strip when Comments panel is open) */}
                {commentsOpen ? (() => {
                    const activeCoObj = activeCoData || outcomeData?.[0];
                    return (
                    <div className={layout.compactIloBar} aria-label="ILO Point Tracker">
                        <div className={layout.compactCoSwitcher} role="tablist" aria-label="Course outcomes">
                            {(outcomeData || []).map(co => {
                                const isCoActive = activeCoObj?.co === co.co;
                                const coUsed = (co.ilos || []).reduce((s, ilo) => s + (localChecksByIloKey[`${co.co}|${ilo.id}`]?.allocated || 0), 0);
                                const coTarget = (co.ilos || []).reduce((s, ilo) => s + (Number(ilo.items) || 0), 0);
                                const coOver = coUsed > coTarget;
                                return (
                                    <button
                                        key={co.co}
                                        type="button"
                                        role="tab"
                                        aria-selected={isCoActive}
                                        title={`${co.co} (${coUsed}/${coTarget} pts) · ${co.description}`}
                                        onClick={() => {
                                            if (!isCoActive && co.ilos?.length) {
                                                setSelectedIlo({ co: co.co, ilo: co.ilos[0].id });
                                            }
                                        }}
                                        className={`${layout.compactCoTab} ${isCoActive ? layout.compactCoTabActive : ''}`}
                                    >
                                        <span>{co.co}</span>
                                        <span className={`${layout.compactCoPts} ${coOver ? layout.railCountOver : ''}`}>{coUsed}/{coTarget}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <div className={layout.compactIloTabs} role="tablist" aria-label="Intended learning outcomes">
                            {(activeCoObj?.ilos || []).map(ilo => {
                                const co = activeCoObj;
                                const isSelected = selectedIlo?.co === co.co && selectedIlo?.ilo === ilo.id;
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
                                const key = `${co.co}-${ilo.id}`;
                                const tooltipParts = [`${used} of ${ilo.items} pts`];
                                if (overBy > 0) tooltipParts.push(`over by ${overBy}`);
                                else if (used < ilo.items) tooltipParts.push(`${ilo.items - used} remaining`);
                                if (openCommentCount > 0) tooltipParts.push(`${openCommentCount} open ${openCommentCount === 1 ? 'comment' : 'comments'}`);
                                return (
                                    <button
                                        key={key}
                                        ref={el => { itemRefs.current[key] = el; }}
                                        type="button"
                                        role="tab"
                                        aria-selected={isSelected}
                                        aria-current={isSelected ? 'true' : undefined}
                                        onClick={() => setSelectedIlo({ co: co.co, ilo: ilo.id })}
                                        onKeyDown={e => handleIloKeyDown(e, co.co, ilo.id)}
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
                            })}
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

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, flex: 1, overflowY: 'auto', paddingRight: 2 }}>
                        {(outcomeData || []).map(co => (
                            <div key={co.co} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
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
                                        const isSelected = selectedIlo?.co === co.co && selectedIlo?.ilo === ilo.id;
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
                                        const tool = classifyAssessmentTool(ilo.assessmentTool, ilo.id);
                                        const key = `${co.co}-${ilo.id}`;
                                        const builderNoun = (n) => tool.mode === 'rubric' ? (n === 1 ? 'task' : 'tasks') : (n === 1 ? 'question' : 'questions');
                                        const tooltipParts = [];
                                        if (openCommentCount > 0) tooltipParts.push(`${openCommentCount} open ${openCommentCount === 1 ? 'comment' : 'comments'}`);
                                        if (overBy > 0) tooltipParts.push(`Exceeds target by ${fmtPts(overBy)} (${used} of ${ilo.items} pts)`);
                                        else if (remBy > 0) tooltipParts.push(`${fmtPts(remBy)} remaining (${used} of ${ilo.items} pts)`);
                                        if (incBuilder > 0) tooltipParts.push(`${incBuilder} ${builderNoun(incBuilder)} incomplete`);
                                        if (incFiles > 0) tooltipParts.push(`${incFiles} ${incFiles === 1 ? 'file' : 'files'} missing points or labels`);
                                        if (aiSt === 'mismatch') tooltipParts.push('Alignment mismatch');
                                        const navTooltip = tooltipParts.length > 0
                                            ? `${co.co} · ${ilo.id}: ${tooltipParts.join(' · ')}`
                                            : `${co.co} · ${ilo.id} — ${tool.toolName} (${used} of ${ilo.items} pts)`;
                                        const showFlag = overBy > 0 || hasIssues || aiSt === 'mismatch';
                                        const flagBad = overBy > 0 || aiSt === 'mismatch';
                                        return (
                                            <button
                                                key={key}
                                                ref={el => { itemRefs.current[key] = el; }}
                                                type="button"
                                                aria-current={isSelected ? 'true' : undefined}
                                                onClick={() => setSelectedIlo({ co: co.co, ilo: ilo.id })}
                                                onKeyDown={e => handleIloKeyDown(e, co.co, ilo.id)}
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
                </div>
                )}

                {/* Right content area */}
                <div className={layout.rightContent}>
                    <div ref={rightScrollRef} className={layout.rightScrollBody}>
                    {/* 1. Compact ILO Header: Title + COAEP pill + Alignment trigger */}
                    <div data-ilo-header={`${activeCoData?.co}|${activeIloData?.id}`} className={builderStyles.iloTopRow}>
                        <div className={builderStyles.iloTopLeft}>
                            <h3 className={builderStyles.iloTitleText}>
                                {activeCoData?.co} · {activeIloData?.id}
                            </h3>
                            {activeIloData && (
                                <span
                                    className={`${builderStyles.coaepPill} ${
                                        activeToolInfo.mode === 'rubric'
                                            ? builderStyles.coaepPillRubric
                                            : activeToolInfo.mode === 'mixed'
                                                ? builderStyles.coaepPillMixed
                                                : builderStyles.coaepPillObjective
                                    }`}
                                    title={`${activeToolInfo.shortLabel} — ${activeToolInfo.expectedHint}`}
                                >
                                    {activeToolInfo.toolName}
                                </span>
                            )}
                        </div>
                        {activeIloData && (
                            <div className={builderStyles.iloTopRight}>
                                <AlignmentStatusPill
                                    state={activeAlignmentState}
                                    isOutdated={isAlignmentOutdated}
                                    disabled={!activeLocal.hasAnyContent && !activeAlignmentState?.result}
                                    disabledTitle="Add a question, task, or upload a file first"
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
                                        <span className={builderStyles.budgetPiece}>
                                            <span className={builderStyles.swatchBuilt} />
                                            Written <strong>{activeLocal.builderPts}</strong>
                                        </span>
                                        <span className={builderStyles.budgetPlus}>+</span>
                                        <span className={builderStyles.budgetPiece}>
                                            <span className={builderStyles.swatchFiles} />
                                            Files <strong>{activeLocal.filePts}</strong>
                                        </span>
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
                                    const bNoun = activeToolInfo.mode === 'mixed'
                                        ? (incB === 1 ? 'item is' : 'items are')
                                        : activeToolInfo.mode === 'rubric'
                                            ? (incB === 1 ? 'task is' : 'tasks are')
                                            : (incB === 1 ? 'question is' : 'questions are');
                                    const alertParts = [
                                        activeLocal.coaep.status !== 'aligned' ? activeLocal.coaep.note : null,
                                        activeLocal.bloom.status !== 'aligned' ? activeLocal.bloom.note : null,
                                        incB > 0 ? `${incB} ${bNoun} incomplete` : null,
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

                    {/* 4. Progressive Disclosure Work Sections (active mode first, unused mode as a calm 1-line bar) */}
                    {(() => {
                        const mode = activeToolInfo.mode;
                        const unlocked = offFormatUnlockedByIlo[activeIloKey] || {};
                        const showQuestions = mode === 'objective' || mode === 'mixed' || activeQuestionItems.length > 0 || unlocked.objective;
                        const showTasks = mode === 'rubric' || mode === 'mixed' || activeTaskItems.length > 0 || unlocked.rubric;
                        const questionsOffFormat = mode === 'rubric';
                        const tasksOffFormat = mode === 'objective';
                        const filesFirst = activeAttachments.length > 0 && activeBuilderItems.length === 0;

                        const renderBuilderSection = (secMode, items, offFormat) => {
                            const isCompactEmpty = filesFirst && items.length === 0;
                            return (
                            <div
                                key={secMode}
                                role="region"
                                className={builderStyles.workSection}
                                style={isCompactEmpty ? { marginTop: 12, marginBottom: 12 } : undefined}
                                aria-label={secMode === 'rubric' ? 'Tasks' : 'Questions'}
                            >
                                {!isCompactEmpty && (
                                <div className={builderStyles.sectionHeader}>
                                    <div className={builderStyles.sectionHeaderLeft}>
                                        <Edit3 size={15} className={builderStyles.sectionIcon} />
                                        <h4 className={builderStyles.sectionTitle}>
                                            {secMode === 'rubric' ? 'Tasks' : 'Questions'}
                                        </h4>
                                        {items.length > 0 && (
                                            <span className={builderStyles.sectionCount}>{items.length}</span>
                                        )}
                                        {offFormat && (
                                            <span className={builderStyles.offFormatPill} title={`COAEP specifies ${activeToolInfo.toolName}`}>
                                                Off-COAEP
                                            </span>
                                        )}
                                    </div>
                                    {!readOnly && !offFormat && mode === 'objective' && !showTasks && (
                                        <button
                                            type="button"
                                            className={builderStyles.offFormatLinkBtn}
                                            onClick={() => setOffFormatConfirm('rubric')}
                                        >
                                            + Need a non-objective task?
                                        </button>
                                    )}
                                    {!readOnly && !offFormat && mode === 'rubric' && !showQuestions && (
                                        <button
                                            type="button"
                                            className={builderStyles.offFormatLinkBtn}
                                            onClick={() => setOffFormatConfirm('objective')}
                                        >
                                            + Need an objective question?
                                        </button>
                                    )}
                                </div>
                                )}

                                <AssessmentBuilder
                                    coData={activeCoData}
                                    iloData={activeIloData}
                                    topicsList={topicsList}
                                    toolInfo={activeToolInfo}
                                    sectionMode={secMode}
                                    isOffFormatSection={offFormat}
                                    compactEmpty={isCompactEmpty}
                                    allowedLevels={getCognitiveLevelsForIlo(activeIloData?.id)}
                                    builderItems={items}
                                    tosRubricSources={tosRubricSources}
                                    allIloAllocated={activeLocal.allocated}
                                    iloTargetPoints={activeRequired}
                                    itemIssuesById={activeLocal.completeness.itemIssuesById}
                                    attachmentsById={attachmentsById}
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
                                    onUndoableAction={triggerUndoToast}
                                />
                            </div>
                            );
                        };

                        const builderBlock = (
                            <>
                                {showQuestions && renderBuilderSection('objective', activeQuestionItems, questionsOffFormat)}
                                {showTasks && renderBuilderSection('rubric', activeTaskItems, tasksOffFormat)}
                            </>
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
                                                className={`${layout.fileCard} ${isZeroPts ? layout.fileCardWarn : ''}`}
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
                                                        {fileAiState && (
                                                            <AlignmentStatusPill
                                                                compact
                                                                state={fileAiState}
                                                                isOutdated={isFileOutdated}
                                                                onClick={() => {
                                                                    if (isFileOutdated) runFileAlignmentCheck(att, activeCoData, activeIloData);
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
                                                                    key={row.id}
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
                                                                            {getCognitiveLevelsForIlo(activeIloData?.id).map(lvl => (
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
                    </div>

                    {/* 7. Docked Prev / Next Footer Bar */}
                    <div className={builderStyles.stickyFooterBar}>
                        <div>
                            {prevIlo && (
                                <button
                                    type="button"
                                    onClick={handlePrevClick}
                                    className={builderStyles.prevNavBtn}
                                >
                                    <ChevronLeft size={16} />
                                    <span>Previous: {prevIlo.co} · {prevIlo.ilo}</span>
                                </button>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={handleNextClick}
                            className={`${builderStyles.nextNavBtn} ${activeLocal.completeness.complete ? builderStyles.nextNavBtnDone : ''}`}
                        >
                            <span>{isLastIlo ? 'Continue to TOS Summary' : `Next: ${nextIlo?.co} · ${nextIlo?.ilo}`}</span>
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
                open={!!offFormatConfirm}
                tone="default"
                title={offFormatConfirm === 'rubric' ? 'Add a non-objective task?' : 'Add an objective question?'}
                message={`This ILO's syllabus COAEP specifies "${activeToolInfo.toolName}". Adding ${offFormatConfirm === 'rubric' ? 'a non-objective task' : 'an objective question'} will be flagged as Off-COAEP for the Program Head to review. Continue anyway?`}
                confirmLabel="Add section"
                cancelLabel="Cancel"
                onConfirm={() => {
                    const targetMode = offFormatConfirm;
                    setOffFormatConfirm(null);
                    setOffFormatUnlockedByIlo(prev => ({
                        ...prev,
                        [activeIloKey]: { ...(prev[activeIloKey] || {}), [targetMode]: true }
                    }));
                }}
                onCancel={() => setOffFormatConfirm(null)}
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
        </div>
    );
};

export default AssessmentsStep;
