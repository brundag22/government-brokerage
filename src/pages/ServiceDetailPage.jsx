import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, FileText, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { formatINR } from '../lib/format.js';
import { useI18n } from '../lib/i18n.jsx';
import { NextActionBanner } from '../components/NextActionBanner.jsx';

export function ServiceDetailPage({ serviceKey, user, onBack, onStartApply }) {
  const { t } = useI18n();
  const [service, setService] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const serviceLabel = `${service?.name || ''} ${service?.code || ''}`.toLowerCase();
  const officialRoute = /rtc|land|survey|mutation|khata/.test(serviceLabel)
    ? { label: 'Karnataka Land Records official portal', url: 'https://landrecords.karnataka.gov.in/' }
    : /income|caste|domicile|residence|nadakacheri/.test(serviceLabel)
      ? { label: 'Nadakacheri official portal', url: 'https://nadakacheri.karnataka.gov.in/ajsk' }
      : { label: 'Seva Sindhu official service directory', url: 'https://sevasindhu.karnataka.gov.in/Sevasindhu/DepartmentServices' };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiRequest(`/api/catalog/services/${encodeURIComponent(serviceKey)}`)
      .then((d) => {
        if (active) setService(d.service);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Service could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [serviceKey]);

  return (
    <div className="container stack" style={{ maxWidth: 860 }}>
      <div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          <ArrowLeft size={14} /> {t('backToCatalog')}
        </button>
      </div>

      {loading ? (
        <div className="glass-card stack">
          <div className="skeleton" style={{ height: 28, width: '55%' }} />
          <div className="skeleton" style={{ height: 18, width: '80%' }} />
          <div className="skeleton" style={{ height: 120 }} />
        </div>
      ) : error || !service ? (
        <div className="error-state">
          <span className="text-sm">{error || 'Service not found.'}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>{t('backToCatalog')}</button>
        </div>
      ) : (
        <div className="stack">
          <div className="glass-elevated stack" style={{ padding: 24 }}>
            <div className="row-between">
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="badge badge-neutral mono">{service.code}</span>
                <span className={`badge ${service.is_verified_data ? 'badge-ok' : 'badge-warn'}`}>
                  {service.is_verified_data ? t('verifiedBadge') : t('sampleBadge')}
                </span>
              </div>
              <span className="badge badge-blue mono">
                <Clock size={12} /> {service.sla_days}d est.
              </span>
            </div>

            <div>
              <h1 style={{ fontSize: 24 }}>{service.name}</h1>
              <p className="text-sm text-muted" style={{ marginTop: 4 }}>{service.department}</p>
            </div>
            <p className="text-sm text-secondary">{service.description}</p>
            <div className="official-route-note">
              <strong>Apply through the official government route</strong>
              <p>This link opens an official service portal directory. Confirm that it covers this specific service and check its current requirements.</p>
              <a href={officialRoute.url} target="_blank" rel="noreferrer">{officialRoute.label} <ArrowRight size={14} /></a>
            </div>

            <NextActionBanner
              statusLabel="Ready to apply"
              whoActsNext={user ? 'You (Citizen)' : 'You (Sign in first)'}
              hint={t('nonGovBanner')}
              ctaLabel={user ? t('startApplication') : t('signIn')}
              onAction={() => onStartApply(service)}
              tone="info"
            />
          </div>

          <div className="form-grid">
            <div className="glass-card stack-sm">
              <h2 style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={15} color="var(--accent-teal-hover)" /> {t('eligibility')}
              </h2>
              <p className="text-sm text-secondary">
                {service.eligibility_text || 'SAMPLE (Unverified): Confirm official eligibility requirements on your state government portal.'}
              </p>
            </div>

            <div className="glass-card stack-sm">
              <h2 style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Clock size={15} color="var(--accent-blue-hover)" /> {t('estimatedTimeline')}
              </h2>
              <p className="text-sm text-secondary">
                {service.timeline_note || `SAMPLE estimate: ~${service.sla_days} working days after all documents are approved.`}
              </p>
            </div>
          </div>

          <div className="glass-card stack-sm">
            <h2 style={{ fontSize: 15 }}>{t('feeBreakdown')} ({t('testMoneyLabel')})</h2>
            <div className="fee-row">
              <span className="text-secondary">Sample Government Fee</span>
              <span className="mono">{formatINR(service.govt_fee_inr)}</span>
            </div>
            <div className="fee-row">
              <span className="text-secondary">Max Agent Facilitation Fee (Capped)</span>
              <span className="mono">{formatINR(service.max_agent_fee_inr)}</span>
            </div>
            <div className="divider" />
            <div className="fee-row" style={{ fontWeight: 700, fontSize: 15 }}>
              <span>Total Test-Mode Cap</span>
              <span className="mono" style={{ color: 'var(--accent-teal-hover)' }}>
                {formatINR(service.govt_fee_inr + service.max_agent_fee_inr)}
              </span>
            </div>
            <p className="text-xs text-muted" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <ShieldAlert size={13} /> Catalog figures are estimates, not an authoritative fee schedule. Confirm charges through the linked official portal. Payments are simulated/test-mode only.
            </p>
          </div>

          <div className="glass-card stack-sm">
            <h2 style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
              <FileText size={15} color="var(--accent-teal-hover)" /> {t('documentsNeeded')}
            </h2>
            {(service.checklist || []).map((c) => (
              <div key={c.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border-hairline)' }}>
                <div>
                  <div style={{ fontWeight: 500, fontSize: 13 }}>{c.label}</div>
                  {c.description && <div className="text-xs text-muted">{c.description}</div>}
                </div>
                <span className={`badge ${c.is_required ? 'badge-teal' : 'badge-neutral'}`}>
                  {c.is_required ? 'Required' : 'Optional'}
                </span>
              </div>
            ))}
          </div>

          {Array.isArray(service.form_schema) && service.form_schema.length > 0 && (
            <div className="glass-card stack-sm">
              <h2 style={{ fontSize: 15 }}>Application Form Fields</h2>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                {service.form_schema.map((f) => (
                  <span key={f.name} className="badge badge-neutral">
                    {f.label}{f.required ? ' *' : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary" onClick={() => onStartApply(service)}>
              {user ? t('startApplication') : t('signIn')} <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
