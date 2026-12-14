import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  FileText,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  getAllowedCognitiveLevels,
  getIloEffectiveMode,
} from '../../../../modules/tos-composition/utils/bloomUtils.js';
import {
  WRITTEN_ITEM_TYPES,
  TASK_SCORING_METHODS,
  getItemTypeLabel,
  isOpenEndedItemType,
  sumRubricCriteriaPoints,
} from '../../../../modules/tos-composition/utils/assessmentTool.js';
import {
  ALIGNMENT_TAG_LABELS,
} from '../../../../modules/tos-composition/utils/alignmentComment.js';
import {
  checkAssessmentAlignment,
  deleteAttachment,
  uploadAttachment,
} from '../../../../modules/tos-composition/services/api.js';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import { mobileToast } from '../../../components/MobileToast.jsx';
import { formatFileSize } from '../utils/tosMobileHelpers.js';
import styles from '../styles/TosMobile.module.css';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

let _mUid = 0;
const nextUid = (prefix = 'm') => `${prefix}_${Date.now()}_${++_mUid}`;

export default function MobileTosAssessmentsTab({
  pcOfferingId,
  courseCode = '',
  courseName = '',
  examType = 'Midterm',
  rows = [],
  questions = [],
  activeQuestions = [],
  attachments = [],
  assessmentFormat = 'written',
  iloModes = {},
  outputSpec = {},
  openCommentsByIlo = {},
  readOnly = false,
  onSetQuestions,
  onSetAttachments,
  onChangeOutputSpec,
  onOpenAiSuggest,
  onOpenOutputAiSuggest,
  onPreviewAttachment,
}) {
  const effectiveFormat =
    examType === 'Finals' && ['written', 'output', 'mixed'].includes(assessmentFormat)
      ? assessmentFormat
      : 'written';

  const pages = useMemo(() => {
    const list = [];
    const outputIlos = [];
    rows.forEach((co) => {
      (co.ilos || []).forEach((ilo) => {
        const mode = getIloEffectiveMode(effectiveFormat, iloModes, ilo);
        if (mode === 'output') {
          outputIlos.push({ ...ilo, co: co.co, coDbId: co.dbId, coDescription: co.description, topics: co.topics || [] });
        } else {
          list.push({
            key: `${co.co}|${ilo.id}`,
            isOutputPage: false,
            co,
            ilo,
            label: `${co.co} · ${ilo.id}`,
          });
        }
      });
    });
    if (outputIlos.length > 0) {
      list.push({
        key: '__output__',
        isOutputPage: true,
        outputIlos,
        label: 'Performance / Output',
      });
    }
    return list;
  }, [rows, effectiveFormat, iloModes]);

  const [selectedKey, setSelectedKey] = useState(() => pages[0]?.key || '');
  const activePage = pages.find((p) => p.key === selectedKey) || pages[0] || null;

  const [showContext, setShowContext] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [alignByKey, setAlignByKey] = useState({});
  const [fileAlignById, setFileAlignById] = useState({});
  const fileInputRef = useRef(null);
  const outputInstInputRef = useRef(null);
  const outputRubricInputRef = useRef(null);

  const attachmentsById = useMemo(
    () => Object.fromEntries((attachments || []).map((a) => [Number(a.id), a])),
    [attachments]
  );

  // Per-page allocated vs target helper
  const pageProgress = useMemo(() => {
    const map = {};
    pages.forEach((p) => {
      if (p.isOutputPage) {
        const target = p.outputIlos.reduce((s, i) => s + (Number(i.items) || 0), 0);
        const allocated = (activeQuestions || [])
          .filter((q) => q.modeBucket === 'output' || q.itemType === 'output_criterion')
          .reduce((s, q) => s + (Number(q.points) || 0), 0);
        map[p.key] = { allocated, target };
      } else {
        const target = Number(p.ilo.items) || 0;
        const allocated = (activeQuestions || [])
          .filter(
            (q) =>
              (q.modeBucket || 'written') !== 'output' &&
              q.itemType !== 'output_criterion' &&
              q.co === p.co.co &&
              q.ilo === p.ilo.id
          )
          .reduce((s, q) => s + (Number(q.points) || 0), 0);
        map[p.key] = { allocated, target };
      }
    });
    return map;
  }, [pages, activeQuestions]);

  if (!activePage) {
    return (
      <div className={styles.emptyBox}>
        <FileText size={26} />
        <h3 className={styles.emptyTitle}>No ILOs available</h3>
        <p className={styles.emptyHint}>Set valid total points in Outcome Overview first.</p>
      </div>
    );
  }

  /* ── Shared Question Mutators ── */
  const updateQuestion = (id, patch) => {
    onSetQuestions?.((prev) =>
      prev.map((q) => (String(q.id) === String(id) ? { ...q, ...patch } : q))
    );
  };

  const updateQuestionDetails = (id, detailsPatch) => {
    onSetQuestions?.((prev) =>
      prev.map((q) =>
        String(q.id) === String(id)
          ? { ...q, details: { ...(q.details || {}), ...detailsPatch } }
          : q
      )
    );
  };

  const deleteQuestion = (id) => {
    onSetQuestions?.((prev) => prev.filter((q) => String(q.id) !== String(id)));
  };

  const duplicateQuestion = (item) => {
    const copy = {
      ...item,
      id: nextUid('b'),
      _clientKey: nextUid('ck'),
      details: item.details ? JSON.parse(JSON.stringify(item.details)) : {},
    };
    onSetQuestions?.((prev) => {
      const idx = prev.findIndex((q) => String(q.id) === String(item.id));
      if (idx < 0) return [...prev, copy];
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  /* ── Written Page Handlers ── */
  const handleAddWrittenItem = (itemType = 'multiple_choice') => {
    if (readOnly || activePage.isOutputPage) return;
    const { co, ilo } = activePage;
    const allowed = getAllowedCognitiveLevels(ilo);
    const defaultBloom = allowed[0] || 'Remembering';
    const isOpen = isOpenEndedItemType(itemType);
    const newItem = {
      id: nextUid('b'),
      _clientKey: nextUid('ck'),
      source: 'builder',
      modeBucket: 'written',
      co: co.co,
      ilo: ilo.id,
      iloId: ilo.iloDbId || null,
      itemType,
      cognitiveLevel: defaultBloom,
      points: isOpen ? 5 : 1,
      span: 1,
      instruction: '',
      details:
        itemType === 'multiple_choice'
          ? { choices: ['', '', '', ''], answerKey: 'A' }
          : itemType === 'true_false'
          ? { answerKey: 'True', tfModified: false, correction: '' }
          : itemType === 'identification'
          ? { answerKey: '', acceptedAnswers: [''] }
          : itemType === 'matching'
          ? { pairs: [{ prompt: '', answer: '' }, { prompt: '', answer: '' }], distractors: [] }
          : itemType === 'enumeration'
          ? { answers: ['', ''], anyOrder: true }
          : itemType === 'essay'
          ? { scoringMethod: 'points_guide', answerGuide: '', criteria: [] }
          : {
              scoringMethod: 'analytic',
              title: '',
              criteria: [
                { name: 'Content & Accuracy', description: '', points: 3 },
                { name: 'Organization & Clarity', description: '', points: 2 },
              ],
            },
    };
    onSetQuestions?.((prev) => [...prev, newItem]);
  };

  const handleChangeItemType = (item, nextType) => {
    const isOpen = isOpenEndedItemType(nextType);
    const baseDetails =
      nextType === 'multiple_choice'
        ? { choices: item.details?.choices?.length ? item.details.choices : ['', '', '', ''], answerKey: item.details?.answerKey || 'A' }
        : nextType === 'true_false'
        ? { answerKey: item.details?.answerKey === 'False' ? 'False' : 'True', tfModified: Boolean(item.details?.tfModified), correction: item.details?.correction || '' }
        : nextType === 'identification'
        ? { answerKey: item.details?.answerKey || '', acceptedAnswers: item.details?.acceptedAnswers?.length ? item.details.acceptedAnswers : [''] }
        : nextType === 'matching'
        ? { pairs: item.details?.pairs?.length ? item.details.pairs : [{ prompt: '', answer: '' }, { prompt: '', answer: '' }], distractors: item.details?.distractors || [] }
        : nextType === 'enumeration'
        ? { answers: item.details?.answers?.length ? item.details.answers : ['', ''], anyOrder: item.details?.anyOrder !== false }
        : nextType === 'essay'
        ? { scoringMethod: item.details?.scoringMethod || 'points_guide', answerGuide: item.details?.answerGuide || '', criteria: item.details?.criteria || [] }
        : {
            scoringMethod: item.details?.scoringMethod || 'analytic',
            title: item.details?.title || '',
            criteria: item.details?.criteria?.length
              ? item.details.criteria
              : [{ name: 'Criterion 1', description: '', points: Number(item.points) || 5 }],
          };
    updateQuestion(item.id, {
      itemType: nextType,
      points: isOpen && Number(item.points) <= 1 ? 5 : item.points,
      details: baseDetails,
    });
  };

  const handleUploadWrittenFile = async (file) => {
    if (!file || !pcOfferingId || activePage.isOutputPage) return;
    const { co, ilo } = activePage;
    setUploading(true);
    try {
      const saved = await uploadAttachment(pcOfferingId, examType, ilo.iloDbId, file, 'assessment', 'written');
      if (saved) {
        onSetAttachments?.((prev) => [...prev, saved]);
        const allowed = getAllowedCognitiveLevels(ilo);
        const prog = pageProgress[activePage.key] || { allocated: 0, target: 0 };
        const rem = Math.max(1, prog.target - prog.allocated);
        onSetQuestions?.((prev) => [
          ...prev,
          {
            id: nextUid('f'),
            _clientKey: nextUid('ck'),
            source: 'file',
            modeBucket: 'written',
            attachmentId: saved.id,
            co: co.co,
            ilo: ilo.id,
            iloId: ilo.iloDbId || null,
            cognitiveLevel: allowed[0] || 'Remembering',
            points: rem,
            span: 1,
            instruction: 'Items 1–' + rem,
          },
        ]);
        mobileToast.success(`Uploaded ${saved.filename}`);
      }
    } catch (err) {
      mobileToast.error(err?.message || 'Could not upload file.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteAttachment = async (att) => {
    try {
      await deleteAttachment(pcOfferingId, examType, att.id);
      onSetAttachments?.((prev) => prev.filter((a) => Number(a.id) !== Number(att.id)));
      onSetQuestions?.((prev) => prev.filter((q) => String(q.attachmentId) !== String(att.id)));
      mobileToast.info(`Removed ${att.filename}`);
    } catch (err) {
      mobileToast.error(err?.message || 'Could not delete file.');
    }
  };

  const handleAddFileRow = (att) => {
    if (readOnly || activePage.isOutputPage) return;
    const { co, ilo } = activePage;
    const allowed = getAllowedCognitiveLevels(ilo);
    onSetQuestions?.((prev) => [
      ...prev,
      {
        id: nextUid('f'),
        _clientKey: nextUid('ck'),
        source: 'file',
        modeBucket: 'written',
        attachmentId: att.id,
        co: co.co,
        ilo: ilo.id,
        iloId: ilo.iloDbId || null,
        cognitiveLevel: allowed[0] || 'Remembering',
        points: 1,
        span: 1,
        instruction: '',
      },
    ]);
  };

  const handleCheckIloAlignment = async (co, ilo, iloItems, iloFiles) => {
    const key = `${co.co}|${ilo.id}`;
    setAlignByKey((prev) => ({ ...prev, [key]: { loading: true, result: prev[key]?.result || null, error: '' } }));
    try {
      const res = await checkAssessmentAlignment({
        pcOfferingId,
        period: examType,
        courseCode,
        courseName,
        co: co.co,
        coDescription: co.description || '',
        ilo: ilo.id,
        iloId: ilo.iloDbId || null,
        iloDescription: ilo.description || '',
        topics: co.topics || [],
        allowedCognitiveLevels: getAllowedCognitiveLevels(ilo),
        targetPoints: Number(ilo.items) || 0,
        items: iloItems,
        attachments: iloFiles.map((a) => ({ id: a.id, filename: a.filename, filepath: a.filepath })),
      });
      setAlignByKey((prev) => ({ ...prev, [key]: { loading: false, result: res, error: '' } }));
    } catch (err) {
      setAlignByKey((prev) => ({
        ...prev,
        [key]: { loading: false, result: null, error: err?.message || 'Alignment check failed.' },
      }));
    }
  };

  const handleScanFile = async (att, co, ilo) => {
    setFileAlignById((prev) => ({ ...prev, [att.id]: { loading: true, result: null, error: '' } }));
    try {
      const res = await checkAssessmentAlignment({
        pcOfferingId,
        period: examType,
        attachmentId: att.id,
        courseCode,
        courseName,
        co: co.co,
        coDescription: co.description || '',
        ilo: ilo.id,
        iloId: ilo.iloDbId || null,
        iloDescription: ilo.description || '',
        topics: co.topics || [],
        allowedCognitiveLevels: getAllowedCognitiveLevels(ilo),
        targetPoints: Number(ilo.items) || 0,
        attachments: [{ id: att.id, filename: att.filename, filepath: att.filepath }],
      });
      setFileAlignById((prev) => ({ ...prev, [att.id]: { loading: false, result: res, error: '' } }));
    } catch (err) {
      setFileAlignById((prev) => ({
        ...prev,
        [att.id]: { loading: false, result: null, error: err?.message || 'File scan failed.' },
      }));
    }
  };

  /* ── Finals Output Handlers ── */
  const handleAddOutputCriterion = () => {
    if (readOnly || !activePage.isOutputPage) return;
    const firstIlo = activePage.outputIlos[0];
    if (!firstIlo) return;
    const allowed = getAllowedCognitiveLevels(firstIlo);
    onSetQuestions?.((prev) => [
      ...prev,
      {
        id: nextUid('out'),
        _clientKey: nextUid('ck'),
        source: 'builder',
        modeBucket: 'output',
        itemType: 'output_criterion',
        co: firstIlo.co,
        ilo: firstIlo.id,
        iloId: firstIlo.iloDbId || null,
        cognitiveLevel: allowed[allowed.length - 1] || 'Creating',
        points: 5,
        span: 1,
        instruction: '',
        details: { criterionName: '', levels: [] },
      },
    ]);
  };

  const handleUploadOutputFile = async (file, role) => {
    if (!file || !pcOfferingId || !activePage.isOutputPage) return;
    const firstIlo = activePage.outputIlos[0];
    setUploading(true);
    try {
      const saved = await uploadAttachment(pcOfferingId, examType, firstIlo?.iloDbId || null, file, role, 'output');
      if (saved) {
        onSetAttachments?.((prev) => [...prev, saved]);
        const nextSpec = { ...(outputSpec || {}) };
        if (role === 'output_instructions') {
          nextSpec.instructionAttachmentId = saved.id;
          nextSpec.instructionMode = 'file';
        } else {
          nextSpec.rubricAttachmentId = saved.id;
          nextSpec.scoringMode = 'rubric_file';
        }
        onChangeOutputSpec?.(nextSpec);
        mobileToast.success(`Attached ${saved.filename}`);
      }
    } catch (err) {
      mobileToast.error(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveOutputFile = async (attId, role) => {
    if (!attId) return;
    try {
      await deleteAttachment(pcOfferingId, examType, attId);
      onSetAttachments?.((prev) => prev.filter((a) => Number(a.id) !== Number(attId)));
      const nextSpec = { ...(outputSpec || {}) };
      if (role === 'output_instructions') {
        nextSpec.instructionAttachmentId = null;
        nextSpec.instructionMode = 'text';
      } else {
        nextSpec.rubricAttachmentId = null;
      }
      onChangeOutputSpec?.(nextSpec);
    } catch (err) {
      mobileToast.error(err?.message || 'Could not remove file.');
    }
  };

  /* ── Active Page Derived Data ── */
  const renderWrittenPage = () => {
    const { co, ilo } = activePage;
    const iloKey = `${co.co}|${ilo.id}`;
    const allowed = getAllowedCognitiveLevels(ilo);
    const prog = pageProgress[iloKey] || { allocated: 0, target: Number(ilo.items) || 0 };
    const remaining = prog.target - prog.allocated;

    const iloItems = (activeQuestions || []).filter(
      (q) =>
        (q.modeBucket || 'written') !== 'output' &&
        q.itemType !== 'output_criterion' &&
        ((q.co === co.co && q.ilo === ilo.id) || (ilo.iloDbId && Number(q.iloId) === Number(ilo.iloDbId)))
    );
    const builderItems = iloItems.filter((q) => q.source === 'builder');
    const fileRows = iloItems.filter((q) => q.source !== 'builder');
    const iloFiles = (attachments || []).filter(
      (a) =>
        (a.modeBucket || 'written') !== 'output' &&
        (!a.role || a.role === 'assessment') &&
        Number(a.iloId) === Number(ilo.iloDbId)
    );
    const alignState = alignByKey[iloKey] || null;

    return (
      <>
        {/* Collapsible CO / ILO Context Card */}
        <div className={styles.coCard}>
          <button
            type="button"
            className={styles.coCardHeader}
            aria-expanded={showContext}
            onClick={() => setShowContext((p) => !p)}
          >
            <div className={styles.coHeaderLeft}>
              <div className={styles.coBadgeLine}>
                <span className={styles.coTag}>{co.co} · {ilo.id}</span>
                {ilo.bloomLevel && <span className={`${styles.pill} ${styles.pillBloom}`}>{ilo.bloomLevel}</span>}
                <span className={`${styles.pill} ${remaining === 0 && prog.target > 0 ? styles.pillApproved : styles.pillReturned}`}>
                  {prog.allocated} / {prog.target} pts
                </span>
              </div>
              {ilo.description && <span className={styles.coDesc}>{ilo.description}</span>}
            </div>
            {showContext ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>

          {showContext && (
            <div className={styles.iloRow}>
              {co.description && (
                <div>
                  <span className={styles.fieldLabel}>Course Outcome ({co.co})</span>
                  <div className={styles.coDesc}>{co.description}</div>
                </div>
              )}
              <div>
                <span className={styles.fieldLabel}>Allowed Bloom&apos;s Levels</span>
                <div className={styles.badgeRow} style={{ marginTop: 4 }}>
                  {allowed.map((lvl) => (
                    <span key={lvl} className={`${styles.pill} ${styles.pillBloom}`}>{lvl}</span>
                  ))}
                </div>
              </div>
              {Array.isArray(co.topics) && co.topics.length > 0 && (
                <div>
                  <span className={styles.fieldLabel}>Topics</span>
                  <div className={styles.coDesc}>{co.topics.join(' · ')}</div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action Toolbar */}
        {!readOnly && (
          <div className={styles.card} style={{ gap: 10 }}>
            <div className={styles.metaRow}>
              <span className={styles.fieldLabel} style={{ margin: 0 }}>
                {remaining === 0 && prog.target > 0
                  ? 'Target points matched'
                  : remaining > 0
                  ? `${remaining} pt${remaining === 1 ? '' : 's'} remaining to allocate`
                  : `${Math.abs(remaining)} pt${Math.abs(remaining) === 1 ? '' : 's'} over target`}
              </span>
              <span className={styles.statChip}>{builderItems.length} items · {iloFiles.length} files</span>
            </div>

            <div className={styles.badgeRow}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ flex: '1 1 130px' }}
                onClick={() => handleAddWrittenItem('multiple_choice')}
              >
                <Plus size={16} />
                <span>Add Item</span>
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                style={{ flex: '1 1 130px' }}
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? <MShimmerBar width={40} label="Uploading" /> : <Upload size={16} />}
                <span>Upload File</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.txt"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleUploadWrittenFile(f);
                }}
              />
            </div>

            <div className={styles.badgeRow}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                style={{ flex: '1 1 130px' }}
                onClick={() =>
                  onOpenAiSuggest?.({
                    co: co.co,
                    coDescription: co.description || '',
                    ilo: ilo.id,
                    iloId: ilo.iloDbId || null,
                    iloDescription: ilo.description || '',
                    bloomLevel: ilo.bloomLevel || '',
                    topics: co.topics || [],
                    allowedLevels: allowed,
                    remainingPoints: Math.max(0, remaining),
                    allocatedPoints: prog.allocated,
                    targetPoints: prog.target,
                    existingItems: builderItems,
                  })
                }
              >
                <Sparkles size={15} />
                <span>AI Suggest</span>
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                style={{ flex: '1 1 130px' }}
                disabled={alignState?.loading || (builderItems.length === 0 && iloFiles.length === 0)}
                onClick={() => handleCheckIloAlignment(co, ilo, iloItems, iloFiles)}
              >
                {alignState?.loading ? <MShimmerBar width={40} label="Checking" /> : <CheckCircle2 size={15} />}
                <span>Check Alignment</span>
              </button>
            </div>
          </div>
        )}

        {/* Inline AI Alignment Scorecard */}
        {alignState && (alignState.loading || alignState.result || alignState.error) && (
          <div className={styles.card} style={{ background: 'var(--m-canvas)' }}>
            {alignState.loading ? (
              <MShimmerBar label="Checking ILO alignment…" />
            ) : alignState.error ? (
              <MobileAlert tone="danger">{alignState.error}</MobileAlert>
            ) : (
              <>
                <div className={styles.itemCardHead}>
                  <strong style={{ fontSize: 14 }}>AI Alignment Scorecard</strong>
                  <span
                    className={`${styles.pill} ${
                      alignState.result.overallStatus === 'mismatch'
                        ? styles.pillDanger
                        : alignState.result.overallStatus === 'warning'
                        ? styles.pillReturned
                        : styles.pillApproved
                    }`}
                  >
                    {alignState.result.overallStatus === 'aligned' ? 'Aligned' : 'Review notes'}
                  </span>
                </div>
                <div className={styles.badgeRow}>
                  {['co', 'ilo', 'topics', 'bloom', 'scoring'].map((cat) => {
                    const st = alignState.result.categories?.[cat] || 'aligned';
                    return (
                      <span
                        key={cat}
                        className={`${styles.pill} ${
                          st === 'mismatch'
                            ? styles.pillDanger
                            : st === 'warning'
                            ? styles.pillReturned
                            : styles.pillApproved
                        }`}
                      >
                        {ALIGNMENT_TAG_LABELS[cat] || cat}
                      </span>
                    );
                  })}
                </div>
                {(alignState.result.findings || []).slice(0, 4).map((f, fi) => (
                  <div key={fi} className={styles.commentCard} style={{ padding: '10px 12px' }}>
                    <span className={styles.pill}>{ALIGNMENT_TAG_LABELS[f.category] || 'Note'}</span>
                    <p className={styles.commentBody} style={{ fontSize: 13.5 }}>
                      {f.message}
                      {f.suggestion ? `\n→ ${f.suggestion}` : ''}
                    </p>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {/* Uploaded Assessment Files + File Point Rows */}
        {iloFiles.map((att) => {
          const attRows = fileRows.filter((r) => String(r.attachmentId) === String(att.id));
          const fAlign = fileAlignById[att.id];
          return (
            <div key={att.id} className={styles.itemCard}>
              <div className={styles.fileRow}>
                <FileText size={18} style={{ flexShrink: 0 }} />
                <div className={styles.fileMeta}>
                  <span className={styles.fileName}>{att.filename}</span>
                  <span className={styles.fileSub}>
                    Uploaded exam file{att.size ? ` · ${formatFileSize(att.size)}` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => onPreviewAttachment?.(att)}
                  aria-label={`Preview ${att.filename}`}
                >
                  <Eye size={17} />
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                    onClick={() => handleDeleteAttachment(att)}
                    aria-label={`Remove ${att.filename}`}
                  >
                    <Trash2 size={17} />
                  </button>
                )}
              </div>

              {!readOnly && (
                <div className={styles.badgeRow}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnOutline}`}
                    style={{ flex: 1 }}
                    disabled={fAlign?.loading}
                    onClick={() => handleScanFile(att, co, ilo)}
                  >
                    {fAlign?.loading ? <MShimmerBar width={36} label="Scanning" /> : <Sparkles size={15} />}
                    <span>Scan File Alignment</span>
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnOutline}`}
                    style={{ flex: 1 }}
                    onClick={() => handleAddFileRow(att)}
                  >
                    <Plus size={15} />
                    <span>Add Point Row</span>
                  </button>
                </div>
              )}

              {fAlign?.result && (
                <MobileAlert tone={fAlign.result.overallStatus === 'aligned' ? 'success' : 'warning'}>
                  {fAlign.result.summary ||
                    (fAlign.result.overallStatus === 'aligned'
                      ? 'File aligns with this ILO.'
                      : 'Review alignment notes for this file.')}
                </MobileAlert>
              )}

              {attRows.map((row, ri) => (
                <div key={row._clientKey || row.id || ri} className={styles.card} style={{ background: 'var(--m-canvas)', gap: 8 }}>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Section / Item Range Label</label>
                    <input
                      type="text"
                      className={styles.input}
                      disabled={readOnly}
                      value={row.instruction || ''}
                      onChange={(e) => updateQuestion(row.id, { instruction: e.target.value })}
                      placeholder="e.g., Part I Items 1–10"
                    />
                  </div>
                  <div className={styles.twoColFields}>
                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>Bloom&apos;s Level</label>
                      <select
                        className={styles.select}
                        disabled={readOnly}
                        value={row.cognitiveLevel || ''}
                        onChange={(e) => updateQuestion(row.id, { cognitiveLevel: e.target.value })}
                      >
                        {allowed.map((lvl) => (
                          <option key={lvl} value={lvl}>{lvl}</option>
                        ))}
                      </select>
                    </div>
                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>Points</label>
                      <input
                        type="number"
                        min={1}
                        className={styles.input}
                        disabled={readOnly}
                        value={row.points ?? ''}
                        onChange={(e) =>
                          updateQuestion(row.id, {
                            points: e.target.value === '' ? '' : Math.max(0, Number(e.target.value)),
                          })
                        }
                      />
                    </div>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnDangerOutline}`}
                      onClick={() => deleteQuestion(row.id)}
                    >
                      <Trash2 size={15} />
                      <span>Remove Row</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          );
        })}

        {/* In-App Written Builder Items */}
        {builderItems.map((item, idx) => {
          const d = item.details || {};
          const choices = Array.isArray(d.choices) ? d.choices : ['', '', '', ''];
          const criteria = Array.isArray(d.criteria) ? d.criteria : [];
          const pairs = Array.isArray(d.pairs) ? d.pairs : [];
          const enumAnswers = Array.isArray(d.answers) ? d.answers : [];
          const accAnswers = Array.isArray(d.acceptedAnswers) ? d.acceptedAnswers : [d.answerKey || ''];

          return (
            <div key={item._clientKey || item.id || idx} className={styles.itemCard}>
              <div className={styles.itemCardHead}>
                <span className={styles.itemBadge}>Item {idx + 1} · {getItemTypeLabel(item.itemType)}</span>
                {!readOnly && (
                  <div className={styles.badgeRow}>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      aria-label={`Duplicate item ${idx + 1}`}
                      onClick={() => duplicateQuestion(item)}
                    >
                      <Copy size={16} />
                    </button>
                    <button
                      type="button"
                      className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                      aria-label={`Delete item ${idx + 1}`}
                      onClick={() => deleteQuestion(item.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Item Type</label>
                <select
                  className={styles.select}
                  disabled={readOnly}
                  value={item.itemType || 'multiple_choice'}
                  onChange={(e) => handleChangeItemType(item, e.target.value)}
                >
                  {WRITTEN_ITEM_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>

              <div className={styles.twoColFields}>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Bloom&apos;s Level</label>
                  <select
                    className={styles.select}
                    disabled={readOnly}
                    value={item.cognitiveLevel || ''}
                    onChange={(e) => updateQuestion(item.id, { cognitiveLevel: e.target.value })}
                  >
                    {allowed.map((lvl) => (
                      <option key={lvl} value={lvl}>{lvl}</option>
                    ))}
                  </select>
                </div>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Points</label>
                  <input
                    type="number"
                    min={1}
                    className={styles.input}
                    disabled={readOnly}
                    value={item.points ?? ''}
                    onChange={(e) =>
                      updateQuestion(item.id, {
                        points: e.target.value === '' ? '' : Math.max(0, Number(e.target.value)),
                      })
                    }
                  />
                </div>
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Question / Prompt</label>
                <textarea
                  className={styles.textarea}
                  disabled={readOnly}
                  value={item.instruction || ''}
                  onChange={(e) => updateQuestion(item.id, { instruction: e.target.value })}
                  placeholder="Enter the question stem or prompt…"
                />
              </div>

              {/* Type-specific fields */}
              {item.itemType === 'multiple_choice' && (
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Choices (tap letter to set answer key)</span>
                  {choices.map((choice, ci) => {
                    const letter = LETTERS[ci] || String(ci + 1);
                    const isKey = String(d.answerKey || 'A').toUpperCase() === letter;
                    return (
                      <div key={ci} className={styles.choiceRow}>
                        <button
                          type="button"
                          disabled={readOnly}
                          className={`${styles.choiceLetterBtn} ${isKey ? styles.choiceLetterCorrect : ''}`}
                          onClick={() => updateQuestionDetails(item.id, { answerKey: letter })}
                          aria-label={`Mark ${letter} as correct answer`}
                        >
                          {letter}
                        </button>
                        <input
                          type="text"
                          className={styles.input}
                          disabled={readOnly}
                          value={choice}
                          onChange={(e) => {
                            const next = [...choices];
                            next[ci] = e.target.value;
                            updateQuestionDetails(item.id, { choices: next });
                          }}
                          placeholder={`Option ${letter}`}
                        />
                        {!readOnly && choices.length > 2 && (
                          <button
                            type="button"
                            className={styles.iconBtn}
                            aria-label={`Remove option ${letter}`}
                            onClick={() => {
                              const next = choices.filter((_, i) => i !== ci);
                              updateQuestionDetails(item.id, { choices: next });
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {!readOnly && choices.length < 6 && (
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnOutline}`}
                      onClick={() => updateQuestionDetails(item.id, { choices: [...choices, ''] })}
                    >
                      <Plus size={15} />
                      <span>Add Choice</span>
                    </button>
                  )}
                </div>
              )}

              {item.itemType === 'true_false' && (
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Correct Answer</span>
                  <div className={styles.segmentedBar}>
                    {['True', 'False'].map((val) => (
                      <button
                        key={val}
                        type="button"
                        disabled={readOnly}
                        className={`${styles.segBtn} ${d.answerKey === val ? styles.segBtnActive : ''}`}
                        onClick={() => updateQuestionDetails(item.id, { answerKey: val })}
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontSize: 14 }}>
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={Boolean(d.tfModified)}
                      onChange={(e) => updateQuestionDetails(item.id, { tfModified: e.target.checked })}
                    />
                    <span>Modified True / False (student corrects False statements)</span>
                  </label>
                  {d.tfModified && d.answerKey === 'False' && (
                    <input
                      type="text"
                      className={styles.input}
                      disabled={readOnly}
                      value={d.correction || ''}
                      onChange={(e) => updateQuestionDetails(item.id, { correction: e.target.value })}
                      placeholder="Expected correction phrase…"
                    />
                  )}
                </div>
              )}

              {item.itemType === 'identification' && (
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Accepted Answers (comma-separated)</label>
                  <input
                    type="text"
                    className={styles.input}
                    disabled={readOnly}
                    value={accAnswers.join(', ')}
                    onChange={(e) => {
                      const list = e.target.value.split(',').map((s) => s.trim());
                      updateQuestionDetails(item.id, {
                        acceptedAnswers: list,
                        answerKey: list[0] || '',
                      });
                    }}
                    placeholder="e.g., Mitosis, Cell division"
                  />
                </div>
              )}

              {item.itemType === 'matching' && (
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Matching Pairs</span>
                  {pairs.map((p, pi) => (
                    <div key={pi} className={styles.twoColFields}>
                      <input
                        type="text"
                        className={styles.input}
                        disabled={readOnly}
                        value={p.prompt || ''}
                        onChange={(e) => {
                          const next = pairs.map((x, i) => (i === pi ? { ...x, prompt: e.target.value } : x));
                          updateQuestionDetails(item.id, { pairs: next });
                        }}
                        placeholder={`Col A #${pi + 1}`}
                      />
                      <input
                        type="text"
                        className={styles.input}
                        disabled={readOnly}
                        value={p.answer || ''}
                        onChange={(e) => {
                          const next = pairs.map((x, i) => (i === pi ? { ...x, answer: e.target.value } : x));
                          updateQuestionDetails(item.id, { pairs: next });
                        }}
                        placeholder={`Col B #${pi + 1}`}
                      />
                    </div>
                  ))}
                  {!readOnly && (
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnOutline}`}
                      onClick={() => updateQuestionDetails(item.id, { pairs: [...pairs, { prompt: '', answer: '' }] })}
                    >
                      <Plus size={15} />
                      <span>Add Pair</span>
                    </button>
                  )}
                </div>
              )}

              {item.itemType === 'enumeration' && (
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Expected Answers (one per line)</label>
                  <textarea
                    className={styles.textarea}
                    disabled={readOnly}
                    value={enumAnswers.join('\n')}
                    onChange={(e) =>
                      updateQuestionDetails(item.id, {
                        answers: e.target.value.split('\n'),
                      })
                    }
                    placeholder="Enter each expected answer on its own line…"
                  />
                </div>
              )}

              {isOpenEndedItemType(item.itemType) && (
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Scoring Method</label>
                  <select
                    className={styles.select}
                    disabled={readOnly}
                    value={d.scoringMethod || 'points_guide'}
                    onChange={(e) => updateQuestionDetails(item.id, { scoringMethod: e.target.value })}
                  >
                    {TASK_SCORING_METHODS.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>

                  {(d.scoringMethod || 'points_guide') === 'points_guide' && (
                    <textarea
                      className={styles.textarea}
                      disabled={readOnly}
                      value={d.answerGuide || ''}
                      onChange={(e) => updateQuestionDetails(item.id, { answerGuide: e.target.value })}
                      placeholder="Key points or sample answer guide…"
                    />
                  )}

                  {d.scoringMethod === 'analytic' && (
                    <>
                      {criteria.map((c, ci) => (
                        <div key={ci} className={styles.card} style={{ background: 'var(--m-canvas)', gap: 8 }}>
                          <div className={styles.twoColFields}>
                            <input
                              type="text"
                              className={styles.input}
                              disabled={readOnly}
                              value={c.name || ''}
                              onChange={(e) => {
                                const next = criteria.map((x, i) => (i === ci ? { ...x, name: e.target.value } : x));
                                updateQuestionDetails(item.id, { criteria: next });
                              }}
                              placeholder={`Criterion ${ci + 1}`}
                            />
                            <input
                              type="number"
                              min={1}
                              className={styles.input}
                              disabled={readOnly}
                              value={c.points ?? ''}
                              onChange={(e) => {
                                const next = criteria.map((x, i) =>
                                  i === ci ? { ...x, points: Math.max(0, Number(e.target.value) || 0) } : x
                                );
                                updateQuestion(item.id, {
                                  points: sumRubricCriteriaPoints(next),
                                  details: { ...d, criteria: next },
                                });
                              }}
                              placeholder="Pts"
                            />
                          </div>
                          <input
                            type="text"
                            className={styles.input}
                            disabled={readOnly}
                            value={c.description || ''}
                            onChange={(e) => {
                              const next = criteria.map((x, i) => (i === ci ? { ...x, description: e.target.value } : x));
                              updateQuestionDetails(item.id, { criteria: next });
                            }}
                            placeholder="What is assessed…"
                          />
                        </div>
                      ))}
                      {!readOnly && (
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnOutline}`}
                          onClick={() => {
                            const next = [...criteria, { name: `Criterion ${criteria.length + 1}`, description: '', points: 2 }];
                            updateQuestion(item.id, {
                              points: sumRubricCriteriaPoints(next),
                              details: { ...d, criteria: next },
                            });
                          }}
                        >
                          <Plus size={15} />
                          <span>Add Criterion</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {builderItems.length === 0 && iloFiles.length === 0 && (
          <div className={styles.emptyBox}>
            <FileText size={26} />
            <h3 className={styles.emptyTitle}>No assessment items yet</h3>
            <p className={styles.emptyHint}>
              Add in-app questions, generate suggestions with AI, or upload an exam document for {co.co} · {ilo.id}.
            </p>
          </div>
        )}
      </>
    );
  };

  /* ── Finals Performance / Output Page ── */
  const renderOutputPage = () => {
    const spec = outputSpec && typeof outputSpec === 'object' ? outputSpec : {};
    const outputIlos = activePage.outputIlos || [];
    const outputCriteria = (activeQuestions || []).filter(
      (q) => q.modeBucket === 'output' || q.itemType === 'output_criterion'
    );
    const instAtt = spec.instructionAttachmentId ? attachmentsById[Number(spec.instructionAttachmentId)] : null;
    const rubricAtt = spec.rubricAttachmentId ? attachmentsById[Number(spec.rubricAttachmentId)] : null;

    return (
      <>
        {/* Per-Output-ILO target status */}
        <div className={styles.card}>
          <span className={styles.fieldLabel}>Output ILO Point Targets</span>
          <div className={styles.badgeRow}>
            {outputIlos.map((ilo) => {
              const alloc = outputCriteria
                .filter((c) => c.co === ilo.co && c.ilo === ilo.id)
                .reduce((s, c) => s + (Number(c.points) || 0), 0);
              const target = Number(ilo.items) || 0;
              return (
                <span
                  key={`${ilo.co}|${ilo.id}`}
                  className={`${styles.pill} ${alloc === target && target > 0 ? styles.pillApproved : styles.pillReturned}`}
                >
                  {ilo.co} · {ilo.id}: {alloc}/{target} pts
                </span>
              );
            })}
          </div>
        </div>

        {/* Output Instructions Card */}
        <div className={styles.card}>
          <div className={styles.itemCardHead}>
            <strong style={{ fontSize: 15 }}>Output Brief &amp; Instructions</strong>
            {!readOnly && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                onClick={() =>
                  onOpenOutputAiSuggest?.({
                    outputIlos,
                    outputSpec: spec,
                    existingCriteria: outputCriteria,
                  })
                }
              >
                <Sparkles size={15} />
                <span>AI Rubric</span>
              </button>
            )}
          </div>

          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Project / Output Title</label>
            <input
              type="text"
              className={styles.input}
              disabled={readOnly}
              value={spec.title || ''}
              onChange={(e) => onChangeOutputSpec?.({ ...spec, title: e.target.value })}
              placeholder="e.g., Capstone Prototype & Technical Report"
            />
          </div>

          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Student Instructions</label>
            <textarea
              className={styles.textarea}
              disabled={readOnly}
              value={spec.instructions || ''}
              onChange={(e) => onChangeOutputSpec?.({ ...spec, instructions: e.target.value })}
              placeholder="Describe deliverables, requirements, and submission expectations…"
            />
          </div>

          {instAtt ? (
            <div className={styles.fileRow}>
              <FileText size={17} />
              <div className={styles.fileMeta}>
                <span className={styles.fileName}>{instAtt.filename}</span>
                <span className={styles.fileSub}>Attached instructions file</span>
              </div>
              <button type="button" className={styles.iconBtn} onClick={() => onPreviewAttachment?.(instAtt)} aria-label="Preview instructions file">
                <Eye size={16} />
              </button>
              {!readOnly && (
                <button
                  type="button"
                  className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                  onClick={() => handleRemoveOutputFile(instAtt.id, 'output_instructions')}
                  aria-label="Remove instructions file"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ) : !readOnly ? (
            <>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                disabled={uploading}
                onClick={() => outputInstInputRef.current?.click()}
              >
                <Upload size={15} />
                <span>Attach Instructions File (Optional)</span>
              </button>
              <input
                ref={outputInstInputRef}
                type="file"
                accept=".pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.txt"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleUploadOutputFile(f, 'output_instructions');
                }}
              />
            </>
          ) : null}
        </div>

        {/* Scoring Rubric Card */}
        <div className={styles.card}>
          <div className={styles.itemCardHead}>
            <strong style={{ fontSize: 15 }}>Scoring Rubric Criteria ({outputCriteria.length})</strong>
            {!readOnly && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                onClick={handleAddOutputCriterion}
              >
                <Plus size={15} />
                <span>Add Criterion</span>
              </button>
            )}
          </div>

          {rubricAtt ? (
            <div className={styles.fileRow}>
              <FileText size={17} />
              <div className={styles.fileMeta}>
                <span className={styles.fileName}>{rubricAtt.filename}</span>
                <span className={styles.fileSub}>Attached rubric file</span>
              </div>
              <button type="button" className={styles.iconBtn} onClick={() => onPreviewAttachment?.(rubricAtt)} aria-label="Preview rubric file">
                <Eye size={16} />
              </button>
              {!readOnly && (
                <button
                  type="button"
                  className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                  onClick={() => handleRemoveOutputFile(rubricAtt.id, 'output_rubric')}
                  aria-label="Remove rubric file"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ) : !readOnly ? (
            <>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnOutline}`}
                disabled={uploading}
                onClick={() => outputRubricInputRef.current?.click()}
              >
                <Upload size={15} />
                <span>Attach Rubric File (Optional)</span>
              </button>
              <input
                ref={outputRubricInputRef}
                type="file"
                accept=".pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.txt"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleUploadOutputFile(f, 'output_rubric');
                }}
              />
            </>
          ) : null}

          {outputCriteria.map((c, ci) => {
            const matchedIlo = outputIlos.find((i) => i.co === c.co && i.id === c.ilo) || outputIlos[0];
            const allowed = getAllowedCognitiveLevels(matchedIlo || c.ilo);
            return (
              <div key={c._clientKey || c.id || ci} className={styles.itemCard} style={{ background: 'var(--m-canvas)' }}>
                <div className={styles.itemCardHead}>
                  <span className={styles.itemBadge}>Criterion {ci + 1}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                      onClick={() => deleteQuestion(c.id)}
                      aria-label={`Delete criterion ${ci + 1}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>

                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Criterion Name</label>
                  <input
                    type="text"
                    className={styles.input}
                    disabled={readOnly}
                    value={c.details?.criterionName || ''}
                    onChange={(e) => updateQuestionDetails(c.id, { criterionName: e.target.value })}
                    placeholder="e.g., Technical Architecture"
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Description</label>
                  <textarea
                    className={styles.textarea}
                    style={{ minHeight: 72 }}
                    disabled={readOnly}
                    value={c.instruction || ''}
                    onChange={(e) => updateQuestion(c.id, { instruction: e.target.value })}
                    placeholder="Describe how students earn full points…"
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Mapped ILO</label>
                  <select
                    className={styles.select}
                    disabled={readOnly}
                    value={`${c.co}|${c.ilo}`}
                    onChange={(e) => {
                      const [nextCo, nextIlo] = e.target.value.split('|');
                      const target = outputIlos.find((i) => i.co === nextCo && i.id === nextIlo);
                      const nextAllowed = getAllowedCognitiveLevels(target || nextIlo);
                      updateQuestion(c.id, {
                        co: nextCo,
                        ilo: nextIlo,
                        iloId: target?.iloDbId || null,
                        cognitiveLevel: nextAllowed.includes(c.cognitiveLevel)
                          ? c.cognitiveLevel
                          : nextAllowed[nextAllowed.length - 1] || 'Creating',
                      });
                    }}
                  >
                    {outputIlos.map((ilo) => (
                      <option key={`${ilo.co}|${ilo.id}`} value={`${ilo.co}|${ilo.id}`}>
                        {ilo.co} · {ilo.id} ({ilo.items} pts)
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.twoColFields}>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Bloom&apos;s Level</label>
                    <select
                      className={styles.select}
                      disabled={readOnly}
                      value={c.cognitiveLevel || ''}
                      onChange={(e) => updateQuestion(c.id, { cognitiveLevel: e.target.value })}
                    >
                      {allowed.map((lvl) => (
                        <option key={lvl} value={lvl}>{lvl}</option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Points</label>
                    <input
                      type="number"
                      min={1}
                      className={styles.input}
                      disabled={readOnly}
                      value={c.points ?? ''}
                      onChange={(e) =>
                        updateQuestion(c.id, {
                          points: e.target.value === '' ? '' : Math.max(0, Number(e.target.value)),
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </>
    );
  };

  return (
    <section className={styles.sectionBlock} aria-label="Assessments Builder">
      {/* Horizontal ILO / Output Picker */}
      <div className={styles.chipRail} role="tablist" aria-label="Select ILO">
        {pages.map((p) => {
          const active = p.key === activePage.key;
          const prog = pageProgress[p.key] || { allocated: 0, target: 0 };
          const done = prog.target > 0 && prog.allocated === prog.target;
          const openCount = p.isOutputPage
            ? (openCommentsByIlo.__output_instructions || 0) + (openCommentsByIlo.__output_rubric || 0)
            : openCommentsByIlo[p.key] || 0;
          return (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`${styles.tabChip} ${active ? styles.tabChipActive : ''}`}
              onClick={() => setSelectedKey(p.key)}
            >
              {done ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
              <span>{p.label}</span>
              <span className={styles.tabCount}>
                {prog.allocated}/{prog.target}
              </span>
              {openCount > 0 && (
                <span className={`${styles.pill} ${styles.pillReturned}`} style={{ padding: '1px 6px' }}>
                  {openCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activePage.isOutputPage ? renderOutputPage() : renderWrittenPage()}
    </section>
  );
}
