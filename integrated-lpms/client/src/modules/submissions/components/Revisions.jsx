import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useParams } from "react-router-dom";
import Select from "./Select.jsx";
import { fetchJson } from "../utils/api";
import styles from "../styles/Revisions.module.sass";
import stylesB from "../styles/SyllabusPreview.module.sass";
import { RevisionsModalShell, RevisionAccordion, RevisionTimeline, PaneNote } from "../../../shared/revisions/RevisionsModal.jsx";

import { Bone, Loading } from "./LoadingSkeleton.jsx";
import CourseDetails from "./CourseDetails";

// The revision log while it loads: closed revision rows (title and term, then the status pill).
const RevisionLogSkeleton = () => (
    <Loading label="Loading the revision history…">
        <div style={{ display: "grid", gap: 10 }} aria-hidden="true">
            {[0, 1, 2].map((i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px", border: "1px solid var(--line)", borderRadius: 10, background: "#fff" }}>
                    <span style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}><Bone w={96} h={13} /><Bone w={150} h={11} /></span>
                    <Bone w={78} h={22} style={{ borderRadius: 999 }} />
                </div>
            ))}
        </div>
    </Loading>
);
import OutcomeAlignment from "./OutcomeAlignment";
import CourseCoverage from "./CourseCoverage";
import ReferenceSummary from "./ReferenceSummary";
import CriteriaForGrading from "./CriteriaForGrading";

// Workflow event type → colour of its timeline dot and badge (Option 4 palette).
const EVENT_KIND = {
    ASSIGNED: "assigned",
    SUBMITTED: "submitted",
    RETURNED: "returned",
    ACCEPTED: "endorsed",
    APPROVED: "approved",
    SUGGEST: "suggestion",
};

const Revisions = ({ isOpen = true, onClose, pcId: propPcId, revNum: propRevNum }) => {
    const { status, revNum: paramRevNum, pcId: paramPcId } = useParams();

    const currentPcId = propPcId || paramPcId;
    const initialRevNum = Number(propRevNum || paramRevNum || 2);

    const [selectedRevNum, setSelectedRevNum] = useState(initialRevNum);
    const [activePcId, setActivePcId] = useState(Number(currentPcId));
    const [expandedAccordion, setExpandedAccordion] = useState(Number(currentPcId));
    const [selectedSection, setSelectedSection] = useState("Course Details");

    const [revisionsData, setRevisionsData] = useState([]);
    const [loading, setLoading] = useState(true);
    // The list could not be loaded: say so, not "No revision history available".
    const [loadError, setLoadError] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e) => {
            if (e.key === "Escape") onClose?.();
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [isOpen, onClose]);

    useEffect(() => {
        if (!isOpen || !currentPcId) return;
        const loadRevisions = async () => {
            try {
                setLoading(true);
                setLoadError(false);
                const data = await fetchJson(`/api/revisions/${currentPcId}`);
                const revs = Array.isArray(data?.revisions) ? data.revisions : [];
                setRevisionsData(revs);
                if (revs.length > 0) {
                    const currentMatch = revs.find((r) => Number(r.pcId) === Number(currentPcId)) || revs[0];
                    setExpandedAccordion(Number(currentMatch.pcId));
                    setActivePcId(Number(currentMatch.pcId));
                    setSelectedRevNum(Number(currentMatch.revNum));
                }
            } catch (err) {
                console.error("Failed to load live revisions:", err);
                setRevisionsData([]);
                setLoadError(true);
            } finally {
                setLoading(false);
            }
        };
        loadRevisions();
    }, [isOpen, currentPcId]);

    if (!isOpen) return null;

    const handleAccordionToggle = (revNum, pcId) => {
        const numericPcId = Number(pcId);
        setExpandedAccordion(expandedAccordion === numericPcId ? null : numericPcId);
        setSelectedRevNum(revNum);
        if (pcId) setActivePcId(numericPcId);
    };

    const formatDate = (dateString) => {
        if (!dateString) return "";
        const d = new Date(dateString);
        if (isNaN(d.getTime())) return "";
        return d.toLocaleDateString("en-US", {
            year: "numeric",
            month: "short",
            day: "numeric",
        });
    };

    // The revision shown in the left pane (for the pill beside the title).
    const activeRev = revisionsData.find((r) => Number(r.pcId) === Number(activePcId));
    const activeLabel = `Revision ${selectedRevNum}${activeRev?.termLabel ? ` · ${activeRev.termLabel}` : ""}`;

    const timelineItems = (rev) =>
        (rev.timeline || []).map((event, idx) => {
            const type = (event.type || "").toUpperCase();
            return {
                key: `event-${event.id ?? `${rev.pcId}-${idx}`}`,
                kind: EVENT_KIND[type] || "",
                actor: event.actorName || event.actor,
                role: event.actorRole,
                badge: event.actionLabel,
                desc: event.message,
                date: formatDate(event.date),
                comments: (event.comments || []).map((comment, ci) => ({
                    key: `comment-${comment.id ?? ci}`,
                    title: comment.targetName,
                    tag: comment.targetType,
                    text: comment.text,
                    suggestion: type === "SUGGEST",
                })),
            };
        });

    return createPortal(
        <RevisionsModalShell
            rootClassName="lpms-submissions-scope"
            title="Revisions Tracking"
            titleId="lpApprovalRevisionsTitle"
            activeLabel={loading ? null : activeLabel}
            onClose={onClose}
            logsTitle="Revision Logs"
            logsCount={loading || loadError ? null : revisionsData.length}
            sectionSelector={
                <Select
                    value={selectedSection}
                    onChange={(e) => setSelectedSection(e.target.value)}
                    aria-label="Revision section"
                    size="lg"
                    block
                >
                    <option value="Course Details">Course Details</option>
                    <option value="Course and Program Outcome Alignment">Course and Program Outcome Alignment</option>
                    <option value="Course Coverage">Course Coverage</option>
                    <option value="References Summary">References Summary</option>
                    <option value="Criteria for Grading">Criteria for Grading</option>
                </Select>
            }
            logs={
                loading ? (
                    <RevisionLogSkeleton />
                ) : loadError ? (
                    <PaneNote>The revision history could not be loaded. Close this window and open it again to retry.</PaneNote>
                ) : revisionsData.length === 0 ? (
                    <PaneNote>No revision history available.</PaneNote>
                ) : (
                    revisionsData.map((rev) => (
                        <RevisionAccordion
                            key={`rev-${rev.pcId}-${rev.revNum}`}
                            title={`Revision ${rev.revNum}`}
                            meta={rev.termLabel}
                            status={rev?.status || "UNKNOWN"}
                            expanded={expandedAccordion === Number(rev.pcId)}
                            onToggle={() => handleAccordionToggle(rev.revNum, rev.pcId)}
                        >
                            <RevisionTimeline items={timelineItems(rev)} />
                        </RevisionAccordion>
                    ))
                )
            }
        >
            {/* The plan content itself is unchanged. */}
            <div className={`${styles["dynamic-sections"]} ${stylesB.syllabusSkin}`}>
                {selectedSection === "Course Details" && (
                    <CourseDetails
                        isReadOnly={true}
                        offeringID={activePcId}
                        revisionNum={selectedRevNum}
                        stylesB={stylesB}
                        fetchJson={fetchJson}
                    />
                )}
                {selectedSection === "Course and Program Outcome Alignment" && (
                    <OutcomeAlignment
                        isReadOnly={true}
                        offeringID={activePcId}
                        revisionNum={selectedRevNum}
                        styles={styles}
                        stylesB={stylesB}
                        fetchJson={fetchJson}
                    />
                )}
                {selectedSection === "Course Coverage" && (
                    <CourseCoverage
                        offeringID={activePcId}
                        revisionNum={selectedRevNum}
                        status={status}
                        selectedSection={selectedSection}
                        styles={styles}
                        stylesB={stylesB}
                        fetchJson={fetchJson}
                        scrollMode="wrapper"
                    />
                )}
                {selectedSection === "References Summary" && (
                    <ReferenceSummary
                        offeringID={activePcId}
                        revisionNum={selectedRevNum}
                        status={status}
                        selectedSection={selectedSection}
                        styles={styles}
                        stylesB={stylesB}
                        fetchJson={fetchJson}
                    />
                )}
                {selectedSection === "Criteria for Grading" && (
                    <CriteriaForGrading
                        isReadOnly={true}
                        offeringID={activePcId}
                        revisionNum={selectedRevNum}
                        status={status}
                        styles={styles}
                        stylesB={stylesB}
                        fetchJson={fetchJson}
                    />
                )}
            </div>
        </RevisionsModalShell>,
        document.body
    );
};

export default Revisions;
