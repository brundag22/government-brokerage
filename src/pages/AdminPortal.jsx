import React, { useEffect, useState, useCallback, useRef } from 'react';
import Chart from 'chart.js/auto';
import {
  BarChart3, Settings2, ShieldCheck, AlertTriangle, Download,
  History, RefreshCw, Plus, ArrowLeftRight, CheckCircle2, XCircle,
} from 'lucide-react';
import { apiRequest, downloadAdminExport } from '../lib/api.js';
import { formatINR, formatDate, formatDateTime, STAGE_META, STAGES } from '../lib/format.js';
import { StageBadge, EscrowBadge, KycBadge, SlaBadge } from '../components/StatusBadge.jsx';
import { SkeletonTable } from '../components/Skeleton.jsx';
import { Modal } from '../components/Modal.jsx';
import { Pagination } from '../components/Pagination.jsx';
import { NextActionBanner } from '../components/NextActionBanner.jsx';

export function AdminPortal({ theme, demoMode = false, onToast }) {
  const [tab, setTab] = useState('analytics');
  const [analytics, setAnalytics] = useState(null);
  const [servicesData, setServicesData] = useState({ categories: [], services: [] });
  const [agents, setAgents] = useState([]);
  const [requests, setRequests] = useState([]);
  const [reqPagination, setReqPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [reqSearch, setReqSearch] = useState('');
  const [reqStage, setReqStage] = useState('all');
  const [reqOverdue, setReqOverdue] = useState(false);
  const [reqPage, setReqPage] = useState(1);
  const [disputes, setDisputes] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);

  // Filters
  const [auditSearch, setAuditSearch] = useState('');
  const [auditRole, setAuditRole] = useState('all');

  // Service modal
  const [svcModal, setSvcModal] = useState(false);
  const [editingSvc, setEditingSvc] = useState(null);
  const [svcForm, setSvcForm] = useState({
    category_id: '',
    code: '',
    name: '',
    department: '',
    description: '',
    govt_fee_inr: 25,
    max_agent_fee_inr: 150,
    sla_days: 7,
    is_active: true,
    checklistText: 'Aadhaar Card\nAddress Proof',
  });

  // Reassign modal
  const [reassignReq, setReassignReq] = useState(null);
  const [reassignAgentId, setReassignAgentId] = useState('');
  const [reassignReason, setReassignReason] = useState('SLA load balancing');

  // Dispute resolve modal
  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveForm, setResolveForm] = useState({ status: 'resolved_refund', refund_amount_inr: 0, resolution_note: '' });

  // Audit detail modal
  const [inspectLog, setInspectLog] = useState(null);

  // Chart refs
  const stageChartRef = useRef(null);
  const trendChartRef = useRef(null);
  const catChartRef = useRef(null);
  const chartInstances = useRef({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const rqParams = new URLSearchParams({
        page: String(reqPage),
        limit: '15',
        stage: reqStage,
      });
      if (reqSearch.trim()) rqParams.set('q', reqSearch.trim());
      if (reqOverdue) rqParams.set('overdue', 'true');

      const [an, sv, ag, rq, dp, lg] = await Promise.all([
        apiRequest('/api/admin/analytics'),
        apiRequest('/api/admin/services'),
        apiRequest('/api/admin/agents'),
        apiRequest(`/api/requests?${rqParams.toString()}`),
        apiRequest('/api/admin/disputes'),
        apiRequest(`/api/admin/audit-logs?role=${encodeURIComponent(auditRole)}&q=${encodeURIComponent(auditSearch)}`),
      ]);
      setAnalytics(an);
      setServicesData(sv);
      setAgents(ag.agents || []);
      setRequests(rq.requests || []);
      setReqPagination(rq.pagination || { page: 1, limit: 15, total: (rq.requests || []).length, totalPages: 1 });
      setDisputes(dp.disputes || []);
      setLogs(lg.logs || []);
    } catch (err) {
      setLoadError(err.message || 'Could not load admin dashboard.');
      onToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [auditRole, auditSearch, reqPage, reqStage, reqSearch, reqOverdue, onToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Render 3 Chart.js dashboards whenever analytics or theme updates
  useEffect(() => {
    if (tab !== 'analytics' || !analytics) return;

    const textColor = theme === 'dark' ? '#94a3b8' : '#475569';
    const gridColor = theme === 'dark' ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

    Object.values(chartInstances.current).forEach((c) => c?.destroy());
    chartInstances.current = {};

    // 1. Requests by Stage (Doughnut)
    if (stageChartRef.current) {
      const labels = (analytics.byStage || []).map((r) => STAGE_META[r.stage]?.short || r.stage);
      const data = (analytics.byStage || []).map((r) => r.count);
      chartInstances.current.stage = new Chart(stageChartRef.current, {
        type: 'doughnut',
        data: {
          labels: labels.length ? labels : ['No requests'],
          datasets: [{
            data: data.length ? data : [1],
            backgroundColor: data.length
              ? ['#64748b', '#3b82f6', '#38bdf8', '#f59e0b', '#0284c7', '#14b8a6', '#10b981']
              : ['rgba(148,163,184,0.2)'],
            borderWidth: 1,
            borderColor: theme === 'dark' ? '#0f172a' : '#ffffff',
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'right', labels: { color: textColor, boxWidth: 12 } } },
        },
      });
    }

    // 2. Service Demand & SLA by Category (Grouped Bar)
    if (catChartRef.current) {
      const cats = analytics.byCategory || [];
      chartInstances.current.cat = new Chart(catChartRef.current, {
        type: 'bar',
        data: {
          labels: cats.map((c) => c.category),
          datasets: [
            { label: 'Total Requests', data: cats.map((c) => c.total), backgroundColor: '#3b82f6', borderRadius: 5 },
            { label: 'Issued / Completed', data: cats.map((c) => c.completed), backgroundColor: '#0d9488', borderRadius: 5 },
            { label: 'Overdue SLA', data: cats.map((c) => c.overdue), backgroundColor: '#f43f5e', borderRadius: 5 },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { ticks: { color: textColor }, grid: { color: gridColor } },
            y: { beginAtZero: true, ticks: { color: textColor, stepSize: 1 }, grid: { color: gridColor } },
          },
          plugins: { legend: { labels: { color: textColor, boxWidth: 12 } } },
        },
      });
    }

    // 3. Simulated Escrow Volume Trend (Line)
    if (trendChartRef.current) {
      const trend = analytics.volumeTrend || [];
      chartInstances.current.trend = new Chart(trendChartRef.current, {
        type: 'line',
        data: {
          labels: trend.length ? trend.map((t) => t.day) : ['Today'],
          datasets: [
            {
              label: 'Total Escrow Volume (₹)',
              data: trend.length ? trend.map((t) => t.total_inr) : [0],
              borderColor: '#14b8a6',
              backgroundColor: 'rgba(13, 148, 136, 0.14)',
              fill: true,
              tension: 0.32,
            },
            {
              label: 'Capped Agent Fees (₹)',
              data: trend.length ? trend.map((t) => t.agent_inr) : [0],
              borderColor: '#3b82f6',
              backgroundColor: 'transparent',
              tension: 0.32,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { ticks: { color: textColor }, grid: { color: gridColor } },
            y: { beginAtZero: true, ticks: { color: textColor }, grid: { color: gridColor } },
          },
          plugins: { legend: { labels: { color: textColor, boxWidth: 12 } } },
        },
      });
    }

    return () => {
      Object.values(chartInstances.current).forEach((c) => c?.destroy());
    };
  }, [tab, analytics, theme]);

  const handleExport = async () => {
    setBusy(true);
    try {
      const res = await downloadAdminExport();
      onToast(
        res.mode === 'demo'
          ? `Downloaded demo summary (${res.filename}). Full 6-sheet .xlsx runs on live backend.`
          : `Exported multi-sheet workbook ${res.filename}.`,
        'ok'
      );
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadPreset = async () => {
    setBusy(true);
    try {
      const res = await apiRequest('/api/admin/catalog/load-preset', { method: 'POST' });
      onToast(`Loaded ${res.services_added} starter service definition(s).`, 'ok');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleKycDecision = async (userId, status) => {
    setBusy(true);
    try {
      await apiRequest(`/api/admin/agents/${userId}/kyc`, {
        method: 'PATCH',
        body: { kyc_status: status, kyc_notes: status === 'verified' ? 'Verified by Admin.' : 'Additional verification needed.' },
      });
      onToast(`Agent KYC marked as ${status}.`, 'ok');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openNewService = () => {
    setEditingSvc(null);
    setSvcForm({
      category_id: servicesData.categories[0]?.id || '',
      code: '',
      name: '',
      department: '',
      description: '',
      govt_fee_inr: 25,
      max_agent_fee_inr: 150,
      sla_days: 7,
      is_active: true,
      checklistText: 'Aadhaar Card\nAddress Proof',
    });
    setSvcModal(true);
  };

  const openEditService = (svc) => {
    setEditingSvc(svc);
    setSvcForm({
      category_id: svc.category_id,
      code: svc.code,
      name: svc.name,
      department: svc.department,
      description: svc.description || '',
      govt_fee_inr: svc.govt_fee_inr,
      max_agent_fee_inr: svc.max_agent_fee_inr,
      sla_days: svc.sla_days,
      is_active: Boolean(svc.is_active),
      checklistText: (svc.checklist || []).map((c) => c.label).join('\n'),
    });
    setSvcModal(true);
  };

  const handleSaveService = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const checklist = svcForm.checklistText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((label) => ({ label, is_required: 1 }));

      if (editingSvc) {
        await apiRequest(`/api/admin/services/${editingSvc.id}`, {
          method: 'PATCH',
          body: { ...svcForm, checklist },
        });
        onToast('Service updated.', 'ok');
      } else {
        await apiRequest('/api/admin/services', {
          method: 'POST',
          body: { ...svcForm, checklist },
        });
        onToast('Service created.', 'ok');
      }
      setSvcModal(false);
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReassign = async (e) => {
    e.preventDefault();
    if (!reassignReq || !reassignAgentId) return;
    setBusy(true);
    try {
      await apiRequest(`/api/admin/requests/${reassignReq.id}/reassign`, {
        method: 'POST',
        body: { agent_id: Number(reassignAgentId), reason: reassignReason },
      });
      onToast(`Reassigned ${reassignReq.ref_id}.`, 'ok');
      setReassignReq(null);
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveDispute = async (e) => {
    e.preventDefault();
    if (!resolveTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/api/admin/disputes/${resolveTarget.id}/resolve`, {
        method: 'POST',
        body: resolveForm,
      });
      onToast('Dispute resolved and simulated escrow updated.', 'ok');
      setResolveTarget(null);
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const verifiedAgents = agents.filter((a) => a.kyc_status === 'verified');
  const kpis = analytics?.kpis || {};

  return (
    <div className="container stack" style={{ gap: 20 }}>
      <div className="row-between">
        <div>
          <h1 style={{ fontSize: 24 }}>Admin Operations Console</h1>
          <p className="text-sm text-secondary">Analytics, fee-cap governance, KYC queue, force-reassign & dispute desk, multi-sheet .xlsx exports, and immutable audit trail.</p>
        </div>
        <div className="row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={handleExport}>
            <Download size={14} /> {demoMode ? 'Export Demo CSV' : 'Export .xlsx Workbook'}
          </button>
        </div>
      </div>

      {(kpis.open_disputes > 0 || kpis.pending_kyc > 0) && (
        <NextActionBanner
          statusLabel={
            kpis.open_disputes > 0
              ? `${kpis.open_disputes} open dispute(s) need review`
              : `${kpis.pending_kyc} agent KYC check(s) pending`
          }
          whoActsNext="You (Admin)"
          hint={
            kpis.open_disputes > 0
              ? 'Open disputes pause request completion until resolved.'
              : 'Review agent details before granting marketplace access.'
          }
          ctaLabel={kpis.open_disputes > 0 ? 'Open Disputes' : 'Review KYC'}
          onAction={() => setTab(kpis.open_disputes > 0 ? 'desk' : 'kyc')}
          tone={kpis.open_disputes > 0 ? 'danger' : 'warn'}
        />
      )}

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="glass-card kpi-card">
          <div className="kpi-label">Total Requests</div>
          <div className="kpi-value mono">{kpis.total_requests ?? 0}</div>
          <div className="kpi-sub">{kpis.active_requests ?? 0} active</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">Test Money Volume</div>
          <div className="kpi-value mono">{formatINR(kpis.escrow_volume_inr)}</div>
          <div className="kpi-sub">Not real escrow · Released: {formatINR(kpis.released_fees_inr)}</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">Pending KYC Reviews</div>
          <div className="kpi-value mono" style={{ color: kpis.pending_kyc > 0 ? 'var(--status-warn)' : 'var(--text-primary)' }}>
            {kpis.pending_kyc ?? 0}
          </div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">Open Disputes</div>
          <div className="kpi-value mono" style={{ color: kpis.open_disputes > 0 ? 'var(--status-danger)' : 'var(--text-primary)' }}>
            {kpis.open_disputes ?? 0}
          </div>
        </div>
      </div>

      <div className="tabs">
        <button type="button" className={`tab ${tab === 'analytics' ? 'active' : ''}`} onClick={() => setTab('analytics')}>
          <BarChart3 size={14} /> Analytics (3 Charts)
        </button>
        <button type="button" className={`tab ${tab === 'services' ? 'active' : ''}`} onClick={() => setTab('services')}>
          <Settings2 size={14} /> Services & Fee Caps
        </button>
        <button type="button" className={`tab ${tab === 'kyc' ? 'active' : ''}`} onClick={() => setTab('kyc')}>
          <ShieldCheck size={14} /> KYC Queue ({agents.length})
        </button>
        <button type="button" className={`tab ${tab === 'desk' ? 'active' : ''}`} onClick={() => setTab('desk')}>
          <AlertTriangle size={14} /> Reassign & Disputes ({disputes.length})
        </button>
        <button type="button" className={`tab ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>
          <History size={14} /> Immutable Audit Log
        </button>
      </div>

      {/* TAB: 3 CHART.JS DASHBOARDS */}
      {tab === 'analytics' && (
        <div className="charts-grid">
          <div className="glass-card stack-sm">
            <h3 style={{ fontSize: 15 }}>Requests by Pipeline Stage</h3>
            <div style={{ height: 260, position: 'relative' }}>
              <canvas ref={stageChartRef} />
            </div>
          </div>
          <div className="glass-card stack-sm">
            <h3 style={{ fontSize: 15 }}>Category Demand & SLA Compliance</h3>
            <div style={{ height: 260, position: 'relative' }}>
              <canvas ref={catChartRef} />
            </div>
          </div>
          <div className="glass-card stack-sm wide">
            <h3 style={{ fontSize: 15 }}>Simulated Escrow Volume & Agent Fees Trend</h3>
            <div style={{ height: 250, position: 'relative' }}>
              <canvas ref={trendChartRef} />
            </div>
          </div>
        </div>
      )}

      {/* TAB: SERVICE / FEE / CHECKLIST MANAGER */}
      {tab === 'services' && (
        <div className="stack">
          <div className="row-between">
            <p className="text-sm text-secondary">Server enforces statutory govt fees and capped agent fees on every request.</p>
            <div className="row">
              {!demoMode && servicesData.services.length === 0 && (
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={handleLoadPreset}>
                  Load Starter Service Catalog
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm" disabled={!servicesData.categories.length} onClick={openNewService}>
                <Plus size={14} /> Add Service
              </button>
            </div>
          </div>
          {loading ? <SkeletonTable rows={5} /> : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Service</th>
                    <th>Category</th>
                    <th>Govt Fee</th>
                    <th>Agent Cap</th>
                    <th>SLA</th>
                    <th>Checklist</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {servicesData.services.map((s) => (
                    <tr key={s.id}>
                      <td className="mono text-xs">{s.code}</td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{s.name}</div>
                        <div className="text-xs text-muted">{s.department}</div>
                      </td>
                      <td>{s.category_name}</td>
                      <td className="mono">{formatINR(s.govt_fee_inr)}</td>
                      <td className="mono">{formatINR(s.max_agent_fee_inr)}</td>
                      <td className="mono">{s.sla_days}d</td>
                      <td className="mono">{s.checklist?.length || 0} docs</td>
                      <td><span className={`badge ${s.is_active ? 'badge-ok' : 'badge-neutral'}`}>{s.is_active ? 'Active' : 'Paused'}</span></td>
                      <td>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditService(s)}>Edit</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB: KYC VERIFICATION QUEUE */}
      {tab === 'kyc' && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>License ID</th>
                <th>District / Areas</th>
                <th>Status</th>
                <th>Rating / Jobs</th>
                <th>Decision</th>
              </tr>
            </thead>
            <tbody>
              {agents.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>No agent accounts registered yet.</td></tr>
              ) : agents.map((a) => (
                <tr key={a.user_id}>
                  <td>
                    <div style={{ fontWeight: 500 }}>{a.name}</div>
                    <div className="text-xs text-muted">{a.email}</div>
                  </td>
                  <td className="mono text-xs">{a.license_id || '—'}</td>
                  <td>
                    <div>{a.district}</div>
                    <div className="text-xs text-muted">{a.service_areas}</div>
                  </td>
                  <td><KycBadge status={a.kyc_status} /></td>
                  <td className="mono text-xs">{a.avg_rating ? `${a.avg_rating}★` : '—'} · {a.completed_count || 0}</td>
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      {a.kyc_status !== 'verified' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => handleKycDecision(a.user_id, 'verified')}>
                          <CheckCircle2 size={13} /> Verify
                        </button>
                      )}
                      {a.kyc_status !== 'rejected' && (
                        <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => handleKycDecision(a.user_id, 'rejected')}>
                          <XCircle size={13} /> Reject
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: FORCE-REASSIGN & DISPUTE DESK */}
      {tab === 'desk' && (
        <div className="stack" style={{ gap: 22 }}>
          <div className="stack-sm">
            <h3 style={{ fontSize: 16 }}>Dispute & Refund Desk</h3>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ref ID</th>
                    <th>Citizen</th>
                    <th>Reason</th>
                    <th>Amount</th>
                    <th>Escrow</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {disputes.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>No disputes logged.</td></tr>
                  ) : disputes.map((d) => (
                    <tr key={d.id}>
                      <td className="mono text-xs" style={{ color: 'var(--accent-teal-hover)' }}>{d.ref_id}</td>
                      <td>{d.citizen_name}</td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{d.reason}</div>
                        <div className="text-xs text-muted">{d.description}</div>
                      </td>
                      <td className="mono">{formatINR(d.total_fee_inr)}</td>
                      <td><EscrowBadge status={d.escrow_status} /></td>
                      <td><span className={`badge ${d.status.startsWith('resolved') ? 'badge-ok' : 'badge-warn'}`}>{d.status}</span></td>
                      <td>
                        {['open', 'under_review'].includes(d.status) ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setResolveTarget(d);
                              setResolveForm({ status: 'resolved_refund', refund_amount_inr: d.agent_fee_inr, resolution_note: '' });
                            }}
                          >
                            Resolve
                          </button>
                        ) : (
                          <span className="text-xs text-muted">{formatDate(d.resolved_at)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="stack-sm">
            <div className="row-between">
              <h3 style={{ fontSize: 16 }}>Requests — Force Reassign</h3>
              <div className="filter-bar">
                <input
                  className="input"
                  style={{ width: 220 }}
                  placeholder="Search ref ID, service, district..."
                  value={reqSearch}
                  onChange={(e) => { setReqSearch(e.target.value); setReqPage(1); }}
                  aria-label="Search requests"
                />
                <select
                  className="select"
                  style={{ width: 'auto', minWidth: 155 }}
                  value={reqStage}
                  onChange={(e) => { setReqStage(e.target.value); setReqPage(1); }}
                  aria-label="Filter by stage"
                >
                  <option value="all">All Stages</option>
                  {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
                <label className="row text-xs text-secondary" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={reqOverdue} onChange={(e) => { setReqOverdue(e.target.checked); setReqPage(1); }} />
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
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ref ID</th>
                    <th>Service</th>
                    <th>Stage</th>
                    <th>SLA</th>
                    <th>Current Agent</th>
                    <th>District</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>No requests match your filters.</td></tr>
                  ) : requests.map((r) => (
                    <tr key={r.id}>
                      <td className="mono text-xs" style={{ color: 'var(--accent-teal-hover)' }}>{r.ref_id}</td>
                      <td>{r.service_name}</td>
                      <td><StageBadge stage={r.stage} /></td>
                      <td><SlaBadge slaDueAt={r.sla_due_at} stage={r.stage} /></td>
                      <td>{r.agent_name || 'Unassigned'}</td>
                      <td>{r.district}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={verifiedAgents.length === 0 || r.stage === 'completed'}
                          onClick={() => {
                            setReassignReq(r);
                            setReassignAgentId(verifiedAgents[0]?.user_id || '');
                          }}
                        >
                          <ArrowLeftRight size={13} /> {r.stage === 'completed' ? 'Locked' : 'Reassign'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={reqPagination.page}
              totalPages={reqPagination.totalPages}
              total={reqPagination.total}
              onPageChange={(p) => setReqPage(p)}
            />
          </div>
        </div>
      )}

      {/* TAB: IMMUTABLE AUDIT LOG */}
      {tab === 'audit' && (
        <div className="stack">
          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <input className="input" style={{ maxWidth: 320 }} placeholder="Search actor, action, ref ID..." value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} />
            <select className="select" style={{ width: 'auto', minWidth: 150 }} value={auditRole} onChange={(e) => setAuditRole(e.target.value)}>
              <option value="all">All Roles</option>
              <option value="admin">Admin</option>
              <option value="agent">Agent</option>
              <option value="citizen">Citizen</option>
            </select>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="mono text-xs">{formatDateTime(l.created_at)}</td>
                    <td>{l.actor_name}</td>
                    <td><span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>{l.actor_role}</span></td>
                    <td className="mono text-xs" style={{ color: 'var(--accent-teal-hover)' }}>{l.action}</td>
                    <td className="mono text-xs">{l.entity_type}:{l.entity_id}</td>
                    <td>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInspectLog(l)}>View JSON</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SERVICE CRUD MODAL */}
      <Modal open={svcModal} onClose={() => setSvcModal(false)} title={editingSvc ? `Edit ${editingSvc.code}` : 'Create Service'}>
        <form className="form-grid" onSubmit={handleSaveService}>
          {!editingSvc && (
            <>
              <div className="field">
                <label>Category</label>
                <select className="select" required value={svcForm.category_id} onChange={(e) => setSvcForm({ ...svcForm, category_id: Number(e.target.value) })}>
                  {servicesData.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Service Code</label>
                <input className="input mono" required value={svcForm.code} onChange={(e) => setSvcForm({ ...svcForm, code: e.target.value })} placeholder="KA-NEW-01" />
              </div>
            </>
          )}
          <div className="field full">
            <label>Service Name</label>
            <input className="input" required value={svcForm.name} onChange={(e) => setSvcForm({ ...svcForm, name: e.target.value })} />
          </div>
          <div className="field full">
            <label>Department</label>
            <input className="input" required value={svcForm.department} onChange={(e) => setSvcForm({ ...svcForm, department: e.target.value })} />
          </div>
          <div className="field">
            <label>Statutory Govt Fee (₹)</label>
            <input type="number" min={0} className="input mono" required value={svcForm.govt_fee_inr} onChange={(e) => setSvcForm({ ...svcForm, govt_fee_inr: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label>Max Agent Fee Cap (₹)</label>
            <input type="number" min={0} className="input mono" required value={svcForm.max_agent_fee_inr} onChange={(e) => setSvcForm({ ...svcForm, max_agent_fee_inr: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label>SLA Days</label>
            <input type="number" min={1} className="input mono" required value={svcForm.sla_days} onChange={(e) => setSvcForm({ ...svcForm, sla_days: Number(e.target.value) })} />
          </div>
          <div className="field" style={{ justifyContent: 'center' }}>
            <label className="row" style={{ cursor: 'pointer', marginTop: 18 }}>
              <input type="checkbox" checked={svcForm.is_active} onChange={(e) => setSvcForm({ ...svcForm, is_active: e.target.checked })} />
              Service Active
            </label>
          </div>
          <div className="field full">
            <label>Checklist Documents (one per line)</label>
            <textarea className="textarea" value={svcForm.checklistText} onChange={(e) => setSvcForm({ ...svcForm, checklistText: e.target.value })} />
          </div>
          <div className="full row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setSvcModal(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>Save Service</button>
          </div>
        </form>
      </Modal>

      {/* REASSIGN MODAL */}
      <Modal open={Boolean(reassignReq)} onClose={() => setReassignReq(null)} title={reassignReq ? `Force Reassign ${reassignReq.ref_id}` : ''}>
        <form className="stack" onSubmit={handleReassign}>
          <div className="field">
            <label>Target KYC-Verified Agent</label>
            <select className="select" value={reassignAgentId} onChange={(e) => setReassignAgentId(e.target.value)} required>
              {verifiedAgents.map((a) => <option key={a.user_id} value={a.user_id}>{a.name} ({a.district})</option>)}
            </select>
          </div>
          <div className="field">
            <label>Audit Reason</label>
            <input className="input" value={reassignReason} onChange={(e) => setReassignReason(e.target.value)} required />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setReassignReq(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>Confirm Reassignment</button>
          </div>
        </form>
      </Modal>

      {/* RESOLVE DISPUTE MODAL */}
      <Modal open={Boolean(resolveTarget)} onClose={() => setResolveTarget(null)} title={resolveTarget ? `Resolve Dispute (${resolveTarget.ref_id})` : ''}>
        {resolveTarget && (
          <form className="stack" onSubmit={handleResolveDispute}>
            <div className="field">
              <label>Decision</label>
              <select className="select" value={resolveForm.status} onChange={(e) => setResolveForm({ ...resolveForm, status: e.target.value })}>
                <option value="resolved_refund">Approve Simulated Refund</option>
                <option value="resolved_release">Release Escrow to Agent</option>
                <option value="dismissed">Dismiss Dispute</option>
              </select>
            </div>
            {resolveForm.status === 'resolved_refund' && (
              <div className="field">
                <label>Refund Amount (max ₹{resolveTarget.total_fee_inr})</label>
                <input
                  type="number"
                  min={0}
                  max={resolveTarget.total_fee_inr}
                  className="input mono"
                  value={resolveForm.refund_amount_inr}
                  onChange={(e) => setResolveForm({ ...resolveForm, refund_amount_inr: Number(e.target.value) })}
                />
              </div>
            )}
            <div className="field">
              <label>Resolution Note</label>
              <textarea className="textarea" required value={resolveForm.resolution_note} onChange={(e) => setResolveForm({ ...resolveForm, resolution_note: e.target.value })} />
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setResolveTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>Confirm Resolution</button>
            </div>
          </form>
        )}
      </Modal>

      {/* AUDIT JSON MODAL */}
      <Modal open={Boolean(inspectLog)} onClose={() => setInspectLog(null)} title={inspectLog ? `Audit Event #${inspectLog.id}` : ''}>
        {inspectLog && (
          <pre className="mono text-xs" style={{ padding: 14, borderRadius: 8, background: 'var(--glass-input)', overflow: 'auto', border: '1px solid var(--border-hairline)' }}>
            {JSON.stringify({ ...inspectLog, details: (() => { try { return JSON.parse(inspectLog.details_json); } catch { return inspectLog.details_json; } })() }, null, 2)}
          </pre>
        )}
      </Modal>
    </div>
  );
}
