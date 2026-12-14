import styles from '../styles/SyllabusSections.module.sass'
import {ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Trash2, CheckCircle, RotateCcw, Download, Clock, AlertTriangle, Send, MessageSquare, Plus, Eye, X, Check, Lock, Sliders} from 'react-feather';
import { Bone, Loading, ShimmerProgressBar, TosWorkspaceSkeleton } from './LoadingSkeleton.jsx';
import React, {useCallback, useEffect, useRef, useState} from "react";
import {useNavigate, useSearchParams, useLocation, useParams} from "react-router-dom";
import layout from "../styles/TosSections.module.sass";
// Header design shared with the Learning Plan (composition) so both look the same.
import nav from "../../composition/styles/SyllabusSections.module.sass";
import tosNav from "../styles/TosNav.module.sass";
import { RevisionsModalShell, RevisionAccordion, RevisionTimeline } from "../../../shared/revisions/RevisionsModal.jsx";
import previewLayout from "../styles/TosPreview.module.sass";
import TOSPreview from "../pages/TosPreview.jsx";
import TOSSummary from "../pages/TosSummary.jsx";
import AssessmentsStep, { AutoResizeTextarea } from "../pages/AssessmentsStep.jsx";
import AssessmentOutput from "./AssessmentOutput.jsx";
import OutcomeOverviewTable from "./OutcomeOverviewTable.jsx";
import DocumentViewerModal from "./DocumentViewerModal.jsx";
import ConfirmModal from "./ConfirmModal.jsx";
import TosSuccessModal from "./TosSuccessModal.jsx";
import { buildTosExportFiles, revokeExportFiles } from '../utils/exportTos.js';
import { getAllowedCognitiveLevels } from '../utils/assessmentTool.js';
import {
    distributeCoPointsByHours,
    distributeIloPointsByHoursAndPct,
    buildPresetIloModes,
    getIloEffectiveMode,
    filterActiveModeItems
} from '../utils/bloomUtils.js';
import { isBuilderItemComplete, validateBuilderItem, trimBlankMcChoices, validateOutputAssessment } from '../utils/localAlignment.js';
import {
    ALIGNMENT_TAG_OPTIONS,
    ALIGNMENT_TAG_LABELS,
    ALIGNMENT_TAG_FULL,
    encodeCommentType,
    parseCommentType,
    normalizeAlignmentTag
} from '../utils/alignmentComment.js';
import { fetchOutcomes, fetchItems, saveOutcomes, saveItems, fetchCourseWithStatus, updateCourse, updateStatus, fetchStatus, fetchComments, createComment, deleteComment, resolveComment, fetchAttachments, ACTIVE_PERIOD } from '../services/api.js';
import { useAuth } from '../../../shared/AuthContext.jsx';
import { initialsOf } from '../../../shared/initials.js';
import { isTosOverdue } from '../../../shared/deadlines.js';

const BLOOM_LEVELS = [
    'Remembering', 'Understanding', 'Applying',
    'Analyzing', 'Evaluating', 'Creating'
];

const TosSections = ({role = 'instructor'}) => {

    const [questions, setQuestions] = useState([]);
    const [attachments, setAttachments] = useState([]);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [docFile, setDocFile] = useState(null);
    const [pendingDoc, setPendingDoc] = useState(null);
    const [exportingDoc, setExportingDoc] = useState(false);
    const buildRef = useRef(0);
    const docFileRef = useRef(null);
    docFileRef.current = docFile;
    useEffect(() => () => { revokeExportFiles(docFileRef.current); }, []);

    const closeDoc = useCallback(() => {
        setDocFile((f) => { revokeExportFiles(f); return null; });
    }, []);
    const cancelPendingDoc = useCallback(() => {
        buildRef.current += 1;
        setPendingDoc(null);
    }, []);
    const [assessmentMode] = useState("question");
    const [expandedCOs, setExpandedCOs] = useState(new Set());
    const [expandedILOs, setExpandedILOs] = useState(new Set());
    const [viewMode, setViewMode] = useState('normal');
    const [lastClickedItemId, setLastClickedItemId] = useState(null);
    const [viewItemsTarget, setViewItemsTarget] = useState(null);
    const [navTargetScope, setNavTargetScope] = useState(null);
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { user: authUser } = useAuth();
    const isDean = role === 'dean';
    const isProgramHead = role === 'program-head' || role === 'dean';
    const reviewerBasePath = isDean ? '/dean/tos' : '/program-head/tos';
    const [phSection, setPhSection] = useState('Table of Specifications Report');
    const location = useLocation();
    const { pcOfferingId: rawOfferingId, code: legacyCode } = useParams();
    const pcOfferingId = Number(rawOfferingId || location.state?.pcOfferingId) || null;
    const fromCourseCode = location.state?.courseCode || legacyCode || '';
    const fromCourseName = location.state?.courseName || '';
    const fromStatus = location.state?.tosStatus || 'draft';
    const [courseCodeState, setCourseCodeState] = useState(fromCourseCode);
    const courseCode = courseCodeState || String(pcOfferingId || '');
    const [effectiveStatus, setEffectiveStatus] = useState(fromStatus);
    const [isPastTerm, setIsPastTerm] = useState(Boolean(location.state?.isPastTerm));
    const [periodLock, setPeriodLock] = useState(null);
    const [accessError, setAccessError] = useState(null);
    const [courseDateAssigned, setCourseDateAssigned] = useState(null);
    const [deadline, setDeadline] = useState(null);
    const isPeriodLocked = Boolean(!isProgramHead && periodLock?.locked);
    const readOnly = !isProgramHead && (isPastTerm || isPeriodLocked || effectiveStatus === 'pending' || effectiveStatus === 'approved');
    const isReturnedView = isProgramHead && effectiveStatus === 'returned';
    const isInstructorReturned = !isProgramHead && !isPastTerm && !isPeriodLocked && effectiveStatus === 'returned';
    const defaultSection = isProgramHead || isPastTerm || effectiveStatus === 'pending' || effectiveStatus === 'approved'
        ? 'Table of Specifications Report'
        : effectiveStatus === 'returned'
            ? 'Assessments'
            : 'Outcome Overview';
    const selectedSection = isProgramHead ? phSection : (searchParams.get('section') || defaultSection);
    const getDefaultOutlines = () => [
        {
            co: "CO1",
            description: "Course Outcome 1",
            topics: [],
            totalHours: 20,
            totalPercentage: 100,
            totalPoints: 20,
            ilos: [
                { id: "ILO1", description: "ILO1", hours: 4, percentage: 20, items: 4 },
                { id: "ILO2", description: "ILO2", hours: 6, percentage: 30, items: 6 },
                { id: "ILO3", description: "ILO3", hours: 10, percentage: 50, items: 10 }
            ]
        },
        {
            co: "CO2",
            description: "Course Outcome 2",
            topics: [],
            totalHours: 20,
            totalPercentage: 100,
            totalPoints: 30,
            ilos: [
                { id: "ILO1", description: "ILO1", hours: 4, percentage: 20, items: 6 },
                { id: "ILO2", description: "ILO2", hours: 6, percentage: 30, items: 9 },
                { id: "ILO3", description: "ILO3", hours: 10, percentage: 50, items: 15 }
            ]
        }
    ];
    const courseName = location.state?.courseName || '';
    const fromExamType = location.state?.examType || searchParams.get('period') || ACTIVE_PERIOD;
    const fromSchoolYear = location.state?.schoolYear || String(new Date().getFullYear());
    const fromSemester = location.state?.semester || '1st Semester';
    const [courseNameState, setCourseName] = useState(courseName);
    const [semesterState, setSemesterState] = useState(fromSemester);
    const [schoolYearState, setSchoolYearState] = useState(fromSchoolYear);
    const [assessmentName, setAssessmentName] = useState('');
    const assessmentNameRef = useRef(assessmentName);
    assessmentNameRef.current = assessmentName;
    const [assessmentFormat, setAssessmentFormat] = useState('written');
    const [iloModes, setIloModes] = useState({});
    const [formatModalTrigger, setFormatModalTrigger] = useState(0);
    const [outputSpec, setOutputSpec] = useState({});
    const assessmentFormatRef = useRef(assessmentFormat);
    assessmentFormatRef.current = assessmentFormat;
    const iloModesRef = useRef(iloModes);
    iloModesRef.current = iloModes;
    const outputSpecRef = useRef(outputSpec);
    outputSpecRef.current = outputSpec;
    const effectiveFormat = (fromExamType === 'Finals' && ['written', 'output', 'mixed'].includes(assessmentFormat))
        ? assessmentFormat
        : 'written';
    const [selectedIlo, setSelectedIlo] = useState(null);
    const [draftSaveState, setDraftSaveState] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
    const [autoSaveTick, setAutoSaveTick] = useState(0);
    const draftSaveTimerRef = useRef(null);
    const inFlightSaveRef = useRef(null);
    const mountedRef = useRef(true);
    const [isDirty, setIsDirty] = useState(false);
    const isDirtyRef = useRef(false);
    isDirtyRef.current = isDirty;
    const initialLoadSettledRef = useRef(false);
    const outcomesLoadedRef = useRef(false);
    const itemsLoadedRef = useRef(false);
    const questionsRef = useRef(questions);
    questionsRef.current = questions;
    const defaultRows = getDefaultOutlines();

    const [rows, setRows] = useState(defaultRows);
    const rowsRef = useRef(rows);
    rowsRef.current = rows;
    const [tosTotalPoints, setTosTotalPoints] = useState('');
    const [tosTotalError, setTosTotalError] = useState('');
    const tosTotalErrorRef = useRef('');
    tosTotalErrorRef.current = tosTotalError;
    const [dataLoaded, setDataLoaded] = useState(false);
    const [outcomesLoaded, setOutcomesLoaded] = useState(false);
    const [initialLoadSettled, setInitialLoadSettled] = useState(false);
    const loadedScopeRef = useRef('');
    const editSeqRef = useRef(0);
    const [actionError, setActionError] = useState('');

    useEffect(() => {
        const key = `${pcOfferingId || ''}|${fromExamType || ''}`;
        if (loadedScopeRef.current && loadedScopeRef.current !== key) {
            if (draftSaveTimerRef.current) {
                clearTimeout(draftSaveTimerRef.current);
                draftSaveTimerRef.current = null;
            }
            setDataLoaded(false);
            setOutcomesLoaded(false);
            setInitialLoadSettled(false);
            setTosTotalPoints('');
            setQuestions([]);
            setComments([]);
            setAttachments([]);
            setAssessmentFormat('written');
            setIloModes({});
            setOutputSpec({ title: '', instructionMode: 'text', instructions: '', instructionAttachmentId: null, scoringMethod: 'analytic', rubricAttachmentId: null, scaleLevels: 3 });
            setEffectiveStatus(fromStatus || 'draft');
            setIsPastTerm(Boolean(location.state?.isPastTerm));
            setPeriodLock(null);
            setAccessError(null);
            setCourseDateAssigned(null);
            setReturnCount(0);
            setReturnDates([]);
            setStatusTimestamps({ createdAt: null, submittedAt: null, returnedAt: null, approvedAt: null });
            setDeadline(null);
            setOverdueAt(null);
            setSelectedIlo(null);
            setIsDirty(false);
            setDraftSaveState('idle');
            setAutoSaveTick(0);
            setTosTotalError('');
            setActionError('');
            setCourseCodeState(fromCourseCode || '');
            setCourseName(fromCourseName || '');
            setAssessmentName(`${fromExamType} Examination`);
            outcomesLoadedRef.current = false;
            itemsLoadedRef.current = false;
            initialLoadSettledRef.current = false;
        }
        loadedScopeRef.current = key;
    }, [pcOfferingId, fromExamType]);
    const [errorFields, setErrorFields] = useState({});
    const [exportErrors, setExportErrors] = useState({ outcomeOverview: [], assessmentMapping: [], tosSummary: [] });
    const [showExportErrorModal, setShowExportErrorModal] = useState(false);
    const [showHistoryLog, setShowHistoryLog] = useState(false);
    const [collapsedVersions, setCollapsedVersions] = useState({});
    const [historyPage, setHistoryPage] = useState('tosReport');
    const [historyDropdownOpen, setHistoryDropdownOpen] = useState(false);
    const historyDropdownRef = useRef(null);
    const [courseInstructor, setCourseInstructor] = useState('');
    const [courseReviewerRole, setCourseReviewerRole] = useState(isDean ? 'dean' : 'program-head');
    const [courseReviewerName, setCourseReviewerName] = useState('');
    const [courseYearLevel, setCourseYearLevel] = useState('');
    const isDeanReviewed = isDean || courseReviewerRole === 'dean';
    const isWrongReviewerTier = isProgramHead && (
        (role === 'program-head' && courseReviewerRole === 'dean') ||
        (role === 'dean' && courseReviewerRole === 'program-head')
    );
    const isReviewerReadOnly = isWrongReviewerTier || isPastTerm;
    const reviewerDisplayName = courseReviewerName || (isDeanReviewed ? 'Dean' : 'Program Head');
    const reviewerRoleLabel = isDeanReviewed ? 'Dean' : 'Program Head';
    const [statusTimestamps, setStatusTimestamps] = useState({ createdAt: null, submittedAt: null, returnedAt: null, approvedAt: null });
    const [overdueAt, setOverdueAt] = useState(null);
    const isOverdue = isTosOverdue(overdueAt, effectiveStatus);
    const displayCourseName = courseNameState || courseName;
    const displaySemester = semesterState || fromSemester;
    const displaySchoolYear = String(schoolYearState || fromSchoolYear || '').includes('-')
        ? String(schoolYearState || fromSchoolYear)
        : `${schoolYearState || fromSchoolYear} - ${Number(schoolYearState || fromSchoolYear) + 1}`;
    const historyModalRef = useRef(null);
    const historyPrevFocusRef = useRef(null);
    useEffect(() => {
        if (!showHistoryLog) {
            setHistoryDropdownOpen(false);
            return;
        }
        setCollapsedVersions({});
        setHistoryDropdownOpen(false);
        historyPrevFocusRef.current = document.activeElement;
        historyModalRef.current?.focus();
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                setHistoryDropdownOpen(false);
                setShowHistoryLog(false);
            }
        };
        const onMouseDown = (e) => {
            if (historyDropdownRef.current && !historyDropdownRef.current.contains(e.target)) {
                setHistoryDropdownOpen(false);
            }
        };
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('mousedown', onMouseDown);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('mousedown', onMouseDown);
            const prev = historyPrevFocusRef.current;
            if (prev && typeof prev.focus === 'function') prev.focus();
        };
    }, [showHistoryLog]);
    const [submitLoading, setSubmitLoading] = useState(false);
    const [approveLoading, setApproveLoading] = useState(false);
    const [returnLoading, setReturnLoading] = useState(false);
    const submitGuardRef = useRef(false);

    useEffect(() => {
        if (!pcOfferingId || dataLoaded) return;
        const scopeKey = `${pcOfferingId}|${fromExamType}`;
        setDataLoaded(true);

        const roleHeader = isDean ? 'Dean' : (isProgramHead ? 'Program Head' : 'Instructor');
        const pCourse = fetchCourseWithStatus(pcOfferingId, { roleHeader }).then(res => {
            if (loadedScopeRef.current && loadedScopeRef.current !== scopeKey) return null;
            if (!res.ok) {
                if (res.status === 403 || res.status === 404) {
                    setAccessError({
                        status: res.status,
                        message: res.error || (res.status === 404
                            ? 'This course offering could not be found.'
                            : 'You do not have access to this Table of Specifications.'),
                    });
                }
                return null;
            }
            const course = res.data;
            setAccessError(null);
            if (course?.code) setCourseCodeState(course.code);
            if (course?.name) setCourseName(course.name);
            if (course?.assessmentName) setAssessmentName(course.assessmentName);
            if (course?.instructor) setCourseInstructor(course.instructor);
            if (course?.dateAssigned) setCourseDateAssigned(course.dateAssigned);
            if (course?.reviewerRole) setCourseReviewerRole(course.reviewerRole);
            else if (course?.instructorIsProgramHead) setCourseReviewerRole('dean');
            if (course?.reviewerName) setCourseReviewerName(course.reviewerName);
            if (course?.yearLevel) setCourseYearLevel(course.yearLevel);
            if (course?.semester && !location.state?.semester) setSemesterState(course.semester);
            if (course?.schoolYear && !location.state?.schoolYear) setSchoolYearState(String(course.schoolYear));
            if (course && typeof course.isPastTerm === 'boolean') setIsPastTerm(course.isPastTerm);
            const activeLock = fromExamType === 'Finals' ? course?.finalsLock : course?.midtermLock;
            setPeriodLock(activeLock?.locked ? activeLock : null);
            const periodTos = fromExamType === 'Finals' ? course?.finalsTos : course?.midtermTos;
            if (periodTos?.status) setEffectiveStatus(periodTos.status);
            else if (course?.tosStatus?.status) setEffectiveStatus(course.tosStatus.status);
            if (periodTos?.assessmentName) setAssessmentName(periodTos.assessmentName);
            if (periodTos?.assessmentFormat && fromExamType === 'Finals') setAssessmentFormat(periodTos.assessmentFormat);
            if (periodTos?.iloModes && typeof periodTos.iloModes === 'object') setIloModes(periodTos.iloModes);
            if (periodTos?.outputSpec && typeof periodTos.outputSpec === 'object') setOutputSpec(periodTos.outputSpec);
            if (periodTos?.reviewedByName) setCourseReviewerName(periodTos.reviewedByName);
            const d = fromExamType === 'Finals' ? course?.finalsDeadline : course?.midtermDeadline;
            if (d) setDeadline(d);
            const ov = fromExamType === 'Finals'
                ? (course?.finalsOverdueAt || periodTos?.overdueAt || course?.finalsExamDate || periodTos?.examDate)
                : (course?.midtermOverdueAt || periodTos?.overdueAt || course?.midtermExamDate || periodTos?.examDate);
            if (ov) setOverdueAt(ov);
            return course;
        }).catch(() => null);

        const pStatus = fetchStatus(pcOfferingId, fromExamType).then(s => {
            if (loadedScopeRef.current && loadedScopeRef.current !== scopeKey) return s;
            if (s) {
                if (s.status) setEffectiveStatus(s.status);
                if (s.deadline) setDeadline(s.deadline);
                if (s.overdueAt || s.examDate) setOverdueAt(s.overdueAt || s.examDate);
                if (s.reviewedByName) setCourseReviewerName(s.reviewedByName);
                if (s.assessmentFormat && fromExamType === 'Finals') setAssessmentFormat(s.assessmentFormat);
                if (s.iloModes && typeof s.iloModes === 'object') setIloModes(s.iloModes);
                if (s.outputSpec && typeof s.outputSpec === 'object') setOutputSpec(s.outputSpec);
                setReturnCount(s.returnCount || 0);
                setStatusTimestamps({
                    createdAt: s.created_at || s.createdAt || null,
                    submittedAt: s.submittedAt || s.submitted_at || null,
                    returnedAt: s.returnedAt || s.returned_at || null,
                    approvedAt: s.approvedAt || s.approved_at || null
                });
                try { setReturnDates(JSON.parse(s.returnDates || '[]')); } catch { /* ignore */ }
            }
            return s;
        }).catch(() => null);

        const pOutcomes = Promise.all([
            fetchOutcomes(pcOfferingId, fromExamType),
            pStatus,
            pCourse
        ]).then(([data, statusData, courseData]) => {
            if (!data) throw new Error('no data');
            const mapped = data.map(o => ({
                dbId: o.id,
                co: o.co,
                description: o.description || '',
                rawDescription: o.rawDescription || o.description || '',
                bloomLevel: o.bloomLevel || null,
                topics: (o.topics && o.topics !== '[]') ? JSON.parse(o.topics) : [],
                totalHours: (o.ilos || []).reduce((s, i) => s + (i.hours || 0), 0),
                totalPercentage: (o.ilos || []).reduce((s, i) => s + (i.percentage || 0), 0),
                totalPoints: (o.ilos || []).reduce((s, i) => s + (i.items || 0), 0),
                ilos: (o.ilos || []).map((ilo, idx) => ({
                    id: `ILO${idx + 1}`,
                    iloDbId: ilo.id,
                    description: ilo.description || '',
                    rawDescription: ilo.rawDescription || ilo.description || '',
                    bloomLevel: ilo.bloomLevel || null,
                    allowedCognitiveLevels: Array.isArray(ilo.allowedCognitiveLevels) && ilo.allowedCognitiveLevels.length > 0
                        ? ilo.allowedCognitiveLevels
                        : getAllowedCognitiveLevels(`ILO${idx + 1}`, ilo.rawDescription || ilo.description || ''),
                    hours: ilo.hours || 0,
                    percentage: ilo.percentage || 0,
                    items: ilo.items || 0
                }))
            }));
            // sync COs to a single TOS total weighted by CO hours
            let filteredMapped = mapped;
            if (fromExamType === 'Midterm') {
                filteredMapped = mapped.filter(co => co.co === 'CO1' || co.co === 'CO2');
            } else if (fromExamType === 'Finals') {
                filteredMapped = mapped.filter(co => co.co === 'CO3' || co.co === 'CO4');
            }
            if (filteredMapped.length === 0) filteredMapped = mapped;

            const tosTotal = filteredMapped.reduce((s, co) => s + co.totalPoints, 0);
            setTosTotalPoints(tosTotal > 0 ? tosTotal : '');
            const resolvedStatus = statusData?.status || fromStatus || effectiveStatus;
            const resolvedPastTerm = Boolean(courseData?.isPastTerm);
            const isLockedSnapshot = isProgramHead || resolvedPastTerm || resolvedStatus === 'approved' || resolvedStatus === 'pending';
            const hasStoredPoints = tosTotal > 0 && filteredMapped.every(co => (co.ilos || []).every(ilo => Number(ilo.items) > 0));
            let synced;
            if (isLockedSnapshot && hasStoredPoints) {
                synced = filteredMapped;
            } else {
                const coSplits = distributeCoPointsByHours(tosTotal, filteredMapped.map(co => co.totalHours || 0));
                synced = filteredMapped.map((co, idx) => {
                    const coTotal = coSplits[idx] || 0;
                    return {
                        ...co,
                        totalPoints: coTotal,
                        ilos: distributeIloPointsByHoursAndPct(co.ilos, coTotal)
                    };
                });
            }
            setRows(synced.length ? synced : getDefaultOutlines());
            // build iloLookup: iloDbId → { co, iloLabel }
            const lookup = {};
            data.forEach(o => {
                (o.ilos || []).forEach((ilo, idx) => {
                    lookup[ilo.id] = { co: o.co, iloLabel: `ILO${idx + 1}` };
                });
            });
            iloLookupRef.current = lookup;
            outcomesLoadedRef.current = true;
            setOutcomesLoaded(true);
        }).catch(() => {
            setRows(getDefaultOutlines());
            setOutcomesLoaded(true);
        });
        // always fetch items (even if outcomes failed)
        const pItems = fetchItems(pcOfferingId, fromExamType).then(data => {
            itemsLoadedRef.current = true;
            if (data && data.length) {
                const lookup = iloLookupRef.current;
                setQuestions(data.map(q => {
                    const info = lookup[q.iloId] || {};
                    return { ...q, co: info.co || q.iloItem?.courseOutcome?.co || q.iloItem?.outcome?.co || '', ilo: info.iloLabel || '' };
                }));
            }
        }).catch(() => {});
        const pComments = fetchComments(pcOfferingId, fromExamType).then(data => {
            if (data && data.length) {
                setComments(data.map(c => {
                    const outputSection = c.cognitiveLevel === 'Output Instructions'
                        ? 'instructions'
                        : (c.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '');
                    const { itemType: parsedItemType, alignmentTag } = parseCommentType(c.type);
                    return {
                        id: c.id,
                        scope: {
                            co: c.co,
                            ilo: c.ilo,
                            cognitiveLevel: c.cognitiveLevel,
                            outputSection,
                            alignmentTag,
                            filename: (!outputSection && !BLOOM_LEVELS.includes(c.cognitiveLevel) && c.cognitiveLevel !== 'Points' && c.cognitiveLevel !== 'Number of Items') ? c.cognitiveLevel : '',
                            itemNumber: c.itemNumber,
                            courseOutcomeId: c.courseOutcomeId,
                            assessmentItemId: c.assessmentItemId,
                            returnNumber: c.returnNumber || 0
                        },
                        type: parsedItemType,
                        body: c.body,
                        resolved: c.resolved || false,
                        authorName: c.authorName || '',
                        authorRole: c.authorRole || '',
                        createdAt: c.created_at || c.createdAt || null,
                        timestamp: new Date(c.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ' · ' + new Date(c.created_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
                    };
                }));
            }
        }).catch(() => {});
        const pAtts = fetchAttachments(pcOfferingId, fromExamType).then(data => {
            setAttachments(data || []);
        }).catch(() => {
            setAttachments([]);
        });
        Promise.allSettled([pCourse, pOutcomes, pItems, pComments, pStatus, pAtts]).finally(() => {
            setTimeout(() => {
                initialLoadSettledRef.current = true;
                setInitialLoadSettled(true);
            }, 250);
        });
    }, [pcOfferingId, fromExamType, dataLoaded]);

    // Warn before refreshing/closing tab when there are unsaved instructor draft edits
    useEffect(() => {
        if (readOnly || isProgramHead || !isDirty) return;
        const handleBeforeUnload = (e) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [readOnly, isProgramHead, isDirty]);

    const markDraftDirty = useCallback(() => {
        editSeqRef.current += 1;
        if (initialLoadSettledRef.current) {
            setIsDirty(true);
            setAutoSaveTick(n => n + 1);
        }
    }, []);

    const setQuestionsTracked = useCallback((updater) => {
        markDraftDirty();
        setQuestions(updater);
    }, [markDraftDirty]);

    const handleAssessmentNameChange = useCallback((value) => {
        setAssessmentName(value);
        markDraftDirty();
    }, [markDraftDirty]);

    // re-derive item co/ilo when outcomes load after items
    useEffect(() => {
        const lookup = iloLookupRef.current;
        if (!Object.keys(lookup).length) return;
        setQuestions(prev => prev.map(q => {
            if (q.co && q.ilo) return q;
            const info = lookup[q.iloId] || {};
            return { ...q, co: info.co || q.iloItem?.courseOutcome?.co || q.iloItem?.outcome?.co || q.co, ilo: info.iloLabel || q.ilo };
        }));
    }, [rows]);

    // File point rows belong to a standalone written assessment file: non-builder rows whose file is
    // missing are attached to the first written assessment file of their ILO.
    useEffect(() => {
        const docAtts = attachments.filter(a => (!a.role || a.role === 'assessment') && (a.modeBucket || 'written') !== 'output');
        if (!docAtts.length) return;
        const attIds = new Set(docAtts.map(a => Number(a.id)));
        const firstAttByIlo = new Map();
        docAtts.forEach(a => {
            const key = Number(a.iloId);
            if (key && !firstAttByIlo.has(key)) firstAttByIlo.set(key, a.id);
        });
        setQuestions(prev => {
            let changed = false;
            const next = prev.map(q => {
                if (q.source === 'builder' || q.modeBucket === 'output' || q.itemType === 'output_criterion') return q;
                if (q.attachmentId != null && attIds.has(Number(q.attachmentId))) return q;
                const target = firstAttByIlo.get(Number(q.iloId));
                if (target === undefined) return q;
                changed = true;
                return { ...q, attachmentId: target };
            });
            return changed ? next : prev;
        });
    }, [attachments, questions]);

    useEffect(() => {
        if (isReturnedView || isInstructorReturned) setShowComment(true);
    }, [isReturnedView, isInstructorReturned]);

    const clearFieldError = (key) => {
        setErrorFields(prev => { const n = { ...prev }; delete n[key]; return n; });
    };

    // ── Outcome Overview helpers ──────────────────────────────────────────────

    // Split total points across COs proportionally to each CO's graded hours,
    // then within each CO by (hours × fixed OBE %).
    const handleTotalPointsChange = (value) => {
        const cleaned = value.replace(/[^0-9]/g, '');
        const numCos = rows.length || 1;
        const maxAllowed = 300 * numCos;
        const coHoursList = rows.map(co => co.totalHours || 0);
        let minTotal = 0;
        while (minTotal < maxAllowed) {
            const splits = distributeCoPointsByHours(minTotal, coHoursList);
            if (rows.every((co, idx) => (splits[idx] || 0) >= (co.ilos || []).length)) {
                break;
            }
            minTotal++;
        }

        if (value !== cleaned || (cleaned !== '' && Number(cleaned) <= 0)) {
            setTosTotalError('Must be a positive whole number');
        } else if (cleaned !== '' && Number(cleaned) > maxAllowed) {
            setTosTotalError(`Total points cannot exceed ${maxAllowed} (maximum 300 points per CO)`);
        } else if (cleaned !== '' && Number(cleaned) < minTotal) {
            setTosTotalError(`Total points must be at least ${minTotal} to give each ILO at least 1 point`);
        } else {
            setTosTotalError('');
        }

        const totalTos = cleaned === "" ? 0 : Number(cleaned);
        setTosTotalPoints(cleaned === "" ? "" : totalTos);
        markDraftDirty();

        setRows(prev => {
            const splits = distributeCoPointsByHours(totalTos, prev.map(co => co.totalHours || 0));
            return prev.map((co, idx) => {
                const coTotal = splits[idx] || 0;
                return {
                    ...co,
                    totalPoints: coTotal,
                    ilos: distributeIloPointsByHoursAndPct(co.ilos, coTotal)
                };
            });
        });
    };

    const handleFinalsFormatChange = (nextFormat) => {
        if (readOnly || fromExamType !== 'Finals') return;
        setAssessmentFormat(nextFormat);
        if (nextFormat === 'mixed') {
            const allIlos = (rows || []).flatMap(co => co.ilos || []);
            const hasW = allIlos.some(ilo => getIloEffectiveMode('mixed', iloModes, ilo) === 'written');
            const hasO = allIlos.some(ilo => getIloEffectiveMode('mixed', iloModes, ilo) === 'output');
            if (!hasW || !hasO) {
                setIloModes(buildPresetIloModes('preset2', rows));
            }
        }
        markDraftDirty();
    };

    const handleApplyMixedPreset = (presetKey) => {
        if (readOnly) return;
        setIloModes(buildPresetIloModes(presetKey, rows));
        markDraftDirty();
    };

    const handleToggleIloMode = (iloDbId) => {
        if (readOnly || !iloDbId) return;
        const prev = iloModesRef.current || {};
        const allIlos = (rowsRef.current || []).flatMap(co => co.ilos || []);
        const key = String(iloDbId);
        const cur = prev?.[key] === 'output' ? 'output' : 'written';
        const nextVal = cur === 'output' ? 'written' : 'output';
        const nextMap = { ...prev, [key]: nextVal };
        const writtenCount = allIlos.filter(ilo => getIloEffectiveMode('mixed', nextMap, ilo) === 'written').length;
        const outputCount = allIlos.filter(ilo => getIloEffectiveMode('mixed', nextMap, ilo) === 'output').length;
        // Mixed format always keeps at least 1 Written ILO and 1 Output ILO
        if (allIlos.length >= 2 && (writtenCount === 0 || outputCount === 0)) {
            return;
        }
        setIloModes(nextMap);
        markDraftDirty();
    };

    const handleOutputSpecChange = (nextSpec) => {
        setOutputSpec(nextSpec);
        markDraftDirty();
    };

    const handleConfirmFinalsFormat = ({ format, nextIloModes = null }) => {
        if (readOnly || fromExamType !== 'Finals') return;
        const safeFormat = ['written', 'output', 'mixed'].includes(format) ? format : 'written';
        let finalModes = nextIloModes && typeof nextIloModes === 'object' ? { ...nextIloModes } : { ...(iloModesRef.current || {}) };
        if (safeFormat === 'mixed') {
            const allIlos = (rowsRef.current || []).flatMap(co => co.ilos || []);
            const hasW = allIlos.some(ilo => getIloEffectiveMode('mixed', finalModes, ilo) === 'written');
            const hasO = allIlos.some(ilo => getIloEffectiveMode('mixed', finalModes, ilo) === 'output');
            if (!hasW || !hasO) {
                finalModes = buildPresetIloModes('preset2', rowsRef.current || []);
            }
        }
        const nextSpec = { ...(outputSpecRef.current || {}), formatConfirmed: true };
        setAssessmentFormat(safeFormat);
        setIloModes(finalModes);
        setOutputSpec(nextSpec);
        markDraftDirty();
    };

    // Active-mode filtered items (parked items from inactive Finals modes stay in `questions` safely during draft)
    const activeQuestions = filterActiveModeItems(questions, {
        examPeriod: fromExamType,
        assessmentFormat: effectiveFormat,
        iloModes,
        outcomes: rows
    });
    const parkedItemsCount = Math.max(0, (questions || []).length - activeQuestions.length);

// ── TOS validation (mode-aware: written | output | mixed) ─────────────────
    const validateTOS = () => {
        const issues = { outcomeOverview: [], assessmentMapping: [], tosSummary: [] };
        const fieldKeys = {};
        const attById = Object.fromEntries((attachments || []).map(a => [Number(a.id), a]));

        const counts = {};
        const iloMetaByKey = {};
        const writtenIlos = [];
        const outputIlosList = [];
        rows.forEach(co => {
            counts[co.co] = { ilos: {} };
            (co.ilos || []).forEach(ilo => {
                counts[co.co].ilos[ilo.id] = 0;
                iloMetaByKey[`${co.co}|${ilo.id}`] = ilo;
                const mode = getIloEffectiveMode(effectiveFormat, iloModes, ilo);
                if (mode === 'output') {
                    outputIlosList.push({ ...ilo, co: co.co, dbIloId: ilo.iloDbId });
                } else {
                    writtenIlos.push({ ...ilo, co: co.co });
                }
            });
        });

        activeQuestions.forEach(q => {
            if (q.co && q.ilo) {
                if (counts[q.co] && counts[q.co].ilos[q.ilo] !== undefined) {
                    counts[q.co].ilos[q.ilo] += (Number(q.points) || 0);
                }
            }
        });

        const ooSet = new Set();
        rows.forEach((co, coIndex) => {
            if (Number(co.totalPoints) > 300 || Number(co.totalPoints) === 0) {
                fieldKeys[`oo-totalPoints-${coIndex}`] = true;
            }
            co.ilos.forEach((ilo, iloIndex) => {
                if (Number(ilo.items) === 0) {
                    ooSet.add('Some ILOs have zero points');
                    fieldKeys[`oo-items-${coIndex}-${iloIndex}`] = true;
                } else if (Number(ilo.items) > 300) {
                    ooSet.add('Some ILOs exceed the maximum of 300 points');
                    fieldKeys[`oo-items-${coIndex}-${iloIndex}`] = true;
                }
            });
        });
        if (effectiveFormat === 'mixed' && (writtenIlos.length === 0 || outputIlosList.length === 0)) {
            ooSet.add('Mixed Finals format requires at least 1 Written ILO and 1 Output ILO');
        }
        issues.outcomeOverview = [...ooSet];

        const mapSet = new Set();
        if (activeQuestions.length === 0) mapSet.add('No assessment points added');

        // Validate Written-assigned items
        const writtenItems = activeQuestions.filter(q => (q.modeBucket || 'written') !== 'output' && q.itemType !== 'output_criterion');
        writtenItems.forEach((q) => {
            const iloObj = iloMetaByKey[`${q.co}|${q.ilo}`];
            const allowed = getAllowedCognitiveLevels(iloObj || q.ilo);
            if (!q.co) { mapSet.add('Some items have no CO selected'); fieldKeys[`map-co-${q.id}`] = true; }
            if (!q.ilo) { mapSet.add('Some items have no ILO selected'); fieldKeys[`map-ilo-${q.id}`] = true; }
            if (!q.points || Number(q.points) <= 0) { mapSet.add('A row is missing points'); fieldKeys[`map-points-${q.id}`] = true; }
            if (!q.cognitiveLevel) { mapSet.add("A row has no Bloom's level selected"); fieldKeys[`map-cognitiveLevel-${q.id}`] = true; }
            else if (!allowed.includes(q.cognitiveLevel)) { mapSet.add("A row has an invalid Bloom's level for its ILO"); fieldKeys[`map-cognitiveLevel-${q.id}`] = true; }
            if (q.source === 'builder') {
                const iloSiblings = writtenItems.filter(x => x.source === 'builder' && x.co === q.co && x.ilo === q.ilo);
                const itemProblems = validateBuilderItem(q, iloSiblings, attById);
                if (itemProblems.length > 0) {
                    mapSet.add(`Some in-app items are incomplete (${itemProblems[0]})`);
                    fieldKeys[`map-text-${q.id}`] = true;
                }
            } else if (!String(q.instruction || q.question || '').trim()) {
                mapSet.add('Some uploaded file point rows are missing a section/items label');
                fieldKeys[`map-text-${q.id}`] = true;
            }
        });

        writtenIlos.forEach(ilo => {
            const hasAtt = attachments.some(a => (a.modeBucket || 'written') !== 'output' && (!a.role || a.role === 'assessment') && Number(a.iloId) === Number(ilo.iloDbId || ilo.id));
            const hasBuilder = writtenItems.some(q => q.source === 'builder' && ((q.co === ilo.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId))));
            if (!hasAtt && !hasBuilder) {
                mapSet.add('Some Written ILOs have no assessment items or uploaded file');
            }
        });

        // Validate Output-assigned criteria & brief
        if (outputIlosList.length > 0) {
            const outputCriteria = activeQuestions.filter(q => q.modeBucket === 'output' || q.itemType === 'output_criterion');
            const outVal = validateOutputAssessment({
                outputSpec,
                criteria: outputCriteria,
                outputIlos: outputIlosList,
                attachmentsById: attById
            });
            outVal.errors.slice(0, 4).forEach(err => mapSet.add(err));
        }

        let hasAllocMismatch = false;
        rows.forEach(co => {
            co.ilos.forEach(ilo => {
                const required = ilo.items;
                const actual = counts[co.co].ilos[ilo.id];
                if (actual !== required) hasAllocMismatch = true;
            });
        });
        if (hasAllocMismatch) mapSet.add('Points allocation does not match the required distribution');
        issues.assessmentMapping = [...mapSet];

        return { errors: issues, fieldKeys };
    };

    const toggleCO = (co) => {
        setExpandedCOs(prev => {
            const next = new Set(prev);
            if (next.has(co)) next.delete(co); else next.add(co);
            return next;
        });
    };

    const toggleILO = (key) => {
        setExpandedILOs(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key); else next.add(key);
            return next;
        });
    };

    const viewItemsNavRef = useRef(false);
    const navScrollTimerRef = useRef(null);

    useEffect(() => {
        if (selectedSection !== 'Assessments') return;
        if (viewMode === 'group' && questions.length > 0) {
            if (viewItemsNavRef.current) {
                viewItemsNavRef.current = false;
                return;
            }
            setExpandedCOs(new Set(questions.map(q => q.co).filter(Boolean)));
            setExpandedILOs(new Set(questions.filter(q => q.co && q.ilo).map(q => `${q.co}|${q.ilo}`)));
        }
    }, [viewMode, questions, selectedSection]);

    useEffect(() => {
        if (!lastClickedItemId) return;
        const timer = setTimeout(() => {
            const el = document.querySelector(`[data-item-id="${lastClickedItemId}"]`);
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
        return () => clearTimeout(timer);
    }, [viewMode, lastClickedItemId]);

    const [pendingDiscardAction, setPendingDiscardAction] = useState(null);

    const handleConfirmDiscard = () => {
        const action = pendingDiscardAction;
        setPendingDiscardAction(null);
        setCommentBody('');
        setAddingComment(false);
        setActiveScope(null);
        if (typeof action === 'function') action();
    };

    const isReviewMode = isReturnedView || isProgramHead || isPastTerm || effectiveStatus === 'pending' || effectiveStatus === 'approved';
    const hasValidTotalPoints = isReviewMode || readOnly || (
        outcomesLoaded &&
        Number(tosTotalPoints) > 0 &&
        !tosTotalError &&
        rows.length > 0 &&
        rows.every(co => Number(co.totalPoints) > 0 && (co.ilos || []).every(ilo => Number(ilo.items) > 0))
    );
    const isSectionLocked = (sectionId) => {
        if (isReviewMode || readOnly) return false;
        if (sectionId === 'Assessments' || sectionId === 'TOS Summary') {
            return !hasValidTotalPoints;
        }
        return false;
    };
    const isFinalsFormatConfirmed = (
        fromExamType !== 'Finals' ||
        isReviewMode ||
        readOnly ||
        effectiveStatus !== 'draft' ||
        Boolean(outputSpec?.formatConfirmed) ||
        effectiveFormat !== 'written' ||
        Object.keys(iloModes || {}).length > 0 ||
        (questions || []).length > 0 ||
        (attachments || []).length > 0 ||
        Boolean((outputSpec?.title || '').trim()) ||
        Boolean((outputSpec?.instructions || '').trim())
    );

    useEffect(() => {
        if (isReviewMode || readOnly || !outcomesLoaded) return;
        if (!hasValidTotalPoints && (selectedSection === 'Assessments' || selectedSection === 'TOS Summary')) {
            const nextParams = new URLSearchParams(searchParams);
            nextParams.set('section', 'Outcome Overview');
            setSearchParams(nextParams, { replace: true });
        }
    }, [isReviewMode, readOnly, outcomesLoaded, hasValidTotalPoints, selectedSection, searchParams, setSearchParams]);

    const handleSectionChange = (eOrValue) => {
        const val = typeof eOrValue === 'string' ? eOrValue : (eOrValue?.target?.value || eOrValue);
        if (isSectionLocked(val)) return;
        const proceed = () => {
            const keepTargetPicking = Boolean(isProgramHead && addingComment && !activeScope && !commentBody.trim());
            if (!keepTargetPicking) {
                setAddingComment(false);
            }
            setActiveScope(null);
            setCommentBody('');
            if (isProgramHead) {
                setPhSection(val);
            } else {
                const nextParams = new URLSearchParams(searchParams);
                nextParams.set('section', val);
                setSearchParams(nextParams);
            }
        };

        if (commentBody.trim()) {
            setPendingDiscardAction(() => proceed);
            return;
        }
        proceed();
    };

    const sectionSteps = isReviewMode ? [
        { id: 'Table of Specifications Report', label: 'Table of Specifications Report' },
        { id: 'Assessments', label: 'Assessments' }
    ] : [
        { id: 'Outcome Overview', label: 'Outcome Overview' },
        { id: 'Assessments', label: 'Assessments' },
        { id: 'TOS Summary', label: 'TOS Summary' }
    ];
    const currentStepIndex = Math.max(0, sectionSteps.findIndex(s => s.id === selectedSection));
    const STATUS_PILL_LABELS = { draft: 'Draft', pending: 'Pending', returned: 'Returned', approved: 'Approved' };

    const handlePrevStep = () => {
        if (currentStepIndex > 0) {
            handleSectionChange(sectionSteps[currentStepIndex - 1].id);
        }
    };

    const handleNextStep = () => {
        if (currentStepIndex < sectionSteps.length - 1) {
            handleSectionChange(sectionSteps[currentStepIndex + 1].id);
        }
    };

    const [isLoading] = useState(false);
    const [navigating, setNavigating] = useState(false);
    const iloLookupRef = useRef({});
    const [showComment, setShowComment] = useState(false);
    const commentRef = useRef(null);
    const commentBtnRef = useRef(null);
    const commentBodyRef = useRef(null);

    const closeCommentPanel = () => {
        const proceed = () => {
            setAddingComment(false);
            setActiveScope(null);
            setCommentBody('');
            setShowComment(false);
            setShowResolvedPH(false);
        };

        if (commentBody.trim()) {
            setPendingDiscardAction(() => proceed);
            return;
        }
        proceed();
    };

    const toggleCommentPanel = () => {
        if (showComment) { closeCommentPanel(); return; }
        if (!isProgramHead && selectedSection === 'Assessments' && selectedIlo) {
            const openAll = comments.filter(c => !c.resolved);
            if (openAll.length > 0) {
                const outputIloKeys = new Set(outputIlosForValidation.map(i => `${i.co}|${i.id}`));
                const currentCount = selectedIlo.isOutputPage
                    ? openAll.filter(c => {
                        const outSec = c.scope?.outputSection || (
                            c.scope?.cognitiveLevel === 'Output Instructions'
                                ? 'instructions'
                                : (c.scope?.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
                        );
                        if (outSec) return true;
                        return Boolean(c.scope?.co && c.scope?.ilo && outputIloKeys.has(`${c.scope.co}|${c.scope.ilo}`));
                    }).length
                    : openAll.filter(c => c.scope?.co === selectedIlo.co && c.scope?.ilo === selectedIlo.ilo).length;
                if (currentCount === 0) setCommentIloFilter('all');
            }
        }
        setShowComment(true);
    };
    const [comments, setComments] = useState([]);
    const [addingComment, setAddingComment] = useState(false);
    const [activeScope, setActiveScope] = useState(null);
    const [returnCount, setReturnCount] = useState(0);
    const [returnDates, setReturnDates] = useState([]);
    const [commentType, setCommentType] = useState('Question');
    const [commentAlignmentTag, setCommentAlignmentTag] = useState('');
    const [commentBody, setCommentBody] = useState('');
    const [scrolledPastForm, setScrolledPastForm] = useState(false);
    const assessmentBodyRef = useRef(null);
    const [scrolledPastAssessmentTop, setScrolledPastAssessmentTop] = useState(false);
    const [showApproveConfirm, setShowApproveConfirm] = useState(false);
    const [showReturnConfirm, setShowReturnConfirm] = useState(false);
    const [doneModal, setDoneModal] = useState(null);

    useEffect(() => {
        if (!showExportErrorModal && !showApproveConfirm && !showReturnConfirm) return;
        const onKeyDown = (e) => {
            if (e.key !== 'Escape') return;
            if (showExportErrorModal) setShowExportErrorModal(false);
            if (showApproveConfirm && !approveLoading) setShowApproveConfirm(false);
            if (showReturnConfirm && !returnLoading) setShowReturnConfirm(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [showExportErrorModal, showApproveConfirm, showReturnConfirm, approveLoading, returnLoading]);

    const [commentCategory, setCommentCategory] = useState('outcomeOverview');
    const [recentlyResolved, setRecentlyResolved] = useState(null);
    const [showResolved, setShowResolved] = useState(false);
    const [showResolvedPH, setShowResolvedPH] = useState(false);
    const [returnFilter, setReturnFilter] = useState('all');
    const [activeCommentId, setActiveCommentId] = useState(null);
    const [commentIloFilter, setCommentIloFilter] = useState('current'); // 'current' | 'all'
    const resolveTimerRef = useRef(null);
    const pastReturnMax = (isReturnedView || isInstructorReturned) ? returnCount - 1 : returnCount;
    const resolvedReturnNumbers = [...new Set(comments.filter(c => c.resolved && c.scope.returnNumber > 0 && c.scope.returnNumber <= pastReturnMax).map(c => c.scope.returnNumber))];
    const isInstructorPendingWithComments = effectiveStatus === 'pending' && resolvedReturnNumbers.length > 0;
    const hasCurrentRoundComments = comments.some(c => !c.resolved && (c.scope?.returnNumber || c.returnNumber) === returnCount + 1);
    const defaultResolvedReturn = resolvedReturnNumbers.length > 0 ? String(Math.max(...resolvedReturnNumbers)) : 'all';
    const resolvedCurrentReturn = comments.filter(c => c.resolved && c.scope.returnNumber === returnCount);
    const getParkedCommentOrigin = (s) => {
        if (!s || fromExamType !== 'Finals') return null;
        const outputSection = s.outputSection || (
            s.cognitiveLevel === 'Output Instructions'
                ? 'instructions'
                : (s.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
        );
        if (outputSection === 'instructions' || outputSection === 'rubric') {
            return effectiveFormat === 'written' ? 'Performance / Output' : null;
        }
        const rowId = s.assessmentItemId || s.rowId;
        if (rowId) {
            const matchedQ = questions.find(q => String(q.id) === String(rowId));
            const isActive = activeQuestions.some(q => String(q.id) === String(rowId));
            if (matchedQ && !isActive) {
                const isOutItem = matchedQ.modeBucket === 'output' || matchedQ.itemType === 'output_criterion';
                return isOutItem ? 'Performance / Output' : 'Written Exam';
            }
        }
        if (s.fileId) {
            const att = attachments.find(a => Number(a.id) === Number(s.fileId));
            if (att && (!att.role || att.role === 'assessment') && (att.modeBucket || 'written') !== 'output') {
                const matchedIlo = (rows || []).flatMap(co => co.ilos || []).find(i => Number(i.iloDbId) === Number(att.iloId));
                if (matchedIlo && getIloEffectiveMode(effectiveFormat, iloModes, matchedIlo) === 'output') {
                    return 'Written Exam';
                }
            }
        }
        return null;
    };

    const isCommentTargetParked = (s) => Boolean(getParkedCommentOrigin(s));

    const openCommentsByIlo = comments.reduce((acc, c) => {
        if (!c.resolved && !isCommentTargetParked(c.scope)) {
            const outSec = c.scope?.outputSection || (
                c.scope?.cognitiveLevel === 'Output Instructions'
                    ? 'instructions'
                    : (c.scope?.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
            );
            if (outSec === 'instructions') {
                acc.__output_instructions = (acc.__output_instructions || 0) + 1;
            } else if (outSec === 'rubric') {
                acc.__output_rubric = (acc.__output_rubric || 0) + 1;
            } else if (c.scope?.co && c.scope?.ilo && c.scope.ilo !== '\u2014') {
                const k = `${c.scope.co}|${c.scope.ilo}`;
                acc[k] = (acc[k] || 0) + 1;
            }
        }
        return acc;
    }, {});

    useEffect(() => {
        if (!isInstructorReturned) {
            if (selectedSection === 'Outcome Overview') setCommentCategory('outcomeOverview');
            else if (selectedSection === 'Assessments') setCommentCategory('alignment');
            else if (selectedSection === 'TOS Summary') setCommentCategory('alignment');
            setShowResolved(false);
            setShowResolvedPH(false);
        }
    }, [selectedSection, isInstructorReturned]);

    const handleResolveComment = async (id) => {
        try {
            await resolveComment(pcOfferingId, fromExamType, id, true);
            setComments(prev => prev.map(c => c.id === id ? { ...c, resolved: true } : c));
            setRecentlyResolved(id);
            if (resolveTimerRef.current) clearTimeout(resolveTimerRef.current);
            resolveTimerRef.current = setTimeout(() => {
                setRecentlyResolved(null);
            }, 3000);
        } catch (err) {
            console.error('Failed to resolve comment:', err);
        }
    };

    const handleUnresolveComment = async (id) => {
        try {
            await resolveComment(pcOfferingId, fromExamType, id, false);
            setComments(prev => prev.map(c => c.id === id ? { ...c, resolved: false } : c));
            setRecentlyResolved(null);
            if (resolveTimerRef.current) clearTimeout(resolveTimerRef.current);
        } catch (err) {
            console.error('Failed to unresolve comment:', err);
        }
    };

    const filteredComments = comments.filter(c => {
        const isNumberItems = c.scope.cognitiveLevel === 'Points' || c.scope.cognitiveLevel === 'Number of Items';
        const hasItemNumber = !!c.scope.itemNumber;
        if (commentCategory === 'outcomeOverview') return isNumberItems && !hasItemNumber;
        if (commentCategory === 'assessmentItems') return hasItemNumber;
        return !isNumberItems && !hasItemNumber;
    });
    void filteredComments;

    const handleCommentScroll = useCallback(() => {
        if (commentBodyRef.current) {
            setScrolledPastForm(commentBodyRef.current.scrollTop > 450);
        }
    }, []);

    useEffect(() => {
        const el = commentBodyRef.current;
        if (!el) {
            setScrolledPastForm(false);
            return;
        }
        setScrolledPastForm(el.scrollTop > 450);
        el.addEventListener('scroll', handleCommentScroll);
        return () => el.removeEventListener('scroll', handleCommentScroll);
    }, [handleCommentScroll, showComment, isInstructorPendingWithComments, isInstructorReturned, selectedSection]);

    const scrollToForm = () => {
        if (commentBodyRef.current) {
            commentBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
        }
    };

    const handleAssessmentScroll = useCallback(() => {
        if (assessmentBodyRef.current) {
            setScrolledPastAssessmentTop(assessmentBodyRef.current.scrollTop > 200);
        }
    }, []);

    useEffect(() => {
        const el = assessmentBodyRef.current;
        if (!el || selectedSection !== 'Assessments') return;
        el.addEventListener('scroll', handleAssessmentScroll);
        return () => el.removeEventListener('scroll', handleAssessmentScroll);
    }, [handleAssessmentScroll, selectedSection]);

    const isActiveCell = useCallback((co, ilo, cognitiveLevel, itemNumber) => {
        if (!activeScope) return false;
        return activeScope.co === co && activeScope.ilo === ilo && activeScope.cognitiveLevel === cognitiveLevel && (activeScope.itemNumber || null) === (itemNumber || null);
    }, [activeScope]);

    const isTargetCell = (co, ilo, cognitiveLevel) => {
        if (!viewItemsTarget) return false;
        return viewItemsTarget.co === co && viewItemsTarget.ilo === ilo && viewItemsTarget.cognitiveLevel === cognitiveLevel;
    };

    const prevViewItemsRef = useRef(null);
    if (viewItemsTarget) prevViewItemsRef.current = viewItemsTarget;
    const displayTarget = viewItemsTarget || prevViewItemsRef.current;
    const [, forceRender] = useState(0);

    useEffect(() => {
        if (!viewItemsTarget) return;
        const timer = setTimeout(() => setViewItemsTarget(null), 5000);
        return () => clearTimeout(timer);
    }, [viewItemsTarget]);

    useEffect(() => {
        if (viewItemsTarget || !prevViewItemsRef.current) return;
        const timer = setTimeout(() => {
            prevViewItemsRef.current = null;
            forceRender(n => n + 1);
        }, 300);
        return () => clearTimeout(timer);
    }, [viewItemsTarget]);

    const parseCommentScope = (s) => {
        if (!s) return { location: '', target: '', level: '' };
        const outputSection = s.outputSection || (
            s.cognitiveLevel === 'Output Instructions'
                ? 'instructions'
                : (s.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
        );
        if (outputSection === 'instructions') {
            const outputTitle = String(outputSpec?.title || '').trim() || 'Performance / Output Assessment';
            return { location: 'Performance / Output', target: outputTitle, level: '' };
        }
        if (outputSection === 'rubric') {
            return { location: 'Performance / Output', target: 'Scoring Rubric', level: '' };
        }
        const coPart = s.co || '';
        const hasIlo = s.ilo && s.ilo !== '—' && s.ilo !== '-';
        const location = hasIlo ? `${coPart} · ${s.ilo}` : coPart;
        const rowId = s.assessmentItemId || s.rowId;
        if (rowId) {
            const item = questions.find(q => String(q.id) === String(rowId));
            const level = (BLOOM_LEVELS.includes(s.cognitiveLevel) ? s.cognitiveLevel : '') || item?.cognitiveLevel || '';
            if (item?.source === 'builder') {
                const isOutputCrit = item.modeBucket === 'output' || item.itemType === 'output_criterion';
                if (isOutputCrit) {
                    const rawOut = questions.filter(q => q.modeBucket === 'output' || q.itemType === 'output_criterion');
                    const orderedOut = [];
                    const seenIds = new Set();
                    (rows || []).forEach(co => {
                        (co.ilos || []).forEach(ilo => {
                            if (getIloEffectiveMode(effectiveFormat, iloModes, ilo) !== 'output') return;
                            rawOut.forEach(q => {
                                if (Number(q.iloId) === Number(ilo.iloDbId) && !seenIds.has(String(q.id))) {
                                    seenIds.add(String(q.id));
                                    orderedOut.push(q);
                                }
                            });
                        });
                    });
                    rawOut.forEach(q => {
                        if (!seenIds.has(String(q.id))) orderedOut.push(q);
                    });
                    const outIdx = orderedOut.findIndex(q => String(q.id) === String(item.id));
                    const critName = item.details?.criterionName || item.instruction || '';
                    const num = outIdx >= 0 ? outIdx + 1 : 1;
                    return { location, target: critName ? `Criterion ${num}: ${critName}` : `Criterion ${num}`, level };
                }
                const siblings = questions.filter(q =>
                    q.source === 'builder' &&
                    (q.modeBucket || 'written') !== 'output' &&
                    q.itemType !== 'output_criterion' &&
                    q.co === item.co &&
                    q.ilo === item.ilo
                );
                const idx = siblings.findIndex(q => String(q.id) === String(item.id));
                const num = idx >= 0 ? idx + 1 : 1;
                return { location, target: `Item ${num}`, level };
            }
            const att = item
                ? attachments.find(a => Number(a.id) === Number(item.attachmentId))
                : (s.fileId ? attachments.find(a => Number(a.id) === Number(s.fileId)) : null);
            const iloObj = rows.find(r => r.co === s.co)?.ilos?.find(i => i.id === s.ilo);
            const fallbackAtt = !att && iloObj
                ? attachments.find(a => Number(a.iloId) === Number(iloObj.iloDbId))
                : null;
            const fn = s.filename || att?.filename || fallbackAtt?.filename || '';
            return { location, target: fn, level };
        }
        const fn = s.filename || (!BLOOM_LEVELS.includes(s.cognitiveLevel) && s.cognitiveLevel !== 'Points' && s.cognitiveLevel !== 'Number of Items' && s.cognitiveLevel ? s.cognitiveLevel : '');
        if (fn) {
            return { location, target: fn, level: '' };
        }
        const level = s.cognitiveLevel === 'Number of Items' ? 'Points' : (s.cognitiveLevel || '');
        return { location, target: '', level };
    };

    const formatScopeText = (s) => {
        const { location, target, level } = parseCommentScope(s);
        return [location, target, level].filter(Boolean).join(' → ');
    };

    // Who wrote a comment and whether it is still open, as on the Learning Plan comment panel.
    const renderCommentWho = (c, { showStatus = true } = {}) => {
        const name = c.authorName || 'Reviewer';
        const role = c.authorRole || '';
        return (
            <div className={layout.commentWho}>
                <span className={layout.commentAvatar} aria-hidden="true">{initialsOf(name)}</span>
                <div className={layout.commentAuthor}>
                    <strong>{name}</strong>
                    {role && <small>{role}</small>}
                </div>
                {showStatus && (
                    <span className={`${layout.commentStatus} ${c.resolved ? layout.statusResolved : layout.statusPending}`}>
                        {c.resolved ? <Check size={12} aria-hidden="true" /> : <span className={layout.statusDot} aria-hidden="true" />}
                        {c.resolved ? 'Resolved' : 'Open'}
                    </span>
                )}
            </div>
        );
    };

    const renderCommentHeader = (s) => {
        const { location, target, level } = parseCommentScope(s);
        const parkedOrigin = getParkedCommentOrigin(s);
        const alignTag = normalizeAlignmentTag(s?.alignmentTag);
        const alignLabel = alignTag ? ALIGNMENT_TAG_LABELS[alignTag] : '';
        return (
            <>
                <div className={layout.commentCardTopRow}>
                    {location ? <span className={layout.commentLocPill}>{location}</span> : <span />}
                    {(alignLabel || level) && (
                        <span className={layout.commentCardHeaderBadges}>
                            {alignLabel && (
                                <span
                                    className={layout.commentAlignPill}
                                    title={`Alignment: ${ALIGNMENT_TAG_FULL[alignTag] || alignLabel}`}
                                >
                                    {alignLabel}
                                </span>
                            )}
                            {level && <span className={layout.commentLevelPill}>{level}</span>}
                        </span>
                    )}
                </div>
                {target && <div className={layout.commentTargetLine}>{target}</div>}
                {parkedOrigin && (
                    <div
                        style={{
                            fontSize: 11.5,
                            lineHeight: 1.4,
                            color: '#64748B',
                            marginTop: 4,
                            paddingLeft: 8,
                            borderLeft: '2px solid #CBD5E1'
                        }}
                    >
                        From {parkedOrigin} format · Switch format to view, or resolve if replaced.
                    </div>
                )}
            </>
        );
    };

    const handleViewAssessmentsJump = (t) => {
        if (!t) return;
        setViewItemsTarget(null);
        setNavTargetScope({ co: t.co, ilo: t.ilo, cognitiveLevel: t.cognitiveLevel, _ts: Date.now() });
        if (isProgramHead) setPhSection('Assessments');
        else {
            const nextParams = new URLSearchParams(searchParams);
            nextParams.set('section', 'Assessments');
            setSearchParams(nextParams);
        }
        viewItemsNavRef.current = true;
        setViewMode('group');
        const coSet = new Set(t.ilo && t.ilo !== '\u2014' ? questions.map(q => q.co).filter(Boolean) : [t.co]);
        const iloSet = t.ilo && t.ilo !== '\u2014' ? new Set([`${t.co}|${t.ilo}`]) : new Set();
        setExpandedCOs(coSet);
        setExpandedILOs(iloSet);
        if (navScrollTimerRef.current) clearInterval(navScrollTimerRef.current);
        let attempts = 0;
        const maxAttempts = 30;
        navScrollTimerRef.current = setInterval(() => {
            attempts++;
            let scrollEl = null;
            let highlightEls = [];
            if (t.cognitiveLevel && t.cognitiveLevel !== 'Points') {
                const rows = document.querySelectorAll(`[data-co="${t.co}"][data-ilo="${t.ilo}"][data-cog="${t.cognitiveLevel}"]`);
                if (rows.length > 0) {
                    scrollEl = rows[0];
                    highlightEls = Array.from(rows);
                } else if (attempts >= 10) {
                    scrollEl = document.querySelector(`[data-ilo-header="${t.co}|${t.ilo}"]`) || document.getElementById(`co-header-${t.co}`);
                }
            } else if (t.ilo && t.ilo !== '\u2014') {
                const rows = document.querySelectorAll(`[data-co="${t.co}"][data-ilo="${t.ilo}"][data-item-id]`);
                if (rows.length > 0) {
                    scrollEl = rows[0];
                    highlightEls = Array.from(rows);
                } else if (attempts >= 10) {
                    scrollEl = document.querySelector(`[data-ilo-header="${t.co}|${t.ilo}"]`) || document.getElementById(`co-header-${t.co}`);
                }
            } else {
                scrollEl = document.getElementById(`co-header-${t.co}`) || document.querySelector(`[data-co="${t.co}"]`);
                const rows = document.querySelectorAll(`[data-co="${t.co}"][data-item-id]`);
                if (rows.length > 0) {
                    highlightEls = Array.from(rows);
                }
            }
            if (scrollEl) {
                clearInterval(navScrollTimerRef.current);
                navScrollTimerRef.current = null;
                scrollEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                highlightEls.forEach(el => {
                    if (previewLayout?.rowPulseHighlight) {
                        el.classList.add(previewLayout.rowPulseHighlight);
                        setTimeout(() => el.classList.remove(previewLayout.rowPulseHighlight), 2000);
                    }
                });
            } else if (attempts >= maxAttempts) {
                clearInterval(navScrollTimerRef.current);
                navScrollTimerRef.current = null;
            }
        }, 50);
    };

    const handleCellClick = (co, ilo, cognitiveLevel, itemNumber, fks = {}) => {
        if (!addingComment) return;
        const scopeKey = `${co || '\u2014'}|${ilo || '\u2014'}|${cognitiveLevel || '\u2014'}|${itemNumber || ''}`;
        const currentKey = activeScope ? `${activeScope.co}|${activeScope.ilo}|${activeScope.cognitiveLevel}|${activeScope.itemNumber || ''}` : '';
        if (scopeKey === currentKey) return;
        setActiveScope({ co: co || '\u2014', ilo: ilo || '\u2014', cognitiveLevel: cognitiveLevel || '\u2014', itemNumber, courseOutcomeId: fks.courseOutcomeId || null, assessmentItemId: fks.assessmentItemId || null });
        setCommentType(itemNumber ? 'Question' : '');
        setCommentAlignmentTag('');
        setCommentBody('');
    };

    const handleStartCommentFromPopup = (t) => {
        if (!t) return;
        const proceed = () => {
            setViewItemsTarget(null);
            setShowComment(true);
            setShowResolvedPH(false);
            setAddingComment(true);
            setActiveScope({
                co: t.co || '\u2014',
                ilo: t.ilo || '\u2014',
                cognitiveLevel: t.cognitiveLevel || '\u2014',
                itemNumber: undefined,
                courseOutcomeId: t.courseOutcomeId || null,
                assessmentItemId: null
            });
            setCommentType('');
            setCommentAlignmentTag('');
            setCommentBody('');
        };

        if (commentBody.trim()) {
            setPendingDiscardAction(() => proceed);
            return;
        }
        proceed();
    };

    const handleAssessmentFileClick = (att, co, ilo) => {
        if (!addingComment) return;
        setActiveScope({
            co: co.co || '\u2014',
            ilo: ilo.id || '\u2014',
            cognitiveLevel: att.filename || '',
            filename: att.filename,
            fileId: att.id,
            itemNumber: '',
            courseOutcomeId: co.dbId || null,
            assessmentItemId: null
        });
        setCommentType('');
        setCommentAlignmentTag('');
        setCommentBody('');
    };

    const handleAssessmentRowClick = (att, co, ilo, row) => {
        if (!addingComment || !row) return;
        setActiveScope({
            co: co.co || '\u2014',
            ilo: ilo.id || '\u2014',
            cognitiveLevel: row.cognitiveLevel || '',
            filename: att?.filename || '',
            fileId: att?.id || null,
            itemNumber: '',
            rowId: row.id,
            courseOutcomeId: co.dbId || null,
            assessmentItemId: Number.isInteger(row.id) ? row.id : null
        });
        setCommentType('');
        setCommentAlignmentTag('');
        setCommentBody('');
    };

    const handleOutputSectionClick = (sectionKind) => {
        if (!addingComment || (sectionKind !== 'instructions' && sectionKind !== 'rubric')) return;
        const label = sectionKind === 'instructions' ? 'Output Instructions' : 'Scoring Rubric';
        setActiveScope({
            co: 'Performance / Output',
            ilo: '\u2014',
            cognitiveLevel: label,
            outputSection: sectionKind,
            filename: '',
            fileId: null,
            itemNumber: '',
            courseOutcomeId: null,
            assessmentItemId: null
        });
        setCommentType('');
        setCommentAlignmentTag('');
        setCommentBody('');
    };

    const handleStartCommentFromAlignment = ({ resolvedTarget, category, draft, co, ilo }) => {
        if (!isProgramHead || effectiveStatus !== 'pending' || isReviewerReadOnly) return;
        const proceed = () => {
            let nextScope = null;
            if (resolvedTarget?.kind === 'output_section') {
                const secKind = resolvedTarget.outputSection === 'rubric' ? 'rubric' : 'instructions';
                nextScope = {
                    co: 'Performance / Output',
                    ilo: '\u2014',
                    cognitiveLevel: secKind === 'instructions' ? 'Output Instructions' : 'Scoring Rubric',
                    outputSection: secKind,
                    filename: '',
                    fileId: null,
                    itemNumber: '',
                    courseOutcomeId: null,
                    assessmentItemId: null
                };
            } else if (resolvedTarget?.kind === 'row' && resolvedTarget.row) {
                const row = resolvedTarget.row;
                const tCo = resolvedTarget.co || co || {};
                const tIlo = resolvedTarget.ilo || ilo || {};
                nextScope = {
                    co: tCo.co || row.co || '\u2014',
                    ilo: tIlo.id || row.ilo || '\u2014',
                    cognitiveLevel: row.cognitiveLevel || '',
                    filename: resolvedTarget.att?.filename || '',
                    fileId: resolvedTarget.att?.id || null,
                    itemNumber: '',
                    rowId: row.id,
                    courseOutcomeId: tCo.dbId || null,
                    assessmentItemId: Number.isInteger(row.id) ? row.id : null
                };
            } else if (resolvedTarget?.kind === 'file' && resolvedTarget.att) {
                const att = resolvedTarget.att;
                const tCo = resolvedTarget.co || co || {};
                const tIlo = resolvedTarget.ilo || ilo || {};
                nextScope = {
                    co: tCo.co || '\u2014',
                    ilo: tIlo.id || '\u2014',
                    cognitiveLevel: att.filename || '',
                    filename: att.filename,
                    fileId: att.id,
                    itemNumber: '',
                    courseOutcomeId: tCo.dbId || null,
                    assessmentItemId: null
                };
            } else {
                const tCo = resolvedTarget?.co || co || {};
                const tIlo = resolvedTarget?.ilo || ilo || {};
                nextScope = {
                    co: tCo.co || '\u2014',
                    ilo: tIlo.id || '\u2014',
                    cognitiveLevel: '',
                    filename: '',
                    fileId: null,
                    itemNumber: '',
                    courseOutcomeId: tCo.dbId || null,
                    assessmentItemId: null
                };
            }

            setViewItemsTarget(null);
            setShowComment(true);
            setShowResolvedPH(false);
            setAddingComment(true);
            setActiveScope(nextScope);
            setCommentType('');
            setCommentAlignmentTag(normalizeAlignmentTag(category));
            setCommentBody(String(draft || '').trim());
            setTimeout(() => {
                if (commentBodyRef.current) {
                    commentBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
                }
            }, 60);
        };

        if (commentBody.trim()) {
            setPendingDiscardAction(() => proceed);
            return;
        }
        proceed();
    };

    const handleAddComment = async () => {
        if (!activeScope || !commentBody.trim()) return;
        const cleanItemType = activeScope.itemNumber ? commentType : '';
        const cleanAlignTag = normalizeAlignmentTag(commentAlignmentTag);
        const encodedType = encodeCommentType(cleanItemType, cleanAlignTag);
        const payload = {
            co: activeScope.co === '\u2014' ? '' : activeScope.co,
            ilo: activeScope.ilo === '\u2014' ? '' : activeScope.ilo,
            cognitiveLevel: activeScope.cognitiveLevel === '\u2014' ? '' : activeScope.cognitiveLevel,
            itemNumber: activeScope.itemNumber || '',
            body: commentBody.trim(),
            courseOutcomeId: activeScope.courseOutcomeId || null,
            assessmentItemId: activeScope.assessmentItemId || null,
        };
        if (encodedType) payload.type = encodedType;
        payload.returnNumber = isProgramHead ? returnCount + 1 : returnCount;
        try {
            setActionError('');
            const saved = await createComment(pcOfferingId, fromExamType, payload);
            setComments(prev => [...prev, {
                id: saved.id,
                scope: { ...activeScope, alignmentTag: cleanAlignTag, returnNumber: payload.returnNumber },
                type: cleanItemType,
                body: commentBody.trim(),
                authorName: authUser?.name || '',
                authorRole: authUser?.activeRole || authUser?.role || '',
                createdAt: new Date().toISOString(),
                timestamp: `${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}`
            }]);
            setActiveScope(null);
            setAddingComment(false);
            setCommentAlignmentTag('');
            setCommentBody('');
        } catch (err) {
            console.error('Failed to save comment:', err);
            setActionError(err?.message || 'Could not save your comment. Please try again.');
        }
    };

    const handleDeleteComment = async (id) => {
        try {
            await deleteComment(pcOfferingId, fromExamType, id);
            setComments(prev => prev.filter(c => c.id !== id));
        } catch (err) {
            console.error('Failed to delete comment:', err);
        }
    };

    const handleCancelComment = () => {
        const proceed = () => {
            setActiveScope(null);
            setAddingComment(false);
            setCommentAlignmentTag('');
            setCommentBody('');
        };

        if (commentBody.trim()) {
            setPendingDiscardAction(() => proceed);
            return;
        }
        proceed();
    };

    useEffect(() => {
        if (!showComment) {
            setAddingComment(false);
            setActiveScope(null);
            setCommentAlignmentTag('');
            setCommentBody('');
        }
    }, [showComment]);

    useEffect(() => {
        if ((addingComment || activeScope) && commentBodyRef.current) {
            commentBodyRef.current.scrollTop = 0;
            setScrolledPastForm(false);
        }
    }, [addingComment, activeScope]);
    const allIlosComplete = rows.every(co => co.ilos.every(ilo => {
        const iloPoints = activeQuestions.filter(q => q.co === co.co && q.ilo === ilo.id).reduce((s, q) => s + (Number(q.points) || 0), 0);
        return iloPoints === (ilo.items || 0);
    }));
    const relevantQuestions = activeQuestions.filter(q => rows.some(co => co.co === q.co));
    const relevantWrittenQuestions = relevantQuestions.filter(q => (q.modeBucket || 'written') !== 'output' && q.itemType !== 'output_criterion');
    const relevantOutputCriteria = relevantQuestions.filter(q => q.modeBucket === 'output' || q.itemType === 'output_criterion');
    const iloMetaByKeyForSubmit = {};
    rows.forEach(co => {
        (co.ilos || []).forEach(ilo => {
            iloMetaByKeyForSubmit[`${co.co}|${ilo.id}`] = ilo;
        });
    });
    const allItemsHavePoints = relevantQuestions.every(q => q.points && Number(q.points) > 0);
    const allItemsHaveBloom = relevantQuestions.every(q => !!q.cognitiveLevel);
    const allItemsHaveValidBloom = relevantQuestions.every(q => {
        if (!q.cognitiveLevel) return false;
        const iloObj = iloMetaByKeyForSubmit[`${q.co}|${q.ilo}`];
        const allowed = getAllowedCognitiveLevels(iloObj || q.ilo);
        return allowed.length === 0 || allowed.includes(q.cognitiveLevel);
    });
    const allFileRowsHaveLabels = relevantWrittenQuestions.every(q => q.source === 'builder' || Boolean(String(q.instruction || q.question || '').trim()));
    const attachmentsByIdMap = Object.fromEntries((attachments || []).map(a => [Number(a.id), a]));
    const allBuilderItemsComplete = relevantWrittenQuestions.every(q => {
        if (q.source !== 'builder') return true;
        const iloSiblings = relevantWrittenQuestions.filter(x => x.source === 'builder' && x.co === q.co && x.ilo === q.ilo);
        return isBuilderItemComplete(q, iloSiblings, attachmentsByIdMap);
    });
    const writtenIloDbIds = new Set();
    const outputIlosForValidation = [];
    rows.forEach(co => {
        (co.ilos || []).forEach(ilo => {
            const m = getIloEffectiveMode(effectiveFormat, iloModes, ilo);
            if (m === 'output') {
                outputIlosForValidation.push({ ...ilo, co: co.co, dbIloId: ilo.iloDbId });
            } else {
                writtenIloDbIds.add(ilo.iloDbId || ilo.id);
            }
        });
    });

    const autoFilterInitRef = useRef(false);
    useEffect(() => {
        autoFilterInitRef.current = false;
    }, [pcOfferingId, fromExamType]);

    useEffect(() => {
        if (autoFilterInitRef.current) return;
        if (!isInstructorReturned || !initialLoadSettled || !showComment || selectedSection !== 'Assessments' || !selectedIlo) return;
        const openAll = comments.filter(c => !c.resolved);
        if (openAll.length === 0) return;
        autoFilterInitRef.current = true;
        const outputIloKeys = new Set(outputIlosForValidation.map(i => `${i.co}|${i.id}`));
        const currentCount = selectedIlo.isOutputPage
            ? openAll.filter(c => {
                if (isCommentTargetParked(c.scope)) return false;
                const outSec = c.scope?.outputSection || (
                    c.scope?.cognitiveLevel === 'Output Instructions'
                        ? 'instructions'
                        : (c.scope?.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
                );
                if (outSec) return true;
                return Boolean(c.scope?.co && c.scope?.ilo && outputIloKeys.has(`${c.scope.co}|${c.scope.ilo}`));
            }).length
            : openAll.filter(c => !isCommentTargetParked(c.scope) && c.scope?.co === selectedIlo.co && c.scope?.ilo === selectedIlo.ilo).length;
        if (currentCount === 0) {
            setCommentIloFilter('all');
        }
    }, [isInstructorReturned, initialLoadSettled, showComment, selectedSection, selectedIlo, comments, outputIlosForValidation]);
    const outputValidation = outputIlosForValidation.length > 0
        ? validateOutputAssessment({
            outputSpec,
            criteria: relevantOutputCriteria,
            outputIlos: outputIlosForValidation,
            attachmentsById: attachmentsByIdMap
        })
        : { valid: true, errors: [] };
    const mixedSplitValid = effectiveFormat !== 'mixed' || (writtenIloDbIds.size > 0 && outputIlosForValidation.length > 0);
    const docAttachments = attachments.filter(a => (a.modeBucket || 'written') !== 'output' && (!a.role || a.role === 'assessment'));
    const relevantAtts = docAttachments.filter(a => writtenIloDbIds.has(a.iloId));
    const allFilesHaveRows = relevantAtts.every(a => relevantWrittenQuestions.some(q => q.source !== 'builder' && String(q.attachmentId) === String(a.id)));
    const iloHasFile = (ilo) => writtenIloDbIds.has(ilo.iloDbId || ilo.id) && relevantAtts.some(a => Number(a.iloId) === Number(ilo.iloDbId || ilo.id));
    const iloHasBuilder = (co, ilo) => relevantQuestions.some(q => q.source === 'builder' && ((q.co === co.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId))));
    const iloHasAssessment = (co, ilo) => iloHasFile(ilo) || iloHasBuilder(co, ilo);
    const allIlosHaveFile = rows.every(co => (co.ilos || []).every(ilo => iloHasAssessment(co, ilo)));
    const canSubmit = !tosTotalError && mixedSplitValid && outputValidation.valid && allIlosComplete && allItemsHavePoints && allItemsHaveBloom && allItemsHaveValidBloom && allFileRowsHaveLabels && allBuilderItemsComplete && allFilesHaveRows && allIlosHaveFile && relevantQuestions.length > 0 && comments.every(c => c.resolved);

    const getSubmitTooltipText = () => {
        if (canSubmit) return '';
        const lines = [];

        // Prioritize unresolved review comments first so they are never truncated out by slice(0, 3)
        if (comments.some(c => !c.resolved)) {
            const unresolvedCount = comments.filter(c => !c.resolved).length;
            lines.push(`Resolve all comments (${unresolvedCount} remaining)`);
        }

        if (!mixedSplitValid) {
            lines.push('Mixed format needs at least 1 Written ILO and 1 Output ILO');
        }

        if (!outputValidation.valid && outputValidation.errors.length > 0) {
            lines.push(outputValidation.errors[0]);
        }

        // (a) mismatch: "CO1 · ILO1 needs 3 more points, CO1 · ILO2 is 1 over" (up to 2 ILOs, then "+N more")
        const mismatchItems = [];
        // (b) an ILO with no file or builder item: "CO1 · ILO1 has no assessment items or file"
        const noRowItems = [];

        rows.forEach(co => {
            (co.ilos || []).forEach(ilo => {
                const iloRows = activeQuestions.filter(q => q.co === co.co && q.ilo === ilo.id);
                const target = ilo.items || 0;
                const iloTag = `${co.co} · ${ilo.id}`;
                if (!iloHasAssessment(co, ilo)) {
                    noRowItems.push(`${iloTag} has no assessment items or file`);
                }
                if (iloRows.length > 0) {
                    const allocated = iloRows.reduce((s, q) => s + (Number(q.points) || 0), 0);
                    if (allocated < target) {
                        const diff = target - allocated;
                        mismatchItems.push(`${iloTag} needs ${diff} more point${diff === 1 ? '' : 's'}`);
                    } else if (allocated > target) {
                        const diff = allocated - target;
                        mismatchItems.push(`${iloTag} is ${diff} over`);
                    }
                }
            });
        });

        if (mismatchItems.length > 0) {
            if (mismatchItems.length > 2) {
                lines.push(`${mismatchItems.slice(0, 2).join(', ')}, +${mismatchItems.length - 2} more`);
            } else {
                lines.push(mismatchItems.join(', '));
            }
        }

        if (noRowItems.length > 0) {
            if (noRowItems.length > 2) {
                lines.push(`${noRowItems.slice(0, 2).join(', ')}, +${noRowItems.length - 2} more`);
            } else {
                lines.push(noRowItems.join(', '));
            }
        }

        const emptyFileItems = [];
        rows.forEach(co => {
            (co.ilos || []).forEach(ilo => {
                const iloDbId = ilo.iloDbId || ilo.id;
                if (!writtenIloDbIds.has(iloDbId)) return;
                const iloAtts = relevantAtts.filter(a => Number(a.iloId) === Number(iloDbId));
                if (iloAtts.length > 0 && iloAtts.some(a => !relevantWrittenQuestions.some(q => String(q.attachmentId) === String(a.id)))) {
                    emptyFileItems.push(`${co.co} · ${ilo.id} has an uploaded file without a point breakdown`);
                }
            });
        });

        if (emptyFileItems.length > 0) {
            if (emptyFileItems.length > 2) {
                lines.push(`${emptyFileItems.slice(0, 2).join(', ')}, +${emptyFileItems.length - 2} more`);
            } else {
                lines.push(emptyFileItems.join(', '));
            }
        }

        if (relevantQuestions.some(q => !q.points || Number(q.points) <= 0 || !q.cognitiveLevel)) {
            lines.push("Some items are missing points or a cognitive level");
        } else if (!allItemsHaveValidBloom) {
            lines.push("Some items use a cognitive level outside their ILO's allowed levels");
        }
        if (!allFileRowsHaveLabels) {
            lines.push("Some uploaded file breakdowns are missing a section label");
        }
        if (!allBuilderItemsComplete) {
            lines.push("Some in-app items are incomplete");
        }
        if (relevantQuestions.length === 0) {
            lines.push("Add at least one assessment item");
        }

        return lines.slice(0, 3).join('\n');
    };

    const cognitiveLevels = [
        'Remembering', 'Understanding', 'Applying',
        'Analyzing', 'Evaluating', 'Creating'
    ];

    const getAggregatedData = () => {
        const data = {};
        rows.forEach(co => {
            data[co.co] = {};
            co.ilos.forEach(ilo => {
                data[co.co][ilo.id] = {};
                cognitiveLevels.forEach(level => { data[co.co][ilo.id][level] = []; });
            });
        });
        activeQuestions.forEach(q => {
            if (q.co && q.ilo && q.cognitiveLevel && q.points && data[q.co] && data[q.co][q.ilo] && Array.isArray(data[q.co][q.ilo][q.cognitiveLevel])) {
                data[q.co][q.ilo][q.cognitiveLevel].push({ span: q.span || 1, points: Number(q.points) });
            }
        });
        return data;
    };

    // Opens the generated TOS document in DocumentViewerModal (matches OVPAA TOS layout)
    const handleExportDemoPdf = async () => {
        if (exportingDoc) return;
        const build = ++buildRef.current;
        setExportingDoc(true);
        setPendingDoc({ title: [courseCode || 'TOS', displayCourseName].filter(Boolean).join(' — ') });
        try {
            const file = await buildTosExportFiles({
                pcOfferingId,
                courseCode: courseCode || 'TOS',
                courseName: displayCourseName || 'Table of Specifications',
                period: fromExamType || 'Midterm',
                semester: displaySemester || '1st Semester',
                schoolYear: displaySchoolYear,
                yearLevel: courseYearLevel,
                outcomes: rows,
                questions: activeQuestions,
                attachments: attachments,
                assessmentFormat: effectiveFormat,
                iloModes,
                outputSpec,
                instructorName: courseInstructor || (!isProgramHead ? (authUser?.name || '') : ''),
                approverName: reviewerDisplayName,
                submittedAt: statusTimestamps.submittedAt,
                approvedAt: statusTimestamps.approvedAt,
            });
            if (build === buildRef.current) setDocFile(file);
            else revokeExportFiles(file);
        } catch (err) {
            console.error('Failed to export TOS:', err);
        } finally {
            setExportingDoc(false);
            setPendingDoc(null);
        }
    };

    // Flush any focused chip/text input (e.g., Identification variant or Matching distractor)
    // before reading questionsRef.current so newly typed values are always included on Save/Submit.
    const flushActiveInputAndWait = async () => {
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
            active.blur();
            await new Promise(resolve => setTimeout(resolve, 50));
        }
    };

    const persistDraftToDb = async ({ silent = false } = {}) => {
        if (!pcOfferingId) return true;
        // Strictly serialize DB writes so overlapping saves never duplicate newly added items
        if (inFlightSaveRef.current) {
            try {
                await inFlightSaveRef.current;
            } catch {
                // Previous save failed; continue with the latest state
            }
        }

        const run = async () => {
            if (!silent) {
                await flushActiveInputAndWait();
            }
            const saveStartSeq = editSeqRef.current;
            const latestRows = rowsRef.current;
            const rawQuestions = questionsRef.current || [];
            // Keep blank MC choices intact during background auto-save so a newly added empty choice isn't stripped while editing;
            // trim trailing blank choices on explicit flush (Back / Submit).
            const latestQuestions = silent ? rawQuestions : rawQuestions.map(trimBlankMcChoices);
            const canSaveOutcomes = outcomesLoadedRef.current && !tosTotalErrorRef.current && latestRows.every(r => r.dbId && Number(r.totalPoints) > 0 && (r.ilos || []).every(ilo => Number(ilo.items) > 0));
            const outcomesPayload = latestRows.map(r => ({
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
            const ops = [];
            let saveItemsIdx = -1;
            if (canSaveOutcomes) {
                ops.push({ label: 'outcomes', promise: saveOutcomes(pcOfferingId, outcomesPayload, fromExamType) });
            }
            if (itemsLoadedRef.current) {
                saveItemsIdx = ops.length;
                ops.push({ label: 'items', promise: saveItems(pcOfferingId, fromExamType, latestQuestions) });
            }
            const curAssessmentName = assessmentNameRef.current;
            ops.push({
                label: 'course',
                promise: updateCourse(pcOfferingId, {
                    ...(curAssessmentName ? { assessmentName: curAssessmentName } : {}),
                    examPeriod: fromExamType,
                    assessmentFormat: fromExamType === 'Finals' ? assessmentFormatRef.current : 'written',
                    iloModes: fromExamType === 'Finals' ? iloModesRef.current : {},
                    outputSpec: fromExamType === 'Finals' ? outputSpecRef.current : null,
                })
            });
            if (ops.length === 0) return true;
            const results = await Promise.allSettled(ops.map(o => o.promise));
            const failed = results.find(r => r.status === 'rejected');
            if (failed) {
                throw failed.reason || new Error('Failed to save draft changes');
            }
            if (saveItemsIdx >= 0) {
                const savedData = results[saveItemsIdx]?.value;
                if (Array.isArray(savedData)) {
                    const lookup = iloLookupRef.current;
                    if (editSeqRef.current === saveStartSeq) {
                        // No newer edits occurred during the save: sync DB IDs while preserving stable _clientKey and cleared points input
                        const nextQuestions = savedData.map((q, idx) => {
                            const sent = latestQuestions[idx];
                            const info = lookup[q.iloId] || {};
                            const clientKey = sent?._clientKey || String(sent?.id ?? q.id);
                            const preservedPoints = (sent && sent.points === '' && Number(q.points) === 0) ? '' : q.points;
                            return {
                                ...q,
                                points: preservedPoints,
                                _clientKey: clientKey,
                                co: info.co || q.iloItem?.courseOutcome?.co || q.iloItem?.outcome?.co || sent?.co || '',
                                ilo: info.iloLabel || sent?.ilo || ''
                            };
                        });
                        questionsRef.current = nextQuestions;
                        setQuestions(nextQuestions);
                    } else {
                        // User kept editing while save was in flight: never overwrite newer text.
                        // Backfill newly assigned DB IDs onto matching temporary-ID items so the next save updates them in place.
                        const tempIdToRealId = new Map();
                        latestQuestions.forEach((sent, idx) => {
                            const saved = savedData[idx];
                            if (sent && saved && String(sent.id) !== String(saved.id)) {
                                tempIdToRealId.set(String(sent.id), saved.id);
                            }
                        });
                        if (tempIdToRealId.size > 0) {
                            const applyIdRemap = (list) => list.map(q => {
                                const mappedId = tempIdToRealId.get(String(q.id));
                                if (mappedId == null) return q;
                                return {
                                    ...q,
                                    id: mappedId,
                                    _clientKey: q._clientKey || String(q.id)
                                };
                            });
                            if (Array.isArray(questionsRef.current)) {
                                questionsRef.current = applyIdRemap(questionsRef.current);
                            }
                            setQuestions(prev => applyIdRemap(prev));
                        }
                    }
                }
            }
            if (editSeqRef.current === saveStartSeq) {
                setIsDirty(false);
            }
            if (!silent) {
                setActionError('');
            }
            return true;
        };

        const promise = run();
        inFlightSaveRef.current = promise;
        try {
            return await promise;
        } finally {
            if (inFlightSaveRef.current === promise) {
                inFlightSaveRef.current = null;
            }
        }
    };

    const runAutoSave = async ({ silent = true } = {}) => {
        if (!pcOfferingId || readOnly || isProgramHead) return;
        if (draftSaveTimerRef.current) {
            clearTimeout(draftSaveTimerRef.current);
            draftSaveTimerRef.current = null;
        }
        if (mountedRef.current) setDraftSaveState('saving');
        try {
            await persistDraftToDb({ silent });
            if (!mountedRef.current) return;
            if (isDirtyRef.current) {
                // Newer edits arrived while saving; ensure a follow-up save is scheduled
                if (!draftSaveTimerRef.current) {
                    draftSaveTimerRef.current = setTimeout(() => {
                        draftSaveTimerRef.current = null;
                        runAutoSave({ silent: true });
                    }, 1000);
                }
            } else {
                setDraftSaveState('saved');
            }
        } catch (err) {
            console.error('Auto-save draft failed:', err);
            if (mountedRef.current) setDraftSaveState('error');
        }
    };

    // Debounced auto-save (~1.5s after editing stops)
    useEffect(() => {
        if (!pcOfferingId || readOnly || isProgramHead || !initialLoadSettled || autoSaveTick === 0) return;
        setDraftSaveState(prev => (prev === 'error' ? 'idle' : prev));
        if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = setTimeout(() => {
            draftSaveTimerRef.current = null;
            runAutoSave({ silent: true });
        }, 1500);
        return () => {
            if (draftSaveTimerRef.current) {
                clearTimeout(draftSaveTimerRef.current);
                draftSaveTimerRef.current = null;
            }
        };
    }, [autoSaveTick, pcOfferingId, readOnly, isProgramHead, initialLoadSettled]);

    const handleNavigateBack = async () => {
        setNavigating(true);
        if (draftSaveTimerRef.current) {
            clearTimeout(draftSaveTimerRef.current);
            draftSaveTimerRef.current = null;
        }
        if (pcOfferingId && !readOnly && (isDirtyRef.current || inFlightSaveRef.current)) {
            try {
                await persistDraftToDb({ silent: false });
            } catch (err) {
                console.error('Save failed:', err);
            }
        }
        navigate('/instructor/assigned-tos', { state: { initialStatus: effectiveStatus, examType: fromExamType } });
    };

    const handleStartApprove = () => {
        setShowApproveConfirm(true);
    };

    const handleStartReturn = () => {
        if (!hasCurrentRoundComments) return;
        setShowReturnConfirm(true);
    };

    const handleApprove = async () => {
        if (!pcOfferingId || approveLoading) return;
        setApproveLoading(true);
        try {
            await updateStatus(pcOfferingId, fromExamType, 'approved');
            setShowApproveConfirm(false);
            setApproveLoading(false);
            setComments(prev => prev.filter(c => c.resolved));
            setDoneModal({
                title: 'TOS approved',
                message: fromExamType === 'Midterm'
                    ? 'It has been approved, published to the Approved TOS Repository, and Finals TOS is now unlocked.'
                    : 'It has been approved and published to the Approved TOS Repository.',
                buttonLabel: 'Back to TOS Review',
                navState: {
                    tosStatusUpdate: { pcOfferingId, courseCode, examType: fromExamType, newStatus: 'approved' },
                    initialStatus: 'approved',
                    examType: fromExamType
                }
            });
        } catch (err) {
            console.error('Approve failed:', err);
            setApproveLoading(false);
            setShowApproveConfirm(false);
            setActionError(err?.message || 'Could not approve this TOS. Please try again.');
        }
    };

    const handleReturn = async () => {
        if (!pcOfferingId || returnLoading) return;
        setReturnLoading(true);
        try {
            await updateStatus(pcOfferingId, fromExamType, 'returned');
            setShowReturnConfirm(false);
            setReturnLoading(false);
            setDoneModal({
                title: 'TOS returned',
                message: 'It has been returned to the instructor with your review comments for revision.',
                buttonLabel: 'Back to TOS Review',
                navState: {
                    tosStatusUpdate: { pcOfferingId, courseCode, examType: fromExamType, newStatus: 'returned' },
                    initialStatus: 'returned',
                    examType: fromExamType
                }
            });
        } catch (err) {
            console.error('Return failed:', err);
            setReturnLoading(false);
            setShowReturnConfirm(false);
            setActionError(err?.message || 'Could not return this TOS. Please try again.');
        }
    };

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            if (resolveTimerRef.current) clearTimeout(resolveTimerRef.current);
            if (navScrollTimerRef.current) clearInterval(navScrollTimerRef.current);
            if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
        };
    }, []);

    const handleCommentNavigation = (c) => {
        setActiveCommentId(c.id);
        if (isCommentTargetParked(c.scope)) {
            return;
        }
        const outputSection = c.scope.outputSection || (
            c.scope.cognitiveLevel === 'Output Instructions'
                ? 'instructions'
                : (c.scope.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
        );
        const isFile = !outputSection && !!(c.scope.filename || c.scope.fileId || (c.scope.cognitiveLevel && !BLOOM_LEVELS.includes(c.scope.cognitiveLevel) && c.scope.cognitiveLevel !== 'Points' && c.scope.cognitiveLevel !== 'Number of Items'));
        if (isProgramHead && phSection !== 'Assessments') setPhSection('Assessments');
        else if (!isProgramHead && selectedSection !== 'Assessments') {
            const nextParams = new URLSearchParams(searchParams);
            nextParams.set('section', 'Assessments');
            setSearchParams(nextParams);
        }
        viewItemsNavRef.current = true;
        setViewMode('group');
        const coSet = new Set(c.scope.ilo && c.scope.ilo !== '\u2014' ? questions.map(q => q.co).filter(Boolean) : [c.scope.co]);
        const iloSet = c.scope.ilo && c.scope.ilo !== '\u2014' ? new Set([`${c.scope.co}|${c.scope.ilo}`]) : new Set();
        setExpandedCOs(coSet);
        setExpandedILOs(iloSet);
        setNavTargetScope({ co: c.scope.co, ilo: c.scope.ilo, cognitiveLevel: c.scope.cognitiveLevel, outputSection, itemId: c.scope.assessmentItemId || null, _ts: Date.now() });
        if (navScrollTimerRef.current) clearInterval(navScrollTimerRef.current);
        let attempts = 0;
        const maxAttempts = 30;
        navScrollTimerRef.current = setInterval(() => {
            attempts++;
            const co = c.scope.co;
            const ilo = c.scope.ilo;
            const cog = c.scope.cognitiveLevel;
            const itemId = c.scope.assessmentItemId || c.scope.rowId;
            const filename = c.scope.filename || (!itemId && isFile ? cog : null);
            let scrollEl = null;
            let highlightEls = [];

            if (outputSection) {
                const secEl = document.querySelector(`[data-output-section="${outputSection}"]`);
                if (secEl) {
                    scrollEl = secEl;
                    highlightEls = [secEl];
                }
            }
            if (!scrollEl && itemId) {
                const rowEl = document.querySelector(`[data-item-id="${itemId}"]`);
                if (rowEl) {
                    scrollEl = rowEl;
                    highlightEls = [rowEl];
                }
            }
            if (!scrollEl && c.scope.fileId && !itemId) {
                const fileEl = document.querySelector(`[data-file-id="${c.scope.fileId}"]`);
                if (fileEl) {
                    scrollEl = fileEl;
                    highlightEls = [fileEl];
                }
            }
            if (!scrollEl && filename && !itemId) {
                const fileEl = document.querySelector(`[data-filename="${filename}"][data-co="${co}"][data-ilo="${ilo}"]`) ||
                               document.querySelector(`[data-filename="${filename}"]`);
                if (fileEl) {
                    scrollEl = fileEl;
                    highlightEls = [fileEl];
                }
            }
            if (!scrollEl && co && ilo && cog && BLOOM_LEVELS.includes(cog)) {
                const cogRows = document.querySelectorAll(`[data-co="${co}"][data-ilo="${ilo}"][data-cog="${cog}"]`);
                if (cogRows.length > 0) {
                    scrollEl = cogRows[0];
                    highlightEls = Array.from(cogRows);
                }
            }
            if (!scrollEl && co && ilo && !itemId && !c.scope.fileId && !filename) {
                const fileCards = document.querySelectorAll(`[data-co="${co}"][data-ilo="${ilo}"][data-file-id]`);
                if (fileCards.length > 0) {
                    scrollEl = fileCards[0];
                    highlightEls = Array.from(fileCards);
                }
            }
            if (!scrollEl && (attempts >= 10 || (!itemId && !c.scope.fileId && !filename && (!cog || !BLOOM_LEVELS.includes(cog))))) {
                scrollEl = document.querySelector(`[data-ilo-header="${co}|${ilo}"]`) || document.getElementById(`co-header-${co}`);
                if (scrollEl) highlightEls = [scrollEl];
            }
            if (scrollEl) {
                clearInterval(navScrollTimerRef.current);
                navScrollTimerRef.current = null;
                scrollEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                highlightEls.forEach(el => {
                    if (previewLayout?.rowPulseHighlight) {
                        el.classList.add(previewLayout.rowPulseHighlight);
                        setTimeout(() => el.classList.remove(previewLayout.rowPulseHighlight), 2000);
                    }
                });
            } else if (attempts >= maxAttempts) {
                clearInterval(navScrollTimerRef.current);
                navScrollTimerRef.current = null;
            }
        }, 50);
    };

    const openComments = comments.filter(c => !c.resolved);

    const InfoBadge = ({ text }) => (
        text ? (
            <span className={layout.infoBadge}>
                <button
                    type="button"
                    className={layout.infoIcon}
                    aria-label={text}
                    onClick={e => e.stopPropagation()}
                >
                    i
                </button>
                <span className={layout.infoTooltip}>{text}</span>
            </span>
        ) : null
    );


    return (
        <>
            <div className={styles.container}>
                
                    {/* Two-tier header, same design as the Learning Plan's (composition SyllabusSections "NAV-04") */}
                    <nav className={`${nav.nav04} ${tosNav.nav}`} aria-label="TOS sections">
                        {/* Tier 1: course identity + actions */}
                        <div className={`${nav.nav04Top} ${tosNav.flushX} ${tosNav.flushTop}`}>
                            <div className={nav.nav04Crumb}>
                                <button
                                    type="button"
                                    className={nav.btnBackSquare}
                                    title="Back to courses"
                                    aria-label="Back to courses"
                                    onClick={() => {
                                        if (isProgramHead) {
                                            navigate(reviewerBasePath, { state: { initialStatus: effectiveStatus, examType: fromExamType } });
                                        } else if (readOnly) {
                                            navigate('/instructor/assigned-tos', { state: { initialStatus: effectiveStatus, examType: fromExamType } });
                                        } else {
                                            handleNavigateBack();
                                        }
                                    }}
                                >
                                    <ChevronLeft size={15} strokeWidth={1.85} />
                                </button>
                                {Boolean(pcOfferingId) && !initialLoadSettled && !courseCodeState ? (
                                    <Loading label="Loading course header…">
                                        <div className={nav.crumbText} style={{ gap: 8 }}>
                                            <Bone inline w={68} h={14} />
                                            <Bone inline w={180} h={14} />
                                            <Bone inline w={62} h={18} radius={9999} />
                                        </div>
                                    </Loading>
                                ) : !accessError && courseCode ? (
                                    <div className={nav.crumbText} title={`${courseCode}${displayCourseName ? ` — ${displayCourseName}` : ''} (${fromExamType})`}>
                                        <span className={nav.crumbCode}>{courseCode}</span>
                                        {displayCourseName && <span className={nav.crumbSep}>/</span>}
                                        {displayCourseName && <span className={nav.crumbTitle}>{displayCourseName}</span>}
                                        <span className={nav.crumbSep}>/</span>
                                        <span className={tosNav.crumbPeriod}>{fromExamType}</span>
                                        {STATUS_PILL_LABELS[effectiveStatus] && (
                                            <span
                                                className={`${nav.statusPill} ${nav[`statusPill_${effectiveStatus}`] || ''}`}
                                                title={effectiveStatus === 'approved' && statusTimestamps.approvedAt ? `Approved ${new Date(statusTimestamps.approvedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : undefined}
                                            >
                                                {STATUS_PILL_LABELS[effectiveStatus]}
                                            </span>
                                        )}
                                        {isOverdue && (
                                            <span
                                                className={`${nav.statusPill} ${tosNav.pillOverdue}`}
                                                title={deadline ? `Due ${new Date(deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : 'Past due date'}
                                            >
                                                <AlertTriangle size={11} aria-hidden="true" />
                                                Overdue
                                            </span>
                                        )}
                                    </div>
                                ) : null}
                            </div>

                            <div className={nav.nav04Actions}>
                        {accessError ? null : isReturnedView ? (
                            <>
                                <button
                                    type="button"
                                    ref={commentBtnRef}
                                    className={`${nav.btnGhost} ${showComment ? tosNav.btnActive : ''}`}
                                    onClick={toggleCommentPanel}
                                    title={showComment ? 'Hide comments panel for wider table view' : 'Show comments panel'}
                                >
                                    <MessageSquare size={14} strokeWidth={1.85} />
                                    <span>Comments</span>
                                    {comments.filter(c => !c.resolved).length > 0 && (
                                        <span className={layout.commentCountBadge}>{comments.filter(c => !c.resolved).length}</span>
                                    )}
                                </button>
                                <span className={tosNav.navNote}>{isPastTerm ? 'Past Term · View Only' : 'View Only'}</span>
                            </>
                        ) : isProgramHead ? (
                            effectiveStatus === 'approved' ? (
                                <>
                                    <button type="button" className={nav.btnGhost} onClick={() => setShowHistoryLog(true)}>
                                        <Clock size={14} strokeWidth={1.85} /> History Log
                                    </button>
                                    <button type="button" className={nav.btnGhost} disabled={exportingDoc} onClick={handleExportDemoPdf}>
                                        {exportingDoc
                                            ? <ShimmerProgressBar inline width={22} label="Preparing Table of Specifications…" />
                                            : <Download size={14} strokeWidth={1.85} />}
                                        {exportingDoc ? 'Exporting…' : 'Export'}
                                    </button>
                                </>
                            ) : effectiveStatus === 'pending' ? (
                                isReviewerReadOnly ? (
                                    <span
                                        className={tosNav.navNote}
                                        title={isPastTerm ? 'Past terms are read-only' : (courseReviewerRole === 'dean' ? 'Submitted by a Program Head — routed to Dean for review' : 'Routed to Program Head for review')}
                                    >
                                        {isPastTerm ? 'Past Term · View Only' : (courseReviewerRole === 'dean' ? 'Escalated to Dean · View Only' : 'View Only')}
                                    </span>
                                ) : (
                                <>
                                    <button
                                        type="button"
                                        ref={commentBtnRef}
                                        className={`${nav.btnGhost} ${showComment ? tosNav.btnActive : ''}`}
                                        onClick={toggleCommentPanel}
                                    >
                                        <MessageSquare size={14} strokeWidth={1.85} />
                                        <span>Comments</span>
                                        {comments.filter(c => !c.resolved).length > 0 && (
                                            <span className={layout.commentCountBadge}>{comments.filter(c => !c.resolved).length}</span>
                                        )}
                                    </button>
                                    {hasCurrentRoundComments ? (
                                        <button
                                            type="button"
                                            className={`${nav.btnGhost} ${tosNav.btnDanger}`}
                                            disabled={returnLoading}
                                            onClick={handleStartReturn}
                                        >
                                            {returnLoading ? <ShimmerProgressBar inline width={24} label="Returning Table of Specifications…" /> : <RotateCcw size={14} strokeWidth={1.85} />}
                                            {returnLoading ? 'Returning…' : 'Return'}
                                        </button>
                                    ) : (
                                        <button type="button" className={nav.btnSubmit} onClick={handleStartApprove} disabled={approveLoading}>
                                            {approveLoading ? <ShimmerProgressBar inline width={24} label="Approving Table of Specifications…" /> : <CheckCircle size={14} strokeWidth={1.85} />}
                                            {approveLoading ? 'Approving…' : 'Approve'}
                                        </button>
                                    )}
                                </>
                                )
                            ) : (
                                <span className={tosNav.navNote}>{isPastTerm ? 'Past Term · View Only' : 'View Only'}</span>
                            )
                        ) : readOnly ? (
                            effectiveStatus === 'approved' ? (
                                <>
                                    <button type="button" className={nav.btnGhost} onClick={() => setShowHistoryLog(true)}>
                                        <Clock size={14} strokeWidth={1.85} /> History Log
                                    </button>
                                    <button type="button" className={nav.btnGhost} disabled={exportingDoc} onClick={handleExportDemoPdf}>
                                        {exportingDoc
                                            ? <ShimmerProgressBar inline width={22} label="Preparing Table of Specifications…" />
                                            : <Download size={14} strokeWidth={1.85} />}
                                        {exportingDoc ? 'Exporting…' : 'Export'}
                                    </button>
                                </>
                            ) : (
                                <>
                                    {isInstructorPendingWithComments && (
                                        <button
                                            type="button"
                                            ref={commentBtnRef}
                                            className={`${nav.btnGhost} ${showComment ? tosNav.btnActive : ''}`}
                                            onClick={toggleCommentPanel}
                                            title={showComment ? 'Hide past return comments' : 'View comments from past returns'}
                                        >
                                            <Clock size={14} strokeWidth={1.85} />
                                            <span>Past Returns</span>
                                            <span className={layout.commentCountBadge}>
                                                {comments.filter(c => c.scope.returnNumber > 0 && c.scope.returnNumber <= pastReturnMax).length}
                                            </span>
                                        </button>
                                    )}
                                    <span className={tosNav.navNote}>
                                        {isPastTerm ? 'Past Term · View Only' : (isPeriodLocked ? 'Locked · View Only' : 'View Only')}
                                    </span>
                                </>
                            )
                        ) : (
                        <>
                        {draftSaveState === 'error' ? (
                            <button
                                type="button"
                                className={tosNav.autoSaveError}
                                onClick={() => runAutoSave({ silent: true })}
                                title="Auto-save could not reach the server. Click to retry."
                            >
                                <AlertTriangle size={13} strokeWidth={2} /> Save failed · Retry
                            </button>
                        ) : (draftSaveState === 'saving' || isDirty) ? (
                            <span className={`${tosNav.autoSaveStatus} ${tosNav.autoSaveSaving}`} role="status" aria-live="polite">
                                <ShimmerProgressBar inline width={22} label="Saving draft changes…" /> Saving…
                            </span>
                        ) : initialLoadSettled ? (
                            <span
                                className={`${tosNav.autoSaveStatus} ${tosNav.autoSaveSaved}`}
                                role="status"
                                aria-live="polite"
                                title="All changes are saved automatically"
                            >
                                <Check size={13} strokeWidth={2.2} /> Saved
                            </span>
                        ) : null}
                        {isInstructorReturned && (
                            <button
                                type="button"
                                ref={commentBtnRef}
                                className={`${nav.btnGhost} ${showComment ? tosNav.btnActive : ''}`}
                                onClick={toggleCommentPanel}
                                title={showComment ? 'Hide review comments panel for wider editing space' : 'Show review comments panel'}
                            >
                                <MessageSquare size={14} strokeWidth={1.85} />
                                <span>Comments</span>
                                {comments.filter(c => !c.resolved).length > 0 && (
                                    <span className={layout.commentCountBadge}>{comments.filter(c => !c.resolved).length}</span>
                                )}
                            </button>
                        )}

                        <div className={nav.submitWrapper} style={{ flexShrink: 0 }}>
                            <button
                                type="button"
                                className={`${nav.btnSubmit} ${!canSubmit ? nav.submitDisabled : ''}`}
                                disabled={!canSubmit}
                                aria-disabled={!canSubmit}
                                    onClick={async () => {
                                        if (submitGuardRef.current || submitLoading) return;
                                        submitGuardRef.current = true;
                                        await flushActiveInputAndWait();
                                        const { errors, fieldKeys } = validateTOS();
                                        setErrorFields(fieldKeys);
                                        const hasErrors = errors.outcomeOverview.length > 0 || errors.assessmentMapping.length > 0 || errors.tosSummary.length > 0;
                                        if (hasErrors) {
                                            submitGuardRef.current = false;
                                            setExportErrors(errors);
                                            setShowExportErrorModal(true);
                                        } else if (courseCode) {
                                            if (draftSaveTimerRef.current) {
                                                clearTimeout(draftSaveTimerRef.current);
                                                draftSaveTimerRef.current = null;
                                            }
                                            setSubmitLoading(true);
                                            setActionError('');
                                            try {
                                                await persistDraftToDb({ silent: false });
                                                if (mountedRef.current) setDraftSaveState('saved');
                                                setIsPreviewOpen(true);
                                            } catch (err) {
                                                console.error('Pre-submit save failed:', err);
                                                setActionError(err?.message || 'Could not save your changes before previewing. Please try again.');
                                            } finally {
                                                setSubmitLoading(false);
                                                submitGuardRef.current = false;
                                            }
                                        } else {
                                            submitGuardRef.current = false;
                                            setIsPreviewOpen(true);
                                        }
                                    }}
                            >
                                {submitLoading ? <ShimmerProgressBar inline width={24} label={isInstructorReturned ? 'Preparing resubmission…' : 'Preparing submission…'} /> : <Send size={14} strokeWidth={1.85} />}
                                {submitLoading ? (isInstructorReturned ? 'Resubmitting…' : 'Submitting…') : (isInstructorReturned ? 'Resubmit' : 'Submit')}
                            </button>
                            {!canSubmit && (
                                <span className={layout.tosSubmitTooltip}>{getSubmitTooltipText()}</span>
                            )}
                        </div>
                        </>
                        )}
                            </div>
                        </div>

                        {/* Tier 2: full-label section tab rail */}
                        {!accessError && (
                        <div className={`${nav.nav04Bottom} ${tosNav.flushX} ${tosNav.railWithRight}`} role="tablist" aria-label="TOS section">
                            <div className={tosNav.railTabsGroup}>
                                {sectionSteps.map((step) => {
                                    const locked = isSectionLocked(step.id);
                                    return (
                                        <button
                                            key={step.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={selectedSection === step.id}
                                            aria-disabled={locked}
                                            disabled={locked}
                                            title={locked ? 'Enter a valid TOS Total Points in Outcome Overview first' : undefined}
                                            className={`${nav.railTab} ${selectedSection === step.id ? nav.railTabActive : ''}`}
                                            style={locked ? { opacity: 0.48, cursor: 'not-allowed', display: 'inline-flex', alignItems: 'center', gap: 5 } : undefined}
                                            onClick={() => handleSectionChange(step.id)}
                                        >
                                            {locked && <Lock size={12} aria-hidden="true" />}
                                            <span>{step.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                            {fromExamType === 'Finals' && (() => {
                                if (!initialLoadSettled) {
                                    return (
                                        <div className={tosNav.railRight}>
                                            <Bone inline w={144} h={24} radius={7} />
                                        </div>
                                    );
                                }
                                const fmtLabel = effectiveFormat === 'output'
                                    ? 'Performance / Output'
                                    : effectiveFormat === 'mixed'
                                        ? 'Mixed'
                                        : 'Written Exam';
                                const canEditFormat = !readOnly && !isProgramHead && !isSectionLocked('Assessments');
                                const needsSplitFix = effectiveFormat === 'mixed' && !mixedSplitValid;
                                return (
                                    <div className={tosNav.railRight}>
                                        {canEditFormat ? (
                                            <button
                                                type="button"
                                                className={`${tosNav.finalsFormatBtn}${needsSplitFix ? ` ${tosNav.finalsFormatBtnWarn}` : ''}`}
                                                onClick={() => {
                                                    if (selectedSection !== 'Assessments') {
                                                        handleSectionChange('Assessments');
                                                    }
                                                    setFormatModalTrigger(t => t + 1);
                                                }}
                                                title={needsSplitFix
                                                    ? 'Mixed Finals requires at least 1 Written and 1 Output outcome'
                                                    : 'Change Finals assessment format (Written, Output, or Mixed)'}
                                            >
                                                <Sliders size={12} aria-hidden="true" />
                                                <span className={tosNav.finalsFormatLabel}>Format:</span>
                                                <span className={effectiveFormat === 'written' ? tosNav.finalsFormatValue : tosNav.finalsFormatValueOutput}>
                                                    {fmtLabel}
                                                </span>
                                                <span className={tosNav.finalsFormatSep} aria-hidden="true">·</span>
                                                <span className={needsSplitFix ? tosNav.finalsFormatActionWarn : tosNav.finalsFormatAction}>
                                                    {needsSplitFix ? 'Fix split' : (effectiveFormat === 'mixed' ? 'Edit' : 'Change')}
                                                </span>
                                            </button>
                                        ) : (
                                            <span className={tosNav.finalsFormatBadge} title="Finals assessment format">
                                                <span className={tosNav.finalsFormatLabel}>Format:</span>
                                                <span className={effectiveFormat === 'written' ? tosNav.finalsFormatValue : tosNav.finalsFormatValueOutput}>
                                                    {fmtLabel}
                                                </span>
                                            </span>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                        )}
                    </nav>

                {!accessError && isPeriodLocked && initialLoadSettled && (
                    <div
                        role="status"
                        style={{
                            margin: '8px 20px 0',
                            padding: '10px 14px',
                            borderRadius: 8,
                            border: '1px solid #FDE68A',
                            background: '#FFFBEB',
                            color: '#92400E',
                            fontSize: 13,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8
                        }}
                    >
                        <Lock size={15} style={{ flexShrink: 0 }} />
                        <span>{periodLock?.reason || 'This Table of Specifications is currently locked and cannot be edited yet.'}</span>
                    </div>
                )}

                {actionError && (
                    <div
                        role="alert"
                        style={{
                            margin: '8px 20px 0',
                            padding: '10px 14px',
                            borderRadius: 8,
                            border: '1px solid #FECACA',
                            background: '#FEF2F2',
                            color: '#991B1B',
                            fontSize: 13,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10
                        }}
                    >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                            <span>{actionError}</span>
                        </span>
                        <button
                            type="button"
                            onClick={() => setActionError('')}
                            aria-label="Dismiss error"
                            style={{ background: 'transparent', border: 'none', color: '#991B1B', cursor: 'pointer', padding: 2, display: 'inline-flex' }}
                        >
                            <X size={15} />
                        </button>
                    </div>
                )}

                <div className={styles['dynamic-sections']} style={{ position: 'relative' }}>
                    {navigating && (
                        <div style={{ position: 'sticky', top: 0, zIndex: 50, marginBottom: 8 }}>
                            <ShimmerProgressBar label="Loading section…" style={{ padding: 0 }} />
                        </div>
                    )}
                    {(isLoading || (Boolean(pcOfferingId) && !initialLoadSettled)) ? (
                        <TosWorkspaceSkeleton
                            mode={
                                selectedSection === 'Assessments'
                                    ? 'assessments'
                                    : (selectedSection === 'Table of Specifications Report' || selectedSection === 'TOS Summary')
                                        ? 'report'
                                        : 'overview'
                            }
                            label="Loading Table of Specifications…"
                        />
                    ) : accessError ? (
                        <div
                            role="alert"
                            style={{
                                margin: '40px auto',
                                maxWidth: 460,
                                padding: '28px 24px',
                                borderRadius: 12,
                                border: '1px solid #E5E7EB',
                                background: '#FFFFFF',
                                textAlign: 'center',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 12
                            }}
                        >
                            <Lock size={28} color="#B91C1C" />
                            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: '#111827' }}>
                                {accessError.status === 404 ? 'Table of Specifications Not Found' : 'Access Denied'}
                            </h3>
                            <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563', lineHeight: 1.5 }}>
                                {accessError.message}
                            </p>
                            <button
                                type="button"
                                className={nav.btnGhost}
                                onClick={() => navigate(isProgramHead ? reviewerBasePath : '/instructor/assigned-tos')}
                                style={{ marginTop: 4 }}
                            >
                                <ChevronLeft size={14} /> Back to TOS List
                            </button>
                        </div>
                    ) : isProgramHead ? (
                        <div className={layout.panelLayout}>
                            <div className={layout.panelMain}>
                                {selectedSection === 'Table of Specifications Report' && (
                                <section>
                                    {(() => {
                                        const aggregatedData = getAggregatedData();
                                        const totalHours = rows.reduce((sum, co) => sum + (co.totalHours || 0), 0);
                                        const totalPercentage = Math.min(rows.reduce((sum, co) => sum + (co.totalPercentage || 0), 0), 100);
                                        const totalPoints = rows.reduce((sum, co) => sum + (co.totalPoints || 0), 0);
                                        const totalCognitive = cognitiveLevels.map(level => {
                                            return rows.reduce((sum, co) => {
                                                return sum + co.ilos.reduce((iloSum, ilo) => {
                                                    const items = aggregatedData[co.co][ilo.id][level];
                                                    return iloSum + items.reduce((s, item) => s + (Number(item.points) || 0), 0);
                                                }, 0);
                                            }, 0);
                                        });
                                        return (
                                            <div className={previewLayout.tableWrapper}>
                                                <div
                                                    style={{
                                                        display: 'grid',
                                                        gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)',
                                                        gap: '8px 32px',
                                                        padding: '12px 18px',
                                                        marginBottom: 18,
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
                                                            {courseCode && displayCourseName ? `${courseCode} - ${displayCourseName}` : (courseCode || displayCourseName)}
                                                        </span>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                                                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>Type:</strong>
                                                        <span style={{ color: '#0F172A', fontWeight: 500 }}>{fromExamType || assessmentName}</span>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                                                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>Semester:</strong>
                                                        <span style={{ color: '#0F172A', fontWeight: 500 }}>{displaySemester || '—'}</span>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                                                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>School Year:</strong>
                                                        <span style={{ color: '#0F172A', fontWeight: 500 }}>{displaySchoolYear || '—'}</span>
                                                    </div>
                                                </div>
                                                <table className={`${previewLayout.qctable} ${previewLayout.TOSTable}`}>
                                                    <thead>
                                                    <tr>
                                                        <th rowSpan={2} className={previewLayout.headerCell}>COs & ILOs</th>
                                                        <th rowSpan={2} className={previewLayout.headerCell}>No. of Hours</th>
                                                        <th rowSpan={2} className={previewLayout.headerCell}>%</th>
                                                        <th rowSpan={2} className={previewLayout.headerCell}>Points</th>
                                                        <th colSpan={6} className={previewLayout.headerCell}>Cognitive Levels</th>
                                                    </tr>
                                                    <tr className={previewLayout['sub-column']}>
                                                        {cognitiveLevels.map(level => (
                                                            <th key={level} className={previewLayout.lighten}>{level}</th>
                                                        ))}
                                                    </tr>
                                                    </thead>
                                                    <tbody>
                                                    {rows.map(co => (
                                                        <React.Fragment key={co.co}>
                                                            <tr data-tos-row={co.co} style={{ background: '#F9FAFB', height: '50px' }}>
                                                                 <td><div className={previewLayout.cellBox} style={{ fontWeight: 'bold' }}>{co.co}<InfoBadge text={co.description} /></div></td>
                                                                <td><div className={previewLayout.cellBox}>{co.totalHours || 0}</div></td>
                                                                <td><div className={previewLayout.cellBox}>{co.totalPercentage || 0}</div></td>
                                                                  <td className={`${layout.cellClickable}${isTargetCell(co.co, '\u2014', 'Points') ? ` ${layout.cellTargeted}` : ''}`} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setViewItemsTarget({ co: co.co, ilo: '\u2014', cognitiveLevel: 'Points', courseOutcomeId: co.dbId, top: r.bottom, left: r.left, width: r.width, isEmpty: !(co.totalPoints || 0) }); }}><div className={previewLayout.cellBox}>{co.totalPoints || 0}</div></td>
                                                                  {cognitiveLevels.map(level => (
                                                                     <td key={level} style={{ background: 'white' }}></td>
                                                                 ))}
                                                             </tr>
                                                              {co.ilos.map(ilo => (
                                                                  <tr key={ilo.id} data-tos-row={`${co.co}|${ilo.id}`}>
                                                                      <td><div className={previewLayout.cellBox}>{ilo.id}<InfoBadge text={ilo.description} /></div></td>
                                                                     <td><div className={previewLayout.cellBox}>{ilo.hours || 0}</div></td>
                                                                     <td><div className={previewLayout.cellBox}>{ilo.percentage || 0}</div></td>
                                                                        <td className={`${layout.cellClickable}${isTargetCell(co.co, ilo.id, 'Points') ? ` ${layout.cellTargeted}` : ''}`} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setViewItemsTarget({ co: co.co, ilo: ilo.id, cognitiveLevel: 'Points', courseOutcomeId: co.dbId, top: r.bottom, left: r.left, width: r.width, isEmpty: !(ilo.items || 0) }); }}><div className={previewLayout.cellBox}>{ilo.items || 0}</div></td>
                                                                     {cognitiveLevels.map(level => {
                                                                         const items = aggregatedData[co.co][ilo.id][level];
                                                                         const isAllowed = getAllowedCognitiveLevels(ilo).includes(level);
                                                                         const canCommentCell = isAllowed || items.length > 0;
                                                                         return (
                                                                             <td
                                                                                 key={level}
                                                                                 title={!canCommentCell ? `Not applicable for ${ilo.id}` : undefined}
                                                                                 style={!canCommentCell ? { background: '#F8FAFC', cursor: 'default' } : undefined}
                                                                                 className={
                                                                                     !canCommentCell
                                                                                         ? ''
                                                                                         : addingComment
                                                                                             ? `${layout.cellSelectableTable}${isActiveCell(co.co, ilo.id, level) ? ` ${layout.cellActiveTable}` : ''}`
                                                                                             : `${layout.cellClickable}${isTargetCell(co.co, ilo.id, level) ? ` ${layout.cellTargeted}` : ''}`
                                                                                 }
                                                                                 onClick={e => {
                                                                                     if (!canCommentCell) return;
                                                                                     if (addingComment) {
                                                                                         handleCellClick(co.co, ilo.id, level, undefined, { courseOutcomeId: co.dbId });
                                                                                     } else {
                                                                                         const r = e.currentTarget.getBoundingClientRect();
                                                                                         setViewItemsTarget({ co: co.co, ilo: ilo.id, cognitiveLevel: level, courseOutcomeId: co.dbId, top: r.bottom, left: r.left, width: r.width, isEmpty: items.length === 0, isAllowed: canCommentCell });
                                                                                     }
                                                                                 }}
                                                                             >
                                                                                 <div className={previewLayout.cellBox} style={{ flexDirection: 'column', gap: 2 }}>
                                                                                     {(() => { const pts = items.reduce((s, item) => s + (Number(item.points) || 0), 0); return pts > 0 ? <span className={previewLayout.pointValue}>{pts}</span> : <span className={previewLayout.emptyDash}>{'\u2014'}</span>; })()}
                                                                                 </div>
                                                                             </td>
                                                                         );
                                                                     })}
                                                                 </tr>
                                                             ))}
                                                         </React.Fragment>
                                                     ))}
                                                      <tr data-tos-row="Total" style={{ background: '#F9FAFB', height: '50px', fontWeight: '500' }}>
                                                          <td><div className={previewLayout.cellBox}>Total</div></td>
                                                          <td><div className={previewLayout.cellBox}>{totalHours}</div></td>
                                                          <td><div className={previewLayout.cellBox}>{totalPercentage}</div></td>
                                                           <td><div className={previewLayout.cellBox}>{totalPoints}</div></td>
                                                          {totalCognitive.map((total, index) => (
                                                               <td key={index}><div className={previewLayout.cellBox}>{total}</div></td>
                                                          ))}
                                                     </tr>
                                                    </tbody>
                                                </table>
                                            </div>
                                        );
                                    })()}
                                </section>
                            )}
                            {phSection === 'Assessments' && (
                                <section>
                                    <AssessmentOutput
                                        outcomeData={rows}
                                        questions={activeQuestions}
                                        pcOfferingId={pcOfferingId}
                                        courseCode={courseCode}
                                        courseName={courseNameState || courseName}
                                        period={fromExamType}
                                        assessmentFormat={effectiveFormat}
                                        iloModes={iloModes}
                                        outputSpec={outputSpec}
                                        targetScope={navTargetScope}
                                        addingComment={addingComment}
                                        activeScope={activeScope}
                                        onFileClick={handleAssessmentFileClick}
                                        onRowClick={handleAssessmentRowClick}
                                        onOutputSectionClick={handleOutputSectionClick}
                                        attachments={attachments}
                                        enableAiCheck={effectiveStatus === 'pending' && !isPastTerm}
                                        canCommentFromAlignment={isProgramHead && effectiveStatus === 'pending' && !isReviewerReadOnly}
                                        openComments={openComments}
                                        onCommentFromAlignment={handleStartCommentFromAlignment}
                                        allowDownload={effectiveStatus === 'pending' || effectiveStatus === 'approved'}
                                        allowInAppDownload={false}
                                        semester={displaySemester}
                                        schoolYear={displaySchoolYear}
                                        instructorName={courseInstructor}
                                        approverName={reviewerDisplayName}
                                        submittedAt={statusTimestamps.submittedAt}
                                        approvedAt={statusTimestamps.approvedAt}
                                    />
                                </section>
                            )}
                            </div>
                            {displayTarget && (
                                <div className={`${layout.viewItemsOverlay}${!viewItemsTarget ? ` ${layout.viewItemsHidden}` : ''}`} onClick={() => setViewItemsTarget(null)} />
                            )}
                            {displayTarget && (
                                <div className={`${layout.viewItemsPopup}${!viewItemsTarget ? ` ${layout.viewItemsHidden}` : ''}`} style={{ top: displayTarget.top + 4, left: displayTarget.left + displayTarget.width / 2 }}>
                                    <button className={layout.viewItemsBtn} disabled={viewItemsTarget?.isEmpty} onClick={() => handleViewAssessmentsJump(viewItemsTarget)}>
                                        <Eye size={14} /> View assessments
                                    </button>
                                    {effectiveStatus === 'pending' && !isReviewerReadOnly && displayTarget.cognitiveLevel !== 'Points' && displayTarget.isAllowed !== false && (
                                        <button className={layout.addCommentPopupBtn} onClick={() => handleStartCommentFromPopup(viewItemsTarget || displayTarget)}>
                                            <MessageSquare size={14} /> Add comment
                                        </button>
                                    )}
                                </div>
                            )}
                            {showComment && effectiveStatus !== 'approved' && <div ref={commentRef} className={layout.commentPanel}>
                                <div className={layout.commentPanelHeader}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                        {showResolvedPH && (
                                            <button
                                                type="button"
                                                className={layout.commentBackBtn}
                                                onClick={() => setShowResolvedPH(false)}
                                                title="Back to active comments"
                                                aria-label="Back to active comments"
                                            >
                                                <ChevronLeft size={15} />
                                            </button>
                                        )}
                                        <MessageSquare size={16} color="#475569" aria-hidden="true" className={layout.commentPanelIcon} /><span className={layout.commentPanelTitle}>{showResolvedPH ? 'Past Returns' : 'Comments'}</span>
                                        {!showResolvedPH && comments.filter(c => !c.resolved).length > 0 && (
                                            <span className={layout.commentPanelCount}>{comments.filter(c => !c.resolved).length}</span>
                                        )}
                                    </div>
                                    <div className={layout.commentHeaderRight}>
                                        {!showResolvedPH && resolvedReturnNumbers.length > 0 && (
                                            <button
                                                type="button"
                                                className={layout.commentHistoryBtn}
                                                onClick={() => {
                                                    setShowResolvedPH(true);
                                                    setReturnFilter(defaultResolvedReturn);
                                                    setAddingComment(false);
                                                    setActiveScope(null);
                                                }}
                                                title="View comments from past return rounds"
                                            >
                                                <Clock size={12} />
                                                <span>History</span>
                                            </button>
                                        )}
                                        <button type="button" className={layout.commentPanelClose} onClick={closeCommentPanel} title="Hide comments">&times;</button>
                                    </div>
                                </div>
                                <div ref={commentBodyRef} className={layout.commentPanelBody}>
                                    {addingComment && activeScope && !showResolvedPH ? (
                                        <div className={layout.commentFormCard}>
                                            <div className={layout.commentScope}>Commenting on {formatScopeText(activeScope)}</div>
                                            {activeScope.itemNumber && (
                                            <select className={layout.commentTypeSelect} value={commentType} onChange={e => setCommentType(e.target.value)}>
                                                <option value="Question">Question</option>
                                                <option value="Choices">Choices</option>
                                                <option value="Rubrics">Rubrics</option>
                                            </select>
                                            )}
                                            <div className={layout.commentAlignTagBar}>
                                                <span className={layout.commentAlignTagLabel}>Alignment tag (optional)</span>
                                                <div className={layout.commentAlignTagRow} role="group" aria-label="Alignment tag">
                                                    {ALIGNMENT_TAG_OPTIONS.map(opt => {
                                                        const active = commentAlignmentTag === opt.key;
                                                        return (
                                                            <button
                                                                key={opt.key}
                                                                type="button"
                                                                className={`${layout.commentAlignTagChip}${active ? ` ${layout.commentAlignTagChipActive}` : ''}`}
                                                                aria-pressed={active}
                                                                title={`${opt.fullName}${active ? ' (click to remove)' : ''}`}
                                                                onClick={() => setCommentAlignmentTag(active ? '' : opt.key)}
                                                            >
                                                                <span>{opt.label}</span>
                                                                {active && <X size={10} aria-hidden="true" />}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                            <AutoResizeTextarea className={layout.commentTextarea} value={commentBody} onChange={e => setCommentBody(e.target.value)} placeholder="Type your comment..." rows={1} />
                                            <div className={layout.commentFormActions}>
                                                <button className={layout.commentCancelBtn} onClick={handleCancelComment}>Cancel</button>
                                                <button className={layout.commentAddBtn} disabled={!commentBody.trim()} onClick={handleAddComment}>Add Comment</button>
                                            </div>
                                        </div>
                                    ) : addingComment && !showResolvedPH ? (
                                        <div className={layout.commentFormCard}>
                                            <div className={layout.selectionCard} style={{ marginBottom: 0 }}>
                                                <div className={layout.selectionPrompt}>{phSection === 'Assessments' ? (effectiveFormat !== 'written' ? 'Select an item, output assessment, rubric, criterion, or file to comment on...' : 'Select an item, file, or point row to comment on...') : 'Select a cell to comment on...'}</div>
                                                <button className={layout.selectionCancel} onClick={handleCancelComment}>Cancel</button>
                                            </div>
                                        </div>
                                    ) : isReturnedView || isReviewerReadOnly || showResolvedPH ? null : (
                                        <button className={layout.addCommentBtn} onClick={() => setAddingComment(true)}>
                                            <Plus size={15} /> New Comment
                                        </button>
                                    )}
                                    {showResolvedPH ? (
                                        <>
                                            {resolvedReturnNumbers.length > 1 && (
                                                <div style={{ marginBottom: 10 }}>
                                                    <select className={layout.commentFilterDropdown} value={returnFilter} onChange={e => setReturnFilter(e.target.value)} style={{ width: '100%' }}>
                                                        <option value="all">All returns</option>
                                                        {Array.from({ length: Math.max(0, pastReturnMax) }, (_, i) => i + 1).filter(n => resolvedReturnNumbers.includes(n)).map(n => (
                                                            <option key={n} value={n}>Return {n}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                            )}
                                            {returnFilter !== 'all' && returnDates[Number(returnFilter) - 1] && (
                                                <div className={layout.commentRoundBadge}>
                                                    Return {returnFilter} · {new Date(returnDates[Number(returnFilter) - 1]).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                                                </div>
                                            )}
                                            {(() => {
                                                const filtered = comments.filter(c => c.scope.returnNumber > 0 && c.scope.returnNumber <= pastReturnMax && (returnFilter === 'all' || c.scope.returnNumber === Number(returnFilter)));
                                                if (filtered.length === 0) return <div className={layout.commentEmptyState}>No comments from past returns</div>;
                                                if (returnFilter !== 'all') return filtered.map(c => (
                                                    <div key={c.id} className={`${layout.commentCard}${activeCommentId === c.id ? ` ${layout.commentCardActive}` : ''}`} onClick={() => handleCommentNavigation(c)} style={{ cursor: isCommentTargetParked(c.scope) ? 'default' : 'pointer' }}>
                                                        {renderCommentWho(c)}
                                                        {renderCommentHeader(c.scope)}
                                                        {c.scope.itemNumber && c.type && <div className={layout.commentCardType}>{c.type}</div>}
                                                        <div className={layout.commentCardBody}>{c.body}</div>
                                                        <div className={layout.commentCardTime}>{c.timestamp}</div>
                                                    </div>
                                                ));
                                                const groups = {};
                                                filtered.forEach(c => { const r = c.scope.returnNumber || 0; if (!groups[r]) groups[r] = []; groups[r].push(c); });
                                                return Object.keys(groups).sort((a, b) => a - b).map(r => (
                                                    <div key={r} className={layout.commentRoundGroup}>
                                                        <div className={layout.commentRoundBadge}>
                                                            Return {r}{returnDates[r - 1] ? ` · ${new Date(returnDates[r - 1]).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
                                                        </div>
                                                        {groups[r].map(c => (
                                                            <div key={c.id} className={`${layout.commentCard}${activeCommentId === c.id ? ` ${layout.commentCardActive}` : ''}`} onClick={() => handleCommentNavigation(c)} style={{ cursor: isCommentTargetParked(c.scope) ? 'default' : 'pointer' }}>
                                                                {renderCommentWho(c)}
                                                                {renderCommentHeader(c.scope)}
                                                                {c.scope.itemNumber && c.type && <div className={layout.commentCardType}>{c.type}</div>}
                                                                <div className={layout.commentCardBody}>{c.body}</div>
                                                                <div className={layout.commentCardTime}>{c.timestamp}</div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ));
                                            })()}
                                        </>
                                    ) : (
                                        <>
                                    {addingComment && comments.filter(c => !c.resolved).length > 0 && (
                                        <div className={layout.commentSectionLabel}>Other open comments ({comments.filter(c => !c.resolved).length})</div>
                                    )}
                                    {comments.filter(c => !c.resolved).length === 0 && !addingComment && (
                                        <div className={layout.commentEmptyState}>
                                            {isReturnedView && resolvedCurrentReturn.length > 0
                                                ? 'All current comments resolved by instructor'
                                                : 'No comments yet'}
                                        </div>
                                    )}
                                    {comments.filter(c => !c.resolved).map(c => (
                                        <div key={c.id} className={`${layout.commentCard}${addingComment ? ` ${layout.commentCardDimmed}` : ''}${activeCommentId === c.id ? ` ${layout.commentCardActive}` : ''}`} onClick={() => handleCommentNavigation(c)} style={{ cursor: isCommentTargetParked(c.scope) ? 'default' : 'pointer' }}>
                                            {renderCommentWho(c)}
                                            {renderCommentHeader(c.scope)}
                                            {c.scope.itemNumber && c.type && <div className={layout.commentCardType}>{c.type}</div>}
                                            <div className={layout.commentCardBody}>{c.body}</div>
                                            <div className={layout.commentCardFooter}>
                                                <span className={layout.commentCardTime}>{c.timestamp}</span>
                                                {!isReturnedView && !isReviewerReadOnly && (
                                                    <button type="button" className={`${layout.commentCardActionBtn} ${layout.commentCardActionDanger}`} title="Delete comment" onClick={e => { e.stopPropagation(); handleDeleteComment(c.id); }}>
                                                        <Trash2 size={12} strokeWidth={2.2} />
                                                        <span>Delete</span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                    {isReturnedView && resolvedCurrentReturn.length > 0 && (
                                        <div className={layout.resolvedSection}>
                                            <div className={layout.resolvedHeader} onClick={() => setShowResolved(p => !p)}>
                                                <span>Resolved by instructor ({resolvedCurrentReturn.length})</span>
                                                <span className={layout.resolvedToggle}>{showResolved ? '−' : '+'}</span>
                                            </div>
                                            <div className={`${layout.resolvedCards}${showResolved ? ` ${layout.resolvedCardsOpen}` : ''}`}>
                                                {resolvedCurrentReturn.map(c => (
                                                    <div key={c.id} className={`${layout.commentCard} ${layout.commentCardResolved}${activeCommentId === c.id ? ` ${layout.commentCardActive}` : ''}`} onClick={() => handleCommentNavigation(c)} style={{ cursor: isCommentTargetParked(c.scope) ? 'default' : 'pointer' }}>
                                                        {renderCommentWho(c, { showStatus: false })}
                                                        {renderCommentHeader(c.scope)}
                                                        {c.scope.itemNumber && c.type && <div className={layout.commentCardType}>{c.type}</div>}
                                                        <div className={layout.commentCardBody}>{c.body}</div>
                                                        <div className={layout.commentCardFooter}>
                                                            <span className={layout.commentCardTime}>{c.timestamp}</span>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                        </>
                                    )}
                                </div>
                                {scrolledPastForm && (
                                    <button type="button" className={layout.scrollToFormBtn} onClick={scrollToForm} title="Scroll to top" aria-label="Scroll to top">
                                        <ChevronUp size={18} strokeWidth={2.25} />
                                    </button>
                                )}
                            </div>}
                        </div>
                        )
                    : isInstructorReturned ? (
                        <div className={layout.panelLayout}>
                            <div className={layout.panelMain}>
                                {selectedSection === 'Outcome Overview' &&
                                    <section>
                                    <div style={{ width: '100%', display: 'flex', flexDirection: 'column' }}>
                                        <div className={layout.totalPointsCard}>
                                            <div className={layout.totalPointsInfo}>
                                                <h3 className={layout.totalPointsTitle}>TOS Total Points</h3>
                                                <p className={layout.totalPointsSubtitle}>
                                                    Enter the total points of the assessment. Points per CO and ILO are calculated automatically.
                                                </p>
                                                {tosTotalError && <div className={layout.totalPointsError}>{tosTotalError}</div>}
                                                {!hasValidTotalPoints && !tosTotalError && outcomesLoaded && (
                                                    <div className={layout.tosAllocationWarning} style={{ color: '#475569' }}>
                                                        <Lock size={14} />
                                                        <span>Enter total points above to unlock Assessments and TOS Summary.</span>
                                                    </div>
                                                )}
                                            </div>
                                            <div className={layout.totalPointsInputWrap}>
                                                <input
                                                    className={layout.totalPointsInput}
                                                    type="text"
                                                    inputMode="numeric"
                                                    readOnly={readOnly}
                                                    value={tosTotalPoints}
                                                    onChange={(e) => handleTotalPointsChange(e.target.value)}
                                                    placeholder="0"
                                                    aria-label="TOS Total Points"
                                                />
                                                <span className={layout.totalPointsUnit}>pts</span>
                                            </div>
                                        </div>
                                        <OutcomeOverviewTable rows={rows} />
                                        <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 14, marginTop: 12, borderTop: '1px solid #E5E7EB' }}>
                                            <button
                                                type="button"
                                                disabled={!hasValidTotalPoints}
                                                title={!hasValidTotalPoints ? 'Enter a valid TOS Total Points first' : undefined}
                                                onClick={() => handleSectionChange('Assessments')}
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: 6,
                                                    padding: '8px 14px',
                                                    borderRadius: 6,
                                                    border: '1px solid #D1D5DB',
                                                    background: '#FFFFFF',
                                                    color: '#374151',
                                                    fontSize: 13,
                                                    fontWeight: 500,
                                                    outline: 'none',
                                                    boxShadow: 'none',
                                                    cursor: !hasValidTotalPoints ? 'not-allowed' : 'pointer',
                                                    opacity: !hasValidTotalPoints ? 0.5 : 1
                                                }}
                                            >
                                                {!hasValidTotalPoints && <Lock size={13} />}
                                                <span>Next: Assessments</span>
                                                <ChevronRight size={16} />
                                            </button>
                                        </div>
                                    </div>
                                    </section>
                                }

                                {selectedSection === 'Assessments' && (
                                    <section>
                                        <AssessmentsStep examType={fromExamType}
                                            outcomeData={rows}
                                            questions={questions}
                                            setQuestions={setQuestionsTracked}
                                            selectedIlo={selectedIlo}
                                            onSelectIlo={setSelectedIlo}
                                            assessmentMode={assessmentMode}
                                            assessmentFormat={effectiveFormat}
                                            finalsFormatConfirmed={isFinalsFormatConfirmed}
                                            initialLoadSettled={initialLoadSettled}
                                            onConfirmFinalsFormat={handleConfirmFinalsFormat}
                                            onBackToOverview={() => handleSectionChange('Outcome Overview')}
                                            onChangeAssessmentFormat={handleFinalsFormatChange}
                                            formatModalTrigger={formatModalTrigger}
                                            iloModes={iloModes}
                                            onApplyMixedPreset={handleApplyMixedPreset}
                                            onToggleIloMode={handleToggleIloMode}
                                            mixedSplitValid={mixedSplitValid}
                                            parkedItemsCount={parkedItemsCount}
                                            outputSpec={outputSpec}
                                            onChangeOutputSpec={handleOutputSpecChange}
                                            errorFields={errorFields}
                                            clearFieldError={clearFieldError}
                                            pcOfferingId={pcOfferingId}
                                            courseCode={courseCode}
                                            courseName={courseNameState || courseName}
                                            assessmentName={assessmentName}
                                            onAssessmentNameChange={handleAssessmentNameChange}
                                            readOnly={readOnly}
                                            targetScope={navTargetScope}
                                            showComments
                                            commentsOpen={showComment}
                                            openCommentsByIlo={openCommentsByIlo}
                                            openComments={openComments}
                                            onAttachmentsChange={setAttachments}
                                        />
                                    </section>
                                )}

                                {selectedSection === 'TOS Summary' && (
                                    <section>
                                        <TOSSummary
                                            outcomeData={rows}
                                            questions={activeQuestions}
                                            examType={fromExamType}
                                            assessmentFormat={effectiveFormat}
                                            iloModes={iloModes}
                                            onBack={() => handleSectionChange('Assessments')}
                                        />
                                    </section>
                                )}
                            </div>
                            {showComment && (
                            <div ref={commentRef} className={layout.commentPanel}>
                                <div className={layout.commentPanelHeader}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                        {showResolvedPH && (
                                            <button
                                                type="button"
                                                className={layout.commentBackBtn}
                                                onClick={() => setShowResolvedPH(false)}
                                                title="Back to active comments"
                                                aria-label="Back to active comments"
                                            >
                                                <ChevronLeft size={15} />
                                            </button>
                                        )}
                                        <MessageSquare size={16} color="#475569" aria-hidden="true" className={layout.commentPanelIcon} /><span className={layout.commentPanelTitle}>{showResolvedPH ? 'Past Returns' : 'Comments'}</span>
                                        {!showResolvedPH && comments.filter(c => !c.resolved).length > 0 && (
                                            <span className={layout.commentPanelCount}>{comments.filter(c => !c.resolved).length}</span>
                                        )}
                                    </div>
                                    <div className={layout.commentHeaderRight}>
                                        {!showResolvedPH && resolvedReturnNumbers.length > 0 && (
                                            <button
                                                type="button"
                                                className={layout.commentHistoryBtn}
                                                onClick={() => {
                                                    setShowResolvedPH(true);
                                                    setReturnFilter(defaultResolvedReturn);
                                                    setAddingComment(false);
                                                    setActiveScope(null);
                                                }}
                                                title="View comments from past return rounds"
                                            >
                                                <Clock size={12} />
                                                <span>History</span>
                                            </button>
                                        )}
                                        <button type="button" className={layout.commentPanelClose} onClick={closeCommentPanel} title="Hide comments">&times;</button>
                                    </div>
                                </div>
                                {(() => {
                                    if (showResolvedPH) return null;
                                    const currentRoundTotal = comments.filter(c => !c.resolved).length + resolvedCurrentReturn.length;
                                    const currentResolvedCount = resolvedCurrentReturn.length;
                                    const progressPct = currentRoundTotal > 0 ? Math.round((currentResolvedCount / currentRoundTotal) * 100) : 0;
                                    const showIloFilter = selectedSection === 'Assessments' && selectedIlo;
                                    if (!showIloFilter && currentRoundTotal === 0) return null;
                                    return (
                                    <div className={layout.commentSubBar}>
                                        {currentRoundTotal > 0 && (
                                            <div className={layout.commentProgressWrap}>
                                                <div className={`${layout.commentProgressMeta} ${currentResolvedCount === currentRoundTotal ? layout.commentProgressMetaDone : ''}`}>
                                                    <span>
                                                        {currentResolvedCount === currentRoundTotal
                                                            ? 'All comments resolved'
                                                            : `${currentResolvedCount} of ${currentRoundTotal} resolved`}
                                                    </span>
                                                    <span>{progressPct}%</span>
                                                </div>
                                                <div className={layout.commentProgressTrack} aria-hidden="true">
                                                    <div className={layout.commentProgressFill} style={{ width: `${progressPct}%` }} />
                                                </div>
                                            </div>
                                        )}
                                        {showIloFilter && (() => {
                                            const totalOpen = comments.filter(c => !c.resolved).length;
                                            const outputIloKeys = new Set(outputIlosForValidation.map(i => `${i.co}|${i.id}`));
                                            const isOutputComment = (c) => {
                                                if (isCommentTargetParked(c.scope)) return false;
                                                const outSec = c.scope?.outputSection || (
                                                    c.scope?.cognitiveLevel === 'Output Instructions'
                                                        ? 'instructions'
                                                        : (c.scope?.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
                                                );
                                                if (outSec) return true;
                                                if (c.scope?.co && c.scope?.ilo && outputIloKeys.has(`${c.scope.co}|${c.scope.ilo}`)) return true;
                                                return false;
                                            };
                                            const thisIloCount = selectedIlo.isOutputPage
                                                ? comments.filter(c => !c.resolved && isOutputComment(c)).length
                                                : (openCommentsByIlo[`${selectedIlo.co}|${selectedIlo.ilo}`] || 0);
                                            const chipLabel = selectedIlo.isOutputPage
                                                ? 'Performance / Output'
                                                : `${selectedIlo.co} · ${selectedIlo.ilo}`;
                                            return (
                                                <div className={layout.commentIloFilterRow}>
                                                    <button
                                                        type="button"
                                                        className={`${layout.commentFilterChip} ${commentIloFilter === 'current' ? layout.commentFilterChipActive : ''}`}
                                                        onClick={() => setCommentIloFilter('current')}
                                                    >
                                                        {chipLabel} ({thisIloCount})
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={`${layout.commentFilterChip} ${commentIloFilter === 'all' ? layout.commentFilterChipActive : ''}`}
                                                        onClick={() => setCommentIloFilter('all')}
                                                    >
                                                        All ({totalOpen})
                                                    </button>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                    );
                                })()}
                                <div ref={commentBodyRef} className={layout.commentPanelBody}>
                                    {showResolvedPH ? (
                                        <>
                                            {resolvedReturnNumbers.length > 1 && (
                                                <div style={{ marginBottom: 10 }}>
                                                    <select className={layout.commentFilterDropdown} value={returnFilter} onChange={e => setReturnFilter(e.target.value)} style={{ width: '100%' }}>
                                                        <option value="all">All returns</option>
                                                        {Array.from({ length: Math.max(0, pastReturnMax) }, (_, i) => i + 1).filter(n => resolvedReturnNumbers.includes(n)).map(n => (
                                                            <option key={n} value={n}>Return {n}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                            )}
                                            {returnFilter !== 'all' && returnDates[Number(returnFilter) - 1] && (
                                                <div className={layout.commentRoundBadge}>
                                                    Return {returnFilter} · {new Date(returnDates[Number(returnFilter) - 1]).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                                                </div>
                                            )}
                                            {(() => {
                                                const filtered = comments.filter(c => c.scope.returnNumber > 0 && c.scope.returnNumber <= pastReturnMax && (returnFilter === 'all' || c.scope.returnNumber === Number(returnFilter)));
                                                if (filtered.length === 0) return <div className={layout.commentEmptyState}>No comments from past returns</div>;
                                                if (returnFilter !== 'all') return filtered.map(c => (
                                                    <div key={c.id} className={`${layout.commentCard}${activeCommentId === c.id ? ` ${layout.commentCardActive}` : ''}`} onClick={() => handleCommentNavigation(c)} style={{ cursor: isCommentTargetParked(c.scope) ? 'default' : 'pointer' }}>
                                                        {renderCommentWho(c)}
                                                        {renderCommentHeader(c.scope)}
                                                        {c.scope.itemNumber && c.type && <div className={layout.commentCardType}>{c.type}</div>}
                                                        <div className={layout.commentCardBody}>{c.body}</div>
                                                        <div className={layout.commentCardTime}>{c.timestamp}</div>
                                                    </div>
                                                ));
                                                const groups = {};
                                                filtered.forEach(c => { const r = c.scope.returnNumber || 0; if (!groups[r]) groups[r] = []; groups[r].push(c); });
                                                return Object.keys(groups).sort((a, b) => a - b).map(r => (
                                                    <div key={r} className={layout.commentRoundGroup}>
                                                        <div className={layout.commentRoundBadge}>
                                                            Return {r}{returnDates[r - 1] ? ` · ${new Date(returnDates[r - 1]).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
                                                        </div>
                                                        {groups[r].map(c => (
                                                            <div key={c.id} className={`${layout.commentCard}${activeCommentId === c.id ? ` ${layout.commentCardActive}` : ''}`} onClick={() => handleCommentNavigation(c)} style={{ cursor: isCommentTargetParked(c.scope) ? 'default' : 'pointer' }}>
                                                                {renderCommentWho(c)}
                                                                {renderCommentHeader(c.scope)}
                                                                {c.scope.itemNumber && c.type && <div className={layout.commentCardType}>{c.type}</div>}
                                                                <div className={layout.commentCardBody}>{c.body}</div>
                                                                <div className={layout.commentCardTime}>{c.timestamp}</div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ));
                                            })()}
                                        </>
                                    ) : (
                                        <>
                                    {(() => {
                                        const allUnresolved = comments.filter(c => !c.resolved);
                                        const isFilteredToCurrent = selectedSection === 'Assessments' && selectedIlo && commentIloFilter === 'current';
                                        const outputIloKeys = new Set(outputIlosForValidation.map(i => `${i.co}|${i.id}`));
                                        const unresolved = isFilteredToCurrent
                                            ? (selectedIlo.isOutputPage
                                                ? allUnresolved.filter(c => {
                                                    if (isCommentTargetParked(c.scope)) return false;
                                                    const outSec = c.scope?.outputSection || (
                                                        c.scope?.cognitiveLevel === 'Output Instructions'
                                                            ? 'instructions'
                                                            : (c.scope?.cognitiveLevel === 'Scoring Rubric' ? 'rubric' : '')
                                                    );
                                                    if (outSec) return true;
                                                    return Boolean(c.scope?.co && c.scope?.ilo && outputIloKeys.has(`${c.scope.co}|${c.scope.ilo}`));
                                                })
                                                : allUnresolved.filter(c => !isCommentTargetParked(c.scope) && c.scope?.co === selectedIlo.co && c.scope?.ilo === selectedIlo.ilo))
                                            : allUnresolved;
                                        return (
                                            <>
                                                {unresolved.length === 0 && (
                                                    <div className={layout.commentEmptyState}>
                                                        <CheckCircle size={26} color={(allUnresolved.length === 0 && resolvedCurrentReturn.length > 0) || isFilteredToCurrent ? '#10B981' : '#9CA3AF'} strokeWidth={1.75} />
                                                        <span>
                                                            {isFilteredToCurrent && allUnresolved.length > 0
                                                                ? (selectedIlo.isOutputPage
                                                                    ? 'No open comments for Performance / Output'
                                                                    : `No open comments for ${selectedIlo.co} · ${selectedIlo.ilo}`)
                                                                : resolvedCurrentReturn.length > 0
                                                                    ? 'Ready to resubmit — click Resubmit above.'
                                                                    : 'No comments yet'}
                                                        </span>
                                                        {isFilteredToCurrent && allUnresolved.length > 0 && (
                                                            <button type="button" className={layout.commentEmptyResetBtn} onClick={() => setCommentIloFilter('all')}>
                                                                Show all ({allUnresolved.length})
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                                {unresolved.map(c => (
                                                    <div key={c.id} className={`${layout.commentCard}${activeCommentId === c.id ? ` ${layout.commentCardActive}` : ''}`} onClick={() => handleCommentNavigation(c)} style={{ cursor: isCommentTargetParked(c.scope) ? 'default' : 'pointer' }}>
                                                        {renderCommentWho(c, { showStatus: false })}
                                                        {renderCommentHeader(c.scope)}
                                                        {c.scope.itemNumber && c.type && <div className={layout.commentCardType}>{c.type}</div>}
                                                        <div className={layout.commentCardBody}>{c.body}</div>
                                                        <div className={layout.commentCardFooter}>
                                                            <span className={layout.commentCardTime}>{c.timestamp}</span>
                                                            <button type="button" className={`${layout.commentCardActionBtn} ${layout.commentCardActionResolve}`} title="Mark as resolved" onClick={(e) => { e.stopPropagation(); handleResolveComment(c.id); }}>
                                                                <Check size={12} strokeWidth={2.5} />
                                                                <span>Resolve</span>
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </>
                                        );
                                    })()}
                                    {resolvedCurrentReturn.length > 0 && (
                                        <div className={layout.resolvedSection}>
                                            <div className={layout.resolvedHeader} onClick={() => { setShowResolved(p => !p); if (!showResolved && commentBodyRef.current) { setTimeout(() => commentBodyRef.current.scrollBy({ top: 100, behavior: 'smooth' }), 100); } }}>
                                                <span>Recently resolved ({resolvedCurrentReturn.length})</span>
                                                <span className={layout.resolvedToggle}>{showResolved ? '−' : '+'}</span>
                                            </div>
                                            <div className={`${layout.resolvedCards}${showResolved ? ` ${layout.resolvedCardsOpen}` : ''}`}>
                                                {resolvedCurrentReturn.map(c => (
                                                    <div key={c.id} className={`${layout.commentCard} ${layout.commentCardResolved}${activeCommentId === c.id ? ` ${layout.commentCardActive}` : ''}`} onClick={() => handleCommentNavigation(c)} style={{ cursor: isCommentTargetParked(c.scope) ? 'default' : 'pointer' }}>
                                                        {renderCommentWho(c)}
                                                        {renderCommentHeader(c.scope)}
                                                        {c.scope.itemNumber && c.type && <div className={layout.commentCardType}>{c.type}</div>}
                                                        <div className={layout.commentCardBody}>{c.body}</div>
                                                        <div className={layout.commentCardFooter}>
                                                            <span className={layout.commentCardTime}>{c.timestamp}</span>
                                                            <button type="button" className={`${layout.commentCardActionBtn} ${layout.commentCardActionUndo}`} title="Unresolve comment" onClick={(e) => { e.stopPropagation(); handleUnresolveComment(c.id); }}>
                                                                <RotateCcw size={12} strokeWidth={2.2} />
                                                                <span>Unresolve</span>
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                        </>
                                    )}
                                </div>
                                {recentlyResolved && (
                                    <div className={layout.undoBarDocked}>
                                        <span>Comment marked as resolved</span>
                                        <button type="button" className={layout.undoBtn} onClick={() => handleUnresolveComment(recentlyResolved)}>
                                            <RotateCcw size={13} /> Undo
                                        </button>
                                    </div>
                                )}
                                {scrolledPastForm && (
                                    <button type="button" className={`${layout.scrollToFormBtn}${recentlyResolved ? ` ${layout.scrollToFormBtnRaised}` : ''}`} onClick={scrollToForm} title="Scroll to top" aria-label="Scroll to top">
                                        <ChevronUp size={18} strokeWidth={2.25} />
                                    </button>
                                )}
                            </div>
                            )}
                        </div>
                    )
                    : readOnly || effectiveStatus === 'pending' || effectiveStatus === 'approved' ? (
                        <div className={layout.panelLayout}>
                            <div className={layout.panelMain}>
                                {selectedSection === 'Table of Specifications Report' && (
                                <section>
                                    {(() => {
                                        const aggregatedData = getAggregatedData();
                                        const totalHours = rows.reduce((sum, co) => sum + (co.totalHours || 0), 0);
                                        const totalPercentage = Math.min(rows.reduce((sum, co) => sum + (co.totalPercentage || 0), 0), 100);
                                        const totalPoints = rows.reduce((sum, co) => sum + (co.totalPoints || 0), 0);
                                        const totalCognitive = cognitiveLevels.map(level => {
                                            return rows.reduce((sum, co) => {
                                                return sum + co.ilos.reduce((iloSum, ilo) => {
                                                    const items = aggregatedData[co.co][ilo.id][level];
                                                    return iloSum + items.reduce((s, item) => s + (Number(item.points) || 0), 0);
                                                }, 0);
                                            }, 0);
                                        });
                                        return (
                                            <div className={previewLayout.tableWrapper}>
                                                <div
                                                    style={{
                                                        display: 'grid',
                                                        gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)',
                                                        gap: '8px 32px',
                                                        padding: '12px 18px',
                                                        marginBottom: 18,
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
                                                            {courseCode && displayCourseName ? `${courseCode} - ${displayCourseName}` : (courseCode || displayCourseName)}
                                                        </span>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                                                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>Type:</strong>
                                                        <span style={{ color: '#0F172A', fontWeight: 500 }}>{fromExamType || assessmentName}</span>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                                                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>Semester:</strong>
                                                        <span style={{ color: '#0F172A', fontWeight: 500 }}>{displaySemester || '—'}</span>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                                                        <strong style={{ color: '#64748B', fontWeight: 600, flexShrink: 0 }}>School Year:</strong>
                                                        <span style={{ color: '#0F172A', fontWeight: 500 }}>{displaySchoolYear || '—'}</span>
                                                    </div>
                                                </div>
                                                <table className={`${previewLayout.qctable} ${previewLayout.TOSTable}`}>
                                                    <thead>
                                                    <tr>
                                                        <th rowSpan={2} className={previewLayout.headerCell}>COs & ILOs</th>
                                                        <th rowSpan={2} className={previewLayout.headerCell}>No. of Hours</th>
                                                        <th rowSpan={2} className={previewLayout.headerCell}>%</th>
                                                        <th rowSpan={2} className={previewLayout.headerCell}>Points</th>
                                                        <th colSpan={6} className={previewLayout.headerCell}>Cognitive Levels</th>
                                                    </tr>
                                                    <tr className={previewLayout['sub-column']}>
                                                        {cognitiveLevels.map(level => (
                                                            <th key={level} className={previewLayout.lighten}>{level}</th>
                                                        ))}
                                                    </tr>
                                                    </thead>
                                                    <tbody>
                                                    {rows.map(co => (
                                                        <React.Fragment key={co.co}>
                                                            <tr data-tos-row={co.co} style={{ background: '#F9FAFB', height: '50px' }}>
                                                                 <td><div className={previewLayout.cellBox} style={{ fontWeight: 'bold' }}>{co.co}<InfoBadge text={co.description} /></div></td>
                                                                <td><div className={previewLayout.cellBox}>{co.totalHours || 0}</div></td>
                                                                <td><div className={previewLayout.cellBox}>{co.totalPercentage || 0}</div></td>
                                                                  <td className={`${layout.cellClickable}${isTargetCell(co.co, '\u2014', 'Points') ? ` ${layout.cellTargeted}` : ''}`} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setViewItemsTarget({ co: co.co, ilo: '\u2014', cognitiveLevel: 'Points', top: r.bottom, left: r.left, width: r.width, isEmpty: !(co.totalPoints || 0) }); }}><div className={previewLayout.cellBox}>{co.totalPoints || 0}</div></td>
                                                                  {cognitiveLevels.map(level => (
                                                                     <td key={level} style={{ background: 'white' }}></td>
                                                                 ))}
                                                             </tr>
                                                              {co.ilos.map(ilo => (
                                                                  <tr key={ilo.id} data-tos-row={`${co.co}|${ilo.id}`}>
                                                                      <td><div className={previewLayout.cellBox}>{ilo.id}<InfoBadge text={ilo.description} /></div></td>
                                                                     <td><div className={previewLayout.cellBox}>{ilo.hours || 0}</div></td>
                                                                     <td><div className={previewLayout.cellBox}>{ilo.percentage || 0}</div></td>
                                                                        <td className={`${layout.cellClickable}${isTargetCell(co.co, ilo.id, 'Points') ? ` ${layout.cellTargeted}` : ''}`} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setViewItemsTarget({ co: co.co, ilo: ilo.id, cognitiveLevel: 'Points', top: r.bottom, left: r.left, width: r.width, isEmpty: !(ilo.items || 0) }); }}><div className={previewLayout.cellBox}>{ilo.items || 0}</div></td>
                                                                     {cognitiveLevels.map(level => {
                                                                         const items = aggregatedData[co.co][ilo.id][level];
                                                                         const isAllowed = getAllowedCognitiveLevels(ilo).includes(level);
                                                                         const isInteractive = isAllowed || items.length > 0;
                                                                         return (
                                                                             <td
                                                                                 key={level}
                                                                                 title={!isInteractive ? `Not applicable for ${ilo.id}` : undefined}
                                                                                 style={!isInteractive ? { background: '#F8FAFC', cursor: 'default' } : undefined}
                                                                                 className={isInteractive ? `${layout.cellClickable}${isTargetCell(co.co, ilo.id, level) ? ` ${layout.cellTargeted}` : ''}` : ''}
                                                                                 onClick={e => {
                                                                                     if (!isInteractive) return;
                                                                                     const r = e.currentTarget.getBoundingClientRect();
                                                                                     setViewItemsTarget({ co: co.co, ilo: ilo.id, cognitiveLevel: level, top: r.bottom, left: r.left, width: r.width, isEmpty: items.length === 0 });
                                                                                 }}
                                                                             >
                                                                                 <div className={previewLayout.cellBox} style={{ flexDirection: 'column', gap: 2 }}>
                                                                                     {(() => { const pts = items.reduce((s, item) => s + (Number(item.points) || 0), 0); return pts > 0 ? <span className={previewLayout.pointValue}>{pts}</span> : <span className={previewLayout.emptyDash}>{'\u2014'}</span>; })()}
                                                                                 </div>
                                                                             </td>
                                                                         );
                                                                     })}
                                                                 </tr>
                                                             ))}
                                                         </React.Fragment>
                                                     ))}
                                                      <tr data-tos-row="Total" style={{ background: '#F9FAFB', height: '50px', fontWeight: '500' }}>
                                                          <td><div className={previewLayout.cellBox}>Total</div></td>
                                                          <td><div className={previewLayout.cellBox}>{totalHours}</div></td>
                                                          <td><div className={previewLayout.cellBox}>{totalPercentage}</div></td>
                                                           <td><div className={previewLayout.cellBox}>{totalPoints}</div></td>
                                                          {totalCognitive.map((total, index) => (
                                                               <td key={index}><div className={previewLayout.cellBox}>{total}</div></td>
                                                          ))}
                                                     </tr>
                                                    </tbody>
                                                </table>
                                            </div>
                                        );
                                    })()}
                                </section>
                            )}
                                {selectedSection === 'Assessments' && (
                                    <section>
                                        <AssessmentOutput
                                            outcomeData={rows}
                                            questions={activeQuestions}
                                            pcOfferingId={pcOfferingId}
                                            courseCode={courseCode}
                                            courseName={courseNameState || courseName}
                                            period={fromExamType}
                                            assessmentFormat={effectiveFormat}
                                            iloModes={iloModes}
                                            outputSpec={outputSpec}
                                            targetScope={navTargetScope}
                                            attachments={attachments}
                                            enableAiCheck={false}
                                            allowDownload={effectiveStatus === 'approved'}
                                            allowInAppDownload={effectiveStatus === 'approved'}
                                            semester={displaySemester}
                                            schoolYear={displaySchoolYear}
                                            instructorName={courseInstructor || authUser?.name || ''}
                                            approverName={reviewerDisplayName}
                                            submittedAt={statusTimestamps.submittedAt}
                                            approvedAt={statusTimestamps.approvedAt}
                                        />
                                    </section>
                                )}
                                {displayTarget && (
                                    <div className={`${layout.viewItemsOverlay}${!viewItemsTarget ? ` ${layout.viewItemsHidden}` : ''}`} onClick={() => setViewItemsTarget(null)} />
                                )}
                                {displayTarget && (
                                    <div className={`${layout.viewItemsPopup}${!viewItemsTarget ? ` ${layout.viewItemsHidden}` : ''}`} style={{ top: displayTarget.top + 4, left: displayTarget.left + displayTarget.width / 2 }}>
                                        <button className={layout.viewItemsBtn} disabled={viewItemsTarget?.isEmpty} onClick={() => handleViewAssessmentsJump(viewItemsTarget)}>
                                            <Eye size={14} /> View assessments
                                        </button>
                                    </div>
                                )}
                            </div>
                            {showComment && isInstructorPendingWithComments && (
                            <div ref={commentRef} className={layout.commentPanel}>
                                <div className={layout.commentPanelHeader}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                        <MessageSquare size={16} color="#475569" aria-hidden="true" className={layout.commentPanelIcon} /><span className={layout.commentPanelTitle}>Past Returns</span>
                                        <span className={layout.commentPanelCount}>{comments.filter(c => c.scope.returnNumber > 0 && c.scope.returnNumber <= pastReturnMax).length}</span>
                                    </div>
                                    <button type="button" className={layout.commentPanelClose} onClick={closeCommentPanel} title="Hide past returns">&times;</button>
                                </div>
                                <div ref={commentBodyRef} className={layout.commentPanelBody}>
                                    {resolvedReturnNumbers.length > 1 && (
                                        <div style={{ marginBottom: 10 }}>
                                            <select className={layout.commentFilterDropdown} value={returnFilter} onChange={e => setReturnFilter(e.target.value)} style={{ width: '100%' }}>
                                                <option value="all">All returns</option>
                                                {Array.from({ length: Math.max(0, pastReturnMax) }, (_, i) => i + 1).filter(n => resolvedReturnNumbers.includes(n)).map(n => (
                                                    <option key={n} value={n}>Return {n}</option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                    {(() => {
                                        const filtered = comments.filter(c => c.scope.returnNumber > 0 && c.scope.returnNumber <= pastReturnMax && (returnFilter === 'all' || c.scope.returnNumber === Number(returnFilter)));
                                        if (filtered.length === 0) return <div className={layout.commentEmptyState}>No comments from past returns</div>;
                                        const groups = {};
                                        filtered.forEach(c => { const r = c.scope.returnNumber || 0; if (!groups[r]) groups[r] = []; groups[r].push(c); });
                                        return Object.keys(groups).sort((a, b) => a - b).map(r => (
                                            <div key={r} className={layout.commentRoundGroup}>
                                                <div className={layout.commentRoundBadge}>
                                                    Return {r}{returnDates[r - 1] ? ` · ${new Date(returnDates[r - 1]).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
                                                </div>
                                                {groups[r].map(c => (
                                                    <div key={c.id} className={`${layout.commentCard}${activeCommentId === c.id ? ` ${layout.commentCardActive}` : ''}`} onClick={() => handleCommentNavigation(c)} style={{ cursor: isCommentTargetParked(c.scope) ? 'default' : 'pointer' }}>
                                                        {renderCommentWho(c)}
                                                        {renderCommentHeader(c.scope)}
                                                        {c.scope.itemNumber && c.type && <div className={layout.commentCardType}>{c.type}</div>}
                                                        <div className={layout.commentCardBody}>{c.body}</div>
                                                        <div className={layout.commentCardTime}>{c.timestamp}</div>
                                                    </div>
                                                ))}
                                            </div>
                                        ));
                                    })()}
                                </div>
                                {scrolledPastForm && (
                                    <button type="button" className={layout.scrollToFormBtn} onClick={scrollToForm} title="Scroll to top" aria-label="Scroll to top">
                                        <ChevronUp size={18} strokeWidth={2.25} />
                                    </button>
                                )}
                            </div>
                            )}
                        </div>
                    )
                    : (
                        <>
                            {selectedSection === 'Outcome Overview' &&
                                <section>
                                    <div style={{ width: '100%', display: 'flex', flexDirection: 'column' }}>
                                        <div className={layout.totalPointsCard}>
                                            <div className={layout.totalPointsInfo}>
                                                <h3 className={layout.totalPointsTitle}>TOS Total Points</h3>
                                                <p className={layout.totalPointsSubtitle}>
                                                    Enter the total points of the assessment. Points per CO and ILO are calculated automatically.
                                                </p>
                                                {tosTotalError && <div className={layout.totalPointsError}>{tosTotalError}</div>}
                                                {!hasValidTotalPoints && !tosTotalError && outcomesLoaded && (
                                                    <div className={layout.tosAllocationWarning} style={{ color: '#475569' }}>
                                                        <Lock size={14} />
                                                        <span>Enter total points above to unlock Assessments and TOS Summary.</span>
                                                    </div>
                                                )}
                                            </div>
                                            <div className={layout.totalPointsInputWrap}>
                                                <input
                                                    className={layout.totalPointsInput}
                                                    type="text"
                                                    inputMode="numeric"
                                                    readOnly={readOnly}
                                                    value={tosTotalPoints}
                                                    onChange={(e) => handleTotalPointsChange(e.target.value)}
                                                    placeholder="0"
                                                    aria-label="TOS Total Points"
                                                />
                                                <span className={layout.totalPointsUnit}>pts</span>
                                            </div>
                                        </div>
                                        <OutcomeOverviewTable rows={rows} />
                                        <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 14, marginTop: 12, borderTop: '1px solid #E5E7EB' }}>
                                            <button
                                                type="button"
                                                disabled={!hasValidTotalPoints}
                                                title={!hasValidTotalPoints ? 'Enter a valid TOS Total Points first' : undefined}
                                                onClick={() => handleSectionChange('Assessments')}
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: 6,
                                                    padding: '8px 14px',
                                                    borderRadius: 6,
                                                    border: '1px solid #D1D5DB',
                                                    background: '#FFFFFF',
                                                    color: '#374151',
                                                    fontSize: 13,
                                                    fontWeight: 500,
                                                    outline: 'none',
                                                    boxShadow: 'none',
                                                    cursor: !hasValidTotalPoints ? 'not-allowed' : 'pointer',
                                                    opacity: !hasValidTotalPoints ? 0.5 : 1
                                                }}
                                            >
                                                {!hasValidTotalPoints && <Lock size={13} />}
                                                <span>Next: Assessments</span>
                                                <ChevronRight size={16} />
                                            </button>
                                        </div>
                                    </div>
                                </section>
                            }

                            {selectedSection === 'Assessments' && (
                                <section>
                                    <AssessmentsStep examType={fromExamType}
                                        outcomeData={rows}
                                        questions={questions}
                                        setQuestions={setQuestionsTracked}
                                        selectedIlo={selectedIlo}
                                        onSelectIlo={setSelectedIlo}
                                        assessmentMode={assessmentMode}
                                        assessmentFormat={effectiveFormat}
                                        finalsFormatConfirmed={isFinalsFormatConfirmed}
                                        initialLoadSettled={initialLoadSettled}
                                        onConfirmFinalsFormat={handleConfirmFinalsFormat}
                                        onBackToOverview={() => handleSectionChange('Outcome Overview')}
                                        onChangeAssessmentFormat={handleFinalsFormatChange}
                                        formatModalTrigger={formatModalTrigger}
                                        iloModes={iloModes}
                                        onApplyMixedPreset={handleApplyMixedPreset}
                                        onToggleIloMode={handleToggleIloMode}
                                        mixedSplitValid={mixedSplitValid}
                                        parkedItemsCount={parkedItemsCount}
                                        outputSpec={outputSpec}
                                        onChangeOutputSpec={handleOutputSpecChange}
                                        errorFields={errorFields}
                                        clearFieldError={clearFieldError}
                                        pcOfferingId={pcOfferingId}
                                        courseCode={courseCode}
                                        courseName={courseNameState || courseName}
                                        assessmentName={assessmentName}
                                        onAssessmentNameChange={handleAssessmentNameChange}
                                        readOnly={readOnly}
                                        targetScope={navTargetScope}
                                        onAttachmentsChange={setAttachments}
                                    />
                                </section>
                            )}

                            {selectedSection === 'TOS Summary' &&
                                <section>
                                    <TOSSummary
                                        outcomeData={rows}
                                        questions={activeQuestions}
                                        examType={fromExamType}
                                        assessmentFormat={effectiveFormat}
                                        iloModes={iloModes}
                                        onBack={() => handleSectionChange('Assessments')}
                                    />
                                </section>
                            }
                        </>
                    )}
                </div>
            </div>

            <TOSPreview
                isOpen={isPreviewOpen}
                onClose={() => setIsPreviewOpen(false)}
                outcomeData={rows}
                questions={activeQuestions}
                attachments={attachments}
                pcOfferingId={pcOfferingId}
                courseName={courseNameState}
                courseCode={courseCode}
                assessmentName={assessmentName}
                examType={fromExamType}
                assessmentFormat={effectiveFormat}
                iloModes={iloModes}
                outputSpec={outputSpec}
                semester={semesterState}
                schoolYear={schoolYearState.includes('-') ? schoolYearState : `${schoolYearState} - ${Number(schoolYearState) + 1}`}
                isResubmission={isInstructorReturned}
                reviewerRoleLabel={reviewerRoleLabel}
                parkedItemsCount={parkedItemsCount}
            />

            {pendingDoc && !docFile && (
                <DocumentViewerModal
                    loading
                    file={pendingDoc}
                    kind="Table of Specifications"
                    onClose={cancelPendingDoc}
                />
            )}
            {docFile && (
                <DocumentViewerModal
                    file={docFile}
                    kind="Table of Specifications"
                    onClose={closeDoc}
                    progressBar
                />
            )}

            {showExportErrorModal && (
                <div className={layout.modalOverlay} onClick={() => setShowExportErrorModal(false)}>
                    <div className={layout.modal} onClick={e => e.stopPropagation()}>
                        <div className={layout.modalHeader}>
                            <h3>Submit Validation</h3>
                            <button type="button" className={layout.closeIcon} onClick={() => setShowExportErrorModal(false)} aria-label="Close">
                                <X size={18} />
                            </button>
                        </div>
                        <div className={layout.modalBody} style={{ textAlign: 'left' }}>
                            <p style={{ margin: '0 0 14px 0', color: '#4B5563', fontSize: '14px' }}>Please address the following requirements before submitting:</p>
                            {exportErrors.outcomeOverview.length > 0 && (
                                <div className={layout.errorBlock}>
                                    <div style={{ fontWeight: 600, fontSize: '13px', color: '#111827', marginBottom: 6 }}>Outcome Overview</div>
                                    {exportErrors.outcomeOverview.map((e, i) => <div key={i} style={{ fontSize: '12.5px', color: '#4B5563', padding: '2px 0' }}>• {e}</div>)}
                                </div>
                            )}
                            {exportErrors.assessmentMapping.length > 0 && (
                                <div className={layout.errorBlock}>
                                    <div style={{ fontWeight: 600, fontSize: '13px', color: '#111827', marginBottom: 6 }}>Assessments</div>
                                    {exportErrors.assessmentMapping.map((e, i) => <div key={i} style={{ fontSize: '12.5px', color: '#4B5563', padding: '2px 0' }}>• {e}</div>)}
                                </div>
                            )}
                            {exportErrors.tosSummary.length > 0 && (
                                <div className={layout.errorBlock}>
                                    <div style={{ fontWeight: 600, fontSize: '13px', color: '#111827', marginBottom: 6 }}>TOS Summary</div>
                                    {exportErrors.tosSummary.map((e, i) => <div key={i} style={{ fontSize: '12.5px', color: '#4B5563', padding: '2px 0' }}>• {e}</div>)}
                                </div>
                            )}
                        </div>
                        <div className={layout.modalActions}>
                            <button
                                className={layout.fixBtn}
                                onClick={() => setShowExportErrorModal(false)}
                            >
                                <Check size={15} /> Got It
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showApproveConfirm && (
                <div className={layout.modalOverlay} onClick={() => { if (!approveLoading) setShowApproveConfirm(false); }}>
                    <div className={layout.modal} role="dialog" aria-modal="true" aria-labelledby="approve-tos-title" onClick={e => e.stopPropagation()}>
                        <div className={layout.modalHeader}>
                            <h3 id="approve-tos-title">Approve Table of Specifications</h3>
                            <button type="button" className={layout.closeIcon} disabled={approveLoading} onClick={() => { if (!approveLoading) setShowApproveConfirm(false); }} aria-label="Close">
                                <X size={18} />
                            </button>
                        </div>
                        <div className={layout.modalBody}>
                            {openComments.length > 0 ? (
                                <div style={{ textAlign: 'left' }}>
                                    <p style={{ color: "#4B5563", margin: '0 0 14px 0', fontSize: '14px' }}>
                                        The following {openComments.length === 1 ? 'open comment' : `${openComments.length} open comments`} will be discarded upon approval. Proceed?
                                    </p>
                                    <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 4 }}>
                                        {openComments.map(c => {
                                            const alignTag = normalizeAlignmentTag(c.scope?.alignmentTag);
                                            const alignLabel = alignTag ? ALIGNMENT_TAG_LABELS[alignTag] : '';
                                            return (
                                            <div key={c.id} style={{ padding: '10px 12px', borderRadius: 6, border: '1px solid #E5E7EB', background: '#F9FAFB', textAlign: 'left' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 3 }}>
                                                    <div style={{ fontSize: 12, fontWeight: 700, color: '#111827', wordBreak: 'break-word' }}>
                                                        {formatScopeText(c.scope)}
                                                    </div>
                                                    {alignLabel && (
                                                        <span className={layout.commentAlignPill} title={`Alignment: ${ALIGNMENT_TAG_FULL[alignTag] || alignLabel}`}>
                                                            {alignLabel}
                                                        </span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: 13, color: '#4B5563', lineHeight: 1.4, wordBreak: 'break-word' }}>
                                                    {c.body}
                                                </div>
                                            </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ) : (
                                <p style={{ color: "#4B5563", fontSize: '14px', margin: 0 }}>Are you sure you want to approve this Table of Specifications?</p>
                            )}
                        </div>
                        <div className={layout.modalActions}>
                            <button className={layout.cancelBtn} disabled={approveLoading} onClick={() => setShowApproveConfirm(false)}>Cancel</button>
                            <button className={layout.confirmBtn} disabled={approveLoading} onClick={handleApprove}>
                                {approveLoading ? <ShimmerProgressBar inline width={24} label="Approving Table of Specifications…" /> : <CheckCircle size={15} />}
                                {approveLoading ? 'Approving…' : (openComments.length > 0 ? 'Proceed' : 'Approve TOS')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showReturnConfirm && (() => {
                const returnCommentsList = openComments.filter(c => (c.scope?.returnNumber || c.returnNumber) === returnCount + 1);
                const commentsToDisplay = returnCommentsList.length > 0 ? returnCommentsList : openComments;
                return (
                    <div className={layout.modalOverlay} onClick={() => { if (!returnLoading) setShowReturnConfirm(false); }}>
                        <div className={layout.modal} role="dialog" aria-modal="true" aria-labelledby="return-tos-title" onClick={e => e.stopPropagation()}>
                            <div className={layout.modalHeader}>
                                <h3 id="return-tos-title">Return Table of Specifications</h3>
                                <button type="button" className={layout.closeIcon} disabled={returnLoading} onClick={() => { if (!returnLoading) setShowReturnConfirm(false); }} aria-label="Close">
                                    <X size={18} />
                                </button>
                            </div>
                            <div className={layout.modalBody}>
                                {commentsToDisplay.length > 0 ? (
                                    <div style={{ textAlign: 'left' }}>
                                        <p style={{ color: "#4B5563", margin: '0 0 14px 0', fontSize: '14px' }}>
                                            The following {commentsToDisplay.length === 1 ? 'review comment' : `${commentsToDisplay.length} review comments`} will be sent with this return:
                                        </p>
                                        <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 4 }}>
                                            {commentsToDisplay.map(c => {
                                                const alignTag = normalizeAlignmentTag(c.scope?.alignmentTag);
                                                const alignLabel = alignTag ? ALIGNMENT_TAG_LABELS[alignTag] : '';
                                                return (
                                                <div key={c.id} style={{ padding: '10px 12px', borderRadius: 6, border: '1px solid #E5E7EB', background: '#F9FAFB', textAlign: 'left' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 3 }}>
                                                        <div style={{ fontSize: 12, fontWeight: 700, color: '#111827', wordBreak: 'break-word' }}>
                                                            {formatScopeText(c.scope)}
                                                        </div>
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                                                            {alignLabel && (
                                                                <span className={layout.commentAlignPill} title={`Alignment: ${ALIGNMENT_TAG_FULL[alignTag] || alignLabel}`}>
                                                                    {alignLabel}
                                                                </span>
                                                            )}
                                                            {c.scope?.itemNumber && c.type && (
                                                                <span style={{ fontSize: 11, fontWeight: 600, color: '#2563EB', background: '#EFF6FF', padding: '1px 6px', borderRadius: 4 }}>
                                                                    {c.type}
                                                                </span>
                                                            )}
                                                        </span>
                                                    </div>
                                                    <div style={{ fontSize: 13, color: '#4B5563', lineHeight: 1.4, wordBreak: 'break-word' }}>
                                                        {c.body}
                                                    </div>
                                                </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ) : (
                                    <p style={{ color: "#4B5563", fontSize: '14px', margin: 0 }}>Are you sure you want to return this Table of Specifications with review comments?</p>
                                )}
                            </div>
                            <div className={layout.modalActions}>
                                <button className={layout.cancelBtn} disabled={returnLoading} onClick={() => setShowReturnConfirm(false)}>Cancel</button>
                                <button className={layout.returnConfirmBtn} disabled={returnLoading} onClick={handleReturn}>
                                    {returnLoading ? <ShimmerProgressBar inline width={24} label="Returning Table of Specifications…" /> : <RotateCcw size={15} />}
                                    {returnLoading ? 'Returning…' : 'Confirm Return'}
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            <ConfirmModal
                open={!!pendingDiscardAction}
                tone="destructive"
                title="Discard comment?"
                message="You have unsaved changes in your comment. Discard it?"
                confirmLabel="Discard"
                cancelLabel="Keep editing"
                onConfirm={handleConfirmDiscard}
                onCancel={() => setPendingDiscardAction(null)}
            />

            <TosSuccessModal
                open={Boolean(doneModal)}
                title={doneModal?.title}
                message={doneModal?.message}
                buttonLabel={doneModal?.buttonLabel}
                onAction={() => {
                    const nextState = doneModal?.navState;
                    setDoneModal(null);
                    navigate(reviewerBasePath, { state: nextState });
                }}
            />

            {showHistoryLog && (() => {
                const formatInstructorDisplay = (raw) => {
                    if (!raw || typeof raw !== 'string') return authUser?.name || 'Instructor';
                    const parts = raw.split(',').map(p => p.trim()).filter(Boolean);
                    const toTitle = (str) => str.toLowerCase().replace(/\b\w/g, ch => ch.toUpperCase());
                    if (parts.length === 2) return `${toTitle(parts[1])} ${toTitle(parts[0])}`;
                    return toTitle(raw);
                };
                const formatHistoryDate = (d) => {
                    if (!d) return '';
                    const dt = new Date(d);
                    if (Number.isNaN(dt.getTime())) return String(d);
                    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                };
                const addDaysIso = (base, deltaDays) => {
                    const dt = base ? new Date(base) : new Date('2026-10-09T00:00:00.000Z');
                    const valid = Number.isNaN(dt.getTime()) ? new Date('2026-10-09T00:00:00.000Z') : new Date(dt.getTime());
                    valid.setDate(valid.getDate() + deltaDays);
                    return valid.toISOString();
                };

                const instructorName = formatInstructorDisplay(courseInstructor);
                const instructorRoleLabel = isDeanReviewed ? 'Instructor (Program Head)' : 'Instructor';
                const phName = reviewerDisplayName;
                const resolvedList = comments.filter(c => c.resolved);
                const maxCommentRound = resolvedList.reduce((m, c) => Math.max(m, Number(c.scope?.returnNumber) || 1), 0);
                const rounds = Math.max(returnCount || 0, maxCommentRound);

                let versions = [];
                if (rounds > 0) {
                    const firstRet = returnDates[0] || statusTimestamps.returnedAt || statusTimestamps.createdAt || new Date().toISOString();
                    const assignedDt = courseDateAssigned || statusTimestamps.createdAt || addDaysIso(firstRet, -7);
                    const rawSubCandidate = statusTimestamps.createdAt || firstRet;
                    const firstSub = (new Date(rawSubCandidate) <= new Date(firstRet) && new Date(rawSubCandidate) >= new Date(assignedDt))
                        ? rawSubCandidate
                        : firstRet;
                    const round1Comments = resolvedList.filter(c => (Number(c.scope?.returnNumber) || 1) === 1);

                    versions.push({
                        version: 1,
                        actions: [
                            {
                                type: 'assigned',
                                badge: 'ASSIGNED',
                                name: phName,
                                role: reviewerRoleLabel,
                                desc: 'Assigned the course Table of Specifications for preparation and composition.',
                                date: formatHistoryDate(assignedDt)
                            },
                            {
                                type: 'submitted',
                                badge: 'SUBMITTED',
                                name: instructorName,
                                role: instructorRoleLabel,
                                desc: 'Submitted the course Table of Specifications for review and evaluation.',
                                date: formatHistoryDate(firstSub)
                            },
                            {
                                type: 'returned',
                                badge: 'RETURNED FOR REVISION',
                                name: phName,
                                role: reviewerRoleLabel,
                                desc: 'Returned the course Table of Specifications with review comments requiring revision.',
                                date: formatHistoryDate(firstRet),
                                comments: round1Comments
                            }
                        ]
                    });

                    for (let r = 2; r <= rounds; r++) {
                        const retDt = returnDates[r - 1] || statusTimestamps.returnedAt || addDaysIso(firstRet, (r - 1) * 7);
                        const resubDt = addDaysIso(retDt, -3);
                        const roundComments = resolvedList.filter(c => (Number(c.scope?.returnNumber) || 1) === r);
                        versions.push({
                            version: r,
                            actions: [
                                {
                                    type: 'resubmitted',
                                    badge: 'RESUBMITTED',
                                    name: instructorName,
                                    role: instructorRoleLabel,
                                    desc: 'Resubmitted the revised Table of Specifications for review and evaluation.',
                                    date: formatHistoryDate(resubDt)
                                },
                                {
                                    type: 'returned',
                                    badge: 'RETURNED FOR REVISION',
                                    name: phName,
                                    role: reviewerRoleLabel,
                                    desc: 'Returned the course Table of Specifications with review comments requiring revision.',
                                    date: formatHistoryDate(retDt),
                                    comments: roundComments
                                }
                            ]
                        });
                    }

                    const lastRetDt = returnDates[rounds - 1] || statusTimestamps.returnedAt || firstRet;
                    const finalSubDt = (statusTimestamps.submittedAt && new Date(statusTimestamps.submittedAt) > new Date(lastRetDt))
                        ? statusTimestamps.submittedAt
                        : addDaysIso(lastRetDt, 3);
                    const finalAppDt = statusTimestamps.approvedAt || addDaysIso(finalSubDt, 2);

                    versions.push({
                        version: rounds + 1,
                        actions: [
                            {
                                type: 'resubmitted',
                                badge: 'RESUBMITTED',
                                name: instructorName,
                                role: instructorRoleLabel,
                                desc: 'Resubmitted the revised Table of Specifications for review and evaluation.',
                                date: formatHistoryDate(finalSubDt)
                            },
                            {
                                type: 'approved',
                                badge: 'APPROVED',
                                name: phName,
                                role: reviewerRoleLabel,
                                desc: 'Approved the course Table of Specifications.',
                                date: formatHistoryDate(finalAppDt)
                            }
                        ]
                    });
                } else {
                    const subDt = statusTimestamps.submittedAt || statusTimestamps.approvedAt || statusTimestamps.createdAt || new Date().toISOString();
                    const assDt = courseDateAssigned || statusTimestamps.createdAt || addDaysIso(subDt, -7);
                    const appDt = statusTimestamps.approvedAt || subDt;
                    versions = [
                        {
                            version: 1,
                            actions: [
                                {
                                    type: 'assigned',
                                    badge: 'ASSIGNED',
                                    name: phName,
                                    role: reviewerRoleLabel,
                                    desc: 'Assigned the course Table of Specifications for preparation and composition.',
                                    date: formatHistoryDate(assDt)
                                },
                                {
                                    type: 'submitted',
                                    badge: 'SUBMITTED',
                                    name: instructorName,
                                    role: instructorRoleLabel,
                                    desc: 'Submitted the course Table of Specifications for review and evaluation.',
                                    date: formatHistoryDate(subDt)
                                },
                                {
                                    type: 'approved',
                                    badge: 'APPROVED',
                                    name: phName,
                                    role: reviewerRoleLabel,
                                    desc: 'Approved the course Table of Specifications.',
                                    date: formatHistoryDate(appDt)
                                }
                            ]
                        }
                    ];
                }

                const orderedVersions = [...versions].reverse();
                const versionItems = (v) => v.actions.map((a, i) => ({
                    key: `v${v.version}-${i}`,
                    kind: a.type === 'resubmitted' ? 'submitted' : a.type,
                    actor: a.name,
                    role: a.role,
                    badge: a.badge,
                    desc: a.desc,
                    date: a.date,
                    comments: (a.comments || []).map((c, ci) => ({ key: `v${v.version}-${i}-c${ci}`, header: renderCommentHeader(c.scope), text: c.body })),
                }));
                return (
                    <RevisionsModalShell
                        title="History Log"
                        titleId="historyLogTitle"
                        activeLabel={`Version ${versions.length}`}
                        dialogRef={historyModalRef}
                        onClose={() => setShowHistoryLog(false)}
                        logsTitle="Revision Logs"
                        logsCount={orderedVersions.length}
                        sectionSelector={
                            <div className={layout.historyPageSelectWrap} ref={historyDropdownRef}>
                                            <button
                                                type="button"
                                                className={layout.historyPageSelect}
                                                onClick={() => setHistoryDropdownOpen(o => !o)}
                                                aria-haspopup="listbox"
                                                aria-expanded={historyDropdownOpen}
                                                aria-label="History view"
                                            >
                                                <span>{historyPage === 'tosReport' ? 'Table of Specifications Report' : 'Assessments'}</span>
                                                <ChevronDown
                                                    size={15}
                                                    className={`${layout.historyPageSelectChevron}${historyDropdownOpen ? ` ${layout.historyPageSelectChevronOpen}` : ''}`}
                                                    aria-hidden="true"
                                                />
                                            </button>
                                            {historyDropdownOpen && (
                                                <ul className={layout.historyPageMenu} role="listbox" aria-label="History view options">
                                                    {[
                                                        { value: 'tosReport', label: 'Table of Specifications Report' },
                                                        { value: 'assessmentItems', label: 'Assessments' }
                                                    ].map(opt => (
                                                        <li key={opt.value} role="option" aria-selected={historyPage === opt.value}>
                                                            <button
                                                                type="button"
                                                                className={`${layout.historyPageMenuItem}${historyPage === opt.value ? ` ${layout.historyPageMenuItemActive}` : ''}`}
                                                                onClick={() => {
                                                                    setHistoryPage(opt.value);
                                                                    setHistoryDropdownOpen(false);
                                                                }}
                                                            >
                                                                <span>{opt.label}</span>
                                                                {historyPage === opt.value && <Check size={14} color="#0F172A" />}
                                                            </button>
                                                        </li>
                                                    ))}
                                                </ul>
                                            )}
                                        </div>
                        }
                        logs={orderedVersions.map(v => (
                            <RevisionAccordion
                                key={v.version}
                                title={`Version ${v.version}`}
                                expanded={!collapsedVersions[v.version]}
                                onToggle={() => setCollapsedVersions(prev => ({ ...prev, [v.version]: !prev[v.version] }))}
                            >
                                <RevisionTimeline items={versionItems(v)} />
                            </RevisionAccordion>
                        ))}
                    >
                        {/* The TOS report / assessments content itself is unchanged. */}
                        <div className={layout.hlLeftContent}>
                                    {historyPage === 'tosReport' ? (() => {
                                        const totalHours = rows.reduce((s, r) => s + (r.totalHours || 0), 0);
                                        const totalPercentage = Math.min(rows.reduce((s, r) => s + (r.totalPercentage || 0), 0), 100);
                                        const totalPoints = rows.reduce((s, r) => s + (r.totalPoints || 0), 0);
                                        const totalCognitive = cognitiveLevels.map(level =>
                                            rows.reduce((sum, r) => sum + r.ilos.reduce((s, ilo) => {
                                                const items = (activeQuestions || []).filter(q => q.co === r.co && q.ilo === ilo.id && q.cognitiveLevel === level);
                                                return s + items.reduce((p, it) => p + (Number(it.points) || 0), 0);
                                            }, 0), 0)
                                        );
                                        return (
                                        <div className={layout.hlReport}>
                                            <div className={layout.hlMeta}>
                                                <div className={layout.hlMetaItem}>
                                                    <span className={layout.hlMetaLabel}>Course:</span>
                                                    <span className={layout.hlMetaValue}>{courseCode && displayCourseName ? `${courseCode} - ${displayCourseName}` : (courseCode || displayCourseName)}</span>
                                                </div>
                                                <div className={layout.hlMetaItem}>
                                                    <span className={layout.hlMetaLabel}>Type:</span>
                                                    <span className={layout.hlMetaValue}>{fromExamType || assessmentName}</span>
                                                </div>
                                                <div className={layout.hlMetaItem}>
                                                    <span className={layout.hlMetaLabel}>Semester:</span>
                                                    <span className={layout.hlMetaValue}>{displaySemester}</span>
                                                </div>
                                                <div className={layout.hlMetaItem}>
                                                    <span className={layout.hlMetaLabel}>School Year:</span>
                                                    <span className={layout.hlMetaValue}>{displaySchoolYear}</span>
                                                </div>
                                            </div>
                                            <div className={layout.hlTableWrap}>
                                            <table className={layout.hlTable}>
                                                <thead>
                                                    <tr>
                                                        <th className={layout.hlTh}>COs & ILOs</th>
                                                        <th className={`${layout.hlTh} ${layout.hlThNum}`}>No. of Hours</th>
                                                        <th className={`${layout.hlTh} ${layout.hlThNum}`}>%</th>
                                                        <th className={`${layout.hlTh} ${layout.hlThNum}`}>Points</th>
                                                        <th colSpan={6} className={`${layout.hlTh} ${layout.hlThGroup}`}>Cognitive Levels</th>
                                                    </tr>
                                                    <tr>
                                                        <th className={layout.hlTh}></th>
                                                        <th className={layout.hlTh}></th>
                                                        <th className={layout.hlTh}></th>
                                                        <th className={layout.hlTh}></th>
                                                        {cognitiveLevels.map(level => (
                                                            <th key={level} className={`${layout.hlTh} ${layout.hlThNum}`}>{level}</th>
                                                        ))}
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {rows.map(co => {
                                                        const agg = (() => {
                                                            const d = { items: {} };
                                                            co.ilos.forEach(ilo => { d.items[ilo.id] = {}; });
                                                            activeQuestions.forEach(q => {
                                                                if (q.co === co.co && d.items[q.ilo]) {
                                                                    const lv = q.cognitiveLevel || '';
                                                                    if (!d.items[q.ilo][lv]) d.items[q.ilo][lv] = [];
                                                                    d.items[q.ilo][lv].push(q);
                                                                }
                                                            });
                                                            return d;
                                                        })();
                                                        return (
                                                        <React.Fragment key={co.co}>
                                                            <tr data-tos-row={co.co} className={layout.hlCoRow}>
                                                                <td className={layout.hlTdLabel}><span className={layout.hlCoName}>{co.co}<InfoBadge text={co.description} /></span></td>
                                                                <td className={layout.hlTdNum}>{co.totalHours || 0}</td>
                                                                <td className={layout.hlTdNum}>{co.totalPercentage || 0}</td>
                                                                <td className={layout.hlTdNum}>{co.totalPoints || 0}</td>
                                                                {cognitiveLevels.map(level => (
                                                                    <td key={level} className={layout.hlTdNum}></td>
                                                                ))}
                                                            </tr>
                                                            {co.ilos.map(ilo => {
                                                                return (
                                                                <tr data-tos-row={`${co.co}-${ilo.id}`} key={`${co.co}-${ilo.id}`} className={layout.hlIloRow}>
                                                                    <td className={layout.hlTdLabel}><span className={layout.hlIloName}>{ilo.id}<InfoBadge text={ilo.description} /></span></td>
                                                                    <td className={layout.hlTdNum}>{ilo.hours || 0}</td>
                                                                    <td className={layout.hlTdNum}>{ilo.percentage || 0}</td>
                                                                    <td className={layout.hlTdNum}>{ilo.items || 0}</td>
                                                                    {cognitiveLevels.map(level => {
                                                                        const items = (agg?.items?.[ilo.id]?.[level] || []);
                                                                        return (
                                                                            <td key={level} className={items.length === 0 ? `${layout.hlTdNum} ${layout.hlTdEmpty}` : `${layout.hlTdNum} ${layout.hlTdFilled}`}>
                                                                                {(() => { const pts = items.reduce((p, it) => p + (Number(it.points) || 0), 0); return pts > 0 ? pts : '\u2014'; })()}
                                                                            </td>
                                                                        );
                                                                    })}
                                                                </tr>
                                                            )})}
                                                        </React.Fragment>
                                                    )})}
                                                    <tr data-tos-row="Total" className={layout.hlTotalRow}>
                                                        <td className={layout.hlTdLabel}>Total</td>
                                                        <td className={layout.hlTdNum}>{totalHours}</td>
                                                        <td className={layout.hlTdNum}>{totalPercentage}</td>
                                                        <td className={layout.hlTdNum}>{totalPoints}</td>
                                                        {totalCognitive.map((total, index) => (
                                                            <td key={index} className={layout.hlTdNum}>{total}</td>
                                                        ))}
                                                    </tr>
                                                </tbody>
                                            </table>
                                            </div>
                                        </div>
                                        );
                                    })()
                                    : (
                                        <AssessmentOutput
                                            outcomeData={rows}
                                            questions={activeQuestions}
                                            assessmentFormat={effectiveFormat}
                                            iloModes={iloModes}
                                            outputSpec={outputSpec}
                                            pcOfferingId={pcOfferingId}
                                            courseCode={courseCode}
                                            courseName={displayCourseName}
                                            period={fromExamType}
                                            attachments={attachments}
                                            allowDownload={!isProgramHead && effectiveStatus === 'approved'}
                                            allowInAppDownload={!isProgramHead && effectiveStatus === 'approved'}
                                            semester={displaySemester}
                                            schoolYear={displaySchoolYear}
                                            instructorName={courseInstructor || (!isProgramHead ? (authUser?.name || '') : '')}
                                            approverName={reviewerDisplayName}
                                            submittedAt={statusTimestamps.submittedAt}
                                            approvedAt={statusTimestamps.approvedAt}
                                        />
                                    )}
                                    </div>
                    </RevisionsModalShell>
                );
            })()}
        </>
    );
};

export default TosSections;


