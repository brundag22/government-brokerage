import React, { useState } from 'react';
import { ShieldCheck, Lock, UserPlus } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { KARNATAKA_DISTRICTS } from '../lib/format.js';

export function FirstAdminSetup({ onSuccess, onToast }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    district: 'Bengaluru Urban',
    loadCatalogPreset: true,
  });
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const data = await apiRequest('/api/setup/admin', { method: 'POST', body: form });
      onToast('Initial administrator account created.', 'ok');
      onSuccess(data.token, data.user);
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 520, margin: '40px auto' }}>
      <div className="glass-elevated" style={{ padding: 28 }}>
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="brand-mark"><ShieldCheck size={19} /></div>
          <div>
            <h1 style={{ fontSize: 20 }}>First-Admin Setup</h1>
            <p className="text-sm text-secondary">Initialize your live GovBridge SQLite instance.</p>
          </div>
        </div>
        <form className="stack" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="setup-name">Administrator Full Name</label>
            <input id="setup-name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g., Kavitha Rao" />
          </div>
          <div className="field">
            <label htmlFor="setup-email">Work Email</label>
            <input id="setup-email" type="email" className="input" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="admin@example.org" />
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="setup-pass">Password (min 8 chars)</label>
              <input id="setup-pass" type="password" minLength={8} className="input" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="setup-district">District</label>
              <select id="setup-district" className="select" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })}>
                {KARNATAKA_DISTRICTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>
          <label className="row" style={{ cursor: 'pointer', fontSize: 13, color: 'var(--text-secondary)' }}>
            <input type="checkbox" checked={form.loadCatalogPreset} onChange={(e) => setForm({ ...form, loadCatalogPreset: e.target.checked })} />
            Load starter fee-capped service definitions (no mock user or request records)
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <Lock size={15} /> {busy ? 'Initializing...' : 'Create Administrator & Launch'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function LoginView({ demoMode = false, onSuccess, onSwitchRegister, onDemoLogin, onToast }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const data = await apiRequest('/api/auth/login', { method: 'POST', body: { email, password } });
      onSuccess(data.token, data.user);
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 440, margin: '40px auto' }}>
      <div className="glass-elevated" style={{ padding: 28 }}>
        <h1 style={{ fontSize: 22, marginBottom: 4 }}>Sign In to GovBridge</h1>
        <p className="text-sm text-secondary" style={{ marginBottom: 20 }}>
          Access your Citizen, Agent, or Administrator workspace.
        </p>

        <form className="stack" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="login-email">Email</label>
            <input id="login-email" type="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </div>
          <div className="field">
            <label htmlFor="login-password">Password</label>
            <input id="login-password" type="password" className="input" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <Lock size={15} /> {busy ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        {demoMode && (
          <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--border-hairline)' }} className="stack-sm">
            <div className="text-xs text-muted">Quick Demo Accounts (password: <span className="mono">demo</span>)</div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('citizen')}>Citizen</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('agent')}>Verified Agent</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDemoLogin('admin')}>Admin</button>
            </div>
          </div>
        )}

        <div className="text-sm text-secondary" style={{ marginTop: 18, textAlign: 'center' }}>
          New to GovBridge?{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onSwitchRegister}>Create Account</button>
        </div>
      </div>
    </div>
  );
}

export function RegisterView({ onSuccess, onSwitchLogin, onToast }) {
  const [form, setForm] = useState({
    role: 'citizen',
    name: '',
    email: '',
    password: '',
    phone: '',
    district: 'Bengaluru Urban',
    license_id: '',
    service_areas: '',
    bio: '',
  });
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const data = await apiRequest('/api/auth/register', { method: 'POST', body: form });
      onToast(
        form.role === 'agent'
          ? 'Agent account created. Admin KYC verification is required before claiming requests.'
          : 'Citizen account created.',
        'ok'
      );
      onSuccess(data.token, data.user);
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 520, margin: '36px auto' }}>
      <div className="glass-elevated" style={{ padding: 28 }}>
        <h1 style={{ fontSize: 22, marginBottom: 4 }}>Create Account</h1>
        <p className="text-sm text-secondary" style={{ marginBottom: 18 }}>
          Join as a Citizen submitting requests or as a Facilitator Agent undergoing KYC review.
        </p>

        <div className="tabs" style={{ marginBottom: 18 }}>
          <button type="button" className={`tab ${form.role === 'citizen' ? 'active' : ''}`} style={{ flex: 1, justifyContent: 'center' }} onClick={() => setForm({ ...form, role: 'citizen' })}>
            Citizen
          </button>
          <button type="button" className={`tab ${form.role === 'agent' ? 'active' : ''}`} style={{ flex: 1, justifyContent: 'center' }} onClick={() => setForm({ ...form, role: 'agent' })}>
            Facilitator Agent
          </button>
        </div>

        <form className="form-grid" onSubmit={handleSubmit}>
          <div className="field full">
            <label htmlFor="reg-name">Full Name</label>
            <input id="reg-name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="reg-email">Email</label>
            <input id="reg-email" type="email" className="input" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="reg-phone">Phone</label>
            <input id="reg-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98XXXXXXXX" />
          </div>
          <div className="field">
            <label htmlFor="reg-pass">Password</label>
            <input id="reg-pass" type="password" minLength={6} className="input" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="reg-district">District</label>
            <select id="reg-district" className="select" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })}>
              {KARNATAKA_DISTRICTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          {form.role === 'agent' && (
            <>
              <div className="field">
                <label htmlFor="reg-license">Facilitator / License ID</label>
                <input id="reg-license" className="input" required value={form.license_id} onChange={(e) => setForm({ ...form, license_id: e.target.value })} placeholder="KA-FAC-2026-..." />
              </div>
              <div className="field">
                <label htmlFor="reg-areas">Service Areas</label>
                <input id="reg-areas" className="input" value={form.service_areas} onChange={(e) => setForm({ ...form, service_areas: e.target.value })} placeholder="e.g., Bengaluru Urban, Rural" />
              </div>
              <div className="field full">
                <label htmlFor="reg-bio">Experience Summary</label>
                <textarea id="reg-bio" className="textarea" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="Briefly describe the departments/portals you support." />
              </div>
            </>
          )}
          <div className="full">
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
              <UserPlus size={15} /> {busy ? 'Creating account...' : 'Create Account'}
            </button>
          </div>
        </form>

        <div className="text-sm text-secondary" style={{ marginTop: 16, textAlign: 'center' }}>
          Already registered?{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onSwitchLogin}>Sign In</button>
        </div>
      </div>
    </div>
  );
}
