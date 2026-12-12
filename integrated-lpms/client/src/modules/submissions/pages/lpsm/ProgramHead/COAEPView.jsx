import CoursePicker from '../../../components/CoursePicker.jsx'
import TermSelect from '../../../components/TermSelect.jsx'
import { useEffect, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import SkeletonA from '../../../layouts/SkeletonA.jsx';
import HeaderA from '../../../components/HeaderA.jsx';
import PDFViewerModal from '../../../components/PDFViewerModal.jsx';
import CourseDocumentBar from '../../../components/CourseDocumentBar.jsx';
import { downloadFromApi, openCourseDocument } from '../../../utils/courseDocuments.js';
import EmptyState from '../../../components/EmptyState.jsx';
import HeadBodyTable from '../../../components/HeadBodyTable.jsx';
import { Loading, TableSkeleton, BarSkeleton } from '../../../components/LoadingSkeleton.jsx';
import { buildCoaepHtml } from '../../../utils/syllabusPdfHtml.js';
import { courseOptions } from '../../../utils/offeringLabels.js';
import { useTermFilter } from '../../../../../shared/period.jsx';
import { fetchJson, apiErrorMessage } from '../../../utils/api.js';
import { getSession } from '../../../utils/session.js';
import { fetchFormInfo } from '../../../utils/formSettings.js';
import { buildGeneratedCoaepRecord } from '../../../utils/generatedCoaepRecord.js';
import unclogo from '../../../assets/unclogo.png';
import cc from '../../../styles/SyllabusPreview.module.sass';
import tbl from '../../../styles/AlignmentTables.module.sass';
import pageStyles from '../../../styles/ProgramHeadWorkspace.module.sass';
import styles from '../../../styles/PoPeoAlignment.module.sass';
import { titleClass } from '../../../../../shared/PageTitle.jsx';
import HeaderButton from '../../../../../shared/HeaderButton.jsx';


// `tabs`: shown as the page header when this page is a tab of Program Documents.
const COAEPView = ({ tabs = null }) => {
  const session = getSession();
  const [offeringId, setOfferingId] = useState('');
  const [courses, setCourses] = useState(null);
  const [serverCoaep, setServerCoaep] = useState(undefined);
  const [error, setError] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploaded, setUploaded] = useState(null);
  // { [offeringId]: { complete, missing } } for the picker's filter and badges (server: coaepController.coaepStatus)
  const [status, setStatus] = useState(null);
  // The uploaded COAEP's first read (CourseDocumentBar): until it answers, "No COAEP uploaded yet" is not known.
  const [docLoading, setDocLoading] = useState(false);
  // The course list could not be loaded: the error shows instead of "No course is assigned".
  const [loadError, setLoadError] = useState('');

  // The Program Head's assigned offerings, one entry per term and revision (like the CO and PO tab),
  // so the COAEP of an older term can be opened too.
  // The Current Term selector's term: the picker lists that term's offerings only.
  const termFilter = useTermFilter();
  useEffect(() => {
    // Terms not answered yet: wait (the skeleton shows), so the list is not built for no term and then rebuilt.
    if (!termFilter.periodsLoaded) return undefined;
    let active = true;
    // A new term: the skeleton until that term's courses are in, not the previous term's list.
    setCourses(null);
    setStatus(null);
    setLoadError('');
    fetchJson('/api/assignments?limit=500&includeOfferings=true')
      .then(response => {
        if (!active) return;
        const rows = Array.isArray(response) ? response : (response.data || []);
        const { options, selected } = courseOptions(rows, termFilter);
        setCourses(options);
        setOfferingId(selected);
        if (options.length) fetchJson(`/api/coaep-status?ids=${options.map(o => o.id).join(',')}`).then(s => { if (active) setStatus(s); }).catch(() => {});
      })
      .catch(err => { if (active) { setCourses([]); setLoadError(apiErrorMessage(err, 'Could not load your courses.')); } });
    return () => { active = false; };
  }, [termFilter.year, termFilter.sem, termFilter.periodsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const course = (courses || []).find(item => item.id === offeringId);
  const courseCode = course?.code || '';

  // undefined = loading, null = this course has no plan content yet.
  useEffect(() => {
    if (!courseCode) return undefined;
    let active = true;
    setServerCoaep(undefined);
    fetchJson(`/api/coaep/${encodeURIComponent(courseCode)}?pcId=${encodeURIComponent(offeringId)}`)
      .then(payload => { if (active) { setServerCoaep(payload); setError(''); } })
      .catch(err => {
        if (!active) return;
        setServerCoaep(null);
        // 404 simply means the plan has no outcomes yet; anything else is worth showing.
        if (err.status !== 404) setError(apiErrorMessage(err, 'Could not load the COAEP.'));
      });
    return () => { active = false; };
  }, [courseCode, offeringId]);

  // Only the uploaded COAEP is shown: it comes before the learning plan, so nothing is generated from the plan (the
  // plan's status and approval date still come from serverCoaep).
  const sheet = uploaded?.parsed?.cos || null;
  const generatedRecord = sheet ? buildGeneratedCoaepRecord({
    courseCode,
    courseName: course?.name,
    payload: { ...(serverCoaep || {}), cos: sheet },
  }) : null;

  // How many ILOs (or COs without one) lack an assessment tool: such a COAEP is not shown or exported as finished.
  const incomplete = generatedRecord
    ? generatedRecord.cos.filter(co => !co.ilos?.length).length
      + generatedRecord.cos.flatMap(co => co.ilos || []).filter(ilo => !(ilo.assessments || []).some(a => String(a.name || '').trim())).length
    : 0;

  // The same COAEP as the PDF, as an Excel file in the form's layout (server: utils/coaepWorkbook.js).
  const exportExcel = async () => {
    if (!generatedRecord) return;
    setError('');
    try {
      const formInfo = await fetchFormInfo();
      const fileName = `${courseCode}_COAEP${generatedRecord.approved ? '' : '_DRAFT'}`;
      await downloadFromApi('/api/course-documents/export/coaep', `${fileName}.xlsx`,
        { record: { ...generatedRecord, docControlNo: formInfo?.coaep?.docControlNo, effectivity: formInfo?.coaep?.effectivity, revisionNo: formInfo?.coaep?.revisionNo }, fileName });
    } catch {
      setError('The Excel file could not be made.');
    }
  };

  const viewGeneratedCoaep = async () => {
    if (uploaded && !sheet) { openCourseDocument(offeringId, 'coaep', uploaded).catch(() => setError('The uploaded file could not be opened.')); return; }
    if (!generatedRecord) return;
    const logoUrl = new URL(unclogo, window.location.origin).href;
    const formInfo = await fetchFormInfo();
    const html = buildCoaepHtml(generatedRecord, logoUrl, { formInfo });
    const fileUrl = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    // A draft export is marked in its file name as well as watermarked inside.
    const fileName = `${courseCode}_generated_COAEP${generatedRecord.approved ? '' : '_DRAFT'}.html`;
    setSelectedFile({
      name: fileName,
      file_name: fileName,
      file_url: fileUrl,
      uploadedBy: 'System generated from syllabus',
      uploadDate: generatedRecord.approved ? generatedRecord.approvalDate : 'Not approved',
      // The viewer's side panel reads these; without them it printed "undefined — undefined".
      course_id: courseCode,
      course_name: course?.name || '',
      instructor_name: '—',
      submission_date: '',
      period_label: generatedRecord.sourceLabel,
    });
  };

  return (
    <SkeletonA
      header={<HeaderA role={session?.roleLabel || 'Program Head'} name={session?.name || ''} />}
      content={(
        <div className={`${pageStyles.page} ${pageStyles.flowPage}`}>
          <div className={pageStyles.pageHeader}>
            {tabs || <h2 className={titleClass}>Course Assessment &amp; Evaluation Plan (COAEP)</h2>}
            {((generatedRecord && !incomplete) || uploaded) && (
              <div className={pageStyles.pageHeaderActions}>
                {generatedRecord && (
                  <HeaderButton onClick={exportExcel} icon={<Download />}>Export Excel</HeaderButton>
                )}
                <HeaderButton variant="primary" onClick={viewGeneratedCoaep} icon={<Download />}>Export</HeaderButton>
              </div>
            )}
          </div>

          <div className={pageStyles.toolbarControls}>
            {/* the term first: the course list is that term's offerings */}
            <TermSelect />
            <CoursePicker options={courses || []} value={offeringId} onChange={setOfferingId} status={status} loading={courses === null} />
          </div>

          <CourseDocumentBar pcId={offeringId} kind="coaep" label="COAEP" onChange={setUploaded} onLoadingChange={setDocLoading} />

          {(loadError || error) && <div role="alert" className={styles.alert}>{loadError || error}</div>}

          {generatedRecord && incomplete ? (
            // An incomplete COAEP is not shown as a table (a form full of "—" reads as finished): say what is missing.
            <EmptyState
              icon={<FileText size={22} strokeWidth={1.6} />}
              title="This COAEP is not complete yet"
              hint={`${incomplete} of the plan's learning outcomes ${incomplete === 1 ? 'has' : 'have'} no assessment tool. It shows here once the instructor adds them, or upload the complete COAEP above (Template gives the layout).`}
            />
          ) : generatedRecord ? (
            <div style={{ minWidth: 0 }}><HeadBodyTable flow label="COURSE ASSESSMENT & EVALUATION PLAN (COAEP)" tableClass={`${cc.ccTable} ${tbl.plain}`} className={tbl.plainWrap}
              widths={[40, 250, 300, 260, 220]}
              head={(
                // The official form's columns (UNC-FM-VPAA-02): the CO number shares the statement's header.
                <tr>
                  <th className={cc.ccHeader} colSpan={2}>Course Outcome Statement</th>
                  <th className={cc.ccHeader}>Intended Learning Outcome</th>
                  <th className={cc.ccHeader}>Assessment Tool</th>
                  <th className={cc.ccHeader}>Performance Target</th>
                </tr>
              )}>
                <tbody>
                  {generatedRecord.cos.map((co, courseOutcomeIndex) => {
                    const ilos = co.ilos?.length ? co.ilos : [{ outcome: '', assessments: [] }];
                    return ilos.map((ilo, iloIndex) => (
                      <tr key={`${courseOutcomeIndex}-${iloIndex}`}>
                        {iloIndex === 0 && <td className={`${cc.ccCell} ${cc.boldText}`} rowSpan={ilos.length}>{courseOutcomeIndex + 1}</td>}
                        {iloIndex === 0 && <td className={cc.ccCell} rowSpan={ilos.length}>{co.statement}</td>}
                        <td className={cc.ccCell}>{ilo.outcome || '—'}</td>
                        <td className={cc.ccCell}>
                          {ilo.assessments?.length
                            ? ilo.assessments.map(item => <div key={item.name} className={cc.assessItem}>{item.name}</div>)
                            : '—'}
                        </td>
                        <td className={cc.ccCell}>{ilo.performanceTarget || generatedRecord.performanceTarget}</td>
                      </tr>
                    ));
                  })}
                </tbody>
            </HeadBodyTable></div>
          ) : (courses === null && !loadError) || (serverCoaep === undefined && courseCode) || (offeringId && docLoading) ? (
            <Loading label="Loading the plan…">{!offeringId && <div style={{ marginBottom: 10 }}><BarSkeleton /></div>}<TableSkeleton form rows={4} cols={[40, '250fr', '300fr', '260fr', '220fr']} rowHeight={64} /></Loading>
          ) : loadError ? null : courses !== null && courses.length === 0 ? (
            <EmptyState
              icon={<FileText size={22} strokeWidth={1.6} />}
              title="No course is assigned in your program yet"
              hint="Courses appear here once they are added in Course Assignment."
            />
          ) : uploaded ? (
            <EmptyState
              icon={<FileText size={22} strokeWidth={1.6} />}
              title="The COAEP is uploaded as a PDF"
              hint="Open it with Export or View."
            />
          ) : (
            <EmptyState
              icon={<FileText size={22} strokeWidth={1.6} />}
              title="No COAEP uploaded yet"
              hint="The COAEP comes before the learning plan: upload it above (Template gives the layout)."
            />
          )}

          {selectedFile && (
            <PDFViewerModal
              file={selectedFile}
              kind="Generated Course Assessment & Evaluation Plan (COAEP)"
              onClose={() => {
                if (selectedFile.file_url?.startsWith('blob:')) URL.revokeObjectURL(selectedFile.file_url);
                setSelectedFile(null);
              }}
              onExport={file => {
                const link = document.createElement('a');
                link.href = file.file_url;
                link.download = file.file_name || file.name || 'generated-coaep.html';
                link.click();
              }}
            />
          )}
        </div>
      )}
    />
  );
};

export default COAEPView;
