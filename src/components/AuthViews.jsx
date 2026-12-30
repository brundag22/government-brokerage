import React, { useEffect, useState } from 'react';
import { ShieldCheck, Lock, UserPlus, MailCheck, KeyRound, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { KARNATAKA_DISTRICTS } from '../lib/format.js';
import { useI18n } from '../lib/i18n.jsx';

function AuthFrame({ children }) {
  return <div className="auth-frame">
    <aside className="auth-aside">
      <div className="auth-brand"><span className="brand-mark"><ShieldCheck size={20} /></span><span><strong>GovBridge</strong><small>Independent civic-service pilot</small></span></div>
      <div className="auth-intro"><span className="badge badge-teal">Clear steps. Visible progress.</span><h2>Support for navigating civic services.</h2><p>Optional independent facilitation with transparent workflow information. Official applications remain with the government department.</p></div>
      <ul className="auth-trust-list">
        <li><CheckCircle2 size={18} /><span><strong>Fee caps shown</strong><small>Sample figures are labelled and must be verified.</small></span></li>
        <li><CheckCircle2 size={18} /><span><strong>Agents reviewed</strong><small>Facilitator access is subject to platform KYC review.</small></span></li>
        <li><CheckCircle2 size={18} /><span><strong>Request tracking</strong><small>Track GovBridge activity, not official government filing.</small></span></li>
      </ul>
      <p className="auth-disclaimer">GovBridge is not a government website and is not affiliated with or endorsed by any government agency. Payments and escrow are test/simulated only.</p>
    </aside>
    <section className="auth-main">{children}</section>
  </div>;
}

function AuthCard({ children, className = '' }) {
  return <div className={`auth-card glass-elevated ${className}`}>{children}</div>;
}
function InlineError({ children }) { return children ? <div className="inline-error" role="alert">{children}</div> : null; }
function Consent({ checked, onChange, id = 'privacy-consent' }) {
  return <label className="consent-check"><input id={id} type="checkbox" required checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>I have read the <a href="#/info/privacy">privacy notice</a> and consent to processing the account details I provide.</span></label>;
}

export function FirstAdminSetup({ onSuccess, onToast }) {
  const [form, setForm] = useState({ name: '', email: '', password: '', phone: '', district: 'Bengaluru Urban', loadCatalogPreset: true });
  const [setupToken, setSetupToken] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const handleSubmit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const data = await apiRequest('/api/setup/admin', { method: 'POST', body: { ...form, privacy_consent: consent }, headers: { 'X-Setup-Token': setupToken } });
      onToast('Initial administrator account created.', 'ok'); onSuccess(data.token, data.user);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <AuthFrame><AuthCard className="setup-card">
    <div className="row" style={{ marginBottom: 14 }}><div className="brand-mark"><ShieldCheck size={19} /></div><div><h1>First-admin setup</h1><p className="text-sm text-secondary">Initialize this live GovBridge instance.</p></div></div>
    <form className="stack" onSubmit={handleSubmit}>
      <div className="field"><label htmlFor="setup-token">One-time setup token</label><input id="setup-token" type="password" className="input" autoComplete="off" required minLength={32} value={setupToken} onChange={(e) => setSetupToken(e.target.value)} aria-describedby="setup-token-help" /><span id="setup-token-help" className="text-xs text-muted">Enter the secret configured in the deployment environment. Keep it private.</span></div>
      <div className="field"><label htmlFor="setup-name">Administrator full name</label><input id="setup-name" className="input" required minLength={2} value={form.name} onChange={(e) => update('name', e.target.value)} /></div>
      <div className="field"><label htmlFor="setup-email">Email</label><input id="setup-email" type="email" autoComplete="email" className="input" required value={form.email} onChange={(e) => update('email', e.target.value)} /></div>
      <div className="form-grid"><div className="field"><label htmlFor="setup-pass">Password (min 8 characters)</label><input id="setup-pass" type="password" autoComplete="new-password" minLength={8} className="input" required value={form.password} onChange={(e) => update('password', e.target.value)} /></div><div className="field"><label htmlFor="setup-district">District</label><select id="setup-district" className="select" value={form.district} onChange={(e) => update('district', e.target.value)}>{KARNATAKA_DISTRICTS.map((district) => <option key={district}>{district}</option>)}</select></div></div>
      <label className="row consent-small"><input type="checkbox" checked={form.loadCatalogPreset} onChange={(e) => update('loadCatalogPreset', e.target.checked)} /> Load starter sample service definitions (unverified)</label>
      <Consent checked={consent} onChange={setConsent} id="setup-consent" />
      <InlineError>{error}</InlineError>
      <button type="submit" className="btn btn-primary" disabled={busy || !consent}><Lock size={15} /> {busy ? 'Initializing…' : 'Create administrator'}</button>
    </form>
  </AuthCard></AuthFrame>;
}

export function LoginView({ demoMode = false, onSuccess, onSwitchRegister, onForgotPassword, onVerifyReference, onDemoLogin }) {
  const { t } = useI18n();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [showPassword, setShowPassword] = useState(false); const [capsLock, setCapsLock] = useState(false); const [error, setError] = useState('');
  const handleSubmit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const data = await apiRequest('/api/auth/login', { method: 'POST', body: { email, password } }); onSuccess(data.token, data.user); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const detectCaps = (e) => setCapsLock(e.getModifierState('CapsLock'));
  return <AuthFrame><AuthCard>
    <span className="auth-kicker">Secure account access</span><h1>{t('signIn')}</h1>
    <p className="text-sm text-secondary auth-card-intro">Sign in to your citizen, facilitator-agent or administrator workspace.</p>
    <form className="stack" onSubmit={handleSubmit}>
      <div className="field"><label htmlFor="login-email">Email</label><input id="login-email" type="email" autoComplete="username" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></div>
      <div className="field"><div className="row-between"><label htmlFor="login-password">Password</label>{onForgotPassword && <button type="button" className="text-link" onClick={onForgotPassword}>{t('forgotPassword')}</button>}</div>
        <div className="password-control"><input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" className="input" required value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={detectCaps} onKeyUp={detectCaps} aria-describedby={capsLock ? 'caps-lock-warning' : undefined} /><button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
        {capsLock && <span id="caps-lock-warning" className="caps-warning" role="status">Caps Lock is on.</span>}
      </div>
      <InlineError>{error}</InlineError>
      <button type="submit" className="btn btn-primary auth-submit" disabled={busy}><Lock size={15} /> {busy ? 'Signing in…' : t('signIn')}</button>
    </form>
    {onVerifyReference && <div className="verify-reference-link"><button type="button" className="text-link" onClick={onVerifyReference}>Verify a GovBridge reference ID</button></div>}
    {demoMode && <div className="demo-login"><strong>Demo accounts</strong><small>Password: <code>demo</code></small><div className="row" style={{ flexWrap: 'wrap' }}><button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('citizen')}>Citizen</button><button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('agent')}>Agent</button><button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('admin')}>Admin</button></div></div>}
    <div className="auth-switch">New to GovBridge? <button type="button" className="text-link" onClick={onSwitchRegister}>{t('createAccount')}</button></div>
  </AuthCard></AuthFrame>;
}

export function RegisterView({ onSwitchLogin, onGoVerify, onToast }) {
  const { t } = useI18n();
  const [form, setForm] = useState({ role: 'citizen', name: '', email: '', password: '', phone: '', district: 'Bengaluru Urban', license_id: '', service_areas: '', bio: '' });
  const [consent, setConsent] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [registered, setRegistered] = useState(null); const [resending, setResending] = useState(false); const [resendError, setResendError] = useState('');
  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const handleSubmit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const data = await apiRequest('/api/auth/register', { method: 'POST', body: { ...form, privacy_consent: consent } }); setRegistered(data); const delivered = data.verification_email_sent || Boolean(data.dev_verify_token); onToast(delivered ? data.message : 'Account created. Email delivery needs attention.', delivered ? 'ok' : 'error'); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const handleResend = async () => {
    setResending(true); setResendError('');
    try {
      const data = await apiRequest('/api/auth/resend-verification', { method: 'POST', body: { email: form.email } });
      if (data.dev_verify_token) setRegistered((current) => ({ ...current, dev_verify_token: data.dev_verify_token }));
      onToast(data.message, 'ok');
    } catch (err) { setResendError(err.message); }
    finally { setResending(false); }
  };
  return <AuthFrame><AuthCard className="register-card">
    {registered ? <><span className="auth-kicker">Account verification</span><h1>Check your email</h1><div className="success-message" role="status">{registered.message}</div><p className="text-sm text-secondary">A newly created account can sign in after its email address is verified. Existing accounts are not affected.</p>{form.role === 'agent' && <p className="text-sm text-secondary">Facilitator access also remains subject to platform review.</p>}<button type="button" className="btn btn-secondary" disabled={resending} onClick={handleResend}>{resending ? 'Requesting a new link…' : 'Resend verification email'}</button><InlineError>{resendError}</InlineError>{registered.dev_verify_token && <button type="button" className="btn btn-primary" onClick={() => onGoVerify(registered.dev_verify_token)}>Verify email (development only)</button>}<div className="auth-switch"><button type="button" className="text-link" onClick={onSwitchLogin}>{t('signIn')}</button></div></> : <>
    <span className="auth-kicker">Get started</span><h1>{t('createAccount')}</h1><p className="text-sm text-secondary auth-card-intro">Create an account for this independent pilot.</p>
    <div className="tabs auth-role-tabs"><button type="button" className={`tab ${form.role === 'citizen' ? 'active' : ''}`} onClick={() => update('role', 'citizen')}>Citizen</button><button type="button" className={`tab ${form.role === 'agent' ? 'active' : ''}`} onClick={() => update('role', 'agent')}>Facilitator agent</button></div>
    <form className="form-grid" onSubmit={handleSubmit}>
      <div className="field full"><label htmlFor="reg-name">Full name</label><input id="reg-name" autoComplete="name" className="input" required minLength={2} value={form.name} onChange={(e) => update('name', e.target.value)} /></div>
      <div className="field"><label htmlFor="reg-email">Email</label><input id="reg-email" type="email" autoComplete="email" className="input" required value={form.email} onChange={(e) => update('email', e.target.value)} /></div>
      <div className="field"><label htmlFor="reg-phone">Phone (optional)</label><input id="reg-phone" type="tel" autoComplete="tel" className="input" value={form.phone} onChange={(e) => update('phone', e.target.value)} /></div>
      <div className="field"><label htmlFor="reg-pass">Password (min 8 characters)</label><input id="reg-pass" type="password" autoComplete="new-password" minLength={8} className="input" required value={form.password} onChange={(e) => update('password', e.target.value)} /></div>
      <div className="field"><label htmlFor="reg-district">District</label><select id="reg-district" className="select" value={form.district} onChange={(e) => update('district', e.target.value)}>{KARNATAKA_DISTRICTS.map((district) => <option key={district}>{district}</option>)}</select></div>
      {form.role === 'agent' && <><div className="field"><label htmlFor="reg-license">Self-reported facilitator credential (unverified)</label><input id="reg-license" className="input" required value={form.license_id} onChange={(e) => update('license_id', e.target.value)} aria-describedby="reg-license-help" /><span className="text-xs text-muted" id="reg-license-help">Enter only a credential you hold. GovBridge does not issue registration or license numbers; platform review is separate.</span></div><div className="field"><label htmlFor="reg-areas">Service areas</label><input id="reg-areas" className="input" value={form.service_areas} onChange={(e) => update('service_areas', e.target.value)} /></div><div className="field full"><label htmlFor="reg-bio">Experience summary</label><textarea id="reg-bio" className="textarea" value={form.bio} onChange={(e) => update('bio', e.target.value)} /></div></>}
      <div className="full stack-sm"><p className="privacy-short-note">We use account details to operate this pilot. Documents are shared only with permitted request participants and administrators. See the <a href="#/info/privacy">privacy notice</a>.</p><Consent checked={consent} onChange={setConsent} id="register-consent"/><InlineError>{error}</InlineError><button type="submit" className="btn btn-primary auth-submit" disabled={busy || !consent}><UserPlus size={15} /> {busy ? 'Creating account…' : t('createAccount')}</button></div>
    </form>
    <div className="auth-switch">Already registered? <button type="button" className="text-link" onClick={onSwitchLogin}>{t('signIn')}</button></div>
    </>}
  </AuthCard></AuthFrame>;
}

export function ForgotPasswordView({ onSwitchLogin, onGoReset, onToast }) {
  const { t } = useI18n(); const [email, setEmail] = useState(''); const [sentMsg, setSentMsg] = useState(''); const [devToken, setDevToken] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const handleSubmit = async (e) => { e.preventDefault(); setBusy(true); setError(''); try { const data = await apiRequest('/api/auth/forgot-password', { method: 'POST', body: { email } }); setSentMsg(data.message || 'If an account exists, a reset link has been sent.'); if (data.dev_reset_token) setDevToken(data.dev_reset_token); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  return <AuthFrame><AuthCard><span className="auth-kicker">Account recovery</span><h1>{t('forgotPassword')}</h1><p className="text-sm text-secondary auth-card-intro">Enter your account email to receive a single-use reset link.</p>
    {sentMsg ? <div className="stack-sm"><div className="success-message" role="status">{sentMsg}</div>{devToken && <button type="button" className="btn btn-primary" onClick={() => onGoReset(devToken)}>Continue to reset (development only)</button>}</div> : <form className="stack" onSubmit={handleSubmit}><div className="field"><label htmlFor="fp-email">Email</label><input id="fp-email" type="email" autoComplete="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} /></div><InlineError>{error}</InlineError><button type="submit" className="btn btn-primary" disabled={busy}><KeyRound size={15} /> {busy ? 'Sending…' : 'Send reset link'}</button></form>}
    <div className="auth-switch"><button type="button" className="text-link" onClick={onSwitchLogin}>{t('signIn')}</button></div>
  </AuthCard></AuthFrame>;
}

export function ResetPasswordView({ initialToken = '', onSwitchLogin, onToast }) {
  const { t } = useI18n(); const [token, setToken] = useState(initialToken); const [password, setPassword] = useState(''); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { if (initialToken) setToken(initialToken); }, [initialToken]);
  const handleSubmit = async (e) => { e.preventDefault(); setBusy(true); setError(''); try { await apiRequest('/api/auth/reset-password', { method: 'POST', body: { token, password } }); setDone(true); onToast('Password updated. You can now sign in.', 'ok'); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  return <AuthFrame><AuthCard><span className="auth-kicker">Account recovery</span><h1>{t('resetPassword')}</h1>{done ? <div className="stack-sm"><div className="success-message" role="status">Your password has been updated.</div><button type="button" className="btn btn-primary" onClick={onSwitchLogin}>{t('signIn')}</button></div> : <form className="stack" onSubmit={handleSubmit}><div className="field"><label htmlFor="rp-token">Reset token</label><input id="rp-token" className="input mono" required value={token} onChange={(e) => setToken(e.target.value)} /></div><div className="field"><label htmlFor="rp-pass">New password (min 8 characters)</label><input id="rp-pass" type="password" autoComplete="new-password" minLength={8} className="input" required value={password} onChange={(e) => setPassword(e.target.value)} /></div><InlineError>{error}</InlineError><button type="submit" className="btn btn-primary" disabled={busy}><KeyRound size={15} /> {busy ? 'Updating…' : t('resetPassword')}</button></form>}</AuthCard></AuthFrame>;
}

export function VerifyEmailView({ initialToken = '', onDone, onToast }) {
  const { t } = useI18n(); const [token, setToken] = useState(initialToken); const [status, setStatus] = useState('idle'); const [message, setMessage] = useState('');
  const verify = async (value) => { setStatus('loading'); setMessage(''); try { await apiRequest('/api/auth/verify-email', { method: 'POST', body: { token: value } }); setStatus('ok'); setMessage('Email address verified successfully.'); onToast('Email verified.', 'ok'); } catch (err) { setStatus('error'); setMessage(err.message); } };
  useEffect(() => { if (initialToken) { setToken(initialToken); verify(initialToken); } }, [initialToken]);
  return <AuthFrame><AuthCard><span className="auth-kicker">Account verification</span><h1>{t('verifyEmail')}</h1>{status === 'ok' ? <div className="stack-sm"><div className="success-message" role="status">{message}</div><button type="button" className="btn btn-primary" onClick={onDone}>Continue to sign in</button></div> : <form className="stack" onSubmit={(e) => { e.preventDefault(); verify(token); }}><p className="text-sm text-secondary">New accounts must verify their email before signing in. Existing accounts can continue to sign in without being locked out.</p><div className="field"><label htmlFor="ve-token">Verification token</label><input id="ve-token" className="input mono" required value={token} onChange={(e) => setToken(e.target.value)} /></div><InlineError>{status === 'error' ? message : ''}</InlineError><button type="submit" className="btn btn-primary" disabled={status === 'loading'}><MailCheck size={15} /> {status === 'loading' ? 'Verifying…' : t('verifyEmail')}</button></form>}</AuthCard></AuthFrame>;
}
