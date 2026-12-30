import React, { useEffect, useState } from 'react';
import { Search, ShieldCheck, FileCheck2, Scale, Clock, ArrowRight } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { formatDate, formatINR } from '../lib/format.js';
import { StageBadge, EscrowBadge } from '../components/StatusBadge.jsx';
import { StageTracker } from '../components/StageTracker.jsx';
import { useI18n } from '../lib/i18n.jsx';

export function LandingPage({ demoMode = false, onNavigate, onOpenService, onDemoLogin, verifyOnly = false }) {
  const { t } = useI18n();
  const [stats, setStats] = useState(null);
  const [services, setServices] = useState([]);
  const [refInput, setRefInput] = useState(demoMode ? 'GB-KA-2026-0001' : '');
  const [verifyResult, setVerifyResult] = useState(null);
  const [verifyError, setVerifyError] = useState('');
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (verifyOnly) return;
    apiRequest('/api/public/stats').then((d) => setStats(d.stats)).catch(() => {});
    apiRequest('/api/catalog/services').then((d) => setServices(d.services.slice(0, 6))).catch(() => {});
  }, [verifyOnly]);

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!refInput.trim()) return;
    setSearching(true);
    setVerifyError('');
    setVerifyResult(null);
    try {
      const data = await apiRequest(`/api/public/verify/${encodeURIComponent(refInput.trim())}`);
      setVerifyResult(data.record);
    } catch (err) {
      setVerifyError(err.message);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="container stack" style={{ gap: 28 }}>
      {!verifyOnly && (
        <section className="glass-elevated" style={{ padding: '42px 32px' }}>
          <div style={{ maxWidth: 740 }} className="stack">
            <h1 style={{ fontSize: 34, lineHeight: 1.15, letterSpacing: '-0.03em' }}>
              Clear, fee-capped assistance for navigating certificate services.
            </h1>
            <p style={{ fontSize: 15, lineHeight: 1.6 }}>
              GovBridge is an independent pilot for organizing requests, reviewing documents and tracking platform activity. It does not file applications with a department. Sample fees and timelines must be checked on the official portal.
            </p>
            <div className="row" style={{ flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
              <button type="button" className="btn btn-primary" onClick={() => onNavigate('register')}>
                Start a Request <ArrowRight size={15} />
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => onNavigate('login')}>
                Sign In to Portal
              </button>
              {demoMode && (
                <>
                  <button type="button" className="btn btn-blue" onClick={() => onDemoLogin('citizen')}>Try Citizen Demo</button>
                  <button type="button" className="btn btn-secondary" onClick={() => onDemoLogin('agent')}>Try Agent Demo</button>
                  <button type="button" className="btn btn-secondary" onClick={() => onDemoLogin('admin')}>Try Admin Demo</button>
                </>
              )}
            </div>
          </div>

          {stats && !demoMode && (
            <div className="kpi-grid" style={{ marginTop: 32 }}>
              <div className="glass-card kpi-card">
                <div className="kpi-label">Active Services <Scale size={15} color="var(--accent-teal-hover)" /></div>
                <div className="kpi-value mono">{stats.active_services}</div>
                <div className="kpi-sub">Fee-capped catalog items</div>
              </div>
              <div className="glass-card kpi-card">
                <div className="kpi-label">Verified Agents <ShieldCheck size={15} color="var(--accent-blue-hover)" /></div>
                <div className="kpi-value mono">{stats.verified_agents}</div>
                <div className="kpi-sub">Admin KYC-gated queue</div>
              </div>
              <div className="glass-card kpi-card">
                <div className="kpi-label">Total Requests <Clock size={15} color="var(--text-muted)" /></div>
                <div className="kpi-value mono">{stats.total_requests}</div>
                <div className="kpi-sub">7-stage SLA tracked</div>
              </div>
              <div className="glass-card kpi-card">
                <div className="kpi-label">Certificates Issued <FileCheck2 size={15} color="var(--status-ok)" /></div>
                <div className="kpi-value mono">{stats.issued_count}</div>
                <div className="kpi-sub">Verified completion</div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* PII-Free Public Ref ID Verification */}
      <section className="glass-card" style={{ padding: 26 }}>
        <div className="stack">
          <div>
            <h2 style={{ fontSize: 19 }}>Public Reference Verification (PII-Free)</h2>
            <p className="text-sm text-secondary" style={{ marginTop: 4 }}>
              Confirm the processing stage and escrow status of any GovBridge reference ID without exposing applicant identity, phone, or uploaded files.
            </p>
          </div>
          <form onSubmit={handleVerify} className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <input
              className="input mono"
              style={{ flex: '1 1 260px', maxWidth: 420 }}
              placeholder="Enter Reference ID (e.g., GB-KA-2026-0001)"
              value={refInput}
              onChange={(e) => setRefInput(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={searching}>
              <Search size={15} /> {searching ? 'Verifying...' : 'Verify Status'}
            </button>
          </form>

          {verifyError && (
            <div className="badge badge-danger" style={{ alignSelf: 'flex-start', padding: '7px 12px' }}>
              {verifyError}
            </div>
          )}

          {verifyResult && (
            <div className="glass-elevated stack" style={{ padding: 20 }}>
              <div className="row-between">
                <div>
                  <span className="mono" style={{ fontSize: 16, fontWeight: 600, color: 'var(--accent-teal-hover)' }}>
                    {verifyResult.ref_id}
                  </span>
                  <div style={{ fontSize: 15, fontWeight: 600, marginTop: 2 }}>{verifyResult.service_name}</div>
                  <div className="text-xs text-muted">{verifyResult.department} · {verifyResult.district}</div>
                </div>
                <div className="row">
                  <StageBadge stage={verifyResult.stage} />
                  <EscrowBadge status={verifyResult.escrow_status} />
                </div>
              </div>

              <StageTracker stage={verifyResult.stage} />

              <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
                <div>
                  <div className="text-xs text-muted">Submitted</div>
                  <div className="mono text-sm">{formatDate(verifyResult.submitted_at)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted">Govt Ack (masked)</div>
                  <div className="mono text-sm">{verifyResult.govt_ack_masked || 'Pending'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted">Certificate Ref (masked)</div>
                  <div className="mono text-sm">{verifyResult.certificate_ref_masked || 'Pending'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted">Issued</div>
                  <div className="mono text-sm">{formatDate(verifyResult.issued_at)}</div>
                </div>
              </div>

              <p className="text-xs text-muted">{verifyResult.pii_notice}</p>
            </div>
          )}
        </div>
      </section>

      {!verifyOnly && services.length > 0 && (
        <section className="stack">
          <div className="row-between">
            <div>
              <h2 style={{ fontSize: 19 }}>Transparent Fee-Capped Service Catalog</h2>
              <p className="text-sm text-secondary">Catalog estimates only. Confirm current requirements and government charges through the relevant official portal.</p>
            </div>
          </div>
          <div className="catalog-grid">
            {services.map((svc) => (
              <div key={svc.id} className="glass-card glass-card-interactive stack-sm">
                <div className="row-between">
                  <span className="badge badge-neutral mono">{svc.code}</span>
                  <span className={`badge ${svc.is_verified_data ? 'badge-ok' : 'badge-warn'}`}>
                    {svc.is_verified_data ? t('verifiedBadge') : t('sampleBadge')}
                  </span>
                </div>
                <h3 style={{ fontSize: 15, marginTop: 4 }}>{svc.name}</h3>
                <p className="text-xs text-muted">{svc.department} · {svc.sla_days}d est.</p>
                <div className="divider" />
                <div className="fee-row text-xs">
                  <span className="text-secondary">Sample Govt Charge</span>
                  <span className="mono">{formatINR(svc.govt_fee_inr)}</span>
                </div>
                <div className="fee-row text-xs">
                  <span className="text-secondary">Max Agent Fee (Capped)</span>
                  <span className="mono">{formatINR(svc.max_agent_fee_inr)}</span>
                </div>
                <div className="fee-row" style={{ fontWeight: 600 }}>
                  <span>Total Cap ({t('testMoneyLabel')})</span>
                  <span className="mono" style={{ color: 'var(--accent-teal-hover)' }}>{formatINR(svc.max_total_fee_inr)}</span>
                </div>
                {onOpenService && (
                  <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => onOpenService(svc)}>
                    View Service <ArrowRight size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
