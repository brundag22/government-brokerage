import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export function ToastStack({ toasts, onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.type || 'info'}`}>
          {t.type === 'ok' && <CheckCircle2 size={16} color="var(--status-ok)" />}
          {t.type === 'error' && <AlertCircle size={16} color="var(--status-danger)" />}
          {(!t.type || t.type === 'info') && <Info size={16} color="var(--status-info)" />}
          <span style={{ flex: 1 }}>{t.message}</span>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => onDismiss(t.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
