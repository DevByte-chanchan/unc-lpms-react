import React, { useEffect, useState } from 'react';
import PeriodSelector from '../../../shared/PeriodSelector.jsx';
import { usePeriod, useTermFilter } from '../../../shared/period.jsx';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, ChevronRight, Edit, Lock } from 'react-feather';
import styles from '../styles/Dashboard.module.sass';
import { useCurrentUser } from '../services/currentUser.jsx';
import { fetchCourses as fetchTosCourses } from '../../tos-composition/services/api.js';

const formatDate = (dateString) => {
    if (!dateString) return '-';
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return '-';
    return d.toISOString().split('T')[0];
};

const MiniAssignedTOS = () => {
    const navigate = useNavigate();
    const { user } = useCurrentUser();
    const { currentPeriod } = usePeriod();
    const currentYear = new Date().getFullYear();
    const semOptions = ['1st Sem', '2nd Sem'];

    // The term comes from the app-wide Current Term selector (shared/period.jsx).
    const termFilter = useTermFilter();
    const selectedYear = termFilter.year || String(currentYear);
    const selectedSem = termFilter.sem || semOptions[0];
    const [selectedStatus, setSelectedStatus] = useState('DRAFT');
    const [tosRows, setTosRows] = useState([]);
    const [loading, setLoading] = useState(true);

    const isDefaultCurrentTerm = !termFilter.isPastTerm;
    const isPastYear = termFilter.isPastTerm;

    useEffect(() => {
        if (isPastYear) {
            setSelectedStatus('APPROVED');
        } else if (selectedStatus === 'APPROVED' && isDefaultCurrentTerm) {
            setSelectedStatus('DRAFT');
        }
    }, [selectedYear, isPastYear, isDefaultCurrentTerm]);

    useEffect(() => {
        if (!currentPeriod?.id || !user?.id) return;
        let mounted = true;
        setLoading(true);
        fetchTosCourses({ scope: 'instructor', academicPeriodId: currentPeriod.id, roleHeader: 'Instructor' })
            .then((data) => {
                if (mounted) setTosRows(Array.isArray(data) ? data : []);
            })
            .catch((err) => {
                console.error('Error fetching assigned TOS:', err);
                if (mounted) setTosRows([]);
            })
            .finally(() => {
                if (mounted) setLoading(false);
            });
        return () => { mounted = false; };
    }, [currentPeriod?.id, user?.id]);

    const normalizedRows = tosRows.map((c) => {
        const tos = c.midtermTos;
        const status = String(tos?.status || 'draft').toUpperCase();
        const locked = Boolean(c.midtermLock?.locked);
        const lockReason = c.midtermLock?.reason || 'Locked: Learning Plan not approved';
        const dateVal = status === 'APPROVED'
            ? (tos?.approvedAt || c.dateAssigned)
            : status === 'RETURNED'
                ? (tos?.returnedAt || tos?.submittedAt || c.dateAssigned)
                : status === 'PENDING'
                    ? (tos?.submittedAt || c.dateAssigned)
                    : (c.dateAssigned || c.updatedAt);
        return {
            ...c,
            status,
            locked,
            lockReason,
            displayDate: formatDate(dateVal),
        };
    });

    const counts = normalizedRows.reduce(
        (acc, row) => {
            const key = row.status;
            if (acc[key] !== undefined) acc[key] += 1;
            acc.total += 1;
            return acc;
        },
        { total: 0, DRAFT: 0, PENDING: 0, RETURNED: 0, APPROVED: 0 }
    );

    const allStatusTabs = [
        { key: 'DRAFT', label: 'Draft', count: counts.DRAFT },
        { key: 'PENDING', label: 'Pending', count: counts.PENDING },
        { key: 'RETURNED', label: 'Returned', count: counts.RETURNED },
        { key: 'APPROVED', label: 'Approved', count: counts.APPROVED },
    ];
    const statusTabs = isPastYear ? allStatusTabs.filter((t) => t.key === 'APPROVED') : allStatusTabs;
    const totalCount = isPastYear ? counts.APPROVED : counts.total;
    const currentTab = statusTabs.find((t) => t.key === selectedStatus);
    const filteredRows = normalizedRows.filter((row) => row.status === selectedStatus);

    const openTos = (row) => {
        navigate(`/instructor/tos/${row.pcOfferingId}?period=Midterm`, {
            state: {
                pcOfferingId: row.pcOfferingId,
                courseCode: row.code,
                courseName: row.name,
                tosStatus: row.status.toLowerCase(),
                examType: 'Midterm',
                schoolYear: row.schoolYear,
                semester: row.semester,
                role: 'instructor',
            },
        });
    };

    return (
        <div className={styles.blockCard}>
            {/* Header Strip */}
            <div className={styles.blockHeader}>
                <div className={styles.blockTitleGroup}>
                    <h3>Assigned TOS</h3>
                    <span className={styles.totalBadge}>Total: {totalCount}</span>
                </div>

                <div className={styles.headerActions}>
                    {/* Year & Semester dropdowns — left of status filter */}
                    <div className={styles.miniTermFilters}>
                        {/* The app-wide Current Term selector (same terms on every page). */}
                        <PeriodSelector prominent={false} />
                    </div>

                    {/* Status filter tabs / segmented control */}
                    <div className={styles.segmentedControl}>
                        {statusTabs.map((tab) => {
                            const active = selectedStatus === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    className={`${styles.controlItem} ${active ? styles.active : ''}`}
                                    onClick={() => setSelectedStatus(tab.key)}
                                >
                                    <span>{tab.label}</span>
                                    <span className={styles.itemBadge}>{tab.count}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* ExternalLink icon button directing to assigned TOS page */}
                    <button
                        type="button"
                        className={styles.goToIconBtn}
                        onClick={() => navigate('/instructor/assigned-tos', { state: { initialStatus: selectedStatus.toLowerCase() } })}
                        title="Go to Assigned TOS"
                        aria-label="Go to Assigned TOS"
                    >
                        <ExternalLink size={20} color="#334155" />
                    </button>
                </div>
            </div>

            {/* Content Body */}
            <div className={styles.blockBody}>
                {loading ? (
                    <div className={styles.emptyState}>Loading assigned table of specifications...</div>
                ) : filteredRows.length > 0 ? (
                    <div className={styles.miniGridContainer}>
                        {filteredRows.map((row) => (
                            <div key={row.pcOfferingId} className={styles.miniCard}>
                                <div className={styles.miniCardMain}>
                                    <div className={styles.miniCardHeader}>
                                        <span className={styles.miniCardCode}>{row.code}</span>
                                        <span className={styles.miniCardDate}>{row.displayDate}</span>
                                    </div>
                                    <div className={styles.miniCardTitle} title={row.name}>
                                        {row.name}
                                    </div>
                                    <div className={styles.miniCardFooter}>
                                        {row.status === 'DRAFT' && row.locked ? (
                                            <button
                                                type="button"
                                                className={styles.miniActionBtn}
                                                disabled
                                                title={row.lockReason}
                                                style={{ opacity: 0.65 }}
                                            >
                                                <Lock size={12} /> Locked
                                            </button>
                                        ) : row.status === 'DRAFT' ? (
                                            <button
                                                type="button"
                                                className={styles.miniActionBtn}
                                                onClick={() => openTos(row)}
                                            >
                                                Compose <ChevronRight size={13} />
                                            </button>
                                        ) : row.status === 'RETURNED' ? (
                                            <button
                                                type="button"
                                                className={styles.miniActionBtn}
                                                onClick={() => openTos(row)}
                                            >
                                                Update <Edit size={13} />
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                className={styles.miniActionBtn}
                                                onClick={() => openTos(row)}
                                            >
                                                View <ChevronRight size={13} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className={styles.emptyState}>
                        No {currentTab?.label || selectedStatus} table of specifications found for {selectedYear} - {Number(selectedYear) + 1} ({selectedSem}).
                    </div>
                )}
            </div>
        </div>
    );
};

export default MiniAssignedTOS;
