import React, { useEffect, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCw, RotateCcw, CheckCircle2, Flag, FileText } from 'lucide-react';
import { DocStatusBadge } from './StatusBadge.jsx';
import { fetchDocumentPreviewUrl } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';

export function DocWorkbench({ documents = [], onReview, canReview = false, busy = false }) {
  const [selectedId, setSelectedId] = useState(documents[0]?.id ?? null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);
  const [note, setNote] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);

  const selectedDoc = documents.find((d) => d.id === selectedId) || documents[0] || null;

  useEffect(() => {
    if (!documents.some((d) => d.id === selectedId)) {
      setSelectedId(documents[0]?.id ?? null);
    }
  }, [documents, selectedId]);

  useEffect(() => {
    let active = true;
    let objectUrlToRevoke = null;
    setZoom(1);
    setRotate(0);
    setNote(selectedDoc?.reviewer_note || '');

    if (!selectedDoc) {
      setPreviewUrl('');
      return;
    }

    setLoadingPreview(true);
    fetchDocumentPreviewUrl(selectedDoc)
      .then((url) => {
        if (!active) {
          if (url.startsWith('blob:')) URL.revokeObjectURL(url);
          return;
        }
        if (url.startsWith('blob:')) objectUrlToRevoke = url;
        setPreviewUrl(url);
      })
      .catch(() => {
        if (active) setPreviewUrl('');
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });

    return () => {
      active = false;
      if (objectUrlToRevoke) URL.revokeObjectURL(objectUrlToRevoke);
    };
  }, [selectedDoc?.id]);

  if (!documents.length) {
    return (
      <div className="empty-state">
        <FileText size={28} style={{ marginBottom: 8, opacity: 0.6 }} />
        <div>No documents uploaded yet for this request.</div>
      </div>
    );
  }

  const isPdf = selectedDoc?.mime_type === 'application/pdf';

  return (
    <div className="workbench">
      {/* Left pane: file list with v1/v2 history & actions */}
      <div className="workbench-list">
        {documents.map((doc) => (
          <div
            key={doc.id}
            className={`workbench-item ${selectedDoc?.id === doc.id ? 'selected' : ''}`}
            onClick={() => setSelectedId(doc.id)}
          >
            <div className="row-between" style={{ gap: 6 }}>
              <strong style={{ fontSize: 13 }}>{doc.checklist_label || doc.doc_type}</strong>
              <span className="badge badge-neutral mono">v{doc.version}</span>
            </div>
            <div className="text-xs text-muted" style={{ marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {doc.original_name}
            </div>
            <div className="row-between" style={{ marginTop: 8 }}>
              <DocStatusBadge status={doc.status} />
              {!doc.is_latest && <span className="text-xs text-muted">Superseded</span>}
            </div>
            {doc.reviewer_note && (
              <div className="text-xs" style={{ marginTop: 6, color: doc.status === 'flagged' ? 'var(--status-warn)' : 'var(--text-secondary)' }}>
                Note: {doc.reviewer_note}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Right pane: viewer toolbar + zoom/rotate stage + review bar */}
      <div className="workbench-viewer">
        <div className="workbench-toolbar">
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))} title="Zoom out">
              <ZoomOut size={14} />
            </button>
            <span className="mono text-xs" style={{ minWidth: 42, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))} title="Zoom in">
              <ZoomIn size={14} />
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRotate((r) => (r + 90) % 360)} title="Rotate 90°">
              <RotateCw size={14} />
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setZoom(1); setRotate(0); }} title="Reset view">
              <RotateCcw size={14} />
            </button>
          </div>
          {selectedDoc && (
            <div className="text-xs text-muted mono">
              {Math.round((selectedDoc.size_bytes || 0) / 1024)} KB · {formatDateTime(selectedDoc.uploaded_at)}
            </div>
          )}
        </div>

        <div className="workbench-stage">
          {loadingPreview ? (
            <div className="skeleton" style={{ width: '80%', height: 280 }} />
          ) : !previewUrl ? (
            <div className="text-secondary text-sm">Preview unavailable for this file.</div>
          ) : isPdf ? (
            <iframe
              src={previewUrl}
              title={selectedDoc.original_name}
              style={{
                width: `${Math.round(100 * zoom)}%`,
                height: 400,
                border: 'none',
                borderRadius: 6,
                transform: `rotate(${rotate}deg)`,
                transition: 'transform 0.2s ease',
              }}
            />
          ) : (
            <img
              src={previewUrl}
              alt={selectedDoc.original_name}
              style={{
                maxWidth: '100%',
                maxHeight: 420,
                borderRadius: 6,
                transform: `scale(${zoom}) rotate(${rotate}deg)`,
                transition: 'transform 0.2s ease',
                boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
              }}
            />
          )}
        </div>

        {canReview && selectedDoc && selectedDoc.is_latest === 1 && (
          <div style={{ padding: 14, borderTop: '1px solid var(--border-hairline)', background: 'var(--glass-2)' }} className="stack-sm">
            <div className="field">
              <label htmlFor="doc-review-note">Reviewer note (required when flagging)</label>
              <input
                id="doc-review-note"
                className="input"
                placeholder="e.g., Clear scan, or explain why a v2 re-upload is needed..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busy}
                onClick={() => onReview(selectedDoc.id, 'flagged', note)}
              >
                <Flag size={14} /> Flag for v2 Re-upload
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => onReview(selectedDoc.id, 'approved', note || 'Document verified.')}
              >
                <CheckCircle2 size={14} /> Approve Document
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
