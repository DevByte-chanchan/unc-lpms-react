import * as XLSX from 'xlsx';
import { API_BASE } from './api.js';
import { actingRole } from './session.js';
import { getStoredToken } from '../../../shared/api.js';

const authHeaders = (extra = {}) => {
  const role = actingRole();
  const token = getStoredToken();
  return {
    ...(role ? { 'X-LPMS-Role': role } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};

function triggerBlobDownload(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// Client-side Excel template for PO-PEO (xlsx). The COAEP / CO-PO templates come from the server, in the layout its
// reader accepts (utils/courseDocumentSheets.js), and the COAEP export fills the official workbook (utils/coaepWorkbook.js).
function buildClientWorkbook(path, body) {
  const wb = XLSX.utils.book_new();
  if (path.includes('/template/po-peo')) {
    const rows = [
      ['PO #', 'Program Outcome Statement', 'Aligned PEOs (comma-separated)', 'Aligned Graduate Attributes (comma-separated)'],
      ['PO1', 'Sample Program Outcome 1', '1,2', '1,3'],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'PO-PEO Alignment');
  } else {
    return null;
  }
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export const downloadFromApi = async (path, name, body) => {
  const clientBlob = buildClientWorkbook(path, body);
  if (clientBlob) {
    triggerBlobDownload(clientBlob, name);
    return;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: authHeaders(body ? { 'Content-Type': 'application/json' } : {}),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  triggerBlobDownload(await res.blob(), name);
};

// The uploaded file itself (GET /api/course-documents/:pcId/:kind/file).
export const openCourseDocument = async (pcId, kind, doc) => {
  const res = await fetch(`${API_BASE}/api/course-documents/${encodeURIComponent(pcId)}/${encodeURIComponent(kind)}/file`, {
    credentials: 'include',
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  triggerBlobDownload(await res.blob(), doc?.fileName || `${kind}_${pcId}`);
};
