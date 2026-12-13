import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { fetchCourses } from '../services/api.js';
import { usePeriod } from '../../../shared/period.jsx';
import DocumentViewerModal from './DocumentViewerModal.jsx';
import TosReviewListView from './TosReviewListView.jsx';
import { buildTosExportFiles, revokeExportFiles } from '../utils/exportTos.js';
import { isTosOverdue } from '../../../shared/deadlines.js';

const ProgramHeadTOSCoursesTable = () => {
    const { currentPeriod, isCurrentTermActive } = usePeriod();
    const location = useLocation();
    const [courses, setCourses] = useState([]);
    const [loading, setLoading] = useState(true);

    const [errorMsg, setErrorMsg] = useState(null);
    const [docFile, setDocFile] = useState(null);
    const [pendingDoc, setPendingDoc] = useState(null);
    const [exportingRowId, setExportingRowId] = useState(null);
    const buildRef = React.useRef(0);
    const docFileRef = React.useRef(null);
    docFileRef.current = docFile;
    useEffect(() => () => { revokeExportFiles(docFileRef.current); }, []);

    const closeDoc = React.useCallback(() => {
        setDocFile((f) => { revokeExportFiles(f); return null; });
    }, []);
    const cancelPending = React.useCallback(() => {
        buildRef.current += 1;
        setPendingDoc(null);
    }, []);

    const appliedNavUpdateRef = React.useRef(false);
    useEffect(() => {
        if (!currentPeriod?.id) return;
        let cancelled = false;
        setLoading(true);
        const navUpdate = !appliedNavUpdateRef.current ? location.state?.tosStatusUpdate : null;
        if (navUpdate) appliedNavUpdateRef.current = true;
        fetchCourses({ scope: 'program-head', academicPeriodId: currentPeriod.id, roleHeader: 'Program Head' })
            .then(data => {
                if (cancelled) return;
                // Escalation rule: Program Head reviews courses of non-Program Head instructors only (PH-taught courses go to Dean)
                let result = (data || []).filter(c => c.reviewerRole !== 'dean' && !c.instructorIsProgramHead);
                if (navUpdate) {
                    result = result.map(c => {
                        if ((navUpdate.pcOfferingId && Number(c.pcOfferingId) === Number(navUpdate.pcOfferingId)) || c.code === navUpdate.courseCode) {
                            const key = navUpdate.examType === 'Finals' ? 'finalsTos' : 'midtermTos';
                            return { ...c, [key]: { ...(c[key] || {}), status: navUpdate.newStatus } };
                        }
                        return c;
                    });
                }
                setCourses(result);
                setErrorMsg(null);
            })
            .catch((err) => {
                if (cancelled) return;
                console.error(err);
                setErrorMsg('Failed to load courses. Please try again later.');
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [currentPeriod?.id]);

    const queryStatus = new URLSearchParams(location.search).get('status');
    const [selectedStatus, setSelectedStatus] = useState(
        !isCurrentTermActive ? 'approved' : (location.state?.initialStatus || queryStatus || 'pending')
    );

    useEffect(() => {
        if (!isCurrentTermActive) {
            setSelectedStatus('approved');
            return;
        }
        const nextStatus = location.state?.initialStatus || new URLSearchParams(location.search).get('status');
        if (nextStatus) {
            setSelectedStatus(nextStatus);
        }
    }, [isCurrentTermActive, currentPeriod?.id, location.state, location.search]);
    const [examType, setExamType] = useState(location.state?.examType || 'Midterm');
    useEffect(() => {
        if (location.state?.examType) setExamType(location.state.examType);
    }, [location.state?.examType]);
    const schoolYear = currentPeriod?.school_year || '';
    const semester = currentPeriod?.semester || '1st Semester';
    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = useState('cards');
    const mappedCourses = courses
        .map(row => {
            const tos = examType === 'Midterm' ? row.midtermTos : row.finalsTos;
            const lock = examType === 'Midterm' ? row.midtermLock : row.finalsLock;
            const deadline = examType === 'Midterm' ? row.midtermDeadline : row.finalsDeadline;
            const overdueAt = examType === 'Midterm'
                ? (row.midtermOverdueAt || tos?.overdueAt || row.midtermExamDate || tos?.examDate)
                : (row.finalsOverdueAt || tos?.overdueAt || row.finalsExamDate || tos?.examDate);
            const openComments = examType === 'Midterm' ? (row.midtermOpenComments || 0) : (row.finalsOpenComments || 0);
            const returnCount = tos?.returnCount || 0;
            const status = tos ? tos.status : 'draft';
            const isOverdue = !lock?.locked && isTosOverdue(overdueAt, status);
            const isSubmittedLate = Boolean(
                (status === 'pending' || status === 'approved') &&
                tos?.submittedAt &&
                deadline &&
                new Date(tos.submittedAt).getTime() > new Date(deadline).getTime()
            );
            const fmt = (ts) => {
                if (!ts) return '';
                const d = new Date(ts);
                return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            };
            return {
                ...row,
                status,
                deadline,
                openComments,
                returnCount,
                isOverdue,
                isSubmittedLate,
                nteIssuedAt: tos?.nteIssuedAt || null,
                nteIssuedByName: tos?.nteIssuedByName || null,
                dateSubmitted: tos ? fmt(tos.submittedAt) : '',
                dateStatus: tos ? fmt(tos.status === 'approved' ? tos.approvedAt : tos.returnedAt) : ''
            };
        });
    const displayedCourses = mappedCourses.filter(row => row.status === selectedStatus);
    // Tab counts for the selected exam period, as on the Learning Plan approval list.
    const statusCounts = mappedCourses.reduce((acc, row) => { acc[row.status] = (acc[row.status] || 0) + 1; return acc; }, {});

    const normalizedSearch = searchQuery.trim().toLowerCase();
    const filteredCourses = normalizedSearch
        ? displayedCourses.filter(row =>
            (row.code || '').toLowerCase().includes(normalizedSearch) ||
            (row.name || '').toLowerCase().includes(normalizedSearch) ||
            (row.instructor || '').toLowerCase().includes(normalizedSearch)
        )
        : displayedCourses;

    // Opens the generated TOS document in DocumentViewerModal (matches OVPAA TOS layout)
    const handleExportDemoPdf = async (rowOrCode, courseName) => {
        const row = typeof rowOrCode === 'object' && rowOrCode !== null ? rowOrCode : null;
        const code = row ? row.code : rowOrCode;
        const name = row ? row.name : courseName;
        if (exportingRowId) return;
        const build = ++buildRef.current;
        setExportingRowId(row?.pcOfferingId || code || 'export');
        setPendingDoc({ title: [code, name].filter(Boolean).join(' — ') });
        try {
            const file = await buildTosExportFiles({
                row,
                pcOfferingId: row?.pcOfferingId,
                courseCode: code,
                courseName: name,
                period: examType || 'Midterm',
                semester: row?.semester || semester || '1st Semester',
                schoolYear: row?.schoolYear || schoolYear,
                yearLevel: row?.yearLevel,
                instructorName: row?.instructor,
                approverName: row?.reviewerName || row?.programHeadName,
                submittedAt: row?.dateSubmitted,
                approvedAt: row?.dateStatus,
            });
            if (build === buildRef.current) setDocFile(file);
            else revokeExportFiles(file);
        } catch (err) {
            console.error('Failed to export TOS:', err);
        } finally {
            setExportingRowId(null);
            setPendingDoc(null);
        }
    };

    const statusTabs = isCurrentTermActive
        ? [
            { value: 'pending', label: 'Pending' },
            { value: 'returned', label: 'Returned' },
            { value: 'approved', label: 'Approved' },
            { value: 'draft', label: 'Not Submitted' }
        ]
        : [{ value: 'approved', label: 'Approved' }];

    return (
        <>
            <TosReviewListView
                title="Table of Specifications Review"
                subtitle="Review, comment on, and approve your program's Midterm and Final tables of specifications."
                reviewRole="program-head"
                statusTabs={statusTabs}
                selectedStatus={selectedStatus}
                onStatusChange={setSelectedStatus}
                statusCounts={statusCounts}
                examType={examType}
                onExamTypeChange={setExamType}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                loading={loading}
                errorMsg={errorMsg}
                displayedCourses={displayedCourses}
                filteredCourses={filteredCourses}
                schoolYear={schoolYear}
                semester={semester}
                exportingRowId={exportingRowId}
                onExport={handleExportDemoPdf}
            />

            {pendingDoc && !docFile && (
                <DocumentViewerModal
                    loading
                    file={pendingDoc}
                    kind="Table of Specifications"
                    onClose={cancelPending}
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
        </>
    );
};

export default ProgramHeadTOSCoursesTable;
