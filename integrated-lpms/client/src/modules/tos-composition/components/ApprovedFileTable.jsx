/**
 * ApprovedFileTable — drill-down list shown after an OVPAA user clicks
 * a department card on Approved TOS.
 *
 * Built from the same parts as the Approved Learning Plans list
 * (submissions ApprovalCoursesTable, role "vpaa", embedded), so the two
 * pages look and behave alike: the shared DataTable design (search box,
 * Program pill filter, sortable headers, two-line course cell, outlined
 * View button) inside the same scroll region and empty state.
 *
 *   rows     the department's approved TOS (one per course and exam period)
 *   programs the department's program codes, for the Program filter
 *   onExport export a row's approved TOS: the viewer opens with Download PDF (as Export on Approved Learning Plans)
 *   isBusy   (id) → true while that row's TOS is being prepared: only its Export says "Exporting…" with the
 *            progress bar; the other rows stay as they are
 *   loading  the rows are still loading: card or row skeletons in the real grid / under the real header
 */
import React from 'react';
import { FileText, Layers, List, LayoutGrid as Grid, ChevronDown } from 'lucide-react';
import { Download } from 'react-feather';
import dt, { TwoLine, SearchBox, PillFilter, shortDate, useTableFit } from '../../../shared/table/DataTable.jsx';
import styles from '../../submissions/styles/CoursesTable.module.sass';
import SortableTh from '../../submissions/components/SortableTh.jsx';
import TableScrollRegion from '../../submissions/components/TableScrollRegion.jsx';
import EmptyState from '../../submissions/components/EmptyState.jsx';
import { sortRows } from '../../submissions/utils/tableSort.js';
import Reveal from '../../submissions/components/Reveal.jsx';
import { Loading, CardGridSkeleton, SkeletonRows, ShimmerProgressBar } from '../../submissions/components/LoadingSkeleton.jsx';

// The card of the grid view: the same card as an approved learning plan (submissions ApprovalCard).
const TosCard = ({ row, onExport, busy }) => {
  const [expanded, setExpanded] = React.useState(false);
  return (
    <div className={styles.gridCard}>
      <div className={styles.cardMain}>
        <div className={styles.cardHeader}>
          <span className={styles.codeBadgeGroup}>
            <span className={styles.cardCode}>{row.raw_course_code}</span>
            <span style={{ fontSize: 12, fontWeight: 500, color: '#64748B' }}>{row.examPeriod}</span>
          </span>
          <span className={styles.cardDate}>{shortDate(row.approved_date)}</span>
        </div>
        <div className={styles.cardTitle} title={row.course_name}>{row.course_name}</div>
        <div className={styles.cardFooter}>
          <div className={styles.cardActionsGroup}>
            <button type="button" className={styles.gridExportBtn} disabled={busy} aria-busy={busy || undefined} onClick={() => onExport(row)}
              title={`Export the approved TOS of ${row.raw_course_code} (${row.examPeriod})`}>
              {busy ? 'Exporting…' : 'Export'} {busy ? <ShimmerProgressBar inline width={24} label={`Exporting ${row.raw_course_code} ${row.examPeriod}`} /> : <Download size={16} aria-hidden="true" />}
            </button>
          </div>
          <button type="button" className={styles.toggleDetailsBtn} onClick={() => setExpanded(!expanded)}
            title={expanded ? 'Hide details' : 'Show details'} aria-expanded={expanded}>
            <ChevronDown size={16} className="chevron-turn" data-open={expanded || undefined} aria-hidden="true" />
          </button>
        </div>
      </div>
      <Reveal open={expanded}>
        <div className={styles.cardDetails}>
          <div className={styles.detailsContent}>
            <div className={styles.detailRow}><span style={{ fontWeight: 400 }}>Faculty</span><span>{row.instructor_name}</span></div>
            <div className={styles.detailRow}><span style={{ fontWeight: 400 }}>Submitted</span><span>{shortDate(row.submission_date)}</span></div>
            <div className={styles.detailRow}><span style={{ fontWeight: 400 }}>Approved</span><span>{shortDate(row.approved_date)}</span></div>
            {row.approverName && <div className={styles.detailRow}><span style={{ fontWeight: 400 }}>Approved by</span><span>{row.approverName}</span></div>}
          </div>
        </div>
      </Reveal>
    </div>
  );
};

const COLUMNS = [
  { key: 'date_assigned', label: 'DATE ASSIGNED', className: dt.cDate, type: 'date' },
  // Code (with its exam period) and name share one two-line cell, as on Approved Learning Plans.
  { key: 'course', label: 'COURSE', className: dt.cMain, type: 'text', sortValue: (r) => `${r.raw_course_code} ${r.examPeriod} ${r.course_name}` },
  { key: 'instructor_name', label: 'FACULTY', className: dt.cHead, type: 'text' },
  { key: 'approved_date', label: 'DATE APPROVED', className: dt.cDate, type: 'date' },
  { key: 'actions', label: 'ACTIONS', className: dt.cActions, sortable: false },
];

const matches = (query, row) => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [row.instructor_name, row.raw_course_code, row.course_id, row.course_name, row.program, row.examPeriod]
    .filter(Boolean)
    .some((v) => String(v).toLowerCase().includes(q));
};

const ApprovedFileTable = ({ rows, programs, onExport, isBusy = () => false, loading = false }) => {
  const [query, setQuery] = React.useState('');
  const [program, setProgram] = React.useState('');
  const [sort, setSort] = React.useState({ sortKey: 'approved_date', sortDir: 'desc' });
  const fit = useTableFit();
  // Grid first, as on Approved Learning Plans.
  const [layoutMode, setLayoutMode] = React.useState('grid');

  // The Program filter offers the department's programs plus any a row carries.
  const programOptions = React.useMemo(() => {
    const set = new Set();
    (programs || []).forEach((p) => p && set.add(p));
    (rows || []).forEach((r) => r.program && set.add(r.program));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [programs, rows]);
  const programFilter = programOptions.includes(program) ? program : '';

  const withDates = React.useMemo(
    () => (rows || []).map((r) => ({ ...r, date_assigned: r.rawCourse?.dateAssigned ? String(r.rawCourse.dateAssigned).slice(0, 10) : '' })),
    [rows],
  );
  const filtered = withDates
    .filter((r) => !programFilter || r.program === programFilter)
    .filter((r) => matches(query, r));
  const sorted = sortRows(filtered, COLUMNS, sort.sortKey, sort.sortDir);

  // Same rule as Approved Learning Plans: a new column starts ascending unless the list already is, so a click always moves something.
  const onSort = (key) => setSort((current) => {
    if (current.sortKey === key) return { sortKey: key, sortDir: current.sortDir === 'asc' ? 'desc' : 'asc' };
    const ascending = sortRows(filtered, COLUMNS, key, 'asc');
    const sameAsNow = ascending.every((row, i) => row === sorted[i]);
    return { sortKey: key, sortDir: sameAsNow ? 'desc' : 'asc' };
  });

  const empty = (
    <EmptyState
      colSpan={COLUMNS.length}
      icon={<FileText size={22} strokeWidth={1.6} />}
      title={query || programFilter ? 'No TOS match' : 'No approved TOS yet'}
      hint={programFilter
        ? `No approved TOS for ${programFilter}${query ? ` matching "${query}"` : ''}.`
        : query
          ? `Nothing matches "${query}".`
          : 'This department has no approved Table of Specifications for this term yet.'}
    />
  );

  return (
    <div className={styles['courses-table']} style={{ padding: 0, background: 'transparent' }}>
      <div className={styles.tableControlsOuter}>
        <SearchBox value={query} onChange={setQuery} placeholder="Search course code, title, or instructor..." label="Search course code, title, or instructor" />
        {programOptions.length > 0 && (
          <PillFilter icon={<Layers size={16} aria-hidden="true" />} label="Program" value={programFilter} onChange={setProgram}
            options={[{ value: '', label: 'All programs' }, ...programOptions.map((name) => ({ value: name, label: name }))]} />
        )}
        <div className={styles.layoutToggles}>
          <button type="button" className={`${styles.toggleBtn} ${layoutMode === 'list' ? styles.active : ''}`}
            onClick={() => setLayoutMode('list')} title="List view" aria-pressed={layoutMode === 'list'}>
            <List size={16} />
          </button>
          <button type="button" className={`${styles.toggleBtn} ${layoutMode === 'grid' ? styles.active : ''}`}
            onClick={() => setLayoutMode('grid')} title="Grid view" aria-pressed={layoutMode === 'grid'}>
            <Grid size={16} />
          </button>
        </div>
      </div>

      {layoutMode === 'grid' && (loading
        ? <Loading label="Loading approved TOS…"><CardGridSkeleton count={6} className={styles.gridContainer} /></Loading>
        : sorted.length === 0
        ? <table><tbody>{empty}</tbody></table>
        : (
          <div className={styles.gridContainer}>
            {sorted.map((r) => <TosCard key={r.id} row={r} onExport={onExport} busy={isBusy(r.id)} />)}
          </div>
        ))}

      {layoutMode === 'list' && <TableScrollRegion label="Approved TOS" minWidth={0} className={`${styles['table-container']} ${styles.approvalRegion} ${dt.card}`}>
        {loading && <Loading label="Loading approved TOS…" />}
        <table ref={fit} className={`${styles.truncate} ${dt.table}`} aria-busy={loading || undefined}>
          <thead>
            <tr>
              {COLUMNS.map((col) => (
                <SortableTh key={col.key} col={col} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={onSort} />
              ))}
            </tr>
          </thead>
          <tbody>
            {/* While loading: placeholder rows under the real header, in the real columns. */}
            {loading && <SkeletonRows rows={5} cols={['text', 'two', 'text', 'text', 'actions']} classes={COLUMNS.map((col) => col.className)} />}
            {!loading && sorted.map((r) => (
              <tr key={r.id}>
                <td className={dt.cDate}>{shortDate(r.date_assigned)}</td>
                {/* `title` is not decoration: the cell clips, so it is the only way to read a long name in full. */}
                <td className={dt.cMain} title={`${r.raw_course_code} (${r.examPeriod}) — ${r.course_name}`}>
                  <TwoLine
                    primary={<><span className={styles.cardCode}>{r.raw_course_code}</span> <span style={{ fontWeight: 500, color: '#64748B' }}>· {r.examPeriod}</span></>}
                    secondary={r.course_name}
                  />
                </td>
                <td className={dt.cHead} title={r.instructor_name}>{r.instructor_name}</td>
                <td className={dt.cDate}>{shortDate(r.approved_date)}</td>
                <td className={dt.cActions}>
                  <div className={dt.rowActions}>
                    <button type="button" className={`${dt.btn} ${dt.btnSolid}`}
                      disabled={isBusy(r.id)} aria-busy={isBusy(r.id) || undefined} onClick={() => onExport(r)}
                      title={`Export the approved TOS of ${r.raw_course_code} (${r.examPeriod})`}>
                      {isBusy(r.id)
                        ? <ShimmerProgressBar inline width={24} label={`Exporting ${r.raw_course_code} ${r.examPeriod}`} />
                        : <Download size={14} aria-hidden="true" />} {isBusy(r.id) ? 'Exporting…' : 'Export'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!loading && sorted.length === 0 && empty}
          </tbody>
        </table>
      </TableScrollRegion>}
    </div>
  );
};

export default ApprovedFileTable;
