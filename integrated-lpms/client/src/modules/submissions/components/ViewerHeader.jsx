import React from 'react';
import { X, Download, File, Columns2 as Columns, ZoomIn, ZoomOut, Maximize, Minimize2, Printer, ChevronLeft, ChevronRight } from 'lucide-react';
import styles from '../styles/PDFViewerModal.module.sass';
import { ShimmerProgressBar } from './LoadingSkeleton.jsx';

// The document viewer's header: what it shows, then zoom, page x / y, Print, the filled Download PDF button,
// fullscreen and close. The learning plan viewer (PDFViewerModal) uses it, and the TOS viewer
// (tos-composition DocumentViewerModal, `lpToolbar`) uses the very same component, so the two look alike.
//
// `details` are the lines under the title (course, term, dates); `children` go between the title and the tools
// (the TOS viewer's document tabs). While `exporting`, Print and Download are disabled and Download shows the
// shimmer bar and "Exporting…".

const SLATE_700 = '#334155';
const SLATE_500 = '#64748B';

const ViewerHeader = ({
  kind, title, details = [], children,
  zoom, onZoomIn, onZoomOut, fitMode, onToggleFit,
  pageCount = 0, currentPage = 1, onPrevPage, onNextPage,
  onPrint, onDownload, exporting = false, downloadLabel = 'Download PDF',
  isFullscreen = false, onToggleFullscreen, onClose,
}) => (
  <div className={styles.header} style={{
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '16px 24px', borderBottom: '1px solid var(--line)', gap: 12, flexShrink: 0,
  }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 10, fontWeight: 600, color: SLATE_500, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
          {kind || 'Document'}
        </div>
        <div style={{ fontSize: 16, fontWeight: 600, color: '#111827', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={title}>
          {title}
        </div>
        {details.filter(Boolean).map((line) => (
          <div key={line} style={{ fontSize: 12, color: SLATE_500, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={line}>
            {line}
          </div>
        ))}
      </div>
    </div>

    {children}

    {/* Zoom controls */}
    <div className={styles.toolGroup} style={{ flexShrink: 0 }}>
      <button type="button" className="app-icon-btn" onClick={onZoomOut} title="Zoom out"><ZoomOut size={16} /></button>
      <span style={{ fontSize: 12, fontWeight: 600, color: SLATE_700, minWidth: 44, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
        {Math.round(zoom * 100)}%
      </span>
      <button type="button" className="app-icon-btn" onClick={onZoomIn} title="Zoom in"><ZoomIn size={16} /></button>
      <button type="button" className={`app-icon-btn ${fitMode === 'page' ? 'is-on' : ''}`} onClick={onToggleFit} title={fitMode === 'width' ? 'Fit to page' : 'Fit to width'}>
        {fitMode === 'width' ? <Columns size={16} /> : <File size={16} />}
      </button>
    </div>

    {/* Page navigation */}
    {pageCount > 0 && (
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
        <button type="button" className="app-icon-btn" onClick={onPrevPage} disabled={currentPage <= 1} title="Previous page" aria-label="Previous page"><ChevronLeft size={16} /></button>
        <span style={{ fontSize: 12, fontWeight: 600, color: SLATE_700, whiteSpace: 'nowrap', minWidth: 60, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
          {currentPage} / {pageCount}
        </span>
        <button type="button" className="app-icon-btn" onClick={onNextPage} disabled={currentPage >= pageCount} title="Next page" aria-label="Next page"><ChevronRight size={16} /></button>
      </div>
    )}

    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
      <button type="button" className="app-icon-btn" onClick={onPrint} disabled={exporting} title="Print"><Printer size={16} /></button>
      <button type="button" className="btn btn-primary" onClick={onDownload} disabled={exporting} aria-busy={exporting || undefined}
        style={{ padding: '0 14px', fontSize: 13 }}>
        {exporting ? <ShimmerProgressBar inline width={28} label="Exporting the PDF…" /> : <Download size={16} />} {exporting ? 'Exporting…' : downloadLabel}
      </button>
      <button type="button" className="app-icon-btn" onClick={onToggleFullscreen} title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
        {isFullscreen ? <Minimize2 size={16} /> : <Maximize size={16} />}
      </button>
      <button type="button" className="app-icon-close" onClick={onClose} aria-label="Close">
        <X size={16} strokeWidth={2} color="currentColor" />
      </button>
    </div>
  </div>
);

// Why the server could not make the PDF, in plain words (the codes come from server/utils/pdfRenderer.js).
const REASONS = {
  PDF_BROWSER_MISSING: 'the PDF maker is not set up on the server',
  PDF_TIMEOUT: 'it took too long',
  PDF_OUT_OF_MEMORY: 'the server ran out of memory',
  PDF_RENDER_ERROR: 'the page could not be turned into a PDF',
};
export const pdfFailureReason = (code) => REASONS[code] || '';

/**
 * Shown only when the server could not make the PDF: Try again, or the picture copy / browser print.
 * `mode` is the button that was pressed ('print' or 'download'); `code` the server's error code, if any.
 */
export const PdfFailedBar = ({ mode, code, exporting = false, onRetry, onFallback }) => {
  const why = pdfFailureReason(code);
  return (
    <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 16px', fontSize: 13, background: '#fef2f2', color: '#991b1b', borderBottom: '1px solid #fecaca' }}>
      <span style={{ flex: 1, minWidth: 200 }}>
        The server could not make the PDF{why ? ` (${why})` : ''}. Try again, or use the picture copy (lines lighter, text not selectable).
      </span>
      <button type="button" className="btn btn-primary" style={{ padding: '0 12px', fontSize: 13 }} disabled={exporting}
        onClick={onRetry}>Try again</button>
      <button type="button" className="btn btn-secondary" style={{ padding: '0 12px', fontSize: 13 }} disabled={exporting}
        onClick={onFallback}>
        {mode === 'print' ? 'Print from the browser' : 'Download picture copy'}
      </button>
    </div>
  );
};

export default ViewerHeader;
