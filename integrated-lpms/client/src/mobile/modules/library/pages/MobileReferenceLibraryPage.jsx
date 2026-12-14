import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Filter,
  LayoutGrid,
  List,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {
  loadLibrary,
  loadReferenceTypes,
  serverId,
  setArchived,
} from '../../../../modules/submissions/utils/referenceStore.js';
import {
  getCatalogSettings,
  refreshCatalogSettings,
  typeLabel,
  unavailableReason,
} from '../../../../modules/submissions/utils/referenceCatalog.js';
import {
  healthIssues,
  healthSummary,
} from '../../../../modules/submissions/utils/referenceHealth.js';
import {
  checkReferenceColumns,
  csvRecordToRow,
} from '../../../../modules/submissions/utils/referenceImportRows.js';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import {
  MAX_CSV_BYTES,
  parseReferenceCsv,
} from '../../../../modules/submissions/utils/csvImport.js';
import {
  referenceLibraryColumns,
  sortRows,
} from '../../../../modules/submissions/utils/tableSort.js';
import {
  buildReferenceFacets,
  filterReferenceRecords,
  isReferenceDeprecated,
  paginateReferenceRecords,
} from '../../../../modules/submissions/utils/referenceDiscovery.js';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import {
  MobileAddEditReferenceSheet,
  MobileCatalogRulesSheet,
  MobileImportPreviewSheet,
  MobileReferenceUploadSheet,
  MobileTitleRequestsSheet,
} from '../components/MobileLibrarySheets.jsx';
import {
  MobileLibraryFiltersSheet,
  MobileReferenceDetailSheet,
} from '../components/MobileLibraryBrowseSheets.jsx';
import styles from '../styles/LibraryMobile.module.css';

const CURRENT_YEAR = new Date().getFullYear();

const HEALTH_FILTERS = {
  unavailable: { label: 'Not available', test: (issue) => issue.startsWith('Not available') },
  outdated: { label: 'Outdated', test: (issue) => issue.startsWith('Published') },
  noIsbn: { label: 'No ISBN', test: (issue) => issue === 'No ISBN' },
  badIsbn: { label: 'ISBN not valid', test: (issue) => issue === 'ISBN not valid' },
  noLink: { label: 'No link', test: (issue) => issue === 'No link' },
};

const YEAR_LABELS = {
  recent: 'Last 3 years',
  '2020s': '2020–2023',
  older: 'Before 2020',
  unknown: 'Unknown year',
};

const SORT_COLUMNS = referenceLibraryColumns().filter(
  (c) => c.key !== 'actions' && c.key !== 'id'
);

const shortTypeLabel = (type) => {
  const label = typeLabel(type);
  return label.match(/\(([^)]+)\)\s*$/)?.[1] || label;
};

const recordIds = (record) =>
  (record.sourceIds?.length ? record.sourceIds : [serverId(record.id)]).map(Number);

/**
 * Dedicated Mobile & Tablet Reference Library Repository (/library/references).
 * Full feature parity with desktop ReferenceLibrary.jsx adapted for phones and tablets.
 */
export function MobileReferenceLibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [references, setReferences] = useState([]);
  const [loadState, setLoadState] = useState({ loading: true, error: '' });
  const [courseAssignments, setCourseAssignments] = useState(null);

  // View mode: 'list' (References) | 'courses' (Courses grid)
  const [layoutMode, setLayoutMode] = useState('list');

  // Discovery, Filters & Pagination
  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const [tab, setTab] = useState('active');
  const [recentOnly, setRecentOnly] = useState(false);
  const [sort, setSort] = useState({ sortKey: 'title', sortDir: 'asc' });
  const [page, setPage] = useState(1);
  const pageSize = 12;

  // Course Tree & Filing
  const [courseTree, setCourseTree] = useState([]);
  const [treeLoading, setTreeLoading] = useState(true);
  const [treeError, setTreeError] = useState(false);
  const [filterCourse, setFilterCourse] = useState(null);
  const [courseRefIds, setCourseRefIds] = useState(null);

  // Catalog Rules
  const [rules, setRules] = useState(getCatalogSettings);

  // Title Requests
  const [titleRequests, setTitleRequests] = useState(null);
  const [titleRequestsError, setTitleRequestsError] = useState('');
  const [requestsOpen, setRequestsOpen] = useState(() => searchParams.get('requests') === '1');
  const [requestToAdd, setRequestToAdd] = useState(null);

  // Sheets & Modals
  const [addChoiceOpen, setAddChoiceOpen] = useState(false);
  const [addRefOpen, setAddRefOpen] = useState(false);
  const [editRef, setEditRef] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [importSource, setImportSource] = useState(null);
  const [justImported, setJustImported] = useState(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Selected reference detail sheet
  const [viewRefId, setViewRefId] = useState(null);
  const [previewCourses, setPreviewCourses] = useState(null);
  const [courseToAdd, setCourseToAdd] = useState('');
  const [filing, setFiling] = useState(false);

  // Load library + types
  const reload = useCallback(async () => {
    try {
      await loadReferenceTypes();
      setReferences(await loadLibrary());
      setLoadState({ loading: false, error: '' });
    } catch (err) {
      setLoadState({
        loading: false,
        error: apiErrorMessage(err, 'The reference library could not be loaded.'),
      });
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    let on = true;
    refreshCatalogSettings(fetchJson).then((latest) => {
      if (on) setRules(latest);
    });
    return () => {
      on = false;
    };
  }, []);

  const loadRequests = useCallback(
    () =>
      fetchJson('/api/title-requests')
        .then((data) => {
          setTitleRequests(data?.requests || []);
          setTitleRequestsError('');
        })
        .catch((err) => {
          setTitleRequests((prev) => prev || []);
          setTitleRequestsError(apiErrorMessage(err, 'Title requests could not be loaded.'));
        }),
    []
  );

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const loadCourseTree = useCallback(
    () =>
      fetchJson('/api/course-references/tree')
        .then((data) => {
          setCourseTree(data.departments || []);
          setTreeError(false);
        })
        .catch(() => {
          setCourseTree([]);
          setTreeError(true);
        })
        .finally(() => setTreeLoading(false)),
    []
  );

  useEffect(() => {
    loadCourseTree();
  }, [loadCourseTree]);

  const loadCourseRefs = useCallback(async (course) => {
    if (!course) {
      setCourseRefIds(null);
      return;
    }
    try {
      const data = await fetchJson(`/api/course-references/${course.id}`);
      setCourseRefIds(new Set((data.references || []).map((r) => r.reference_id)));
    } catch {
      setCourseRefIds(new Set());
    }
  }, []);

  useEffect(() => {
    loadCourseRefs(filterCourse);
  }, [filterCourse, loadCourseRefs]);

  useEffect(() => {
    let mounted = true;
    fetchJson('/api/assignments?limit=1000')
      .then((response) => {
        if (!mounted) return;
        const rows = Array.isArray(response)
          ? response
          : response?.data || response?.rows || [];
        setCourseAssignments(rows);
      })
      .catch(() => {
        if (mounted) setCourseAssignments([]);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Derived data
  const activeRefs = useMemo(() => references.filter((r) => !r.archived), [references]);
  const archivedRefs = useMemo(() => references.filter((r) => r.archived), [references]);
  const health = useMemo(
    () => healthSummary(activeRefs, { years: rules.recencyYears, currentYear: CURRENT_YEAR }),
    [activeRefs, rules.recencyYears]
  );

  const allCourses = useMemo(() => {
    const byId = new Map();
    courseTree.forEach((d) =>
      d.programs.forEach((p) =>
        p.courses.forEach((c) => {
          if (!byId.has(c.id)) byId.set(c.id, c);
        })
      )
    );
    return [...byId.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [courseTree]);

  const gridPrograms = useMemo(() => {
    const words = query.trim().toLowerCase();
    return courseTree
      .flatMap((d) => d.programs)
      .map((program) => ({
        ...program,
        courses: words
          ? program.courses.filter((c) => `${c.code} ${c.title}`.toLowerCase().includes(words))
          : program.courses,
      }))
      .filter((program) => program.courses.length > 0);
  }, [courseTree, query]);

  const facetSource = useMemo(
    () =>
      filterReferenceRecords(references, {
        query,
        searchField: 'all',
        tab,
        recentOnly,
        currentYear: CURRENT_YEAR,
      }),
    [references, query, tab, recentOnly]
  );

  const facets = useMemo(
    () => buildReferenceFacets(facetSource, CURRENT_YEAR),
    [facetSource]
  );

  const recentCount = useMemo(
    () =>
      filterReferenceRecords(references, {
        tab: 'active',
        recentOnly: true,
        currentYear: CURRENT_YEAR,
      }).length,
    [references]
  );

  const filtered = useMemo(() => {
    if (justImported) {
      return references.filter((record) =>
        recordIds(record).some((id) => justImported.has(id))
      );
    }
    let rows = filterReferenceRecords(references, {
      query,
      searchField: 'all',
      type: filterType,
      yearRange: filterYear,
      tab,
      recentOnly,
      currentYear: CURRENT_YEAR,
    });
    if (HEALTH_FILTERS[healthFilter]) {
      rows = rows.filter((record) =>
        healthIssues(record, { years: rules.recencyYears, currentYear: CURRENT_YEAR }).some(
          HEALTH_FILTERS[healthFilter].test
        )
      );
    }
    if (!filterCourse || !courseRefIds) return rows;
    return rows.filter((record) => recordIds(record).some((id) => courseRefIds.has(id)));
  }, [
    references,
    query,
    filterType,
    filterYear,
    tab,
    recentOnly,
    healthFilter,
    rules.recencyYears,
    filterCourse,
    courseRefIds,
    justImported,
  ]);

  const sortedReferences = useMemo(
    () => sortRows(filtered, SORT_COLUMNS, sort.sortKey, sort.sortDir),
    [filtered, sort]
  );

  const pageResult = useMemo(
    () => paginateReferenceRecords(sortedReferences, page, pageSize),
    [sortedReferences, page, pageSize]
  );

  useEffect(() => {
    setPage(1);
  }, [query, filterType, filterYear, filterCourse, healthFilter, tab, recentOnly, sort]);

  const selectedRef = useMemo(
    () => (viewRefId ? references.find((r) => r.id === viewRefId) || null : null),
    [references, viewRefId]
  );
  const previewServerId = selectedRef ? serverId(selectedRef.id) : null;

  const loadPreviewCourses = useCallback(async (id) => {
    if (!id) {
      setPreviewCourses(null);
      return;
    }
    try {
      const res = await fetchJson(`/api/course-references/by-reference/${id}`);
      setPreviewCourses(res.courses || []);
    } catch {
      setPreviewCourses([]);
    }
  }, []);

  useEffect(() => {
    loadPreviewCourses(previewServerId);
  }, [previewServerId, loadPreviewCourses]);

  useEffect(() => {
    setCourseToAdd(filterCourse ? String(filterCourse.id) : '');
  }, [previewServerId, filterCourse]);

  // Handlers
  const chooseStatus = (statusKey) => {
    setTab(statusKey === 'archived' ? 'archived' : 'active');
    setRecentOnly(statusKey === 'recent');
  };

  const resetDiscovery = (closeSheet = true) => {
    setQuery('');
    setFilterCourse(null);
    setFilterType('');
    setFilterYear('');
    setHealthFilter('');
    setTab('active');
    setRecentOnly(false);
    setSort({ sortKey: 'title', sortDir: 'asc' });
    if (closeSheet) setFiltersOpen(false);
  };

  const handleBulkUpload = async (file) => {
    if (file.size > MAX_CSV_BYTES) throw new Error('The CSV file is larger than 2 MB.');
    let records;
    try {
      records = parseReferenceCsv(await file.text());
    } catch (err) {
      throw new Error(apiErrorMessage(err, 'The CSV file could not be read. Check its format.'));
    }
    if (records.length === 0) throw new Error('The CSV file has no rows under its header.');
    const columns = checkReferenceColumns(Object.keys(records[0]));
    if (columns.problem) throw new Error(columns.problem);
    const rows = records.map(csvRecordToRow);
    setImportSource({ title: `Import ${file.name}`, rows, kind: 'csv' });
  };

  const handleImported = (result) => {
    reload();
    const ids = (result?.rows || [])
      .filter((r) => r.status === 'created' && r.referenceId)
      .map((r) => Number(r.referenceId));
    if (ids.length) {
      setJustImported(new Set(ids));
      setPage(1);
    }
    mobileToast(`Imported ${result.created} of ${result.total} row(s).`);
  };

  const handleArchive = async (record) => {
    try {
      await setArchived(record, true);
      await reload();
      setViewRefId(null);
      mobileToast(`Archived "${record.title}".`);
    } catch (err) {
      mobileToast(apiErrorMessage(err, 'The reference was not archived.'), 'error');
    }
  };

  const handleRestore = async (record) => {
    try {
      await setArchived(record, false);
      await reload();
      setViewRefId(null);
      if (archivedRefs.length <= 1) setTab('active');
      mobileToast(`Restored "${record.title}".`);
    } catch (err) {
      mobileToast(apiErrorMessage(err, 'The reference was not restored.'), 'error');
    }
  };

  const handleFileUnderCourse = async (courseId, remove = false) => {
    if (!previewServerId || !courseId) return;
    setFiling(true);
    try {
      await fetchJson(
        remove
          ? `/api/course-references/${courseId}/${previewServerId}`
          : `/api/course-references/${courseId}`,
        remove
          ? { method: 'DELETE' }
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reference_id: previewServerId }),
            }
      );
      await Promise.all([
        loadPreviewCourses(previewServerId),
        loadCourseTree(),
        loadCourseRefs(filterCourse),
      ]);
      if (!remove) setCourseToAdd('');
      mobileToast(remove ? 'Removed from course.' : 'Filed under course.');
    } catch (err) {
      mobileToast(apiErrorMessage(err, 'Could not update course filing.'), 'error');
    } finally {
      setFiling(false);
    }
  };

  const closeRequests = () => {
    setRequestsOpen(false);
    if (searchParams.get('requests')) {
      setSearchParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.delete('requests');
          return next;
        },
        { replace: true }
      );
    }
  };

  const declineRequest = async (request, reason) => {
    try {
      await fetchJson(`/api/title-requests/${request.id}/declined`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      await loadRequests();
      mobileToast('Request declined.');
      return true;
    } catch (err) {
      mobileToast(apiErrorMessage(err, 'Request was not declined.'), 'error');
      return false;
    }
  };

  const pendingRequests = (titleRequests || []).filter((r) => r.status === 'pending').length;
  const requestPrefill = useMemo(
    () => (requestToAdd ? { title: requestToAdd.title, authors: requestToAdd.authors || '' } : null),
    [requestToAdd]
  );

  const appliedFilterCount = [
    filterType,
    filterYear,
    filterCourse,
    tab === 'archived' ? 'archived' : '',
    recentOnly ? 'recent' : '',
  ].filter(Boolean).length;

  const activeFilterChips = [
    filterCourse && {
      key: 'course',
      label: `Course: ${filterCourse.code}`,
      remove: () => setFilterCourse(null),
    },
    filterType && {
      key: 'type',
      label: typeLabel(filterType),
      remove: () => setFilterType(''),
    },
    healthFilter && {
      key: 'health',
      label: HEALTH_FILTERS[healthFilter].label,
      remove: () => setHealthFilter(''),
    },
    filterYear && {
      key: 'year',
      label: YEAR_LABELS[filterYear] || filterYear,
      remove: () => setFilterYear(''),
    },
    tab === 'archived' && {
      key: 'archived',
      label: 'Archived',
      remove: () => setTab('active'),
    },
    recentOnly && {
      key: 'recent',
      label: 'Recent additions',
      remove: () => setRecentOnly(false),
    },
  ].filter(Boolean);

  const healthParts = [
    health.unavailable && { key: 'unavailable', label: `${health.unavailable} not available` },
    health.outdated && { key: 'outdated', label: `${health.outdated} outdated` },
    health.noYear && {
      key: 'noYear',
      label: `${health.noYear} no year`,
      on: tab === 'active' && filterYear === 'unknown',
      toggle: () => {
        chooseStatus('active');
        setFilterYear((c) => (c === 'unknown' ? '' : 'unknown'));
      },
    },
    health.noIsbn && { key: 'noIsbn', label: `${health.noIsbn} no ISBN` },
    health.badIsbn && { key: 'badIsbn', label: `${health.badIsbn} invalid ISBN` },
    health.noLink && { key: 'noLink', label: `${health.noLink} no link` },
  ]
    .filter(Boolean)
    .map((part) =>
      part.toggle
        ? part
        : {
            ...part,
            on: tab === 'active' && healthFilter === part.key,
            toggle: () => {
              chooseStatus('active');
              setHealthFilter((c) => (c === part.key ? '' : part.key));
            },
          }
    );

  return (
    <MobileShell
      title="Reference Library"
      subtitle="Manage catalog titles, course filings, and instructor requests."
    >
      <div className={styles.pageStack}>
        {/* Primary Actions Row */}
        <div className={styles.actionRow}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            style={{ flex: 1 }}
            onClick={() => setAddChoiceOpen(true)}
          >
            <Plus size={17} aria-hidden="true" />
            <span>Add</span>
          </button>

          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary}`}
            style={{ flex: 1.2 }}
            onClick={() => setRequestsOpen(true)}
          >
            <BookOpen size={16} aria-hidden="true" />
            <span>Requests</span>
            {pendingRequests > 0 && <span className={styles.badgeCount}>{pendingRequests}</span>}
          </button>

          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => setRulesOpen(true)}
            aria-label="Reference rules"
            title={`Reference rules (recent = last ${rules.recencyYears} years)`}
          >
            <SlidersHorizontal size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Mode Switcher: References vs Courses */}
        <div className={styles.segmentedBar} role="tablist" aria-label="Library view">
          <button
            type="button"
            role="tab"
            aria-selected={layoutMode === 'list'}
            className={`${styles.segTab} ${layoutMode === 'list' ? styles.segTabActive : ''}`}
            onClick={() => setLayoutMode('list')}
          >
            <List size={16} aria-hidden="true" />
            <span>References</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={layoutMode === 'courses'}
            className={`${styles.segTab} ${layoutMode === 'courses' ? styles.segTabActive : ''}`}
            onClick={() => setLayoutMode('courses')}
          >
            <LayoutGrid size={16} aria-hidden="true" />
            <span>Courses</span>
          </button>
        </div>

        {/* Search + Filter Button */}
        <div className={styles.actionRow}>
          <div className={styles.searchWrap} style={{ flex: 1 }}>
            <span className={styles.searchIcon} aria-hidden="true">
              <Search size={17} />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                layoutMode === 'courses'
                  ? 'Search course code or title…'
                  : 'Search title, author, ISBN, publisher…'
              }
              aria-label="Search references"
            />
            {query && (
              <button
                type="button"
                className={styles.searchClearBtn}
                onClick={() => setQuery('')}
                aria-label="Clear search"
              >
                <X size={17} aria-hidden="true" />
              </button>
            )}
          </div>

          {layoutMode === 'list' && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={() => setFiltersOpen(true)}
              aria-label="Open filters"
            >
              <Filter size={16} aria-hidden="true" />
              <span>{appliedFilterCount > 0 ? `(${appliedFilterCount})` : 'Filter'}</span>
            </button>
          )}
        </div>

        {loadState.error && <MobileAlert tone="error">{loadState.error}</MobileAlert>}

        {justImported && (
          <MobileAlert tone="info">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span>
                Showing the <strong>{justImported.size}</strong> recently imported reference
                {justImported.size === 1 ? '' : 's'}. Tap any card to edit details.
              </span>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                style={{ alignSelf: 'flex-start' }}
                onClick={() => {
                  setJustImported(null);
                  setPage(1);
                }}
              >
                Show all references
              </button>
            </div>
          </MobileAlert>
        )}

        {/* Catalog Health Strip (References View) */}
        {layoutMode === 'list' && health.total > 0 && (
          health.needAttention === 0 ? (
            <div role="status" className={`${styles.healthCard} ${styles.healthCardGood}`}>
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>Every active reference is in good order.</span>
            </div>
          ) : (
            <div role="status" className={styles.healthCard}>
              <div className={styles.healthHeader}>
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  {health.needAttention} of {health.total} need attention
                </span>
              </div>
              <div className={styles.chipWrap}>
                {healthParts.map((part) => (
                  <button
                    key={part.key}
                    type="button"
                    aria-pressed={part.on}
                    className={`${styles.healthChip} ${part.on ? styles.healthChipOn : ''}`}
                    onClick={part.toggle}
                  >
                    {part.label}
                  </button>
                ))}
              </div>
            </div>
          )
        )}

        {/* Active Filter Chips */}
        {layoutMode === 'list' && activeFilterChips.length > 0 && (
          <div className={styles.chipWrap} aria-label="Active filters">
            {activeFilterChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                className={styles.activeFilterChip}
                onClick={chip.remove}
                aria-label={`Remove ${chip.label} filter`}
              >
                <span>{chip.label}</span>
                <X size={14} aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
              onClick={resetDiscovery}
            >
              Reset all
            </button>
          </div>
        )}

        {/* Courses View */}
        {layoutMode === 'courses' ? (
          treeLoading ? (
            <MCardSkeleton count={4} label="Loading courses…" />
          ) : treeError ? (
            <MobileAlert tone="error">
              The courses could not be loaded. Reload the page to try again.
            </MobileAlert>
          ) : gridPrograms.length === 0 ? (
            <div className={styles.emptyBox}>
              <span className={styles.emptyIcon} aria-hidden="true">
                <BookOpen size={22} />
              </span>
              <h3 className={styles.emptyTitle}>
                {query.trim() ? 'No matching courses' : 'No courses found'}
              </h3>
              <p className={styles.emptyHint}>
                {query.trim()
                  ? 'Try another course code or title.'
                  : 'Courses with learning plans appear here.'}
              </p>
            </div>
          ) : (
            gridPrograms.map((program) => (
              <section key={program.id} className={styles.sectionBlock}>
                <h3 className={styles.programHeading}>
                  <span>{program.name}</span>
                  <span className={`${styles.pill} ${styles.pillNeutral} ${styles.pillNoWrap}`}>
                    {program.courses.length} course{program.courses.length === 1 ? '' : 's'}
                  </span>
                </h3>
                <div className={styles.cardGrid}>
                  {program.courses.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`${styles.card} ${styles.cardButton}`}
                      onClick={() => {
                        setFilterCourse({ id: c.id, code: c.code });
                        setLayoutMode('list');
                      }}
                    >
                      <div className={styles.cardTopRow}>
                        <span className={styles.courseCode}>{c.code}</span>
                        <ChevronRight size={18} color="var(--m-ink-faint)" aria-hidden="true" />
                      </div>
                      <div className={styles.refTitle}>{c.title}</div>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--m-ink-soft)' }}>
                        {c.references} reference{c.references === 1 ? '' : 's'}
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--m-ink-muted)' }}>
                        {c.used} used in plans · {c.filed} filed by you
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ))
          )
        ) : (
          /* References List View */
          <>
            {loadState.loading ? (
              <MCardSkeleton count={4} label="Loading reference library…" />
            ) : pageResult.items.length === 0 ? (
              <div className={styles.emptyBox}>
                <span className={styles.emptyIcon} aria-hidden="true">
                  <BookOpen size={22} />
                </span>
                <h3 className={styles.emptyTitle}>
                  {appliedFilterCount > 0 || query || healthFilter
                    ? 'No matching references'
                    : tab === 'archived'
                      ? 'No archived references'
                      : 'No references in the library yet'}
                </h3>
                <p className={styles.emptyHint}>
                  {appliedFilterCount > 0 || query || healthFilter
                    ? 'Adjust your search query or filters to see more titles.'
                    : tab === 'archived'
                      ? 'References you archive are stored here and can be restored anytime.'
                      : 'Tap Add above to enter one reference or upload a CSV batch.'}
                </p>
                {(appliedFilterCount > 0 || query || healthFilter) && (
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSm}`}
                    onClick={resetDiscovery}
                  >
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className={styles.cardGrid}>
                  {pageResult.items.map((ref) => {
                    const outdated = isReferenceDeprecated(ref, CURRENT_YEAR, rules.recencyYears);
                    const unavail = unavailableReason(ref);
                    return (
                      <button
                        key={ref.id}
                        type="button"
                        className={`${styles.card} ${styles.cardButton}`}
                        onClick={() => setViewRefId(ref.id)}
                      >
                        <div className={styles.cardTopRow}>
                          <div className={styles.refTitle} style={{ flex: 1 }}>
                            {ref.title}
                          </div>
                          <ChevronRight
                            size={18}
                            color="var(--m-ink-faint)"
                            style={{ flexShrink: 0, marginTop: 2 }}
                            aria-hidden="true"
                          />
                        </div>

                        <div className={styles.refAuthors}>{ref.authors || 'No author listed'}</div>

                        <div className={styles.pillRow}>
                          <span className={`${styles.pill} ${styles.pillNeutral}`}>
                            {shortTypeLabel(ref.type)}
                          </span>
                          <span className={`${styles.pill} ${styles.pillNeutral}`}>
                            {ref.year || 'No year'}
                          </span>
                          {outdated && (
                            <span className={`${styles.pill} ${styles.pillDanger}`}>Outdated</span>
                          )}
                          {unavail && (
                            <span className={`${styles.pill} ${styles.pillWarn}`}>
                              {unavail === 'no copies left'
                                ? 'No copies'
                                : unavail.charAt(0).toUpperCase() + unavail.slice(1)}
                            </span>
                          )}
                          {ref.archived && (
                            <span className={`${styles.pill} ${styles.pillNeutral}`}>Archived</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Pagination Bar */}
                <div className={styles.paginationBar}>
                  <span>
                    {pageResult.start}–{pageResult.end} of {pageResult.total}
                  </span>
                  <div className={styles.paginationControls}>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      aria-label="Previous page"
                      disabled={pageResult.page <= 1}
                      onClick={() => setPage(pageResult.page - 1)}
                    >
                      <ChevronLeft size={18} aria-hidden="true" />
                    </button>
                    <span style={{ fontWeight: 600, color: 'var(--m-ink)' }}>
                      {pageResult.page} / {pageResult.pageCount}
                    </span>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      aria-label="Next page"
                      disabled={pageResult.page >= pageResult.pageCount}
                      onClick={() => setPage(pageResult.page + 1)}
                    >
                      <ChevronRight size={18} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* Add Choice BottomSheet */}
      <BottomSheet
        open={addChoiceOpen}
        onClose={() => setAddChoiceOpen(false)}
        title="Add References"
        subtitle="Add a single title or upload a CSV file"
      >
        <div className={styles.sheetActionList}>
          <button
            type="button"
            className={styles.sheetActionItem}
            onClick={() => {
              setAddChoiceOpen(false);
              setEditRef(null);
              setRequestToAdd(null);
              setAddRefOpen(true);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Plus size={19} aria-hidden="true" />
              <span>
                One reference
                <span className={styles.sheetActionDesc}>Enter details with ISBN lookup</span>
              </span>
            </span>
            <ChevronRight size={18} color="var(--m-ink-faint)" aria-hidden="true" />
          </button>

          <button
            type="button"
            className={styles.sheetActionItem}
            onClick={() => {
              setAddChoiceOpen(false);
              setUploadOpen(true);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Upload size={19} aria-hidden="true" />
              <span>
                Several at once (CSV)
                <span className={styles.sheetActionDesc}>Bulk upload &amp; dry-run preview</span>
              </span>
            </span>
            <ChevronRight size={18} color="var(--m-ink-faint)" aria-hidden="true" />
          </button>
        </div>
      </BottomSheet>

      {/* Modals & Sheets */}
      <MobileAddEditReferenceSheet
        open={addRefOpen}
        onClose={() => {
          setAddRefOpen(false);
          setRequestToAdd(null);
        }}
        refToEdit={editRef}
        prefill={requestPrefill}
        onSaved={async (result) => {
          reload();
          if (result?.message) mobileToast(result.message);
          if (requestToAdd && result?.created?.reference_id) {
            try {
              await fetchJson(`/api/title-requests/${requestToAdd.id}/added`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reference_id: result.created.reference_id }),
              });
              mobileToast('Added and instructor notified.');
            } catch (err) {
              mobileToast(
                apiErrorMessage(err, 'Added, but request status was not updated.'),
                'error'
              );
            }
            loadRequests();
          }
        }}
      />

      <MobileTitleRequestsSheet
        open={requestsOpen}
        onClose={closeRequests}
        requests={titleRequests}
        error={titleRequestsError}
        onAdd={(request) => {
          closeRequests();
          setEditRef(null);
          setRequestToAdd(request);
          setAddRefOpen(true);
        }}
        onDecline={declineRequest}
      />

      <MobileCatalogRulesSheet
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        onSaved={(saved) => {
          setRules(saved);
          mobileToast(`Rules saved: recent = last ${saved.recencyYears} years.`);
        }}
      />

      <MobileReferenceUploadSheet
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onReview={handleBulkUpload}
      />

      <MobileImportPreviewSheet
        source={importSource}
        onClose={() => setImportSource(null)}
        onImported={handleImported}
      />

      <MobileLibraryFiltersSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        tab={tab}
        recentOnly={recentOnly}
        onChooseStatus={chooseStatus}
        activeCount={activeRefs.length}
        recentCount={recentCount}
        archivedCount={archivedRefs.length}
        facets={facets}
        filterType={filterType}
        onFilterTypeChange={setFilterType}
        filterYear={filterYear}
        onFilterYearChange={setFilterYear}
        filterCourse={filterCourse}
        onFilterCourseChange={setFilterCourse}
        courseTree={courseTree}
        treeLoading={treeLoading}
        sort={sort}
        onSortChange={setSort}
        onReset={() => resetDiscovery(false)}
      />

      <MobileReferenceDetailSheet
        open={Boolean(selectedRef)}
        reference={selectedRef}
        recencyYears={rules.recencyYears}
        previewCourses={previewCourses}
        allCourses={allCourses}
        courseToAdd={courseToAdd}
        onCourseToAddChange={setCourseToAdd}
        filing={filing}
        onFileUnderCourse={handleFileUnderCourse}
        courseAssignments={courseAssignments}
        onEdit={(ref) => {
          setViewRefId(null);
          setEditRef(ref);
          setRequestToAdd(null);
          setAddRefOpen(true);
        }}
        onArchive={handleArchive}
        onRestore={handleRestore}
        onClose={() => setViewRefId(null)}
      />
    </MobileShell>
  );
}

export default MobileReferenceLibraryPage;
