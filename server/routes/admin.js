import { Router } from 'express';
import xlsx from 'node-xlsx';
import { db, withTransaction } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { writeAudit, createNotification } from '../utils/audit.js';
import { isFinalizedEscrow, isRequestLocked } from '../utils/workflow.js';
import { insertCatalogPreset } from './setup.js';

const router = Router();

// All admin routes require admin role
router.use(authenticate, requireRole('admin'));

function handleHttpError(res, err) {
  if (err?.status) {
    return res.status(err.status).json({ error: err.message });
  }
  throw err;
}

router.get('/data-deletion-requests', (_req, res) => {
  const requests = db.prepare('SELECT id, user_id, requester_name, requester_email, reason, status, resolution_note, created_at, resolved_at FROM data_deletion_requests ORDER BY created_at DESC LIMIT 200').all();
  res.json({ requests });
});

router.patch('/data-deletion-requests/:id', (req, res) => {
  const status = String(req.body?.status || '').trim();
  const note = String(req.body?.resolution_note || '').trim().slice(0, 1000);
  if (!['reviewing', 'completed', 'declined'].includes(status)) return res.status(400).json({ error: 'Choose a valid review status.' });
  const current = db.prepare('SELECT id, user_id FROM data_deletion_requests WHERE id = ?').get(req.params.id);
  if (!current) return res.status(404).json({ error: 'Deletion request not found.' });
  db.prepare("UPDATE data_deletion_requests SET status = ?, resolution_note = ?, resolved_at = CASE WHEN ? IN ('completed', 'declined') THEN datetime('now') ELSE NULL END WHERE id = ?")
    .run(status, note, status, current.id);
  writeAudit({ actor: req.user, action: 'DATA_DELETION_REQUEST_REVIEWED', entityType: 'data_deletion_request', entityId: current.id, details: { status }, req, strict: true });
  res.json({ ok: true, id: current.id, status });
});

// 3 Chart.js analytics dashboard datasets + KPI overview
router.get('/analytics', (_req, res) => {
  const kpis = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM requests) AS total_requests,
      (SELECT COUNT(*) FROM requests WHERE stage NOT IN ('completed')) AS active_requests,
      (SELECT COUNT(*) FROM requests WHERE stage IN ('issued', 'completed')) AS issued_requests,
      (SELECT COUNT(*) FROM agent_profiles WHERE kyc_status = 'pending') AS pending_kyc,
      (SELECT COUNT(*) FROM disputes WHERE status IN ('open', 'under_review')) AS open_disputes,
      (SELECT COALESCE(SUM(amount_inr - refund_amount_inr), 0) FROM escrow_transactions WHERE status IN ('held', 'released', 'partially_refunded')) AS escrow_volume_inr,
      (SELECT COALESCE(SUM(
        CASE
          WHEN status = 'released' THEN agent_fee_inr
          WHEN status = 'partially_refunded' THEN MAX(0, agent_fee_inr - refund_amount_inr)
          ELSE 0
        END
      ), 0) FROM escrow_transactions) AS released_fees_inr,
      (SELECT COALESCE(SUM(refund_amount_inr), 0) FROM escrow_transactions) AS refunded_inr
  `).get();

  const byStage = db.prepare(`
    SELECT stage, COUNT(*) AS count
    FROM requests
    GROUP BY stage
  `).all();

  const byCategory = db.prepare(`
    SELECT
      c.name AS category,
      COUNT(r.id) AS total,
      SUM(CASE WHEN r.stage IN ('issued', 'completed') THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN r.stage NOT IN ('issued', 'completed') AND datetime(r.sla_due_at) < datetime('now') THEN 1 ELSE 0 END) AS overdue
    FROM service_categories c
    LEFT JOIN services s ON s.category_id = c.id
    LEFT JOIN requests r ON r.service_id = s.id
    GROUP BY c.id
    ORDER BY total DESC
  `).all();

  const volumeTrend = db.prepare(`
    SELECT
      substr(created_at, 1, 10) AS day,
      SUM(amount_inr - refund_amount_inr) AS total_inr,
      SUM(govt_fee_inr) AS govt_inr,
      SUM(agent_fee_inr) AS agent_inr,
      SUM(refund_amount_inr) AS refunded_inr,
      COUNT(*) AS tx_count
    FROM escrow_transactions
    GROUP BY substr(created_at, 1, 10)
    ORDER BY day ASC
    LIMIT 14
  `).all();

  res.json({ kpis, byStage, byCategory, volumeTrend });
});

// Load optional starter catalog preset (services/checklists only)
router.post('/catalog/load-preset', (req, res) => {
  const added = withTransaction(() => {
    const count = insertCatalogPreset();
    writeAudit({
      actor: req.user,
      action: 'CATALOG_PRESET_LOADED',
      entityType: 'service',
      entityId: 'preset',
      details: { services_added: count },
      req,
      strict: true,
    });
    return count;
  });
  res.json({ services_added: added });
});

// Admin list all services (including inactive)
router.get('/services', (_req, res) => {
  const categories = db.prepare('SELECT * FROM service_categories ORDER BY sort_order ASC, name ASC').all();
  const services = db
    .prepare(`
      SELECT s.*, c.name AS category_name, c.slug AS category_slug
      FROM services s
      JOIN service_categories c ON c.id = s.category_id
      ORDER BY c.sort_order ASC, s.name ASC
    `)
    .all();
  const chkStmt = db.prepare(
    'SELECT * FROM service_checklist_items WHERE service_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC'
  );
  for (const s of services) {
    s.checklist = chkStmt.all(s.id);
  }
  res.json({ categories, services });
});

router.post('/categories', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim();
  if (!name) return res.status(400).json({ error: 'Category name is required.' });
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  try {
    const category = withTransaction(() => {
      const info = db.prepare('INSERT INTO service_categories (name, slug, description) VALUES (?, ?, ?)').run(name, slug, description);
      const created = db.prepare('SELECT * FROM service_categories WHERE id = ?').get(info.lastInsertRowid);
      writeAudit({ actor: req.user, action: 'CATEGORY_CREATED', entityType: 'service_category', entityId: created.id, details: { name }, req, strict: true });
      return created;
    });
    res.status(201).json({ category });
  } catch {
    res.status(409).json({ error: 'Category with this name or slug already exists.' });
  }
});

router.post('/services', (req, res) => {
  const categoryId = Number(req.body?.category_id);
  const code = String(req.body?.code || '').trim().toUpperCase();
  const name = String(req.body?.name || '').trim();
  const department = String(req.body?.department || '').trim();
  const description = String(req.body?.description || '').trim();
  const govtFee = Number(req.body?.govt_fee_inr ?? 0);
  const maxAgentFee = Number(req.body?.max_agent_fee_inr ?? 0);
  const slaDays = Number(req.body?.sla_days ?? 7);
  const checklist = Array.isArray(req.body?.checklist) ? req.body.checklist : [];

  if (!categoryId || !code || !name || !department) {
    return res.status(400).json({ error: 'Category, code, name, and department are required.' });
  }

  try {
    const service = withTransaction(() => {
      const info = db.prepare(`
        INSERT INTO services (category_id, code, name, department, description, govt_fee_inr, max_agent_fee_inr, sla_days)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(categoryId, code, name, department, description, Math.max(0, Math.round(govtFee)), Math.max(0, Math.round(maxAgentFee)), Math.max(1, Math.round(slaDays)));

      const chkStmt = db.prepare(`
        INSERT INTO service_checklist_items (service_id, doc_type, label, description, is_required, sort_order, is_active)
        VALUES (?, ?, ?, ?, ?, ?, 1)
      `);
      checklist.forEach((item, idx) => {
        if (item.label) {
          const dt = String(item.doc_type || item.label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
          chkStmt.run(info.lastInsertRowid, dt, String(item.label).trim(), String(item.description || '').trim(), item.is_required ? 1 : 0, idx + 1);
        }
      });

      const created = db.prepare('SELECT * FROM services WHERE id = ?').get(info.lastInsertRowid);
      created.checklist = db.prepare('SELECT * FROM service_checklist_items WHERE service_id = ? AND is_active = 1 ORDER BY sort_order ASC').all(created.id);

      writeAudit({
        actor: req.user,
        action: 'SERVICE_CREATED',
        entityType: 'service',
        entityId: created.code,
        details: { name, govt_fee_inr: created.govt_fee_inr, max_agent_fee_inr: created.max_agent_fee_inr },
        req,
        strict: true,
      });

      return created;
    });

    res.status(201).json({ service });
  } catch {
    res.status(409).json({ error: 'A service with this code already exists.' });
  }
});

// Update service and upsert/soft-deactivate checklist items IN PLACE so request_documents links remain intact
router.patch('/services/:id', (req, res) => {
  try {
    const service = withTransaction(() => {
      const existing = db.prepare('SELECT * FROM services WHERE id = ?').get(req.params.id);
      if (!existing) {
        const e = new Error('Service not found');
        e.status = 404;
        throw e;
      }

      const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
      const department = req.body?.department !== undefined ? String(req.body.department).trim() : existing.department;
      const description = req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
      const govtFee = req.body?.govt_fee_inr !== undefined ? Math.max(0, Math.round(Number(req.body.govt_fee_inr))) : existing.govt_fee_inr;
      const maxAgentFee = req.body?.max_agent_fee_inr !== undefined ? Math.max(0, Math.round(Number(req.body.max_agent_fee_inr))) : existing.max_agent_fee_inr;
      const slaDays = req.body?.sla_days !== undefined ? Math.max(1, Math.round(Number(req.body.sla_days))) : existing.sla_days;
      const isActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;

      db.prepare(`
        UPDATE services
        SET name = ?, department = ?, description = ?, govt_fee_inr = ?, max_agent_fee_inr = ?, sla_days = ?, is_active = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(name, department, description, govtFee, maxAgentFee, slaDays, isActive, existing.id);

      if (Array.isArray(req.body?.checklist)) {
        const currentItems = db.prepare('SELECT * FROM service_checklist_items WHERE service_id = ?').all(existing.id);
        const byId = new Map(currentItems.map((c) => [c.id, c]));
        const byDocType = new Map(currentItems.map((c) => [c.doc_type, c]));
        const keptIds = new Set();

        const updateStmt = db.prepare(`
          UPDATE service_checklist_items
          SET doc_type = ?, label = ?, description = ?, is_required = ?, accepted_formats = ?, sort_order = ?, is_active = 1
          WHERE id = ?
        `);
        const insertStmt = db.prepare(`
          INSERT INTO service_checklist_items (service_id, doc_type, label, description, is_required, accepted_formats, sort_order, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        `);

        req.body.checklist.forEach((item, idx) => {
          const label = String(item?.label || '').trim();
          if (!label) return;
          const docType = String(item.doc_type || label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
          const desc = String(item.description || '').trim();
          const isReq = item.is_required ? 1 : 0;
          const formats = String(item.accepted_formats || 'pdf,jpg,jpeg,png,webp').trim();

          const matchById = item.id && byId.has(Number(item.id)) ? byId.get(Number(item.id)) : null;
          const match = matchById || byDocType.get(docType) || null;

          if (match && !keptIds.has(match.id)) {
            updateStmt.run(docType, label, desc, isReq, formats, idx + 1, match.id);
            keptIds.add(match.id);
          } else {
            const info = insertStmt.run(existing.id, docType, label, desc, isReq, formats, idx + 1);
            keptIds.add(Number(info.lastInsertRowid));
          }
        });

        const refCountStmt = db.prepare('SELECT COUNT(*) AS count FROM request_documents WHERE checklist_item_id = ?');
        const deactivateStmt = db.prepare('UPDATE service_checklist_items SET is_active = 0 WHERE id = ?');
        const deleteStmt = db.prepare('DELETE FROM service_checklist_items WHERE id = ?');

        for (const oldItem of currentItems) {
          if (keptIds.has(oldItem.id)) continue;
          const refs = Number(refCountStmt.get(oldItem.id)?.count || 0);
          if (refs > 0) {
            // Preserve foreign-key link for historical uploaded documents
            deactivateStmt.run(oldItem.id);
          } else {
            deleteStmt.run(oldItem.id);
          }
        }
      }

      const updated = db.prepare('SELECT * FROM services WHERE id = ?').get(existing.id);
      updated.checklist = db.prepare('SELECT * FROM service_checklist_items WHERE service_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC').all(existing.id);

      writeAudit({
        actor: req.user,
        action: 'SERVICE_UPDATED',
        entityType: 'service',
        entityId: updated.code,
        details: { govt_fee_inr: govtFee, max_agent_fee_inr: maxAgentFee, sla_days: slaDays, is_active: isActive },
        req,
        strict: true,
      });

      return updated;
    });

    res.json({ service });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// KYC Verification Queue
router.get('/agents', (_req, res) => {
  const agents = db.prepare(`
    SELECT
      u.id AS user_id, u.name, u.email, u.phone, u.district AS user_district, u.created_at,
      ap.id AS profile_id, ap.license_id, ap.district, ap.service_areas, ap.kyc_status,
      ap.kyc_notes, ap.bio, ap.avg_rating, ap.completed_count, ap.verified_at
    FROM users u
    LEFT JOIN agent_profiles ap ON ap.user_id = u.id
    WHERE u.role = 'agent'
    ORDER BY CASE WHEN ap.kyc_status = 'pending' THEN 0 WHEN ap.kyc_status = 'verified' THEN 1 ELSE 2 END, u.id DESC
  `).all();
  res.json({ agents });
});

router.patch('/agents/:userId/kyc', (req, res) => {
  const status = req.body?.kyc_status;
  const notes = String(req.body?.kyc_notes || '').trim();
  if (!['verified', 'rejected', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'Invalid KYC status.' });
  }

  try {
    withTransaction(() => {
      const profile = db.prepare('SELECT * FROM agent_profiles WHERE user_id = ?').get(req.params.userId);
      if (!profile) {
        const e = new Error('Agent profile not found.');
        e.status = 404;
        throw e;
      }

      db.prepare(`
        UPDATE agent_profiles
        SET kyc_status = ?, kyc_notes = ?, verified_by = ?, verified_at = CASE WHEN ? = 'verified' THEN datetime('now') ELSE verified_at END
        WHERE user_id = ?
      `).run(status, notes, req.user.id, status, req.params.userId);

      writeAudit({
        actor: req.user,
        action: `AGENT_KYC_${status.toUpperCase()}`,
        entityType: 'agent_profile',
        entityId: profile.id,
        details: { agent_user_id: Number(req.params.userId), license_id: profile.license_id, notes },
        req,
        strict: true,
      });

      createNotification({
        userId: Number(req.params.userId),
        type: 'kyc_update',
        title: `KYC status updated: ${status}`,
        message: notes || (status === 'verified' ? 'You can now claim requests from the marketplace.' : 'Review admin notes in your KYC profile.'),
      });
    });

    res.json({ ok: true, kyc_status: status });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Force-reassign request to another verified agent
router.post('/requests/:id/reassign', (req, res) => {
  const newAgentId = Number(req.body?.agent_id);
  const reason = String(req.body?.reason || 'Admin force reassignment').trim();

  try {
    const out = withTransaction(() => {
      const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
      if (!request) {
        const e = new Error('Request not found.');
        e.status = 404;
        throw e;
      }
      if (isRequestLocked(request.stage)) {
        const e = new Error('Completed requests cannot be reassigned.');
        e.status = 409;
        throw e;
      }

      const agent = db
        .prepare("SELECT u.id, u.name, ap.kyc_status FROM users u JOIN agent_profiles ap ON ap.user_id = u.id WHERE u.id = ? AND u.role = 'agent'")
        .get(newAgentId);
      if (!agent || agent.kyc_status !== 'verified') {
        const e = new Error('Target agent must be KYC-verified.');
        e.status = 400;
        throw e;
      }

      const oldAgentId = request.agent_id;
      const nextStage = request.stage === 'submitted' ? 'assigned' : request.stage;

      db.prepare(`
        UPDATE requests
        SET agent_id = ?, stage = ?, assigned_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(newAgentId, nextStage, request.id);

      db.prepare(`
        UPDATE escrow_transactions SET payee_id = ?, updated_at = datetime('now')
        WHERE request_id = ? AND status IN ('initiated', 'held')
      `).run(newAgentId, request.id);

      writeAudit({
        actor: req.user,
        action: 'REQUEST_FORCE_REASSIGNED',
        entityType: 'request',
        entityId: request.ref_id,
        details: { old_agent_id: oldAgentId, new_agent_id: newAgentId, new_agent_name: agent.name, reason },
        req,
        strict: true,
      });

      createNotification({
        userId: newAgentId,
        requestId: request.id,
        type: 'stage_change',
        title: `Assigned ${request.ref_id}`,
        message: `Admin reassigned this request to you (${reason}).`,
      });
      createNotification({
        userId: request.citizen_id,
        requestId: request.id,
        type: 'stage_change',
        title: `${request.ref_id} reassigned`,
        message: `Your request is now handled by ${agent.name}.`,
      });

      return { ref_id: request.ref_id, agent_id: newAgentId, agent_name: agent.name };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Dispute refund desk
router.get('/disputes', (_req, res) => {
  const disputes = db.prepare(`
    SELECT
      d.*,
      r.ref_id, r.stage, r.govt_fee_inr, r.agent_fee_inr, r.total_fee_inr, r.district,
      s.name AS service_name,
      c.name AS citizen_name,
      a.name AS agent_name,
      (SELECT status FROM escrow_transactions e WHERE e.request_id = r.id ORDER BY e.id DESC LIMIT 1) AS escrow_status,
      (SELECT COALESCE(SUM(refund_amount_inr), 0) FROM escrow_transactions e WHERE e.request_id = r.id) AS escrow_refund_amount_inr
    FROM disputes d
    JOIN requests r ON r.id = d.request_id
    JOIN services s ON s.id = r.service_id
    JOIN users c ON c.id = d.opened_by
    LEFT JOIN users a ON a.id = r.agent_id
    ORDER BY CASE WHEN d.status IN ('open', 'under_review') THEN 0 ELSE 1 END, d.id DESC
  `).all();
  res.json({ disputes });
});

router.post('/disputes/:id/resolve', (req, res) => {
  const decision = req.body?.status;
  const note = String(req.body?.resolution_note || '').trim();
  if (!['resolved_refund', 'resolved_release', 'dismissed'].includes(decision)) {
    return res.status(400).json({ error: 'Invalid resolution decision.' });
  }

  try {
    const out = withTransaction(() => {
      const dispute = db.prepare('SELECT * FROM disputes WHERE id = ?').get(req.params.id);
      if (!dispute) {
        const e = new Error('Dispute not found.');
        e.status = 404;
        throw e;
      }
      if (!['open', 'under_review'].includes(dispute.status)) {
        const e = new Error('This dispute has already been resolved.');
        e.status = 409;
        throw e;
      }

      const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(dispute.request_id);
      const escrowRows = db.prepare('SELECT * FROM escrow_transactions WHERE request_id = ?').all(request.id);
      let refundAmount = 0;
      let escrowStatusAfter = escrowRows[0]?.status || 'held';

      if (decision === 'resolved_refund' || decision === 'resolved_release') {
        if (escrowRows.some((e) => isFinalizedEscrow(e.status))) {
          const e = new Error('Payment has already been finalized (released or refunded) and cannot be modified.');
          e.status = 409;
          throw e;
        }
      }

      if (decision === 'resolved_refund') {
        const rawRefund = req.body?.refund_amount_inr !== undefined ? Number(req.body.refund_amount_inr) : request.total_fee_inr;
        if (!Number.isFinite(rawRefund) || rawRefund <= 0 || Math.round(rawRefund) > request.total_fee_inr) {
          const e = new Error(`Refund amount must be between ₹1 and ₹${request.total_fee_inr}.`);
          e.status = 400;
          throw e;
        }
        refundAmount = Math.round(rawRefund);
        const isPartial = refundAmount < request.total_fee_inr;
        escrowStatusAfter = isPartial ? 'partially_refunded' : 'refunded';

        const escrowNote = isPartial
          ? `Simulated partial refund of ₹${refundAmount} (net remaining ₹${request.total_fee_inr - refundAmount}): ${note || 'Admin dispute resolution'}`
          : `Simulated full refund of ₹${refundAmount}: ${note || 'Admin dispute resolution'}`;

        db.prepare(`
          UPDATE escrow_transactions
          SET status = ?, refund_amount_inr = ?, notes = ?, updated_at = datetime('now')
          WHERE request_id = ? AND status IN ('initiated', 'held')
        `).run(escrowStatusAfter, refundAmount, escrowNote, request.id);
      } else if (decision === 'resolved_release') {
        escrowStatusAfter = 'released';
        db.prepare(`
          UPDATE escrow_transactions
          SET status = 'released', notes = ?, updated_at = datetime('now')
          WHERE request_id = ? AND status IN ('initiated', 'held')
        `).run(`Simulated escrow released after dispute review: ${note}`, request.id);
      }

      db.prepare(`
        UPDATE disputes
        SET status = ?, resolution_note = ?, refund_amount_inr = ?, resolved_by = ?, resolved_at = datetime('now')
        WHERE id = ?
      `).run(decision, note, refundAmount, req.user.id, dispute.id);

      writeAudit({
        actor: req.user,
        action: `DISPUTE_${decision.toUpperCase()}`,
        entityType: 'dispute',
        entityId: dispute.id,
        details: { ref_id: request.ref_id, refund_amount_inr: refundAmount, escrow_status: escrowStatusAfter, note },
        req,
        strict: true,
      });

      createNotification({
        userId: dispute.opened_by,
        requestId: request.id,
        type: 'dispute_resolved',
        title: `Dispute resolved for ${request.ref_id}`,
        message: decision === 'resolved_refund'
          ? `Refund of ₹${refundAmount} approved (${escrowStatusAfter.replace('_', ' ')}).`
          : `Resolution: ${decision.replace('_', ' ')}.`,
      });

      return { status: decision, refund_amount_inr: refundAmount, escrow_status: escrowStatusAfter };
    });

    res.json({ ok: true, ...out });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Immutable audit log
router.get('/audit-logs', (req, res) => {
  const action = String(req.query?.action || '').trim();
  const role = String(req.query?.role || '').trim();
  const q = String(req.query?.q || '').trim().toLowerCase();

  let sql = 'SELECT * FROM audit_logs WHERE 1=1';
  const params = [];

  if (action && action !== 'all') {
    sql += ' AND action = ?';
    params.push(action);
  }
  if (role && role !== 'all') {
    sql += ' AND actor_role = ?';
    params.push(role);
  }
  if (q) {
    sql += ' AND (LOWER(actor_name) LIKE ? OR LOWER(action) LIKE ? OR LOWER(entity_id) LIKE ? OR LOWER(details_json) LIKE ?)';
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  sql += ' ORDER BY id DESC LIMIT 250';

  const logs = db.prepare(sql).all(...params);
  res.json({ logs });
});

// Multi-sheet .xlsx export via node-xlsx
router.get('/export/xlsx', (req, res) => {
  const requests = db.prepare(`
    SELECT r.ref_id, s.code, s.name AS service_name, r.district, r.stage,
           c.name AS citizen_name, a.name AS agent_name,
           r.govt_fee_inr, r.agent_fee_inr, r.total_fee_inr,
           r.govt_ack_number, r.certificate_number, r.submitted_at, r.issued_at
    FROM requests r
    JOIN services s ON s.id = r.service_id
    JOIN users c ON c.id = r.citizen_id
    LEFT JOIN users a ON a.id = r.agent_id
    ORDER BY r.id DESC
  `).all();

  const escrows = db.prepare(`
    SELECT e.reference_code, r.ref_id, e.status, e.govt_fee_inr, e.agent_fee_inr, e.refund_amount_inr, e.amount_inr, e.notes, e.created_at
    FROM escrow_transactions e
    JOIN requests r ON r.id = e.request_id
    ORDER BY e.id DESC
  `).all();

  const services = db.prepare(`
    SELECT s.code, c.name AS category, s.name, s.department, s.govt_fee_inr, s.max_agent_fee_inr, s.sla_days, s.is_active
    FROM services s
    JOIN service_categories c ON c.id = s.category_id
    ORDER BY s.code ASC
  `).all();

  const agents = db.prepare(`
    SELECT u.name, u.email, ap.license_id, ap.district, ap.kyc_status, ap.avg_rating, ap.completed_count
    FROM users u
    LEFT JOIN agent_profiles ap ON ap.user_id = u.id
    WHERE u.role = 'agent'
  `).all();

  const disputes = db.prepare(`
    SELECT d.id, r.ref_id, d.reason, d.status, d.refund_amount_inr, d.resolution_note, d.created_at, d.resolved_at
    FROM disputes d
    JOIN requests r ON r.id = d.request_id
    ORDER BY d.id DESC
  `).all();

  const audits = db.prepare(`
    SELECT id, created_at, actor_name, actor_role, action, entity_type, entity_id, details_json
    FROM audit_logs
    ORDER BY id DESC LIMIT 500
  `).all();

  const sheets = [
    {
      name: 'Requests',
      data: [
        ['Ref ID', 'Code', 'Service', 'District', 'Stage', 'Citizen', 'Agent', 'Govt Fee (INR)', 'Agent Fee (INR)', 'Total (INR)', 'Govt Ack', 'Cert No', 'Submitted', 'Issued'],
        ...requests.map((r) => [r.ref_id, r.code, r.service_name, r.district, r.stage, r.citizen_name, r.agent_name || '', r.govt_fee_inr, r.agent_fee_inr, r.total_fee_inr, r.govt_ack_number || '', r.certificate_number || '', r.submitted_at, r.issued_at || '']),
      ],
    },
    {
      name: 'Escrow Ledger',
      data: [
        ['Escrow Ref', 'Request Ref', 'Status', 'Govt Fee (INR)', 'Agent Fee (INR)', 'Refund (INR)', 'Total (INR)', 'Notes', 'Created At'],
        ...escrows.map((e) => [e.reference_code, e.ref_id, e.status, e.govt_fee_inr, e.agent_fee_inr, e.refund_amount_inr || 0, e.amount_inr, e.notes || '', e.created_at]),
      ],
    },
    {
      name: 'Services',
      data: [
        ['Code', 'Category', 'Name', 'Department', 'Govt Fee (INR)', 'Max Agent Fee (INR)', 'SLA Days', 'Active'],
        ...services.map((s) => [s.code, s.category, s.name, s.department, s.govt_fee_inr, s.max_agent_fee_inr, s.sla_days, s.is_active ? 'Yes' : 'No']),
      ],
    },
    {
      name: 'Agents',
      data: [
        ['Name', 'Email', 'License ID', 'District', 'KYC Status', 'Avg Rating', 'Completed'],
        ...agents.map((a) => [a.name, a.email, a.license_id || '', a.district || '', a.kyc_status || 'pending', a.avg_rating || 0, a.completed_count || 0]),
      ],
    },
    {
      name: 'Disputes',
      data: [
        ['ID', 'Ref ID', 'Reason', 'Status', 'Refund (INR)', 'Resolution Note', 'Created', 'Resolved'],
        ...disputes.map((d) => [d.id, d.ref_id, d.reason, d.status, d.refund_amount_inr, d.resolution_note || '', d.created_at, d.resolved_at || '']),
      ],
    },
    {
      name: 'Audit Log',
      data: [
        ['ID', 'Timestamp', 'Actor', 'Role', 'Action', 'Entity Type', 'Entity ID', 'Details'],
        ...audits.map((l) => [l.id, l.created_at, l.actor_name, l.actor_role, l.action, l.entity_type, l.entity_id, l.details_json]),
      ],
    },
  ];

  const buffer = xlsx.build(sheets);

  writeAudit({
    actor: req.user,
    action: 'XLSX_EXPORT_GENERATED',
    entityType: 'report',
    entityId: 'govbridge-export',
    details: { sheets: sheets.map((s) => s.name) },
    req,
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="govbridge-report-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  res.send(buffer);
});

export default router;
