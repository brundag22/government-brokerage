import React, { useState } from 'react';
import { ShieldCheck, Sun, Moon, LogOut, Menu, X, RotateCcw, Languages } from 'lucide-react';
import { NotificationBell } from './NotificationBell.jsx';
import { useI18n } from '../lib/i18n.jsx';

const publicLinks = [
  ['about', 'About'], ['how', 'How it works'], ['fees', 'Fees'], ['faq', 'FAQ'],
];

export function Navbar({ user, theme, demoMode = false, onToggleTheme, onLogout, onNavigate, onDemoLogin, onResetDemo }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { t, toggleLang } = useI18n();
  const goInfo = (page) => { onNavigate('info', { page }); setMobileOpen(false); };

  return (
    <header className="navbar">
      <div className="non-government-banner" role="note">
        <div className="container"><strong>Independent service — not a government website.</strong> Verify fees, requirements and submissions with official portals.</div>
      </div>
      {demoMode && <div className="demo-ribbon"><div className="container demo-ribbon-inner">
        <span className="text-xs"><strong>Demo mode</strong> · Sample records stay in this browser.</span>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('citizen')}>Citizen Demo</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('agent')}>Agent Demo</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('admin')}>Admin Demo</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onResetDemo} title="Reset demo records"><RotateCcw size={13} /> Reset</button>
        </div>
      </div></div>}
      <div className="container navbar-inner">
        <button type="button" className="brand brand-button" onClick={() => onNavigate(user ? 'portal' : 'landing')} aria-label="GovBridge home">
          <span className="brand-mark"><ShieldCheck size={19} aria-hidden="true" /></span>
          <span><span className="brand-name">GovBridge</span><span className="brand-sub">{t('brandSub')}</span></span>
        </button>
        <nav className="nav-links" aria-label="Main navigation">
          {!user && <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('landing')}>{t('overviewVerify')}</button>
            {publicLinks.slice(0, 3).map(([page, label]) => <button type="button" className="btn btn-ghost btn-sm" key={page} onClick={() => goInfo(page)}>{label}</button>)}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('login')}>{t('signIn')}</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate('register')}>{t('createAccount')}</button>
          </>}
          {user && <>
            <span className="badge badge-teal" style={{ textTransform: 'capitalize' }}>{user.role}</span>
            <span className="text-sm text-secondary user-name" title={user.name}>{user.name}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('verify')}>{t('verifyRef')}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout}><LogOut size={14} /> {t('signOut')}</button>
          </>}
        </nav>
        <div className="nav-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={toggleLang} aria-label="Switch language between English and Kannada" title="Switch English / ಕನ್ನಡ"><Languages size={14} /> {t('langToggle')}</button>
          {user && <NotificationBell user={user} />}
          <button type="button" className="btn btn-secondary btn-icon" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
          <button type="button" className="btn btn-secondary btn-icon mobile-menu-btn" onClick={() => setMobileOpen((v) => !v)} aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={mobileOpen} aria-controls="mobile-navigation">{mobileOpen ? <X size={16} /> : <Menu size={16} />}</button>
        </div>
      </div>
      {mobileOpen && <nav id="mobile-navigation" className="mobile-navigation" aria-label="Mobile navigation">
        {!user ? <>
          <button type="button" className="btn btn-secondary" onClick={() => { onNavigate('landing'); setMobileOpen(false); }}>{t('overviewVerify')}</button>
          {publicLinks.map(([page, label]) => <button type="button" className="btn btn-secondary" key={page} onClick={() => goInfo(page)}>{label}</button>)}
          <button type="button" className="btn btn-secondary" onClick={() => goInfo('contact')}>Contact</button>
          <button type="button" className="btn btn-secondary" onClick={() => goInfo('grievance')}>Grievance</button>
          <button type="button" className="btn btn-secondary" onClick={() => goInfo('privacy')}>Privacy</button>
          <button type="button" className="btn btn-secondary" onClick={() => onNavigate('login')}>{t('signIn')}</button>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('register')}>{t('createAccount')}</button>
        </> : <>
          <div className="row-between"><span className="text-sm">{user.name}</span><span className="badge badge-teal" style={{ textTransform: 'capitalize' }}>{user.role}</span></div>
          <button type="button" className="btn btn-secondary" onClick={() => { onNavigate('verify'); setMobileOpen(false); }}>{t('verifyRef')}</button>
          <button type="button" className="btn btn-secondary" onClick={() => goInfo('privacy')}>Privacy & data request</button>
          <button type="button" className="btn btn-danger" onClick={() => { onLogout(); setMobileOpen(false); }}>{t('signOut')}</button>
        </>}
      </nav>}
    </header>
  );
}
