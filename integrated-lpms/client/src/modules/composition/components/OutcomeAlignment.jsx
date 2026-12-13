import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { fetchJson as defaultFetchJson } from '../utils/api';
import editStyles from '../styles/SectionEditActions.module.sass';
import { Inbox } from "react-feather";
import { stripOutcomeBrackets } from '../../../shared/outcomeText.js';
import { OutcomeAlignmentSkeleton } from './LoadingSkeleton.jsx';

const OutcomeAlignment = ({ offeringID, revisionNum, styles, stylesB, fetchJson = defaultFetchJson, isReadOnly = false }) => {
    const [cpaData, setCpaData] = useState({
        course: { code: '', title: '' }, programOutcomes: [], courseOutcomes: []
    });
    
    const [isEditing, setIsEditing] = useState(false);
    const [editData, setEditData] = useState([]);
    const [showConfirm, setShowConfirm] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    
    const [cpaLoading, setCpaLoading] = useState(Boolean(offeringID && revisionNum));
    const [cpaError, setCpaError] = useState(null);
    const apiFetch = fetchJson || defaultFetchJson;

    useEffect(() => {
        if (!offeringID || !revisionNum) return;
        let mounted = true;

        async function fetchCPA() {
            setCpaLoading(true);
            setCpaError(null);
            try {
                const data = await fetchJson(`/api/course-outcome-alignment/${offeringID}/${revisionNum}`);
                if (!mounted) return;
                setCpaData({
                    course: data.course ?? { code: '', title: '' },
                    programOutcomes: data.programOutcomes ?? [],
                    courseOutcomes: data.courseOutcomes ?? []
                });
            } catch (err) {
                console.error(err);
                if (!mounted) return;
                setCpaError(err.message);
            } finally {
                if (mounted) setCpaLoading(false);
            }
        }

        fetchCPA();
        return () => { mounted = false; };
    }, [offeringID, revisionNum, fetchJson]);

    const VALID_ALIGNMENT_LEVELS = new Set(['I', 'E', 'D']);
    const emptyCoNumbers = isEditing
        ? editData
            .map((co, idx) => {
                const mappings = Array.isArray(co.poMappings) ? co.poMappings : [];
                const hasMapping = mappings.some(v => VALID_ALIGNMENT_LEVELS.has(String(v || '').trim().toUpperCase()));
                return hasMapping ? null : idx + 1;
            })
            .filter(Boolean)
        : [];
    const totalMappedCount = isEditing
        ? editData.reduce((sum, co) => {
            const mappings = Array.isArray(co.poMappings) ? co.poMappings : [];
            return sum + mappings.filter(v => VALID_ALIGNMENT_LEVELS.has(String(v || '').trim().toUpperCase())).length;
        }, 0)
        : 0;
    const isAlignmentValid = !isEditing || (editData.length > 0 && totalMappedCount > 0 && emptyCoNumbers.length === 0);
    const hasChanges = JSON.stringify(editData) !== JSON.stringify(cpaData.courseOutcomes);
    const canSave = hasChanges && isAlignmentValid;

    const alignmentValidationMessage = !isEditing || isAlignmentValid
        ? ''
        : (totalMappedCount === 0
            ? 'CO–PO Alignment matrix cannot be empty. Assign at least one I, E, or D mapping per Course Outcome.'
            : `Every Course Outcome must have at least one Program Outcome mapping (I, E, or D). Missing on: ${emptyCoNumbers.map(n => `CO ${n}`).join(', ')}.`);

    const handleEditToggle = () => {
        if (isEditing) {
            if (!canSave) return;
            setShowConfirm(true);
        } else {
            setEditData(JSON.parse(JSON.stringify(cpaData.courseOutcomes)));
            setIsEditing(true);
        }
    };

    const handleMappingChange = (coIndex, poIndex, value) => {
        setEditData(prev => prev.map((co, idx) => {
            if (idx !== coIndex) return co;
            const nextMappings = Array.isArray(co.poMappings) ? [...co.poMappings] : [];
            nextMappings[poIndex] = value;
            return { ...co, poMappings: nextMappings };
        }));
    };

    const handleSaveConfirm = async () => {
        setIsSaving(true);
        try {
            await apiFetch(`/api/course-outcome-alignment/${offeringID}/${revisionNum}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    courseOutcomes: editData,
                    programOutcomes: cpaData.programOutcomes
                })
            });
            setCpaData(prev => ({ ...prev, courseOutcomes: editData }));
            setIsEditing(false);
            setShowConfirm(false);
        } catch (e) {
            console.error('Failed to save alignments', e);
            alert('Failed to save alignments');
        } finally {
            setIsSaving(false);
        }
    };

    if (cpaLoading) return <OutcomeAlignmentSkeleton showAction={!isReadOnly} />;
    if (cpaError) return <div className={stylesB.errorContainer}>Error: {cpaError}</div>;

    const renderCell = (co, coIndex, poIndex) => {
        const value = isEditing ? editData[coIndex].poMappings[poIndex] : (co.poMappings && co.poMappings[poIndex] ? co.poMappings[poIndex] : '');
        
        if (isEditing) {
            return (
                <select 
                    value={value} 
                    onChange={(e) => handleMappingChange(coIndex, poIndex, e.target.value)}
                    className="matrix-edit-select"
                >
                    <option value=""></option>
                    <option value="I">I</option>
                    <option value="E">E</option>
                    <option value="D">D</option>
                </select>
            );
        }
        return value;
    };

    return (
        <React.Fragment>
            <div className={stylesB['cpa-container']} style={{ padding: '0' }}>
                
                <div className="matrix-flex-header" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", width: "100%", marginBottom: "15px" }}>
                    <div className={stylesB.legend} style={{ margin: 0, padding: 0, background: 'transparent' }}>
                        <span className={stylesB.legendTitle}>Legend:</span>
                        <div className={stylesB.legendItems}>
                            <span><strong>I</strong>  Introductory</span>
                            <span><strong>E</strong>  Enabling</span>
                            <span><strong>D</strong>  Demonstrative</span>
                        </div>
                    </div>
                    
                    {!isReadOnly && (
                    <div className={editStyles.sectionEditActions}>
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
                            title={isEditing ? (alignmentValidationMessage || (!hasChanges ? 'No changes to save' : 'Save CO–PO alignments')) : 'Edit CO–PO alignments'}
                        >
                            {isEditing ? (
                                <>
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>
                                    Save Alignments
                                </>
                            ) : (
                                <>
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                    Edit Alignments
                                </>
                            )}
                        </button>
                    </div>
                )}
                </div>

                {isEditing && !isAlignmentValid && (
                    <div className={editStyles.validationBanner} role="alert">
                        <span>{alignmentValidationMessage}</span>
                    </div>
                )}

                <div style={{ border: "none", overflowX: "auto", width: "100%", paddingBottom: "15px" }} className={stylesB.tableScrollWrapper}>
                    <table className={stylesB.alignmentTable}>
                        <thead>
                        <tr>
                            <th className={stylesB.firstColHeader}>
                                After completion of the course, the student should be able to:
                            </th>
                            {cpaData.programOutcomes && cpaData.programOutcomes.length > 0
                                ? cpaData.programOutcomes.map(po => <th key={po.key} className={stylesB.poHeader}>{po.key}</th>)
                                : ['PO1', 'PO2', 'PO3', 'PO4', 'PO5', 'PO6', 'PO7', 'PO8', 'PO9'].map(po => <th key={po} className={stylesB.poHeader}>{po}</th>)
                            }
                        </tr>
                        </thead>

                        <tbody>
                        {cpaData.courseOutcomes && cpaData.courseOutcomes.length > 0 ? (
                            cpaData.courseOutcomes.map((co, coIndex) => (
                                <tr key={co.id} className={isEditing && emptyCoNumbers.includes(coIndex + 1) ? editStyles.rowInvalid : ''}>
                                    <td className={stylesB.descCell}>
                                        {stripOutcomeBrackets(co.description)}
                                    </td>
                                    {(cpaData.programOutcomes.length > 0 ? cpaData.programOutcomes : Array(9).fill({key: 'PO?'})).map((po, poIndex) => (
                                        <td key={poIndex} className={stylesB.mappingCell} data-label={po.key}>
                                            {renderCell(co, coIndex, poIndex)}
                                        </td>
                                    ))}
                                </tr>
                            ))
                        ) : (
                            <tr>
                                <td colSpan={(cpaData.programOutcomes.length || 9) + 1}>
                                    <div style={{ textAlign: 'center', padding: '30px' }}>
                                        <Inbox size={40} strokeWidth={1} style={{ display: 'block', margin: '0 auto 10px' }} />
                                        <span>No course outcomes / alignments found for this course.</span>
                                    </div>
                                </td>
                            </tr>
                        )}
                        </tbody>
                    </table>
                </div>
            </div>

            {showConfirm && createPortal(
                <div className="matrix-modal-overlay">
                    <div className="matrix-modal-content">
                        <div className="matrix-modal-title">Confirm Changes</div>
                        <div className="matrix-modal-text">
                            <strong>Caution:</strong> Outcome alignments originate from the official curriculum map and should generally be maintained securely. Modifying these matrix allocations will globally reconfigure outcome chaining.
                            <br/><br/>
                            Are you certain you want to commit these alignments?
                        </div>
                        <div className="matrix-modal-actions">
                            <button className="matrix-btn-cancel" onClick={() => setShowConfirm(false)} disabled={isSaving}>Cancel</button>
                            <button className="matrix-btn-confirm" onClick={handleSaveConfirm} disabled={isSaving}>
                                {isSaving ? 'Saving...' : 'Yes, Save Alignment'}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </React.Fragment>
    );
};

export default OutcomeAlignment;