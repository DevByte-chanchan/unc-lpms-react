import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import unclogo from '../../../../assets/unclogo.png';
import { useTermFilter } from '../../../../shared/period.jsx';
import { fetchJson, apiErrorMessage } from '../../../../modules/submissions/utils/api.js';
import {
  downloadFromApi,
  openCourseDocument,
} from '../../../../modules/submissions/utils/courseDocuments.js';
import { buildCoaepHtml } from '../../../../modules/submissions/utils/syllabusPdfHtml.js';
import { courseOptions } from '../../../../modules/submissions/utils/offeringLabels.js';
import { fetchFormInfo } from '../../../../modules/submissions/utils/formSettings.js';
import { buildGeneratedCoaepRecord } from '../../../../modules/submissions/utils/generatedCoaepRecord.js';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MobileExportDocumentSheet } from '../../../components/MobileExportDocumentSheet.jsx';
import { MCardSkeleton } from '../../../components/MobileSkeleton.jsx';
import { MobileTermPicker } from '../../../components/MobileTermPicker.jsx';
import { MobileCoursePickerSheet } from './MobileCoursePickerSheet.jsx';
import { MobileCourseDocumentBar } from './MobileCourseDocumentBar.jsx';
import styles from '../styles/SubmissionsMobile.module.css';

/**
 * Mobile & Tablet COAEP Tab (mirrors COAEPView.jsx).
 * Renders COAEP Course Outcomes + ILOs + Assessment Tools + Performance Targets as clean stacked cards.
 */
export function MobileCoaepTab() {
  const [offeringId, setOfferingId] = useState('');
  const [courses, setCourses] = useState(null);
  const [serverCoaep, setServerCoaep] = useState(undefined);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [uploaded, setUploaded] = useState(null);
  const [statusMap, setStatusMap] = useState(null);
  const [docLoading, setDocLoading] = useState(false);
  const [exportFile, setExportFile] = useState(null);

  const termFilter = useTermFilter();

  useEffect(() => {
    if (!termFilter.periodsLoaded) return undefined;
    let active = true;
    setCourses(null);
    setStatusMap(null);
    setLoadError('');
    fetchJson('/api/assignments?limit=500&includeOfferings=true')
      .then((response) => {
        if (!active) return;
        const rows = Array.isArray(response) ? response : response.data || [];
        const { options, selected } = courseOptions(rows, termFilter);
        setCourses(options);
        setOfferingId(selected);
        if (options.length) {
          fetchJson(`/api/coaep-status?ids=${options.map((o) => o.id).join(',')}`)
            .then((s) => {
              if (active) setStatusMap(s);
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (active) {
          setCourses([]);
          setLoadError(apiErrorMessage(err, 'Could not load your courses.'));
        }
      });
    return () => {
      active = false;
    };
  }, [termFilter.year, termFilter.sem, termFilter.periodsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const course = (courses || []).find((item) => item.id === offeringId);
  const courseCode = course?.code || '';

  useEffect(() => {
    if (!courseCode) return undefined;
    let active = true;
    setServerCoaep(undefined);
    fetchJson(`/api/coaep/${encodeURIComponent(courseCode)}?pcId=${encodeURIComponent(offeringId)}`)
      .then((payload) => {
        if (active) {
          setServerCoaep(payload);
          setError('');
        }
      })
      .catch((err) => {
        if (!active) return;
        setServerCoaep(null);
        if (err.status !== 404) setError(apiErrorMessage(err, 'Could not load the COAEP.'));
      });
    return () => {
      active = false;
    };
  }, [courseCode, offeringId]);

  const sheet = uploaded?.parsed?.cos || null;
  const generatedRecord = sheet
    ? buildGeneratedCoaepRecord({
        courseCode,
        courseName: course?.name,
        payload: { ...(serverCoaep || {}), cos: sheet },
      })
    : null;

  const incomplete = generatedRecord
    ? generatedRecord.cos.filter((co) => !co.ilos?.length).length +
      generatedRecord.cos
        .flatMap((co) => co.ilos || [])
        .filter((ilo) => !(ilo.assessments || []).some((a) => String(a.name || '').trim())).length
    : 0;

  const exportExcel = async () => {
    if (!generatedRecord) return;
    setError('');
    try {
      const formInfo = await fetchFormInfo();
      const fileName = `${courseCode}_COAEP${generatedRecord.approved ? '' : '_DRAFT'}`;
      await downloadFromApi('/api/course-documents/export/coaep', `${fileName}.xlsx`, {
        record: {
          ...generatedRecord,
          docControlNo: formInfo?.coaep?.docControlNo,
          effectivity: formInfo?.coaep?.effectivity,
          revisionNo: formInfo?.coaep?.revisionNo,
        },
        fileName,
      });
    } catch {
      setError('The Excel file could not be generated.');
    }
  };

  const handleExportPdf = async () => {
    if (uploaded && !sheet) {
      openCourseDocument(offeringId, 'coaep', uploaded).catch(() =>
        setError('The uploaded file could not be opened.')
      );
      return;
    }
    if (!generatedRecord) return;
    const logoUrl = new URL(unclogo, window.location.origin).href;
    const formInfo = await fetchFormInfo();
    const html = buildCoaepHtml(generatedRecord, logoUrl, { formInfo });
    const fileUrl = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const fileName = `${courseCode}_generated_COAEP${
      generatedRecord.approved ? '' : '_DRAFT'
    }.html`;
    setExportFile({
      title: `${courseCode} · COAEP`,
      file_name: fileName,
      file_url: fileUrl,
      course_id: courseCode,
      course_name: course?.name || '',
      period_label: generatedRecord.sourceLabel,
    });
  };

  const closeExport = () => {
    if (exportFile?.file_url?.startsWith('blob:')) URL.revokeObjectURL(exportFile.file_url);
    setExportFile(null);
  };

  const isLoading =
    (courses === null && !loadError) ||
    (serverCoaep === undefined && Boolean(courseCode)) ||
    (Boolean(offeringId) && docLoading);

  return (
    <div className={styles.pageStack}>
      <div className={styles.toolbarStack}>
        <MobileTermPicker fullWidth hidePlanned />
        <MobileCoursePickerSheet
          options={courses || []}
          value={offeringId}
          onChange={setOfferingId}
          status={statusMap}
          loading={courses === null}
        />

        {((generatedRecord && !incomplete) || uploaded) && (
          <div style={{ display: 'flex', gap: 8 }}>
            {generatedRecord && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSecondary}`}
                style={{ flex: 1 }}
                onClick={exportExcel}
              >
                <FileSpreadsheet size={16} aria-hidden="true" />
                <span>Excel</span>
              </button>
            )}
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              style={{ flex: 1 }}
              onClick={handleExportPdf}
            >
              <Download size={16} aria-hidden="true" />
              <span>Export PDF</span>
            </button>
          </div>
        )}
      </div>

      <MobileCourseDocumentBar
        pcId={offeringId}
        kind="coaep"
        label="COAEP"
        onChange={setUploaded}
        onLoadingChange={setDocLoading}
      />

      {(loadError || error) && <MobileAlert tone="error">{loadError || error}</MobileAlert>}

      {generatedRecord && incomplete > 0 ? (
        <div className={styles.emptyBox}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <FileText size={22} />
          </span>
          <h3 className={styles.emptyTitle}>This COAEP is not complete yet</h3>
          <p className={styles.emptyHint}>
            {incomplete} of the plan&apos;s learning outcomes{' '}
            {incomplete === 1 ? 'has' : 'have'} no assessment tool. Upload a complete COAEP above to
            view or export.
          </p>
        </div>
      ) : generatedRecord ? (
        <div className={styles.pageStack}>
          {generatedRecord.cos.map((co, ci) => {
            const ilos = co.ilos?.length ? co.ilos : [{ outcome: '', assessments: [] }];
            return (
              <article key={ci} className={styles.card}>
                <div className={styles.pillRow}>
                  <span className={`${styles.pill} ${styles.pillPending}`}>CO{ci + 1}</span>
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--m-ink)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                  {co.statement}
                </div>

                {ilos.map((ilo, ii) => (
                  <div key={ii} className={styles.iloNestedCard}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-ink-muted)', textTransform: 'uppercase' }}>
                      Intended Learning Outcome {ii + 1}
                    </div>
                    <div style={{ fontSize: 14.5, color: 'var(--m-ink)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                      {ilo.outcome || '—'}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--m-ink-muted)' }}>
                        Assessment Tools
                      </span>
                      {ilo.assessments?.length ? (
                        <div className={styles.pillRow}>
                          {ilo.assessments.map((a, ai) => (
                            <span key={`${a.name}-${ai}`} className={`${styles.pill} ${styles.pillNeutral}`}>
                              {a.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span style={{ fontSize: 13.5, color: 'var(--m-ink-faint)' }}>—</span>
                      )}
                    </div>

                    <div style={{ fontSize: 13.5, color: 'var(--m-ink-soft)' }}>
                      <strong>Target:</strong>{' '}
                      {ilo.performanceTarget || generatedRecord.performanceTarget || '—'}
                    </div>
                  </div>
                ))}
              </article>
            );
          })}
        </div>
      ) : isLoading ? (
        <MCardSkeleton count={3} label="Loading COAEP…" />
      ) : loadError ? null : courses !== null && courses.length === 0 ? (
        <div className={styles.emptyBox}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <FileText size={22} />
          </span>
          <h3 className={styles.emptyTitle}>No course assigned</h3>
          <p className={styles.emptyHint}>
            Courses appear here once added in Course Assignment for this term.
          </p>
        </div>
      ) : uploaded ? (
        <div className={styles.emptyBox}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <FileText size={22} />
          </span>
          <h3 className={styles.emptyTitle}>COAEP is uploaded as a PDF</h3>
          <p className={styles.emptyHint}>Tap Export PDF above to open the uploaded file.</p>
        </div>
      ) : (
        <div className={styles.emptyBox}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <FileText size={22} />
          </span>
          <h3 className={styles.emptyTitle}>No COAEP uploaded yet</h3>
          <p className={styles.emptyHint}>
            Upload a COAEP Excel/PDF file or scan a form above (use Template for the official
            layout).
          </p>
        </div>
      )}

      <MobileExportDocumentSheet
        open={Boolean(exportFile)}
        file={exportFile}
        kind="COAEP"
        onClose={closeExport}
      />
    </div>
  );
}

export default MobileCoaepTab;
