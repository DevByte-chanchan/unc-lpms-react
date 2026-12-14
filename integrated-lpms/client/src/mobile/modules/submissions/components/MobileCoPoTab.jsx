import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, FileText } from 'lucide-react';
import unclogo from '../../../../assets/unclogo.png';
import { useTermFilter } from '../../../../shared/period.jsx';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import { openCourseDocument } from '../../../../modules/submissions/utils/courseDocuments.js';
import { buildCoPoHtml } from '../../../../modules/submissions/utils/syllabusPdfHtml.js';
import { courseOptions } from '../../../../modules/submissions/utils/offeringLabels.js';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileCoursePickerSheet } from './MobileCoursePickerSheet.jsx';
import { MobileCourseDocumentBar } from './MobileCourseDocumentBar.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

const withoutNumber = (text) => String(text || '').replace(/^\s*CO\s*\d+\s*[:.-]\s*/i, '');

/**
 * Mobile & Tablet CO and PO Alignment Tab (mirrors CoPoAlignment.jsx).
 */
export function MobileCoPoTab() {
  const [offerings, setOfferings] = useState(null);
  const [offeringId, setOfferingId] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [uploaded, setUploaded] = useState(null);
  const [docLoading, setDocLoading] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [exportFile, setExportFile] = useState(null);

  const termFilter = useTermFilter();

  useEffect(() => {
    if (!termFilter.periodsLoaded) return undefined;
    let live = true;
    setOfferings(null);
    setError('');
    fetchJson('/api/assignments?limit=500&includeOfferings=true')
      .then((response) => {
        if (!live) return;
        const rows = Array.isArray(response) ? response : response.data || [];
        const { options, selected } = courseOptions(rows, termFilter);
        setOfferings(options);
        setOfferingId(selected);
      })
      .catch((err) => {
        if (live) {
          setOfferings([]);
          setError(apiErrorMessage(err, 'Could not load your courses.'));
        }
      });
    return () => {
      live = false;
    };
  }, [termFilter.year, termFilter.sem, termFilter.periodsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!offeringId) return undefined;
    let live = true;
    setData(null);
    setError('');
    fetchJson(`/api/course-outcome-alignment/${offeringId}`)
      .then((result) => {
        if (live) setData(result);
      })
      .catch((err) => {
        if (live) setError(apiErrorMessage(err, 'Could not load the course outcomes.'));
      });
    return () => {
      live = false;
    };
  }, [offeringId]);

  const current = useMemo(
    () => (offerings || []).find((item) => item.id === offeringId),
    [offerings, offeringId]
  );

  const sheet = uploaded?.parsed?.cos || null;
  const outcomes = sheet
    ? sheet.map((co, i) => ({
        id: `sheet-${i}`,
        description: co.description,
        poMappings: co.poMappings,
      }))
    : [];
  const planPos = data?.programOutcomes || [];
  const sheetWidth = sheet ? Math.max(0, ...sheet.map((co) => (co.poMappings || []).length)) : 0;
  const programOutcomes =
    sheetWidth > planPos.length
      ? [
          ...planPos,
          ...Array.from({ length: sheetWidth - planPos.length }, (_, i) => ({
            key: `PO${planPos.length + i + 1}`,
            description: '',
          })),
        ]
      : planPos;

  const handleExport = () => {
    if (uploaded && !sheet) {
      openCourseDocument(offeringId, 'co-po', uploaded).catch(() =>
        setError('The uploaded file could not be opened.')
      );
      return;
    }
    if (!outcomes.length || !current) return;
    const logoUrl = new URL(unclogo, window.location.origin).href;
    const cos = outcomes.map((outcome, index) => ({
      description: `CO${index + 1}: ${withoutNumber(outcome.description)}`,
      poMappings: outcome.poMappings,
    }));
    const html = buildCoPoHtml(cos, current.code, current.name, logoUrl);
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    setExportFile({
      title: `${current.code} · CO & PO Alignment`,
      file_name: `${current.code}_CO_PO.html`,
      file_url: url,
      course_id: current.code,
      course_name: current.name,
    });
  };

  const closeExport = () => {
    if (exportFile?.file_url?.startsWith('blob:')) URL.revokeObjectURL(exportFile.file_url);
    setExportFile(null);
  };

  return (
    <div className={styles.pageStack}>
      <div className={styles.toolbarStack}>
        <MobileTermPicker fullWidth hidePlanned />
        <MobileCoursePickerSheet
          options={offerings || []}
          value={offeringId}
          onChange={setOfferingId}
          loading={offerings === null}
        />
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`}
          disabled={!outcomes.length && !uploaded}
          onClick={handleExport}
        >
          <Download size={16} aria-hidden="true" />
          <span>Export CO &amp; PO</span>
        </button>
      </div>

      <MobileCourseDocumentBar
        pcId={offeringId}
        kind="co-po"
        label="CO and PO alignment"
        onChange={setUploaded}
        onLoadingChange={setDocLoading}
      />

      {error && <MobileAlert tone="error">{error}</MobileAlert>}

      {current && sheet && (
        <div className={styles.pillRow}>
          <span className={`${styles.pill} ${styles.pillPending}`}>I · Introductory</span>
          <span className={`${styles.pill} ${styles.pillReturned}`}>E · Enabling</span>
          <span className={`${styles.pill} ${styles.pillApproved}`}>D · Demonstrative</span>
        </div>
      )}

      {offerings === null && !error && <MCardSkeleton count={3} label="Loading courses…" />}

      {offerings !== null && offerings.length === 0 && !error && (
        <div className={styles.emptyBox}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <FileText size={22} />
          </span>
          <h3 className={styles.emptyTitle}>No course assigned</h3>
          <p className={styles.emptyHint}>No course is assigned in your program for this term.</p>
        </div>
      )}

      {current && docLoading && <MCardSkeleton count={3} label="Loading CO and PO alignment…" />}

      {current && !docLoading && !sheet && (
        <div className={styles.emptyBox}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <FileText size={22} />
          </span>
          <h3 className={styles.emptyTitle}>
            {uploaded
              ? 'CO and PO alignment is uploaded as a PDF'
              : 'No CO and PO alignment uploaded yet'}
          </h3>
          <p className={styles.emptyHint}>
            {uploaded
              ? 'Tap Export CO & PO above to open the uploaded PDF.'
              : 'Upload an Excel or PDF file above (or scan a printed copy).'}
          </p>
        </div>
      )}

      {current && sheet && (
        <div className={styles.cardGrid}>
          {outcomes.map((outcome, idx) => {
            const activeMappings = programOutcomes
              .map((po, pi) => ({ key: po.key, mark: outcome.poMappings?.[pi] || '' }))
              .filter((m) => Boolean(m.mark));
            return (
              <article key={outcome.id} className={styles.card}>
                <div className={styles.pillRow}>
                  <span className={`${styles.pill} ${styles.pillPending}`}>CO{idx + 1}</span>
                </div>
                <div style={{ fontSize: 15, color: 'var(--m-ink)', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                  {withoutNumber(outcome.description)}
                </div>
                <div className={styles.markGrid}>
                  {activeMappings.length > 0 ? (
                    activeMappings.map((m) => (
                      <div
                        key={m.key}
                        className={`${styles.markCellCard} ${styles.markCellActive}`}
                      >
                        <span className={styles.markCode}>{m.key}</span>
                        <span className={styles.markValue}>{m.mark}</span>
                      </div>
                    ))
                  ) : (
                    <span style={{ fontSize: 13, color: 'var(--m-ink-faint)', gridColumn: '1 / -1' }}>
                      No PO mappings marked.
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {programOutcomes.length > 0 && (
        <div className={styles.accordionCard}>
          <button
            type="button"
            className={styles.accordionTrigger}
            onClick={() => setLegendOpen((v) => !v)}
            aria-expanded={legendOpen}
          >
            <span>Program outcomes legend ({programOutcomes.length})</span>
            {legendOpen ? (
              <ChevronUp size={18} aria-hidden="true" />
            ) : (
              <ChevronDown size={18} aria-hidden="true" />
            )}
          </button>
          {legendOpen && (
            <div className={styles.accordionBody}>
              {programOutcomes.map((po) => (
                <div key={po.key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <span className={`${styles.pill} ${styles.pillNeutral}`} style={{ flexShrink: 0 }}>
                    {po.key}
                  </span>
                  <span style={{ fontSize: 13.5, color: 'var(--m-ink-soft)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                    {String(po.description || '').replace(/^\s*[A-Z]*-?PO\s*\d+\s*:\s*/i, '') ||
                      '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <MobileExportDocumentSheet
        open={Boolean(exportFile)}
        file={exportFile}
        kind="CO & PO Alignment"
        onClose={closeExport}
      />
    </div>
  );
}

export default MobileCoPoTab;
