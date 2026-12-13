import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { fetchJson as defaultFetchJson } from '../utils/api';
import editStyles from '../styles/SectionEditActions.module.sass';
import { CriteriaGradingSkeletonRows } from './LoadingSkeleton.jsx';

const GRADING_PERIODS = [
    { key: 'prelim', label: 'Prelim' },
    { key: 'midterm', label: 'Midterm' },
    { key: 'semi', label: 'Semi-Final' },
    { key: 'final', label: 'Final' }
];

const parseWeightValue = (raw) => {
    const cleaned = String(raw ?? '').trim().replace(/%$/, '').trim();
    if (!cleaned || !/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0 || num > 100) return null;
    return num;
};

const formatTotalPercent = (value) => {
    const rounded = Math.round((Number(value) || 0) * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
};

const CriteriaForGrading = ({ offeringID, revisionNum, status, styles, stylesB, fetchJson = defaultFetchJson, isReadOnly = false }) => {
    const [criteriaData, setCriteriaData] = useState({ gradingSystem: [] });
    
    const [isEditing, setIsEditing] = useState(false);
    const [editData, setEditData] = useState([]);
    const [showConfirm, setShowConfirm] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    const [criteriaLoading, setCriteriaLoading] = useState(Boolean(offeringID && revisionNum));
    const [criteriaError, setCriteriaError] = useState(null);
    const apiFetch = fetchJson || defaultFetchJson;

    useEffect(() => {
        if (!offeringID || !revisionNum) return;
        let mounted = true;

        async function fetchCriteria() {
            setCriteriaLoading(true);
            setCriteriaError(null);
            try {
                const data = await apiFetch(`/api/course-criteria/${offeringID}/${revisionNum}`);
                if (!mounted) return;
                setCriteriaData({
                    gradingSystem: Array.isArray(data.gradingSystem) ? data.gradingSystem : []
                });
            } catch (err) {
                console.error('fetchCriteria error', err);
                if (!mounted) return;
                setCriteriaError(err.message);
                setCriteriaData({ gradingSystem: [] });
            } finally {
                if (mounted) setCriteriaLoading(false);
            }
        }
        fetchCriteria();
        return () => { mounted = false; };
    }, [offeringID, revisionNum, apiFetch]);

    const normalizeGradingSystem = (list) => (Array.isArray(list) ? list : []).map(group => ({
        ...group,
        ilos: (Array.isArray(group.ilos) ? group.ilos : []).map(ilo => ({
            ...ilo,
            assessments: Array.isArray(ilo.assessments) ? ilo.assessments.join(', ') : String(ilo.assessments ?? ''),
            weight: ilo.weight
                ? Object.fromEntries(Object.entries(ilo.weight).map(([k, v]) => [k, String(v ?? '')]))
                : {}
        }))
    }));

    const hasChanges = JSON.stringify(normalizeGradingSystem(editData)) !== JSON.stringify(normalizeGradingSystem(criteriaData.gradingSystem));

    const isWeightCellEditable = (coIndex, iloIndex, periodKey) => {
        const originalIlo = criteriaData.gradingSystem[coIndex]?.ilos?.[iloIndex];
        const originalVal = originalIlo?.weight ? originalIlo.weight[periodKey] : '';
        return originalVal !== null && originalVal !== undefined && String(originalVal).trim() !== '';
    };

    const criteriaValidation = (() => {
        if (!isEditing) {
            return { isValid: true, issues: [], periodStatus: {} };
        }
        const issues = [];
        const periodStatus = {};

        GRADING_PERIODS.forEach(({ key, label }) => {
            let hasEditableCell = false;
            let hasInvalidCell = false;
            let total = 0;

            editData.forEach((group, coIndex) => {
                (group.ilos || []).forEach((ilo, iloIndex) => {
                    if (!isWeightCellEditable(coIndex, iloIndex, key)) return;
                    hasEditableCell = true;
                    const parsed = parseWeightValue(ilo.weight?.[key]);
                    if (parsed === null) {
                        hasInvalidCell = true;
                    } else {
                        total += parsed;
                    }
                });
            });

            const roundedTotal = Math.round(total * 100) / 100;
            const totalOk = !hasEditableCell || (!hasInvalidCell && Math.abs(roundedTotal - 100) < 0.05);
            periodStatus[key] = { hasEditableCell, hasInvalidCell, total: roundedTotal, isValid: totalOk };

            if (hasEditableCell) {
                if (hasInvalidCell) {
                    issues.push(`${label} has an empty or invalid weight (enter numbers 0–100 totaling 100%).`);
                } else if (Math.abs(roundedTotal - 100) >= 0.05) {
                    issues.push(`${label} total must equal 100% (currently ${formatTotalPercent(roundedTotal)}%).`);
                }
            }
        });

        let emptyMinPassingCount = 0;
        editData.forEach((group) => {
            (group.ilos || []).forEach((ilo) => {
                if (String(ilo.minPassing ?? '').trim() === '') {
                    emptyMinPassingCount += 1;
                }
            });
        });

        if (emptyMinPassingCount > 0) {
            issues.push(`Minimum Passing cannot be empty (${emptyMinPassingCount} ${emptyMinPassingCount === 1 ? 'row' : 'rows'} missing).`);
        }

        return { isValid: issues.length === 0, issues, periodStatus };
    })();

    const canSave = hasChanges && criteriaValidation.isValid;

    const handleEditToggle = () => {
        if (isEditing) {
            if (!canSave) return;
            setShowConfirm(true);
        } else {
            setEditData(JSON.parse(JSON.stringify(criteriaData.gradingSystem)));
            setIsEditing(true);
        }
    };

    const handleSaveConfirm = async () => {
        setIsSaving(true);
        try {
            await apiFetch(`/api/course-criteria/${offeringID}/${revisionNum}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ gradingSystem: editData })
            });
            setCriteriaData({ gradingSystem: editData });
            setIsEditing(false);
            setShowConfirm(false);
        } catch (e) {
            console.error('Failed to save criteria', e);
            alert(`Failed to save criteria: ${e.message}`);
        } finally {
            setIsSaving(false);
        }
    };

    const handleChange = (coIndex, iloIndex, field, value, isWeight = false) => {
        setEditData(prev => prev.map((group, cIdx) => {
            if (cIdx !== coIndex) return group;
            return {
                ...group,
                ilos: (group.ilos || []).map((ilo, iIdx) => {
                    if (iIdx !== iloIndex) return ilo;
                    if (isWeight) {
                        return { ...ilo, weight: { ...(ilo.weight || {}), [field]: value } };
                    }
                    return { ...ilo, [field]: value };
                })
            };
        }));
    };

    const renderInput = (coIndex, iloIndex, field, isWeight = false) => {
        const originalIlo = criteriaData.gradingSystem[coIndex].ilos[iloIndex];
        const originalVal = isWeight ? (originalIlo.weight ? originalIlo.weight[field] : '') : originalIlo[field];
        
        const ilo = isEditing ? editData[coIndex].ilos[iloIndex] : originalIlo;
        const val = isWeight ? (ilo.weight ? ilo.weight[field] : '') : ilo[field];
        const displayVal = Array.isArray(val) ? val.join(', ') : (val ?? '');

        let isEditable = isEditing;
        if (isEditing && isWeight) {
            if (!originalVal || String(originalVal).trim() === '') {
                isEditable = false;
            }
        }

        if (isEditable) {
            const isCellInvalid = isWeight
                ? parseWeightValue(displayVal) === null
                : (field === 'minPassing' && String(displayVal ?? '').trim() === '');

            return (
                <input
                    type="text"
                    value={displayVal || ''}
                    onChange={(e) => handleChange(coIndex, iloIndex, field, e.target.value, isWeight)}
                    className={`matrix-edit-input ${isCellInvalid ? editStyles.inputInvalid : ''}`}
                    style={{ textAlign: 'center' }}
                />
            );
        }
        return displayVal || '';
    };

    const calcTotalForPeriod = (period, useEditData = false) => {
        const source = useEditData ? editData : criteriaData.gradingSystem;
        let total = 0;
        source.forEach(group => {
            (group.ilos || []).forEach(ilo => {
                const parsed = parseWeightValue(ilo.weight ? ilo.weight[period] : '');
                if (parsed !== null) total += parsed;
            });
        });
        return Math.round(total * 100) / 100;
    };

    const currentSystem = isEditing ? editData : criteriaData.gradingSystem;

    if (criteriaError) return <div className={stylesB.errorContainer}>Error: {criteriaError}</div>;

    return (
        <div style={{ width: '100%' }}>
            {!isReadOnly && (
                <div className={`matrix-btns-container ${editStyles.sectionEditActions}`}>
                    {isEditing && (
                        <button type="button" className={editStyles.cancelEditBtn} onClick={() => { setIsEditing(false); setShowConfirm(false); }}>
                            Cancel
                        </button>
                    )}
                    <button 
                        type="button"
                        className={isEditing ? editStyles.saveEditBtn : editStyles.editSectionBtn} 
                        onClick={handleEditToggle}
                        disabled={isEditing && !canSave}
                        title={isEditing
                            ? (!criteriaValidation.isValid
                                ? criteriaValidation.issues.join(' ')
                                : (!hasChanges ? 'No changes to save' : 'Save grading criteria'))
                            : 'Edit grading criteria'}
                    >
                        {isEditing ? (
                            <>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>
                                Save Criteria
                            </>
                        ) : (
                            <>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                Edit Criteria
                            </>
                        )}
                    </button>
                </div>
            )}

            {isEditing && !criteriaValidation.isValid && (
                <div className={editStyles.validationBanner} role="alert">
                    <div>
                        <strong>Please fix the following before saving:</strong>
                        <ul>
                            {criteriaValidation.issues.map((issue, idx) => (
                                <li key={idx}>{issue}</li>
                            ))}
                        </ul>
                    </div>
                </div>
            )}

            <div className={stylesB.gradingContainer + ' cfg-table-wrapper'} style={{ overflowX: "auto", paddingBottom: "15px", width: "100%" }}>
                <table className={stylesB.documentTable + ' mobile-grading-table'}>
                    <thead>
                    <tr>
                        <th rowSpan="2" className={stylesB.labelCell} style={{ width: '10%' }}>Course Outcome</th>
                        <th rowSpan="2" className={stylesB.labelCell} style={{ minWidth: '80px' }}>ILO</th>
                        <th rowSpan="2" className={stylesB.labelCell} style={{ width: '35%' }}>Assessment Strategy</th>
                        <th colSpan="4" className={stylesB.labelCell} style={{ textAlign: 'center' }}>Weight</th>
                        <th rowSpan="2" className={stylesB.labelCell} style={{ textAlign: 'center', width: '10%' }}>Minimum Passing</th>
                    </tr>
                    <tr>
                        <th className={stylesB.labelCell} style={{ minWidth: '60px' }}>Prelim</th>
                        <th className={stylesB.labelCell} style={{ minWidth: '60px' }}>Midterm</th>
                        <th className={stylesB.labelCell} style={{ minWidth: '60px' }}>Semi</th>
                        <th className={stylesB.labelCell} style={{ minWidth: '60px' }}>Final</th>
                    </tr>
                    </thead>
                    <tbody>
                    {criteriaLoading ? (
                        <CriteriaGradingSkeletonRows rows={6} />
                    ) : currentSystem.length > 0 ? (
                        currentSystem.map((group, coIndex) => (
                            <React.Fragment key={group.co}>
                                {group.ilos.map((ilo, iloIndex) => {
                                    const displayLabel = `ILO ${iloIndex + 1}`;
                                    return (
                                        <tr key={`${group.co}-${ilo.id}`}>
                                            {iloIndex === 0 && (
                                                <td rowSpan={group.ilos.length} className={styles.coCell}>
                                                    <strong>{group.co}</strong>
                                                </td>
                                            )}
                                            <td className={styles.dataCellCenter}>
                                                <span style={{ fontWeight: '500' }}>{displayLabel}</span>
                                            </td>
                                            <td className={styles.dataCellCenter}>
                                                {renderInput(coIndex, iloIndex, 'assessments', false)}
                                            </td>
                                            <td className={stylesB.dataCellCenter}>
                                                {renderInput(coIndex, iloIndex, 'prelim', true)}
                                            </td>
                                            <td className={stylesB.dataCellCenter}>
                                                {renderInput(coIndex, iloIndex, 'midterm', true)}
                                            </td>
                                            <td className={stylesB.dataCellCenter}>
                                                {renderInput(coIndex, iloIndex, 'semi', true)}
                                            </td>
                                            <td className={stylesB.dataCellCenter}>
                                                {renderInput(coIndex, iloIndex, 'final', true)}
                                            </td>
                                            <td className={stylesB.dataCellCenter}>
                                                {renderInput(coIndex, iloIndex, 'minPassing', false)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </React.Fragment>
                        ))
                    ) : (
                        <tr>
                            <td colSpan="8" style={{ textAlign: 'center', padding: '30px' }}>
                                No grading criteria configured.
                            </td>
                        </tr>
                    )}
                    {currentSystem.length > 0 && (
                        <tr className={styles.totalsRow} style={{ transform: 'none' }}>
                            <td colSpan="3" className={styles.coCell} style={{ textAlign: 'right', paddingRight: '15px' }}>
                                <strong>TOTAL</strong>
                            </td>
                            {GRADING_PERIODS.map(({ key }) => {
                                const total = calcTotalForPeriod(key, isEditing);
                                const pState = criteriaValidation.periodStatus[key];
                                const totalClass = isEditing && pState?.hasEditableCell
                                    ? (pState.isValid ? editStyles.totalValid : editStyles.totalInvalid)
                                    : '';
                                return (
                                    <td key={key} className={stylesB.dataCellCenter}>
                                        <strong className={totalClass}>{formatTotalPercent(total)}%</strong>
                                    </td>
                                );
                            })}
                            <td className={stylesB.dataCellCenter}></td>
                        </tr>
                    )}
                    </tbody>
                </table>
            </div>

            {showConfirm && createPortal(
                <div className="matrix-modal-overlay">
                    <div className="matrix-modal-content">
                        <div className="matrix-modal-title">Confirm Changes</div>
                        <div className="matrix-modal-text">
                            <strong>Caution:</strong> Criteria for Grading originates from the baseline TLA Assessment mappings. Continuing will permanently override these base metrics in the source syllabus tracking configuration.
                            <br/><br/>
                            Are you certain you want to push these new grading criteria?
                        </div>
                        <div className="matrix-modal-actions">
                            <button className="matrix-btn-cancel" onClick={() => setShowConfirm(false)} disabled={isSaving}>Cancel</button>
                            <button className="matrix-btn-confirm" onClick={handleSaveConfirm} disabled={isSaving}>
                                {isSaving ? 'Saving...' : 'Yes, Modify Criteria'}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

export default CriteriaForGrading;
