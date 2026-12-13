import React, { useEffect, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { fetchJson } from '../utils/api.js'

// The Industry Consultant's comments on the earlier versions of this plan. The consultant is not part of the
// approval; their comments are kept as the basis for the next version, so the person working on it sees
// them here. Shows nothing for a first version, or when there are no such comments.
// onLoadingChange(loading): tells the page while the notes are being fetched (the review page shows them with the plan).
const EarlierConsultantNotes = ({ pcId, onLoadingChange }) => {
  const [versions, setVersions] = useState([])
  const [loading, setLoading] = useState(Boolean(pcId))
  useEffect(() => { onLoadingChange?.(loading) }, [loading, onLoadingChange])

  useEffect(() => {
    if (!pcId) { setLoading(false); return undefined }
    let on = true
    setLoading(true)
    setVersions([]) // another plan: not the last plan's notes while this one loads
    fetchJson(`/api/comments/earlier-consultant/${pcId}`)
      .then(body => { if (on) setVersions(Array.isArray(body?.versions) ? body.versions : []) })
      .catch(() => { if (on) setVersions([]) })
      .finally(() => { if (on) setLoading(false) })
    return () => { on = false }
  }, [pcId])

  if (versions.length === 0) return null
  const total = versions.reduce((sum, version) => sum + version.comments.length, 0)
  return (
    <details className="info-line">
      <summary>
        <MessageSquare size={16} color="var(--ink-muted)" aria-hidden="true" />
        Earlier consultant suggestions · {total}
      </summary>
      {/* The caveat lives inside: the closed line is just the title and count, like Version history beside it. */}
      <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--ink-muted)' }}>For reference only; not part of the approval.</p>
      {versions.map(version => (
        <div key={version.offeringId} style={{ marginTop: 10 }}>
          <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>{version.schoolYear} · {version.semester} semester · revision {version.revision || 'in progress'}</div>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            {version.comments.map(comment => <li key={comment.id}>{comment.message}</li>)}
          </ul>
        </div>
      ))}
    </details>
  )
}

export default EarlierConsultantNotes
