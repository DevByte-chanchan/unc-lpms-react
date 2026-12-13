import { Bone, Loading, TableSkeleton } from './LoadingSkeleton.jsx'

// A learning plan section while it loads, in the shape of its bordered document table (SyllabusPreview's
// documentTable, the university's form look): grid lines, grey header, the section's own columns. Used by the
// review page, the instructor's plan and each section component, so switching sections shows the same shape.
const SHAPES = {
  'Course Details': { cols: [180, '1fr', '1.2fr'], rows: 6, rowHeight: 44 },
  'Course and Program Outcome Alignment': { cols: [64, '1fr', 56, 56, 56, 56, 56], rows: 5, rowHeight: 56 },
  'Intended Learning Outcomes': { cols: [90, '1fr', 160], rows: 5, rowHeight: 56 },
  'Course Coverage': { cols: [72, '1fr', '1fr', '1fr', '1fr'], rows: 5, rowHeight: 72 },
  'References Summary': { cols: [140, '1fr', '1fr', 120], rows: 5, rowHeight: 52 },
  'Criteria for Grading': { cols: ['1fr', 90, '1fr', 90, '1fr', 90], rows: 5, rowHeight: 44 },
}

// The shapes only (no status wrapper), for a page that wraps several things in one <Loading>.
export const SectionShape = ({ section }) => {
  const shape = SHAPES[section] || SHAPES['Course Details']
  return <TableSkeleton form cols={shape.cols} rows={shape.rows} rowHeight={shape.rowHeight} />
}

// One section on its own: the shape, with what is loading said once for screen readers.
const SectionSkeleton = ({ section, label }) => (
  <Loading label={label || `Loading ${String(section || 'the section').toLowerCase()}…`}>
    <SectionShape section={section} />
  </Loading>
)

export default SectionSkeleton

// Bordered note cards (a consultant suggestion, a version entry) while a dialog's list loads: the date line, two
// lines of text behind the amber rule. Same border and radius as the real cards.
export const NoteCardsSkeleton = ({ count = 3 }) => (
  <div style={{ display: 'grid', gap: 10 }} aria-hidden="true">
    {Array.from({ length: count }, (_, i) => (
      <div key={i} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12, display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><Bone w={120} h={11} /><Bone w={84} h={11} /></div>
        <div style={{ borderLeft: '3px solid #edf0f3', paddingLeft: 10, display: 'grid', gap: 6 }}>
          <Bone h={12} /><Bone w={i % 2 ? '50%' : '70%'} h={12} />
        </div>
      </div>
    ))}
  </div>
)
