import { useMemo, useState } from 'react'
import { usePeriod, rankPeriod, termName, isEarlyNextPeriod, nextTermSpec, sameTermIdentity, isFinalExamEnded } from '../../../shared/period.jsx'
import TermPicker, { TermStatus } from '../../../shared/TermPicker.jsx'
import { Bone, ShimmerProgressBar } from './LoadingSkeleton.jsx'

// The term beside the Program Documents pickers (Program Head): the TOS-style term pill
// (shared/TermPicker.jsx), like every Course Assignment page. It sets the app-wide Current Term
// (shared/period.jsx), as the header selector does. The current term first, then the others,
// newest first; and, when the OVPAA hasn't created it yet, the next term: locked until the
// current term's final exam has passed, then opened on first pick (POST /academic-periods/open-next,
// the one early-opened period; DevByte-chanchan, a9e4cf8).
const TermSelect = () => {
  const { periods, currentPeriod, activeTerm, setCurrentPeriodId, openNextTerm, periodsLoaded } = usePeriod()
  const [opening, setOpening] = useState(false)
  const ordered = useMemo(() => {
    const list = Array.isArray(periods) ? periods : []
    const rest = list.filter(p => !activeTerm || p.id !== activeTerm.id).sort((a, b) => rankPeriod(b) - rankPeriod(a))
    return activeTerm ? [activeTerm, ...rest] : rest
  }, [periods, activeTerm])
  // Terms not answered yet: a placeholder the size of the pill (nothing at all is right only once there are no terms).
  if (!ordered.length && !periodsLoaded) {
    return (
      <span role="status" aria-live="polite" aria-label="Loading the terms" style={{ display: 'inline-flex' }}>
        <Bone w={236} h={38} style={{ borderRadius: 8 }} />
      </span>
    )
  }
  if (!ordered.length) return null
  const selected = currentPeriod || activeTerm
  const status = (p) => {
    if (activeTerm && p.id === activeTerm.id) return 'Current'
    if (p.status === 'Planned') return 'Upcoming · not yet set by OVPAA'
    if (p.status === 'Upcoming' || isEarlyNextPeriod(p, activeTerm)) return 'Upcoming'
    return 'Past'
  }
  // The term after the current one, when no row exists for it yet.
  const nextSpec = activeTerm ? nextTermSpec(activeTerm) : null
  const nextMissing = nextSpec && !ordered.some(p => sameTermIdentity(p, nextSpec))
  const options = ordered.map(p => ({
    key: p.id,
    label: termName(p),
    selected: Boolean(selected && p.id === selected.id),
    title: status(p) === 'Past' ? 'Past term — view only' : `${status(p)} term`,
    right: <TermStatus>{status(p)}</TermStatus>,
    onSelect: () => setCurrentPeriodId(p.id),
  }))
  if (nextMissing) {
    const unlocked = isFinalExamEnded(activeTerm)
    options.unshift({
      key: 'next',
      label: termName(nextSpec),
      disabled: opening || !unlocked,
      title: unlocked ? "Open for early setup — OVPAA hasn't set calendar dates yet" : "Unlocks after the current term's Final Exam",
      right: <TermStatus>{opening
        ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><ShimmerProgressBar inline width={28} label="Opening the next term" />Opening…</span>
        : (unlocked ? 'Upcoming · not yet set by OVPAA' : 'Locked')}</TermStatus>,
      onSelect: async () => {
        setOpening(true)
        try { await openNextTerm() } finally { setOpening(false) }
      },
    })
  }
  return (
    <>
      <TermPicker
        size="lg"
        label={selected ? termName(selected) : 'Select term'}
        ariaLabel="Term"
        listLabel="Terms"
        options={options}
      />
      {selected && selected.status === 'Planned' && (
        <span role="status" title="Upcoming term, not yet set by the OVPAA. What you prepare here applies when the OVPAA opens this term."
          style={{ display: 'inline-flex', alignItems: 'center', color: '#1D4ED8', background: '#DBEAFE', border: '1px solid #BFDBFE', borderRadius: 9999, padding: '2px 10px', fontSize: 12, fontWeight: 500 }}>
          Upcoming · not yet set by OVPAA
        </span>
      )}
    </>
  )
}

export default TermSelect
