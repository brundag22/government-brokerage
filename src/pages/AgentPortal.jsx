import React, { useEffect, useState, useCallback } from 'react';
import {
  Briefcase, Kanban, List, Wallet, ShieldCheck, RefreshCw,
  FileCheck2, Send, Upload, Star, Eye,
} from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { KARNATAKA_DISTRICTS, formatINR, formatDate, STAGES } from '../lib/format.js';
import { StageBadge, EscrowBadge, KycBadge, SlaBadge } from '../components/StatusBadge.jsx';
import { StageTracker } from '../components/StageTracker.jsx';
import { SkeletonTable } from '../components/Skeleton.jsx';
import { Modal } from '../components/Modal.jsx';
import { DocWorkbench } from '../components/DocWorkbench.jsx';
import { Pagination } from '../components/Pagination.jsx';
import { NextActionBanner } from '../components/NextActionBanner.jsx';
import { MessageThread } from '../components/MessageThread.jsx';
import { getNextAction } from '../lib/nextAction.js';

const KANBAN_STAGES = ['assigned', 'doc_review', 'action_required', 'govt_processing', 'issued'];

export function AgentPortal({ user, onUserRefresh, onToast }) {
  const kycStatus = user.agent_profile?.kyc_status || 'pending';
  const isVerified = kycStatus === 'verified';

  const [tab, setTab] = useState(isVerified ? 'queue' : 'kyc');
  const [queueView, setQueueView] = useState('kanban');
  const [marketplace, setMarketplace] = useState([]);
  const [queue, setQueue] = useState([]);
  const [queuePagination, setQueuePagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [queueSearch, setQueueSearch] = useState('');
  const [queueStage, setQueueStage] = useState('all');
  const [queueOverdue, setQueueOverdue] = useState(false);
  const [queuePage, setQueuePage] = useState(1);
  const [earnings, setEarnings] = useState({ summary: {}, ledger: [], profile: {} });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [districtFilter, setDistrictFilter] = useState('all');

  const [activeReq, setActiveReq] = useState(null);
  const [ackInput, setAckInput] = useState('');
  const [certNumber, setCertNumber] = useState('');
  const [certFile, setCertFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const [kycForm, setKycForm] = useState({
    license_id: user.agent_profile?.license_id || '',
    district: user.agent_profile?.district || user.district || 'Bengaluru Urban',
    service_areas: user.agent_profile?.service_areas || '',
    bio: user.agent_profile?.bio || '',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const earnData = await apiRequest('/api/agent/earnings');
      setEarnings(earnData);
      if (isVerified) {
        const qs = new URLSearchParams({
          page: queueView === 'list' ? String(queuePage) : '1',
          limit: queueView === 'list' ? '10' : '100',
          stage: queueStage,
        });
        if (queueSearch.trim()) qs.set('q', queueSearch.trim());
        if (queueOverdue) qs.set('overdue', 'true');

        const [mkt, q] = await Promise.all([
          apiRequest(`/api/agent/marketplace?district=${encodeURIComponent(districtFilter)}`),
          apiRequest(`/api/requests?${qs.toString()}`),
        ]);
        setMarketplace(mkt.requests || []);
        setQueue(q.requests || []);
        setQueuePagination(q.pagination || { page: 1, limit: 10, total: (q.requests || []).length, totalPages: 1 });
      }
    } catch (err) {
      setLoadError(err.message || 'Could not load agent workspace.');
      onToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [isVerified, districtFilter, queueView, queuePage, queueStage, queueSearch, queueOverdue, onToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openWorkbench = async (id) => {
    try {
      const data = await apiRequest(`/api/requests/${id}`);
      setActiveReq(data.request);
      setAckInput(data.request.govt_ack_number || '');
      setCertNumber(data.request.certificate_number || '');
      setCertFile(null);
    } catch (err) {
      onToast(err.message, 'error');
    }
  };

  const handleClaim = async (id) => {
    setBusy(true);
    try {
      const data = await apiRequest(`/api/requests/${id}/claim`, { method: 'POST' });
      onToast(`Claimed ${data.request.ref_id} successfully.`, 'ok');
      await loadAll();
      setTab('queue');
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDocReview = async (docId, status, note) => {
    if (!activeReq) return;
    if (status === 'flagged' && !note?.trim()) {
      onToast('Please enter a reviewer note before flagging a document.', 'error');
      return;
    }
    setBusy(true);
    try {
      const data = await apiRequest(`/api/requests/${activeReq.id}/documents/${docId}/review`, {
        method: 'PATCH',
        body: { status, note },
      });
      setActiveReq(data.request);
      onToast(status === 'approved' ? 'Document approved.' : 'Document flagged for v2 re-upload.', 'ok');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitAck = async (e) => {
    e.preventDefault();
    if (!activeReq || !ackInput.trim()) return;
    setBusy(true);
    try {
      const data = await apiRequest(`/api/requests/${activeReq.id}/govt-ack`, {
        method: 'POST',
        body: { govt_ack_number: ackInput },
      });
      setActiveReq(data.request);
      onToast('Government acknowledgement recorded. Moved to Govt Processing.', 'ok');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueCert = async (e) => {
    e.preventDefault();
    if (!activeReq || !certNumber.trim()) return;
    if (!certFile) {
      onToast('Please attach the issued certificate PDF or image file before issuing.', 'error');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('certificate_number', certNumber.trim());
      fd.append('certificate', certFile);
      const data = await apiRequest(`/api/requests/${activeReq.id}/issue`, {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setActiveReq(data.request);
      onToast('Certificate issued. Awaiting citizen confirmation to release escrow.', 'ok');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleKycSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/agent/kyc', { method: 'POST', body: kycForm });
      onToast('KYC profile submitted for Admin verification.', 'ok');
      onUserRefresh?.();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container stack" style={{ gap: 20 }}>
      <div className="row-between">
        <div>
          <div className="row" style={{ gap: 10 }}>
            <h1 style={{ fontSize: 24 }}>Agent Workbench</h1>
            <KycBadge status={kycStatus} />
          </div>
          <p className="text-sm text-secondary">Claim open requests, manage SLA queues, inspect documents, record government acknowledgements, and track earnings.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="glass-card kpi-card">
          <div className="kpi-label">Active Queue</div>
          <div className="kpi-value mono">{queue.filter((r) => r.stage !== 'completed').length}</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">Released Earnings</div>
          <div className="kpi-value mono" style={{ color: 'var(--status-ok)' }}>{formatINR(earnings.summary?.released_inr)}</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">Held in Escrow</div>
          <div className="kpi-value mono">{formatINR(earnings.summary?.held_inr)}</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">Average Rating <Star size={14} color="var(--status-warn)" /></div>
          <div className="kpi-value mono">{user.agent_profile?.avg_rating ? Number(user.agent_profile.avg_rating).toFixed(1) : '—'}</div>
          <div className="kpi-sub">{user.agent_profile?.completed_count || 0} completed</div>
        </div>
      </div>

      <div className="tabs">
        <button type="button" className={`tab ${tab === 'queue' ? 'active' : ''}`} onClick={() => setTab('queue')} disabled={!isVerified}>
          <Kanban size={14} /> SLA Queue ({queue.length})
        </button>
        <button type="button" className={`tab ${tab === 'marketplace' ? 'active' : ''}`} onClick={() => setTab('marketplace')} disabled={!isVerified}>
          <Briefcase size={14} /> Open Marketplace ({marketplace.length})
        </button>
        <button type="button" className={`tab ${tab === 'earnings' ? 'active' : ''}`} onClick={() => setTab('earnings')}>
          <Wallet size={14} /> Earnings
        </button>
        <button type="button" className={`tab ${tab === 'kyc' ? 'active' : ''}`} onClick={() => setTab('kyc')}>
          <ShieldCheck size={14} /> KYC Profile
        </button>
      </div>

      {/* KYC Gate Banner */}
      {!isVerified && tab !== 'kyc' && (
        <div className="glass-card" style={{ borderColor: 'rgba(245, 158, 11, 0.45)' }}>
          <strong>Marketplace Locked:</strong> Your facilitator account is pending Admin KYC verification. Complete your KYC profile to qualify.
        </div>
      )}

      {/* TAB: SLA QUEUE */}
      {tab === 'queue' && isVerified && (
        <div className="stack">
          <div className="row-between" style={{ gap: 10 }}>
            <div className="row">
              <button type="button" className={`btn btn-sm ${queueView === 'kanban' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setQueueView('kanban')}>
                <Kanban size={13} /> Kanban
              </button>
              <button type="button" className={`btn btn-sm ${queueView === 'list' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setQueueView('list'); setQueuePage(1); }}>
                <List size={13} /> List
              </button>
            </div>
            <div className="filter-bar">
              <input
                className="input"
                style={{ width: 220 }}
                placeholder="Search ref ID, service, district..."
                value={queueSearch}
                onChange={(e) => { setQueueSearch(e.target.value); setQueuePage(1); }}
                aria-label="Search assigned queue"
              />
              <select
                className="select"
                style={{ width: 'auto', minWidth: 155 }}
                value={queueStage}
                onChange={(e) => { setQueueStage(e.target.value); setQueuePage(1); }}
                aria-label="Filter queue by stage"
              >
                <option value="all">All Stages</option>
                {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              <label className="row text-xs text-secondary" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={queueOverdue} onChange={(e) => { setQueueOverdue(e.target.checked); setQueuePage(1); }} />
                Overdue only
              </label>
            </div>
          </div>

          {loadError && (
            <div className="error-state" role="alert">
              <span className="text-sm">{loadError}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
                <RefreshCw size={13} /> Retry
              </button>
            </div>
          )}

          {loading ? <SkeletonTable rows={4} /> : queue.length === 0 ? (
            <div className="empty-state stack-sm">
              <div>{queueSearch || queueStage !== 'all' || queueOverdue ? 'No queue items match your filters.' : 'No assigned requests yet. Claim one from the Open Marketplace.'}</div>
              {(queueSearch || queueStage !== 'all' || queueOverdue) && (
                <div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setQueueSearch(''); setQueueStage('all'); setQueueOverdue(false); setQueuePage(1); }}>
                    Clear Filters
                  </button>
                </div>
              )}
            </div>
          ) : queueView === 'kanban' ? (
            <div className="kanban">
              {KANBAN_STAGES.map((stageKey) => {
                const label = STAGES.find((s) => s.key === stageKey)?.short || stageKey;
                const cards = queue.filter((r) => r.stage === stageKey);
                return (
                  <div key={stageKey} className="kanban-col">
                    <div className="kanban-col-head">
                      <span>{label}</span>
                      <span className="badge badge-neutral mono">{cards.length}</span>
                    </div>
                    {cards.map((r) => (
                      <div key={r.id} className="kanban-card stack-sm" onClick={() => openWorkbench(r.id)}>
                        <div className="row-between">
                          <span className="mono text-xs" style={{ color: 'var(--accent-teal-hover)', fontWeight: 600 }}>{r.ref_id}</span>
                          <span className="mono text-xs">{formatINR(r.agent_fee_inr)}</span>
                        </div>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{r.service_name}</div>
                        <div className="text-xs text-muted">{r.district}</div>
                        <SlaBadge slaDueAt={r.sla_due_at} stage={r.stage} />
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Ref ID</th>
                      <th>Service</th>
                      <th>Stage</th>
                      <th>SLA Timer</th>
                      <th>Agent Fee</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.map((r) => (
                      <tr key={r.id}>
                        <td className="mono" style={{ color: 'var(--accent-teal-hover)', fontWeight: 600 }}>{r.ref_id}</td>
                        <td>
                          <div>{r.service_name}</div>
                          <div className="text-xs text-muted">{r.district}</div>
                        </td>
                        <td><StageBadge stage={r.stage} /></td>
                        <td><SlaBadge slaDueAt={r.sla_due_at} stage={r.stage} /></td>
                        <td className="mono">{formatINR(r.agent_fee_inr)}</td>
                        <td>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => openWorkbench(r.id)}>
                            <Eye size={13} /> Workbench
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={queuePagination.page}
                totalPages={queuePagination.totalPages}
                total={queuePagination.total}
                onPageChange={(p) => setQueuePage(p)}
              />
            </>
          )}
        </div>
      )}

      {/* TAB: MARKETPLACE */}
      {tab === 'marketplace' && isVerified && (
        <div className="stack">
          <div className="row">
            <select className="select" style={{ width: 'auto', minWidth: 220 }} value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)}>
              <option value="all">All Districts</option>
              {KARNATAKA_DISTRICTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          {loading ? <SkeletonTable rows={4} /> : marketplace.length === 0 ? (
            <div className="empty-state">No unassigned requests matching the selected district right now.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ref ID</th>
                    <th>Service</th>
                    <th>District</th>
                    <th>Docs</th>
                    <th>SLA Due</th>
                    <th>Capped Agent Fee</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {marketplace.map((r) => (
                    <tr key={r.id}>
                      <td className="mono" style={{ color: 'var(--accent-teal-hover)', fontWeight: 600 }}>{r.ref_id}</td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{r.service_name}</div>
                        <div className="text-xs text-muted">{r.department}</div>
                      </td>
                      <td>{r.district}</td>
                      <td className="mono">{r.doc_count}</td>
                      <td><SlaBadge slaDueAt={r.sla_due_at} stage={r.stage} /></td>
                      <td className="mono" style={{ fontWeight: 600 }}>{formatINR(r.agent_fee_inr)}</td>
                      <td>
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => handleClaim(r.id)}>
                          Claim Request
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB: EARNINGS */}
      {tab === 'earnings' && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Escrow Ref</th>
                <th>Request</th>
                <th>Service</th>
                <th>Stage</th>
                <th>Agent Fee</th>
                <th>Status</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {(earnings.ledger || []).length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>No earnings entries yet.</td></tr>
              ) : (
                earnings.ledger.map((e) => (
                  <tr key={e.id}>
                    <td className="mono text-xs">{e.reference_code}</td>
                    <td className="mono text-xs" style={{ color: 'var(--accent-teal-hover)' }}>{e.ref_id}</td>
                    <td>{e.service_name}</td>
                    <td><StageBadge stage={e.stage} /></td>
                    <td className="mono" style={{ fontWeight: 600 }}>{formatINR(e.agent_fee_inr)}</td>
                    <td><EscrowBadge status={e.status} /></td>
                    <td className="mono text-xs">{formatDate(e.updated_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: KYC ONBOARDING */}
      {tab === 'kyc' && (
        <div className="glass-card" style={{ maxWidth: 620 }}>
          <div className="row-between" style={{ marginBottom: 14 }}>
            <h3 style={{ fontSize: 17 }}>Facilitator KYC Onboarding</h3>
            <KycBadge status={kycStatus} />
          </div>
          {user.agent_profile?.kyc_notes && (
            <div className="glass-card text-sm" style={{ marginBottom: 14, color: 'var(--text-secondary)' }}>
              Admin note: {user.agent_profile.kyc_notes}
            </div>
          )}
          <form className="form-grid" onSubmit={handleKycSubmit}>
            <div className="field">
              <label htmlFor="kyc-lic">Facilitator License ID</label>
              <input id="kyc-lic" className="input mono" required value={kycForm.license_id} onChange={(e) => setKycForm({ ...kycForm, license_id: e.target.value })} placeholder="KA-FAC-2026-..." />
            </div>
            <div className="field">
              <label htmlFor="kyc-dist">Primary District</label>
              <select id="kyc-dist" className="select" value={kycForm.district} onChange={(e) => setKycForm({ ...kycForm, district: e.target.value })}>
                {KARNATAKA_DISTRICTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div className="field full">
              <label htmlFor="kyc-areas">Service Areas</label>
              <input id="kyc-areas" className="input" value={kycForm.service_areas} onChange={(e) => setKycForm({ ...kycForm, service_areas: e.target.value })} placeholder="e.g., Bengaluru Urban, Rural, Ramanagara" />
            </div>
            <div className="field full">
              <label htmlFor="kyc-bio">Experience Summary</label>
              <textarea id="kyc-bio" className="textarea" value={kycForm.bio} onChange={(e) => setKycForm({ ...kycForm, bio: e.target.value })} />
            </div>
            <div className="full">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <ShieldCheck size={14} /> {busy ? 'Submitting...' : 'Submit KYC for Admin Review'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SPLIT-SCREEN WORKBENCH MODAL */}
      <Modal
        open={Boolean(activeReq)}
        onClose={() => setActiveReq(null)}
        title={activeReq ? `Workbench: ${activeReq.ref_id}` : ''}
        subtitle={activeReq ? `${activeReq.service_name} · ${activeReq.applicant_name} · ${activeReq.district}` : ''}
        wide
      >
        {activeReq && (
          <div className="stack">
            <div className="row-between">
              <div className="row">
                <StageBadge stage={activeReq.stage} />
                <EscrowBadge status={activeReq.escrow_status} />
                <SlaBadge slaDueAt={activeReq.sla_due_at} stage={activeReq.stage} />
              </div>
              <span className="mono text-sm">Fee: <strong>{formatINR(activeReq.agent_fee_inr)}</strong></span>
            </div>

            <StageTracker stage={activeReq.stage} />

            {(() => {
              const next = getNextAction(activeReq, 'agent');
              return (
                <NextActionBanner
                  statusLabel={next.statusLabel}
                  whoActsNext={next.whoActsNext}
                  hint={next.hint}
                  tone={next.tone}
                />
              );
            })()}

            <DocWorkbench
              documents={activeReq.documents || []}
              canReview={activeReq.stage !== 'completed'}
              onReview={handleDocReview}
              busy={busy}
            />

            <MessageThread requestId={activeReq.id} currentUser={user} onToast={onToast} />

            {/* Govt Ack & Certificate Issuance */}
            <div className="form-grid">
              <form className="glass-card stack-sm" onSubmit={handleSubmitAck}>
                <h4 style={{ fontSize: 14 }}><Send size={14} style={{ verticalAlign: 'middle' }} /> 1. Record Govt Acknowledgement</h4>
                <p className="text-xs text-muted">Advances request to Govt Processing once flagged files are resolved.</p>
                <input
                  className="input mono"
                  placeholder="e.g., RD0038249102KA"
                  value={ackInput}
                  onChange={(e) => setAckInput(e.target.value)}
                  required
                />
                <button type="submit" className="btn btn-blue btn-sm" disabled={busy}>
                  Save Ack & Advance Stage
                </button>
              </form>

              <form className="glass-card stack-sm" onSubmit={handleIssueCert}>
                <h4 style={{ fontSize: 14 }}><FileCheck2 size={14} style={{ verticalAlign: 'middle' }} /> 2. Issue Certificate PDF</h4>
                <p className="text-xs text-muted">Upload final certificate PDF/image and enter the statutory certificate number.</p>
                <input
                  className="input mono"
                  placeholder="e.g., KA-INC-2026-88412"
                  value={certNumber}
                  onChange={(e) => setCertNumber(e.target.value)}
                  required
                />
                <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer', justifyContent: 'flex-start' }}>
                  <Upload size={13} /> {certFile ? certFile.name : 'Attach Certificate PDF/Image'}
                  <input type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setCertFile(e.target.files?.[0] || null)} />
                </label>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                  Issue Certificate
                </button>
              </form>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
