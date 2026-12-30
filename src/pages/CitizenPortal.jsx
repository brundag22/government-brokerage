import React, { useEffect, useState, useCallback } from 'react';
import {
  FilePlus2, Search, Receipt, Upload, Star, AlertTriangle, CheckCircle2,
  Download, Wallet, Layers, Eye, RefreshCw, ArrowRight, ArrowLeft, Lock,
} from 'lucide-react';
import { apiRequest, fetchCertificatePreviewUrl } from '../lib/api.js';
import { KARNATAKA_DISTRICTS, formatINR, formatDate, formatDateTime, STAGES } from '../lib/format.js';
import { StageBadge, EscrowBadge, DocStatusBadge, SlaBadge } from '../components/StatusBadge.jsx';
import { StageTracker } from '../components/StageTracker.jsx';
import { SkeletonCards, SkeletonTable } from '../components/Skeleton.jsx';
import { Modal } from '../components/Modal.jsx';
import { ReceiptModal } from '../components/ReceiptModal.jsx';
import { DocWorkbench } from '../components/DocWorkbench.jsx';
import { Pagination } from '../components/Pagination.jsx';
import { NextActionBanner } from '../components/NextActionBanner.jsx';
import { MessageThread } from '../components/MessageThread.jsx';
import { getNextAction } from '../lib/nextAction.js';
import { useI18n } from '../lib/i18n.jsx';

export function CitizenPortal({ user, initialApplyService = null, onConsumeInitialApply, onOpenService, onToast }) {
  const { t } = useI18n();
  const [tab, setTab] = useState('requests');
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [requests, setRequests] = useState([]);
  const [reqPagination, setReqPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [reqSearch, setReqSearch] = useState('');
  const [reqStage, setReqStage] = useState('all');
  const [reqOverdue, setReqOverdue] = useState(false);
  const [reqPage, setReqPage] = useState(1);
  const [ledger, setLedger] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [searchQ, setSearchQ] = useState('');

  // 4-step wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [selectedService, setSelectedService] = useState(null);
  const [wizardForm, setWizardForm] = useState({
    applicant_name: user.name || '',
    applicant_phone: user.phone || '+91 ',
    district: user.district || 'Bengaluru Urban',
    taluk: '',
    purpose: '',
    notes: '',
  });
  const [dynamicFormData, setDynamicFormData] = useState({});
  const [wizardFiles, setWizardFiles] = useState({});
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Request detail, v2 re-upload, receipt, rating, dispute
  const [activeReq, setActiveReq] = useState(null);
  const [receiptReq, setReceiptReq] = useState(null);
  const [reuploadDoc, setReuploadDoc] = useState(null);
  const [reuploadFile, setReuploadFile] = useState(null);
  const [ratingForm, setRatingForm] = useState({ score: 5, comment: '' });
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeForm, setDisputeForm] = useState({ reason: 'SLA delay', description: '' });
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const qs = new URLSearchParams({
        page: String(reqPage),
        limit: '10',
        stage: reqStage,
      });
      if (reqSearch.trim()) qs.set('q', reqSearch.trim());
      if (reqOverdue) qs.set('overdue', 'true');

      const [catData, svcData, reqData, ledData] = await Promise.all([
        apiRequest('/api/catalog/categories'),
        apiRequest('/api/catalog/services'),
        apiRequest(`/api/requests?${qs.toString()}`),
        apiRequest('/api/requests/ledger/mine'),
      ]);
      setCategories(catData.categories || []);
      setServices(svcData.services || []);
      setRequests(reqData.requests || []);
      setReqPagination(reqData.pagination || { page: 1, limit: 10, total: (reqData.requests || []).length, totalPages: 1 });
      setLedger(ledData.transactions || []);
    } catch (err) {
      setLoadError(err.message || 'Could not load portal data.');
      onToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast, reqPage, reqStage, reqSearch, reqOverdue]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (initialApplyService) {
      setSelectedService(initialApplyService);
      setWizardStep(1);
      setDynamicFormData({});
      setWizardFiles({});
      setPrivacyConsent(false);
      setWizardOpen(true);
      onConsumeInitialApply?.();
    }
  }, [initialApplyService, onConsumeInitialApply]);

  const openRequestDetail = async (id) => {
    try {
      const data = await apiRequest(`/api/requests/${id}`);
      setActiveReq(data.request);
    } catch (err) {
      onToast(err.message, 'error');
    }
  };

  const startWizardWith = (svc) => {
    setSelectedService(svc);
    setWizardStep(1);
    setDynamicFormData({});
    setWizardFiles({});
    setPrivacyConsent(false);
    setWizardOpen(true);
  };

  const handleWizardSubmit = async () => {
    if (!selectedService) return;
    setSubmitting(true);
    try {
      const created = await apiRequest('/api/requests', {
        method: 'POST',
        body: {
          service_id: selectedService.id,
          privacy_consent: privacyConsent,
          ...wizardForm,
          form_data: dynamicFormData,
          defer_payment: false,
        },
      });
      const reqId = created.request.id;

      // Upload attached checklist documents sequentially
      for (const item of selectedService.checklist || []) {
        const file = wizardFiles[item.doc_type];
        if (file) {
          const fd = new FormData();
          fd.append('file', file);
          fd.append('doc_type', item.doc_type);
          fd.append('checklist_item_id', String(item.id));
          await apiRequest(`/api/requests/${reqId}/documents`, {
            method: 'POST',
            body: fd,
            isFormData: true,
          });
        }
      }

      onToast(`Request ${created.request.ref_id} submitted with simulated escrow held.`, 'ok');
      setWizardOpen(false);
      await loadAll();
      await openRequestDetail(reqId);
      setTab('requests');
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReupload = async (e) => {
    e.preventDefault();
    if (!activeReq || !reuploadDoc || !reuploadFile) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', reuploadFile);
      fd.append('doc_type', reuploadDoc.doc_type);
      if (reuploadDoc.checklist_item_id) fd.append('checklist_item_id', String(reuploadDoc.checklist_item_id));
      const res = await apiRequest(`/api/requests/${activeReq.id}/documents`, {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setActiveReq(res.request);
      setReuploadDoc(null);
      setReuploadFile(null);
      onToast(`Uploaded v${res.uploaded_version} successfully. Approved files remained locked.`, 'ok');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async () => {
    if (!activeReq) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/requests/${activeReq.id}/complete`, { method: 'POST' });
      setActiveReq(res.request);
      onToast('Receipt confirmed. Simulated escrow released to agent.', 'ok');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRate = async (e) => {
    e.preventDefault();
    if (!activeReq) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/requests/${activeReq.id}/rating`, {
        method: 'POST',
        body: ratingForm,
      });
      setActiveReq(res.request);
      onToast('Thank you for rating your facilitator agent.', 'ok');
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDispute = async (e) => {
    e.preventDefault();
    if (!activeReq) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/requests/${activeReq.id}/dispute`, {
        method: 'POST',
        body: disputeForm,
      });
      setActiveReq(res.request);
      setDisputeOpen(false);
      onToast('Dispute opened for Admin review.', 'ok');
      loadAll();
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadCertificate = async (reqObj) => {
    try {
      const url = await fetchCertificatePreviewUrl(reqObj);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err.message, 'error');
    }
  };

  const filteredServices = services.filter((s) => {
    const matchCat = catFilter === 'all' || s.category_slug === catFilter;
    const matchQ = !searchQ.trim() || `${s.name} ${s.department} ${s.code} ${s.description}`.toLowerCase().includes(searchQ.trim().toLowerCase());
    return matchCat && matchQ;
  });

  const actionReqCount = requests.filter((r) => r.stage === 'action_required').length;
  const heldTotal = ledger.filter((t) => ['initiated', 'held'].includes(t.status)).reduce((s, t) => s + t.amount_inr, 0);

  return (
    <div className="container stack" style={{ gap: 20 }}>
      <div className="row-between">
        <div>
          <h1 style={{ fontSize: 24 }}>Citizen Portal</h1>
          <p className="text-sm text-secondary">Browse fee-capped services, track requests across 7 stages, and manage simulated escrow.</p>
        </div>
        <div className="row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('catalog')}>
            <FilePlus2 size={14} /> New Request
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="glass-card kpi-card">
          <div className="kpi-label">My Requests</div>
          <div className="kpi-value mono">{requests.length}</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">Action Required</div>
          <div className="kpi-value mono" style={{ color: actionReqCount > 0 ? 'var(--status-warn)' : 'var(--text-primary)' }}>
            {actionReqCount}
          </div>
          <div className="kpi-sub">Flagged files needing v2</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">Held in Escrow</div>
          <div className="kpi-value mono">{formatINR(heldTotal)}</div>
          <div className="kpi-sub">Simulated protection</div>
        </div>
        <div className="glass-card kpi-card">
          <div className="kpi-label">Issued / Completed</div>
          <div className="kpi-value mono" style={{ color: 'var(--status-ok)' }}>
            {requests.filter((r) => ['issued', 'completed'].includes(r.stage)).length}
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="tabs">
        <button type="button" className={`tab ${tab === 'requests' ? 'active' : ''}`} onClick={() => setTab('requests')}>
          <Layers size={14} /> My Requests ({requests.length})
        </button>
        <button type="button" className={`tab ${tab === 'catalog' ? 'active' : ''}`} onClick={() => setTab('catalog')}>
          <Search size={14} /> Fee-Capped Catalog ({services.length})
        </button>
        <button type="button" className={`tab ${tab === 'escrow' ? 'active' : ''}`} onClick={() => setTab('escrow')}>
          <Wallet size={14} /> Simulated Escrow Ledger ({ledger.length})
        </button>
      </div>

      {/* TAB: MY REQUESTS */}
      {tab === 'requests' && (
        <div className="stack">
          <div className="filter-bar">
            <input
              className="input"
              style={{ flex: '1 1 220px', maxWidth: 320 }}
              placeholder="Search ref ID, service, district..."
              value={reqSearch}
              onChange={(e) => { setReqSearch(e.target.value); setReqPage(1); }}
              aria-label="Search requests"
            />
            <select
              className="select"
              style={{ width: 'auto', minWidth: 165 }}
              value={reqStage}
              onChange={(e) => { setReqStage(e.target.value); setReqPage(1); }}
              aria-label="Filter by stage"
            >
              <option value="all">All Stages</option>
              {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            <label className="row text-xs text-secondary" style={{ cursor: 'pointer', padding: '0 6px' }}>
              <input
                type="checkbox"
                checked={reqOverdue}
                onChange={(e) => { setReqOverdue(e.target.checked); setReqPage(1); }}
              />
              Overdue SLA only
            </label>
          </div>

          {loadError && (
            <div className="error-state" role="alert">
              <span className="text-sm">{loadError}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
                <RefreshCw size={13} /> Retry
              </button>
            </div>
          )}

          {loading ? <SkeletonTable rows={4} /> : requests.length === 0 ? (
            <div className="empty-state stack-sm">
              <div>{reqSearch || reqStage !== 'all' || reqOverdue ? 'No requests match your current filters.' : 'You have not submitted any certificate requests yet.'}</div>
              <div className="row" style={{ justifyContent: 'center' }}>
                {(reqSearch || reqStage !== 'all' || reqOverdue) ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setReqSearch(''); setReqStage('all'); setReqOverdue(false); setReqPage(1); }}>
                    Clear Filters
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('catalog')}>
                    Browse Fee-Capped Catalog
                  </button>
                )}
              </div>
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
                      <th>Escrow</th>
                      <th>Total Fee</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requests.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <span className="mono" style={{ fontWeight: 600, color: 'var(--accent-teal-hover)' }}>{r.ref_id}</span>
                          {r.flagged_doc_count > 0 && (
                            <div className="text-xs" style={{ color: 'var(--status-warn)', marginTop: 2 }}>
                              {r.flagged_doc_count} file flagged
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 500 }}>{r.service_name}</div>
                          <div className="text-xs text-muted">{r.district}</div>
                        </td>
                        <td><StageBadge stage={r.stage} /></td>
                        <td><SlaBadge slaDueAt={r.sla_due_at} stage={r.stage} /></td>
                        <td><EscrowBadge status={r.escrow_status} /></td>
                        <td className="mono">{formatINR(r.total_fee_inr)}</td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openRequestDetail(r.id)}>
                              <Eye size={13} /> Open
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReceiptReq(r)} title="Print QR Receipt">
                              <Receipt size={13} />
                            </button>
                          </div>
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
            </>
          )}
        </div>
      )}

      {/* TAB: FEE-CAPPED CATALOG */}
      {tab === 'catalog' && (
        <div className="stack">
          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <input
              className="input"
              style={{ flex: '1 1 260px', maxWidth: 380 }}
              placeholder="Search income, domicile, birth, EC, RTC..."
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
            />
            <select className="select" style={{ width: 'auto', minWidth: 180 }} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="all">All Categories</option>
              {categories.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
            </select>
          </div>

          {loading ? <SkeletonCards count={6} /> : (
            <div className="catalog-grid">
              {filteredServices.map((svc) => (
                <div key={svc.id} className="glass-card glass-card-interactive stack-sm" style={{ justifyContent: 'space-between' }}>
                  <div className="stack-sm">
                    <div className="row-between">
                      <span className="badge badge-neutral mono">{svc.code}</span>
                      <span className="badge badge-blue mono">{svc.sla_days}d SLA</span>
                    </div>
                    <h3 style={{ fontSize: 16 }}>{svc.name}</h3>
                    <div className="text-xs text-muted">{svc.department}</div>
                    <p className="text-xs text-secondary">{svc.description}</p>
                    <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                      {svc.checklist?.length || 0} checklist documents required
                    </div>
                  </div>
                  <div>
                    <div className="divider" />
                    <div className="fee-row text-xs">
                      <span className="text-secondary">Sample Govt Charge</span>
                      <span className="mono">{formatINR(svc.govt_fee_inr)}</span>
                    </div>
                    <div className="fee-row text-xs">
                      <span className="text-secondary">Capped Agent Fee</span>
                      <span className="mono">{formatINR(svc.max_agent_fee_inr)}</span>
                    </div>
                    <div className="fee-row" style={{ fontWeight: 600, marginBottom: 10 }}>
                      <span>Total Test-Mode Cap</span>
                      <span className="mono" style={{ color: 'var(--accent-teal-hover)' }}>{formatINR(svc.max_total_fee_inr)}</span>
                    </div>
                    <p className="text-xs text-muted">Catalog amounts are sample estimates, not an official fee schedule. Confirm current charges directly with the government department.</p>
                    <button type="button" className="btn btn-primary btn-sm" style={{ width: '100%' }} onClick={() => startWizardWith(svc)}>
                      Start 4-Step Request <ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: ESCROW LEDGER */}
      {tab === 'escrow' && (
        loading ? <SkeletonTable rows={4} /> : ledger.length === 0 ? (
          <div className="empty-state">No simulated escrow entries yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Escrow Ref</th>
                  <th>Request Ref</th>
                  <th>Service</th>
                  <th>Govt Fee</th>
                  <th>Agent Fee</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((tx) => (
                  <tr key={tx.id}>
                    <td className="mono text-xs">{tx.reference_code}</td>
                    <td className="mono text-xs" style={{ color: 'var(--accent-teal-hover)' }}>{tx.ref_id}</td>
                    <td>{tx.service_name}</td>
                    <td className="mono">{formatINR(tx.govt_fee_inr)}</td>
                    <td className="mono">{formatINR(tx.agent_fee_inr)}</td>
                    <td className="mono" style={{ fontWeight: 600 }}>{formatINR(tx.amount_inr)}</td>
                    <td><EscrowBadge status={tx.status} /></td>
                    <td className="text-xs text-muted">{tx.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {/* 4-STEP REQUEST WIZARD MODAL */}
      <Modal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title={selectedService ? `Request: ${selectedService.name}` : 'New Certificate Request'}
        subtitle={selectedService ? `${selectedService.department} · ${selectedService.sla_days}-day SLA` : ''}
        wide
      >
        {selectedService && (
          <div className="stack">
            <div className="wizard-steps">
              {[
                [1, 'Service & Fee Cap'],
                [2, 'Applicant Details'],
                [3, 'Upload Documents'],
                [4, 'Escrow Summary'],
              ].map(([num, label]) => (
                <div key={num} className={`wizard-step ${wizardStep === num ? 'active' : wizardStep > num ? 'done' : ''}`}>
                  <span className="mono" style={{ fontWeight: 600 }}>{num}.</span> {label}
                </div>
              ))}
            </div>

            {wizardStep === 1 && (
              <div className="stack">
                <p className="text-sm text-secondary">{selectedService.description}</p>
                <div className="glass-card">
                  <div className="fee-row"><span>Sample Government Charge</span><span className="mono">{formatINR(selectedService.govt_fee_inr)}</span></div>
                  <div className="fee-row"><span>Maximum Agent Facilitation Fee (Server-Enforced)</span><span className="mono">{formatINR(selectedService.max_agent_fee_inr)}</span></div>
                  <div className="divider" />
                  <div className="fee-row" style={{ fontWeight: 600 }}><span>Total Payable into Simulated Escrow</span><span className="mono" style={{ color: 'var(--accent-teal-hover)' }}>{formatINR(selectedService.max_total_fee_inr)}</span></div>
                  <p className="text-xs text-muted" style={{ marginTop: 8 }}>Sample catalog amount only. Confirm current government charges on the official portal. All payments in this release are simulated/test mode.</p>
                </div>
                <label className="consent-check glass-card" style={{ padding: 14 }}>
                  <input type="checkbox" required checked={privacyConsent} onChange={(e) => setPrivacyConsent(e.target.checked)} />
                  <span>I have reviewed the <a href="#/info/privacy" target="_blank" rel="noreferrer">privacy notice</a>. I consent to using my details and any selected documents for this GovBridge request. This does not submit my application to a government department.</span>
                </label>
                <div className="stack-sm">
                  <div className="text-xs text-muted" style={{ fontWeight: 600 }}>Required Checklist</div>
                  {(selectedService.checklist || []).map((c) => (
                    <div key={c.id} className="row-between glass-card" style={{ padding: '10px 14px' }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>{c.label}</div>
                        <div className="text-xs text-muted">{c.description}</div>
                      </div>
                      <span className={`badge ${c.is_required ? 'badge-teal' : 'badge-neutral'}`}>{c.is_required ? 'Required' : 'Optional'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {wizardStep === 2 && (
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="wiz-name">Applicant Full Name</label>
                  <input id="wiz-name" className="input" required value={wizardForm.applicant_name} onChange={(e) => setWizardForm({ ...wizardForm, applicant_name: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="wiz-phone">Contact Phone</label>
                  <input id="wiz-phone" className="input" required value={wizardForm.applicant_phone} onChange={(e) => setWizardForm({ ...wizardForm, applicant_phone: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="wiz-district">District</label>
                  <select id="wiz-district" className="select" value={wizardForm.district} onChange={(e) => setWizardForm({ ...wizardForm, district: e.target.value })}>
                    {KARNATAKA_DISTRICTS.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="wiz-taluk">Taluk / Ward</label>
                  <input id="wiz-taluk" className="input" value={wizardForm.taluk} onChange={(e) => setWizardForm({ ...wizardForm, taluk: e.target.value })} placeholder="e.g., Bengaluru South" />
                </div>
                <div className="field full">
                  <label htmlFor="wiz-purpose">Purpose</label>
                  <input id="wiz-purpose" className="input" value={wizardForm.purpose} onChange={(e) => setWizardForm({ ...wizardForm, purpose: e.target.value })} placeholder="e.g., Scholarship, Passport, Loan verification" />
                </div>
                <div className="field full">
                  <label htmlFor="wiz-notes">Additional Notes for Facilitator</label>
                  <textarea id="wiz-notes" className="textarea" value={wizardForm.notes} onChange={(e) => setWizardForm({ ...wizardForm, notes: e.target.value })} />
                </div>
                {Array.isArray(selectedService.form_schema) && selectedService.form_schema.map((field) => (
                  <div key={field.name} className="field">
                    <label htmlFor={`dyn-${field.name}`}>
                      {field.label}{field.required ? ' *' : ''}
                    </label>
                    {field.type === 'select' ? (
                      <select
                        id={`dyn-${field.name}`}
                        className="select"
                        required={Boolean(field.required)}
                        value={dynamicFormData[field.name] ?? ''}
                        onChange={(e) => setDynamicFormData((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      >
                        <option value="">Select option...</option>
                        {(field.options || []).map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={`dyn-${field.name}`}
                        type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                        min={field.min}
                        className="input"
                        required={Boolean(field.required)}
                        value={dynamicFormData[field.name] ?? ''}
                        onChange={(e) => setDynamicFormData((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            {wizardStep === 3 && (
              <div className="stack">
                <p className="text-xs text-secondary">Accepted formats: PDF, JPG, PNG, WebP (up to 5 MB per file). Files are private and RBAC-gated.</p>
                {(selectedService.checklist || []).map((c) => (
                  <div key={c.id} className="glass-card row-between" style={{ padding: 14, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 500, fontSize: 13 }}>{c.label}</div>
                      <div className="text-xs text-muted">{c.description}</div>
                    </div>
                    <div className="row">
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) setWizardFiles((prev) => ({ ...prev, [c.doc_type]: f }));
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {wizardStep === 4 && (
              <div className="stack">
                <div className="glass-card stack-sm">
                  <div className="row-between"><strong>{selectedService.name}</strong><span className="badge badge-blue mono">{selectedService.sla_days}d SLA</span></div>
                  <div className="text-sm text-secondary">{wizardForm.applicant_name} · {wizardForm.district}{wizardForm.taluk ? `, ${wizardForm.taluk}` : ''}</div>
                  <div className="divider" />
                  <div className="fee-row"><span>Sample Govt Charge</span><span className="mono">{formatINR(selectedService.govt_fee_inr)}</span></div>
                  <div className="fee-row"><span>Capped Agent Fee</span><span className="mono">{formatINR(selectedService.max_agent_fee_inr)}</span></div>
                  <div className="fee-row" style={{ fontWeight: 700, fontSize: 15 }}><span>Simulated Escrow Hold</span><span className="mono" style={{ color: 'var(--accent-teal-hover)' }}>{formatINR(selectedService.max_total_fee_inr)}</span></div>
                </div>
                <p className="text-xs text-muted">
                  Fees are recalculated server-side upon submission. Simulated escrow transitions Initiated → Held until you confirm certificate receipt.
                </p>
              </div>
            )}

            <div className="row-between" style={{ paddingTop: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={() => (wizardStep > 1 ? setWizardStep((s) => s - 1) : setWizardOpen(false))}>
                <ArrowLeft size={14} /> {wizardStep === 1 ? 'Cancel' : 'Back'}
              </button>
              {wizardStep < 4 ? (
                <button type="button" className="btn btn-primary" disabled={wizardStep === 1 && !privacyConsent} onClick={() => setWizardStep((s) => s + 1)}>
                  Next Step <ArrowRight size={14} />
                </button>
              ) : (
                <button type="button" className="btn btn-primary" disabled={submitting} onClick={handleWizardSubmit}>
                  <CheckCircle2 size={14} /> {submitting ? 'Submitting...' : 'Submit & Hold Simulated Escrow'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* REQUEST DETAIL MODAL */}
      <Modal
        open={Boolean(activeReq)}
        onClose={() => setActiveReq(null)}
        title={activeReq ? `${activeReq.ref_id} — ${activeReq.service_name}` : ''}
        subtitle={activeReq ? `${activeReq.department} · ${activeReq.district}` : ''}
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
              <div className="row">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReceiptReq(activeReq)}>
                  <Receipt size={13} /> Print QR Receipt
                </button>
                {activeReq.certificate_file_path && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => handleDownloadCertificate(activeReq)}>
                    <Download size={13} /> Certificate PDF
                  </button>
                )}
              </div>
            </div>

            <StageTracker stage={activeReq.stage} />

            {/* Action Required Banner for single-doc v2 re-upload */}
            {activeReq.documents?.some((d) => d.is_latest && d.status === 'flagged') && (
              <div className="glass-card" style={{ borderColor: 'rgba(245, 158, 11, 0.45)', background: 'var(--status-warn-soft)' }}>
                <div className="row" style={{ color: 'var(--status-warn)', fontWeight: 600, marginBottom: 8 }}>
                  <AlertTriangle size={16} /> Action Required: Re-upload flagged file(s) as v2
                </div>
                <p className="text-xs text-secondary" style={{ marginBottom: 10 }}>
                  Already approved files stay locked and verified — you only need to replace the flagged document below.
                </p>
                <div className="stack-sm">
                  {activeReq.documents.filter((d) => d.is_latest && d.status === 'flagged').map((d) => (
                    <div key={d.id} className="row-between glass-card" style={{ padding: '10px 14px' }}>
                      <div>
                        <strong className="text-sm">{d.checklist_label || d.doc_type} (v{d.version})</strong>
                        <div className="text-xs" style={{ color: 'var(--status-warn)' }}>{d.reviewer_note}</div>
                      </div>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => { setReuploadDoc(d); setReuploadFile(null); }}>
                        <Upload size={13} /> Upload v{d.version + 1}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Document Status Summary */}
            <div className="stack-sm">
              <div className="row-between">
                <h4 style={{ fontSize: 14 }}>Uploaded Documents & Versions</h4>
                <span className="text-xs text-muted"><Lock size={11} style={{ verticalAlign: 'middle' }} /> Approved files are locked</span>
              </div>
              <DocWorkbench documents={activeReq.documents || []} canReview={false} />
            </div>

            {/* Govt Ack & Fee Metadata */}
            <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
              <div className="glass-card" style={{ padding: 12 }}>
                <div className="text-xs text-muted">Govt Ack Number</div>
                <div className="mono text-sm">{activeReq.govt_ack_number || 'Pending'}</div>
              </div>
              <div className="glass-card" style={{ padding: 12 }}>
                <div className="text-xs text-muted">Certificate Number</div>
                <div className="mono text-sm">{activeReq.certificate_number || 'Pending'}</div>
              </div>
              <div className="glass-card" style={{ padding: 12 }}>
                <div className="text-xs text-muted">Assigned Agent</div>
                <div className="text-sm">{activeReq.agent_name || 'In Marketplace'}</div>
              </div>
              <div className="glass-card" style={{ padding: 12 }}>
                <div className="text-xs text-muted">Total ({t('testMoneyLabel')})</div>
                <div className="mono text-sm">{formatINR(activeReq.total_fee_inr)}</div>
              </div>
            </div>

            {(() => {
              const next = getNextAction(activeReq, 'citizen');
              return (
                <NextActionBanner
                  statusLabel={next.statusLabel}
                  whoActsNext={next.whoActsNext}
                  hint={next.hint}
                  tone={next.tone}
                  ctaLabel={next.ctaAction === 'complete' ? next.ctaLabel : null}
                  onAction={next.ctaAction === 'complete' ? handleComplete : null}
                  disabled={busy}
                />
              );
            })()}

            <MessageThread requestId={activeReq.id} currentUser={user} onToast={onToast} />

            {/* Confirm Completion / Test Payment Release */}
            {activeReq.stage === 'issued' && (
              <div className="glass-card row-between" style={{ borderColor: 'rgba(13, 148, 136, 0.45)' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Certificate Issued</div>
                  <div className="text-xs text-secondary">Confirm receipt to complete this request ({t('testMoneyLabel')}).</div>
                </div>
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={handleComplete}>
                  <CheckCircle2 size={14} /> Confirm & Complete
                </button>
              </div>
            )}

            {/* Rating */}
            {['issued', 'completed'].includes(activeReq.stage) && (
              <div className="glass-card stack-sm">
                <h4 style={{ fontSize: 14 }}>Agent Rating</h4>
                {activeReq.rating ? (
                  <div className="row-between">
                    <div className="row">
                      <span className="badge badge-ok mono">{activeReq.rating.score} / 5</span>
                      <span className="text-sm text-secondary">{activeReq.rating.comment || 'No comment provided.'}</span>
                    </div>
                    <span className="text-xs text-muted">{formatDate(activeReq.rating.created_at)}</span>
                  </div>
                ) : (
                  <form className="stack-sm" onSubmit={handleRate}>
                    <div className="row">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={`btn btn-sm ${ratingForm.score >= n ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setRatingForm({ ...ratingForm, score: n })}
                        >
                          <Star size={13} /> {n}
                        </button>
                      ))}
                    </div>
                    <div className="row">
                      <input className="input" placeholder="Short feedback on turnaround and clarity..." value={ratingForm.comment} onChange={(e) => setRatingForm({ ...ratingForm, comment: e.target.value })} />
                      <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Submit Rating</button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Dispute Section */}
            <div className="row-between">
              <div className="text-xs text-muted">
                Last updated {formatDateTime(activeReq.updated_at)}
                {activeReq.disputes?.length > 0 && ` · ${activeReq.disputes.length} dispute record(s)`}
              </div>
              {activeReq.open_dispute_count === 0 && (
                <button type="button" className="btn btn-danger btn-sm" onClick={() => setDisputeOpen(true)}>
                  <AlertTriangle size={13} /> Open Dispute
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* V2 RE-UPLOAD MODAL */}
      <Modal
        open={Boolean(reuploadDoc)}
        onClose={() => setReuploadDoc(null)}
        title={reuploadDoc ? `Re-upload ${reuploadDoc.checklist_label || reuploadDoc.doc_type}` : ''}
        subtitle={reuploadDoc ? `Uploading version v${reuploadDoc.version + 1} · Previously approved files stay locked` : ''}
      >
        <form className="stack" onSubmit={handleReupload}>
          {reuploadDoc?.reviewer_note && (
            <div className="glass-card text-sm" style={{ color: 'var(--status-warn)' }}>
              Reviewer Note: {reuploadDoc.reviewer_note}
            </div>
          )}
          <div className="field">
            <label htmlFor="v2-file">Select corrected PDF or image (max 5 MB)</label>
            <input id="v2-file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setReuploadFile(e.target.files?.[0] || null)} />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setReuploadDoc(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !reuploadFile}>
              <Upload size={14} /> Upload v{(reuploadDoc?.version || 1) + 1}
            </button>
          </div>
        </form>
      </Modal>

      {/* DISPUTE MODAL */}
      <Modal open={disputeOpen} onClose={() => setDisputeOpen(false)} title="Open Dispute for Review" subtitle="Escalates this request to the Admin refund desk.">
        <form className="stack" onSubmit={handleDispute}>
          <div className="field">
            <label htmlFor="disp-reason">Reason</label>
            <select id="disp-reason" className="select" value={disputeForm.reason} onChange={(e) => setDisputeForm({ ...disputeForm, reason: e.target.value })}>
              <option>SLA delay</option>
              <option>Unresponsive facilitator</option>
              <option>Incorrect government submission</option>
              <option>Request refund before filing</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="disp-desc">Details</label>
            <textarea id="disp-desc" className="textarea" required value={disputeForm.description} onChange={(e) => setDisputeForm({ ...disputeForm, description: e.target.value })} placeholder="Describe the issue clearly for Admin review..." />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setDisputeOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-danger" disabled={busy}>Submit Dispute</button>
          </div>
        </form>
      </Modal>

      <ReceiptModal open={Boolean(receiptReq)} onClose={() => setReceiptReq(null)} request={receiptReq} />
    </div>
  );
}
