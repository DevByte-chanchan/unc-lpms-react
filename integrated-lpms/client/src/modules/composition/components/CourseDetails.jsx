import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { fetchJson as defaultFetchJson } from '../utils/api';
import editStyles from '../styles/SectionEditActions.module.sass';
import { CourseDetailsSkeleton } from './LoadingSkeleton.jsx';

const MIN_DESCRIPTION_CHARS = 50;

const CourseDetails = ({ offeringID, revisionNum, stylesB, fetchJson = defaultFetchJson, isReadOnly = false }) => {
    const [courseDetailsData, setCourseDetailsData] = useState({
        code: '', name: '', description: '', credits: '', contact: '',
        prerequisites: '', class: '', cmo: '', revision: 0, year: '', sem: ''
    });
    const [editData, setEditData] = useState({ description: '' });
    const [isEditing, setIsEditing] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    
    const [courseDetailsLoading, setCourseDetailsLoading] = useState(Boolean(offeringID && revisionNum));
    const [courseDetailsError, setCourseDetailsError] = useState(null);

    const apiFetch = fetchJson || defaultFetchJson;

    useEffect(() => {
        if (!offeringID || !revisionNum) return;
        let mounted = true;

        async function fetchCourseDetails() {
            setCourseDetailsLoading(true);
            setCourseDetailsError(null);
            try {
                const data = await apiFetch(`/api/course-details/${offeringID}/${revisionNum}`);
                if (!mounted) return;
                setCourseDetailsData({
                    code: data.code ?? '',
                    name: data.name ?? '',
                    description: data.description ?? '',
                    credits: data.credits ?? '',
                    contact: data.contact ?? '',
                    prerequisites: data.prerequisites ?? '',
                    class: data.class ?? '',
                    cmo: data.cmo ?? '',
                    revision: data.revision ?? 0,
                    year: data.year ?? '',
                    sem: data.sem ?? ''
                });
            } catch (err) {
                console.error(err);
                if (!mounted) return;
                setCourseDetailsError(err.message);
            } finally {
                if (mounted) setCourseDetailsLoading(false);
            }
        }

        fetchCourseDetails();
        return () => { mounted = false; };
    }, [offeringID, revisionNum, apiFetch]);

    const trimmedDescription = String(editData.description ?? '').trim();
    const descCharCount = trimmedDescription.length;
    const isDescriptionValid = descCharCount >= MIN_DESCRIPTION_CHARS;
    const hasChanges = (editData.description ?? '') !== (courseDetailsData.description ?? '');
    const canSave = hasChanges && isDescriptionValid;

    const saveDisabledTitle = !isDescriptionValid
        ? `Course description must be at least ${MIN_DESCRIPTION_CHARS} characters (${descCharCount}/${MIN_DESCRIPTION_CHARS}).`
        : (!hasChanges ? 'No changes to save' : 'Save course description');

    const handleEditToggle = () => {
        if (isEditing) {
            if (!canSave) return;
            setShowConfirm(true);
        } else {
            setEditData({ description: courseDetailsData.description || '' });
            setIsEditing(true);
        }
    };

    const handleDescriptionChange = (e) => {
        setEditData({ description: e.target.value });
    };

    const handleSaveConfirm = async () => {
        setIsSaving(true);
        try {
            await apiFetch(`/api/course-details/${offeringID}/${revisionNum}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ description: editData.description })
            });
            setCourseDetailsData(prev => ({
                ...prev,
                description: editData.description
            }));
            setIsEditing(false);
            setShowConfirm(false);
        } catch (e) {
            console.error('Failed to save course description', e);
            alert(`Failed to save course description: ${e.message}`);
        } finally {
            setIsSaving(false);
        }
    };

    if (courseDetailsLoading) return <CourseDetailsSkeleton showAction={!isReadOnly} />;
    if (courseDetailsError) return <div className={stylesB.errorContainer}>Error: {courseDetailsError}</div>;

    // In edit mode, all course detail rows remain static text
    const renderCell = (field, isBold = false) => {
        const val = courseDetailsData[field] ?? '';
        return isBold ? <strong>{val}</strong> : val;
    };

    // Only Course Description turns into an editable textarea field
    const renderTextArea = () => {
        if (isEditing) {
            return (
                <div className="matrix-edit-desc-wrapper">
                    <textarea
                        className={`matrix-edit-textarea ${!isDescriptionValid ? editStyles.inputInvalid : ''}`}
                        value={editData.description ?? ''}
                        onChange={handleDescriptionChange}
                        placeholder={`Enter course description (at least ${MIN_DESCRIPTION_CHARS} characters)...`}
                    />
                    <div className={`${editStyles.fieldCounter} ${!isDescriptionValid ? editStyles.fieldCounterError : ''}`}>
                        <span>
                            {!isDescriptionValid
                                ? `Minimum ${MIN_DESCRIPTION_CHARS} characters required (${MIN_DESCRIPTION_CHARS - descCharCount} more needed)`
                                : `Minimum ${MIN_DESCRIPTION_CHARS} characters met`}
                        </span>
                        <span>{descCharCount} / {MIN_DESCRIPTION_CHARS} min</span>
                    </div>
                </div>
            );
        }
        return courseDetailsData.description || '';
    };

    return (
        <div style={{ width: '100%' }}>
            {!isReadOnly && (
                <div className={`matrix-btns-container ${editStyles.sectionEditActions}`}>
                    {isEditing && (
                        <button 
                            type="button"
                            className={editStyles.cancelEditBtn} 
                            onClick={() => { setIsEditing(false); setShowConfirm(false); }}
                        >
                            Cancel
                        </button>
                    )}
                    <button 
                        type="button"
                        className={isEditing ? editStyles.saveEditBtn : editStyles.editSectionBtn} 
                        onClick={handleEditToggle}
                        disabled={isEditing && !canSave}
                        title={isEditing ? saveDisabledTitle : 'Edit course description'}
                    >
                        {isEditing ? (
                            <>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>
                                Save Description
                            </>
                        ) : (
                            <>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                Edit Description
                            </>
                        )}
                    </button>
                </div>
            )}

            <div className={stylesB.courseDetailsContainer} style={{ overflowX: "auto", paddingBottom: "15px", width: "100%" }}>
                <table className={stylesB.documentTable} style={{ width: '100%', tableLayout: 'fixed' }}>
                    <tbody>
                    <tr>
                        <th className={stylesB.labelCell} style={{ width: '25%' }}>Course No.</th>
                        <td className={stylesB.valueCell} style={{ width: '30%' }}>{renderCell('code')}</td>
                        <th className={stylesB.descHeader} style={{ width: '45%' }}>Course Description</th>
                    </tr>

                    <tr>
                        <th className={stylesB.labelCell}>Course Title</th>
                        <td className={stylesB.valueCell}>{renderCell('name', true)}</td>
                        <td rowSpan="9" className={`${stylesB.descCell} matrix-desc-cell`}>
                            {renderTextArea()}
                        </td>
                    </tr>

                    <tr>
                        <th className={stylesB.labelCell}>Credit</th>
                        <td className={stylesB.valueCell}>{renderCell('credits')}</td>
                    </tr>

                    <tr>
                        <th className={stylesB.labelCell}>Contact Hours/Week</th>
                        <td className={stylesB.valueCell}>{renderCell('contact')}</td>
                    </tr>

                    <tr>
                        <th className={stylesB.labelCell}>Pre-requisites</th>
                        <td className={stylesB.valueCell}>{renderCell('prerequisites')}</td>
                    </tr>

                    <tr>
                        <th className={stylesB.labelCell}>Classification/Field</th>
                        <td className={stylesB.valueCell}>{renderCell('class')}</td>
                    </tr>

                    <tr>
                        <th className={stylesB.labelCell}>CMO</th>
                        <td className={stylesB.valueCell}>{renderCell('cmo')}</td>
                    </tr>

                    <tr>
                        <th className={stylesB.labelCell}>Syllabus Revision No.</th>
                        <td className={stylesB.valueCell}>{renderCell('revision')}</td>
                    </tr>

                    <tr>
                        <th className={stylesB.labelCell}>Year Level</th>
                        <td className={stylesB.valueCell}>{renderCell('year')}</td>
                    </tr>

                    <tr>
                        <th className={stylesB.labelCell}>Term</th>
                        <td className={stylesB.valueCell}>{renderCell('sem')}</td>
                    </tr>
                    </tbody>
                </table>
            </div>

            {showConfirm && createPortal(
                <div className="matrix-modal-overlay">
                    <div className="matrix-modal-content">
                        <div className="matrix-modal-title">Confirm Changes</div>
                        <div className="matrix-modal-text">
                            Are you sure you want to update the course description for this syllabus? Once saved, this change will be recorded in the database.
                        </div>
                        <div className="matrix-modal-actions">
                            <button className="matrix-btn-cancel" onClick={() => setShowConfirm(false)} disabled={isSaving}>Cancel</button>
                            <button className="matrix-btn-confirm" onClick={handleSaveConfirm} disabled={isSaving}>
                                {isSaving ? 'Saving...' : 'Yes, Save Description'}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

export default CourseDetails;
