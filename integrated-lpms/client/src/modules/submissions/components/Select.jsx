import { Children, Fragment, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import styles from '../styles/Select.module.sass'

// A drop-down list in the app's look, in place of the browser's own <select> popup (which cannot be styled). It is a
// drop-in: it takes the same <option> children, `value`, `onChange` (called with { target: { value, name } }),
// `disabled`, `id`, `name` and `aria-label`. Extra props: `block` (fill the width) and `size` ('lg' is 40px tall).
// Keys: Up / Down / Home / End move, Enter or Space picks, Escape closes, a letter jumps to an option that starts with it.
// An empty prompt option (value "" with a blank or "Select …" label) is not listed: it is the hint on the closed box, and
// once something is picked the list starts with "Clear selection" instead. `clearable` adds that row without a prompt option.
const POPOVER_MAX = 288
const CLEAR_LABEL = 'Clear selection'
const isPrompt = (option) => option.value === '' && (option.label.trim() === '' || /^select\b/i.test(option.label.trim()))

const collect = (children, found = []) => {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return
    if (child.type === Fragment || child.type === 'optgroup') { collect(child.props.children, found); return }
    if (child.type !== 'option') return
    const text = Children.toArray(child.props.children).join('')
    found.push({ value: child.props.value !== undefined ? String(child.props.value) : text, label: text, disabled: Boolean(child.props.disabled) })
  })
  return found
}

// variant 'pill': the rounded, bordered picker of the Course Assignment module; `prefix` is a label inside it ("Year Level:").
const Select = ({ value, onChange, children, disabled = false, id, name, block = false, size = 'md', variant = '', title, placeholder = 'Select…', prefix = '', clearable = false, ...rest }) => {
  const all = collect(children)
  const prompt = all.find(isPrompt)
  const picked = String(value ?? '') !== ''
  const options = [
    ...((prompt || clearable) && picked ? [{ value: '', label: CLEAR_LABEL, disabled: false, clear: true }] : []),
    ...all.filter(option => !isPrompt(option))
  ]
  const hint = prompt?.label.trim() || placeholder
  const current = picked || !prompt ? options.find(option => !option.clear && option.value === String(value ?? '')) : undefined
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState({ left: 0, top: 0, width: 0, up: false })
  const trigger = useRef(null)
  const list = useRef(null)
  const typeahead = useRef({ text: '', at: 0 })
  const listId = useId()

  const show = () => {
    if (disabled) return
    const rect = trigger.current.getBoundingClientRect()
    const height = Math.min(POPOVER_MAX, options.length * 36 + 12)
    const up = rect.bottom + 6 + height > window.innerHeight && rect.top > height + 12
    setPos({ left: rect.left, top: up ? rect.top - 6 : rect.bottom + 6, width: rect.width, up })
    setActive(Math.max(0, options.findIndex(option => option.value === String(value ?? ''))))
    setOpen(true)
  }
  const close = useCallback(() => { setOpen(false); trigger.current?.focus() }, [])
  const pick = (option) => {
    if (option.disabled) return
    onChange?.({ target: { value: option.value, name }, currentTarget: { value: option.value, name } })
    close()
  }

  useEffect(() => {
    if (!open) return undefined
    const onPointer = (event) => {
      if (list.current?.contains(event.target) || trigger.current?.contains(event.target)) return
      setOpen(false)
    }
    // the page moving under the list closes it; the list scrolling itself does not
    const onMove = (event) => { if (event?.type === 'scroll' && list.current?.contains(event.target)) return; setOpen(false) }
    // the side menu (shared/shell NavRail) opening over the page closes it too, so the list never covers the menu
    const onOver = (event) => { if (event.target.closest?.('nav[aria-label="Main navigation"]')) setOpen(false) }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('pointerover', onOver)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => { document.removeEventListener('mousedown', onPointer); document.removeEventListener('pointerover', onOver); window.removeEventListener('resize', onMove); window.removeEventListener('scroll', onMove, true) }
  }, [open])

  // the list is as wide as its longest option; slide it left rather than let the screen edge clip it
  useLayoutEffect(() => {
    if (!open || !list.current) return
    const room = window.innerWidth - 12 - list.current.offsetWidth
    if (pos.left > room) setPos(previous => ({ ...previous, left: Math.max(12, room) }))
  }, [open, pos.left])

  useEffect(() => { if (open) list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }) }, [open, active])

  const step = (from, delta) => {
    let index = from
    for (let i = 0; i < options.length; i++) {
      index = (index + delta + options.length) % options.length
      if (!options[index].disabled) return index
    }
    return from
  }

  const onKeyDown = (event) => {
    if (disabled) return
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); show() }
      return
    }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
    else if (event.key === 'ArrowDown') { event.preventDefault(); setActive(step(active, 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(step(active, -1)) }
    else if (event.key === 'Home') { event.preventDefault(); setActive(step(-1, 1)) }
    else if (event.key === 'End') { event.preventDefault(); setActive(step(options.length, -1)) }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (options[active]) pick(options[active]) }
    else if (event.key.length === 1) {
      // Keys typed in quick succession build one search, so "2005" lands on 2005 and "Te" on Textbook; a single key
      // after a pause still steps through the options that start with it.
      const now = Date.now()
      const typed = (now - typeahead.current.at < 700 ? typeahead.current.text : '') + event.key.toLowerCase()
      typeahead.current = { text: typed, at: now }
      const starts = (option, text) => !option.disabled && option.label.toLowerCase().startsWith(text)
      const exact = typed.length > 1 ? options.findIndex(option => starts(option, typed)) : -1
      const hit = exact >= 0 ? exact : options.findIndex((option, index) => index > active && starts(option, event.key.toLowerCase()))
      const wrap = hit >= 0 ? hit : options.findIndex(option => starts(option, event.key.toLowerCase()))
      if (wrap >= 0) setActive(wrap)
    } else if (event.key === 'Tab') setOpen(false)
  }

  return (
    <>
      <button ref={trigger} id={id} type="button" title={title} disabled={disabled} onClick={() => (open ? close() : show())} onKeyDown={onKeyDown}
        className={`${styles.trigger} ${size === 'lg' ? styles.lg : ''} ${block ? styles.block : ''} ${variant === 'term' ? styles.term : ''} ${variant === 'inline' ? styles.inline : ''} ${variant === 'pill' ? styles.pill : ''}`}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-label={rest['aria-label']}>
        {prefix && <span className={styles.prefix}>{prefix}</span>}
        <span className={current ? styles.value : styles.placeholder}>{current ? current.label : hint}</span>
        <ChevronDown size={16} aria-hidden="true" className={styles.chevron} />
      </button>

      {open && createPortal(
        <ul ref={list} id={listId} role="listbox" aria-label={rest['aria-label']} className={styles.list} data-up={pos.up || undefined}
          style={{ left: pos.left, minWidth: pos.width, maxWidth: 'min(560px, calc(100vw - 24px))', ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
            // In a window: above it (3400, the stylesheet's). On the page: above the sticky page header (30) but under
            // the side menu (shared/shell NavRail, 40), which opens over the page and used to be covered by the list.
            ...(trigger.current?.closest('[role="dialog"], [aria-modal="true"]') ? {} : { zIndex: 35 }) }}>
          {options.map((option, index) => (
            <li key={`${option.value}-${index}`} role="option" title={option.label} aria-selected={current === option} aria-disabled={option.disabled || undefined}
              data-active={index === active} className={`${styles.option} ${index === active ? styles.active : ''} ${option.disabled ? styles.off : ''} ${option.clear ? styles.clear : ''}`}
              onMouseEnter={() => setActive(index)} onClick={() => pick(option)}>
              <span>{option.label}</span>
              {current === option && <Check size={14} aria-hidden="true" />}
            </li>
          ))}
        </ul>,
        document.body
      )}
    </>
  )
}

export default Select
