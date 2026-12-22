import { Router } from 'express';
import { db } from '../db.js';
import { authenticate, requireRole, requireVerifiedAgent } from '../middleware/auth.js';
import { writeAudit } from '../utils/audit.js';

const router = Router();

// Get or update agent KYC profile
router.get('/profile', authenticate, requireRole('agent'), (req, res) => {
  const profile = db
    .prepare('SELECT * FROM agent_profiles WHERE user_id = ?')
    .get(req.user.id);
  res.json({ profile });
});

router.post('/kyc', authenticate, requireRole('agent'), (req, res) => {
  const licenseId = String(req.body?.license_id || '').trim();
  const district = String(req.body?.district || req.user.district || '').trim();
  const serviceAreas = String(req.body?.service_areas || district).trim();
  const bio = String(req.body?.bio || '').trim();

  if (licenseId.length < 4) {
    return res.status(400).json({ error: 'Valid license / facilitator ID is required.' });
  }
  if (!district) {
    return res.status(400).json({ error: 'Primary operating district is required.' });
  }

  const existing = db.prepare('SELECT id FROM agent_profiles WHERE user_id = ?').get(req.user.id);
  if (existing) {
    db.prepare(`
      UPDATE agent_profiles
      SET license_id = ?, district = ?, service_areas = ?, bio = ?, kyc_status = 'pending', kyc_notes = ''
      WHERE user_id = ?
    `).run(licenseId, district, serviceAreas, bio, req.user.id);
  } else {
    db.prepare(`
      INSERT INTO agent_profiles (user_id, license_id, district, service_areas, bio, kyc_status)
      VALUES (?, ?, ?, ?, ?, 'pending')
    `).run(req.user.id, licenseId, district, serviceAreas, bio);
  }

  const profile = db.prepare('SELECT * FROM agent_profiles WHERE user_id = ?').get(req.user.id);
  writeAudit({
    actor: req.user,
    action: 'AGENT_KYC_SUBMITTED',
    entityType: 'agent_profile',
    entityId: profile.id,
    details: { license_id: licenseId, district },
    req,
  });

  res.json({ profile });
});

// Open request marketplace (verified agents only)
router.get('/marketplace', authenticate, requireVerifiedAgent, (req, res) => {
  const district = String(req.query?.district || '').trim();
  const serviceId = req.query?.service_id ? Number(req.query.service_id) : null;

  let sql = `
    SELECT
      r.id, r.ref_id, r.district, r.taluk, r.stage, r.govt_fee_inr, r.agent_fee_inr,
      r.total_fee_inr, r.sla_due_at, r.submitted_at,
      s.id AS service_id, s.name AS service_name, s.code AS service_code, s.department, s.sla_days,
      (SELECT COUNT(*) FROM request_documents d WHERE d.request_id = r.id AND d.is_latest = 1) AS doc_count
    FROM requests r
    JOIN services s ON s.id = r.service_id
    WHERE r.agent_id IS NULL AND r.stage = 'submitted'
  `;
  const params = [];

  if (district && district !== 'all') {
    sql += ' AND r.district = ?';
    params.push(district);
  }
  if (serviceId) {
    sql += ' AND r.service_id = ?';
    params.push(serviceId);
  }

  sql += ' ORDER BY r.sla_due_at ASC';
  const requests = db.prepare(sql).all(...params);
  res.json({ requests });
});

// Earnings summary & escrow ledger for verified agent
router.get('/earnings', authenticate, requireRole('agent'), (req, res) => {
  const summary = db.prepare(`
    SELECT
      COALESCE(SUM(
        CASE
          WHEN e.status = 'released' THEN e.agent_fee_inr
          WHEN e.status = 'partially_refunded' THEN MAX(0, e.agent_fee_inr - e.refund_amount_inr)
          ELSE 0
        END
      ), 0) AS released_inr,
      COALESCE(SUM(CASE WHEN e.status IN ('initiated', 'held') THEN e.agent_fee_inr ELSE 0 END), 0) AS held_inr,
      COALESCE(SUM(e.refund_amount_inr), 0) AS refunded_inr,
      COUNT(*) AS total_jobs
    FROM escrow_transactions e
    WHERE e.payee_id = ?
  `).get(req.user.id);

  const ledger = db.prepare(`
    SELECT e.*, r.ref_id, r.stage, r.district, s.name AS service_name
    FROM escrow_transactions e
    JOIN requests r ON r.id = e.request_id
    JOIN services s ON s.id = r.service_id
    WHERE e.payee_id = ?
    ORDER BY e.id DESC
  `).all(req.user.id);

  const profile = db.prepare('SELECT avg_rating, completed_count, kyc_status FROM agent_profiles WHERE user_id = ?').get(req.user.id);

  res.json({ summary, ledger, profile });
});

export default router;
