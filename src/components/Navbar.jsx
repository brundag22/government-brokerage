import React, { useState } from 'react';
import { ShieldCheck, Sun, Moon, LogOut, Menu, X, RotateCcw } from 'lucide-react';
import { NotificationBell } from './NotificationBell.jsx';

export function Navbar({ user, theme, demoMode = false, onToggleTheme, onLogout, onNavigate, onDemoLogin, onResetDemo }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="navbar">
      {demoMode && (
        <div className="demo-ribbon">
          <div className="container demo-ribbon-inner">
            <span className="text-xs">
              <strong>Static Demo Mode</strong> · Karnataka sample records stored locally in your browser.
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
            <span className="brand-sub">Civic Certificate Facilitation</span>
          </div>
        </div>

        <nav className="nav-links">
          {!user && (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('landing')}>
                Overview & Verify
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('login')}>
                Sign In
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate('register')}>
                Create Account
              </button>
            </>
          )}
          {user && (
            <>
              <span className="badge badge-teal" style={{ textTransform: 'capitalize' }}>
                {user.role}
              </span>
              <span className="text-sm text-secondary" style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.name}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('verify')}>
                Verify Ref ID
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout}>
                <LogOut size={14} /> Sign Out
              </button>
            </>
          )}
        </nav>

        <div className="nav-actions">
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
              <button type="button" className="btn btn-secondary" onClick={() => { onNavigate('landing'); setMobileOpen(false); }}>Overview & Verify</button>
              <button type="button" className="btn btn-secondary" onClick={() => { onNavigate('login'); setMobileOpen(false); }}>Sign In</button>
              <button type="button" className="btn btn-primary" onClick={() => { onNavigate('register'); setMobileOpen(false); }}>Create Account</button>
            </>
          ) : (
            <>
              <div className="row-between">
                <span className="text-sm">{user.name}</span>
                <span className="badge badge-teal" style={{ textTransform: 'capitalize' }}>{user.role}</span>
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => { onNavigate('verify'); setMobileOpen(false); }}>Verify Ref ID</button>
              <button type="button" className="btn btn-danger" onClick={() => { onLogout(); setMobileOpen(false); }}>Sign Out</button>
            </>
          )}
        </div>
      )}
    </header>
  );
}
