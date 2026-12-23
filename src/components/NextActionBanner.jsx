import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useI18n } from '../lib/i18n.jsx';

export function NextActionBanner({
  statusLabel,
  whoActsNext,
  hint,
  ctaLabel,
  onAction,
  tone = 'info',
  disabled = false,
}) {
  const { t } = useI18n();
  const borderColor =
    tone === 'danger'
      ? 'rgba(244, 63, 94, 0.45)'
      : tone === 'warn'
        ? 'rgba(245, 158, 11, 0.45)'
        : tone === 'ok'
          ? 'rgba(16, 185, 129, 0.4)'
          : 'rgba(13, 148, 136, 0.4)';

  return (
    <div
      className="glass-card"
      style={{
        borderColor,
        padding: '14px 16px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 200, flex: '1 1 260px' }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span className="text-xs text-muted">{t('currentStatus')}:</span>
          <strong style={{ fontSize: 13 }}>{statusLabel}</strong>
          <span className="badge badge-blue">
            {t('whoActsNext')}: {whoActsNext}
          </span>
        </div>
        {hint && <p className="text-xs text-secondary">{hint}</p>}
      </div>
      {ctaLabel && onAction && (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={onAction}
          disabled={disabled}
        >
          {ctaLabel} <ArrowRight size={13} />
        </button>
      )}
    </div>
  );
}
