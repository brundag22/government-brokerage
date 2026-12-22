import React from 'react';
import { X } from 'lucide-react';

export function Modal({ open, onClose, title, subtitle, wide = false, children }) {
  if (!open) return null;
  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div className={`glass-elevated modal-panel ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <div>
            <h3 style={{ fontSize: 17 }}>{title}</h3>
            {subtitle && <p className="text-sm text-secondary" style={{ marginTop: 3 }}>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
