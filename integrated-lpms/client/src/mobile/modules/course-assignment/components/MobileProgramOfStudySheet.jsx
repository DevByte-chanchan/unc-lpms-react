import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Check, Download, ExternalLink, FileText, Info } from 'lucide-react';
import { CurriculumDocumentsAPI } from '../../../../modules/course-assignment/services/api.js';
import { loadPdfjs } from '../../../../modules/course-assignment/utils/pdfjs.js';
import { usePeriod } from '../../../../modules/course-assignment/services/period.jsx';
import { prettifyLabel, termDatesPending } from '../../../../modules/course-assignment/services/periodLabel.js';
import { BottomSheet } from '../../../components/BottomSheet.jsx';
import { FullScreenSheet } from '../../../components/FullScreenSheet.jsx';
import { MobileAlert } from '../../../components/MobileAlert.jsx';
import { MBone, MLoading } from '../../../components/MobileSkeleton.jsx';
import ca from '../styles/CourseAssignmentMobile.module.css';

const isPdf = (d) => !d.file_type || d.file_type === 'pdf';
const pdfsOf = (docs) => (docs || []).filter(isPdf);

function PdfPagePreview({ url }) {
  const ref = useRef(null);
  const [drawn, setDrawn] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let off = false;
    let doc = null;
    setDrawn(false);
    setFailed(false);
    (async () => {
      try {
        const pdfjs = await loadPdfjs();
        doc = await pdfjs.getDocument({ url, withCredentials: true, isEvalSupported: false }).promise;
        const page = await doc.getPage(1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1500 / base.width });
        const canvas = ref.current;
        if (off || !canvas) return;
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        if (!off) setDrawn(true);
      } catch {
        if (!off) setFailed(true);
      }
    })();
    return () => {
      off = true;
      if (doc) doc.destroy();
    };
  }, [url]);

  if (failed) {
    return (
      <div style={{ padding: 20, textAlign: 'center', fontSize: 14, color: '#6B7280' }}>
        Preview unavailable inline. Use Open or Download below.
      </div>
    );
  }
  return (
    <>
      {!drawn && (
        <MLoading label="Rendering Program of Study…">
          <MBone h={360} radius={10} />
        </MLoading>
      )}
      <canvas
        ref={ref}
        aria-label="Program of Study preview"
        style={{ display: drawn ? 'block' : 'none', width: '100%', height: 'auto', borderRadius: 10 }}
      />
    </>
  );
}

/**
 * Full-screen mobile/tablet Program of Study viewer (replaces desktop ProgramOfStudyViewer).
 */
export function MobileProgramOfStudySheet({ open, data, initialPart = null, onClose }) {
  const docs = pdfsOf(data?.active || []);
  const onlyFile = !docs.length && data?.active?.[0] ? data.active[0] : null;
  const [tabIdx, setTabIdx] = useState(0);

  useEffect(() => {
    if (!open) return;
    if (initialPart && docs.length > 0) {
      const idx = docs.findIndex((d) => d.part_label === initialPart);
      setTabIdx(idx >= 0 ? idx : 0);
    } else {
      setTabIdx(0);
    }
  }, [open, initialPart, docs.length]);

  const activeDoc = docs[tabIdx] || docs[0] || onlyFile || null;
  const viewUrl = activeDoc ? CurriculumDocumentsAPI.fileUrl(activeDoc) : '';
  const downloadUrl = activeDoc ? CurriculumDocumentsAPI.fileUrl(activeDoc, { download: true }) : '';

  return (
    <FullScreenSheet
      open={Boolean(open && activeDoc)}
      onClose={onClose}
      title={`Program of Study${activeDoc?.revision ? ` · Rev ${activeDoc.revision}` : ''}`}
      subtitle={activeDoc?.program_name || activeDoc?.original_name}
      zIndex={3450}
      footer={
        activeDoc && (
          <div className={ca.sheetFooterRow}>
            <a
              href={downloadUrl}
              className={`${ca.btn} ${ca.btnSecondary} ${ca.btnFlex}`}
              style={{ textDecoration: 'none' }}
            >
              <Download size={16} aria-hidden="true" />
              <span>Download</span>
            </a>
            {isPdf(activeDoc) && (
              <a
                href={viewUrl}
                target="_blank"
                rel="noreferrer"
                className={`${ca.btn} ${ca.btnPrimary} ${ca.btnFlex}`}
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={16} aria-hidden="true" />
                <span>Open PDF</span>
              </a>
            )}
          </div>
        )
      }
    >
      {activeDoc && (
        <div className={ca.pageStack}>
          {docs.length > 1 && (
            <div className={ca.pillRail}>
              {docs.map((d, i) => (
                <button
                  key={d.id || i}
                  type="button"
                  className={`${ca.filterPill} ${tabIdx === i ? ca.filterPillActive : ''}`}
                  onClick={() => setTabIdx(i)}
                >
                  {d.part_label || d.original_name}
                </button>
              ))}
            </div>
          )}

          <div className={ca.entityCard} style={{ gap: 6 }}>
            {activeDoc.cmo && (
              <div className={ca.infoRow}>
                <span className={ca.infoLabel}>CMO</span>
                <span className={ca.infoValue}>{activeDoc.cmo}</span>
              </div>
            )}
            {activeDoc.effectivity && (
              <div className={ca.infoRow}>
                <span className={ca.infoLabel}>Effectivity</span>
                <span className={ca.infoValue}>{activeDoc.effectivity}</span>
              </div>
            )}
            <div className={ca.infoRow}>
              <span className={ca.infoLabel}>File</span>
              <span className={ca.infoValue}>{activeDoc.original_name}</span>
            </div>
          </div>

          {isPdf(activeDoc) ? (
            <div style={{ border: '1px solid #E5E7EB', borderRadius: 12, overflow: 'hidden', background: '#F1F5F9' }}>
              <PdfPagePreview url={viewUrl} />
            </div>
          ) : (
            <div className={ca.stateCard}>
              <div className={ca.stateIcon}>
                <FileText size={24} aria-hidden="true" />
              </div>
              <h3 className={ca.stateTitle}>Spreadsheet / Document File</h3>
              <p className={ca.stateText}>
                Tap Download below to open <strong>{activeDoc.original_name}</strong> on your device.
              </p>
            </div>
          )}
        </div>
      )}
    </FullScreenSheet>
  );
}

/**
 * Mobile program switcher trigger + BottomSheet for Program Heads who head multiple programs.
 */
export function MobileProgramSwitcher({
  currentProgram,
  myPrograms = [],
  selectedProgramId,
  onSelect,
}) {
  const [open, setOpen] = useState(false);
  if (myPrograms.length <= 1) return null;

  return (
    <>
      <button
        type="button"
        className={`${ca.btn} ${ca.btnSecondary}`}
        style={{ justifyContent: 'space-between', width: '100%' }}
        onClick={() => setOpen(true)}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          Program: <strong>{currentProgram ? `${currentProgram.code} — ${currentProgram.name}` : 'Select…'}</strong>
        </span>
        <ChevronDown size={17} color="#6B7280" style={{ flexShrink: 0 }} aria-hidden="true" />
      </button>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Switch Program"
        subtitle="Programs assigned to you this term"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {myPrograms.map((p) => {
            const active = p.id === selectedProgramId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onSelect(p.id);
                  setOpen(false);
                }}
                style={{
                  minHeight: 54,
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: `1px solid ${active ? '#14171F' : '#E5E7EB'}`,
                  background: active ? '#F8FAFC' : '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 700, color: '#111827' }}>{p.code}</div>
                  <div style={{ fontSize: 13.5, color: '#6B7280', marginTop: 2 }}>{p.name}</div>
                </div>
                {active && <Check size={18} color="#C81E1E" style={{ flexShrink: 0 }} />}
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </>
  );
}

/**
 * Mobile alert replacing desktop TermOpenNote when a term is open early without OVPAA dates yet.
 */
export function MobileTermOpenNote({ what }) {
  const { currentPeriod, isCurrentTermActive, isEarlyNextTerm } = usePeriod();
  if (!currentPeriod || !isCurrentTermActive || !termDatesPending(currentPeriod)) return null;

  return (
    <MobileAlert tone="info">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
        {isEarlyNextTerm ? (
          <span>
            <strong>{prettifyLabel(currentPeriod.label)} is open for early setup.</strong> You can
            already add and update {what} before the OVPAA sets official calendar dates.
          </span>
        ) : (
          <span>
            <strong>{prettifyLabel(currentPeriod.label)} is open.</strong> You can already manage{' '}
            {what} while official calendar dates are pending.
          </span>
        )}
      </div>
    </MobileAlert>
  );
}
