import React, { useRef, useState } from 'react';
import { Upload, X, Download } from 'react-feather';
import DialogShell from '../../course-assignment/components/DialogShell.jsx';
import { ShimmerProgressBar } from './LoadingSkeleton.jsx';

// The Reference Library's bulk upload window, in the same look as Course Assignment's upload windows: drop or pick a
// CSV file, read what it needs, then "Review file" opens the import check (nothing is saved before that).
const SLATE5 = '#64748B';
const note = { fontSize: 12, color: SLATE5, lineHeight: 1.5, background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 12px' };
const TEMPLATE_HEADER = 'Type,Title,Author(s),ISBN,Publication Year,Link,Publisher';
// What each type must have (server: config/referenceTypes.js TYPE_FIELDS).
const TYPES = [
  { type: 'Textbook', needs: ['Title', 'Author(s)', 'ISBN', 'Publication Year'], may: ['Publisher'] },
  { type: 'OER', needs: ['Title', 'Author(s)', 'Publication Year', 'Link'], may: ['Publisher'] },
  { type: 'Online Resource', needs: ['Title', 'Author(s)', 'Link'], may: ['Publication Year', 'Publisher'] },
];

// The template is the header row only: nothing to delete before filling it in.
const downloadTemplate = () => {
  const blob = new Blob([`${TEMPLATE_HEADER}\r\n`], { type: 'text/csv' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'references-template.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};

const ReferenceUploadDialog = ({ open, onClose, onReview }) => {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => { if (busy) return; setFile(null); setError(''); onClose(); };
  const pick = (files) => {
    const picked = files && files[0];
    if (!picked) return;
    if (!/\.csv$/i.test(picked.name)) { setError('Choose a .csv file.'); setFile(null); return; }
    setError(''); setFile(picked);
  };
  const review = async () => {
    if (!file) return;
    setBusy(true); setError('');
    try {
      await onReview(file);
      setFile(null);
      onClose();
    } catch (err) {
      setError(err?.message || 'The CSV file could not be read. Check its format.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell
      open={open}
      onBackdropClick={close}
      ariaLabel="Upload references"
      panelStyle={{ width: 'min(560px, 94vw)', maxHeight: '90vh', overflowY: 'auto', background: '#FFFFFF', borderRadius: 10, padding: 24, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.15)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontSize: 20, fontWeight: 600, color: '#18191A' }}>Upload References</div>
        <button type="button" onClick={close} disabled={busy} aria-label="Close" style={{ background: 'transparent', border: 'none', cursor: busy ? 'not-allowed' : 'pointer', padding: 0, lineHeight: 0, display: 'inline-flex' }}><X size={22} color="#18191A" /></button>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current && inputRef.current.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current && inputRef.current.click(); } }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files); }}
        style={{ border: '2px dashed #D1D5DB', borderRadius: 8, padding: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, cursor: 'pointer', textAlign: 'center' }}
      >
        <Upload size={36} color="#9CA3AF" />
        <div style={{ fontWeight: 600, color: '#18191A', overflowWrap: 'anywhere' }}>{file ? file.name : 'Drag & drop a file here'}</div>
        <div style={{ color: SLATE5, fontSize: 13 }}>One .csv file, up to 2 MB</div>
        <input type="file" ref={inputRef} accept=".csv,text/csv" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} style={{ display: 'none' }} />
      </div>

      <div style={note}>
        <strong>Columns:</strong> Type, Title, Author(s), ISBN, Publication Year, Link, Publisher. Write the Type as below; what each one needs:
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8, fontSize: 12 }}>
          <thead>
            <tr>
              {['Type', 'Required', 'Optional'].map(h => <th key={h} style={{ textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #E2E8F0', color: '#334155' }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {TYPES.map(t => (
              <tr key={t.type}>
                <td style={{ padding: '4px 6px', fontWeight: 600, color: '#18191A', whiteSpace: 'nowrap', verticalAlign: 'top' }}>{t.type}</td>
                <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>{t.needs.join(', ')}</td>
                <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>{t.may.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={note}>
        <strong>Before anything is saved</strong> you see every row: which will be added, which are already in the library
        (same title and authors, or the same ISBN) and which have a problem.{' '}
        <button type="button" onClick={downloadTemplate} style={{ background: 'none', border: 'none', padding: 0, color: '#1D4ED8', cursor: 'pointer', font: 'inherit', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Download size={12} /> Download the CSV template
        </button>
      </div>

      {error && <div role="alert" style={{ color: '#B91C1C', fontSize: 13 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 12 }}>
        <button type="button" disabled={busy} onClick={close} style={{ flex: 1, height: 40, background: '#FFFFFF', border: '1px solid #18191A', borderRadius: 8, color: '#18191A', cursor: busy ? 'not-allowed' : 'pointer', fontWeight: 500 }}>Cancel</button>
        <button type="button" disabled={!file || busy} onClick={review} style={{ flex: 1, height: 40, background: '#18191A', border: 'none', borderRadius: 8, color: '#FFFFFF', cursor: file && !busy ? 'pointer' : 'not-allowed', fontWeight: 500, opacity: file && !busy ? 1 : 0.6, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>{busy && <ShimmerProgressBar inline width={28} label="Reading the file" />}{busy ? 'Reading…' : 'Review file'}</button>
      </div>
    </DialogShell>
  );
};

export default ReferenceUploadDialog;
