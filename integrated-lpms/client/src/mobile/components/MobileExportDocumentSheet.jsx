import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FullScreenSheet } from './FullScreenSheet.jsx';
import { MBone, MShimmerBar } from './MobileSkeleton.jsx';
import styles from './MobileExportDocumentSheet.module.css';

const PAGE_W = 1247;
const PAGE_H = 816;

const docsOf = (file) => {
  if (Array.isArray(file?.documents) && file.documents.length > 0) {
    return file.documents;
  }
  if (file?.file_url) {
    return [
      {
        label: file.title || 'Document',
        file_url: file.file_url,
        file_name: file.file_name,
        front_pdf: file.front_pdf,
        appendix_pdfs: file.appendix_pdfs,
      },
    ];
  }
  return [];
};

/**
 * Reusable mobile & tablet document preview & PDF export sheet for both
 * Learning Plan (`buildSyllabusExportFile`) and TOS (`buildTosExportFiles`) exports.
 */
export function MobileExportDocumentSheet({
  open,
  file,
  kind = 'Document',
  loading = false,
  onClose,
  zIndex = 3500,
}) {
  const docs = useMemo(() => docsOf(file), [file]);
  const [tab, setTab] = useState(0);
  const [zoom, setZoom] = useState(0.32);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [iframeHeight, setIframeHeight] = useState(PAGE_H + 60);
  const [exporting, setExporting] = useState(null); // null | 'one' | 'all' | 'print'
  const [pdfFailed, setPdfFailed] = useState(null); // null | 'download' | 'print'
  const [errorMsg, setErrorMsg] = useState('');
  const [blobSrc, setBlobSrc] = useState(null);

  const paneRef = useRef(null);
  const iframeRef = useRef(null);

  const activeDoc = docs[Math.min(tab, Math.max(0, docs.length - 1))] || null;
  const activeUrl = activeDoc?.file_url || null;

  useEffect(() => {
    if (!open) {
      setTab(0);
      setPdfFailed(null);
      setErrorMsg('');
      setCurrentPage(1);
      setPageCount(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !activeUrl) {
      setBlobSrc(null);
      return undefined;
    }
    if (!/^(https?:\/\/|\/|blob:)/i.test(activeUrl)) {
      setBlobSrc(activeUrl);
      return undefined;
    }
    let cancelled = false;
    let made = null;
    setIframeHeight(PAGE_H + 60);
    setPageCount(0);
    setCurrentPage(1);
    setPdfFailed(null);
    setErrorMsg('');

    fetch(activeUrl, { credentials: 'include' })
      .then((r) => r.blob())
      .then((blob) => {
        if (cancelled) return;
        made = URL.createObjectURL(blob);
        setBlobSrc(made);
      })
      .catch(() => {
        if (!cancelled) setBlobSrc(activeUrl);
      });

    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [open, activeUrl]);

  const calcFitZoom = useCallback(() => {
    if (!paneRef.current) return;
    const pw = Math.max(240, paneRef.current.clientWidth - 24);
    const z = Math.max(0.22, Math.min(1.2, +((pw / PAGE_W) * 0.98).toFixed(2)));
    setZoom(z);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    calcFitZoom();
    const el = paneRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(calcFitZoom);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, blobSrc, calcFitZoom]);

  const handleIframeLoad = () => {
    const measure = () => {
      const iframe = iframeRef.current;
      if (!iframe || !iframe.contentDocument) return;
      const pages = iframe.contentDocument.querySelectorAll('.page');
      setPageCount(pages.length);
      const body = iframe.contentDocument.body;
      if (!body) return;
      if (pages.length > 0) {
        setIframeHeight(Math.max(PAGE_H, body.scrollHeight));
        return;
      }
      const st = iframe.contentWindow.getComputedStyle(body);
      setIframeHeight(
        Math.max(
          PAGE_H,
          Math.ceil(
            body.getBoundingClientRect().height +
              parseFloat(st.marginTop || 0) +
              parseFloat(st.marginBottom || 0)
          )
        )
      );
    };
    measure();
    setTimeout(measure, 250);
    try {
      iframeRef.current?.contentDocument?.fonts?.ready?.then(measure);
    } catch {
      /* ignore */
    }
  };

  const goToPage = (n) => {
    if (n < 1 || n > pageCount) return;
    const iframe = iframeRef.current;
    if (!iframe || !iframe.contentDocument) return;
    const pages = iframe.contentDocument.querySelectorAll('.page');
    const el = pages[n - 1];
    if (!el) return;
    if (paneRef.current) paneRef.current.scrollTop = el.offsetTop * zoom;
    setCurrentPage(n);
  };

  const downloadNameOf = (doc) =>
    doc?.file_name
      ? doc.file_name.replace(/\.html?$/i, '') + '.pdf'
      : `${String(kind || 'document').toLowerCase().replace(/\s+/g, '-')}.pdf`;

  const savePdfBytes = (bytes, filename) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  };

  const buildServerPdfForDoc = async (doc) => {
    if (!doc?.file_url || !/\.html?$/i.test(doc.file_name || '')) return null;
    const html = await (await fetch(doc.file_url)).text();
    const { renderPdfOnServer } = await import('../../modules/submissions/utils/serverPdf.js');
    let bytes = await renderPdfOnServer(html);
    const frontPdf = doc.front_pdf || file?.front_pdf;
    if (frontPdf) {
      const { joinPdfs } = await import('../../modules/submissions/utils/frontPages.js');
      bytes = await joinPdfs(frontPdf, bytes);
    }
    return bytes;
  };

  const printIframeFallback = () => {
    const iframe = iframeRef.current;
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.focus();
      setTimeout(() => iframe.contentWindow.print(), 200);
    }
  };

  const picturePdfFallback = async () => {
    if (!activeDoc) return;
    setExporting('one');
    setPdfFailed(null);
    setErrorMsg('');
    try {
      const idoc = iframeRef.current?.contentDocument;
      const pageEls = idoc ? Array.from(idoc.querySelectorAll('.page')) : [];
      if (!pageEls.length) {
        printIframeFallback();
        return;
      }
      const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
        import('jspdf'),
        import('html2canvas'),
      ]);
      const PW = 330;
      const PH = 216;
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [PW, PH] });
      for (let i = 0; i < pageEls.length; i++) {
        const el = pageEls[i];
        const canvas = await html2canvas(el, {
          scale: 2.5,
          useCORS: true,
          backgroundColor: '#ffffff',
          windowWidth: el.scrollWidth,
          windowHeight: el.scrollHeight,
        });
        if (i > 0) pdf.addPage([PW, PH], 'landscape');
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, PW, PH, undefined, 'FAST');
      }
      const frontPdf = activeDoc.front_pdf || file?.front_pdf;
      if (frontPdf) {
        const { joinPdfs } = await import('../../modules/submissions/utils/frontPages.js');
        savePdfBytes(await joinPdfs(frontPdf, pdf.output('arraybuffer')), downloadNameOf(activeDoc));
      } else {
        pdf.save(downloadNameOf(activeDoc));
      }
    } catch (err) {
      setErrorMsg(err?.message || 'PDF export failed.');
      printIframeFallback();
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadOne = async () => {
    if (exporting || !activeDoc) return;
    setExporting('one');
    setPdfFailed(null);
    setErrorMsg('');
    try {
      if (Array.isArray(activeDoc.appendix_pdfs) && activeDoc.appendix_pdfs.length > 0) {
        const { downloadDocumentPdf } = await import(
          '../../modules/tos-composition/utils/pdfExport.js'
        );
        await downloadDocumentPdf({
          url: activeDoc.file_url,
          fileName: activeDoc.file_name,
          appendixPdfs: activeDoc.appendix_pdfs,
        });
        return;
      }
      const bytes = await buildServerPdfForDoc(activeDoc);
      if (bytes) {
        savePdfBytes(bytes, downloadNameOf(activeDoc));
        return;
      }
      await picturePdfFallback();
    } catch (err) {
      console.warn('Mobile PDF download failed:', err);
      setPdfFailed('download');
      setErrorMsg('The server could not generate the PDF right now.');
    } finally {
      setExporting(null);
    }
  };

  const handlePrint = async () => {
    if (exporting || !activeDoc) return;
    setExporting('print');
    setPdfFailed(null);
    setErrorMsg('');
    try {
      const bytes = await buildServerPdfForDoc(activeDoc);
      if (!bytes) {
        printIframeFallback();
        return;
      }
      const { printPdf } = await import('../../modules/submissions/utils/printPdf.js');
      await printPdf(bytes);
    } catch (err) {
      console.warn('Mobile PDF print failed:', err);
      setPdfFailed('print');
      setErrorMsg('Could not prepare print PDF from server.');
    } finally {
      setExporting(null);
    }
  };

  const detailSubtitle = [
    file?.course_id
      ? file.course_id + (file.course_name ? ` — ${file.course_name}` : '')
      : file?.course_name || '',
    file?.period_label,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      title={file?.title || `${kind} Preview`}
      subtitle={detailSubtitle || kind}
      bleed
      zIndex={zIndex}
      footer={
        !loading && activeDoc ? (
          <div className={styles.footerRow}>
            <button
              type="button"
              className={`${styles.footerBtn} ${styles.footerSecondary}`}
              disabled={Boolean(exporting)}
              onClick={handlePrint}
            >
              {exporting === 'print' ? (
                <MShimmerBar inline width={26} label="Preparing print…" />
              ) : (
                <Printer size={16} aria-hidden="true" />
              )}
              <span>{exporting === 'print' ? 'Preparing…' : 'Print'}</span>
            </button>
            <button
              type="button"
              className={`${styles.footerBtn} ${styles.footerPrimary}`}
              disabled={Boolean(exporting)}
              onClick={handleDownloadOne}
            >
              {exporting === 'one' ? (
                <MShimmerBar inline width={26} label="Generating PDF…" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              <span>{exporting === 'one' ? 'Exporting…' : 'Download PDF'}</span>
            </button>
          </div>
        ) : null
      }
    >
      <div className={styles.viewerWrap}>
        {!loading && docs.length > 1 && (
          <div className={styles.docTabBar} role="tablist" aria-label="Exported documents">
            {docs.map((d, idx) => (
              <button
                key={d.label || idx}
                type="button"
                role="tab"
                aria-selected={tab === idx}
                className={`${styles.docTab} ${tab === idx ? styles.docTabActive : ''}`}
                onClick={() => setTab(idx)}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}

        {!loading && activeDoc && (
          <div className={styles.toolbar}>
            <div className={styles.toolGroup}>
              <button
                type="button"
                className={styles.toolBtn}
                onClick={() => setZoom((z) => Math.max(0.2, +(z / 1.2).toFixed(2)))}
                aria-label="Zoom out"
              >
                <ZoomOut size={16} aria-hidden="true" />
              </button>
              <span className={styles.toolBadge}>{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className={styles.toolBtn}
                onClick={() => setZoom((z) => Math.min(2.0, +(z * 1.2).toFixed(2)))}
                aria-label="Zoom in"
              >
                <ZoomIn size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={styles.toolBtn}
                onClick={calcFitZoom}
                aria-label="Fit width"
              >
                Fit
              </button>
            </div>

            {pageCount > 1 && (
              <div className={styles.toolGroup}>
                <button
                  type="button"
                  className={styles.toolBtn}
                  disabled={currentPage <= 1}
                  onClick={() => goToPage(currentPage - 1)}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
                <span className={styles.toolBadge}>
                  {currentPage} / {pageCount}
                </span>
                <button
                  type="button"
                  className={styles.toolBtn}
                  disabled={currentPage >= pageCount}
                  onClick={() => goToPage(currentPage + 1)}
                  aria-label="Next page"
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}

        {(pdfFailed || errorMsg) && (
          <div className={styles.errorBar} role="alert">
            <span>{errorMsg || 'Export could not be completed.'}</span>
            <div className={styles.errorActions}>
              <button
                type="button"
                className={styles.toolBtn}
                onClick={pdfFailed === 'print' ? handlePrint : handleDownloadOne}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Try again</span>
              </button>
              {pdfFailed === 'download' && (
                <button type="button" className={styles.toolBtn} onClick={picturePdfFallback}>
                  Save browser copy
                </button>
              )}
              {pdfFailed === 'print' && (
                <button type="button" className={styles.toolBtn} onClick={printIframeFallback}>
                  Print via browser
                </button>
              )}
            </div>
          </div>
        )}

        <div className={styles.pane} ref={paneRef}>
          {loading || !blobSrc ? (
            <div
              style={{
                width: '100%',
                maxWidth: 520,
                background: '#FFFFFF',
                borderRadius: 12,
                padding: 20,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.08)',
              }}
            >
              <MShimmerBar label={`Preparing ${kind}…`} sublabel="Generating official UNC layout" />
              <MBone width="60%" height={18} />
              <MBone width="100%" height={14} />
              <MBone width="92%" height={14} />
              <MBone width="100%" height={120} radius={10} />
              <MBone width="84%" height={14} />
            </div>
          ) : (
            <div
              className={styles.iframeStage}
              style={{
                width: Math.round(PAGE_W * zoom),
                height: Math.round(iframeHeight * zoom),
              }}
            >
              <iframe
                ref={iframeRef}
                title={file?.title || `${kind} preview`}
                src={blobSrc}
                onLoad={handleIframeLoad}
                className={styles.iframeEl}
                style={{
                  width: PAGE_W,
                  height: iframeHeight,
                  transform: `scale(${zoom})`,
                }}
              />
            </div>
          )}
        </div>
      </div>
    </FullScreenSheet>
  );
}

export default MobileExportDocumentSheet;
