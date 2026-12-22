import React, { useEffect, useState, useCallback } from 'react';
import {
  apiRequest,
  getToken,
  setToken,
  probeBackendHealth,
  isDemoMode,
  resetDemoData,
} from './lib/api.js';
import { Navbar } from './components/Navbar.jsx';
import { Footer } from './components/Footer.jsx';
import { ToastStack } from './components/Toast.jsx';
import { FirstAdminSetup, LoginView, RegisterView } from './components/AuthViews.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { CitizenPortal } from './pages/CitizenPortal.jsx';
import { AgentPortal } from './pages/AgentPortal.jsx';
import { AdminPortal } from './pages/AdminPortal.jsx';

const THEME_KEY = 'govbridge_theme';
const VALID_VIEWS = new Set(['landing', 'login', 'register', 'verify', 'portal']);

function parseHashView() {
  const raw = (window.location.hash || '').replace(/^#\/?/, '').split('?')[0].toLowerCase();
  if (!raw) return 'landing';
  return VALID_VIEWS.has(raw) ? raw : 'landing';
}

function setHashView(nextView) {
  const target = nextView === 'landing' ? '#/' : `#/${nextView}`;
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) || 'dark'; } catch { return 'dark'; }
  });
  const [demoMode, setDemoMode] = useState(false);
  const [user, setUser] = useState(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [view, setViewState] = useState(() => parseHashView());
  const [booting, setBooting] = useState(true);
  const [toasts, setToasts] = useState([]);

  const setView = useCallback((nextView) => {
    const safeView = VALID_VIEWS.has(nextView) ? nextView : 'landing';
    setViewState(safeView);
    setHashView(safeView);
  }, []);

  useEffect(() => {
    const onHashChange = () => setViewState(parseHashView());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const addToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const bootstrap = useCallback(async () => {
    setBooting(true);
    try {
      const live = await probeBackendHealth();
      setDemoMode(!live);

      const setup = await apiRequest('/api/setup/status');
      if (setup.needsSetup && live) {
        setNeedsSetup(true);
        setBooting(false);
        return;
      }
      setNeedsSetup(false);

      const token = getToken();
      if (token) {
        try {
          const me = await apiRequest('/api/auth/me');
          setUser(me.user);
          if (parseHashView() !== 'verify') setView('portal');
        } catch {
          setToken('');
          setUser(null);
          if (parseHashView() === 'portal') setView('landing');
        }
      } else if (parseHashView() === 'portal') {
        setView('login');
      }
    } catch (err) {
      setDemoMode(isDemoMode());
      addToast(err.message || 'Could not initialize GovBridge.', 'error');
    } finally {
      setBooting(false);
    }
  }, [addToast, setView]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const handleAuthSuccess = (token, userObj) => {
    setToken(token);
    setUser(userObj);
    setNeedsSetup(false);
    setView('portal');
  };

  const handleLogout = () => {
    setToken('');
    setUser(null);
    setView('landing');
    addToast('Signed out.', 'info');
  };

  const handleDemoLogin = async (role) => {
    try {
      const email = `${role}@govbridge.demo`;
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password: 'demo' },
      });
      handleAuthSuccess(data.token, data.user);
      addToast(`Switched to ${role} demo account.`, 'ok');
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const handleResetDemo = () => {
    resetDemoData();
    setToken('');
    setUser(null);
    setView('landing');
    addToast('Demo Karnataka dataset reset to initial state.', 'ok');
  };

  const refreshUser = async () => {
    try {
      const me = await apiRequest('/api/auth/me');
      setUser(me.user);
    } catch { /* ignore */ }
  };

  return (
    <>
      <Navbar
        user={user}
        theme={theme}
        demoMode={demoMode}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
        onNavigate={setView}
        onDemoLogin={handleDemoLogin}
        onResetDemo={handleResetDemo}
      />

      <main className="page-shell">
        {booting ? (
          <div className="container stack">
            <div className="skeleton" style={{ height: 180, width: '100%' }} />
            <div className="skeleton" style={{ height: 120, width: '100%' }} />
          </div>
        ) : needsSetup && !user ? (
          <div className="container">
            <FirstAdminSetup onSuccess={handleAuthSuccess} onToast={addToast} />
          </div>
        ) : view === 'verify' ? (
          <LandingPage demoMode={demoMode} onNavigate={setView} onDemoLogin={handleDemoLogin} verifyOnly />
        ) : !user && view === 'login' ? (
          <div className="container">
            <LoginView demoMode={demoMode} onSuccess={handleAuthSuccess} onSwitchRegister={() => setView('register')} onDemoLogin={handleDemoLogin} onToast={addToast} />
          </div>
        ) : !user && view === 'register' ? (
          <div className="container">
            <RegisterView onSuccess={handleAuthSuccess} onSwitchLogin={() => setView('login')} onToast={addToast} />
          </div>
        ) : !user ? (
          <LandingPage demoMode={demoMode} onNavigate={setView} onDemoLogin={handleDemoLogin} />
        ) : user.role === 'citizen' ? (
          <CitizenPortal user={user} onToast={addToast} />
        ) : user.role === 'agent' ? (
          <AgentPortal user={user} onUserRefresh={refreshUser} onToast={addToast} />
        ) : (
          <AdminPortal theme={theme} demoMode={demoMode} onToast={addToast} />
        )}
      </main>

      <Footer />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
