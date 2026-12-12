/**
 * UploadPreviewFlow — the two safety steps that wrap every spreadsheet upload.
 *
 *   STATE 1  Preview & Confirm. A large centered dialog showing the filename,
 *            the rows the server parsed, and which of them would fail — BEFORE
 *            anything is written. This is the primary safeguard against a wrong
 *            file, because undo only lasts 30 seconds.
 *   STATE 2  The undo card (shared/toast/UndoToast.jsx). After the commit lands:
 *            what happened ("7 departments added"), what happens next, and an
 *            Undo wired to the real, server-backed undo (ImportsAPI.undo) for as
 *            long as the server's window lasts.
 *
 * ONE component for all seven upload pages — the per-page differences are just
 * the two functions you hand it:
 *
 *   <UploadPreviewFlow
 *     file={pendingFile}                 // File | null — non-null opens the overlay
 *     entity="faculty"                   // the ImportBatch entity, for undo
 *     periodId={periodId}
 *     title="Upload Faculty List"
 *     preview={(f) => FacultyAPI.uploadPreview(f, periodId)}   // ?preview=1 — writes nothing
 *     commit={(f)  => FacultyAPI.upload(f, periodId)}          // the real upload
 *     // commit also receives the preview payload as a 2nd arg — commit(file, preview).
 *     // Ignore it unless you need it; ProgramHeadCourses uses preview.unassigned
 *     // to open its year-level reconciliation popup before committing.
 *     // EDITABLE CELLS: when the dry run names `editableColumns` (and optionally
 *     // `columnOptions`, `cellFlags`), those cells are inputs; the edits
 *     // ({ rowNum: { Column: value } }) go to preview(file, edits) on "Re-check"
 *     // and to commit(file, preview, edits). cellFlags marks a cell 'low' (OCR
 *     // wasn't sure), 'generated' (e.g. an email formed from the name) or 'edited'.
 *     onBack={() => setShowModal(true)}    // re-pick the file
 *     onCancel={() => setPendingFile(null)}
 *     onCommitted={async (result) => { await refresh(); bumpUploadCount(); }}
 *     onUndone={async () => { await refresh(); setShowModal(true); }}
 *   />
 *
 * WHY THE COUNTDOWN IS NOT A HARDCODED 30
 * The deadline is the server's (UNDO_WINDOW_MS, server/utils/importUndo.js). We
 * read the batch we just created via ImportsAPI.latest and count down from its
 * `ms_remaining`, so the toast and the server's 410 expire together. Move the
 * constant server-side and this UI follows without a change.
 *
 * Closing the card (✕ or Esc) only hides it: the page's Undo button
 * (UndoUploadButton) takes the countdown over until the window ends. When the
 * window ends, undo is genuinely gone.
 */
import React from 'react';
import {
  X, Check, AlertCircle, AlertTriangle, ChevronLeft, FileText, Filter,
} from 'react-feather';
import DialogShell from './DialogShell.jsx';
import LeftOutCourses from './LeftOutCourses.jsx';
import { Bone, SkeletonRows, ShimmerProgressBar } from './LoadingSkeleton.jsx';
import { ImportsAPI } from '../services/api.js';
import { setUndoToastVisible } from '../services/undoToast.js';
import styles from '../styles/UploadPreviewFlow.module.sass';
import UndoToast from '../../../shared/toast/UndoToast.jsx';

// The list's noun, for "7 departments added" / "12 faculty added, 2 updated".
const NOUNS = {
  departments: ['department', 'departments'],
  faculty: ['faculty', 'faculty'],
  programs: ['program', 'programs'],
  courses: ['course', 'courses'],
  industry_consultants: ['industry consultant', 'industry consultants'],
  course_offering_assignments: ['course assignment', 'course assignments'],
  course_catalog: ['course', 'courses'],
};

/** What the upload did, in plain words, from its own response. */
export function uploadMessage(entity, result) {
  const [one, many] = NOUNS[entity] || ['row', 'rows'];
  const noun = (n) => (n === 1 ? one : many);
  const added = Number((result && result.inserted) || 0);
  const updated = Number((result && result.updated) || 0);
  if (added && updated) return `${added} ${noun(added)} added, ${updated} updated`;
  if (added) return `${added} ${noun(added)} added`;
  if (updated) return `${updated} ${noun(updated)} updated`;
  const label = many.charAt(0).toUpperCase() + many.slice(1);
  return `${label} updated`;
}

/** Account emails the upload is holding until its undo window ends. */
const emailsWaiting = (result) => Number((result && result.invitations && result.invitations.scheduled) || 0);

const cx = (...names) => names.filter(Boolean).join(' ');

// Step 3 is drawn but never active: the overlay closes on commit, so "Complete"
// is a promise of where this ends, not a screen the user sits on.
// Exported: the VMGO statement uploads (components/vmgo/VmgoShared.jsx) reuse it.
export const Stepper = ({ active }) => {
  const steps = ['Upload', 'Review', 'Complete'];
  return (
    <div className={styles.stepper}>
      {steps.map((label, i) => {
        const done   = i < active;
        const isHere = i === active;
        return (
          <React.Fragment key={label}>
            {i > 0 && <div className={cx(styles.stepBar, done && styles.stepBarDone)} />}
            <div className={styles.step}>
              <div className={cx(
                styles.stepDot,
                done && styles.stepDotDone,
                isHere && styles.stepDotActive,
              )}>
                {done ? <Check size={14} color="#FFFFFF" /> : i + 1}
              </div>
              <span className={cx(styles.stepLabel, (isHere || done) && styles.stepLabelActive)}>
                Step {i + 1} {label}
              </span>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
};

const UploadPreviewFlow = ({
  file,
  entity,
  periodId,
  title = 'Review Import',
  preview,
  commit,
  onBack,
  onCancel,
  onCommitted,
  onUndone,
  // Optional: (result) => string | null — one extra line under the success
  // toast, from the commit's own response (e.g. "3 accounts ready…").
  toastNote,
  // Optional: (previewPayload) => node — page-specific sections shown above
  // and below the rows (the Program of Study's files, summary and "Not in the
  // Program of Study" list). They scroll with the table.
  renderBefore,
  renderAfter,
  // What the dry run accepts, for the "couldn't read your file" line.
  fileKindHint = 'Check that the file is a .xlsx, .xls or .csv spreadsheet, then try again.',
}) => {
  // ---- State 1: preview ----
  const [data, setData]         = React.useState(null);
  const [fetching, setLoading]  = React.useState(false);
  const [error, setError]       = React.useState(null);
  // Reading the file: the dry run is under way, or a file has just been handed over and its dry run has not started
  // yet (the effect below runs after the first paint, which otherwise showed "No rows found in this file").
  const loading = fetching || (!!file && !data && !error);
  const [committing, setCommitting] = React.useState(false);
  const [onlyErrors, setOnlyErrors] = React.useState(false);
  // Cells the user corrected: { rowNum: { Column: value } } (only for editableColumns).
  const [edits, setEdits]       = React.useState({});
  const [rechecking, setRechecking] = React.useState(false);
  // The edits the shown preview was made with: Re-check is only offered when they differ.
  const [checkedEdits, setCheckedEdits] = React.useState({});
  // Set the moment a commit succeeds, so the overlay can't reappear while the
  // parent is still holding the file it just imported.
  const [committed, setCommitted]   = React.useState(false);
  // The commit landed and this dialog is on its way out, but the page has not
  // been told yet — see finishHandoff. Keeps the backdrop up across the swap.
  const [handingOff, setHandingOff] = React.useState(false);
  // What finishHandoff needs once the exit animation has played out.
  const handoffRef = React.useRef(null);

  // ---- State 2: the undo card ----
  // { kind: 'uploaded', batch, message, emails, expiresAt, note } | { kind: 'done' | 'undone' | 'error', message, detail }
  const [card, setCard]         = React.useState(null);
  const [undoing, setUndoing]   = React.useState(false);

  // Dry-run the file the moment it's picked. Nothing is written; this is the
  // real importer's own parse and validation, not a client-side re-guess.
  React.useEffect(() => {
    const reset = () => {
      setData(null); setError(null); setOnlyErrors(false); setCommitted(false);
      setEdits({}); setCheckedEdits({});
      setHandingOff(false); handoffRef.current = null;
    };
    // NOT part of reset(): undoing an upload clears the page's pending file, which
    // lands right here — and wiping the receipt on the way through meant the one
    // message confirming the undo had happened was destroyed the instant it was
    // created. It survives the file going away, and is cleared only when a NEW
    // file arrives and starts a new story.
    if (!file) { reset(); return undefined; }
    let cancelled = false;
    reset();
    setLoading(true);
    Promise.resolve()
      .then(() => preview(file))
      .then((res) => { if (!cancelled) setData(res); })
      .catch((err) => { if (!cancelled) setError(err.message || 'Could not read that file.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // `preview` is redefined on each render by the page; keying on the file is
    // what actually decides when a fresh dry run is due.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  // Hand the countdown to the page's Undo button, or take it back. A toast with
  // no undoable batch shows no timer, so it doesn't own the countdown either.
  React.useEffect(() => {
    setUndoToastVisible(!!card && card.kind === 'uploaded' && !!card.batch);
  }, [card]);

  // Unmounting takes the toast with it — release the countdown so the button
  // doesn't stay silent waiting on a toast that no longer exists.
  React.useEffect(() => () => setUndoToastVisible(false), []);

  const doCommit = async () => {
    setCommitting(true); setError(null);
    try {
      // The preview payload goes with it. Most pages ignore the second argument;
      // ProgramHeadCourses needs it, because the year-level popup it must open
      // before committing is driven by this very dry run's `unassigned` rows —
      // and re-fetching the preview to get them would parse the workbook twice.
      const result = await commit(file, data, edits);

      // Ask the server which batch that upload just created, and how long it
      // has left. This is the same endpoint the Undo button reads — one undo
      // mechanism, not two — and `ms_remaining` is what the toast counts down.
      let batch = null;
      try {
        const latest = await ImportsAPI.latest(entity, periodId);
        batch = latest && latest.batch ? latest.batch : null;
      } catch {
        // The import succeeded; only its undo handle is missing. Say so in the
        // toast rather than fail an upload that actually landed.
        batch = null;
      }

      // The write is done — but the page's summary must not appear on top of a
      // dialog that is still on screen. Park what the handoff needs and start
      // the exit; finishHandoff picks it up when the animation ends.
      handoffRef.current = {
        result,
        batch,
        rows: (result && countImported(result)) ?? (data ? data.validCount : 0),
      };
      setHandingOff(true);
    } catch (err) {
      setError(err.message || 'Import failed.');
      setCommitting(false);
    }
  };

  // The exit animation has played out: this dialog is invisible but still
  // mounted, and still holding the backdrop. Hand over now — the page mounts its
  // summary in onCommitted, and DialogShell unmounts this one in the same commit,
  // so the dim is continuously held by one dialog or the other and never blinks.
  const finishHandoff = () => {
    const done = handoffRef.current;
    if (!done) return;
    handoffRef.current = null;

    let note = null;
    try { note = toastNote ? toastNote(done.result) : null; } catch { note = null; }
    setCard({
      kind: 'uploaded',
      batch: done.batch,
      message: uploadMessage(entity, done.result),
      emails: emailsWaiting(done.result),
      // The server's own deadline: the card's bar and the 410 expire together.
      expiresAt: done.batch ? Date.now() + done.batch.ms_remaining : null,
      windowMs: done.batch ? Math.max(done.batch.ms_remaining, 30000) : 30000,
      note,
    });
    // Deliberately not awaited: every page sets its summary state synchronously
    // here, and awaiting would push the unmount into a later commit — reopening
    // the gap this whole dance exists to close.
    if (onCommitted) onCommitted(done.result);

    setCommitted(true);
    setHandingOff(false);
    setCommitting(false);
  };

  // Run the dry run again with the corrections, so its checks (duplicate emails,
  // the programs found…) reflect them before anything is saved.
  const recheck = async () => {
    if (!file || rechecking) return;
    setRechecking(true); setError(null);
    try {
      const res = await preview(file, edits);
      setData(res);
      setCheckedEdits(edits);
    } catch (err) {
      setError(err.message || 'Could not check the corrections.');
    } finally {
      setRechecking(false);
    }
  };
  const editsPending = JSON.stringify(edits) !== JSON.stringify(checkedEdits);
  const setCell = (rowNum, column, value) => setEdits((prev) => ({ ...prev, [rowNum]: { ...(prev[rowNum] || {}), [column]: value } }));

  const doUndo = async () => {
    if (!card || !card.batch || undoing) return;
    setUndoing(true);
    try {
      await ImportsAPI.undo(card.batch.id);
      setCard({ kind: 'undone', message: 'Upload undone. Nothing was saved or sent.' });
      if (onUndone) await onUndone();
    } catch (err) {
      // Includes the server's 410 when the window closed a moment ago.
      setCard({ kind: 'error', message: "Couldn't undo the upload.", detail: err.message || 'Undo failed.' });
    } finally {
      setUndoing(false);
    }
  };

  // The window ended: say the emails went, or just close.
  const onWindowEnd = () => {
    setCard((c) => {
      if (!c || c.kind !== 'uploaded') return c;
      return c.emails ? { kind: 'done', message: 'Done. Invitations sent.' } : null;
    });
  };

  // Memoized because  };

  // Memoized because the column widths below are measured FROM these: rebuilt on
  // every render, they'd hand the measuring pass a new array each time and it
  // would re-measure the whole sheet on every keystroke and every countdown tick.
  const rows = React.useMemo(
    () => ((data && Array.isArray(data.rows)) ? data.rows : []),
    [data],
  );
  const columns = React.useMemo(
    () => (rows.length > 0 ? Object.keys(rows[0].cells || {}) : []),
    [rows],
  );
  const validCount = data ? data.validCount : 0;
  const errorCount = data ? data.errorCount : 0;
  const shown      = onlyErrors ? rows.filter((r) => r.level === 'error') : rows;
  const canImport  = !!data && validCount > 0 && !committing && !rechecking;
  const editable   = new Set((data && data.editableColumns) || []);
  const options    = (data && data.columnOptions) || {};
  const flagsOf    = (rowNum) => (data && data.cellFlags && data.cellFlags[rowNum]) || {};
  // The dry run never produced a payload — so THIS is the "we couldn't read your
  // file" case. An error with `data` behind it came from the commit instead, and
  // means something quite different.
  const parseFailed = !!error && !data;

  // Open until the commit lands. `handingOff` closes the shell — which is what
  // starts the exit animation — while `committed` (set at the END of that exit)
  // is what keeps it from ever coming back.
  const showOverlay = !!file && !committed && !handingOff;

  // The panel outlives `file` by one exit animation: Cancel nulls it in the
  // parent while the dialog is still fading. Render the file it was reviewing,
  // or the last frames would blow up dereferencing null.
  const lastFileRef = React.useRef(null);
  if (file) lastFileRef.current = file;
  const shownFile = file || lastFileRef.current;

  // Escape cancels. The backdrop deliberately does not — a stray click on the
  // dimmed area must not discard a file the user is part-way through reviewing,
  // which is why no onBackdropClick is handed to DialogShell below.
  React.useEffect(() => {
    if (!showOverlay) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !committing && onCancel) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showOverlay, committing, onCancel]);

  // THE GRID. Row and Issue are fixed; every other column is sized to what is
  // actually in it.
  //
  // Splitting the leftover width EQUALLY between the data columns was the old
  // rule, and it fails as soon as the columns aren't alike: "Credit" and "CMO"
  // were handed the same width as "Course Title", so the short ones sat in a sea
  // of dead space while "Contact Hours" and "Classification" were clipped to
  // "Contact Ho…" — half the table truncated and half of it empty.
  //
  // So each column asks for whichever is wider — its longest VALUE, or its HEADER
  // — clamped so one 80-character title cannot eat the table and a one-character
  // column is still readable.
  //
  // The width is MEASURED, not estimated from a character count. Two rounds of
  // per-character guesswork clipped two different columns, and it was never going
  // to hold: the header is semibold and the cells are not, and "SECOND YEAR" in
  // caps is far wider than eleven average glyphs. Canvas measureText answers the
  // question exactly, in the page's own font, for the price of one offscreen
  // context.
  const ROW_W    = 72;
  const ISSUE_W  = 260;
  const MIN_COL  = 96;
  const MAX_COL  = 280;
  const CELL_PAD = 34;    // 16px padding either side, + 2px of slack

  const measureText = React.useMemo(() => {
    const ctx = document.createElement('canvas').getContext('2d');
    const family = window.getComputedStyle(document.body).fontFamily || 'sans-serif';
    return (text, weight) => {
      if (!ctx) return String(text || '').length * 8;   // no canvas: fall back
      ctx.font = weight + ' 14px ' + family;            // matches .table th/td
      return ctx.measureText(String(text === null || text === undefined ? '' : text)).width;
    };
  }, []);

  // An editable cell is an input (or a select): room for its border, padding and
  // the select's arrow, and for its longest option.
  const editableCols = (data && data.editableColumns) || [];
  const optionLists  = (data && data.columnOptions) || {};
  const colWidths = React.useMemo(() => columns.map((c) => {
    let widest = measureText(c, '600');                 // the header — never truncate it
    for (const r of rows) {
      const w = measureText(r.cells ? r.cells[c] : '', '400');
      if (w > widest) widest = w;
    }
    for (const o of optionLists[c] || []) widest = Math.max(widest, measureText(o, '400'));
    const extra = editableCols.includes(c) ? (optionLists[c] ? 40 : 22) : 0;
    return Math.round(Math.min(MAX_COL + extra, Math.max(MIN_COL, widest + CELL_PAD + extra)));
  }), [columns, rows, measureText, editableCols, optionLists]);

  // Narrower than the panel → `width: 100%` and fixed layout stretch the columns
  // proportionally to fill it, so a 3-column sheet doesn't huddle on the left.
  // Wider → the wrapper scrolls sideways rather than squeezing everything.
  const minTableWidth = ROW_W + ISSUE_W + colWidths.reduce((a, b) => a + b, 0);

  return (
    <>
      <DialogShell
        open={showOverlay}
        // Hold the dim through the exit ONLY on the way to the page's summary.
        // A plain cancel releases it as the panel starts leaving, so dialog and
        // dim fade out together.
        holdBackdrop={handingOff}
        onExited={finishHandoff}
        panelClassName={styles.panel}
        ariaLabel={title}
      >
          <div className={styles.header}>
            <div className={styles.headerTop}>
              <h2 className={styles.title}>{title}</h2>
              <button
                className={styles.closeBtn}
                onClick={() => !committing && onCancel && onCancel()}
                disabled={committing}
                aria-label="Cancel import"
              >
                <X size={22} color="#18191A" />
              </button>
            </div>

            <Stepper active={1} />

            {/* The wrong-file cue. Nothing else on this screen matters if this
                line is not the file they meant to upload. */}
            <div className={styles.filename} title={shownFile ? shownFile.name : ''}>
              <FileText size={18} color="#6B7280" />
              <span className={styles.filenameText}>{shownFile ? shownFile.name : ''}</span>
              <span className={styles.filenameHint}>— not the right file? Use Back.</span>
            </div>

            {loading && (
              // The counts row (ready / with errors, then the filter) and the term line, where they will appear.
              <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className={styles.summary}>
                  {[0, 1].map((i) => (
                    <div key={i} className={styles.card} style={{ borderColor: '#EEF0F2' }}>
                      <Bone w={20} h={20} round /><Bone w={28} h={22} /><Bone w={130} h={13} />
                    </div>
                  ))}
                  <Bone w={150} h={36} style={{ borderRadius: 8 }} />
                </div>
                <Bone w="58%" h={13} />
              </div>
            )}

            {!loading && !error && data && (
              <div className={styles.summary}>
                <div className={cx(styles.card, styles.cardOk)}>
                  <Check size={20} color="#047857" />
                  <span className={styles.cardCount}>{validCount}</span>
                  <span className={styles.cardText}>
                    {validCount === 1 ? 'row ready to import' : 'rows ready to import'}
                  </span>
                </div>
                <div className={cx(styles.card, styles.cardError)}>
                  <AlertCircle size={20} color="#B91C1C" />
                  <span className={styles.cardCount}>{errorCount}</span>
                  <span className={styles.cardText}>
                    {errorCount === 1 ? 'row with errors' : 'rows with errors'}
                  </span>
                </div>
                <button
                  className={cx(styles.toggle, onlyErrors && styles.toggleOn)}
                  onClick={() => setOnlyErrors((v) => !v)}
                  disabled={errorCount === 0}
                  title={errorCount === 0 ? 'No rows have errors.' : undefined}
                >
                  <Filter size={16} color={onlyErrors ? '#B91C1C' : '#6B7280'} />
                  Show only errors
                </button>
              </div>
            )}

            {/* Courses that aren't the program's own (shared GE / PE / MATH, other
                programs'): not errors, just one line with the list behind it. */}
            {/* Which term each semester's rows go to (course files can cover both semesters). */}
            {!loading && !error && data && data.termSummary && (
              <div role="note" style={{ fontSize: 13, color: '#334155', lineHeight: 1.5 }}>{data.termSummary}</div>
            )}
            {!loading && !error && data && <LeftOutCourses leftOut={data.leftOut} />}
            {/* What the highlighted cells mean, when the dry run marked any. */}
            {!loading && data && (data.source === 'ocr' || (data.editableColumns && data.editableColumns.length > 0)) && (
              <div role="note" style={{ fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
                {data.source === 'ocr' && <>Read from the picture with OCR. <span style={{ background: '#FEF3C7', padding: '0 4px', borderRadius: 4 }}>Yellow</span> cells are ones OCR wasn't sure of: compare them with the picture. </>}
                {data.editableColumns && data.editableColumns.length > 0 && <>You can correct {data.editableColumns.join(', ')} here{data.generatedEmails ? <>; emails marked <strong>generated</strong> were formed from the name</> : null}. Use Re-check to check your corrections, then Confirm.</>}
              </div>
            )}
          </div>

          <div className={styles.tableWrap}>
            {loading && (
              // Reading and checking the file on the server (a PDF goes through OCR, which takes a while): a progress
              // bar, then the table's shape with its real Row and Issue columns.
              <div>
                <div style={{ padding: '14px 16px 6px' }}>
                  <ShimmerProgressBar label={'Reading ' + (shownFile ? shownFile.name : 'the file')} />
                </div>
                {/* A set of files (the Program of Study PDFs): the summary card the page shows above the rows
                    (ProgramOfStudyFiles: the program and its term summary, then one line per file). */}
                {shownFile && Array.isArray(shownFile.files) && shownFile.files.length > 0 && (
                  <div aria-hidden="true" style={{ margin: '12px 14px', padding: '12px 14px', borderRadius: 8, border: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Bone w={32} h={32} style={{ borderRadius: 8 }} />
                      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}><Bone w="40%" h={13} /><Bone w="62%" h={11} /></span>
                    </div>
                    <Bone w="48%" h={13} />
                    {shownFile.files.map((_, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Bone w={14} h={14} /><Bone w="34%" h={12} /><Bone w={64} h={28} style={{ marginLeft: 'auto', borderRadius: 6 }} />
                      </div>
                    ))}
                  </div>
                )}
                <table className={styles.table} aria-hidden="true">
                  <thead>
                    <tr>
                      <th className={styles.rowNum}>Row</th>
                      {[0, 1, 2, 3].map((i) => <th key={i}><Bone w="55%" h={12} /></th>)}
                      <th>Issue</th>
                    </tr>
                  </thead>
                  <tbody>
                    <SkeletonRows cols={['mark', 'text', 'text', 'text', 'text', 'text']} classes={[styles.rowNum]} rows={8} />
                  </tbody>
                </table>
              </div>
            )}

            {/* Only a failed DRY RUN means we couldn't read the file. A failed
                COMMIT is a different animal — the file parsed fine, we showed the
                user its rows, and the WRITE was rejected. Blanking the table and
                telling them to check it's a spreadsheet (it plainly is, its rows
                were on screen a second ago) sent people hunting a file problem
                that never existed. The table stays; the footer carries the error. */}
            {!loading && parseFailed && (
              <div className={styles.empty}>
                <div className={styles.reasonError} style={{ justifyContent: 'center', marginBottom: 8 }}>{error}</div>
                {fileKindHint}
              </div>
            )}

            {!loading && data && renderBefore && renderBefore(data)}

            {!loading && !parseFailed && !error && rows.length === 0 && (
              <div className={styles.empty}>
                No rows found in this file.
                {data && data.detectedColumns && data.detectedColumns.length > 0 && (
                  <><br />Columns detected: {data.detectedColumns.join(', ')}</>
                )}
              </div>
            )}

            {!loading && !parseFailed && rows.length > 0 && (
              <table className={styles.table} style={{ minWidth: minTableWidth }}>
                {/* The grid every row is held to. Without table-layout: fixed +
                    these widths, each cell sizes to its own content and the
                    columns drift row to row. */}
                <colgroup>
                  <col style={{ width: ROW_W }} />
                  {columns.map((c, i) => <col key={c} style={{ width: colWidths[i] }} />)}
                  <col style={{ width: ISSUE_W }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className={styles.rowNum}>Row</th>
                    {columns.map((c) => <th key={c}>{c}</th>)}
                    <th>Issue</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const bad = r.level === 'error';
                    // Which cells the reasons point at — so the failing cell is
                    // visible, not just the row.
                    const flagged = new Set((r.errors || []).map((e) => e.field));
                    return (
                      <tr
                        key={r.rowNum}
                        className={cx(bad && styles.rowError, r.level === 'warning' && styles.rowWarning)}
                      >
                        <td className={styles.rowNum}>{r.rowNum}</td>
                        {columns.map((c) => {
                          const raw   = r.cells[c];
                          const blank = raw === '' || raw === null || raw === undefined;
                          const value = blank ? '' : String(raw);
                          const flag  = flagsOf(r.rowNum)[c];
                          if (editable.has(c)) {
                            const edited = edits[r.rowNum] && edits[r.rowNum][c] !== undefined;
                            const current = edited ? edits[r.rowNum][c] : value;
                            const tone = flag === 'low' && !edited ? { background: '#FEF3C7', borderColor: '#F59E0B' }
                              : (edited || flag === 'edited') ? { background: '#EFF6FF', borderColor: '#93C5FD' } : {};
                            const label = flag === 'low' && !edited ? "OCR wasn't sure of this: check it against the picture"
                              : flag === 'generated' && !edited ? 'Generated from the name: change it if it is wrong' : undefined;
                            const inputStyle = { width: '100%', boxSizing: 'border-box', height: 30, padding: '0 6px', border: '1px solid #D1D5DB', borderRadius: 6, font: 'inherit', fontSize: 13, background: '#FFFFFF', ...tone };
                            return (
                              <td key={c} className={cx(styles.cell, bad && flagged.has(c) && styles.cellBad)} title={label} style={{ whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip' }}>
                                {options[c] ? (
                                  <select aria-label={c + ', row ' + r.rowNum} value={current} onChange={(e) => setCell(r.rowNum, c, e.target.value)} style={inputStyle}>
                                    {[...new Set([current, ...options[c]].filter(Boolean))].map((o) => <option key={o} value={o}>{o}</option>)}
                                  </select>
                                ) : (
                                  <input aria-label={c + ', row ' + r.rowNum} value={current} onChange={(e) => setCell(r.rowNum, c, e.target.value)} style={inputStyle} />
                                )}
                                {flag === 'generated' && !edited && (
                                  <span style={{ display: 'inline-block', marginTop: 3, fontSize: 11, fontWeight: 600, color: '#6D28D9', background: '#F5F3FF', borderRadius: 9999, padding: '1px 7px' }}>generated</span>
                                )}
                              </td>
                            );
                          }
                          return (
                            <td
                              key={c}
                              className={cx(styles.cell, bad && flagged.has(c) && styles.cellBad)}
                              // Truncation is a display choice, not a data loss —
                              // the whole value is one hover away.
                              title={flag === 'low' ? (value || '') + " — OCR wasn't sure of this" : (value || undefined)}
                              style={flag === 'low' ? { background: '#FEF3C7' } : undefined}
                            >
                              {blank ? (flagged.has(c) ? '—' : '') : value}
                            </td>
                          );
                        })}
                        <td
                          className={styles.issue}
                          title={(r.errors || []).map((e) => e.message).join(' ') || undefined}
                        >
                          {(r.errors || []).map((e, i) => (
                            <div
                              key={i}
                              className={cx(styles.reason, bad ? styles.reasonError : styles.reasonWarning)}
                            >
                              {bad
                                ? <AlertCircle size={14} color="#B91C1C" style={{ flexShrink: 0, marginTop: 2 }} />
                                : <AlertTriangle size={14} color="#92400E" style={{ flexShrink: 0, marginTop: 2 }} />}
                              <span>{e.message}</span>
                            </div>
                          ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {!loading && data && renderAfter && renderAfter(data)}
          </div>

          <div className={styles.footer}>
            <button
              className={cx(styles.btn, styles.btnGhost)}
              onClick={() => !committing && onBack && onBack()}
              disabled={committing}
            >
              <ChevronLeft size={18} color="#374151" />
              Back
            </button>

            <div className={styles.footerRight}>
              {error && data && <span className={styles.error}>{error}</span>}
              {editable.size > 0 && editsPending && (
                <button
                  className={cx(styles.btn, styles.btnOutline)}
                  onClick={recheck}
                  disabled={rechecking || committing}
                  title="Check the file again with your corrections before saving"
                >
                  {rechecking && <ShimmerProgressBar inline label="Checking the corrections" />}
                  {rechecking ? 'Checking…' : 'Re-check corrections'}
                </button>
              )}
              {!loading && !error && data && errorCount > 0 && validCount > 0 && (
                <span className={styles.error}>
                  {errorCount} {errorCount === 1 ? 'row' : 'rows'} will be skipped.
                </span>
              )}
              <span className={styles.finalNote}>
                You can undo this import for 30 seconds after confirming.
              </span>
              <button
                className={cx(styles.btn, styles.btnOutline)}
                onClick={() => !committing && onCancel && onCancel()}
                disabled={committing}
              >
                Cancel
              </button>
              <button
                className={cx(styles.btn, styles.btnPrimary)}
                onClick={doCommit}
                disabled={!canImport}
                title={data && validCount === 0 ? 'There are no importable rows in this file.' : undefined}
              >
                {committing && <ShimmerProgressBar inline label="Importing the rows" />}
                {committing ? 'Importing…' : 'Confirm & Import'}
              </button>
            </div>
          </div>
      </DialogShell>

      {card && card.kind === 'uploaded' && (
        <UndoToast
          message={card.message}
          detail={card.batch
            ? (secs) => [
              card.emails ? `Invitations go out in ${secs} second${secs === 1 ? '' : 's'}.` : `You can undo this for ${secs} second${secs === 1 ? '' : 's'}.`,
              card.note,
            ].filter(Boolean).join(' ')
            : ["This upload can't be undone.", card.note].filter(Boolean).join(' ')}
          expiresAt={card.expiresAt}
          windowMs={card.windowMs}
          onExpire={onWindowEnd}
          onUndo={card.batch ? doUndo : null}
          undoing={undoing}
          // Closing only hides the card: the page's Undo button keeps the window.
          onClose={() => setCard(null)}
          autoCloseMs={card.batch ? null : 6000}
        />
      )}
      {card && card.kind !== 'uploaded' && (
        <UndoToast
          tone={card.kind === 'error' ? 'error' : 'success'}
          message={card.message}
          detail={card.detail}
          onClose={() => setCard(null)}
          autoCloseMs={card.kind === 'error' ? null : (card.kind === 'undone' ? 3000 : 4000)}
        />
      )}
    </>
  );
};

// How many rows actually landed, straight from the upload's own response. The
// entities word it differently (faculty merges, programs replace), so take
// whatever they report rather than guessing from the preview.
function countImported(result) {
  if (!result || typeof result !== 'object') return null;
  const inserted = Number(result.inserted || 0);
  const updated  = Number(result.updated || 0);
  const total    = inserted + updated;
  return Number.isFinite(total) && total > 0 ? total : null;
}

export default UploadPreviewFlow;
