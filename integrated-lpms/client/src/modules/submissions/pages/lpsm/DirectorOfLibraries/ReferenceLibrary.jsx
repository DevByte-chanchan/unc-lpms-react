import Select from '../../../components/Select.jsx'
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Archive,
  BookOpen,
  ExternalLink,
  TriangleAlert as AlertTriangle,
  ChevronLeft,
  Pen as Edit2,
  ChevronRight,
  Funnel as Filter,
  LayoutGrid as Grid,
  List,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal as Sliders,
  Upload,
  X
} from 'lucide-react';
import SkeletonA from '../../../layouts/SkeletonA.jsx';
import HeaderA from '../../../components/HeaderA.jsx';
import AddReferenceModal from '../../../components/AddReferenceModal.jsx';
import TitleRequestsPanel from '../../../components/TitleRequestsPanel.jsx';
import CatalogRulesDialog from '../../../components/CatalogRulesDialog.jsx';
import TableScrollRegion from '../../../components/TableScrollRegion.jsx';
import dt, { useTableFit } from '../../../../../shared/table/DataTable.jsx';
import SortableTh from '../../../components/SortableTh.jsx';
import styles from '../../../styles/ReferenceLibrary.module.scss';
import cards from '../../../styles/CoursesTable.module.sass';

import ImportPreviewModal from '../../../components/ImportPreviewModal.jsx';
import { loadLibrary, loadReferenceTypes, setArchived, serverId } from '../../../utils/referenceStore.js';
import { Bone, Loading } from '../../../components/LoadingSkeleton.jsx';
import { typeLabel, unavailableReason, getCatalogSettings, refreshCatalogSettings } from '../../../utils/referenceCatalog.js';
import { healthSummary, healthIssues } from '../../../utils/referenceHealth.js';

// The health strip's parts that filter the table (no year uses the Publication year filter instead).
const HEALTH_FILTERS = {
  unavailable: { label: 'Not available', test: (issue) => issue.startsWith('Not available') },
  outdated: { label: 'Outdated', test: (issue) => issue.startsWith('Published') },
  noIsbn: { label: 'No ISBN', test: (issue) => issue === 'No ISBN' },
  badIsbn: { label: 'ISBN not valid', test: (issue) => issue === 'ISBN not valid' },
  noLink: { label: 'No link', test: (issue) => issue === 'No link' },
};
import { csvRecordToRow, checkReferenceColumns } from '../../../utils/referenceImportRows.js';
import ReferenceUploadDialog from '../../../components/ReferenceUploadDialog.jsx';
import { fetchJson, apiErrorMessage } from '../../../utils/api.js';
import { alertDialog } from '../../../utils/appDialog.jsx';
import { toast } from '../../../utils/toast.jsx';
import { sanitizeUrl } from '../../../utils/sanitize.js';
import { parseReferenceCsv, MAX_CSV_BYTES } from '../../../utils/csvImport.js';
import { nextSort, referenceLibraryColumns, sortRows } from '../../../utils/tableSort.js';
import { buildReferenceCourseTarget } from '../../../utils/referenceCourseNavigation.js';
import {
  buildReferenceFacets,
  filterReferenceRecords,
  getReferencePreview,
  isReferenceDeprecated,
  paginateReferenceRecords,
  referencePageSizeForWidth,
} from '../../../utils/referenceDiscovery.js';
import { titleClass } from '../../../../../shared/PageTitle.jsx';
import HeaderButton from '../../../../../shared/HeaderButton.jsx';

const CURRENT_YEAR = new Date().getFullYear();

// The record ID is not a column (it is in the preview header); the list is sorted by title by default.
// Title grows; author, type and year keep the shared column-type widths.
// Type is a chip column (its badges, up to "Online Resource", get the chip width).
const COLUMN_TYPE = { title: 'cMain', authors: 'cHead', type: 'cAccess', year: 'cNum' };
const COLUMN_WIDTH = { title: 'colTitle', authors: 'colAuthors', type: 'colType', year: 'colYear' };
const columnClass = key => `${dt[COLUMN_TYPE[key]]} ${styles[COLUMN_WIDTH[key]]}`;
const REFERENCE_LIBRARY_COLUMNS = referenceLibraryColumns()
  .filter(column => column.key !== 'actions' && column.key !== 'id')
  .map(column => ({ ...column, className: columnClass(column.key) }));

const YEAR_LABELS = {
  recent: 'Last 3 years',
  '2020s': '2020–2023',
  older: 'Before 2020',
  unknown: 'Unknown year',
};

// The References / Courses switch: an icon and its word, so it does not read as a list / grid toggle of the same items.
// Icon-only (the names are the tooltip and the accessible label), square like the other toolbar icons.
const SWITCH_BTN = { width: 30, height: 28, padding: 0 };

// The badge in a narrow column: the abbreviation when the name ends in one, "Open Educational Resource (OER)" -> "OER".
const shortTypeLabel = type => { const label = typeLabel(type); return label.match(/\(([^)]+)\)\s*$/)?.[1] || label; };

// The Add button's two choices, in a small menu under it. Escape or a click elsewhere closes it.
const AddChoice = ({ onOne, onMany }) => {
  const [open, setOpen] = useState(false);
  const boxRef = React.useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => { if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false); };
    const key = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  const item = { display: 'flex', gap: 10, alignItems: 'flex-start', width: '100%', padding: '10px 12px', border: 0, background: 'none', color: '#111827', textAlign: 'left', cursor: 'pointer', borderRadius: 8, font: 'inherit' };
  const pick = (fn) => () => { setOpen(false); fn(); };
  return (
    <div ref={boxRef} style={{ position: 'relative' }}>
      <HeaderButton variant="primary" onClick={() => setOpen(o => !o)} icon={<Plus />} title="Add references" aria-label="Add references"
        aria-haspopup="menu" aria-expanded={open}><span className="btn-label">Add</span></HeaderButton>
      {open && (
        <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 50, width: 260, background: '#fff', border: '1px solid #E5E7EB', borderRadius: 10, boxShadow: '0 12px 28px rgba(0,0,0,.12)', padding: 6 }}>
          <button type="button" role="menuitem" style={item} onClick={pick(onOne)}>
            <Plus size={16} style={{ marginTop: 2 }} />
            <span><strong style={{ display: 'block', fontWeight: 600 }}>One reference</strong><span style={{ fontSize: 12, color: '#6B7280' }}>Fill in the form</span></span>
          </button>
          <button type="button" role="menuitem" style={item} onClick={pick(onMany)}>
            <Upload size={16} style={{ marginTop: 2 }} />
            <span><strong style={{ display: 'block', fontWeight: 600 }}>Several at once</strong><span style={{ fontSize: 12, color: '#6B7280' }}>Upload a CSV file (bulk upload)</span></span>
          </button>
        </div>
      )}
    </div>
  );
};

const ReferenceLibrary = () => {
  const [references, setReferencesState] = useState([]);
  const [loadState, setLoadState] = useState({ loading: true, error: '' });
  const [importSource, setImportSource] = useState(null);
  const [courseAssignments, setCourseAssignments] = useState(null);
  const [addRefOpen, setAddRefOpen] = useState(false);
  const [editRef, setEditRef] = useState(null);
  // Instructors' requests for titles the library lacks (approver plan 4.4); ?requests=1 (a notification) opens them.
  const [searchParams, setSearchParams] = useSearchParams();
  // null until the first answer: the Requests window shows placeholders, not "No open requests", until then.
  const [titleRequests, setTitleRequests] = useState(null);
  const [titleRequestsError, setTitleRequestsError] = useState('');
  const [requestsOpen, setRequestsOpen] = useState(() => searchParams.get('requests') === '1');
  const [requestToAdd, setRequestToAdd] = useState(null);
  const requestPrefill = useMemo(() => (requestToAdd ? { title: requestToAdd.title, authors: requestToAdd.authors || '' } : null), [requestToAdd]);
  const loadRequests = React.useCallback(() => fetchJson('/api/title-requests')
    .then(data => { setTitleRequests(data?.requests || []); setTitleRequestsError(''); })
    // A failed reload keeps the requests already shown; a failed first load says so in the window.
    .catch(err => { setTitleRequests(prev => prev || []); setTitleRequestsError(apiErrorMessage(err, 'The title requests could not be loaded.')); }), []);
  useEffect(() => { loadRequests(); }, [loadRequests]);
  const pendingRequests = (titleRequests || []).filter(r => r.status === 'pending').length;
  const closeRequests = () => {
    setRequestsOpen(false);
    if (searchParams.get('requests')) setSearchParams(p => { const next = new URLSearchParams(p); next.delete('requests'); return next; }, { replace: true });
  };
  const declineRequest = async (request, reason) => {
    try {
      await fetchJson(`/api/title-requests/${request.id}/declined`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      await loadRequests();
      toast('Declined. The instructor is told why.');
      return true;
    } catch (err) {
      alertDialog(apiErrorMessage(err, 'The request was not declined.'), { title: 'Not sent' });
      return false;
    }
  };
  const [query, setQuery] = useState('');
  const [searchField, setSearchField] = useState('all');
  const [filterType, setFilterType] = useState('');
  const [filterDepartment, setFilterDepartment] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const [tab, setTab] = useState('active');
  const [recentOnly, setRecentOnly] = useState(false);
  const [sort, setSort] = useState({ sortKey: 'title', sortDir: 'asc' });
  const fit = useTableFit();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => referencePageSizeForWidth(
    typeof window === 'undefined' ? 0 : window.innerWidth
  ));
  const [filtersOpen, setFiltersOpen] = useState(false);
  // References filed per course (server: /api/course-references). Sir wants them per course, not per department.
  const [courseTree, setCourseTree] = useState([]);
  // true until the course tree has answered, so "No courses yet" does not flash while it loads.
  const [treeLoading, setTreeLoading] = useState(true);
  const [openDept, setOpenDept] = useState('');
  const [openProgram, setOpenProgram] = useState('');
  const [filterCourse, setFilterCourse] = useState(null); // { id, code }
  const [courseRefIds, setCourseRefIds] = useState(null); // Set of reference ids filed under filterCourse
  const [previewCourses, setPreviewCourses] = useState(null);
  const [courseToAdd, setCourseToAdd] = useState('');
  const [filing, setFiling] = useState(false);
  // 'list': the reference table; 'courses': the courses of the chosen department / program as cards.
  const [layoutMode, setLayoutMode] = useState('list');
  const [rules, setRules] = useState(getCatalogSettings);
  const [rulesOpen, setRulesOpen] = useState(false);
  useEffect(() => { let on = true; refreshCatalogSettings(fetchJson).then(latest => { if (on) setRules(latest); }); return () => { on = false; }; }, []);
  const activeRefs = useMemo(() => references.filter(r => !r.archived), [references]);
  const health = useMemo(() => healthSummary(activeRefs, { years: rules.recencyYears, currentYear: CURRENT_YEAR }), [activeRefs, rules.recencyYears]);

  const archivedRefs = useMemo(() => references.filter(r => r.archived), [references]);

  /* ── The library is the server's: load the type definitions and the references ── */
  const reload = React.useCallback(async () => {
    try {
      await loadReferenceTypes();
      setReferencesState(await loadLibrary());
      setLoadState({ loading: false, error: '' });
    } catch (err) {
      setLoadState({ loading: false, error: apiErrorMessage(err, 'The reference library could not be loaded.') });
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  // treeError: the courses could not be loaded (said instead of "No courses yet").
  const [treeError, setTreeError] = useState(false);
  const loadCourseTree = React.useCallback(() => fetchJson('/api/course-references/tree')
    .then(data => { setCourseTree(data.departments || []); setTreeError(false); })
    .catch(() => { setCourseTree([]); setTreeError(true); })
    .finally(() => setTreeLoading(false)), []);
  useEffect(() => { loadCourseTree(); }, [loadCourseTree]);
  const allCourses = useMemo(() => {
    const byId = new Map();
    courseTree.forEach(d => d.programs.forEach(p => p.courses.forEach(c => { if (!byId.has(c.id)) byId.set(c.id, c); })));
    return [...byId.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [courseTree]);
  // Course view: every course, grouped by program; the search box narrows them.
  const gridPrograms = useMemo(() => {
    const words = query.trim().toLowerCase();
    return courseTree.flatMap(d => d.programs).map(program => ({
      ...program,
      courses: words ? program.courses.filter(c => `${c.code} ${c.title}`.toLowerCase().includes(words)) : program.courses,
    })).filter(program => program.courses.length > 0);
  }, [courseTree, query]);
  const loadCourseRefs = React.useCallback(async (course) => {
    if (!course) { setCourseRefIds(null); return; }
    try {
      const data = await fetchJson(`/api/course-references/${course.id}`);
      setCourseRefIds(new Set((data.references || []).map(r => r.reference_id)));
    } catch {
      setCourseRefIds(new Set());
    }
  }, []);
  useEffect(() => { loadCourseRefs(filterCourse); }, [filterCourse, loadCourseRefs]);

  useEffect(() => {
    let mounted = true;
    fetchJson('/api/assignments?limit=1000')
      .then(response => {
        if (!mounted) return;
        const rows = Array.isArray(response) ? response : (response?.data || response?.rows || []);
        setCourseAssignments(rows);
      })
      .catch(error => {
        if (import.meta.env.DEV) console.warn('Course link availability check skipped:', error?.message);
        if (mounted) setCourseAssignments([]);
      });
    return () => { mounted = false; };
  }, []);

  /* ── CSV bulk upload: parse here, check and import on the server ───── */
  // From the upload window: read the CSV and open the import check. A problem is thrown back to the window.
  const [uploadOpen, setUploadOpen] = useState(false);
  const handleBulkUpload = async (file) => {
    if (file.size > MAX_CSV_BYTES) throw new Error('The CSV file is larger than 2 MB.');
    let rows;
    let records;
    try { records = parseReferenceCsv(await file.text()); } catch (err) { throw new Error(apiErrorMessage(err, 'The CSV file could not be read. Check its format.')); }
    if (records.length === 0) throw new Error('The CSV file has no rows under its header.');
    const columns = checkReferenceColumns(Object.keys(records[0]));
    if (columns.problem) throw new Error(columns.problem);
    rows = records.map(csvRecordToRow);
    setImportSource({ title: `Import ${file.name}`, rows, kind: 'csv' });
  };

  // After an upload the list shows just the titles it added, so the Director can open and touch up each one
  // (Edit as usual). "Show all references" goes back to the whole library.
  const [justImported, setJustImported] = useState(null); // Set of reference ids, or null
  const handleImported = (result) => {
    reload();
    const ids = (result?.rows || []).filter(r => r.status === 'created' && r.referenceId).map(r => Number(r.referenceId));
    if (ids.length) { setJustImported(new Set(ids)); setPage(1); }
    showPageToast(`Imported ${result.created} of ${result.total} row(s).${ids.length ? ' They are listed below to check and edit.' : ''}`);
  };

  /* ── Modal states ───────────────────────────────────────────────────── */
  const [viewRef, setViewRef] = useState(null);

  /* ── Discovery model ───────────────────────────────────────────────── */
  const facetSource = useMemo(() => filterReferenceRecords(references, {
    query,
    searchField,
    tab,
    recentOnly,
    currentYear: CURRENT_YEAR,
  }), [references, query, searchField, tab, recentOnly]);
  const facets = useMemo(() => buildReferenceFacets(facetSource, CURRENT_YEAR), [facetSource]);
  const recentCount = useMemo(() => filterReferenceRecords(references, {
    tab: 'active',
    recentOnly: true,
    currentYear: CURRENT_YEAR,
  }).length, [references]);
  const criteria = useMemo(() => ({
    query,
    searchField,
    department: filterDepartment,
    type: filterType,
    yearRange: filterYear,
    tab,
    recentOnly,
    currentYear: CURRENT_YEAR,
  }), [query, searchField, filterDepartment, filterType, filterYear, tab, recentOnly]);
  const recordIds = (record) => (record.sourceIds?.length ? record.sourceIds : [serverId(record.id)]).map(Number);
  const filtered = useMemo(() => {
    if (justImported) return references.filter(record => recordIds(record).some(id => justImported.has(id)));
    let rows = filterReferenceRecords(references, criteria);
    if (HEALTH_FILTERS[healthFilter]) rows = rows.filter(record => healthIssues(record, { years: rules.recencyYears, currentYear: CURRENT_YEAR }).some(HEALTH_FILTERS[healthFilter].test));
    if (!filterCourse || !courseRefIds) return rows;
    return rows.filter(record => recordIds(record).some(id => courseRefIds.has(id)));
  }, [references, criteria, filterCourse, courseRefIds, justImported, healthFilter, rules.recencyYears]);
  const sortedReferences = useMemo(
    () => sortRows(filtered, REFERENCE_LIBRARY_COLUMNS, sort.sortKey, sort.sortDir),
    [filtered, sort]
  );
  const pageResult = useMemo(
    () => paginateReferenceRecords(sortedReferences, page, pageSize),
    [sortedReferences, page, pageSize]
  );
  // The preview is a drawer at every width now (styles: "Calmer layout"): it opens for a clicked row only.
  const paneShown = false;
  const previewReference = useMemo(
    () => getReferencePreview(viewRef, sortedReferences),
    [viewRef, sortedReferences]
  );
  const appliedFilterCount = [filterDepartment, filterType, filterYear, filterCourse].filter(Boolean).length;
  const hasDiscoveryCriteria = Boolean(query || filterDepartment || filterType || filterYear || filterCourse || recentOnly || tab !== 'active');

  // The reference card and the filter dropdown play a short closing animation before they go (CSS: "closing").
  const CLOSE_MS = 180;
  const [previewClosing, setPreviewClosing] = useState(false);
  const [filtersClosing, setFiltersClosing] = useState(false);
  const closeFilters = () => {
    setFiltersClosing(true);
    setTimeout(() => { setFiltersOpen(false); setFiltersClosing(false); }, CLOSE_MS);
  };
  const closePreview = () => {
    setPreviewClosing(true);
    setTimeout(() => { setViewRef(null); setPreviewClosing(false); }, CLOSE_MS);
  };
  const closers = useRef({});
  closers.current = { closeFilters, closePreview };

  useEffect(() => {
    const closePanels = (event) => {
      if (event.key !== 'Escape') return;
      closers.current.closeFilters();
      closers.current.closePreview();
    };
    window.addEventListener('keydown', closePanels);
    return () => window.removeEventListener('keydown', closePanels);
  }, []);

  // A page holds as many rows as the table has room for. With a fixed 15 the table body scrolled inside itself above
  // the pager (about 8 rows showed, the last cut in half), so there were two ways to move through the list. The body's
  // height comes from the layout, not from its rows, so measuring it cannot feed back into itself.
  const [tbodyEl, setTbodyEl] = useState(null); // a callback ref: the observer follows the body the table actually renders
  useEffect(() => {
    const fit = () => {
      const body = tbodyEl;
      const row = body?.rows?.[0];
      // The table card's height comes from the layout (it fills the column), not from its rows.
      const card = body?.closest(`.${styles.tableWrapper}`);
      const head = card?.querySelector('thead');
      if (!card || !row || !row.offsetHeight) return setPageSize(referencePageSizeForWidth(window.innerWidth));
      const room = card.clientHeight - (head ? head.offsetHeight : 0);
      setPageSize(Math.max(5, Math.floor(room / row.offsetHeight)));
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    if (observer && tbodyEl) observer.observe(tbodyEl);
    window.addEventListener('resize', fit);
    return () => { observer?.disconnect(); window.removeEventListener('resize', fit); };
  }, [tbodyEl, sortedReferences.length > 0]); // re-measure once there is a row to measure

  useEffect(() => {
    setPage(1);
  }, [query, searchField, filterDepartment, filterType, filterYear, filterCourse, tab, recentOnly, sort.sortKey, sort.sortDir, pageSize]);

  const handleSort = (key) => setSort(current => nextSort(current, key));

  /* ── Handlers ──────────────────────────────────────────────────────── */
  // Archiving can be undone (Restore in the Archived view), so it happens at once; the toast says where it went.
  const archiveReference = async (record) => {
    if (!record) return;
    try {
      await setArchived(record, true);
      await reload();
      if (viewRef?.id === record.id) setViewRef(null);
      showPageToast(`Archived "${record.title}". Restore it from the Archived view.`);
    } catch (err) {
      showPageToast(apiErrorMessage(err, 'The reference was not archived.'), 'error');
    }
  };

  const confirmUnarchive = async (record) => {
    try {
      await setArchived(record, false);
      await reload();
      if (viewRef?.id === record.id) setViewRef(null);
      // Restoring the last archived one would leave an empty tab: go back to Active.
      if (archivedRefs.length <= 1) setTab('active');
      showPageToast(`Restored "${record.title}".`);
    } catch (err) {
      showPageToast(apiErrorMessage(err, 'The reference was not restored.'), 'error');
    }
  };

  const handleClose = () => closePreview();

  const resetDiscovery = () => {
    setQuery('');
    setSearchField('all');
    setFilterDepartment('');
    setFilterCourse(null);
    setFilterType('');
    setFilterYear('');
    setHealthFilter('');
    setTab('active');
    setRecentOnly(false);
    setSort({ sortKey: 'title', sortDir: 'asc' });
    setFiltersOpen(false);
  };

  // Record status (left panel): Active, Recent additions or Archived. The one place to choose it.
  const chooseStatus = (status) => {
    setTab(status === 'archived' ? 'archived' : 'active');
    setRecentOnly(status === 'recent');
  };

  // A finished step is a toast; a failure is a window the person has to read (utils/toast.jsx says which is which).
  const showPageToast = (message, type = 'success') => (type === 'error' ? alertDialog(message, { title: 'Something went wrong' }) : toast(message, type));

  const activeFilterChips = [
    filterDepartment && { key: 'department', label: filterDepartment, remove: () => setFilterDepartment('') },
    filterCourse && { key: 'course', label: `Course: ${filterCourse.code}`, remove: () => setFilterCourse(null) },
    filterType && { key: 'type', label: typeLabel(filterType), remove: () => setFilterType('') },
    healthFilter && { key: 'health', label: HEALTH_FILTERS[healthFilter].label, remove: () => setHealthFilter('') },
    filterYear && { key: 'year', label: YEAR_LABELS[filterYear] || filterYear, remove: () => setFilterYear('') },
  ].filter(Boolean);

  const previewId = previewReference ? serverId(previewReference.id) : null;
  const loadPreviewCourses = React.useCallback(async (id) => {
    if (!id) { setPreviewCourses(null); return; }
    try {
      setPreviewCourses((await fetchJson(`/api/course-references/by-reference/${id}`)).courses || []);
    } catch {
      setPreviewCourses([]);
    }
  }, []);
  useEffect(() => { loadPreviewCourses(previewId); }, [previewId, loadPreviewCourses]);
  useEffect(() => { setCourseToAdd(filterCourse ? String(filterCourse.id) : ''); }, [previewId, filterCourse]);

  const fileUnderCourse = async (courseId, remove = false) => {
    if (!previewId || !courseId) return;
    setFiling(true);
    try {
      await fetchJson(remove ? `/api/course-references/${courseId}/${previewId}` : `/api/course-references/${courseId}`, remove
        ? { method: 'DELETE' }
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reference_id: previewId }) });
      await Promise.all([loadPreviewCourses(previewId), loadCourseTree(), loadCourseRefs(filterCourse)]);
      if (!remove) setCourseToAdd('');
      showPageToast(remove ? 'Removed from the course.' : 'Filed under the course.');
    } catch (err) {
      showPageToast(apiErrorMessage(err, 'The course was not updated.'), 'error');
    } finally {
      setFiling(false);
    }
  };

  const renderUsedInCourse = (courseCode) => {
    if (courseAssignments === null) {
      return <span key={courseCode} className={styles.courseChecking}>{courseCode}</span>;
    }

    const target = buildReferenceCourseTarget(courseCode, courseAssignments);
    if (target.kind === 'reviewable') {
      return (
        <Link
          key={courseCode}
          to={target.href}
          className={styles.courseLink}
          aria-label={`Open Assigned Course Offerings for ${courseCode}`}
        >
          {courseCode}
        </Link>
      );
    }

    return (
      <span
        key={courseCode}
        className={styles.courseUnavailable}
        title={target.message}
        aria-label={`${courseCode}: ${target.message}`}
      >
        <span>{courseCode}</span>
        <small>{target.message}</small>
      </span>
    );
  };

  /* ── Content ───────────────────────────────────────────────────────── */
  const content = (
    <div className={styles.container}>
      <div className={styles.discoveryWorkbench}>
        <div className={styles.discoveryTop}>
          <div className={styles.pageHeader}>
            <div>
              <h1 className={titleClass}>Reference Library</h1>
            </div>
            <div className={styles.headerActions} data-collapsible-buttons>
              {/* One Add: a single reference, or many from a CSV file (the old Bulk Upload). */}
              <AddChoice
                onOne={() => { setEditRef(null); setAddRefOpen(true); }}
                onMany={() => setUploadOpen(true)}
              />
              <HeaderButton onClick={() => setRequestsOpen(true)} title="Titles instructors asked the library for" icon={<BookOpen />}>
                Requests{pendingRequests ? ` (${pendingRequests})` : ''}
              </HeaderButton>
              {/* A once-in-a-while setting: an icon button, so the row reads as Add and Bulk Upload. A menu holding only
                  this would cost an extra click for nothing. */}
              <HeaderButton variant="icon" onClick={() => setRulesOpen(true)} icon={<Sliders />}
                aria-label="Reference rules" title={`Reference rules: recent = last ${rules.recencyYears} years. Change them for everyone`} />
            </div>
            <CatalogRulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)}
              onSaved={(saved) => { setRules(saved); showPageToast(`Reference rules saved for everyone: recent = last ${saved.recencyYears} years.`); }} />
          </div>

          {loadState.error && <div role="alert" style={{ color: 'var(--danger)', margin: '8px 0' }}>{loadState.error}</div>}

          <ReferenceUploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} onReview={handleBulkUpload} />

          {justImported && (
            <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', margin: '8px 0', padding: '10px 14px', borderRadius: 10, background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E3A8A', fontSize: 13 }}>
              <span>Showing the <strong>{justImported.size}</strong> reference{justImported.size === 1 ? '' : 's'} you just uploaded. Open any of them to check or edit it.</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setJustImported(null); setPage(1); }}>Show all references</button>
            </div>
          )}

          <div className={styles.toolbarRow}>
          <form className={styles.searchForm} role="search" onSubmit={(event) => event.preventDefault()}>
            <div className={styles.searchInputWrap}>
              <label className={styles.visuallyHidden} htmlFor="reference-search">Search references</label>
              <input
                id="reference-search"
                className={styles.searchInput}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title, author, ISBN, publisher, ID, or keyword"
              />
              {query && (
                <button className={styles.clearSearch} type="button" onClick={() => setQuery('')} aria-label="Clear search">
                  <X size={16} />
                </button>
              )}
              <Search size={16} aria-hidden="true" className={styles.searchIcon} />
            </div>
          </form>
            <div className={styles.toolbarRight}>
              {/* Under 1100px the filter panel is a drawer: this opens it. */}
              {layoutMode !== 'courses' && (
                <>
                  {hasDiscoveryCriteria && <button className={`${styles.resetButton} ${styles.narrowOnly}`} type="button" onClick={resetDiscovery}><RotateCcw size={12} /> Reset</button>}
                  <button className={`btn btn-secondary ${styles.filterToggle}`} type="button" onClick={() => (filtersOpen ? closeFilters() : setFiltersOpen(true))}
                    aria-expanded={filtersOpen} aria-label="Show/hide filters" title="Show/hide filters">
                    <Filter size={16} /> Filters{appliedFilterCount > 0 ? ` (${appliedFilterCount})` : ''}
                  </button>
                </>
              )}
              {/* Two different screens, so each button says which: the reference table, or one card per course. */}
              <div className={cards.layoutToggles}>
                <button type="button" className={`${cards.toggleBtn} ${layoutMode === 'list' ? cards.active : ''}`} onClick={() => setLayoutMode('list')} aria-pressed={layoutMode === 'list'} aria-label="References (table)" title="References" style={SWITCH_BTN}><List size={16} aria-hidden="true" /></button>
                <button type="button" className={`${cards.toggleBtn} ${layoutMode === 'courses' ? cards.active : ''}`} onClick={() => setLayoutMode('courses')} aria-pressed={layoutMode === 'courses'} aria-label="Courses (cards)" title="Courses" style={SWITCH_BTN}><Grid size={16} aria-hidden="true" /></button>
              </div>
            </div>
          </div>
        </div>

      {filtersOpen && <button type="button" className={styles.filterBackdrop} onClick={closeFilters} aria-label="Close filters" />}
      {viewRef && <button type="button" className={`${styles.previewBackdrop} ${previewClosing ? styles.closing : ''}`} onClick={handleClose} aria-label="Close reference preview" />}

        <div className={`${styles.discoveryLayout} ${layoutMode === 'courses' ? styles.coursesMode : ''}`}>
        {/* Row 1 of the grid, over the table column only (its edges line up with the table's); the filter panel and
            the preview sit in row 2, so their tops line up with the table's. */}
        {layoutMode !== 'courses' && (health.total > 0 || activeFilterChips.length > 0) && (
          <div className={styles.noticeStrip}>
            {health.total > 0 && (health.needAttention === 0 ? (
              <div role="status" className={`${styles.healthNotice} ${styles.healthNoticeGood}`}>Every active reference is in good order.</div>
            ) : (
              <div role="status" className={styles.healthNotice}>
                <AlertTriangle size={16} aria-hidden="true" className={styles.healthIcon} />
                <strong>{health.needAttention} of {health.total} need attention</strong>
                <span className={styles.healthParts}>
                  {[
                    health.unavailable && { key: 'unavailable', label: `${health.unavailable} not available` },
                    health.outdated && { key: 'outdated', label: `${health.outdated} outdated` },
                    // The one part with a filter of its own: Publication year → Unknown year.
                    health.noYear && { key: 'noYear', label: `${health.noYear} no year`, on: tab === 'active' && filterYear === 'unknown',
                      toggle: () => { chooseStatus('active'); setFilterYear(current => (current === 'unknown' ? '' : 'unknown')); } },
                    health.noIsbn && { key: 'noIsbn', label: `${health.noIsbn} no ISBN` },
                    health.badIsbn && { key: 'badIsbn', label: `${health.badIsbn} ISBN not valid` },
                    health.noLink && { key: 'noLink', label: `${health.noLink} no link` },
                  ].filter(Boolean).map(part => (part.toggle ? part : { ...part, on: tab === 'active' && healthFilter === part.key,
                    toggle: () => { chooseStatus('active'); setHealthFilter(current => (current === part.key ? '' : part.key)); } }))
                  .map(part => (part.toggle ? (
                    <button key={part.key} type="button" className={`${styles.healthChip} ${part.on ? styles.healthChipOn : ''}`} aria-pressed={part.on}
                      onClick={part.toggle} title={part.on ? 'Show all again' : 'Show only these'}>{part.label}</button>
                  ) : (
                    <span key={part.key} className={styles.healthPart}>{part.label}</span>
                  )))}
                </span>
              </div>
            ))}
            {activeFilterChips.length > 0 && (
              <div className={styles.activeFilters} aria-label="Active filters">
                <span className={styles.activeFiltersLabel}>Active filters</span>
                {activeFilterChips.map(filter => (
                  <button key={filter.key} type="button" className={styles.activeFilterChip} onClick={filter.remove} aria-label={`Remove ${filter.label} filter`}>
                    <span>{filter.label}</span><X size={12} />
                  </button>
                ))}
                <button className={styles.resetButton} type="button" onClick={resetDiscovery}>Reset all</button>
              </div>
            )}
          </div>
        )}
        <aside data-focus-inset className={`${styles.facetRail} ${filtersOpen ? styles.filterDrawer : ''} ${filtersClosing ? styles.closing : ''}`} aria-label="Reference filters">
          <div className={styles.facetHeader}>
            {filtersOpen && <button className={`${styles.drawerClose} app-icon-close`} type="button" onClick={closeFilters} aria-label="Close filters"><X size={16} /></button>}
          </div>

          <div className={styles.facetGroup}>
            <h3 className={styles.facetGroupTitle}>Department / Program / Course</h3>
            {treeLoading && <Loading label="Loading the courses…">{[78, 64, 70].map((w, i) => <Bone key={i} w={`${w}%`} h={28} style={{ margin: '4px 0' }} />)}</Loading>}
            {!treeLoading && courseTree.length === 0 && <p className={styles.facetEmpty}>{treeError ? 'The courses could not be loaded' : 'No courses yet'}</p>}
            {courseTree.map(dept => (
              <React.Fragment key={dept.id}>
                <button className={`${styles.facetOption} ${openDept === String(dept.id) ? styles.facetOptionActive : ''}`} type="button" aria-expanded={openDept === String(dept.id)}
                  onClick={() => setOpenDept(current => (current === String(dept.id) ? '' : String(dept.id)))}>
                  <span>{dept.name}</span><span className={styles.facetCount}>{dept.programs.length}</span>
                </button>
                {openDept === String(dept.id) && dept.programs.map(program => (
                  <React.Fragment key={program.id}>
                    <button className={styles.facetOption} style={{ paddingLeft: 18 }} type="button" aria-expanded={openProgram === String(program.id)}
                      onClick={() => setOpenProgram(current => (current === String(program.id) ? '' : String(program.id)))}>
                      <span>{program.name}</span><span className={styles.facetCount}>{program.courses.length}</span>
                    </button>
                    {openProgram === String(program.id) && program.courses.map(course => {
                      const on = filterCourse?.id === course.id;
                      return (
                        <button key={course.id} className={`${styles.facetOption} ${on ? styles.facetOptionActive : ''}`} style={{ paddingLeft: 32 }} type="button" aria-pressed={on}
                          title={course.title} onClick={() => setFilterCourse(on ? null : { id: course.id, code: course.code })}>
                          <span>{course.code}</span><span className={styles.facetCount}>{course.references}</span>
                        </button>
                      );
                    })}
                  </React.Fragment>
                ))}
              </React.Fragment>
            ))}
          </div>

          <div className={styles.facetGroup}>
            <h3 className={styles.facetGroupTitle}>Reference type</h3>
            {loadState.loading && <Loading label="Loading the filters…">{[70, 55, 62, 48].slice(0, 4).map((w, i) => <Bone key={i} w={`${w}%`} h={28} style={{ margin: '4px 0' }} />)}</Loading>}
            {facets.types.filter(item => item.count > 0 || filterType === item.value).map(item => <button key={item.value} className={`${styles.facetOption} ${filterType === item.value ? styles.facetOptionActive : ''}`} type="button" aria-pressed={filterType === item.value} onClick={() => setFilterType(current => current === item.value ? '' : item.value)}><span>{typeLabel(item.value)}</span><span className={styles.facetCount}>{item.count}</span></button>)}
          </div>

          <div className={styles.facetGroup}>
            <h3 className={styles.facetGroupTitle}>Publication year</h3>
            {loadState.loading && <Loading label="Loading the filters…">{[70, 55, 62, 48].slice(0, 3).map((w, i) => <Bone key={i} w={`${w}%`} h={28} style={{ margin: '4px 0' }} />)}</Loading>}
            {/* An option with nothing under it narrows nothing: hidden unless it is the one selected. */}
            {facets.years.filter(item => item.count > 0 || filterYear === item.value).map(item => <button key={item.value} className={`${styles.facetOption} ${filterYear === item.value ? styles.facetOptionActive : ''}`} type="button" aria-pressed={filterYear === item.value} onClick={() => setFilterYear(current => current === item.value ? '' : item.value)}><span>{YEAR_LABELS[item.value]}</span><span className={styles.facetCount}>{item.count}</span></button>)}
          </div>

          <div className={styles.facetGroup}>
            <h3 className={styles.facetGroupTitle}>Record status</h3>
            <button className={`${styles.facetOption} ${tab === 'active' && !recentOnly ? styles.facetOptionActive : ''}`} type="button" aria-pressed={tab === 'active' && !recentOnly} onClick={() => chooseStatus('active')}><span>Active</span><span className={styles.facetCount}>{loadState.loading ? <Bone w={14} h={10} style={{ display: 'inline-block' }} /> : activeRefs.length}</span></button>
            <button className={`${styles.facetOption} ${tab === 'active' && recentOnly ? styles.facetOptionActive : ''}`} type="button" aria-pressed={tab === 'active' && recentOnly} onClick={() => chooseStatus('recent')}><span>Recent additions</span><span className={styles.facetCount}>{loadState.loading ? <Bone w={14} h={10} style={{ display: 'inline-block' }} /> : recentCount}</span></button>
            {(archivedRefs.length > 0 || tab === 'archived') && <button className={`${styles.facetOption} ${tab === 'archived' ? styles.facetOptionActive : ''}`} type="button" aria-pressed={tab === 'archived'} onClick={() => chooseStatus('archived')}><span>Archived</span><span className={styles.facetCount}>{archivedRefs.length}</span></button>}
          </div>
        </aside>

        <section data-focus-inset className={styles.resultsPane} aria-label="Reference results">
          {layoutMode === 'courses' ? (
            treeLoading ? (
              <Loading label="Loading the courses…">
                <div className={styles.courseGrid}>
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className={styles.courseCard} aria-hidden="true" style={{ cursor: 'default' }}>
                      <span className={styles.courseCardTop}><Bone w={72} h={18} /></span>
                      <Bone w="80%" h={14} />
                      <Bone w="45%" h={12} />
                      <Bone w="65%" h={11} />
                    </div>
                  ))}
                </div>
              </Loading>
            ) : gridPrograms.length === 0 ? <p style={{ color: treeError ? 'var(--danger)' : 'var(--ink-muted)' }} role={treeError ? 'alert' : undefined}>{treeError ? 'The courses could not be loaded. Reload the page to try again.' : query.trim() ? 'No course matches the search.' : 'No course has a learning plan yet.'}</p> : (
              <div className={styles.courseSections}>
                <p className={styles.courseIntro}>Open a course to see its references.</p>
                {gridPrograms.map(program => (
                  <section key={program.id} aria-label={program.name} className={styles.courseProgramSection}>
                    <h3 className={styles.courseProgram}>{program.name} <span>{program.courses.length} course{program.courses.length === 1 ? '' : 's'}</span></h3>
                    <div className={styles.courseGrid}>
                      {program.courses.map(c => (
                        <button key={c.id} type="button" className={styles.courseCard} onClick={() => { setFilterCourse({ id: c.id, code: c.code }); setLayoutMode('list'); }}
                          aria-label={`${c.code} ${c.title}: ${c.references} references`}>
                          <span className={styles.courseCardTop}>
                            <span className={cards.cardCode}>{c.code}</span>
                            <ChevronRight size={16} aria-hidden="true" />
                          </span>
                          <span className={styles.courseCardTitle} title={c.title}>{c.title}</span>
                          <span className={styles.courseCardCount}><strong>{c.references}</strong> reference{c.references === 1 ? '' : 's'}</span>
                          <span className={styles.courseCardSplit}>{c.used} used in plans · {c.filed} filed by you</span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )
          ) : (<>
          <TableScrollRegion label="Reference Library" minWidth={0} className={`${styles.tableWrapper} app-table ${dt.card}`}>
            {loadState.loading && <Loading label="Loading the library…" />}
            <table ref={fit} className={dt.table} aria-busy={loadState.loading || undefined}>
              <thead><tr>{REFERENCE_LIBRARY_COLUMNS.map(column => <SortableTh key={column.key} col={column} sortKey={sort.sortKey} sortDir={sort.sortDir} onSort={handleSort} />)}</tr></thead>
              <tbody ref={setTbodyEl}>
                {pageResult.items.length > 0 ? pageResult.items.map(ref => (
                  <tr
                    key={ref.id}
                    className={`${styles.resultRow} ${(viewRef || paneShown) && previewReference?.id === ref.id ? styles.resultRowSelected : ''}`}
                    tabIndex={0}
                    aria-selected={Boolean(viewRef || paneShown) && previewReference?.id === ref.id}
                    onClick={() => setViewRef(ref)}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setViewRef(ref); } }}
                  >
                    <td className={columnClass('title')}><div className={styles.titleCell}><div className={styles.titleLine}><span className={styles.refTitle} title={ref.title}>{ref.title}</span>{unavailableReason(ref) && <span className={styles.issueBadge} title="Cannot be attached to a new plan">{unavailableReason(ref) === 'no copies left' ? 'No copies' : unavailableReason(ref).charAt(0).toUpperCase() + unavailableReason(ref).slice(1)}</span>}</div>{ref.filename && <span className={styles.refFilename}>{ref.filename}</span>}</div></td>
                    <td className={columnClass('authors')}><span className={styles.cellEllipsis} title={ref.authors || undefined}>{ref.authors || '—'}</span></td>
                    <td className={`${styles.cellNowrap} ${columnClass('type')}`}><span className={styles.typeBadge} title={typeLabel(ref.type)}>{shortTypeLabel(ref.type)}</span></td>
                    <td className={`${styles.cellNowrap} ${styles.yearCell} ${columnClass('year')}`}><span className={styles.yearInner}>{isReferenceDeprecated(ref, CURRENT_YEAR, rules.recencyYears) && <span className={styles.deprecatedMarker} role="img" title={`${rules.recencyYears} or more years old: outdated`} aria-label={`${rules.recencyYears} or more years old: outdated`} />}<span className={styles.yearValue}>{ref.year || '—'}</span></span></td>
                  </tr>
                )) : loadState.loading ? (
                  Array.from({ length: 8 }, (_, row) => (
                    <tr key={`sk-${row}`} aria-hidden="true">
                      {[90, 60, 50, 40].map((w, col) => <td key={col} className={columnClass(['title', 'authors', 'type', 'year'][col])}><Bone w={`${w}%`} h={14} /></td>)}
                    </tr>
                  ))
                ) : loadState.error ? (
                  // Not loaded: the error (above the table) is the answer, not "No references in the library yet".
                  <tr className={styles.emptyRow}>
                    <td colSpan={4}>
                      <div className={styles.emptyBlock} role="alert">
                        <div className={styles.emptyTitle}>The library could not be loaded</div>
                        <div className={styles.emptyHint}>{loadState.error}</div>
                        <button type="button" className={`btn btn-secondary ${styles.emptyAction}`} onClick={() => { setLoadState({ loading: true, error: '' }); reload(); }}>Try again</button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr className={styles.emptyRow}>
                    <td colSpan={4}>
                      <div className={styles.emptyBlock}>
                        <BookOpen size={24} strokeWidth={1.6} aria-hidden="true" className={styles.emptyIcon} />
                        <div className={styles.emptyTitle}>{hasDiscoveryCriteria ? 'No references match this search' : tab === 'archived' ? 'Nothing has been archived' : 'No references in the library yet'}</div>
                        <div className={styles.emptyHint}>{hasDiscoveryCriteria ? 'Change the search or the filters.' : tab === 'archived' ? 'References you archive are kept here and can be restored later.' : 'Use Add to enter one reference, or many at once from a CSV file.'}</div>
                        {(appliedFilterCount > 0 || recentOnly) && (
                          <button type="button" className={`btn btn-secondary ${styles.emptyAction}`} onClick={resetDiscovery}>Reset filters</button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </TableScrollRegion>

          <div className={styles.pagination}>
            {/* Before the first answer there is no count to give: a placeholder, not "0 of 0". A reload keeps the counts. */}
            {loadState.loading && pageResult.total === 0
              ? <span role="status"><Bone w={120} h={12} style={{ display: 'inline-block', verticalAlign: 'middle' }} /></span>
              : <span>Showing {pageResult.start}–{pageResult.end} of {pageResult.total}</span>}
            <div className={styles.paginationControls}>
              <button
                className={styles.paginationBtn}
                type="button"
                aria-label="Previous page"
                disabled={pageResult.page <= 1}
                onClick={() => setPage(pageResult.page - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              {loadState.loading && pageResult.total === 0
                ? <Bone w={64} h={12} style={{ display: 'inline-block', verticalAlign: 'middle' }} />
                : <span>Page {pageResult.page} of {pageResult.pageCount}</span>}
              <button
                className={styles.paginationBtn}
                type="button"
                aria-label="Next page"
                disabled={pageResult.page >= pageResult.pageCount}
                onClick={() => setPage(pageResult.page + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          </>)}
        </section>

        <aside className={`${styles.previewPane} ${viewRef ? styles.previewSheet : ''} ${previewClosing ? styles.closing : ''}`} aria-label="Reference preview">
          {previewReference ? (
            <>
              <div className={styles.previewHeader}><div className={styles.previewHeading}><h2 className={styles.previewTitle} title={previewReference.title}>{previewReference.title}</h2><div className={styles.previewId}><span className={styles.statusChip}>{previewReference.archived ? 'Archived' : 'Active'}</span></div></div><button className={`${styles.previewClose} app-icon-close`} type="button" onClick={handleClose} aria-label="Close reference preview"><X size={16} /></button></div>
              {isReferenceDeprecated(previewReference, CURRENT_YEAR, rules.recencyYears) && <div className={styles.warningBanner}>{`This reference is ${rules.recencyYears} years old or older and may need review.`}</div>}
              {(() => {
                // Only the fields that hold something. Half the rows used to read "Not provided" / "Not recorded",
                // which is noise; one link says what is missing and opens Edit to fill it in.
                const r = previewReference;
                const status = r.status || 'available';
                const fields = [
                  ['Author(s)', r.authors], ['Type', typeLabel(r.type)], ['ISBN', r.isbn], ['Year', r.year],
                  ['Publisher', r.publisher], ['Availability', status.charAt(0).toUpperCase() + status.slice(1)],
                  ['Copies', r.copies], ['Category', r.category], ['Date received', r.received],
                ];
                const shown = fields.filter(([, v]) => v != null && String(v).trim() !== '');
                const missing = fields.filter(([, v]) => v == null || String(v).trim() === '').map(([k]) => k);
                return (<>
                  <dl className={styles.previewMetadata}>
                    {shown.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}
                    {sanitizeUrl(r.link) && <><dt>Link</dt><dd><a href={sanitizeUrl(r.link)} target="_blank" rel="noopener noreferrer" className={styles.previewLink}>Open resource <ExternalLink size={13} aria-hidden="true" /></a></dd></>}
                  </dl>
                  {missing.length > 0 && (
                    <button type="button" className={styles.missingLink} title={`Not recorded: ${missing.join(', ')}`}
                      onClick={() => { setEditRef(r); setAddRefOpen(true); }}>
                      {`Add missing details (${missing.length})`}
                    </button>
                  )}
                </>);
              })()}
              {/* Everything about courses in one block: where it is filed, filing it somewhere else, and which plans use it. */}
              <section className={styles.previewCourses} aria-label="Courses">
                <h3 className={styles.previewSectionTitle}>Courses</h3>
                <div className={styles.courseLinks}>
                  {previewCourses === null
                    ? <Loading label="Loading the courses…"><span style={{ display: 'flex', gap: 6 }}><Bone w={64} h={22} style={{ borderRadius: 9999 }} /><Bone w={72} h={22} style={{ borderRadius: 9999 }} /></span></Loading>
                    : previewCourses.length === 0 ? <span className={styles.previewMuted}>Not filed under a course yet</span> : previewCourses.map(c => (
                    <span key={c.course_id} className={styles.courseChecking} title={c.course_title}>
                      {c.course_no}{' '}
                      <button type="button" className="app-icon-close" style={{ width: 18, height: 18, minHeight: 18, padding: 0 }} disabled={filing}
                        onClick={() => fileUnderCourse(c.course_id, true)} aria-label={`Remove from ${c.course_no}`}><X size={12} /></button>
                    </span>
                  ))}
                </div>
                {!previewReference.archived && (
                  <div className={styles.fileRow}>
                    <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                      <Select block clearable value={courseToAdd} onChange={(e) => setCourseToAdd(e.target.value)} placeholder="Course…" aria-label="Course to file this reference under">
                        {allCourses.filter(c => !(previewCourses || []).some(f => f.course_id === c.id)).map(c => <option key={c.id} value={String(c.id)}>{`${c.code} — ${c.title}`}</option>)}
                      </Select>
                    </div>
                    <button type="button" className="btn btn-secondary" disabled={!courseToAdd || filing} onClick={() => fileUnderCourse(Number(courseToAdd))}>Add</button>
                  </div>
                )}
                <p className={styles.previewMuted}>
                  Used in plans: {(previewReference.usedInCourses || []).length ? <span className={styles.courseLinks} style={{ display: 'inline-flex' }}>{previewReference.usedInCourses.map(renderUsedInCourse)}</span> : 'none yet'}
                </p>
              </section>
              <div className={styles.previewActions}>
                <button className="btn btn-primary" type="button" onClick={() => { setEditRef(previewReference); setAddRefOpen(true); }}><Edit2 size={14} /> Edit</button>
                {previewReference.archived ? (
                  <button className="btn btn-secondary" type="button" onClick={() => confirmUnarchive(previewReference)}><RotateCcw size={14} /> Restore</button>
                ) : (
                  <button className={`btn btn-secondary ${styles.rowActionDanger}`} type="button" onClick={() => archiveReference(previewReference)}><Archive size={14} /> Archive</button>
                )}
              </div>
            </>
          ) : <div className={styles.previewEmpty}><BookOpen size={22} strokeWidth={1.6} /><p>Select a reference to preview it.</p></div>}
        </aside>
        </div>
      </div>

      {importSource && (
        <ImportPreviewModal source={importSource} onClose={() => setImportSource(null)} onImported={handleImported} />
      )}
    </div>
  );

  const handleModalSaved = (result) => {
    reload();
    if (result?.message) showPageToast(result.message, result.type);
  };

  const handleModalError = (result) => {
    if (result?.message) showPageToast(result.message, result.type || 'error');
  };

  return (
    <>
      <SkeletonA
        header={<HeaderA role="Director of Libraries" />}
        content={content}
      />
      <AddReferenceModal
        show={addRefOpen}
        onClose={() => { setAddRefOpen(false); setRequestToAdd(null); }}
        refToEdit={editRef}
        prefill={requestPrefill}
        onSaved={async (result) => {
          handleModalSaved(result);
          // Added from a request: that request is answered with the new title, and its instructor is told.
          if (requestToAdd && result?.created?.reference_id) {
            try {
              await fetchJson(`/api/title-requests/${requestToAdd.id}/added`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reference_id: result.created.reference_id }) });
              toast('Added, and the instructor who asked is told.');
            } catch (err) {
              alertDialog(apiErrorMessage(err, 'The title was added, but the request was not marked answered.'), { title: 'Request not updated' });
            }
            loadRequests();
          }
        }}
        onError={handleModalError}
      />
      <TitleRequestsPanel
        open={requestsOpen}
        onClose={closeRequests}
        requests={titleRequests}
        error={titleRequestsError}
        onAdd={(request) => { closeRequests(); setEditRef(null); setRequestToAdd(request); setAddRefOpen(true); }}
        onDecline={declineRequest}
      />
    </>
  );
};

export default ReferenceLibrary;
