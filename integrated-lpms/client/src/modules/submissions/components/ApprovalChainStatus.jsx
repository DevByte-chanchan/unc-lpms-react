import React from 'react'
import { Check, Clock, RotateCcw, Eye } from 'lucide-react'
import { consolidatedStatus, verifySignature, canAcceptOnStage } from '../utils/reviewGate.js'
import styles from '../styles/ApprovalChainStatus.module.sass'
import { Bone } from './LoadingSkeleton.jsx'

/**
 * "consolidated status po sya" [53:22] — one strip showing every stage of the
 * chain, who has approved, who has not, and the Dean's date approved. It reads
 * the stored workflow through `consolidatedStatus`; it decides nothing itself,
 * so the approval screen and the status tracker cannot disagree.
 *
 * Styling lives in `ApprovalChainStatus.module.sass` and comes from the shared
 * tokens in `styles/tokens.css`. It used to be inline values at their own type
 * scale, which is why it looked like a different app from the screen around it.
 *
 * Props:
 * - workflow: the plan's workflow, derived from its server log (workflowFromLogs)
 * - compact:  drops the card chrome, for use inside a row that already has some
 * - activeRole:  the signed-in role key (e.g. 'program-head'). When set, that
 *   caller's chip becomes a live control — clickable when the workflow has
 *   reached them — instead of a status-only badge.
 * - onActivate: (roleKey) => void. Called when the active role's chip is
 *   clicked and that role can act; the page wires it to its approve action.
 */
const iconFor = (step) => {
    if (step.readOnly) return <Eye size={14} />
    if (step.status === 'approved') return <Check size={14} strokeWidth={2} />
    if (step.status === 'returned') return <RotateCcw size={14} />
    return <Clock size={14} />
}

const shortDate = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

// role keys arrive in several casings (program-head / PROGRAM_HEAD / dean / DEAN)
const normalizeKey = (k) => String(k || '').toLowerCase().replace(/[^a-z]/g, '')

// - signoffs: the Industry Consultant's sign-offs ([{ name, signedAt }]); a signed consultant chip turns green.
const ApprovalChainStatus = ({ workflow, compact = false, activeRole = null, onActivate = null, signoffs = [] }) => {
    const status = consolidatedStatus(workflow || {})

    // A returned plan is waiting for its instructor, not for the approvers, and an unsubmitted one is not in review
    // yet: the line says who the plan is really with.
    const returnedBy = status.steps.filter(step => step.status === 'returned' && !step.readOnly).map(step => step.label)
    const summary = status.isFullyApproved
        ? `Approved${status.dateApproved ? ` on ${shortDate(status.dateApproved)}` : ''}`
        : status.stage === 'with_program_head'
            ? 'Returned by the Dean — with the Program Head'
        : status.stage === 'returned'
            ? `Returned${returnedBy.length ? ` by ${returnedBy.join(', ')}` : ''} — with the instructor`
            : status.stage === 'draft'
                ? 'Not submitted yet'
                : `${status.approvedCount}/${status.approvedCount + status.pendingCount} approved — with ${status.waitingNow.join(' and ')}`

    return (
        <div className={`${styles.strip} ${compact ? styles.compact : ''}`}>
            {status.steps.map(step => {
                const signed = step.signature && verifySignature(step.signature)
                // The consultant never approves; their sign-off (Suggest & Sign) is what the chip shows.
                const signoff = step.role === 'industry-consultant' ? signoffs[0] : null
                const mine = !!activeRole && normalizeKey(step.role) === normalizeKey(activeRole)
                // The chip is a live control only when it is the caller's stage
                // AND the workflow has actually reached them. Others stay badges.
                const actionable = mine && !step.readOnly && !!onActivate &&
                    step.status !== 'approved' && canAcceptOnStage(activeRole, workflow || {})

                const title = [
                    signoff ? `Signed as reviewed by ${signoff.name}` : step.readOnly ? 'Read-only access to approved plans' : `${step.label}: ${step.status}`,
                    actionable ? 'Click to approve this stage' : '',
                    signoff ? shortDate(signoff.signedAt) : step.completedAt ? shortDate(step.completedAt) : '',
                    signed ? `Signed by ${step.signature.name} (${step.signature.signatureId})` : ''
                ].filter(Boolean).join(' · ')

                const className = [
                    styles.step,
                    signoff ? styles.approved : (styles[step.status] || styles.pending),
                    actionable ? styles.actionable : ''
                ].filter(Boolean).join(' ')

                // One icon and the label: a sign-off reads like any approval (a check); who signed is in the tooltip.
                const body = (
                    <>
                        {signoff ? <Check size={14} /> : iconFor(step)}
                        {step.label}
                        {signoff && <span className={styles.date}>· {shortDate(signoff.signedAt)}</span>}
                        {step.final && step.completedAt && <span className={styles.date}>· {shortDate(step.completedAt)}</span>}
                    </>
                )

                // A clickable chip is a real <button>; a status-only chip is not,
                // so a keyboard user is never sent to something inert.
                return actionable ? (
                    <button key={step.role} type="button" className={className} title={title} onClick={() => onActivate(activeRole)}>
                        {body}
                    </button>
                ) : (
                    <span key={step.role} className={className} title={title}>
                        {body}
                    </span>
                )
            })}

            <span className={styles.summary} title={summary}>{summary}</span>
            {/* Who submitted it and when (panel feedback: approvers need the submitter's name). */}
            {workflow?.submittedBy && status.stage !== 'draft' && (
                <span className={styles.summary}>
                    Submitted by {workflow.submittedBy}{workflow.submittedAt ? ` · ${shortDate(workflow.submittedAt)}` : ''}
                </span>
            )}
            {/* A late submission is marked Overdue (it was still accepted). */}
            {(workflow?.late || workflow?.lateReason) && (
                <span className={styles.summary} style={{ whiteSpace: 'normal', color: 'var(--danger)' }}>
                    <strong>Overdue</strong> · submitted {workflow.late || workflow.lateReason}
                </span>
            )}
        </div>
    )
}

// The strip while the workflow log loads: the approver chips (pill bones at the chips' height) and the summary line,
// so the band keeps its height and nothing jumps when the real chips arrive. The page says what is loading.
export const ApprovalChainSkeleton = ({ steps = 4, compact = false }) => (
    <div className={`${styles.strip} ${compact ? styles.compact : ''}`} aria-hidden="true">
        {Array.from({ length: steps }, (_, i) => (
            <Bone key={i} w={[150, 128, 92, 140][i % 4]} h="var(--control-h-sm)" style={{ borderRadius: 999 }} />
        ))}
        <Bone w={210} h={12} />
    </div>
)

export default ApprovalChainStatus
