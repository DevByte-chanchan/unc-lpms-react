import React, { useCallback, useLayoutEffect, useRef } from 'react'
import styles from '../styles/HeadBodyTable.module.sass'

// A wide table whose header stays put and whose rows scroll on their own: two tables with the same fixed column
// widths, the header one above the scrolling body one. The up-and-down scrollbar therefore starts under the header,
// the sideways one sits at the bottom of the rows, and the header follows the sideways scroll.
//
//   widths   the column widths in px (their sum is the narrowest the table gets)
//   head     the header row: <tr><th>…</th></tr>
//   children the body rows: <tbody>…</tbody>
//   flow     the rows do not scroll up and down by themselves: the table is as tall as its rows and the page scrolls
const HeadBodyTable = ({ label, widths, head, children, tableClass = '', className = '', flow = false }) => {
  const headRef = useRef(null)
  const bodyRef = useRef(null)
  // A second, synced scrollbar above the table: a tall table's own scrollbar is far down the page.
  const topRef = useRef(null)
  const [wide, setWide] = React.useState(false)
  const total = widths.reduce((sum, width) => sum + width, 0)

  // The header leaves room for the body's scrollbar, so both tables lay out at the same width.
  const sync = useCallback(() => {
    const body = bodyRef.current
    const header = headRef.current
    if (!body || !header) return
    header.style.paddingRight = `${body.offsetWidth - body.clientWidth}px`
    header.scrollLeft = body.scrollLeft
    if (topRef.current && topRef.current.scrollLeft !== body.scrollLeft) topRef.current.scrollLeft = body.scrollLeft
    setWide(body.scrollWidth > body.clientWidth + 1)
  }, [])
  const syncFromTop = useCallback(() => {
    if (bodyRef.current && topRef.current && bodyRef.current.scrollLeft !== topRef.current.scrollLeft) bodyRef.current.scrollLeft = topRef.current.scrollLeft
  }, [])

  useLayoutEffect(() => {
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(bodyRef.current)
    return () => observer.disconnect()
  }, [sync])

  const tableStyle = { width: '100%', minWidth: total, tableLayout: 'fixed' }
  const cols = <colgroup>{widths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>

  return (
    <div className={`${styles.shell} ${flow ? styles.flow : ''} ${className}`.trim()} role="region" aria-label={label}>
      {flow && (
        <div ref={topRef} className={styles.topScroll} onScroll={syncFromTop} aria-hidden="true" style={{ display: wide ? 'block' : 'none' }}>
          <div style={{ width: bodyRef.current?.scrollWidth || total, height: 1 }} />
        </div>
      )}
      <div ref={headRef} className={styles.head}>
        <table className={tableClass} style={tableStyle}>{cols}<thead>{head}</thead></table>
      </div>
      <div ref={bodyRef} className={styles.body} tabIndex={0} onScroll={sync}>
        <table className={tableClass} style={tableStyle}>{cols}{children}</table>
      </div>
    </div>
  )
}

export default HeadBodyTable
