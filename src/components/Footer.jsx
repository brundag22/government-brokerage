import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useI18n } from '../lib/i18n.jsx';

export function Footer() {
  const { t } = useI18n();
  return (
    <footer className="footer no-print">
      <div className="container footer-inner">
        <div className="row" style={{ gap: 8 }}>
          <ShieldAlert size={14} />
          <span>
            GovBridge uses <strong>{t('testMoneyLabel')}</strong> via Razorpay Test Mode and is an independent pilot platform <strong>not affiliated with or endorsed by any government agency</strong>.
          </span>
        </div>
        <span className="mono text-xs">
          Pilot Prototype · Node.js + SQLite + React
        </span>
      </div>
    </footer>
  );
}
