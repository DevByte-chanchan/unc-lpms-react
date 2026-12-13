import styles from '../styles/LoadingSkeleton.module.sass'

// Grey placeholder shapes shown while something loads, in the size and place of what will replace them, so the page
// does not jump when the data arrives and the wait feels shorter than a spinner on a blank screen. They are hidden
// from screen readers; the wrapper that uses them says what is loading.

// One shape: a line, a block or a circle (`round`).
export const Bone = ({ w = '100%', h = 14, round = false, style }) => (
  <span className={styles.bone} aria-hidden="true"
    style={{ width: w, height: h, borderRadius: round ? '50%' : 6, ...style }} />
)

// Wraps skeleton shapes with what is loading, said once for screen readers.
export const Loading = ({ label = 'Loading…', children }) => (
  <div role="status" aria-live="polite" style={{ width: '100%' }}>
    <span className={styles.srOnly}>{label}</span>
    {children}
  </div>
)

// A few lines of text, the last one shorter.
export const BlockSkeleton = ({ rows = 5 }) => (
  <div className={styles.block} aria-hidden="true">
    {Array.from({ length: rows }, (_, i) => <Bone key={i} h={14} w={i === rows - 1 ? '60%' : '100%'} />)}
  </div>
)

// A table: a header band and rows. `cols` are the column widths (px numbers, or a CSS width such as '1fr').
// `form`: the bordered look of the university's forms (COAEP, CO-PO, PO-PEO): grid lines, grey header, text at the top.
export const TableSkeleton = ({ rows = 6, cols = [200, 150, '1fr', 190, 210], rowHeight = 64, form = false }) => {
  const template = cols.map(col => (typeof col === 'number' ? `${col}px` : col)).join(' ')
  const narrow = (col) => typeof col === 'number' && col < 70
  if (form) return (
    <div className={styles.formTable} aria-hidden="true" style={{ gridTemplateColumns: template }}>
      {cols.map((col, i) => <div key={`h${i}`} className={styles.formHead}><Bone h={12} w={narrow(col) ? '60%' : '45%'} /></div>)}
      {Array.from({ length: rows }, (_, row) => cols.map((col, i) => (
        <div key={`${row}-${i}`} className={styles.formCell} style={{ minHeight: rowHeight }}>
          <Bone h={12} w={narrow(col) ? '50%' : '85%'} />
          {!narrow(col) && <Bone h={12} w="55%" />}
        </div>
      )))}
    </div>
  )
  return (
    <div className={styles.table} aria-hidden="true">
      <div className={styles.head} style={{ gridTemplateColumns: template }}>
        {cols.map((_, i) => <Bone key={i} h={12} w="55%" />)}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className={styles.row} style={{ gridTemplateColumns: template, minHeight: rowHeight }}>
          {cols.map((_, i) => <Bone key={i} h={14} w={i === 0 ? '70%' : i === cols.length - 1 ? '50%' : '80%'} />)}
        </div>
      ))}
    </div>
  )
}

// Rows for a real <table> while it loads, so the skeleton has the table's own header, columns and row height.
// `cols`: one per column: 'text', 'two' (a bold line over a grey one), 'actions' (buttons at the right), 'mark' (a short centered mark).
// `classes`: each column's <td> class, as the real rows use.
export const SkeletonRows = ({ cols, classes = [], rows = 5 }) => Array.from({ length: rows }, (_, r) => (
  <tr key={`skeleton-${r}`} aria-hidden="true">
    {cols.map((kind, i) => (
      <td key={i} className={classes[i]}>
        {kind === 'two' ? <><Bone w={72} h={12} /><Bone w="60%" h={11} style={{ marginTop: 6 }} /></>
          : kind === 'actions' ? <span style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><Bone w={64} h={28} /><Bone w={72} h={28} /></span>
            : kind === 'mark' ? <Bone w={14} h={12} style={{ margin: '0 auto' }} />
              : <Bone w={`${60 + ((r + i) % 3) * 12}%`} h={12} />}
      </td>
    ))}
  </tr>
))

// Cards in a grid, like the learning plan cards: the course code and date, the title, then the buttons.
// `className`: the real grid's class, so the cards sit where the real ones will.
export const CardGridSkeleton = ({ count = 6, className }) => (
  <div className={className} aria-hidden="true">
    {Array.from({ length: count }, (_, i) => (
      <div key={i} className={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><Bone w={64} h={20} /><Bone w={80} h={12} /></div>
        <Bone w="75%" h={16} />
        <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}><Bone w={64} h={28} /><Bone w={72} h={28} /></div>
      </div>
    ))}
  </div>
)

// The Program Documents bar (what is uploaded, then its buttons) while it is unknown.
export const BarSkeleton = ({ buttons = 2 }) => (
  <div className={styles.bar} aria-hidden="true">
    <Bone w={36} h={36} /><span style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><Bone w={120} h={13} /><Bone w={220} h={11} /></span>
    <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>{Array.from({ length: buttons }, (_, i) => <Bone key={i} w={i ? 72 : 104} h={32} />)}</span>
  </div>
)

// A thin bar for work that has no table or card shape to stand in for: saving a form, approving or returning a plan,
// uploading and reading a file, making a PDF, sending an email. It replaces a spinning ring.
// `label`: what is happening, said to screen readers. `inline`: a short bar that sits inside a button next to its text.
// `width`: the bar's width (default: the full width, or 44px inline).
export const ShimmerProgressBar = ({ label = 'Working…', inline = false, width, style }) => (
  <span role="status" aria-live="polite" className={inline ? styles.progressInline : styles.progress}
    style={{ width: width ?? (inline ? 44 : '100%'), ...style }}>
    <span className={styles.srOnly}>{label}</span>
    <span className={styles.progressFill} aria-hidden="true" />
  </span>
)

// The whole screen while a page is loaded: the sidebar, the top bar and a title with a table, laid out like the real
// ones, so opening a page shows its frame at once.
export const PageSkeleton = () => (
  <div className={styles.page} role="status" aria-live="polite">
    <span className={styles.srOnly}>Loading page…</span>
    <aside className={styles.side} aria-hidden="true">
      <div className={styles.brand}><Bone w={36} h={36} round /><Bone w="55%" h={14} /></div>
      <Bone h={36} />
      <div className={styles.nav}>{Array.from({ length: 6 }, (_, i) => <Bone key={i} h={36} />)}</div>
    </aside>
    <div className={styles.main}>
      <div className={styles.top} aria-hidden="true"><Bone w={140} h={12} /></div>
      <div className={styles.content} aria-hidden="true">
        <Bone w={260} h={26} />
        <div className={styles.tools}><Bone w={320} h={36} /><Bone w={130} h={36} /><Bone w={110} h={36} /></div>
        <TableSkeleton rows={6} />
      </div>
    </div>
  </div>
)

export default Bone
