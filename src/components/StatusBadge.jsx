import React from 'react';
import { STAGE_META, stageBadgeClass, escrowBadgeClass, formatSlaRemaining } from '../lib/format.js';

export function StageBadge({ stage }) {
  const meta = STAGE_META[stage] || { label: stage };
  return <span className={`badge ${stageBadgeClass(stage)}`}>{meta.label}</span>;
}

export function EscrowBadge({ status }) {
  const label = status
    ? status.split('_').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ')
    : 'Initiated';
  return <span className={`badge ${escrowBadgeClass(status)}`}>{label}</span>;
}

export function KycBadge({ status }) {
  if (status === 'verified') return <span className="badge badge-ok">Verified</span>;
  if (status === 'rejected') return <span className="badge badge-danger">Rejected</span>;
  return <span className="badge badge-warn">Pending KYC</span>;
}

export function DocStatusBadge({ status }) {
  if (status === 'approved') return <span className="badge badge-ok">Approved</span>;
  if (status === 'flagged') return <span className="badge badge-warn">Flagged</span>;
  return <span className="badge badge-blue">Pending</span>;
}

export function SlaBadge({ slaDueAt, stage }) {
  const info = formatSlaRemaining(slaDueAt, stage);
  const cls = info.tone === 'danger' ? 'badge-danger' : info.tone === 'warn' ? 'badge-warn' : 'badge-ok';
  return <span className={`badge mono ${cls}`}>{info.label}</span>;
}
