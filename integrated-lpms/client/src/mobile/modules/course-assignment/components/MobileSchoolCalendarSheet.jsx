import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Sparkles,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SchoolCalendarsAPI } from '../../../../modules/course-assignment/services/api.js';
import { calendarOrderIssue } from '../../../../modules/course-assignment/services/schoolCalendar.js';
import { loadPdfjs } from '../../../../modules/course-assignment/utils/pdfjs.js';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MBone, MLoading, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import ca from '../styles/CourseAssignmentMobile.module.css';

const FIELDS = [
  ['start_date', 'Start of Semester'],
  ['end_date', 'End of Semester'],
  ['classes_start', 'Start of classes'],
  ['prelim_exam', 'Prelim exam'],
  ['midterm_exam', 'Midterm exam'],
  ['semifinal_exam', 'Semi-final exam'],
  ['final_exam', 'Final exam'],
];

const SEMESTER_NAMES = { '1st': 'First Semester', '2nd': 'Second Semester', Summer: 'Summer' };
const SOURCE_NAMES = { pdf: 'Read from PDF text', ocr: 'Scanned by OCR', ai: 'Scanned by AI' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

const calDay = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
};
const shortDay = (ymd) => calDay(ymd).replace(/, \d{4}$/, '');

const ACCEPT = '.png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf';
const MAX_BYTES = 10 * 1024 * 1024;
const TYPE_MESSAGE = 'Upload a PNG, JPG, WEBP picture, or a PDF of the school calendar.';

function fileProblem(file) {
  if (!file) return TYPE_MESSAGE;
  if (!/\.(png|jpe?g|webp|pdf)$/i.test(file.name || '')) return TYPE_MESSAGE;
  if (file.size > MAX_BYTES) return 'That file is larger than 10 MB.';
  if (file.size === 0) return 'That file is empty.';
  return null;
}

const isPdfFile = (cal, file) =>
  file ? /\.pdf$/i.test(file.name) || file.type === 'application/pdf' : cal && cal.mime === 'application/pdf';

function MobilePdfCanvas({ url }) {
  const canvasRef = useRef(null);
  const [failed, setFailed] = useState(false);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    let off = false;
    let doc = null;
    setDrawn(false);
    setFailed(false);
    (async () => {
      try {
        const pdfjs = await loadPdfjs();
        doc = await pdfjs.getDocument({ url, withCredentials: true, isEvalSupported: false }).promise;
        const page = await doc.getPage(1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1800 / base.width });
        const canvas = canvasRef.current;
        if (off || !canvas) return;
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        if (!off) setDrawn(true);
      } catch {
        if (!off) setFailed(true);
      }
    })();
    return () => {
      off = true;
      if (doc) doc.destroy();
    };
  }, [url]);

  if (failed) {
    return (
      <div style={{ padding: 20, textAlign: 'center', fontSize: 14, color: '#6B7280' }}>
        The PDF preview could not be rendered inline.
      </div>
    );
  }

  return (
    <>
      {!drawn && (
        <MLoading label="Loading school calendar preview…">
          <MBone h={340} radius={10} />
        </MLoading>
      )}
      <canvas
        ref={canvasRef}
        aria-label="School calendar, page 1"
        style={{ display: drawn ? 'block' : 'none', width: '100%', height: 'auto' }}
      />
    </>
  );
}

function MobileCalendarPreview({ preview, bbox, label }) {
  const [zoomed, setZoomed] = useState(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 13, color: '#6B7280' }}>
          {bbox ? 'This semester is outlined in purple.' : 'Tap Zoom to inspect small text.'}
        </span>
        <button
          type="button"
          className={`${ca.btn} ${ca.btnSecondary}`}
          style={{ minHeight: 40, padding: '0 12px', fontSize: 13 }}
          onClick={() => setZoomed((z) => !z)}
        >
          {zoomed ? <ZoomOut size={15} aria-hidden="true" /> : <ZoomIn size={15} aria-hidden="true" />}
          <span>{zoomed ? 'Fit' : 'Zoom 2×'}</span>
        </button>
      </div>

      <div
        style={{
          overflow: 'auto',
          borderRadius: 12,
          border: '1px solid #E5E7EB',
          background: '#F1F5F9',
          maxHeight: '55vh',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <div style={{ position: 'relative', width: zoomed ? '200%' : '100%' }}>
          {preview.kind === 'pdf' ? (
            <MobilePdfCanvas url={preview.url} />
          ) : (
            <img
              src={preview.url}
              alt={label}
              style={{ display: 'block', width: '100%', height: 'auto' }}
            />
          )}
          {bbox && (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: `${bbox.x * 100}%`,
                top: `${bbox.y * 100}%`,
                width: `${bbox.w * 100}%`,
                height: `${bbox.h * 100}%`,
                border: '2px solid #7C3AED',
                borderRadius: 4,
                boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.28)',
                pointerEvents: 'none',
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Full-screen mobile/tablet review sheet for dates extracted from the school calendar.
 */
export function MobileSchoolCalendarReviewSheet({ open, data, preview, onCancel, onUse }) {
  const [values, setValues] = useState({});
  const [showEvents, setShowEvents] = useState(false);
  const [activeTab, setActiveTab] = useState('dates'); // 'dates' | 'preview'

  useEffect(() => {
    if (!open || !data) return;
    setValues({ ...(data.fields || {}) });
    setShowEvents(false);
    setActiveTab('dates');
  }, [open, data]);

  const d = data || {};
  const sources = d.sources || {};
  const alternatives = d.alternatives || {};
  const notInCalendar = new Set(d.notInCalendar || []);
  const order = calendarOrderIssue(values);
  const warnings = (d.warnings || []).filter((w) => !/must be on or after/.test(w));
  const semName = d.block ? SEMESTER_NAMES[d.block.key] || '' : '';
  const label = `${semName ? `${semName} ` : ''}school calendar`;
  const filled = Object.values(values).filter(Boolean).length;

  const subtitleParts = [
    semName && `${semName}${d.block?.schoolYear ? ` · SY ${d.block.schoolYear}` : ''}`,
    d.source && SOURCE_NAMES[d.source],
    d.original_name,
  ].filter(Boolean);

  return (
    <FullScreenSheet
      open={Boolean(open && data && preview)}
      onClose={onCancel}
      title="Check Extracted Dates"
      subtitle={subtitleParts.join(' · ')}
      zIndex={3450}
      footer={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
          <div style={{ fontSize: 12.5, color: '#6B7280', textAlign: 'center' }}>
            Nothing is saved until you tap Save on the term form.
          </div>
          <div className={ca.sheetFooterRow}>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
              disabled={filled === 0}
              onClick={() =>
                onUse(Object.fromEntries(Object.entries(values).filter(([, x]) => Boolean(x))))
              }
            >
              <Sparkles size={15} aria-hidden="true" />
              <span>Use Dates ({filled})</span>
            </button>
          </div>
        </div>
      }
    >
      {data && preview && (
        <div className={ca.pageStack}>
          {(warnings.length > 0 || order) && (
            <MobileAlert tone="warning">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {warnings.map((w) => (
                  <div key={w}>{w}</div>
                ))}
                {order && <div>{order.message}</div>}
              </div>
            </MobileAlert>
          )}

          <div className={ca.segmented} role="tablist" aria-label="Calendar scan view">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'dates'}
              className={`${ca.segmentBtn} ${activeTab === 'dates' ? ca.segmentBtnActive : ''}`}
              onClick={() => setActiveTab('dates')}
            >
              Extracted Dates ({filled}/7)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'preview'}
              className={`${ca.segmentBtn} ${activeTab === 'preview' ? ca.segmentBtnActive : ''}`}
              onClick={() => setActiveTab('preview')}
            >
              Calendar File
            </button>
          </div>

          {activeTab === 'preview' ? (
            <MobileCalendarPreview
              preview={preview}
              bbox={d.block && d.block.bbox}
              label={label}
            />
          ) : (
            <div className={ca.formStack}>
              {FIELDS.map(([key, name]) => {
                const v = values[key] || '';
                const src = sources[key];
                const alts = alternatives[key];
                const changed = v !== ((d.fields || {})[key] || '');
                const badOrder = Boolean(order && order.key === key);

                return (
                  <div key={key} className={ca.fieldGroup}>
                    <label htmlFor={`m-cal-${key}`} className={ca.fieldLabel}>
                      <span>{name}</span>
                      {!v && !notInCalendar.has(key) && (
                        <span
                          className={ca.statusPill}
                          style={{ background: '#FFFBEB', color: '#92400E', border: '1px solid #FDE68A' }}
                        >
                          Not found
                        </span>
                      )}
                      {!v && notInCalendar.has(key) && (
                        <span style={{ fontSize: 12.5, color: '#6B7280', fontWeight: 500 }}>
                          Not in calendar
                        </span>
                      )}
                    </label>
                    <input
                      id={`m-cal-${key}`}
                      type="date"
                      className={`${ca.input} ${badOrder ? ca.inputInvalid : ''}`}
                      value={v}
                      onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
                    />
                    {(v || src || changed || (!v && !notInCalendar.has(key))) && (
                      <div className={ca.fieldHint}>
                        {v && <strong style={{ color: '#111827' }}>{calDay(v)}</strong>}
                        {v && (src || changed) ? ' · ' : ''}
                        {changed ? 'Edited manually' : src ? src.text : ''}
                        {!v && !notInCalendar.has(key)
                          ? 'Not detected — check the Calendar File tab or leave blank.'
                          : ''}
                      </div>
                    )}
                    {alts && alts.length > 1 && (
                      <div className={ca.chipRow} role="radiogroup" aria-label={`${name} choices`}>
                        {alts.map((a) => {
                          const selected = v === a.value;
                          return (
                            <button
                              key={`${a.value}-${a.label || ''}`}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className={`${ca.filterPill} ${selected ? ca.filterPillActive : ''}`}
                              style={{ minHeight: 38, fontSize: 13 }}
                              onClick={() => setValues((prev) => ({ ...prev, [key]: a.value }))}
                            >
                              {(a.label ? `${a.label} · ` : '') + shortDay(a.value)}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {(d.events || []).length > 0 && (
                <div
                  style={{
                    borderTop: '1px solid #E5E7EB',
                    paddingTop: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <button
                    type="button"
                    className={`${ca.btn} ${ca.btnGhost}`}
                    style={{ justifyContent: 'flex-start', paddingLeft: 0 }}
                    aria-expanded={showEvents}
                    onClick={() => setShowEvents((s) => !s)}
                  >
                    {showEvents ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <span>Other dates in this semester ({d.events.length})</span>
                  </button>
                  {showEvents && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {d.events.map((e, i) => (
                        <div key={i} className={ca.infoRow} style={{ padding: '4px 0' }}>
                          <span className={ca.infoLabel} style={{ color: '#111827', fontWeight: 600 }}>
                            {e.date
                              ? shortDay(e.date) + (e.end ? ` – ${shortDay(e.end)}` : '')
                              : e.dateText || '—'}
                          </span>
                          <span className={ca.infoValue}>{e.event}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </FullScreenSheet>
  );
}

/**
 * Mobile trigger block inside Edit/Create Term forms to scan or reuse the school calendar.
 */
export function MobileSchoolCalendarFill({
  schoolYear,
  semester,
  purpose = 'create',
  disabled = false,
  onApply,
  autoScanKey = null,
}) {
  const inputRef = useRef(null);
  const [kept, setKept] = useState(null);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    let off = false;
    setKept(null);
    if (!/^\d{4}-\d{4}$/.test(String(schoolYear || ''))) return undefined;
    SchoolCalendarsAPI.latest(schoolYear)
      .then((r) => {
        if (!off) setKept(r && r.calendar ? r.calendar : null);
      })
      .catch(() => {
        if (!off) setKept(null);
      });
    return () => {
      off = true;
    };
  }, [schoolYear]);

  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return undefined;
    }
    const t = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(t);
  }, [busy]);

  const closeReview = useCallback(() => {
    setReview((r) => {
      if (r?.preview?.local) URL.revokeObjectURL(r.preview.url);
      return null;
    });
  }, []);

  const show = (data, file) => {
    if (data.message) {
      setError(data.message);
      return;
    }
    const preview = file
      ? { kind: isPdfFile(null, file) ? 'pdf' : 'image', url: URL.createObjectURL(file), local: true }
      : { kind: isPdfFile(data) ? 'pdf' : 'image', url: SchoolCalendarsAPI.fileUrl(data), local: false };
    setReview({ data, preview });
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = fileProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setBusy(true);
    try {
      const data = await SchoolCalendarsAPI.upload(file, { semester, school_year: schoolYear, purpose });
      if (!alive.current) return;
      setKept(data);
      show(data, file);
    } catch (err) {
      if (alive.current) setError(err?.message || "Couldn't read the calendar.");
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const fromKept = async (auto = false) => {
    setError('');
    setBusy(true);
    try {
      const r = await SchoolCalendarsAPI.latest(schoolYear, { semester, purpose });
      if (!alive.current) return;
      if (!r || !r.calendar) {
        setKept(null);
        if (!auto && inputRef.current) inputRef.current.click();
        return;
      }
      show(r.calendar, null);
    } catch (err) {
      if (alive.current) setError(err?.message || "Couldn't open the calendar.");
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const pick = () => {
    setError('');
    inputRef.current?.click();
  };

  const autoDone = useRef(null);
  useEffect(() => {
    if (autoScanKey == null || autoDone.current === autoScanKey) return;
    if (!kept || kept.school_year !== schoolYear || disabled || busy) return;
    autoDone.current = autoScanKey;
    fromKept(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoScanKey, kept, schoolYear, disabled, busy]);

  const btnLabel = kept?.school_year
    ? `Fill from ${kept.school_year} calendar`
    : 'Fill from school calendar';

  return (
    <div
      style={{
        background: '#F8FAFC',
        border: '1px solid #E5E7EB',
        borderRadius: 12,
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        onChange={onFile}
        style={{ display: 'none' }}
        tabIndex={-1}
        aria-hidden="true"
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button
          type="button"
          className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFull}`}
          disabled={disabled || busy}
          onClick={kept ? () => fromKept(false) : pick}
        >
          {busy ? (
            <>
              <MShimmerBar inline tone="dark" width={26} label="Scanning…" />
              <span>Scanning calendar…</span>
            </>
          ) : (
            <>
              {kept ? <Sparkles size={16} color="#7C3AED" style={{ flexShrink: 0 }} aria-hidden="true" /> : <Upload size={16} style={{ flexShrink: 0 }} aria-hidden="true" />}
              <span>{btnLabel}</span>
            </>
          )}
        </button>

        {kept && !busy && (
          <button
            type="button"
            className={`${ca.btn} ${ca.btnGhost} ${ca.btnFull}`}
            style={{ minHeight: 40, fontSize: 13.5 }}
            disabled={disabled}
            onClick={pick}
          >
            Upload a different calendar
          </button>
        )}
      </div>

      <div style={{ fontSize: 13, color: '#6B7280', lineHeight: 1.4 }} aria-live="polite">
        {busy && slow
          ? 'Scanning can take a few seconds…'
          : kept
            ? `Uses the uploaded calendar for ${kept.school_year}. Review every date before saving.`
            : 'Upload a PDF or image of the official calendar to auto-fill semester dates.'}
      </div>

      {error && (
        <div className={ca.fieldError} role="alert">
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <MobileSchoolCalendarReviewSheet
        open={Boolean(review)}
        data={review?.data}
        preview={review?.preview}
        onCancel={closeReview}
        onUse={(vals) => {
          onApply(vals);
          closeReview();
        }}
      />
    </div>
  );
}

/**
 * Button + Full-Screen viewer for the kept school calendar of a school year.
 */
export function MobileSchoolCalendarLink({ schoolYear }) {
  const [cal, setCal] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let off = false;
    setCal(null);
    if (!/^\d{4}-\d{4}$/.test(String(schoolYear || ''))) return undefined;
    SchoolCalendarsAPI.latest(schoolYear)
      .then((r) => {
        if (!off) setCal(r && r.calendar ? r.calendar : null);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [schoolYear]);

  if (!cal) return null;
  const pdf = cal.mime === 'application/pdf';
  const fileUrl = SchoolCalendarsAPI.fileUrl(cal);

  return (
    <>
      <button
        type="button"
        className={`${ca.btn} ${ca.btnSecondary}`}
        style={{ alignSelf: 'flex-start' }}
        onClick={() => setOpen(true)}
      >
        <FileText size={16} aria-hidden="true" />
        <span>View School Calendar</span>
      </button>

      <FullScreenSheet
        open={open}
        onClose={() => setOpen(false)}
        title={`School Calendar ${cal.school_year || ''}`}
        subtitle={cal.original_name || undefined}
        zIndex={3450}
        footer={
          <div className={ca.sheetFooterRow}>
            <a
              href={fileUrl}
              target="_blank"
              rel="noreferrer"
              className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={15} aria-hidden="true" />
              <span>Open File</span>
            </a>
            <button
              type="button"
              className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
              onClick={() => setOpen(false)}
            >
              Close
            </button>
          </div>
        }
      >
        <MobileCalendarPreview
          preview={{ kind: pdf ? 'pdf' : 'image', url: fileUrl }}
          bbox={null}
          label={`School calendar ${cal.school_year || ''}`}
        />
      </FullScreenSheet>
    </>
  );
}

export default MobileSchoolCalendarFill;
