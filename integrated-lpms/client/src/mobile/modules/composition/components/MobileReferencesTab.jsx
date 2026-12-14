import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Book,
  BookOpen,
  Edit3,
  ExternalLink,
  Globe,
  Plus,
  PlusCircle,
  Search,
  Unlock,
  X,
} from 'lucide-react';
import { fetchJson } from '../../../../modules/composition/utils/api.js';
import {
  addToWhitelist,
  addWordsToWhitelist,
  checkSpelling,
  getSuggestions,
  subscribeWhitelist,
  tokenizeAndCheckText,
} from '../../../../modules/composition/utils/spellChecker.js';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { MobileColumnValidationBar } from './MobileColumnValidationBar.jsx';
import { MobileSpellInput } from './MobileSpellInput.jsx';
import styles from '../styles/CompositionMobile.module.css';

const FILTER_TABS = [
  { key: 'Textbook', label: 'Textbook' },
  { key: 'Open Educational Resources', label: 'OER' },
  { key: 'Online Resources', label: 'Online' },
];

const normalizeTypeKey = (type) => {
  if (!type) return '';
  const t = String(type).toLowerCase().trim();
  if (t.includes('textbook')) return 'textbook';
  if (t.includes('open') || t.includes('oer')) return 'open educational resources';
  if (t.includes('online')) return 'online resources';
  return t;
};

const isTextbookReference = (ref) =>
  String(ref?.type || ref?.Type || ref?.typeKey || '').toLowerCase().includes('textbook');

const normalizeRefYear = (raw) => {
  if (!raw) return '';
  const match = String(raw).trim().match(/^(\d{4})/);
  return match ? match[1] : String(raw).trim();
};

const serializeRefs = (items) => {
  if (!Array.isArray(items)) return '[]';
  const entries = items
    .map((r) => ({
      key: String(r.reference_id ?? r._temp_id ?? (r.title || '').trim().toLowerCase()),
      title: String(r.title || '').trim(),
      type: String(r.type || r.Type || '').trim().toLowerCase(),
      author: String(r.author || r.authors || '').trim(),
      isbn: String(r.isbn || '').trim(),
      link: String(r.link || '').trim(),
      year: normalizeRefYear(r.publication_year || r.year),
    }))
    .sort((a, b) => a.key.localeCompare(b.key) || a.title.localeCompare(b.title));
  return JSON.stringify(entries);
};

const serializeComments = (comments) => {
  if (!Array.isArray(comments)) return '[]';
  return JSON.stringify(
    comments.map((c) => ({ id: c.comment_id, resolved: Boolean(c.resolved_status) }))
  );
};

const isValidIsbn = (raw) => {
  const cleaned = String(raw || '').replace(/[-\s]/g, '').toUpperCase();
  return /^\d{9}[\dX]$/.test(cleaned) || /^(978|979)\d{10}$/.test(cleaned);
};

const isValidPublicationYear = (raw) => {
  const trimmed = String(raw || '').trim();
  if (!/^\d{4}$/.test(trimmed)) return false;
  const num = Number(trimmed);
  return num >= 1900 && num <= 2100;
};

const isValidHttpUrl = (raw) => {
  const trimmed = String(raw || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname) &&
      (parsed.hostname.includes('.') || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
};

const validateDraft = (draft) => {
  const errors = {};
  const title = String(draft.title || '').trim();
  const author = String(draft.author || '').trim();
  const isbn = String(draft.isbn || '').trim();
  const year = String(draft.publication_year || '').trim();
  const link = String(draft.link || '').trim();
  const type = draft.type;

  if (!title) errors.title = 'Title is required.';
  else if (title.length < 2) errors.title = 'Title must be at least 2 characters.';

  if (!author) errors.author = 'Author is required.';
  else if (author.length < 2) errors.author = 'Author must be at least 2 characters.';

  if (type === 'Textbook') {
    if (!isbn) errors.isbn = 'ISBN is required for Textbooks.';
    else if (!isValidIsbn(isbn)) errors.isbn = 'Enter a valid ISBN-10 or ISBN-13.';
    if (!year) errors.publication_year = 'Publication Year is required for Textbooks.';
    else if (!isValidPublicationYear(year)) errors.publication_year = 'Enter a valid 4-digit year (1900–2100).';
  } else if (type === 'Open Educational Resources') {
    if (isbn && !isValidIsbn(isbn)) errors.isbn = 'Enter a valid ISBN-10 or ISBN-13 (or leave blank).';
    if (year && !isValidPublicationYear(year)) errors.publication_year = 'Enter a valid 4-digit year (1900–2100).';
    if (!link) errors.link = 'Link is required for Open Educational Resources.';
    else if (!isValidHttpUrl(link)) errors.link = 'Enter a valid URL starting with http:// or https://.';
  } else if (type === 'Online Resources') {
    if (!link) errors.link = 'Link is required for Online Resources.';
    else if (!isValidHttpUrl(link)) errors.link = 'Enter a valid URL starting with http:// or https://.';
  }
  return errors;
};

export const MobileReferencesTab = forwardRef(function MobileReferencesTab(
  {
    iloId,
    isOrientation = false,
    status,
    setUnresolvedCount,
    onCommentsChange,
    onValidationStateChange,
    courseCode,
    pcOfferingId,
    onLoadingChange,
  },
  ref
) {
  const [allReferences, setAllReferences] = useState([]);
  const [selectedRefs, setSelectedRefs] = useState([]);
  const [loading, setLoading] = useState(Boolean(iloId));
  const [activeFilter, setActiveFilter] = useState('Textbook');
  const [searchQuery, setSearchQuery] = useState('');
  const [reviewComments, setReviewComments] = useState([]);
  const [savedVersion, setSavedVersion] = useState(0);
  const [whitelistVersion, setWhitelistVersion] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingRef, setEditingRef] = useState(null);
  const [draft, setDraft] = useState({
    reference_id: null,
    _temp_id: null,
    title: '',
    type: 'Textbook',
    author: '',
    isbn: '',
    link: '',
    publication_year: '',
  });
  const [touched, setTouched] = useState({});
  const [modalError, setModalError] = useState(null);
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [showSpellSheet, setShowSpellSheet] = useState(false);

  const initialRefsRef = useRef(null);
  const initialCommentsRef = useRef(null);
  const initialOpenCommentIdsRef = useRef(new Set());
  const contentEditedWhileOpenRef = useRef(false);
  const weeklyRefToRefIdRef = useRef(new Map());

  useEffect(() => subscribeWhitelist(() => setWhitelistVersion((v) => v + 1)), []);

  useEffect(() => {
    if (!iloId) {
      setLoading(false);
      onLoadingChange?.(false);
      return undefined;
    }
    let mounted = true;
    setLoading(true);
    onLoadingChange?.(true);
    initialRefsRef.current = null;
    initialCommentsRef.current = null;
    initialOpenCommentIdsRef.current = new Set();
    contentEditedWhileOpenRef.current = false;

    const orientParam = isOrientation ? 'true' : 'false';
    const qs = new URLSearchParams();
    if (iloId) qs.set('weekId', iloId);
    if (courseCode) qs.set('courseCode', courseCode);
    if (pcOfferingId) qs.set('pcOfferingId', pcOfferingId);

    Promise.all([
      fetchJson(`/api/references?${qs.toString()}`).catch(() => []),
      fetchJson(`/api/ilo-references/${encodeURIComponent(iloId)}?isOrientation=${orientParam}`).catch(() => []),
      status === 'returned'
        ? fetchJson(
            `/api/comments/filter/${encodeURIComponent(iloId)}/references?isOrientation=${orientParam}`
          ).catch(() => [])
        : Promise.resolve([]),
    ])
      .then(([refs, assigned, comments]) => {
        if (!mounted) return;
        const mappedComments = (Array.isArray(comments) ? comments : []).map((c) => ({
          ...c,
          resolved_status: c.resolved_status === 1 || c.resolved_status === true,
          return_number: Number(c.return_number) || 1,
          return_date: c.return_date || c.createdAt,
        }));
        setReviewComments(mappedComments);

        const normalizedRefs = (Array.isArray(refs) ? refs : []).map((r) => ({
          ...r,
          reference_id: r.reference_id != null ? Number(r.reference_id) : null,
          title: r.title || '',
          type: r.type || '',
          author: r.author || r.authors || '',
          isbn: r.isbn || '',
          link: r.link || '',
          publication_year: r.publication_year
            ? typeof r.publication_year === 'string'
              ? r.publication_year.split('T')[0]
              : r.publication_year
            : null,
        }));
        setAllReferences(normalizedRefs);

        weeklyRefToRefIdRef.current = new Map(
          (Array.isArray(assigned) ? assigned : [])
            .filter((a) => a?.weekly_reference_id != null && a?.reference?.reference_id != null)
            .map((a) => [Number(a.weekly_reference_id), Number(a.reference.reference_id)])
        );

        const assignedObjs = (Array.isArray(assigned) ? assigned : [])
          .map((a) => a.reference)
          .filter(Boolean)
          .map((ar) => {
            if (ar.reference_id != null) {
              const found = normalizedRefs.find(
                (r) => r.reference_id != null && Number(r.reference_id) === Number(ar.reference_id)
              );
              if (found) return found;
            }
            return ar;
          });

        setSelectedRefs(assignedObjs);
        initialRefsRef.current = serializeRefs(assignedObjs);
        initialCommentsRef.current = serializeComments(mappedComments);
        initialOpenCommentIdsRef.current = new Set(
          mappedComments.filter((c) => !c.resolved_status).map((c) => Number(c.comment_id))
        );
        contentEditedWhileOpenRef.current = false;
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
          onLoadingChange?.(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [iloId, isOrientation, status, courseCode, pcOfferingId, onLoadingChange]);

  useEffect(() => {
    setUnresolvedCount?.(reviewComments.filter((c) => !c.resolved_status).length);
    onCommentsChange?.(reviewComments);
  }, [reviewComments, setUnresolvedCount, onCommentsChange]);

  const liveValidationState = useMemo(() => {
    void savedVersion;
    const list = selectedRefs || [];
    const totalSelected = list.length;
    const textbookCount = list.filter(isTextbookReference).length;
    const supportingCount = totalSelected - textbookCount;
    const contentIssues =
      textbookCount > 0
        ? []
        : [
            supportingCount > 0
              ? `Select at least 1 Textbook reference (${supportingCount} supporting selected).`
              : 'Select at least 1 Textbook reference (OER and Online resources are optional).',
          ];

    const isContentDirty =
      initialRefsRef.current !== null && serializeRefs(selectedRefs) !== initialRefsRef.current;
    const isCommentsDirty =
      initialCommentsRef.current !== null &&
      serializeComments(reviewComments) !== initialCommentsRef.current;

    return {
      contentIssues,
      validItemCount: totalSelected,
      validSummaryText:
        supportingCount > 0
          ? `${totalSelected} references selected (${textbookCount} Textbook, ${supportingCount} supporting).`
          : `${textbookCount} Textbook ${textbookCount === 1 ? 'reference' : 'references'} selected.`,
      isValid: contentIssues.length === 0,
      isDirty: isContentDirty || isCommentsDirty,
      isContentDirty,
      isCommentsDirty,
      hasNewlyResolvedComments:
        status === 'returned' &&
        reviewComments.some(
          (c) => Boolean(c.resolved_status) && initialOpenCommentIdsRef.current.has(Number(c.comment_id))
        ),
      hasOpenComments: status === 'returned' && reviewComments.some((c) => !c.resolved_status),
      hasContentEditedForComments: isContentDirty || contentEditedWhileOpenRef.current,
    };
  }, [selectedRefs, reviewComments, savedVersion, status]);

  useEffect(() => {
    if (!loading) onValidationStateChange?.(liveValidationState);
  }, [loading, liveValidationState, onValidationStateChange]);

  useImperativeHandle(ref, () => ({
    validate: () =>
      selectedRefs.some(isTextbookReference)
        ? null
        : 'Please select at least 1 Textbook reference (OER and Online resources are optional).',
    getSelectedRefs: () => selectedRefs,
    importPreviousReferences: (incomingRefs) => {
      if (!Array.isArray(incomingRefs) || incomingRefs.length === 0) return;
      const norm = incomingRefs.map((pr) => ({
        reference_id: pr.reference_id != null ? Number(pr.reference_id) : null,
        title: pr.title || '',
        type: pr.type || '',
        author: pr.author || pr.authors || '',
        isbn: pr.isbn || '',
        link: pr.link || '',
        publication_year: pr.publication_year
          ? typeof pr.publication_year === 'string'
            ? pr.publication_year.split('T')[0]
            : pr.publication_year
          : null,
      }));
      const allIds = new Set(allReferences.map((r) => Number(r.reference_id)).filter(Boolean));
      const allTitles = new Set(allReferences.map((r) => String(r.title || '').trim().toLowerCase()));
      const missing = norm.filter(
        (pr) =>
          !(pr.reference_id != null && allIds.has(Number(pr.reference_id))) &&
          !allTitles.has(String(pr.title || '').trim().toLowerCase())
      );
      if (missing.length > 0) setAllReferences((prev) => [...prev, ...missing]);

      const existingIds = new Set(selectedRefs.map((r) => Number(r.reference_id)).filter(Boolean));
      const existingTitles = new Set(
        selectedRefs.map((r) => String(r.title || '').trim().toLowerCase())
      );
      const toAdd = norm.filter(
        (pr) =>
          !(pr.reference_id != null && existingIds.has(Number(pr.reference_id))) &&
          !existingTitles.has(String(pr.title || '').trim().toLowerCase())
      );
      if (toAdd.length > 0) setSelectedRefs((prev) => [...prev, ...toAdd]);
    },
    attachReferencesByIds: (refIds) => {
      if (!Array.isArray(refIds) || refIds.length === 0) return 0;
      const targetSet = new Set(refIds.map(Number).filter((id) => Number.isInteger(id) && id > 0));
      const existingIds = new Set(selectedRefs.map((r) => Number(r.reference_id)).filter(Boolean));
      const toAttach = allReferences.filter(
        (r) =>
          r.reference_id != null &&
          targetSet.has(Number(r.reference_id)) &&
          !existingIds.has(Number(r.reference_id))
      );
      if (toAttach.length > 0) {
        setSelectedRefs((prev) => [...prev, ...toAttach]);
      }
      return toAttach.length;
    },
    hasChanges: () => {
      if (initialRefsRef.current === null) return false;
      return (
        serializeRefs(selectedRefs) !== initialRefsRef.current ||
        serializeComments(reviewComments) !== initialCommentsRef.current
      );
    },
    resetInitialState: () => {
      const nextSer = serializeRefs(selectedRefs);
      const hadChange = initialRefsRef.current !== null && nextSer !== initialRefsRef.current;
      const stillOpen = reviewComments.some((c) => !c.resolved_status);
      if (stillOpen) {
        if (hadChange) contentEditedWhileOpenRef.current = true;
      } else {
        contentEditedWhileOpenRef.current = false;
      }
      initialOpenCommentIdsRef.current = new Set(
        reviewComments.filter((c) => !c.resolved_status).map((c) => Number(c.comment_id))
      );
      initialRefsRef.current = nextSer;
      initialCommentsRef.current = serializeComments(reviewComments);
      setSavedVersion((v) => v + 1);
    },
    getSpellWarnings: () => [],
    getComments: () => reviewComments,
    toggleComment: (commentId) => {
      setReviewComments((prev) =>
        prev.map((c) =>
          c.comment_id === commentId ? { ...c, resolved_status: !c.resolved_status } : c
        )
      );
    },
    save: async () => {
      if (status === 'returned' && reviewComments.length > 0) {
        await fetchJson('/api/comments/update-resolution', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            updates: reviewComments.map((c) => ({
              comment_id: c.comment_id,
              resolved_status: c.resolved_status ? 1 : 0,
            })),
          }),
        });
      }
      const toCreate = selectedRefs.filter((r) => !r.reference_id);
      const createdMap = {};
      for (const r of toCreate) {
        const created = await fetchJson('/api/references', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: r.title,
            type: r.type,
            author: r.author || null,
            isbn: r.isbn || null,
            link: r.link || null,
            publication_year: r.publication_year || null,
            course_no: courseCode || null,
            pc_offering_id: pcOfferingId || null,
            week_id: Number(iloId),
          }),
        });
        if (r._temp_id) createdMap[r._temp_id] = created;
        setAllReferences((prev) => prev.map((x) => (x._temp_id === r._temp_id ? created : x)));
      }
      const nextSelected = selectedRefs.map((x) =>
        x._temp_id && createdMap[x._temp_id] ? createdMap[x._temp_id] : x
      );
      if (Object.keys(createdMap).length > 0) setSelectedRefs(nextSelected);

      await fetchJson('/api/ilo-references/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          week_id: Number(iloId),
          ilo_id: Number(iloId),
          is_orientation: Boolean(isOrientation),
          reference_ids: nextSelected.map((r) => r.reference_id || null).filter(Boolean),
        }),
      });
      const nextSer = serializeRefs(nextSelected);
      const hadChange = initialRefsRef.current !== null && nextSer !== initialRefsRef.current;
      const stillOpen = reviewComments.some((c) => !c.resolved_status);
      if (stillOpen) {
        if (hadChange) contentEditedWhileOpenRef.current = true;
      } else {
        contentEditedWhileOpenRef.current = false;
      }
      initialOpenCommentIdsRef.current = new Set(
        reviewComments.filter((c) => !c.resolved_status).map((c) => Number(c.comment_id))
      );
      initialRefsRef.current = nextSer;
      initialCommentsRef.current = serializeComments(reviewComments);
      setSavedVersion((v) => v + 1);
    },
    getCommentTargetLabel: (comment) => {
      if (comment.target_title) return comment.target_title;
      const match = allReferences.find((r) => Number(r.reference_id) === Number(comment.target_id));
      return match ? match.title : `Reference #${comment.target_id}`;
    },
    revealCommentTarget: (comment) => {
      setSearchQuery('');
      const pool = [...selectedRefs, ...allReferences];
      const ids = [
        ...(Array.isArray(comment.target_reference_ids) ? comment.target_reference_ids : []),
        ...(Array.isArray(comment.target_ids) ? comment.target_ids : [comment.target_id]),
      ]
        .filter((v) => v != null)
        .map(Number);

      for (const rawId of ids) {
        const mapped = weeklyRefToRefIdRef.current.get(rawId) ?? rawId;
        const found = pool.find(
          (r) => r.reference_id != null && Number(r.reference_id) === Number(mapped)
        );
        if (found) {
          const tk = normalizeTypeKey(found.type);
          const tab = FILTER_TABS.find((t) => normalizeTypeKey(t.key) === tk);
          if (tab) setActiveFilter(tab.key);
          return found.reference_id;
        }
      }
      return null;
    },
  }));

  const isRefSelected = useCallback(
    (refItem) =>
      (selectedRefs || []).some((item) => {
        if (!item) return false;
        if (item.reference_id != null && refItem.reference_id != null) {
          return Number(item.reference_id) === Number(refItem.reference_id);
        }
        return (
          String(item.title || '').trim().toLowerCase() ===
          String(refItem.title || '').trim().toLowerCase()
        );
      }),
    [selectedRefs]
  );

  const normalizedOptions = useMemo(
    () =>
      (allReferences || []).map((r) => {
        const rawType = r.type || r.Type || '';
        const typeKey = normalizeTypeKey(rawType);
        let displayYear = null;
        if (r.publication_year) {
          const d = new Date(r.publication_year);
          displayYear = !Number.isNaN(d.getFullYear())
            ? d.getFullYear()
            : String(r.publication_year).slice(0, 4);
        } else if (r.year) {
          displayYear = r.year;
        }
        const deprecated =
          typeKey === 'textbook' &&
          displayYear != null &&
          new Date().getFullYear() - Number(displayYear) >= 5;
        return {
          ...r,
          typeKey,
          displayYear,
          deprecated,
          author: r.author || r.authors || '',
        };
      }),
    [allReferences]
  );

  const selectedCountByTab = useMemo(() => {
    const counts = { textbook: 0, 'open educational resources': 0, 'online resources': 0 };
    (selectedRefs || []).forEach((item) => {
      const tk = normalizeTypeKey(item?.type || item?.Type || item?.typeKey);
      if (tk in counts) counts[tk] += 1;
    });
    return counts;
  }, [selectedRefs]);

  const tabOptions = useMemo(() => {
    const activeKey = normalizeTypeKey(activeFilter);
    const list = normalizedOptions.filter((r) => r.typeKey === activeKey);
    list.sort((a, b) => {
      const aSel = isRefSelected(a);
      const bSel = isRefSelected(b);
      if (aSel && !bSel) return -1;
      if (!aSel && bSel) return 1;
      return String(a.title || '').localeCompare(String(b.title || ''), undefined, {
        sensitivity: 'base',
        numeric: true,
      });
    });
    return list;
  }, [normalizedOptions, activeFilter, isRefSelected]);

  const q = searchQuery.trim().toLowerCase();
  const filteredOptions = q
    ? tabOptions.filter((r) =>
        [r.title, r.author, r.isbn, r.displayYear, r.link].some((f) =>
          String(f || '').toLowerCase().includes(q)
        )
      )
    : tabOptions;

  const toggleSelect = (refItem) => {
    if (isRefSelected(refItem)) {
      setSelectedRefs((prev) =>
        prev.filter((item) => {
          if (item.reference_id != null && refItem.reference_id != null) {
            return Number(item.reference_id) !== Number(refItem.reference_id);
          }
          return (
            String(item.title || '').trim().toLowerCase() !==
            String(refItem.title || '').trim().toLowerCase()
          );
        })
      );
    } else {
      setSelectedRefs((prev) => [...prev, refItem]);
    }
  };

  // Add/Edit Modal handlers
  const draftErrors = useMemo(() => validateDraft(draft), [draft]);
  const isDraftValid = Object.keys(draftErrors).length === 0;
  const titleMisspellings = useMemo(() => {
    void whitelistVersion;
    return isModalOpen ? checkSpelling(draft.title || '') : [];
  }, [isModalOpen, draft.title, whitelistVersion]);

  useEffect(() => {
    if (showSpellSheet && titleMisspellings.length === 0) setShowSpellSheet(false);
  }, [showSpellSheet, titleMisspellings.length]);

  const openAdd = () => {
    setIsEditing(false);
    setEditingRef(null);
    setDraft({
      reference_id: null,
      _temp_id: null,
      title: '',
      type: activeFilter,
      author: '',
      isbn: '',
      link: '',
      publication_year: '',
    });
    setTouched({});
    setModalError(null);
    setIsModalOpen(true);
  };

  const openEdit = (refItem) => {
    setIsEditing(true);
    setEditingRef(refItem);
    setDraft({
      reference_id: refItem.reference_id || null,
      _temp_id: refItem._temp_id || null,
      title: refItem.title || '',
      type: refItem.type || 'Open Educational Resources',
      author: refItem.author || '',
      isbn: refItem.isbn || '',
      link: refItem.link || '',
      publication_year: refItem.displayYear ? String(refItem.displayYear) : '',
    });
    setTouched({ title: true, author: true, isbn: true, publication_year: true, link: true });
    setModalError(null);
    setIsModalOpen(true);
  };

  const commitDraft = async () => {
    if (submittingDraft) return;
    setSubmittingDraft(true);
    setModalError(null);
    const type = draft.type;
    const sanitizedYear =
      type === 'Online Resources' ? null : draft.publication_year?.trim() || null;

    try {
      if (isEditing && editingRef) {
        if (editingRef.reference_id) {
          const updated = await fetchJson(`/api/references/${editingRef.reference_id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: draft.title.trim(),
              type,
              author: draft.author.trim(),
              isbn: type === 'Online Resources' ? null : draft.isbn?.trim() || null,
              link: type === 'Textbook' ? null : draft.link?.trim() || null,
              publication_year: sanitizedYear,
              week_id: Number(iloId) || null,
              pc_offering_id: Number(pcOfferingId) || null,
            }),
          });
          const merged = { ...editingRef, ...updated };
          setAllReferences((prev) =>
            prev.map((r) => (r.reference_id === editingRef.reference_id ? merged : r))
          );
          setSelectedRefs((prev) =>
            prev.map((r) => (r.reference_id === editingRef.reference_id ? merged : r))
          );
        } else {
          const updatedTemp = {
            ...editingRef,
            title: draft.title.trim(),
            type,
            author: draft.author.trim(),
            isbn: type === 'Online Resources' ? null : draft.isbn?.trim() || null,
            link: type === 'Textbook' ? null : draft.link?.trim() || null,
            publication_year: sanitizedYear,
          };
          setAllReferences((prev) =>
            prev.map((r) => (r._temp_id === editingRef._temp_id ? updatedTemp : r))
          );
          setSelectedRefs((prev) =>
            prev.map((r) => (r._temp_id === editingRef._temp_id ? updatedTemp : r))
          );
        }
      } else {
        const newOpt = {
          reference_id: null,
          _temp_id: `temp-${Date.now()}`,
          title: draft.title.trim(),
          type,
          author: draft.author.trim(),
          isbn: type === 'Online Resources' ? null : draft.isbn?.trim() || null,
          link: type === 'Textbook' ? null : draft.link?.trim() || null,
          publication_year: sanitizedYear,
        };
        setAllReferences((prev) => [newOpt, ...prev]);
        setSelectedRefs((prev) => [newOpt, ...prev]);
      }
      setIsModalOpen(false);
      setShowSpellSheet(false);
    } catch (err) {
      setModalError(err?.message || 'Failed to save reference.');
    } finally {
      setSubmittingDraft(false);
    }
  };

  const handleSaveDraftClick = () => {
    if (!isDraftValid) {
      setTouched({ title: true, author: true, isbn: true, publication_year: true, link: true });
      return;
    }
    if (titleMisspellings.length > 0) {
      setShowSpellSheet(true);
      return;
    }
    commitDraft();
  };

  const replaceTitleWord = (targetWord, replacement) => {
    const current = draft.title || '';
    const tokens = tokenizeAndCheckText(current, { requireBoundaryAtEnd: false });
    const match = tokens.find(
      (t) =>
        t.isWord &&
        t.isMisspelled &&
        t.cleanWord.toLowerCase() === String(targetWord).toLowerCase()
    );
    if (!match) return;
    const prefix = current.slice(0, match.start);
    const suffix = current.slice(match.end);
    setDraft((prev) => ({ ...prev, title: `${prefix}${replacement}${suffix}` }));
  };

  if (loading) return <MCardSkeleton count={3} />;

  return (
    <div className={styles.pageStack} data-plan-column="2">
      <section className={`${styles.card} ${styles.cardCompact}`}>
        <MobileColumnValidationBar
          columnName="References"
          contentIssues={liveValidationState.contentIssues}
          validItemCount={liveValidationState.validItemCount}
          validSummaryText={liveValidationState.validSummaryText}
        />

        <div className={styles.segmented3} role="tablist" aria-label="Reference type">
          {FILTER_TABS.map((t) => {
            const active = activeFilter === t.key;
            const count = selectedCountByTab[normalizeTypeKey(t.key)] || 0;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.segBtn} ${active ? styles.segBtnActive : ''}`}
                onClick={() => setActiveFilter(t.key)}
              >
                <span>{t.label}</span>
                {count > 0 && <span className={styles.pillCount}>{count}</span>}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`}
          onClick={openAdd}
        >
          <Plus size={16} aria-hidden="true" />
          <span>Add Reference</span>
        </button>

        <div className={styles.searchWrap}>
          <span className={styles.searchIcon} aria-hidden="true">
            <Search size={17} />
          </span>
          <input
            type="search"
            className={styles.searchInput}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search ${activeFilter.toLowerCase()}…`}
          />
          {searchQuery && (
            <button
              type="button"
              className={styles.searchClearBtn}
              onClick={() => setSearchQuery('')}
              aria-label="Clear references search"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {filteredOptions.length === 0 ? (
        <div className={styles.stateCard}>
          <div className={styles.stateIcon}>
            <PlusCircle size={24} aria-hidden="true" />
          </div>
          <h3 className={styles.stateTitle}>
            {q ? 'No matching references' : `No ${activeFilter.toLowerCase()} yet`}
          </h3>
          <p className={styles.stateText}>
            {q
              ? `No entries match "${searchQuery.trim()}".`
              : 'Tap Add Reference above or import from a previous term.'}
          </p>
        </div>
      ) : (
        <div className={styles.pageStack}>
          {filteredOptions.map((refItem, idx) => {
            const selected = isRefSelected(refItem);
            const canEdit =
              refItem.typeKey === 'open educational resources' ||
              refItem.typeKey === 'online resources';
            const Icon =
              refItem.typeKey === 'textbook'
                ? Book
                : refItem.typeKey === 'open educational resources'
                  ? Unlock
                  : Globe;

            return (
              <div
                key={refItem.reference_id ?? refItem._temp_id ?? idx}
                data-plan-anchor={refItem.reference_id != null ? `ref:${refItem.reference_id}` : undefined}
                data-plan-title={String(refItem.title || '').trim().toLowerCase() || undefined}
                className={`${styles.card} ${styles.cardCompact}`}
                style={{
                  borderColor: selected ? '#14171F' : undefined,
                  background: selected ? '#F8FAFC' : undefined,
                  cursor: 'pointer',
                }}
                onClick={() => toggleSelect(refItem)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleSelect(refItem);
                  }
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <input
                    type="checkbox"
                    checked={selected}
                    readOnly
                    style={{ width: 22, height: 22, marginTop: 2, flexShrink: 0 }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Icon size={15} color="#475569" aria-hidden="true" />
                      <strong style={{ fontSize: 15, color: '#0F172A', lineHeight: 1.35 }}>
                        {refItem.title}
                      </strong>
                    </div>
                    <div style={{ fontSize: 13.5, color: '#64748B', marginTop: 4 }}>
                      {refItem.author || 'N/A'}
                      {refItem.displayYear ? ` · ${refItem.displayYear}` : ''}
                      {refItem.isbn ? ` · ISBN: ${refItem.isbn}` : ''}
                    </div>
                    {refItem.deprecated && (
                      <span
                        className={`${styles.pill} ${styles.pillOverdue}`}
                        style={{ marginTop: 6 }}
                      >
                        Deprecated
                      </span>
                    )}
                  </div>
                </div>

                {(refItem.link || canEdit) && (
                  <div
                    className={styles.courseCardFooter}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {refItem.link && (
                      <a
                        href={refItem.link}
                        target="_blank"
                        rel="noreferrer"
                        className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                      >
                        <ExternalLink size={14} aria-hidden="true" />
                        <span>View Resource</span>
                      </a>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
                        onClick={() => openEdit(refItem)}
                      >
                        <Edit3 size={14} aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Reference FullScreenSheet */}
      <FullScreenSheet
        open={isModalOpen}
        onClose={() => !submittingDraft && setIsModalOpen(false)}
        title={isEditing ? 'Edit Reference' : 'Add Reference'}
        subtitle="Attach a textbook, OER, or online resource"
        surface="white"
        zIndex={3450}
        footer={
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              disabled={submittingDraft}
              onClick={() => setIsModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              disabled={!isDraftValid || submittingDraft}
              onClick={handleSaveDraftClick}
            >
              {submittingDraft ? (
                <MShimmerBar inline width={26} label="Saving…" />
              ) : isEditing ? (
                'Save Changes'
              ) : (
                'Add Reference'
              )}
            </button>
          </div>
        }
      >
        <div className={styles.pageStack}>
          {modalError && <MobileAlert tone="error">{modalError}</MobileAlert>}

          <div className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Type</span>
            <select
              className={styles.select}
              value={draft.type}
              onChange={(e) => setDraft((prev) => ({ ...prev, type: e.target.value }))}
            >
              {(isEditing && editingRef?.reference_id && !isTextbookReference(editingRef)
                ? ['Open Educational Resources', 'Online Resources']
                : ['Textbook', 'Open Educational Resources', 'Online Resources']
              ).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Title *</span>
            <MobileSpellInput
              value={draft.title}
              isInvalid={Boolean(touched.title && draftErrors.title)}
              placeholder="Enter reference title…"
              onChange={(e) => {
                setTouched((p) => ({ ...p, title: true }));
                setDraft((p) => ({ ...p, title: e.target.value }));
              }}
              onBlur={() => setTouched((p) => ({ ...p, title: true }))}
            />
            {touched.title && draftErrors.title && (
              <span className={styles.fieldError}>{draftErrors.title}</span>
            )}
          </div>

          <div className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Author *</span>
            <input
              type="text"
              className={`${styles.input} ${touched.author && draftErrors.author ? styles.inputInvalid : ''}`}
              value={draft.author}
              placeholder="e.g. John Doe"
              onChange={(e) => {
                setTouched((p) => ({ ...p, author: true }));
                setDraft((p) => ({ ...p, author: e.target.value }));
              }}
            />
            {touched.author && draftErrors.author && (
              <span className={styles.fieldError}>{draftErrors.author}</span>
            )}
          </div>

          {draft.type !== 'Online Resources' && (
            <>
              <div className={styles.fieldGroup}>
                <span className={styles.fieldLabel}>
                  ISBN {draft.type === 'Textbook' ? '*' : '(optional)'}
                </span>
                <input
                  type="text"
                  className={`${styles.input} ${touched.isbn && draftErrors.isbn ? styles.inputInvalid : ''}`}
                  value={draft.isbn}
                  placeholder="e.g. 978-0-123456-47-2"
                  onChange={(e) => {
                    setTouched((p) => ({ ...p, isbn: true }));
                    setDraft((p) => ({ ...p, isbn: e.target.value }));
                  }}
                />
                {touched.isbn && draftErrors.isbn && (
                  <span className={styles.fieldError}>{draftErrors.isbn}</span>
                )}
              </div>

              <div className={styles.fieldGroup}>
                <span className={styles.fieldLabel}>
                  Publication Year {draft.type === 'Textbook' ? '*' : '(optional)'}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  className={`${styles.input} ${
                    touched.publication_year && draftErrors.publication_year
                      ? styles.inputInvalid
                      : ''
                  }`}
                  value={draft.publication_year}
                  placeholder="e.g. 2024"
                  onChange={(e) => {
                    setTouched((p) => ({ ...p, publication_year: true }));
                    setDraft((p) => ({ ...p, publication_year: e.target.value }));
                  }}
                />
                {touched.publication_year && draftErrors.publication_year && (
                  <span className={styles.fieldError}>{draftErrors.publication_year}</span>
                )}
              </div>
            </>
          )}

          {draft.type !== 'Textbook' && (
            <div className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Link *</span>
              <input
                type="url"
                className={`${styles.input} ${touched.link && draftErrors.link ? styles.inputInvalid : ''}`}
                value={draft.link}
                placeholder="https://…"
                onChange={(e) => {
                  setTouched((p) => ({ ...p, link: true }));
                  setDraft((p) => ({ ...p, link: e.target.value }));
                }}
              />
              {touched.link && draftErrors.link && (
                <span className={styles.fieldError}>{draftErrors.link}</span>
              )}
            </div>
          )}
        </div>
      </FullScreenSheet>

      {/* Pre-Save Title Spelling Check Sheet */}
      <BottomSheet
        open={showSpellSheet}
        onClose={() => setShowSpellSheet(false)}
        title="Spelling Check — Reference Title"
        zIndex={3600}
        footer={
          <div className={styles.sheetFooterRow}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFlex}`}
              onClick={() => setShowSpellSheet(false)}
            >
              Fix Title
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFlex}`}
              disabled={submittingDraft}
              onClick={() => {
                if (titleMisspellings.length > 0) addWordsToWhitelist(titleMisspellings);
                setShowSpellSheet(false);
                commitDraft();
              }}
            >
              Add to Dictionary &amp; Save
            </button>
          </div>
        }
      >
        <div className={styles.pageStack}>
          <MobileAlert tone="warning" icon={AlertCircle}>
            Potential misspellings detected in the reference title. Replace or add valid terms to
            your dictionary.
          </MobileAlert>
          {titleMisspellings.map((word) => {
            const suggestions = getSuggestions(word, 4);
            return (
              <div
                key={word}
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: '#F8FAFC',
                  border: '1px solid #E5E7EB',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div className={styles.panelHeader}>
                  <span className={`${styles.pill} ${styles.pillOverdue}`}>{word}</span>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSecondary}`}
                    style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                    onClick={() => addToWhitelist(word)}
                  >
                    <BookOpen size={13} aria-hidden="true" />
                    <span>Add to Dictionary</span>
                  </button>
                </div>
                {suggestions.length > 0 && (
                  <div className={styles.chipRow}>
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={`${styles.btn} ${styles.btnSecondary}`}
                        style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                        onClick={() => replaceTitleWord(word, s)}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </BottomSheet>
    </div>
  );
});

export default MobileReferencesTab;
