import React, { useState } from 'react';
import { ShieldCheck, Sun, Moon, LogOut, Menu, X, RotateCcw, Languages } from 'lucide-react';
import { NotificationBell } from './NotificationBell.jsx';
import { useI18n } from '../lib/i18n.jsx';

export function Navbar({ user, theme, demoMode = false, onToggleTheme, onLogout, onNavigate, onDemoLogin, onResetDemo }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { t, toggleLang } = useI18n();

  return (
    <header className="navbar">
      <div
        style={{
          background: 'rgba(15, 23, 42, 0.72)',
          borderBottom: '1px solid var(--border-hairline)',
          fontSize: 11,
          color: 'var(--text-secondary)',
          padding: '4px 0',
          textAlign: 'center',
        }}
      >
        <div className="container">{t('nonGovBanner')}</div>
      </div>

      {demoMode && (
        <div className="demo-ribbon">
          <div className="container demo-ribbon-inner">
            <span className="text-xs">
              <strong>Explicit Demo Mode</strong> · Sample Karnataka records stored locally in your browser.
            </span>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('citizen')}>
                Citizen Demo
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('agent')}>
                Agent Demo
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('admin')}>
                Admin Demo
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onResetDemo} title="Reset demo records">
                <RotateCcw size={13} /> Reset
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="container navbar-inner">
        <div className="brand" onClick={() => onNavigate(user ? 'portal' : 'landing')}>
          <div className="brand-mark">
            <ShieldCheck size={19} />
          </div>
          <div>
            <span className="brand-name">GovBridge</span>
            <span className="brand-sub">{t('brandSub')}</span>
          </div>
        </div>

        <nav className="nav-links">
          {!user && (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('landing')}>
                {t('overviewVerify')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('login')}>
                {t('signIn')}
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate('register')}>
                {t('createAccount')}
              </button>
            </>
          )}
          {user && (
            <>
              <span className="badge badge-teal" style={{ textTransform: 'capitalize' }}>
                {user.role}
              </span>
              <span className="text-sm text-secondary" style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.name}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('verify')}>
                {t('verifyRef')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout}>
                <LogOut size={14} /> {t('signOut')}
              </button>
            </>
          )}
        </nav>

        <div className="nav-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={toggleLang}
            aria-label="Switch language between English and Kannada"
            title="Switch English / ಕನ್ನಡ"
          >
            <Languages size={14} /> {t('langToggle')}
          </button>
          {user && <NotificationBell user={user} />}
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onToggleTheme}
            aria-label="Toggle light or dark theme"
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-icon mobile-menu-btn"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div style={{ borderTop: '1px solid var(--border-hairline)', padding: '12px 20px' }} className="stack-sm">
          {!user ? (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => { onNavigate('landing'); setMobileOpen(false); }}>{t('overviewVerify')}</button>
              <button type="button" className="btn btn-secondary" onClick={() => { onNavigate('login'); setMobileOpen(false); }}>{t('signIn')}</button>
              <button type="button" className="btn btn-primary" onClick={() => { onNavigate('register'); setMobileOpen(false); }}>{t('createAccount')}</button>
            </>
          ) : (
            <>
              <div className="row-between">
                <span className="text-sm">{user.name}</span>
                <span className="badge badge-teal" style={{ textTransform: 'capitalize' }}>{user.role}</span>
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => { onNavigate('verify'); setMobileOpen(false); }}>{t('verifyRef')}</button>
              <button type="button" className="btn btn-danger" onClick={() => { onLogout(); setMobileOpen(false); }}>{t('signOut')}</button>
            </>
          )}
        </div>
      )}
    </header>
  );
}
