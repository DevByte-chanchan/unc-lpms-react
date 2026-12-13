import CoursePicker from '../../../components/CoursePicker.jsx';
import TermSelect from '../../../components/TermSelect.jsx';
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download, FileText } from 'lucide-react';
import SkeletonA from '../../../layouts/SkeletonA.jsx';
import { Loading, TableSkeleton, BarSkeleton, Bone } from '../../../components/LoadingSkeleton.jsx';
import HeaderA from '../../../components/HeaderA.jsx';
import PDFViewerModal from '../../../components/PDFViewerModal.jsx';
import CourseDocumentBar from '../../../components/CourseDocumentBar.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import { openCourseDocument } from '../../../utils/courseDocuments.js';
import { buildCoPoHtml } from '../../../utils/syllabusPdfHtml.js';
import { fetchJson, apiErrorMessage } from '../../../utils/api.js';
import { courseOptions } from '../../../utils/offeringLabels.js';
import { useTermFilter } from '../../../../../shared/period.jsx';
import unclogo from '../../../assets/unclogo.png';
import cc from '../../../styles/SyllabusPreview.module.sass';
import tbl from '../../../styles/AlignmentTables.module.sass';
import TableScrollRegion from '../../../components/TableScrollRegion.jsx';
import pageStyles from '../../../styles/ProgramHeadWorkspace.module.sass';
import styles from '../../../styles/PoPeoAlignment.module.sass';
import { titleClass } from '../../../../../shared/PageTitle.jsx';
import HeaderButton from '../../../../../shared/HeaderButton.jsx';

// Instructors often type "CO1:" at the start of the outcome; the table numbers them itself.
const withoutNumber = (text) => String(text || '').replace(/^\s*CO\s*\d+\s*[:.-]\s*/i, '');

// `tabs`: shown as the page header when this page is a tab of Outcomes Alignment.
const CoPoAlignment = ({ tabs = null }) => {
  const [offerings, setOfferings] = useState(null);
  const [offeringId, setOfferingId] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploaded, setUploaded] = useState(null);
  // The uploaded file's first read (CourseDocumentBar): until it answers, "No CO and PO alignment uploaded yet" is not known.
  const [docLoading, setDocLoading] = useState(false);

  // The Current Term selector's term: the picker lists that term's offerings only.
  const termFilter = useTermFilter();
  useEffect(() => {
    // Terms not answered yet: wait (the skeleton shows), so the list is not built for no term and then rebuilt.
    if (!termFilter.periodsLoaded) return undefined;
    let live = true;
    // A new term: the skeleton until that term's courses are in, not the previous term's list.
    setOfferings(null);
    setError('');
    fetchJson('/api/assignments?limit=500&includeOfferings=true')
      .then(response => {
        if (!live) return;
        const rows = Array.isArray(response) ? response : (response.data || []);
        const { options, selected } = courseOptions(rows, termFilter);
        setOfferings(options);
        setOfferingId(selected);
      })
      .catch(err => { if (live) { setOfferings([]); setError(apiErrorMessage(err, 'Could not load your courses.')); } });
    return () => { live = false; };
  }, [termFilter.year, termFilter.sem, termFilter.periodsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!offeringId) return undefined;
    let live = true;
    setData(null);
    setError('');
    fetchJson(`/api/course-outcome-alignment/${offeringId}`)
      .then(result => { if (live) setData(result); })
      .catch(err => { if (live) setError(apiErrorMessage(err, 'Could not load the course outcomes.')); });
    return () => { live = false; };
  }, [offeringId]);

  const current = useMemo(() => (offerings || []).find(item => item.id === offeringId), [offerings, offeringId]);
  // Only the uploaded CO-PO alignment is shown: it comes before the learning plan, so nothing is built from the plan.
  const sheet = uploaded?.parsed?.cos || null;
  const outcomes = sheet ? sheet.map((co, i) => ({ id: `sheet-${i}`, description: co.description, poMappings: co.poMappings })) : [];
  const planPos = data?.programOutcomes || [];
  const sheetWidth = sheet ? Math.max(0, ...sheet.map(co => co.poMappings.length)) : 0;
  const programOutcomes = sheetWidth > planPos.length
    ? [...planPos, ...Array.from({ length: sheetWidth - planPos.length }, (_, i) => ({ key: `PO${planPos.length + i + 1}`, description: '' }))]
    : planPos;

  const handleView = () => {
    if (uploaded && !sheet) { openCourseDocument(offeringId, 'co-po', uploaded).catch(() => setError('The uploaded file could not be opened.')); return; }
    if (!outcomes.length || !current) return;
    const logoUrl = new URL(unclogo, window.location.origin).href;
    const cos = outcomes.map((outcome, index) => ({ description: `CO${index + 1}: ${withoutNumber(outcome.description)}`, poMappings: outcome.poMappings }));
    const html = buildCoPoHtml(cos, current.code, current.name, logoUrl);
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    setSelectedFile({ name: `${current.code}_CO_PO.html`, file_url: url });
  };

  const content = (
    <div className={`${pageStyles.page} ${pageStyles.flowPage}`}>
      <div className={pageStyles.pageHeader}>
        {tabs || <h2 className={titleClass}>Course Outcomes &amp; PO Alignment</h2>}
        <div className={pageStyles.pageHeaderActions}>
          <HeaderButton variant="primary" onClick={handleView} disabled={!outcomes.length && !uploaded} icon={<Download />}>Export</HeaderButton>
        </div>
      </div>

      <div className={pageStyles.toolbarControls}>
        <TermSelect />
        <CoursePicker options={offerings || []} value={offeringId} onChange={setOfferingId} loading={offerings === null} />
      </div>

      <CourseDocumentBar pcId={offeringId} kind="co-po" label="CO and PO alignment" onChange={setUploaded} onLoadingChange={setDocLoading} />

      {error && <div role="alert" className={styles.alert}>{error}</div>}

      {current && sheet && (
        <div className={`${cc.legend} ${pageStyles.legendRow}`}>
          <span className={cc.legendTitle}>Legend:</span>
          <div className={cc.legendItems}>
            <span><strong>I</strong> – Introductory</span>
            <span><strong>E</strong> – Enabling</span>
            <span><strong>D</strong> – Demonstrative</span>
          </div>
        </div>
      )}

      {offerings === null && !error && (
        <Loading label="Loading your courses…"><BarSkeleton /><Bone w={300} h={18} style={{ margin: '14px 0' }} /><TableSkeleton form rows={4} cols={['1fr', 52, 52, 52, 52, 52, 52]} rowHeight={64} /></Loading>
      )}

      {offerings !== null && offerings.length === 0 && !error && (
        <div className={pageStyles.contextBar}><span>No course is assigned in your program yet.</span></div>
      )}

      {current && docLoading && (
        <Loading label="Loading the CO and PO alignment…"><TableSkeleton form rows={4} cols={['1fr', 52, 52, 52, 52, 52, 52]} rowHeight={64} /></Loading>
      )}

      {current && !docLoading && !sheet && (
        <EmptyState icon={<FileText size={22} strokeWidth={1.6} />}
          title={uploaded ? 'The CO and PO alignment is uploaded as a PDF' : 'No CO and PO alignment uploaded yet'}
          hint={uploaded ? 'Open it with Export or View.' : 'It comes before the learning plan: upload it above (Template gives the layout).'} />
      )}

      {current && sheet && (
        <div style={{ minWidth: 0 }}><TableScrollRegion
          label="COURSE OUTCOMES & PO ALIGNMENT"
          minWidth={Math.max(640, 320 + programOutcomes.length * 52)}
          className={`${cc.tableScrollWrapper} ${tbl.plainWrap} ${pageStyles.flowTable}`}
        >
          <table className={`${cc.alignmentTable} ${tbl.plain}`}>
            <colgroup>
              <col />
              {programOutcomes.map((po) => <col key={po.key} style={{ width: 52 }} />)}
            </colgroup>
            <thead>
              <tr>
                <th className={cc.firstColHeader}>After completion of the course, the student should be able to:</th>
                {programOutcomes.map((po) => <th key={po.key} className={cc.poHeader} title={po.description}>{po.key}</th>)}
              </tr>
            </thead>
            <tbody>
              {outcomes.map((outcome, outcomeIndex) => (
                <tr key={outcome.id}>
                  <td className={cc.descCell}><strong>CO{outcomeIndex + 1}:</strong> {withoutNumber(outcome.description)}</td>
                  {programOutcomes.map((po, poIndex) => (
                    <td key={po.key} className={cc.mappingCell}>
                      {outcome.poMappings?.[poIndex] || ''}
                    </td>
                  ))}
                </tr>
              ))}
              {data && !outcomes.length && (
                <tr><td colSpan={programOutcomes.length + 1} className={tbl.emptyCell}>The instructor has not written course outcomes for this syllabus yet.</td></tr>
              )}
              {!data && !error && (
                // the course's rows while its plan loads: the CO text and a mark per PO, in the real cells
                Array.from({ length: 4 }, (_, row) => (
                  <tr key={`loading-${row}`} aria-hidden="true">
                    <td><Bone h={12} w="85%" /><Bone h={12} w="55%" style={{ marginTop: 8 }} /></td>
                    {programOutcomes.map((_, i) => <td key={i}><Bone h={12} w={14} style={{ margin: '0 auto' }} /></td>)}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableScrollRegion></div>
      )}

      {programOutcomes.length > 0 && (
        <details className={styles.legendList}>
          <summary>Program outcomes <span className={styles.count}>{programOutcomes.length}</span><ChevronDown size={16} className={styles.chevron} aria-hidden="true" /></summary>
          <ul>
            {/* the description often repeats its code ("BSIT-PO1: ..."): shown once, in the chip */}
            {programOutcomes.map(po => <li key={po.key}><span className={styles.code}>{po.key}</span><span>{String(po.description || '').replace(/^\s*[A-Z]*-?PO\s*\d+\s*:\s*/i, '')}</span></li>)}
          </ul>
        </details>
      )}

      {selectedFile && (
        <PDFViewerModal
          file={selectedFile}
          kind="CO & PO Alignment"
          onClose={() => {
            if (selectedFile.file_url?.startsWith('blob:')) URL.revokeObjectURL(selectedFile.file_url);
            setSelectedFile(null);
          }}
          onExport={(file) => {
            if (!file.file_url) return;
            const link = document.createElement('a');
            link.href = file.file_url;
            link.download = file.name || 'document';
            link.click();
          }}
        />
      )}
    </div>
  );

  return (
    <SkeletonA
      header={<HeaderA role="Program Head" />}
      content={content}
    />
  );
};

export default CoPoAlignment;
