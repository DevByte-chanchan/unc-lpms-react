import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Download, FileText } from 'lucide-react';
import { renderAsync } from 'docx-preview';
import * as XLSX from 'xlsx';
import DOMPurify from 'dompurify';
import { getTosAttachmentDownloadUrl } from '../../../../modules/tos-composition/services/api.js';
import { getStoredToken } from '../../../../shared/api.js';
import { getFileType } from '../../../../modules/tos-composition/components/DocumentViewer.jsx';
import { MobileShell } from '../../../layouts/MobileShell.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MCardSkeleton, MShimmerBar } from '../../../components/MobileSkeleton.jsx';
import styles from '../styles/TosMobile.module.css';

const isInlineDataUrl = (url = '') => /^(?:blob:|data:)/i.test(String(url || ''));

const buildAuthFetchOpts = () => {
  const token = getStoredToken();
  return {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  };
};

/**
 * Reusable mobile attachment preview canvas (PDF, DOCX, Excel/CSV, Image, Text).
 * Shared by both `/tos/preview-attachment` and `MobileTosAttachmentSheet`.
 */
export function MobileTosDocumentBody({ file, allowDownload = true }) {
  const filename = file?.filename || file?.filepath || 'Attachment';
  const fileType = file ? getFileType(filename) : null;
  const fileUrl = file ? file.url || getTosAttachmentDownloadUrl(file.filepath, { inline: true }) : '';
  const downloadUrl = file ? file.url || getTosAttachmentDownloadUrl(file.filepath, { name: filename }) : '';

  const [loading, setLoading] = useState(Boolean(file));
  const [error, setError] = useState('');
  const [mediaBlobUrl, setMediaBlobUrl] = useState('');
  const [docxBuffer, setDocxBuffer] = useState(null);
  const [sheetsData, setSheetsData] = useState(null);
  const [activeSheet, setActiveSheet] = useState('');
  const [textContent, setTextContent] = useState('');
  const [downloading, setDownloading] = useState(false);
  const docxHostRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let blobUrl = '';

    if (!file || !fileUrl) {
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setError('');
    setMediaBlobUrl('');
    setDocxBuffer(null);
    setSheetsData(null);
    setTextContent('');

    if (fileType === 'pdf' || fileType === 'image') {
      if (isInlineDataUrl(fileUrl)) {
        setMediaBlobUrl(fileUrl);
        setLoading(false);
      } else {
        fetch(fileUrl, buildAuthFetchOpts())
          .then(async (res) => {
            if (!res.ok) throw new Error(`Unable to load file (${res.status})`);
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('text/html')) throw new Error('Document preview returned HTML instead of file content.');
            return res.blob();
          })
          .then((blob) => {
            if (cancelled) return;
            const typed = fileType === 'pdf' && blob.type !== 'application/pdf'
              ? new Blob([blob], { type: 'application/pdf' })
              : blob;
            blobUrl = URL.createObjectURL(typed);
            setMediaBlobUrl(blobUrl);
            setLoading(false);
          })
          .catch((err) => {
            if (cancelled) return;
            setError(err?.message || 'Unable to preview this file.');
            setLoading(false);
          });
      }
    } else if (fileType === 'docx') {
      fetch(fileUrl, buildAuthFetchOpts())
        .then((res) => {
          if (!res.ok) throw new Error(`Unable to load Word document (${res.status})`);
          return res.arrayBuffer();
        })
        .then((buf) => {
          if (cancelled) return;
          setDocxBuffer(buf);
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err?.message || 'Unable to preview this Word document.');
          setLoading(false);
        });
    } else if (fileType === 'excel') {
      fetch(fileUrl, buildAuthFetchOpts())
        .then((res) => {
          if (!res.ok) throw new Error(`Unable to load spreadsheet (${res.status})`);
          return res.arrayBuffer();
        })
        .then((buf) => {
          if (cancelled) return;
          const wb = XLSX.read(buf, { type: 'array' });
          const parsed = {};
          wb.SheetNames.forEach((sheetName) => {
            const rawHtml = XLSX.utils.sheet_to_html(wb.Sheets[sheetName]);
            parsed[sheetName] = DOMPurify.sanitize(rawHtml);
          });
          setSheetsData(parsed);
          setActiveSheet(wb.SheetNames[0] || '');
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err?.message || 'Unable to preview this spreadsheet.');
          setLoading(false);
        });
    } else if (fileType === 'text') {
      fetch(fileUrl, buildAuthFetchOpts())
        .then((res) => {
          if (!res.ok) throw new Error(`Unable to load text file (${res.status})`);
          return res.text();
        })
        .then((txt) => {
          if (cancelled) return;
          setTextContent(txt);
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err?.message || 'Unable to preview this text file.');
          setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      cancelled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [file, fileUrl, fileType]);

  useEffect(() => {
    if (!docxBuffer || !docxHostRef.current) return;
    docxHostRef.current.innerHTML = '';
    renderAsync(docxBuffer, docxHostRef.current, null, {
      inWrapper: false,
      ignoreWidth: true,
      ignoreHeight: true,
    }).catch(() => {
      setError('Unable to render Word document preview. You can download it instead.');
    });
  }, [docxBuffer]);

  const handleDownload = async () => {
    if (!downloadUrl || downloading) return;
    if (isInlineDataUrl(downloadUrl)) {
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    setDownloading(true);
    try {
      const res = await fetch(downloadUrl, buildAuthFetchOpts());
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setError(err?.message || 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  if (!file) {
    return (
      <div className={styles.emptyBox}>
        <FileText size={26} />
        <h3 className={styles.emptyTitle}>No file specified</h3>
        <p className={styles.emptyHint}>Select a TOS attachment to preview it here.</p>
      </div>
    );
  }

  return (
    <div className={styles.sectionBlock}>
      <div className={styles.fileRow}>
        <FileText size={18} style={{ flexShrink: 0 }} />
        <div className={styles.fileMeta}>
          <span className={styles.fileName}>{filename}</span>
          <span className={styles.fileSub}>{(fileType || 'file').toUpperCase()} preview</span>
        </div>
        {allowDownload && (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            disabled={downloading}
            onClick={handleDownload}
          >
            {downloading ? <MShimmerBar width={36} label="Downloading" /> : <Download size={16} />}
            <span>Download</span>
          </button>
        )}
      </div>

      {error && (
        <MobileAlert tone="danger" title="Preview unavailable">
          {error}
        </MobileAlert>
      )}

      {loading ? (
        <MCardSkeleton count={2} lines={4} />
      ) : !error ? (
        <div className={styles.viewerCanvas}>
          {fileType === 'pdf' && mediaBlobUrl && (
            <iframe
              src={mediaBlobUrl}
              title={filename}
              className={styles.viewerIframe}
            />
          )}

          {fileType === 'image' && mediaBlobUrl && (
            <img src={mediaBlobUrl} alt={filename} className={styles.viewerImage} />
          )}

          {fileType === 'docx' && (
            <div ref={docxHostRef} className={styles.viewerDocxHost} />
          )}

          {fileType === 'excel' && sheetsData && (
            <div className={styles.sectionBlock}>
              {Object.keys(sheetsData).length > 1 && (
                <div className={styles.chipRail}>
                  {Object.keys(sheetsData).map((sheetName) => (
                    <button
                      key={sheetName}
                      type="button"
                      className={`${styles.tabChip} ${activeSheet === sheetName ? styles.tabChipActive : ''}`}
                      onClick={() => setActiveSheet(sheetName)}
                    >
                      {sheetName}
                    </button>
                  ))}
                </div>
              )}
              <div
                className={styles.viewerDocxHost}
                dangerouslySetInnerHTML={{ __html: sheetsData[activeSheet] || '' }}
              />
            </div>
          )}

          {fileType === 'text' && (
            <pre className={styles.viewerPre}>{textContent}</pre>
          )}

          {fileType === 'other' && (
            <div className={styles.emptyBox}>
              <FileText size={26} />
              <h3 className={styles.emptyTitle}>Inline preview not supported</h3>
              <p className={styles.emptyHint}>
                {allowDownload
                  ? 'Use the Download button above to open this file on your device.'
                  : 'This file format cannot be rendered inline.'}
              </p>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Standalone mobile route `/tos/preview-attachment?filepath=...&filename=...&download=...`
 */
export default function MobileTosAttachmentViewerPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const filepath = searchParams.get('filepath') || '';
  const filename = searchParams.get('filename') || filepath || 'Attachment';
  const allowDownload = searchParams.get('download') !== '0';

  useEffect(() => {
    if (filename) document.title = `${filename} · LPMS Document Viewer`;
  }, [filename]);

  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  return (
    <MobileShell title={filename} onBack={handleBack} hideBottomNav>
      <div className={styles.page}>
        <MobileTosDocumentBody
          file={filepath ? { filepath, filename } : null}
          allowDownload={allowDownload}
        />
      </div>
    </MobileShell>
  );
}
