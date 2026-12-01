import { useMemo } from 'react'
import Select from './Select.jsx'
import { usePeriod, rankPeriod, termName } from '../../../shared/period.jsx'

// The term as a pill beside the Program Documents pickers ("Term: 1st Semester 2026–2027"), the same look as the
// Program: and Course: pills. It sets the app-wide Current Term (shared/period.jsx), as the header selector does.
const TermSelect = () => {
  const { periods, currentPeriod, activeTerm, setCurrentPeriodId } = usePeriod()
  const ordered = useMemo(() => {
    const list = Array.isArray(periods) ? periods : []
    const rest = list.filter(p => !activeTerm || p.id !== activeTerm.id).sort((a, b) => rankPeriod(b) - rankPeriod(a))
    return activeTerm ? [activeTerm, ...rest] : rest
  }, [periods, activeTerm])
  if (!ordered.length) return null
  return (
    <Select variant="pill" prefix="Term:" aria-label="Term" value={String((currentPeriod || activeTerm)?.id ?? '')}
      onChange={e => setCurrentPeriodId(Number(e.target.value))}>
      {ordered.map(p => <option key={p.id} value={String(p.id)}>{termName(p)}{activeTerm && p.id === activeTerm.id ? ' (current)' : ''}</option>)}
    </Select>
  )
}

export default TermSelect
