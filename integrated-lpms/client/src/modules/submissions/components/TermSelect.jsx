import { useMemo } from 'react'
import { usePeriod, rankPeriod, termName, isEarlyNextPeriod } from '../../../shared/period.jsx'
import TermPicker, { TermStatus } from '../../../shared/TermPicker.jsx'

// The term beside the Program Documents pickers (Program Head): the TOS-style term pill
// (shared/TermPicker.jsx), like every Course Assignment page. It sets the app-wide Current Term
// (shared/period.jsx), as the header selector does. Same list as before: the current term first,
// then the others, newest first.
const TermSelect = () => {
  const { periods, currentPeriod, activeTerm, setCurrentPeriodId } = usePeriod()
  const ordered = useMemo(() => {
    const list = Array.isArray(periods) ? periods : []
    const rest = list.filter(p => !activeTerm || p.id !== activeTerm.id).sort((a, b) => rankPeriod(b) - rankPeriod(a))
    return activeTerm ? [activeTerm, ...rest] : rest
  }, [periods, activeTerm])
  if (!ordered.length) return null
  const selected = currentPeriod || activeTerm
  const status = (p) => {
    if (activeTerm && p.id === activeTerm.id) return 'Current'
    if (p.status === 'Upcoming' || isEarlyNextPeriod(p, activeTerm)) return 'Upcoming'
    return 'Past'
  }
  return (
    <TermPicker
      size="lg"
      label={selected ? termName(selected) : 'Select term'}
      ariaLabel="Term"
      listLabel="Terms"
      options={ordered.map(p => ({
        key: p.id,
        label: termName(p),
        selected: Boolean(selected && p.id === selected.id),
        title: status(p) === 'Past' ? 'Past term — view only' : `${status(p)} term`,
        right: <TermStatus>{status(p)}</TermStatus>,
        onSelect: () => setCurrentPeriodId(p.id),
      }))}
    />
  )
}

export default TermSelect
