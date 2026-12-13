import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search, Check } from 'lucide-react'
import styles from '../styles/CoursePicker.module.sass'
import { Bone } from './LoadingSkeleton.jsx'

// The course picker of the Program Documents tabs: a button with the chosen course, and a panel with a search
// box (code, title, school year), status filters when `status` is given, and the list. Arrow keys move, Enter
// picks, Escape closes. Replaces a long native dropdown that had to be scrolled through.
//   options  [{ id, code, name, label }] (utils/offeringLabels.js courseOptions)
//   status   optional { [id]: { complete, missing } }: adds the All / Complete / Incomplete filter and a badge
const FILTERS = [['all', 'All'], ['complete', 'Uploaded'], ['incomplete', 'Not uploaded']]

const termOf = (o) => o.label.split(' · ').slice(1).join(' · ')

const CoursePicker = ({ options = [], value, onChange, status = null, loading = false }) => {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [active, setActive] = useState(0)
  const rootRef = useRef(null)
  const searchRef = useRef(null)
  const current = options.find(o => o.id === value)

  const stateOf = (o) => (!status ? null : status[o.id] ? (status[o.id].complete ? 'complete' : 'incomplete') : null)
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return options.filter(o => (filter === 'all' || stateOf(o) === filter)
      && words.every(w => `${o.label} ${o.name}`.toLowerCase().includes(w)))
  }, [options, query, filter, status]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = (key) => options.filter(o => key === 'all' || stateOf(o) === key).length

  useEffect(() => { setActive(0) }, [query, filter])
  useEffect(() => {
    if (!open) return undefined
    searchRef.current?.focus()
    const away = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false) }
    // the page scrolling under the panel (it would slide over the sticky header) or the side menu opening over the
    // page closes it; scrolling the course list itself does not
    const onScroll = (e) => { if (!(e.target instanceof Node && rootRef.current?.contains(e.target))) setOpen(false) }
    const onOver = (e) => { if (e.target.closest?.('nav[aria-label="Main navigation"]')) setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('pointerover', onOver)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('scroll', onScroll, true); document.removeEventListener('pointerover', onOver) }
  }, [open])

  const pick = (o) => { if (!o) return; onChange(o.id); setOpen(false); setQuery('') }
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(shown.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); pick(shown[active]) }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
  }

  return (
    <div ref={rootRef} className={styles.root}>
      <button type="button" className={styles.trigger} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(o => !o)} disabled={loading && !options.length}>
        <span className={styles.prefix}>Course:</span>
        {current ? (
          <span className={styles.value}><strong>{current.code}</strong> {current.name}<span className={styles.term}>{termOf(current)}</span></span>
        ) : loading
          ? <span className={styles.value} role="status"><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0, 0, 0, 0)' }}>Loading the courses…</span><Bone w={180} h={13} style={{ display: 'inline-block', verticalAlign: 'middle' }} /></span>
          : <span className={styles.value}>Select…</span>}
        <ChevronDown size={16} aria-hidden="true" className={styles.chevron} />
      </button>

      {open && (
        <div className={styles.panel} onKeyDown={onKey}>
          <label className={styles.search}>
            <Search size={15} aria-hidden="true" />
            <input ref={searchRef} value={query} onChange={e => setQuery(e.target.value)} placeholder="Search code, title or year" aria-label="Search courses" />
          </label>
          {status && (
            <div className={styles.filters} role="group" aria-label="Show">
              {FILTERS.map(([key, label]) => (
                <button key={key} type="button" aria-pressed={filter === key} className={`${styles.filter} ${filter === key ? styles.filterOn : ''}`} onClick={() => setFilter(key)}>
                  {label} <span className={styles.count}>{count(key)}</span>
                </button>
              ))}
            </div>
          )}
          <ul role="listbox" aria-label="Courses" className={styles.list}>
            {shown.map((o, i) => {
              const state = stateOf(o)
              return (
                <li key={o.id} role="option" aria-selected={o.id === value}
                  className={`${styles.option} ${i === active ? styles.optionActive : ''}`}
                  onMouseEnter={() => setActive(i)} onMouseDown={e => { e.preventDefault(); pick(o) }}>
                  <span className={styles.optionMain}>
                    <span><strong>{o.code}</strong> {o.name}</span>
                    <span className={styles.term}>{termOf(o)}</span>
                  </span>
                  {state && <span className={`${styles.badge} ${state === 'complete' ? styles.badgeOk : styles.badgeWarn}`}>{state === 'complete' ? 'Uploaded' : status[o.id].source === 'none' ? 'Not uploaded' : `${status[o.id].missing} missing`}</span>}
                  {o.id === value && <Check size={15} aria-hidden="true" className={styles.check} />}
                </li>
              )
            })}
            {!shown.length && <li className={styles.empty}>No course matches.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

export default CoursePicker
