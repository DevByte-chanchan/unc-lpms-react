import { buildTosReportHtml, buildAssessmentInstrumentHtml } from './tosPdfHtml.js';
import { fetchFormInfo } from './formSettings.js';
import { getSealDataUrl } from './sealDataUrl.js';
import { downloadDocumentPdf, downloadHtmlPdf } from './pdfExport.js';
import { fetchOutcomes, fetchItems, fetchAttachments, fetchStatus, fetchCourse } from '../services/api.js';
import { filterActiveModeItems } from './bloomUtils.js';

export const NOT_APPROVED = "This TOS hasn't been approved yet.";

const fileCode = (s) => String(s || '').replace(/[^A-Za-z0-9-]+/g, '');

const withSY = (label) => String(label || '').replace(/^(.*?(?:Semester|Summer))\s+(?!SY\b)(\d{4}\s*-\s*\d{4})$/i, '$1 SY $2');

const normalizeSchoolYear = (raw) => {
  const s = String(raw || '').trim();
  if (!s) {
    const y = new Date().getFullYear();
    return `${y}-${y + 1}`;
  }
  const rangeMatch = s.match(/(\d{4})\s*-\s*(\d{4})/);
  if (rangeMatch) return `${rangeMatch[1]}-${rangeMatch[2]}`;
  const singleMatch = s.match(/^(\d{4})$/);
  if (singleMatch) {
    const y = Number(singleMatch[1]);
    return `${y}-${y + 1}`;
  }
  return s;
};

const formatInstructorName = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);
  const toTitle = (str) => str.toLowerCase().replace(/\b\w/g, (ch) => ch.toUpperCase());
  if (parts.length === 2) return `${toTitle(parts[1])} ${toTitle(parts[0])}`;
  return raw.trim();
};

const toIsoDate = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const inferYearLevel = (code = '', explicit = '') => {
  if (explicit) return String(explicit).toUpperCase();
  const m = String(code).match(/\d/);
  const d = m ? Number(m[0]) : 2;
  if (d === 1) return 'FIRST YEAR';
  if (d === 2) return 'SECOND YEAR';
  if (d === 3) return 'THIRD YEAR';
  if (d >= 4) return 'FOURTH YEAR';
  return 'SECOND YEAR';
};

const stripBloomTag = (raw) => String(raw || '').replace(/^\s*\[[^\]]+\]\s*/, '').trim();

const htmlUrl = (html) => URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));

export async function buildTosExportFiles({
  row,
  pcOfferingId,
  courseCode,
  courseName,
  period,
  logoDataUrl,
  formInfo,
  outcomes,
  questions,
  attachments,
  assessmentFormat = null,
  iloModes = null,
  outputSpec = null,
  semester,
  schoolYear,
  yearLevel,
  signatories,
  instructorName,
  approverName,
  submittedAt,
  approvedAt,
} = {}) {
  const offeringId = pcOfferingId || row?.pcOfferingId || row?.id || null;
  let code = (courseCode || row?.course_id || row?.code || '').trim();
  let name = (courseName || row?.course_name || row?.name || '').trim();
  const activeExamPeriod = period || row?.tos?.examPeriod || 'Midterm';

  let liveOutcomes = Array.isArray(outcomes) && outcomes.length ? outcomes : null;
  let liveQuestions = Array.isArray(questions) ? questions : null;
  let liveAttachments = Array.isArray(attachments) ? attachments : null;
  let resolvedFormat = assessmentFormat || 'written';
  let resolvedIloModes = iloModes || {};
  let resolvedOutputSpec = outputSpec || null;
  let resolvedInstructor = formatInstructorName(instructorName || row?.instructor || '');
  let resolvedApprover = approverName || row?.reviewerName || (row?.reviewerRole === 'dean' ? row?.deanName : row?.programHeadName) || '';
  let resolvedSemester = semester || row?.semester || '';
  let resolvedSchoolYear = (schoolYear || row?.schoolYear) ? normalizeSchoolYear(schoolYear || row?.schoolYear) : '';
  let resolvedYearLevel = yearLevel || row?.yearLevel || '';
  const periodTosRow = activeExamPeriod === 'Finals' ? row?.finalsTos : row?.midtermTos;
  let resolvedSubmittedAt = toIsoDate(submittedAt || row?.dateSubmitted || periodTosRow?.submittedAt || '');
  let resolvedApprovedAt = toIsoDate(approvedAt || row?.dateStatus || periodTosRow?.approvedAt || '');

  // Always hydrate real database data when called from list/card tables
  if (!liveOutcomes && offeringId) {
    try {
      const [dbCourse, dbOutcomes, dbItems, dbAtts, dbStatus] = await Promise.all([
        fetchCourse(offeringId).catch(() => null),
        fetchOutcomes(offeringId, activeExamPeriod).catch(() => []),
        fetchItems(offeringId, activeExamPeriod).catch(() => []),
        fetchAttachments(offeringId, activeExamPeriod).catch(() => []),
        fetchStatus(offeringId, activeExamPeriod).catch(() => null),
      ]);

      if (dbCourse?.code && !code) code = dbCourse.code;
      if (dbCourse?.name && !name) name = dbCourse.name;
      if (dbCourse?.instructor && !resolvedInstructor) resolvedInstructor = formatInstructorName(dbCourse.instructor);
      if (!resolvedApprover && dbCourse) {
        resolvedApprover = dbStatus?.reviewedByName || dbCourse.reviewerName || (dbCourse.reviewerRole === 'dean' ? dbCourse.deanName : dbCourse.programHeadName) || '';
      }
      if (dbCourse?.semester && !resolvedSemester) resolvedSemester = dbCourse.semester;
      if (dbCourse?.schoolYear && !resolvedSchoolYear) resolvedSchoolYear = normalizeSchoolYear(dbCourse.schoolYear);
      if (dbCourse?.yearLevel && !resolvedYearLevel) resolvedYearLevel = dbCourse.yearLevel;
      if (dbStatus?.submittedAt) resolvedSubmittedAt = toIsoDate(dbStatus.submittedAt);
      if (dbStatus?.approvedAt) resolvedApprovedAt = toIsoDate(dbStatus.approvedAt);
      if (dbStatus?.assessmentFormat && activeExamPeriod === 'Finals') resolvedFormat = dbStatus.assessmentFormat;
      if (dbStatus?.iloModes && typeof dbStatus.iloModes === 'object') resolvedIloModes = dbStatus.iloModes;
      if (dbStatus?.outputSpec && typeof dbStatus.outputSpec === 'object') resolvedOutputSpec = dbStatus.outputSpec;

      if (Array.isArray(dbOutcomes) && dbOutcomes.length > 0) {
        const lookup = {};
        const mapped = dbOutcomes.map((o) => ({
          dbId: o.id,
          co: o.co,
          description: o.description || '',
          totalHours: (o.ilos || []).reduce((s, i) => s + (Number(i.hours) || 0), 0),
          totalPercentage: (o.ilos || []).reduce((s, i) => s + (Number(i.percentage) || 0), 0),
          totalPoints: (o.ilos || []).reduce((s, i) => s + (Number(i.items) || 0), 0),
          ilos: (o.ilos || []).map((ilo, idx) => {
            lookup[ilo.id] = { co: o.co, iloLabel: `ILO${idx + 1}` };
            return {
              id: `ILO${idx + 1}`,
              iloDbId: ilo.id,
              description: ilo.description || '',
              hours: Number(ilo.hours) || 0,
              percentage: Number(ilo.percentage) || 0,
              items: Number(ilo.items) || 0,
              points: Number(ilo.items) || 0,
            };
          }),
        }));

        liveOutcomes = mapped;
        liveQuestions = (Array.isArray(dbItems) ? dbItems : []).map((q) => {
          const info = lookup[q.iloId] || {};
          return {
            ...q,
            co: info.co || q.co || '',
            ilo: info.iloLabel || q.ilo || '',
          };
        });
        liveAttachments = Array.isArray(dbAtts) ? dbAtts : [];
      }
    } catch {
      // Fall through cleanly if backend unavailable
    }
  }

  const activeLiveQuestions = filterActiveModeItems(liveQuestions || [], {
    examPeriod: activeExamPeriod,
    assessmentFormat: activeExamPeriod === 'Finals' ? resolvedFormat : 'written',
    iloModes: resolvedIloModes,
    outcomes: liveOutcomes || [],
  });

  code = code || 'TOS';
  name = name || 'Table of Specifications';
  resolvedSemester = resolvedSemester || '1st Semester';
  resolvedSchoolYear = normalizeSchoolYear(resolvedSchoolYear || schoolYear);

  const normalizedOutcomes = (liveOutcomes || []).map((co) => ({
    ...co,
    description: stripBloomTag(co.description),
    ilos: (co.ilos || []).map((ilo) => ({
      ...ilo,
      description: stripBloomTag(ilo.description),
      points: ilo.points !== undefined && ilo.points !== null && ilo.points !== '' ? ilo.points : ilo.items,
    })),
  }));

  const tosData = {
    status: 'approved',
    courseCode: code,
    courseName: name,
    examPeriod: activeExamPeriod,
    assessmentFormat: activeExamPeriod === 'Finals' ? resolvedFormat : 'written',
    iloModes: resolvedIloModes,
    outputSpec: resolvedOutputSpec,
    semester: resolvedSemester,
    schoolYear: resolvedSchoolYear,
    yearLevel: inferYearLevel(code, resolvedYearLevel),
    outcomes: normalizedOutcomes,
    questions: activeLiveQuestions,
    attachments: liveAttachments || [],
    signatories: signatories || {
      preparedBy: { name: resolvedInstructor || '', date: resolvedSubmittedAt },
      approvedBy: { name: resolvedApprover || '', date: resolvedApprovedAt },
    },
  };

  const [logo, forms] = await Promise.all([
    logoDataUrl ? Promise.resolve(logoDataUrl) : getSealDataUrl(),
    formInfo ? Promise.resolve(formInfo) : fetchFormInfo(),
  ]);

  const ownTerm = `${tosData.semester} SY ${normalizeSchoolYear(tosData.schoolYear)}`.trim();
  const finalTos = {
    ...tosData,
    periodLabel: withSY(ownTerm),
    faculty: resolvedInstructor,
    submittedAt: tosData.signatories.preparedBy.date,
    approvedAt: tosData.signatories.approvedBy.date,
  };

  const fc = fileCode(code);
  const fe = fileCode(activeExamPeriod);
  const tosReportUrl = htmlUrl(buildTosReportHtml(finalTos, logo, { formInfo: forms }));
  const tosReportName = `TOS-Report_${fc}_${fe}.pdf`;

  return {
    title: `TOS ${code} — ${activeExamPeriod}`,
    kicker: 'Table of Specifications · Approved',
    course_id: code,
    course_name: name,
    period_label: [finalTos.yearLevel, finalTos.periodLabel].filter(Boolean).join(' — '),
    file_name: tosReportName,
    file_url: tosReportUrl,
  };
}

/**
 * Bundles all in-app authored questions/tasks for a single ILO into 1 downloadable PDF file.
 */
export async function downloadIloInAppPdf({
  courseCode,
  courseName = '',
  period = 'Midterm',
  semester = '1st Semester',
  schoolYear = '',
  yearLevel = '',
  instructorName = '',
  approverName = '',
  submittedAt = '',
  approvedAt = '',
  co,
  ilo,
  items = [],
  attachments = [],
} = {}) {
  const code = String(courseCode || 'TOS').trim();
  const exam = String(period || 'Midterm').trim();
  const resolvedSemester = semester || '1st Semester';
  const resolvedSY = normalizeSchoolYear(schoolYear);
  const resolvedInstructor = formatInstructorName(instructorName);

  const scopedTos = {
    status: 'approved',
    courseCode: code,
    courseName: courseName || '',
    examPeriod: exam,
    semester: resolvedSemester,
    schoolYear: resolvedSY,
    periodLabel: `${resolvedSemester} SY ${resolvedSY}`,
    yearLevel: inferYearLevel(code, yearLevel),
    outcomes: [
      {
        ...co,
        ilos: [
          {
            ...ilo,
            points: ilo?.points !== undefined && ilo?.points !== null && ilo?.points !== '' ? ilo.points : ilo?.items,
          },
        ],
      },
    ],
    questions: items,
    attachments,
    signatories: {
      preparedBy: { name: resolvedInstructor, date: toIsoDate(submittedAt) },
      approvedBy: { name: approverName || '', date: toIsoDate(approvedAt) },
    },
  };

  const fc = fileCode(code);
  const fco = fileCode(co?.co || 'CO');
  const filo = fileCode(ilo?.id || 'ILO');
  const fe = fileCode(exam);
  const fileName = `${fc}_${fco}_${filo}_${fe}.pdf`;
  const html = buildAssessmentInstrumentHtml(scopedTos);
  await downloadHtmlPdf(html, fileName);
}

/**
 * Compiles all active in-app assessment items (Written, Output, or Mixed) into 1 clean printable PDF.
 */
export async function downloadFullAssessmentPdf({
  courseCode,
  courseName = '',
  period = 'Midterm',
  semester = '1st Semester',
  schoolYear = '',
  outcomes = [],
  questions = [],
  attachments = [],
  assessmentFormat = 'written',
  iloModes = {},
  outputSpec = null,
} = {}) {
  const code = String(courseCode || 'TOS').trim();
  const exam = String(period || 'Midterm').trim();
  const resolvedSemester = semester || '1st Semester';
  const resolvedSY = normalizeSchoolYear(schoolYear);

  const activeQuestions = filterActiveModeItems(questions, {
    examPeriod: exam,
    assessmentFormat: exam === 'Finals' ? assessmentFormat : 'written',
    iloModes,
    outcomes,
  });

  const fullTos = {
    courseCode: code,
    courseName: courseName || '',
    examPeriod: exam,
    semester: resolvedSemester,
    schoolYear: resolvedSY,
    periodLabel: `${resolvedSemester} SY ${resolvedSY}`,
    outcomes,
    questions: activeQuestions,
    attachments,
    assessmentFormat,
    iloModes,
    outputSpec,
  };

  const fc = fileCode(code);
  const fe = fileCode(exam);
  const fileName = `Assessment-Compilation_${fc}_${fe}.pdf`;
  const html = buildAssessmentInstrumentHtml(fullTos);
  await downloadHtmlPdf(html, fileName);
}

export function revokeExportFiles(file) {
  if (file && typeof file.file_url === 'string' && file.file_url.startsWith('blob:')) URL.revokeObjectURL(file.file_url);
  for (const d of (file && file.documents) || []) {
    if (d && typeof d.file_url === 'string' && d.file_url.startsWith('blob:')) URL.revokeObjectURL(d.file_url);
  }
}
