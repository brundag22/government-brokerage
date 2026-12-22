export const STAGES = [
  { key: 'submitted', label: 'Submitted', short: 'Submitted', desc: 'Request logged & simulated escrow held' },
  { key: 'assigned', label: 'Assigned', short: 'Assigned', desc: 'Verified agent claimed request' },
  { key: 'doc_review', label: 'Doc Review', short: 'Review', desc: 'Agent verifying uploaded files' },
  { key: 'action_required', label: 'Action Required', short: 'Action Req.', desc: 'Flagged file awaiting v2 re-upload' },
  { key: 'govt_processing', label: 'Govt Processing', short: 'Govt Portal', desc: 'Submitted with Govt Ack No.' },
  { key: 'issued', label: 'Issued', short: 'Issued', desc: 'Certificate PDF uploaded' },
  { key: 'completed', label: 'Completed', short: 'Completed', desc: 'Confirmed & escrow released' },
];

export const STAGE_META = Object.fromEntries(STAGES.map((s, i) => [s.key, { ...s, index: i }]));

export const KARNATAKA_DISTRICTS = [
  'Bengaluru Urban',
  'Bengaluru Rural',
  'Mysuru',
  'Dakshina Kannada (Mangaluru)',
  'Dharwad (Hubballi)',
  'Belagavi',
  'Shivamogga',
  'Tumakuru',
  'Udupi',
  'Kalaburagi',
  'Ballari',
  'Hassan',
  'Mandya',
  'Kodagu',
  'Kolar',
];

export function formatINR(amount) {
  const n = Number(amount || 0);
  return `₹${n.toLocaleString('en-IN')}`;
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso.replace(' ', 'T') + (iso.includes('Z') || iso.includes('+') || iso.includes('T') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso.replace(' ', 'T') + (iso.includes('Z') || iso.includes('+') || iso.includes('T') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatSlaRemaining(slaDueAt, stage) {
  if (['issued', 'completed'].includes(stage)) {
    return { label: 'Closed', tone: 'ok', overdue: false };
  }
  const due = new Date(slaDueAt).getTime();
  const diffMs = due - Date.now();
  const absHours = Math.floor(Math.abs(diffMs) / 3600000);
  const days = Math.floor(absHours / 24);
  const hours = absHours % 24;

  if (diffMs < 0) {
    return {
      label: days > 0 ? `${days}d ${hours}h overdue` : `${hours}h overdue`,
      tone: 'danger',
      overdue: true,
    };
  }
  if (absHours <= 24) {
    return { label: `${absHours}h left`, tone: 'warn', overdue: false };
  }
  return { label: `${days}d ${hours}h left`, tone: 'ok', overdue: false };
}

export function stageBadgeClass(stage) {
  switch (stage) {
    case 'completed': return 'badge-ok';
    case 'issued': return 'badge-teal';
    case 'govt_processing': return 'badge-blue';
    case 'action_required': return 'badge-warn';
    case 'doc_review': return 'badge-info';
    case 'assigned': return 'badge-blue';
    default: return 'badge-neutral';
  }
}

export function escrowBadgeClass(status) {
  switch (status) {
    case 'released': return 'badge-ok';
    case 'held': return 'badge-blue';
    case 'refunded': return 'badge-danger';
    case 'partially_refunded': return 'badge-warn';
    default: return 'badge-warn';
  }
}
