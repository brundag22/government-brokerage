import React, { useEffect, useState, useCallback } from 'react';
import { ServerCrash, RefreshCw } from 'lucide-react';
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
import {
  FirstAdminSetup,
  LoginView,
  RegisterView,
  ForgotPasswordView,
  ResetPasswordView,
  VerifyEmailView,
} from './components/AuthViews.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { ServiceDetailPage } from './pages/ServiceDetailPage.jsx';
import { CitizenPortal } from './pages/CitizenPortal.jsx';
import { AgentPortal } from './pages/AgentPortal.jsx';
import { AdminPortal } from './pages/AdminPortal.jsx';
import { InfoPage, NotFoundPage } from './pages/InfoPage.jsx';

const THEME_KEY = 'govbridge_theme';
const VALID_VIEWS = new Set([
  'landing',
  'login',
  'register',
  'forgot-password',
  'reset-password',
  'verify-email',
  'verify',
  'service',
  'portal',
  'info',
  'not-found',
]);

function parseHashRoute() {
  const full = (window.location.hash || '').replace(/^#\/?/, '');
  const [pathPart, queryPart] = full.split('?');
  const params = new URLSearchParams(queryPart || '');
  const segs = (pathPart || '').split('/').filter(Boolean);

  if (segs[0] === 'services' && segs[1]) {
    return { view: 'service', serviceKey: decodeURIComponent(segs[1]), token: '' };
  }
  const candidate = (segs[0] || '').toLowerCase();
  if (!candidate) return { view: 'landing', serviceKey: '', infoPage: '', token: params.get('token') || '' };
  if (candidate === 'info') return { view: 'info', serviceKey: '', infoPage: (segs[1] || 'about').toLowerCase(), token: params.get('token') || '' };
  if (!VALID_VIEWS.has(candidate)) return { view: 'not-found', serviceKey: '', infoPage: '', token: '' };
  return { view: candidate, serviceKey: '', infoPage: '', token: params.get('token') || '' };
}

function buildHash(view, { serviceKey = '', token = '', infoPage = '' } = {}) {
  if (view === 'service' && serviceKey) return `#/services/${encodeURIComponent(serviceKey)}`;
  if (view === 'info') return `#/info/${encodeURIComponent(infoPage || 'about')}`;
  if (view === 'landing') return '#/';
  if (token) return `#/${view}?token=${encodeURIComponent(token)}`;
  return `#/${view}`;
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) || 'light'; } catch { return 'light'; }
  });
  const demoMode = isDemoMode();
  const [serverError, setServerError] = useState('');
  const [user, setUser] = useState(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [route, setRoute] = useState(() => parseHashRoute());
  const [pendingApplyService, setPendingApplyService] = useState(null);
  const [booting, setBooting] = useState(true);
  const [toasts, setToasts] = useState([]);

  const navigate = useCallback((nextView, opts = {}) => {
    const safeView = VALID_VIEWS.has(nextView) ? nextView : 'landing';
    const nextRoute = {
      view: safeView,
      serviceKey: opts.serviceKey || '',
      infoPage: opts.page || '',
      token: opts.token || '',
    };
    setRoute(nextRoute);
    const targetHash = buildHash(safeView, nextRoute);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => setRoute(parseHashRoute());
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

  useEffect(() => {
    const labels = { landing: 'Home', login: 'Sign in', register: 'Create account', 'forgot-password': 'Forgot password', 'reset-password': 'Reset password', 'verify-email': 'Verify email', verify: 'Verify reference', info: route.infoPage || 'Information', 'not-found': 'Page not found' };
    document.title = `${labels[route.view] || 'Service portal'} | GovBridge`;
  }, [route.view, route.infoPage]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const bootstrap = useCallback(async () => {
    setBooting(true);
    setServerError('');
    try {
      const health = await probeBackendHealth();
      if (!health.ok) {
        setServerError(health.error || 'Cannot reach the GovBridge server.');
        setBooting(false);
        return;
      }

      const setup = await apiRequest('/api/setup/status');
      if (setup.needsSetup && !demoMode) {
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
          const cur = parseHashRoute().view;
          if (!['verify', 'service', 'verify-email', 'reset-password'].includes(cur)) {
            navigate('portal');
          }
        } catch (err) {
          if (err?.isNetworkError) {
            setServerError(err.message);
            setBooting(false);
            return;
          }
          setToken('');
          setUser(null);
          if (parseHashRoute().view === 'portal') navigate('landing');
        }
      } else if (parseHashRoute().view === 'portal') {
        navigate('login');
      }
    } catch (err) {
      setServerError(err.message || 'Cannot reach the GovBridge server. Please retry.');
    } finally {
      setBooting(false);
    }
  }, [demoMode, navigate]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const handleAuthSuccess = (token, userObj) => {
    setToken(token);
    setUser(userObj);
    setNeedsSetup(false);
    navigate('portal');
  };

  const handleLogout = () => {
    setToken('');
    setUser(null);
    setPendingApplyService(null);
    navigate('landing');
    addToast('Signed out.', 'info');
  };

  const handleDemoLogin = async (role) => {
    if (!demoMode) return;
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
    if (!demoMode) return;
    resetDemoData();
    setToken('');
    setUser(null);
    navigate('landing');
    addToast('Demo Karnataka dataset reset to initial state.', 'ok');
  };

  const refreshUser = async () => {
    try {
      const me = await apiRequest('/api/auth/me');
      setUser(me.user);
    } catch { /* ignore */ }
  };

  const handleOpenService = (svcOrCode) => {
    const key = typeof svcOrCode === 'string' ? svcOrCode : (svcOrCode?.code || String(svcOrCode?.id || ''));
    if (key) navigate('service', { serviceKey: key });
  };

  const handleStartApply = (svc) => {
    if (!user) {
      setPendingApplyService(svc);
      navigate('login');
      return;
    }
    setPendingApplyService(svc);
    navigate('portal');
  };

  return (
    <>
      <Navbar
        user={user}
        theme={theme}
        demoMode={demoMode}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
        onNavigate={navigate}
        onDemoLogin={handleDemoLogin}
        onResetDemo={handleResetDemo}
      />

      <main className="page-shell">
        {booting ? (
          <div className="container stack">
            <div className="skeleton" style={{ height: 180, width: '100%' }} />
            <div className="skeleton" style={{ height: 120, width: '100%' }} />
          </div>
        ) : serverError && !demoMode ? (
          <div className="container" style={{ maxWidth: 560, margin: '40px auto' }}>
            <div className="glass-elevated stack" style={{ padding: 28, textAlign: 'center', alignItems: 'center' }} role="alert">
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 12,
                  background: 'var(--status-danger-soft)',
                  color: 'var(--status-danger)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ServerCrash size={24} />
              </div>
              <h1 style={{ fontSize: 22 }}>Server Unavailable</h1>
              <p className="text-sm text-secondary" style={{ maxWidth: 440 }}>{serverError}</p>
              <p className="text-xs text-muted" style={{ maxWidth: 440 }}>
                GovBridge is running in <strong>Live Mode</strong> and will not switch to sample demo data automatically.
              </p>
              <button type="button" className="btn btn-primary" onClick={bootstrap}>
                <RefreshCw size={15} /> Retry Connection
              </button>
            </div>
          </div>
        ) : needsSetup && !user ? (
          <div className="container">
            <FirstAdminSetup onSuccess={handleAuthSuccess} onToast={addToast} />
          </div>
        ) : route.view === 'service' ? (
          <ServiceDetailPage
            serviceKey={route.serviceKey}
            user={user}
            onBack={() => navigate(user ? 'portal' : 'landing')}
            onStartApply={handleStartApply}
          />
        ) : route.view === 'info' ? (
          <InfoPage page={route.infoPage} user={user} onNavigate={navigate} onToast={addToast} />
        ) : route.view === 'not-found' ? (
          <NotFoundPage onNavigate={navigate} />
        ) : route.view === 'verify-email' ? (
          <div className="container">
            <VerifyEmailView
              initialToken={route.token}
              onDone={() => { refreshUser(); navigate(user ? 'portal' : 'login'); }}
              onToast={addToast}
            />
          </div>
        ) : route.view === 'forgot-password' ? (
          <div className="container">
            <ForgotPasswordView
              onSwitchLogin={() => navigate('login')}
              onGoReset={(tok) => navigate('reset-password', { token: tok })}
              onToast={addToast}
            />
          </div>
        ) : route.view === 'reset-password' ? (
          <div className="container">
            <ResetPasswordView
              initialToken={route.token}
              onSwitchLogin={() => navigate('login')}
              onToast={addToast}
            />
          </div>
        ) : route.view === 'verify' ? (
          <LandingPage demoMode={demoMode} onNavigate={navigate} onOpenService={handleOpenService} onDemoLogin={handleDemoLogin} verifyOnly />
        ) : !user && route.view === 'login' ? (
          <div className="container">
            <LoginView
              demoMode={demoMode}
              onSuccess={handleAuthSuccess}
              onSwitchRegister={() => navigate('register')}
              onForgotPassword={() => navigate('forgot-password')}
              onVerifyReference={() => navigate('verify')}
              onDemoLogin={handleDemoLogin}
              onToast={addToast}
            />
          </div>
        ) : !user && route.view === 'register' ? (
          <div className="container">
            <RegisterView onGoVerify={(token) => navigate('verify-email', { token })} onSwitchLogin={() => navigate('login')} onToast={addToast} />
          </div>
        ) : !user ? (
          <LandingPage demoMode={demoMode} onNavigate={navigate} onOpenService={handleOpenService} onDemoLogin={handleDemoLogin} />
        ) : user.role === 'citizen' ? (
          <CitizenPortal
            user={user}
            initialApplyService={pendingApplyService}
            onConsumeInitialApply={() => setPendingApplyService(null)}
            onOpenService={handleOpenService}
            onToast={addToast}
          />
        ) : user.role === 'agent' ? (
          <AgentPortal user={user} onUserRefresh={refreshUser} onToast={addToast} />
        ) : (
          <AdminPortal theme={theme} demoMode={demoMode} onToast={addToast} />
        )}
      </main>

      <Footer onNavigate={navigate} />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
