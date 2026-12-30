import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useI18n } from '../lib/i18n.jsx';

const footerLinks = [
  ['about', 'About'], ['how', 'How it works'], ['fees', 'Fees'], ['faq', 'FAQ'],
  ['contact', 'Contact'], ['grievance', 'Grievance'], ['privacy', 'Privacy'], ['terms', 'Terms'], ['refund', 'Refund policy'],
];

export function Footer({ onNavigate }) {
  const { t } = useI18n();
  return (
    <footer className="footer no-print">
      <div className="container footer-inner">
        <div className="footer-disclaimer"><ShieldAlert size={15} aria-hidden="true" />
          <span>GovBridge is an independent pilot, not a government website and not affiliated with or endorsed by any government agency. Payments and escrow are test/simulated only. Confirm official requirements and fees directly with the relevant government department.</span>
        </div>
        <nav className="footer-links" aria-label="Footer navigation">
          {footerLinks.map(([page, label]) => <a key={page} href={`#/info/${page}`} onClick={(event) => { if (onNavigate) { event.preventDefault(); onNavigate('info', { page }); } }}>{label}{['privacy', 'terms', 'refund'].includes(page) ? ' (Draft)' : ''}</a>)}
        </nav>
        <span className="text-xs">{t('brandSub')} · Pilot prototype</span>
      </div>
    </footer>
  );
}
