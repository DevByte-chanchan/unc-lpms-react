import styles from '../styles/SyllabusSections.module.sass'
import stylesB from '../styles/SyllabusPreview.module.sass';
import {ChevronLeft, Eye, Send, MoreVertical, MessageSquare, Clock, Download, X, AlertTriangle} from 'react-feather';
import React, {useCallback, useEffect, useRef, useState} from "react";
import { createPortal } from "react-dom";
import {Link, useNavigate, useParams, useSearchParams} from "react-router-dom";
import SyllabusPreview from "./SyllabusPreview.jsx";
import Revisions from "./Revisions.jsx";
import {fetchJson} from "../utils/api";
import { shortDate } from '../../../shared/table/DataTable.jsx';
import { isLearningPlanOverdue, isDueToday } from '../../../shared/deadlines.js';
import { buildSyllabusExportFile } from '../../submissions/utils/exportSyllabus.js';
import { apiErrorMessage } from '../../submissions/utils/api.js';
import PDFViewerModal from '../../submissions/components/PDFViewerModal.jsx';
import unclogo from '../../submissions/assets/unclogo.png';
import { alertDialog } from '../../../shared/shell/AppDialog.jsx';
import { Bone, BlockSkeleton, ShimmerProgressBar, SuggestionsListSkeleton } from './LoadingSkeleton.jsx';

import CourseDetails from "./CourseDetails";
import OutcomeAlignment from './OutcomeAlignment';
import ILOs from "./ILOs";
import CriteriaForGrading from "./CriteriaForGrading";
import CourseCoverage from "./CourseCoverage";
import ReferenceSummary from "./ReferenceSummary";


const SyllabusSections = () => {
    const { status, revNum: revisionNum, pcId: offeringID } = useParams();
    const navigate = useNavigate();

    const [searchParams, setSearchParams] = useSearchParams();
    const defaultSection = status === 'returned' ? 'Intended Learning Outcomes' : 'Course Details';
    const selectedSection = searchParams.get('section') || defaultSection;

    const isEditableStatus = status === 'draft' || status === 'returned';
    const isDraftCoverage = status === 'draft' && selectedSection === 'Intended Learning Outcomes';

    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [isRevisionsOpen, setIsRevisionsOpen] = useState(false);
    const [suggestionsModal, setSuggestionsModal] = useState({ isOpen: false, loading: false, data: [] });
    const [infoModal, setInfoModal] = useState({ isOpen: false, loading: false, title: '', message: '' });
    const [exportFile, setExportFile] = useState(null);
    const [exportingPdf, setExportingPdf] = useState(false);
    const exportFileRef = useRef(null);
    exportFileRef.current = exportFile;

    useEffect(() => () => {
        if (exportFileRef.current?.file_url) {
            URL.revokeObjectURL(exportFileRef.current.file_url);
        }
    }, []);

    const closeExportModal = () => {
        if (exportFile?.file_url) URL.revokeObjectURL(exportFile.file_url);
        setExportFile(null);
    };

    const handleExportPdf = async () => {
        if (exportingPdf || !offeringID) return;
        setExportingPdf(true);
        try {
            const logoUrl = new URL(unclogo, window.location.origin).href;
            const file = await buildSyllabusExportFile({
                pcId: offeringID,
                revNum: revisionNum || 1,
                code: courseInfo.code || String(offeringID),
                workflow: null,
                logoUrl,
            });
            setExportFile({
                ...file,
                course_name: file.course_name || courseInfo.name || '',
            });
        } catch (err) {
            console.warn('Export failed:', err);
            alertDialog(`The learning plan could not be exported. ${apiErrorMessage(err, 'Try again.')}`, { title: 'Export failed' });
        } finally {
            setExportingPdf(false);
        }
    };

    // Weekly content validation state (drives Submit button enabled/disabled & hover tooltip)
    const [weeklyValidation, setWeeklyValidation] = useState({
        loading: true,
        data: null,
        error: null
    });
    const [submitTooltipPos, setSubmitTooltipPos] = useState(null);
    const submitBtnRef = useRef(null);

    // Developer bulk import from previous term state
    const [importAllModal, setImportAllModal] = useState({
        isOpen: false,
        importing: false,
        error: ''
    });
    const [iloRefreshKey, setIloRefreshKey] = useState(0);

    const fetchWeeklyValidation = useCallback(async () => {
        if (!offeringID || !revisionNum || !isEditableStatus) {
            setWeeklyValidation({ loading: false, data: null, error: null });
            return;
        }
        setWeeklyValidation(prev => ({ ...prev, loading: true, error: null }));
        try {
            const data = await fetchJson(`/api/courses/${offeringID}/${revisionNum}/weekly-validation`);
            setWeeklyValidation({ loading: false, data, error: null });
        } catch (err) {
            console.error('Failed to validate weekly content:', err);
            setWeeklyValidation({
                loading: false,
                data: null,
                error: err?.message || 'Unable to verify weekly content validity.'
            });
        }
    }, [offeringID, revisionNum, isEditableStatus]);

    useEffect(() => {
        fetchWeeklyValidation();
    }, [fetchWeeklyValidation, selectedSection]);

    useEffect(() => {
        if (!isEditableStatus) return undefined;
        const onFocus = () => fetchWeeklyValidation();
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [fetchWeeklyValidation, isEditableStatus]);

    const invalidSlicesCount = Number(weeklyValidation.data?.invalidSlicesCount || 0);
    const totalSlices = Number(weeklyValidation.data?.totalSlices || 0);
    const unresolvedCommentCount = status === 'returned' ? Number(weeklyValidation.data?.unresolvedCommentCount || 0) : 0;
    const isWeeklyContentValid = Boolean(weeklyValidation.data?.allValid) && unresolvedCommentCount === 0;
    const isSubmitDisabled = weeklyValidation.loading || !isWeeklyContentValid;

    const handleSubmitMouseEnter = () => {
        if (!isSubmitDisabled || !submitBtnRef.current) return;
        const rect = submitBtnRef.current.getBoundingClientRect();
        const tooltipW = 388;
        const vw = window.innerWidth;
        let left = rect.right - tooltipW;
        if (left < 12) left = 12;
        if (left + tooltipW > vw - 12) left = Math.max(12, vw - tooltipW - 12);
        setSubmitTooltipPos({
            top: rect.bottom + 8,
            left
        });
    };

    const handleSubmitMouseLeave = () => {
        setSubmitTooltipPos(null);
    };

    const handleOpenImportAllModal = (e) => {
        e.stopPropagation();
        setIsOpen(false);
        setImportAllModal({ isOpen: true, importing: false, error: '' });
    };

    const handleConfirmImportAll = async () => {
        if (importAllModal.importing) return;
        setImportAllModal(prev => ({ ...prev, importing: true, error: '' }));
        try {
            const res = await fetchJson(`/api/courses/${offeringID}/${revisionNum}/import-previous-all-weeks`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            });
            setImportAllModal({ isOpen: false, importing: false, error: '' });
            setIloRefreshKey(k => k + 1);
            await fetchWeeklyValidation();
            setInfoModal({
                isOpen: true,
                title: 'Previous Term Contents Imported',
                message: res?.message || 'Previous term weekly contents have been imported to all weeks.'
            });
        } catch (err) {
            setImportAllModal(prev => ({
                ...prev,
                importing: false,
                error: err?.message || 'Failed to import previous term weekly contents.'
            }));
        }
    };

    const handleRevisionsClick = async (e) => {
        e.stopPropagation();
        setIsOpen(false);
        const rev = Number(revisionNum || 1);
        if (rev > 1) {
            setIsRevisionsOpen(true);
            return;
        }
        setInfoModal({
            isOpen: true,
            loading: true,
            title: 'Revisions',
            message: ''
        });
        try {
            const res = await fetchJson(`/api/revisions/${offeringID}`);
            const list = Array.isArray(res?.revisions) ? res.revisions : [];
            if (list.length > 1) {
                setInfoModal({ isOpen: false, loading: false, title: '', message: '' });
                setIsRevisionsOpen(true);
            } else {
                setInfoModal({
                    isOpen: true,
                    loading: false,
                    title: 'Revisions',
                    message: 'This learning plan has no revisions yet. It is the first submission.'
                });
            }
        } catch (err) {
            setInfoModal({
                isOpen: true,
                loading: false,
                title: 'Revisions',
                message: 'This learning plan has no revisions yet. It is the first submission.'
            });
        }
    };

    const handleSuggestionsClick = async (e) => {
        e.stopPropagation();
        setIsOpen(false);
        setSuggestionsModal({ isOpen: true, loading: true, data: [] });
        try {
            const res = await fetchJson(`/api/comments/suggestions/${offeringID}`);
            const suggestions = Array.isArray(res?.suggestions) ? res.suggestions : [];
            setSuggestionsModal({
                isOpen: true,
                loading: false,
                data: suggestions
            });
        } catch (err) {
            console.error('Failed to load suggestions:', err);
            setSuggestionsModal({
                isOpen: true,
                loading: false,
                data: []
            });
        }
    };

    // Submission Modal States
    const [submitPhase, setSubmitPhase] = useState('IDLE');

    const handleSectionChange = (e) => {
        setSearchParams({ section: e.target.value });
    };

    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef(null);

    const toggleMenu = (event) => {
        event.stopPropagation();
        setIsOpen(prev => !prev);
    };

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
                setIsOpen(false);
            }
        };
        const handleEscape = (event) => {
            if (event.key === 'Escape') setIsOpen(false);
        };

        if (isOpen) {
            document.addEventListener('click', handleClickOutside);
            document.addEventListener('keydown', handleEscape);
        }

        return () => {
            document.removeEventListener('click', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [isOpen]);

    // Document identity (course code / title / deadline) for the header breadcrumb
    const [courseInfoLoading, setCourseInfoLoading] = useState(Boolean(offeringID && revisionNum));
    const [courseInfo, setCourseInfo] = useState({ code: '', name: '', deadline: null, deadlineDate: null, classesStartDate: null, overdueDate: null, overdueAt: null, approvedAt: null });
    useEffect(() => {
        if (!offeringID || !revisionNum) {
            setCourseInfoLoading(false);
            return undefined;
        }
        let mounted = true;
        setCourseInfoLoading(true);
        fetchJson(`/api/course-details/${offeringID}/${revisionNum}`)
            .then((data) => {
                if (mounted) {
                    setCourseInfo({
                        code: data?.code ?? '',
                        name: data?.name ?? '',
                        deadline: data?.deadline ?? null,
                        deadlineDate: data?.deadlineDate ?? null,
                        classesStartDate: data?.classesStartDate ?? null,
                        overdueDate: data?.overdueDate ?? null,
                        overdueAt: data?.overdueAt ?? null,
                        approvedAt: data?.approvedAt ?? null,
                    });
                }
            })
            .catch((err) => console.error('Failed to load course identity:', err))
            .finally(() => {
                if (mounted) setCourseInfoLoading(false);
            });
        return () => { mounted = false; };
    }, [offeringID, revisionNum]);

    const statusLabel = status ? String(status).charAt(0).toUpperCase() + String(status).slice(1) : '';
    const isPlanApproved = String(status || '').toLowerCase() === 'approved' || Boolean(courseInfo.approvedAt);
    const isPlanOverdue = isLearningPlanOverdue(courseInfo, isPlanApproved);
    const isPlanDueToday = isDueToday(courseInfo.deadline || courseInfo.deadlineDate, isPlanApproved);
    const planDueLabel = courseInfo.deadlineDate ? shortDate(courseInfo.deadlineDate) : '';
    const classesStartLabel = courseInfo.classesStartDate ? shortDate(courseInfo.classesStartDate) : '';

    // Same sections, order and visibility rules as the former dropdown
    const sectionTabs = [
        { value: 'Course Details', label: 'Course Details' },
        { value: 'Course and Program Outcome Alignment', label: 'Course and Program Outcome Alignment' },
        ...((status === 'approved' || status === 'pending') ? [
            { value: 'Course Coverage', label: 'Course Coverage' },
            { value: 'References Summary', label: 'References' }
        ] : []),
        ...((status === 'draft' || status === 'returned') ? [
            { value: 'Intended Learning Outcomes', label: 'Course Coverage' }
        ] : []),
        { value: 'Criteria for Grading', label: 'Criteria for Grading' }
    ];

    // --- Submission Logic (direct submit on confirm, no 5s waiting animation) ---
    // Before the confirm dialog: the server's submit rules (an industry consultant, grading weights that total 100%
    // per term) and whether the plan is late, which needs the instructor's reason (GET /assignments/:pcId/submit-check).
    const [submitCheck, setSubmitCheck] = useState(null);
    const handleInitialSubmitClick = async () => {
        if (isSubmitDisabled) return;
        setSubmitTooltipPos(null);
        setSubmitCheck(null);
        setSubmitPhase('CHECKING');
        const checkRes = await fetchJson(`/api/assignments/${offeringID}/submit-check`).catch(() => null);
        setSubmitCheck(checkRes);
        setSubmitPhase('CONFIRM');
    };
    const blockers = submitCheck?.blockers || [];

    const cancelSubmission = () => {
        setSubmitPhase('IDLE');
    };

    const executeFinalSubmission = async () => {
        setSubmitPhase('SUBMITTING');
        try {
            await fetchJson(`/api/submit-learning-plan/${offeringID}/${revisionNum}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({})
            });

            setSubmitPhase('DONE');

            setTimeout(() => {
                navigate('/');
            }, 1500);

        } catch (error) {
            console.error("Error during submission:", error);
            cancelSubmission();
            alert(`Failed to submit the learning plan: ${error.message}`);
        }
    };

    const confirmSubmission = () => {
        executeFinalSubmission();
    };


    return (
        <div className={styles.container}>
            <div className={styles.studioShell}>
            <nav className={styles.nav04} aria-label="Learning plan sections">
                {/* Tier 1: Document identity + primary actions */}
                <div className={styles.nav04Top}>
                    <div className={styles.nav04Crumb}>
                        <Link to={`/`} className={styles.btnBackSquare} title="Back to Learning Plans" aria-label="Back to Learning Plans">
                            <ChevronLeft size={15} strokeWidth={1.85}/>
                        </Link>
                        <div className={styles.crumbText}>
                            {courseInfoLoading && !courseInfo.code && !courseInfo.name ? (
                                <>
                                    <Bone w={76} h={15} inline />
                                    <Bone w={210} h={15} inline style={{ marginLeft: 4 }} />
                                </>
                            ) : (
                                <>
                                    {courseInfo.code && <span className={styles.crumbCode}>{courseInfo.code}</span>}
                                    {courseInfo.code && courseInfo.name && <span className={styles.crumbSep}>/</span>}
                                    {courseInfo.name && <span className={styles.crumbTitle} title={courseInfo.name}>{courseInfo.name}</span>}
                                </>
                            )}
                            {statusLabel && (
                                <span className={`${styles.statusPill} ${styles[`statusPill_${String(status).toLowerCase()}`] || ''}`}>
                                    {statusLabel}
                                </span>
                            )}
                            {!isPlanApproved && isPlanOverdue && (
                                <span
                                    className={`${styles.statusPill} ${styles.statusPill_overdue}`}
                                    title={classesStartLabel ? `Overdue — classes started ${classesStartLabel}${planDueLabel ? ` (submission was due ${planDueLabel})` : ''}` : 'Past start of classes'}
                                >
                                    <AlertTriangle size={11} aria-hidden="true" />
                                    {classesStartLabel ? `Overdue · Classes started ${classesStartLabel}` : 'Overdue'}
                                </span>
                            )}
                            {!isPlanApproved && !isPlanOverdue && planDueLabel && (
                                <span
                                    className={`${styles.statusPill} ${isPlanDueToday ? styles.statusPill_dueToday : styles.statusPill_due}`}
                                    title={classesStartLabel ? `Submit by ${planDueLabel} (1 week before classes start on ${classesStartLabel}; remaining 1 week is for approval)` : `Submission deadline: ${planDueLabel}`}
                                >
                                    <Clock size={11} aria-hidden="true" />
                                    {isPlanDueToday ? `Submit today · ${planDueLabel}` : `Submit by ${planDueLabel}`}
                                </span>
                            )}
                        </div>
                    </div>

                    <div className={styles.nav04Actions}>
                        {isPlanApproved && (
                            <button
                                type="button"
                                onClick={handleExportPdf}
                                disabled={exportingPdf}
                                className={styles.btnGhost}
                                title="Export Learning Plan"
                            >
                                <Download size={14} strokeWidth={1.85}/>
                                {exportingPdf ? 'Exporting…' : 'Export'}
                            </button>
                        )}
                        {(status === 'draft' || status === 'returned') &&
                            <>
                                <button type="button" onClick={() => setIsPreviewOpen(true)} className={styles.btnGhost}>
                                    <Eye size={14} strokeWidth={1.85}/>
                                    Preview
                                </button>

                                <div
                                    ref={submitBtnRef}
                                    className={styles.submitWrapper}
                                    onMouseEnter={handleSubmitMouseEnter}
                                    onMouseLeave={handleSubmitMouseLeave}
                                >
                                    <button
                                        type="button"
                                        className={`${styles.btnSubmit} ${isSubmitDisabled ? styles.submitDisabled : ''}`}
                                        onClick={handleInitialSubmitClick}
                                        aria-disabled={isSubmitDisabled}
                                    >
                                        <Send size={14} strokeWidth={1.85}/>
                                        Submit
                                    </button>
                                </div>
                            </>
                        }

                        <div
                            ref={dropdownRef}
                            className={`${styles.moreWrap} ${isOpen ? styles.open : ''}`}
                            onKeyDown={(e) => {
                                if (e.key === 'Escape' && isOpen) {
                                    e.stopPropagation();
                                    setIsOpen(false);
                                    dropdownRef.current?.querySelector('button')?.focus();
                                }
                            }}
                        >
                            <button
                                type="button"
                                className={styles.btnMore}
                                onClick={toggleMenu}
                                title="More options"
                                aria-label="More actions"
                                aria-haspopup="menu"
                                aria-expanded={isOpen}
                            >
                                <MoreVertical strokeWidth={1.85} size={15}/>
                            </button>

                            {isOpen && (
                                <div className={styles.morePopover} role="menu">
                                    <div className={styles.popoverHeader}>More Tools</div>
                                    <button type="button" role="menuitem" className={styles.popoverItem} onClick={handleSuggestionsClick}>
                                        <span className={styles.popoverIconBox}><MessageSquare strokeWidth={1.85} size={14}/></span>
                                        <span className={styles.popoverText}>
                                            <span className={styles.popoverTitle}>Future Suggestion</span>
                                            <span className={styles.popoverSub}>Feedback for upcoming terms</span>
                                        </span>
                                    </button>
                                    <button type="button" role="menuitem" className={styles.popoverItem} onClick={handleRevisionsClick}>
                                        <span className={styles.popoverIconBox}><Clock strokeWidth={1.85} size={14}/></span>
                                        <span className={styles.popoverText}>
                                            <span className={styles.popoverTitle}>Revisions</span>
                                            <span className={styles.popoverSub}>Compare saved snapshots</span>
                                        </span>
                                    </button>
                                    {isDraftCoverage && (
                                        <button
                                            type="button"
                                            role="menuitem"
                                            className={styles.popoverItem}
                                            onClick={handleOpenImportAllModal}
                                            disabled={!weeklyValidation.data?.hasPreviousTerm}
                                            title={
                                                weeklyValidation.data?.hasPreviousTerm
                                                    ? `Import previous term weekly contents (${weeklyValidation.data?.previousSource?.termLabel || 'Previous Term'}) to all weeks`
                                                    : 'No previous term offering found for this course'
                                            }
                                        >
                                            <span className={styles.popoverIconBox}><Download strokeWidth={1.85} size={14}/></span>
                                            <span className={styles.popoverText}>
                                                <span className={styles.popoverTitle}>Import Previous Contents <span className={styles.devBadge}>DEV</span></span>
                                                <span className={styles.popoverSub}>Import into all weeks</span>
                                            </span>
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Tier 2: full-label section tab rail */}
                <div className={styles.nav04Bottom} role="tablist" aria-label="Learning plan section">
                    {sectionTabs.map((tab) => (
                        <button
                            key={tab.value}
                            type="button"
                            role="tab"
                            aria-selected={selectedSection === tab.value}
                            className={`${styles.railTab} ${selectedSection === tab.value ? styles.railTabActive : ''}`}
                            onClick={() => handleSectionChange({ target: { value: tab.value } })}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </nav>

            <div className={`${styles['dynamic-sections']} ${stylesB.syllabusSkin}`}>
                {selectedSection === 'Course Details' &&
                    <CourseDetails offeringID={offeringID} revisionNum={revisionNum} stylesB={stylesB} fetchJson={fetchJson} isReadOnly={!(status === 'draft' || status === 'returned')} />
                }

                {selectedSection === 'Course and Program Outcome Alignment' &&
                    <OutcomeAlignment offeringID={offeringID} revisionNum={revisionNum} styles={styles} stylesB={stylesB} fetchJson={fetchJson} isReadOnly={!(status === 'draft' || status === 'returned')} />
                }

                {selectedSection === 'Intended Learning Outcomes' && (
                    <ILOs key={iloRefreshKey} offeringID={offeringID} revisionNum={revisionNum} status={status} styles={styles} fetchJson={fetchJson} />
                )}

                {selectedSection === 'Criteria for Grading' && (
                    <CriteriaForGrading offeringID={offeringID} revisionNum={revisionNum} status={status} styles={styles} stylesB={stylesB} fetchJson={fetchJson} isReadOnly={!(status === 'draft' || status === 'returned')} />
                )}

                {selectedSection === 'Course Coverage' && (
                    <CourseCoverage offeringID={offeringID} revisionNum={revisionNum} status={status} selectedSection={selectedSection} styles={styles} stylesB={stylesB} fetchJson={fetchJson} />
                )}

                {selectedSection === 'References Summary' && (
                    <ReferenceSummary offeringID={offeringID} revisionNum={revisionNum} status={status} selectedSection={selectedSection} styles={styles} stylesB={stylesB} fetchJson={fetchJson} />
                )}
            </div>
            </div>

            <SyllabusPreview isOpen={isPreviewOpen} onClose={() => setIsPreviewOpen(false)} />

            <Revisions isOpen={isRevisionsOpen} onClose={() => setIsRevisionsOpen(false)} pcId={offeringID} revNum={revisionNum} />

            {/* Disabled Submit Hover Card Portal */}
            {submitTooltipPos && isSubmitDisabled && createPortal(
                <div
                    className={styles.submitTooltipPortal}
                    style={{ top: submitTooltipPos.top, left: submitTooltipPos.left }}
                    role="tooltip"
                >
                    <div className={styles.submitTooltipHeader}>
                        <div className={styles.submitTooltipTitleWrap}>
                            <span className={styles.submitTooltipTitle}>Submit Requirements</span>
                            <span className={styles.submitTooltipCaption}>
                                Complete all weekly slices before submitting
                            </span>
                        </div>
                        {!weeklyValidation.loading && !weeklyValidation.error && totalSlices > 0 && (
                            <span
                                className={`${styles.submitTooltipCount} ${invalidSlicesCount === 0 ? styles.submitTooltipCountDone : ''}`}
                            >
                                {totalSlices - invalidSlicesCount}/{totalSlices} ready
                            </span>
                        )}
                    </div>

                    {!weeklyValidation.loading && !weeklyValidation.error && totalSlices > 0 && (
                        <div className={styles.submitProgressTrack} aria-hidden="true">
                            <div
                                className={styles.submitProgressFill}
                                style={{
                                    width: `${Math.round(((totalSlices - invalidSlicesCount) / totalSlices) * 100)}%`
                                }}
                            />
                        </div>
                    )}

                    {weeklyValidation.loading ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
                            <Bone w="100%" h={32} radius={8} />
                            <Bone w="100%" h={38} radius={8} />
                            <Bone w="100%" h={38} radius={8} />
                            <Bone w="100%" h={38} radius={8} />
                        </div>
                    ) : weeklyValidation.error ? (
                        <p className={styles.submitTooltipError}>
                            {weeklyValidation.error}
                        </p>
                    ) : (
                        <>
                            {Array.isArray(weeklyValidation.data?.groups) && weeklyValidation.data.groups.length > 0 && (() => {
                                const allGroups = weeklyValidation.data.groups;
                                const orientGroup = allGroups.find((g) => g.isOrientation);
                                const coGroups = allGroups.filter((g) => !g.isOrientation);
                                const orientWeek = orientGroup?.weeks?.[0] || null;
                                const orientMissing = Array.isArray(orientWeek?.invalidColumns) ? orientWeek.invalidColumns : [];

                                return (
                                    <div className={styles.submitGroupsWrap}>
                                        {orientGroup && orientWeek && (
                                            <div
                                                className={`${styles.submitOrientCard} ${orientWeek.isValid ? styles.submitCardValid : styles.submitCardInvalid}`}
                                            >
                                                <div className={styles.submitOrientLeft}>
                                                    <span
                                                        className={`${styles.submitStatusDot} ${orientWeek.isValid ? styles.dotValid : styles.dotInvalid}`}
                                                    />
                                                    <span className={styles.submitOrientLabel}>Course Orientation</span>
                                                </div>
                                                <span
                                                    className={`${styles.submitWeekChip} ${orientWeek.isValid ? styles.chipValid : styles.chipInvalid}`}
                                                >
                                                    W1
                                                    {!orientWeek.isValid && orientMissing.length > 0 && orientMissing.length < 3
                                                        ? ` · ${orientMissing.join(', ')}`
                                                        : (orientWeek.isValid ? ' · Done' : ' · Empty')}
                                                </span>
                                            </div>
                                        )}

                                        <div className={styles.submitCoBoard}>
                                            {coGroups.map((group) => {
                                                const weeksList = Array.isArray(group.weeks) ? group.weeks : [];
                                                const validCount = weeksList.filter((w) => w.isValid).length;
                                                const totalCount = weeksList.length;
                                                const isGroupDone = totalCount > 0 && validCount === totalCount;
                                                const invalidWeeks = weeksList.filter((w) => !w.isValid);
                                                const partialHint = invalidWeeks.length > 0 && invalidWeeks.length <= 2
                                                    ? invalidWeeks
                                                        .map((w) => {
                                                            const cols = Array.isArray(w.invalidColumns) && w.invalidColumns.length > 0 && w.invalidColumns.length < 3
                                                                ? ` (${w.invalidColumns.join(', ')})`
                                                                : '';
                                                            return `W${w.weekNumber}${cols}`;
                                                        })
                                                        .join(' · ')
                                                    : '';

                                                return (
                                                    <div
                                                        key={group.key}
                                                        className={`${styles.submitCoRow} ${isGroupDone ? styles.submitCardValid : styles.submitCardInvalid}`}
                                                    >
                                                        <div className={styles.submitCoRowTop}>
                                                            <div className={styles.submitCoTitleGroup}>
                                                                <span className={styles.submitCoLabel}>
                                                                    {String(group.label || '').replace(/^CO\s+/i, 'CO')}
                                                                </span>
                                                                <span
                                                                    className={`${styles.submitCoFraction} ${isGroupDone ? styles.fractionValid : styles.fractionInvalid}`}
                                                                >
                                                                    {validCount}/{totalCount}
                                                                </span>
                                                            </div>
                                                            <div className={styles.submitWeekChipsGrid}>
                                                                {weeksList.map((w) => (
                                                                    <span
                                                                        key={w.week_id || w.weekNumber}
                                                                        className={`${styles.submitWeekChip} ${w.isValid ? styles.chipValid : styles.chipInvalid}`}
                                                                    >
                                                                        <span
                                                                            className={`${styles.submitChipDot} ${w.isValid ? styles.dotValid : styles.dotInvalid}`}
                                                                        />
                                                                        <span>W{w.weekNumber}</span>
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                        {partialHint && (
                                                            <div className={styles.submitCoHint}>
                                                                Needs completion: {partialHint}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}

                            {unresolvedCommentCount > 0 && (
                                <div className={styles.submitTooltipCommentWarn}>
                                    <span className={styles.submitWarnDot} />
                                    <span>
                                        <strong>{unresolvedCommentCount}</strong> unresolved review {unresolvedCommentCount === 1 ? 'comment' : 'comments'} must be addressed before resubmitting.
                                    </span>
                                </div>
                            )}

                            <div className={styles.submitTooltipFooter}>
                                <span className={styles.submitLegendItem}>
                                    <span className={`${styles.submitStatusDot} ${styles.dotValid}`} />
                                    Complete
                                </span>
                                <span className={styles.submitLegendItem}>
                                    <span className={`${styles.submitStatusDot} ${styles.dotInvalid}`} />
                                    Incomplete
                                </span>
                                <span className={styles.submitFooterTip}>
                                    Open any red week tile in Course Coverage
                                </span>
                            </div>
                        </>
                    )}
                </div>,
                document.body
            )}

            {/* Developer Bulk Import Confirmation Modal */}
            {importAllModal.isOpen && (
                <div
                    className={styles.submitOverlay}
                    onClick={() => !importAllModal.importing && setImportAllModal({ isOpen: false, importing: false, error: '' })}
                >
                    <div className={styles.submitModal} onClick={(e) => e.stopPropagation()}>
                        <div className={styles.submitModalHeader}>
                            Import Previous Term Contents (All Weeks)
                        </div>
                        <div className={styles.submitModalBody}>
                            <p style={{ margin: '0 0 10px 0' }}>
                                This developer action will import and save previous term weekly contents
                                {weeklyValidation.data?.previousSource?.termLabel
                                    ? ` from ${weeklyValidation.data.previousSource.termLabel} (Rev ${weeklyValidation.data.previousSource.revision_number})`
                                    : ''}
                                {' '}into <strong>all weeks</strong> (Course Orientation and Weeks 1–16) of this draft learning plan.
                            </p>
                            <p style={{ margin: 0, fontSize: '12.5px', color: '#64748b' }}>
                                Topics &amp; Subtopics, TLAs &amp; Assessments, and Weekly References will be mapped and assigned directly to the database for every matching week. Existing contents on those weeks will be replaced.
                            </p>
                            {importAllModal.error && (
                                <div style={{
                                    marginTop: '12px',
                                    padding: '8px 10px',
                                    borderRadius: '6px',
                                    background: '#fef2f2',
                                    border: '1px solid #fecaca',
                                    color: '#b91c1c',
                                    fontSize: '12.5px'
                                }}>
                                    {importAllModal.error}
                                </div>
                            )}
                        </div>
                        <div className={styles.submitModalActions}>
                            <button
                                type="button"
                                className={styles.btnCancelPlain}
                                disabled={importAllModal.importing}
                                onClick={() => setImportAllModal({ isOpen: false, importing: false, error: '' })}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className={styles.btnConfirmDark}
                                disabled={importAllModal.importing}
                                onClick={handleConfirmImportAll}
                            >
                                {importAllModal.importing ? 'Importing...' : 'Confirm & Import All'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Info / Notice Modal */}
            {infoModal.isOpen && (
                <div className={styles.submitOverlay} onClick={() => !infoModal.loading && setInfoModal({ isOpen: false, loading: false, title: '', message: '' })}>
                    <div className={styles.submitModal} onClick={(e) => e.stopPropagation()}>
                        <div className={styles.submitModalHeader}>
                            {infoModal.title}
                        </div>
                        <div className={styles.submitModalBody}>
                            {infoModal.loading ? (
                                <BlockSkeleton rows={2} />
                            ) : (
                                infoModal.message
                            )}
                        </div>
                        {!infoModal.loading && (
                            <div className={styles.submitModalActions}>
                                <button
                                    className={styles.btnConfirmDark}
                                    onClick={() => setInfoModal({ isOpen: false, loading: false, title: '', message: '' })}
                                >
                                    Close
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Industry Consultant Future Suggestions Modal */}
            {suggestionsModal.isOpen && (
                <div className={styles.submitOverlay} onClick={() => setSuggestionsModal({ isOpen: false, loading: false, data: [] })}>
                    <div className={styles.suggestionModalBox} onClick={(e) => e.stopPropagation()}>
                        <div className={styles.submitModalHeader} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span>Future Suggestions</span>
                            <button
                                type="button"
                                className="app-icon-close"
                                aria-label="Close"
                                onClick={() => setSuggestionsModal({ isOpen: false, loading: false, data: [] })}
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <div className={styles.suggestionModalBody}>
                            <p style={{ margin: '0 0 12px 0', fontSize: '12.5px', color: '#6b7280' }}>
                                Industry consultant recommendations for future use (to be applied next school year/term):
                            </p>
                            {suggestionsModal.loading ? (
                                <SuggestionsListSkeleton count={3} />
                            ) : suggestionsModal.data.length === 0 ? (
                                <div style={{ padding: '24px 14px', textAlign: 'center', color: '#64748b', fontSize: '13px', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #e2e8f0' }}>
                                    This learning plan has no suggestions yet.
                                </div>
                            ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '50vh', overflowY: 'auto' }}>
                                    {suggestionsModal.data.map(item => (
                                        <div key={item.id} style={{
                                            background: '#f8fafc',
                                            border: '1px solid #e2e8f0',
                                            borderRadius: '8px',
                                            padding: '12px'
                                        }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                    <span style={{ fontWeight: 600, fontSize: '13px', color: '#1e293b' }}>{item.commenterName}</span>
                                                    <span style={{ fontSize: '11px', color: '#b45309', background: '#fef3c7', padding: '1px 6px', borderRadius: '4px', fontWeight: 500 }}>{item.commenterRole}</span>
                                                </div>
                                                <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                                                    {new Date(item.date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}
                                                </span>
                                            </div>
                                            <div style={{ fontSize: '11.5px', color: '#475569', marginBottom: '6px' }}>
                                                <strong>Target:</strong> {item.targetTitle} {item.weekNumber ? `(Week ${item.weekNumber})` : ''}
                                            </div>
                                            <div style={{ fontSize: '12.5px', color: '#1e293b', fontStyle: 'italic', background: '#ffffff', padding: '8px 10px', borderRadius: '4px', borderLeft: '3px solid #f59e0b' }}>
                                                "{item.message}"
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div className={styles.submitModalActions}>
                            <button
                                type="button"
                                className={styles.btnConfirmDark}
                                onClick={() => setSuggestionsModal({ isOpen: false, loading: false, data: [] })}
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* --- Custom Submission Modals --- */}
            {submitPhase !== 'IDLE' && (
                <div className={styles.submitOverlay}>

                    {/* Checking Submit Readiness Phase */}
                    {submitPhase === 'CHECKING' && (
                        <div className={styles.submitModal}>
                            <div className={styles.submitModalHeader}>
                                Checking Submission Readiness
                            </div>
                            <div className={styles.submitModalBody}>
                                <BlockSkeleton rows={3} />
                            </div>
                        </div>
                    )}

                    {/* Confirmation Phase */}
                    {submitPhase === 'CONFIRM' && (
                        <div className={styles.submitModal}>
                            <div className={styles.submitModalHeader}>
                                Submit Learning Plan
                            </div>
                            {blockers.length > 0 ? (
                                <div className={styles.submitModalBody}>
                                    This learning plan cannot be submitted yet:
                                    <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: '#b91c1c' }}>
                                        {blockers.map((b) => <li key={b} style={{ marginBottom: 4 }}>{b}</li>)}
                                    </ul>
                                </div>
                            ) : (
                                <div className={styles.submitModalBody}>
                                    Are you sure you want to finalize and submit this learning plan for review? You will no longer be able to edit it unless it is returned.
                                    {/* A late plan can still be submitted: it is marked Overdue, and the Program Head may issue a
                                        Notice to Explain (no explanation is asked here; team decision, Dec 2026). */}
                                    {submitCheck?.late && (
                                        <span style={{ display: 'block', marginTop: 12, color: '#b91c1c', fontWeight: 500 }}>
                                            Overdue: this plan is {submitCheck.daysLate} day{submitCheck.daysLate === 1 ? '' : 's'} late (due {submitCheck.dueDate}). You can still submit it; it is marked late, and your Program Head may issue a Notice to Explain.
                                        </span>
                                    )}
                                </div>
                            )}
                            <div className={styles.submitModalActions}>
                                <button type="button" className={styles.btnCancelPlain} onClick={() => setSubmitPhase('IDLE')}>{blockers.length ? 'Close' : 'Cancel'}</button>
                                {blockers.length === 0 && (
                                    <button type="button" className={styles.btnConfirmDark} onClick={confirmSubmission}>Yes, Submit</button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Submitting / Loading Phase */}
                    {submitPhase === 'SUBMITTING' && (
                        <div className={styles.submitModal}>
                            <div className={styles.submitModalHeader}>
                                Submitting Learning Plan
                            </div>
                            <div className={styles.submitModalBody}>
                                <ShimmerProgressBar
                                    label="Processing submission..."
                                    sublabel="Sending your learning plan for review"
                                />
                            </div>
                        </div>
                    )}

                    {/* Done Phase */}
                    {submitPhase === 'DONE' && (
                        <div className={styles.submitModal} role="alertdialog" aria-labelledby="lp-submit-done-title" aria-describedby="lp-submit-done-text">
                            <div className={styles.successBody}>
                                <div className={styles.successIconRing} aria-hidden="true">
                                    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="5 12.5 10 17.5 19 7" />
                                    </svg>
                                </div>
                                <h3 id="lp-submit-done-title" className={styles.successTitle}>Learning plan submitted</h3>
                                <p id="lp-submit-done-text" className={styles.successText}>
                                    It has been sent for review. You'll be notified when it is approved or returned.
                                </p>
                                <button type="button" className={styles.successPrimaryBtn} onClick={() => navigate('/')} autoFocus>
                                    Back to Assigned Learning Plans
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
            {exportFile && (
                <PDFViewerModal
                    file={exportFile}
                    kind="Syllabus"
                    onClose={closeExportModal}
                />
            )}
        </div>
    )
}

export default SyllabusSections;
