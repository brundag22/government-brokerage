import { Router } from 'express';
import QRCode from 'qrcode';
import { db } from '../db.js';

const router = Router();

// PII-free public Ref ID verification
router.get('/verify/:refId', (req, res) => {
  const refId = String(req.params.refId || '').trim().toUpperCase();
  if (!refId) {
    return res.status(400).json({ error: 'Reference ID is required.' });
  }

  const row = db
    .prepare(`
      SELECT
        r.ref_id,
        r.stage,
        r.district,
        r.govt_ack_number,
        r.certificate_number,
        r.submitted_at,
        r.assigned_at,
        r.issued_at,
        r.completed_at,
        r.sla_due_at,
        s.name AS service_name,
        s.code AS service_code,
        s.department,
        (SELECT status FROM escrow_transactions e WHERE e.request_id = r.id ORDER BY e.id DESC LIMIT 1) AS escrow_status
      FROM requests r
      JOIN services s ON s.id = r.service_id
      WHERE UPPER(r.ref_id) = ?
    `)
    .get(refId);

  if (!row) {
    return res.status(404).json({ error: `No record found for Reference ID ${refId}.` });
  }

  // Mask certificate/ack numbers slightly if present while remaining verifiable
  const maskMid = (val) => {
    if (!val) return '';
    const visibleSuffix = val.length > 2 ? val.slice(-2) : '';
    return `${'*'.repeat(Math.max(3, val.length - visibleSuffix.length))}${visibleSuffix}`;
  };

  res.json({
    verified: true,
    record: {
      ref_id: row.ref_id,
      service_name: row.service_name,
      service_code: row.service_code,
      department: row.department,
      district: row.district,
      stage: row.stage,
      escrow_status: row.escrow_status || 'held',
      govt_ack_masked: maskMid(row.govt_ack_number),
      certificate_ref_masked: maskMid(row.certificate_number),
      submitted_at: row.submitted_at,
      assigned_at: row.assigned_at,
      issued_at: row.issued_at,
      completed_at: row.completed_at,
      sla_due_at: row.sla_due_at,
      pii_notice: 'Public verification exposes status metadata only. Applicant identity and documents are strictly protected.',
    },
  });
});

router.get('/qr/:refId', async (req, res) => {
  try {
    const refId = String(req.params.refId || '').trim().toUpperCase();
    const payload = `GOVBRIDGE:${refId}`;
    const svg = await QRCode.toString(payload, {
      type: 'svg',
      margin: 1,
      width: 180,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(svg);
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate QR code' });
  }
});

router.get('/stats', (_req, res) => {
  const stats = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM services WHERE is_active = 1) AS active_services,
      (SELECT COUNT(*) FROM requests) AS total_requests,
      (SELECT COUNT(*) FROM requests WHERE stage IN ('issued', 'completed')) AS issued_count,
      (SELECT COUNT(*) FROM agent_profiles WHERE kyc_status = 'verified') AS verified_agents
  `).get();
  res.json({ stats });
});

export default router;
