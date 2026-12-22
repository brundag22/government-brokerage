import React from 'react';
import { ShieldAlert } from 'lucide-react';

export function Footer() {
  return (
    <footer className="footer no-print">
      <div className="container footer-inner">
        <div className="row" style={{ gap: 8 }}>
          <ShieldAlert size={14} />
          <span>
            GovBridge uses <strong>simulated escrow</strong> for demonstration purposes and is an independent civic facilitation platform <strong>not affiliated with or endorsed by any government agency</strong>.
          </span>
        </div>
        <span className="mono text-xs">
          Open Source · Node.js + SQLite + React
        </span>
      </div>
    </footer>
  );
}
