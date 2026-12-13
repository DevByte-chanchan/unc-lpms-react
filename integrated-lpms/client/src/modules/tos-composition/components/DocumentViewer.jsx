import React, { useState, useEffect, useRef } from 'react';
import { X, Download, ExternalLink, FileText, AlertCircle, Image as ImageIcon } from 'react-feather';
import { renderAsync } from 'docx-preview';
import * as XLSX from 'xlsx';
import DOMPurify from 'dompurify';
import { getTosAttachmentDownloadUrl } from '../services/api.js';
import { getStoredToken } from '../../../shared/api.js';
import { DocumentPreviewSkeleton, ShimmerProgressBar } from './LoadingSkeleton.jsx';
import styles from '../styles/AttachmentPreviewModal.module.sass';

export const getFileType = (filename = '') => {
    const ext = (filename || '').toLowerCase().split('.').pop();
    if (ext === 'pdf') return 'pdf';
    if (ext === 'docx' || ext === 'doc') return 'docx';
    if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') return 'excel';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) return 'image';
    if (['txt', 'log', 'md'].includes(ext)) return 'text';
    return 'other';
};

export const canPreviewFile = (filename = '') => {
    return /\.(pdf|docx|doc|xlsx|xls|csv|png|jpe?g|webp|gif|svg|txt|log|md)$/i.test(filename || '');
};

export const getNewTabUrl = (file, { allowDownload = true } = {}) => {
    if (!file) return '#';
    const filepath = file.filepath || '';
    const filename = file.filename || filepath;
    const dlParam = allowDownload ? '' : '&download=0';
    return `/tos/preview-attachment?filepath=${encodeURIComponent(filepath)}&filename=${encodeURIComponent(filename)}${dlParam}`;
};

const isInlineDataUrl = (url = '') => /^(?:blob:|data:)/i.test(String(url || ''));

const DocumentViewer = ({ file, mode = 'modal', onClose, allowDownload = true }) => {
    const filename = file?.filename || file?.filepath || 'Document';
    const fileType = file ? getFileType(filename) : null;
    const fileUrl = file ? (file.url || getTosAttachmentDownloadUrl(file.filepath, { inline: true })) : '';
    const downloadUrl = file ? (file.url || getTosAttachmentDownloadUrl(file.filepath, { name: filename })) : '';
    const needsAuthBlob = Boolean(file && (fileType === 'pdf' || fileType === 'image') && fileUrl && !isInlineDataUrl(fileUrl));
    const needsFetch = Boolean(file && (fileType === 'docx' || fileType === 'excel' || fileType === 'text' || needsAuthBlob));
    const [loading, setLoading] = useState(needsFetch);
    const [error, setError] = useState(null);
    const [sheetsData, setSheetsData] = useState(null);
    const [activeSheet, setActiveSheet] = useState('');
    const [textContent, setTextContent] = useState('');
    const [docxBuffer, setDocxBuffer] = useState(null);
    const [mediaBlobUrl, setMediaBlobUrl] = useState('');
    const [downloading, setDownloading] = useState(false);
    const docxRef = useRef(null);

    const buildFetchOpts = () => {
        const token = getStoredToken();
        return {
            credentials: 'include',
            headers: token ? { Authorization: `Bearer ${token}` } : {}
        };
    };

    const handleDownload = async (e) => {
        if (e) e.preventDefault();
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
            const res = await fetch(downloadUrl, buildFetchOpts());
            if (!res.ok) throw new Error(`Download failed (${res.status})`);
            const blob = await res.blob();
            const objUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = objUrl;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
        } catch (err) {
            console.error('Attachment download error:', err);
            setError('Unable to download this file. Please try again.');
        } finally {
            setDownloading(false);
        }
    };

    // Handle Escape key
    useEffect(() => {
        if (!onClose) return;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    // Load file content based on type (all cross-origin API fetches send Authorization header)
    useEffect(() => {
        let cancelled = false;
        let createdBlobUrl = '';

        if (!file) {
            setLoading(false);
            setError(null);
            setSheetsData(null);
            setDocxBuffer(null);
            setTextContent('');
            setMediaBlobUrl('');
            return () => {};
        }

        setError(null);
        setDocxBuffer(null);
        setSheetsData(null);
        setTextContent('');
        setMediaBlobUrl('');

        if ((fileType === 'pdf' || fileType === 'image') && fileUrl && !isInlineDataUrl(fileUrl)) {
            setLoading(true);
            fetch(fileUrl, buildFetchOpts())
                .then(async res => {
                    if (!res.ok) throw new Error(`Failed to load file (${res.status})`);
                    const contentType = (res.headers.get('content-type') || '').toLowerCase();
                    if (contentType.includes('text/html')) {
                        throw new Error('Received HTML instead of file content');
                    }
                    return res.blob();
                })
                .then(blob => {
                    if (cancelled) return;
                    const typedBlob = fileType === 'pdf' && blob.type !== 'application/pdf'
                        ? new Blob([blob], { type: 'application/pdf' })
                        : blob;
                    createdBlobUrl = URL.createObjectURL(typedBlob);
                    setMediaBlobUrl(createdBlobUrl);
                    setLoading(false);
                })
                .catch(err => {
                    if (cancelled) return;
                    console.error(`${fileType.toUpperCase()} preview error:`, err);
                    setError(
                        fileType === 'pdf'
                            ? 'Unable to preview this PDF document. You can download it to view it.'
                            : 'Unable to preview this image. You can download it to view it.'
                    );
                    setLoading(false);
                });
        } else if (fileType === 'docx') {
            setLoading(true);
            fetch(fileUrl, buildFetchOpts())
                .then(res => {
                    if (!res.ok) throw new Error(`Failed to load file (${res.status})`);
                    return res.arrayBuffer();
                })
                .then(buffer => {
                    if (cancelled) return;
                    setDocxBuffer(buffer);
                    setLoading(false);
                })
                .catch(err => {
                    if (cancelled) return;
                    console.error('Word preview error:', err);
                    setError('Unable to preview this Word document directly. You can download it to view it.');
                    setLoading(false);
                });
        } else if (fileType === 'excel') {
            setLoading(true);
            fetch(fileUrl, buildFetchOpts())
                .then(res => {
                    if (!res.ok) throw new Error(`Failed to load file (${res.status})`);
                    return res.arrayBuffer();
                })
                .then(buffer => {
                    if (cancelled) return;
                    const workbook = XLSX.read(buffer, { type: 'array' });
                    const sheetNames = workbook.SheetNames || [];
                    const sheetsMap = {};
                    sheetNames.forEach(name => {
                        const worksheet = workbook.Sheets[name];
                        const html = XLSX.utils.sheet_to_html(worksheet, { header: '', footer: '' });
                        sheetsMap[name] = DOMPurify.sanitize(html);
                    });
                    setSheetsData({ sheetNames, sheetsMap });
                    setActiveSheet(sheetNames[0] || '');
                    setLoading(false);
                })
                .catch(err => {
                    if (cancelled) return;
                    console.error('Excel preview error:', err);
                    setError('Unable to preview this spreadsheet directly. You can download it to view it.');
                    setLoading(false);
                });
        } else if (fileType === 'text') {
            setLoading(true);
            fetch(fileUrl, buildFetchOpts())
                .then(res => {
                    if (!res.ok) throw new Error(`Failed to load file (${res.status})`);
                    return res.text();
                })
                .then(txt => {
                    if (cancelled) return;
                    setTextContent(txt);
                    setLoading(false);
                })
                .catch(err => {
                    if (cancelled) return;
                    console.error('Text preview error:', err);
                    setError('Unable to preview this text file.');
                    setLoading(false);
                });
        } else {
            setLoading(false);
        }

        return () => {
            cancelled = true;
            if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
        };
    }, [file, fileType, fileUrl]);

    // Render Word document once docxBuffer and docxRef DOM node are ready
    useEffect(() => {
        if (!docxBuffer || !docxRef.current) return;
        docxRef.current.innerHTML = '';
        renderAsync(docxBuffer, docxRef.current, null, {
            className: 'docx',
            inWrapper: true,
            ignoreWidth: false,
            ignoreHeight: false,
            breakPages: true,
            useBase64URL: true,
            renderHeaders: true,
            renderFooters: true
        }).catch(err => {
            console.error('Word render error:', err);
            setError('Unable to preview this Word document directly. You can download it to view it.');
        });
    }, [docxBuffer]);

    const renderBadge = () => {
        if (fileType === 'pdf') return <span className={`${styles.badge} ${styles.badgePdf}`}>PDF</span>;
        if (fileType === 'docx') return <span className={`${styles.badge} ${styles.badgeDocx}`}>DOCX</span>;
        if (fileType === 'excel') return <span className={`${styles.badge} ${styles.badgeExcel}`}>SPREADSHEET</span>;
        if (fileType === 'image') return <span className={`${styles.badge} ${styles.badgeImage}`}>IMAGE</span>;
        if (fileType === 'text') return <span className={`${styles.badge} ${styles.badgeText}`}>TEXT</span>;
        return <span className={`${styles.badge} ${styles.badgeGeneric}`}>DOCUMENT</span>;
    };

    const renderContent = () => {
        if (loading) {
            return <DocumentPreviewSkeleton label="Loading document preview…" />;
        }

        if (error) {
            return (
                <div className={styles.errorWrap}>
                    <AlertCircle size={36} color="#DC2626" />
                    <p>{error}</p>
                    {allowDownload && (
                        <button type="button" onClick={handleDownload} disabled={downloading} className={styles.actionBtn}>
                            {downloading ? <ShimmerProgressBar inline width={22} label="Downloading file…" /> : <Download size={14} />}
                            <span>{downloading ? 'Downloading…' : 'Download File'}</span>
                        </button>
                    )}
                </div>
            );
        }

        if (fileType === 'pdf') {
            const pdfSrc = mediaBlobUrl || fileUrl;
            return (
                <iframe
                    src={allowDownload ? pdfSrc : `${pdfSrc}#toolbar=0&navpanes=0`}
                    className={styles.iframe}
                    title={filename}
                />
            );
        }

        if (fileType === 'docx') {
            return (
                <div className={styles.docxContainer}>
                    <div ref={docxRef} />
                </div>
            );
        }

        if (fileType === 'excel' && sheetsData) {
            const currentHtml = (sheetsData.sheetsMap && sheetsData.sheetsMap[activeSheet]) || '';
            return (
                <div className={styles.sheetsContainer}>
                    {sheetsData.sheetNames.length > 1 && (
                        <div className={styles.sheetTabs}>
                            {sheetsData.sheetNames.map(name => (
                                <button
                                    key={name}
                                    type="button"
                                    className={`${styles.sheetTab}${activeSheet === name ? ` ${styles.sheetTabActive}` : ''}`}
                                    onClick={() => setActiveSheet(name)}
                                >
                                    {name}
                                </button>
                            ))}
                        </div>
                    )}
                    <div className={styles.sheetTableWrap}>
                        {!currentHtml ? (
                            <div className={styles.loadingWrap}>This sheet is empty.</div>
                        ) : (
                            <div
                                className={styles.excelHtmlWrap}
                                dangerouslySetInnerHTML={{ __html: currentHtml }}
                            />
                        )}
                    </div>
                </div>
            );
        }

        if (fileType === 'image') {
            const imgSrc = mediaBlobUrl || fileUrl;
            return (
                <div className={styles.imageContainer}>
                    <img src={imgSrc} alt={filename} className={styles.imagePreview} />
                </div>
            );
        }

        if (fileType === 'text') {
            return (
                <div className={styles.textContainer}>
                    <pre className={styles.textPre}>{textContent}</pre>
                </div>
            );
        }

        return (
            <div className={styles.errorWrap}>
                <FileText size={36} color="#6B7280" />
                <p>Preview is not supported for this file format.</p>
                {allowDownload && (
                    <button type="button" onClick={handleDownload} disabled={downloading} className={styles.actionBtn}>
                        {downloading ? <ShimmerProgressBar inline width={22} label="Downloading file…" /> : <Download size={14} />}
                        <span>{downloading ? 'Downloading…' : 'Download File'}</span>
                    </button>
                )}
            </div>
        );
    };

    const newTabUrl = getNewTabUrl(file, { allowDownload });

    return (
        <div className={mode === 'page' ? styles.standalonePage : styles.modal}>
            <div className={styles.header}>
                <div className={styles.headerLeft}>
                    {fileType === 'image' ? (
                        <ImageIcon size={20} className={styles.fileIcon} />
                    ) : (
                        <FileText size={20} className={styles.fileIcon} />
                    )}
                    <h3 className={styles.title} title={filename}>{filename}</h3>
                    {renderBadge()}
                </div>
                <div className={styles.headerRight}>
                    {mode === 'modal' && (
                        <a
                            href={newTabUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.actionBtn}
                            title="Open preview in a new browser tab"
                        >
                            <ExternalLink size={14} />
                            <span>New Tab</span>
                        </a>
                    )}
                    {allowDownload && (
                        <button
                            type="button"
                            onClick={handleDownload}
                            disabled={downloading}
                            className={styles.actionBtn}
                            title="Download file"
                        >
                            {downloading ? <ShimmerProgressBar inline width={22} label="Downloading file…" /> : <Download size={14} />}
                            <span>{downloading ? 'Downloading…' : 'Download'}</span>
                        </button>
                    )}
                    {onClose && (
                        <button
                            type="button"
                            className={styles.closeBtn}
                            onClick={onClose}
                            title={mode === 'page' ? "Close tab" : "Close preview"}
                            aria-label="Close"
                        >
                            <X size={14} strokeWidth={2.4} />
                            <span>Close</span>
                        </button>
                    )}
                </div>
            </div>

            <div className={styles.body}>
                {renderContent()}
            </div>
        </div>
    );
};

export default DocumentViewer;
