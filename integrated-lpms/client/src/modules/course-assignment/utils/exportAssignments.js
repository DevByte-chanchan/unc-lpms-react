// Course Assignment > Download: the final list as Excel (made by the server)
// or as a PDF in the UNC form layout (made here, like the TOS export:
// HTML → off-screen page → html2canvas → jsPDF, utils/pdfExport.js).
// Both come from GET /course-offering-assignments/export, so they agree.
import { CourseOfferingAssignmentsAPI } from '../services/api.js';
import { buildAssignmentsPdfHtml } from './assignmentsPdfHtml.js';
import { getSealDataUrl } from './sealDataUrl.js';
import { renderDocumentToPdf, saveBytes } from './pdfExport.js';

function saveBlob(blob, fileName) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}

// "Course-Assignments_BSIT_1st-Semester-2026-2027"
const fileBase = (meta = {}) => ['Course-Assignments', meta.programCode, meta.termLabel]
  .filter(Boolean).join('_').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');

/** Course-Assignments_<PROGRAM>_<Term>.xlsx. meta: { programCode, programName, termLabel } */
export async function downloadAssignmentsXlsx(periodId, programId, meta = {}) {
  const { blob } = await CourseOfferingAssignmentsAPI.exportXlsx(periodId, programId);
  saveBlob(blob, fileBase(meta) + '.xlsx');
}

/** Course-Assignments_<PROGRAM>_<Term>.pdf */
export async function downloadAssignmentsPdf(periodId, programId, meta = {}) {
  const [rowsData, logo] = await Promise.all([
    CourseOfferingAssignmentsAPI.exportRows(periodId, programId),
    getSealDataUrl(),
  ]);
  const data = { ...rowsData, programCode: meta.programCode, programName: meta.programName, termLabel: meta.termLabel };
  const url = URL.createObjectURL(new Blob([buildAssignmentsPdfHtml(data, logo)], { type: 'text/html;charset=utf-8' }));
  try {
    const { bytes } = await renderDocumentToPdf(url);
    saveBytes(bytes, fileBase(meta) + '.pdf');
  } finally {
    URL.revokeObjectURL(url);
  }
}
