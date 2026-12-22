import React, { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { Modal } from './Modal.jsx';
import { fetchQrSvg } from '../lib/api.js';
import { formatDateTime, formatINR, STAGE_META } from '../lib/format.js';

export function ReceiptModal({ open, onClose, request }) {
  const [qrSvg, setQrSvg] = useState('');

  useEffect(() => {
    let active = true;
    if (open && request?.ref_id) {
      fetchQrSvg(request.ref_id).then((svg) => {
        if (active) setQrSvg(svg);
      });
    }
    return () => { active = false; };
  }, [open, request?.ref_id]);

  if (!request) return null;

  return (
    <Modal open={open} onClose={onClose} title="Acknowledgement Receipt" subtitle={`Reference ${request.ref_id}`}>
      <div className="printable-receipt receipt-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, borderBottom: '2px solid #0f172a', paddingBottom: 14 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em', color: '#0f172a' }}>GovBridge</div>
            <div className="receipt-muted">Civic Certificate Facilitation Receipt</div>
            <div className="mono" style={{ marginTop: 8, fontSize: 15, fontWeight: 600, color: '#0d9488' }}>
              {request.ref_id}
            </div>
          </div>
          <div style={{ width: 112, height: 112, flexShrink: 0 }} dangerouslySetInnerHTML={{ __html: qrSvg }} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 16, fontSize: 13 }}>
          <div>
            <div className="receipt-muted">Service</div>
            <div style={{ fontWeight: 600 }}>{request.service_name}</div>
            <div className="receipt-muted">{request.department}</div>
          </div>
          <div>
            <div className="receipt-muted">Applicant</div>
            <div style={{ fontWeight: 600 }}>{request.applicant_name}</div>
            <div className="receipt-muted">{request.district}{request.taluk ? `, ${request.taluk}` : ''}</div>
          </div>
          <div>
            <div className="receipt-muted">Current Stage</div>
            <div style={{ fontWeight: 600 }}>{STAGE_META[request.stage]?.label || request.stage}</div>
          </div>
          <div>
            <div className="receipt-muted">Submitted At</div>
            <div className="mono">{formatDateTime(request.submitted_at)}</div>
          </div>
          {request.govt_ack_number && (
            <div>
              <div className="receipt-muted">Govt Ack Number</div>
              <div className="mono" style={{ fontWeight: 600 }}>{request.govt_ack_number}</div>
            </div>
          )}
          {request.certificate_number && (
            <div>
              <div className="receipt-muted">Certificate Number</div>
              <div className="mono" style={{ fontWeight: 600 }}>{request.certificate_number}</div>
            </div>
          )}
        </div>

        <div style={{ marginTop: 18, padding: 14, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
            <span>Statutory Government Fee</span>
            <span className="mono">{formatINR(request.govt_fee_inr)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
            <span>Capped Agent Facilitation Fee</span>
            <span className="mono">{formatINR(request.agent_fee_inr)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 700, borderTop: '1px solid #cbd5e1', paddingTop: 6 }}>
            <span>Total Simulated Escrow</span>
            <span className="mono">{formatINR(request.total_fee_inr)}</span>
          </div>
        </div>

        <div className="receipt-muted" style={{ marginTop: 14, lineHeight: 1.4 }}>
          Scan the QR code or enter <strong>{request.ref_id}</strong> on the GovBridge Public Verification page for PII-free status confirmation. Simulated escrow only; not affiliated with any government agency.
        </div>
      </div>

      <div className="row no-print" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          <Printer size={15} /> Print / Save PDF
        </button>
      </div>
    </Modal>
  );
}
