import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, withTransaction, UPLOADS_DIR, generateRefId, generateEscrowRef, sanitizeFilename } from '../db.js';
import { authenticate, requireRole, requireVerifiedAgent } from '../middleware/auth.js';
import { writeAudit, createNotification } from '../utils/audit.js';
import { validateFileSignature, safeUnlink } from '../utils/fileValidation.js';
import {
  canTransitionStage,
  isUploadLocked,
  isReviewAllowed,
} from '../utils/workflow.js';

const router = Router();

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(sanitizeFilename(file.originalname)).toLowerCase() || '.bin';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, JPEG, PNG, and WebP files up to 5 MB are allowed.'));
    }
  },
});

function handleHttpError(res, err) {
  if (err?.status) {
    return res.status(err.status).json({ error: err.message });
  }
  throw err;
}

function hydrateRequest(row) {
  if (!row) return null;
  const documents = db
    .prepare(`
      SELECT d.*, ci.label AS checklist_label, ci.is_required AS checklist_is_required,
             ci.is_active AS checklist_is_active,
             u.name AS uploaded_by_name, rv.name AS reviewed_by_name
      FROM request_documents d
      LEFT JOIN service_checklist_items ci ON ci.id = d.checklist_item_id
      LEFT JOIN users u ON u.id = d.uploaded_by
      LEFT JOIN users rv ON rv.id = d.reviewed_by
      WHERE d.request_id = ?
      ORDER BY d.doc_type ASC, d.version DESC
    `)
    .all(row.id);

  const escrow = db
    .prepare('SELECT * FROM escrow_transactions WHERE request_id = ? ORDER BY id DESC')
    .all(row.id);

  const rating = db
    .prepare('SELECT * FROM ratings WHERE request_id = ?')
    .get(row.id) || null;

  const disputes = db
    .prepare(`
      SELECT d.*, u.name AS opened_by_name, ru.name AS resolved_by_name
      FROM disputes d
      LEFT JOIN users u ON u.id = d.opened_by
      LEFT JOIN users ru ON ru.id = d.resolved_by
      WHERE d.request_id = ?
      ORDER BY d.id DESC
    `)
    .all(row.id);

  const checklist = db
    .prepare('SELECT * FROM service_checklist_items WHERE service_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all(row.service_id);

  let formData = {};
  try {
    formData = JSON.parse(row.form_data_json || '{}') || {};
  } catch {
    formData = {};
  }
  let formSchema = [];
  try {
    const parsed = JSON.parse(row.service_form_schema_json || '[]');
    formSchema = Array.isArray(parsed) ? parsed : [];
  } catch {
    formSchema = [];
  }

  const messageCount = Number(
    db.prepare('SELECT COUNT(*) AS count FROM request_messages WHERE request_id = ?').get(row.id)?.count || 0
  );

  return {
    ...row,
    form_data: formData,
    form_schema: formSchema,
    message_count: messageCount,
    documents,
    escrow_transactions: escrow,
    escrow_status: escrow[0]?.status || 'initiated',
    refund_amount_inr: escrow.reduce((sum, e) => sum + Number(e.refund_amount_inr || 0), 0),
    rating,
    disputes,
    checklist,
  };
}

function getRequestFullRow(id) {
  return db
    .prepare(`
      SELECT
        r.*,
        s.name AS service_name,
        s.code AS service_code,
        s.department,
        s.sla_days,
        s.max_agent_fee_inr,
        s.form_schema_json AS service_form_schema_json,
        s.is_verified_data AS service_is_verified_data,
        c.name AS citizen_name,
        c.email AS citizen_email,
        a.name AS agent_name,
        a.email AS agent_email,
        ap.license_id AS agent_license_id,
        ap.avg_rating AS agent_avg_rating
      FROM requests r
      JOIN services s ON s.id = r.service_id
      JOIN users c ON c.id = r.citizen_id
      LEFT JOIN users a ON a.id = r.agent_id
      LEFT JOIN agent_profiles ap ON ap.user_id = r.agent_id
      WHERE r.id = ?
    `)
    .get(id);
}

// List requests scoped strictly by role, with search, stage filter, overdue filter, and pagination
router.get('/', authenticate, (req, res) => {
  const stage = String(req.query?.stage || '').trim();
  const q = String(req.query?.q || '').trim().toLowerCase();
  const overdueOnly = req.query?.overdue === 'true' || req.query?.overdue === '1';

  const hasPaging = req.query?.page !== undefined || req.query?.limit !== undefined;
  const page = Math.max(1, parseInt(String(req.query?.page || '1'), 10) || 1);
  const limit = hasPaging
    ? Math.min(100, Math.max(1, parseInt(String(req.query?.limit || '20'), 10) || 20))
    : 1000;
  const offset = (page - 1) * limit;

  const params = [];
  let whereSql = ' WHERE 1=1';

  if (req.user.role === 'citizen') {
    whereSql += ' AND r.citizen_id = ?';
    params.push(req.user.id);
  } else if (req.user.role === 'agent') {
    whereSql += ' AND r.agent_id = ?';
    params.push(req.user.id);
  }

  if (stage && stage !== 'all') {
    whereSql += ' AND r.stage = ?';
    params.push(stage);
  }

  if (q) {
    whereSql += ' AND (LOWER(r.ref_id) LIKE ? OR LOWER(s.name) LIKE ? OR LOWER(r.district) LIKE ? OR LOWER(r.applicant_name) LIKE ? OR LOWER(r.govt_ack_number) LIKE ?)';
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }

  if (overdueOnly) {
    whereSql += " AND r.stage NOT IN ('issued', 'completed') AND datetime(r.sla_due_at) < datetime('now')";
  }

  const countRow = db
    .prepare(`
      SELECT COUNT(*) AS total
      FROM requests r
      JOIN services s ON s.id = r.service_id
      ${whereSql}
    `)
    .get(...params);

  const total = Number(countRow?.total || 0);

  const rows = db
    .prepare(`
      SELECT
        r.*,
        s.name AS service_name,
        s.code AS service_code,
        s.department,
        s.sla_days,
        s.max_agent_fee_inr,
        c.name AS citizen_name,
        a.name AS agent_name,
        (SELECT status FROM escrow_transactions e WHERE e.request_id = r.id ORDER BY e.id DESC LIMIT 1) AS escrow_status,
        (SELECT COALESCE(SUM(refund_amount_inr), 0) FROM escrow_transactions e WHERE e.request_id = r.id) AS refund_amount_inr,
        (SELECT COUNT(*) FROM request_documents d WHERE d.request_id = r.id AND d.is_latest = 1 AND d.status = 'flagged') AS flagged_doc_count,
        (SELECT COUNT(*) FROM request_documents d WHERE d.request_id = r.id AND d.is_latest = 1) AS doc_count,
        (SELECT COUNT(*) FROM disputes dp WHERE dp.request_id = r.id AND dp.status IN ('open', 'under_review')) AS open_dispute_count
      FROM requests r
      JOIN services s ON s.id = r.service_id
      JOIN users c ON c.id = r.citizen_id
      LEFT JOIN users a ON a.id = r.agent_id
      ${whereSql}
      ORDER BY r.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, limit, offset);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  res.json({
    requests: rows,
    pagination: { page, limit, total, totalPages },
  });
});

// Citizen creates a new request with server-calculated fees and simulated escrow
router.post('/', authenticate, requireRole('citizen'), (req, res) => {
  if (req.body?.privacy_consent !== true) {
    return res.status(400).json({ error: 'Please review the privacy notice and consent before submitting a request.' });
  }
  const serviceId = Number(req.body?.service_id);
  const applicantName = String(req.body?.applicant_name || req.user.name).trim();
  const applicantPhone = String(req.body?.applicant_phone || req.user.phone || '').trim();
  const district = String(req.body?.district || req.user.district || 'Bengaluru Urban').trim();
  const taluk = String(req.body?.taluk || '').trim();
  const purpose = String(req.body?.purpose || '').trim();
  const notes = String(req.body?.notes || '').trim();

  if (!serviceId) {
    return res.status(400).json({ error: 'Please select a certificate service.' });
  }
  if (applicantName.length < 2) {
    return res.status(400).json({ error: 'Applicant name is required.' });
  }
  if (!/^[0-9+\-\s]{7,15}$/.test(applicantPhone)) {
    return res.status(400).json({ error: 'Please enter a valid phone number.' });
  }

  const service = db.prepare('SELECT * FROM services WHERE id = ? AND is_active = 1').get(serviceId);
  if (!service) {
    return res.status(404).json({ error: 'Selected service is not available.' });
  }

  // Validate per-service dynamic form fields server-side
  let schema = [];
  try {
    const parsed = JSON.parse(service.form_schema_json || '[]');
    schema = Array.isArray(parsed) ? parsed : [];
  } catch {
    schema = [];
  }
  const rawFormData = req.body?.form_data && typeof req.body.form_data === 'object' ? req.body.form_data : {};
  const cleanFormData = {};
  for (const field of schema) {
    const val = rawFormData[field.name];
    const hasVal = val !== undefined && val !== null && String(val).trim() !== '';
    if (field.required && !hasVal && req.body?.validate_form !== false) {
      return res.status(400).json({ error: `${field.label} is required.` });
    }
    if (hasVal) {
      if (field.type === 'number') {
        const num = Number(val);
        if (!Number.isFinite(num)) return res.status(400).json({ error: `${field.label} must be a valid number.` });
        if (field.min !== undefined && num < field.min) return res.status(400).json({ error: `${field.label} must be at least ${field.min}.` });
        cleanFormData[field.name] = num;
      } else if (field.type === 'select' && Array.isArray(field.options) && !field.options.includes(String(val))) {
        return res.status(400).json({ error: `Invalid option for ${field.label}.` });
      } else {
        cleanFormData[field.name] = String(val).trim().slice(0, 300);
      }
    }
  }

  // Server-calculated fee breakdown — NEVER trust client totals
  const govtFee = Number(service.govt_fee_inr);
  const requestedAgentFee = req.body?.agent_fee_inr !== undefined ? Number(req.body.agent_fee_inr) : Number(service.max_agent_fee_inr);
  const agentFee = Number.isFinite(requestedAgentFee) && requestedAgentFee >= 0
    ? Math.min(Math.round(requestedAgentFee), Number(service.max_agent_fee_inr))
    : Number(service.max_agent_fee_inr);
  const totalFee = govtFee + agentFee;
  const slaDue = new Date(Date.now() + service.sla_days * 24 * 60 * 60 * 1000).toISOString();
  const initialEscrowStatus = req.body?.defer_payment ? 'initiated' : 'held';
  const initialEscrowNote = req.body?.defer_payment
    ? 'Test Money (not real escrow): awaiting Razorpay test-mode payment verification.'
    : 'Test Money (not real escrow): recorded on submission.';

  const requestId = withTransaction(() => {
    const refId = generateRefId();
    const info = db.prepare(`
      INSERT INTO requests (
        ref_id, citizen_id, service_id, stage, applicant_name, applicant_phone,
        district, taluk, purpose, notes, privacy_consent_at, privacy_notice_version,
        form_data_json, govt_fee_inr, agent_fee_inr, total_fee_inr, sla_due_at
      ) VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, datetime('now'), 'draft-1', ?, ?, ?, ?, ?)
    `).run(
      refId, req.user.id, service.id, applicantName, applicantPhone,
      district, taluk, purpose, notes, JSON.stringify(cleanFormData), govtFee, agentFee, totalFee, slaDue
    );

    const newReqId = info.lastInsertRowid;
    const escRef = generateEscrowRef();

    db.prepare(`
      INSERT INTO escrow_transactions (
        request_id, payer_id, amount_inr, govt_fee_inr, agent_fee_inr, refund_amount_inr, status, reference_code, payment_mode, notes
      ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'razorpay_test', ?)
    `).run(
      newReqId,
      req.user.id,
      totalFee,
      govtFee,
      agentFee,
      initialEscrowStatus,
      escRef,
      initialEscrowNote
    );

    writeAudit({
      actor: req.user,
      action: 'REQUEST_SUBMITTED',
      entityType: 'request',
      entityId: refId,
      details: { service_code: service.code, govt_fee_inr: govtFee, agent_fee_inr: agentFee, total_fee_inr: totalFee, escrow_ref: escRef, escrow_status: initialEscrowStatus },
      req,
      strict: true,
    });

    createNotification({
      userId: req.user.id,
      requestId: newReqId,
      type: 'stage_change',
      title: `Request ${refId} submitted`,
      message: initialEscrowStatus === 'initiated'
        ? `${service.name} created. Complete the ₹${totalFee} test payment to continue.`
        : `${service.name} created with ₹${totalFee} recorded (Test Money, not real escrow).`,
    });

    return newReqId;
  });

  res.status(201).json({ request: hydrateRequest(getRequestFullRow(requestId)) });
});

// Get single request detail with strict ownership check
router.get('/:id', authenticate, (req, res) => {
  const row = getRequestFullRow(req.params.id);
  if (!row) {
    return res.status(404).json({ error: 'Request not found' });
  }

  const isOwnerCitizen = req.user.role === 'citizen' && row.citizen_id === req.user.id;
  const isAssignedAgent = req.user.role === 'agent' && row.agent_id === req.user.id;
  const isAdmin = req.user.role === 'admin';

  if (!isOwnerCitizen && !isAssignedAgent && !isAdmin) {
    return res.status(403).json({ error: 'Forbidden: you do not have access to this request.' });
  }

  res.json({ request: hydrateRequest(row) });
});

// Upload initial document (v1) or single-document v2 re-upload
router.post('/:id/documents', authenticate, upload.single('file'), (req, res) => {
  const uploadedPath = req.file?.path;
  try {
    const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
    if (!request) {
      safeUnlink(uploadedPath);
      return res.status(404).json({ error: 'Request not found' });
    }

    if (req.user.role === 'citizen' && request.citizen_id !== req.user.id) {
      safeUnlink(uploadedPath);
      return res.status(403).json({ error: "Forbidden: you cannot upload to another citizen's request." });
    }
    if (req.user.role === 'agent' && request.agent_id !== req.user.id) {
      safeUnlink(uploadedPath);
      return res.status(403).json({ error: 'Forbidden: not assigned to this request.' });
    }

    if (isUploadLocked(request.stage)) {
      safeUnlink(uploadedPath);
      return res.status(409).json({
        error: `Document uploads are locked once a request is ${request.stage}.`,
      });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Please attach a valid PDF or image file (max 5 MB).' });
    }

    const sig = validateFileSignature(req.file.path, req.file.mimetype);
    if (!sig.valid) {
      safeUnlink(uploadedPath);
      return res.status(400).json({ error: sig.error });
    }

    const docType = String(req.body?.doc_type || 'supporting_doc').trim();
    const rawChecklistItemId = req.body?.checklist_item_id ? Number(req.body.checklist_item_id) : null;

    const uploadedVersion = withTransaction(() => {
      const latest = db
        .prepare('SELECT * FROM request_documents WHERE request_id = ? AND doc_type = ? AND is_latest = 1')
        .get(request.id, docType);

      if (latest && latest.status === 'approved') {
        const lockErr = new Error('This document is already approved and locked. Only flagged documents can be re-uploaded.');
        lockErr.status = 409;
        throw lockErr;
      }

      const resolvedChecklistId = rawChecklistItemId ?? latest?.checklist_item_id ?? (() => {
        const match = db
          .prepare('SELECT id FROM service_checklist_items WHERE service_id = ? AND doc_type = ? AND is_active = 1 LIMIT 1')
          .get(request.service_id, docType);
        return match?.id ?? null;
      })();

      const nextVersion = latest ? latest.version + 1 : 1;

      if (latest) {
        db.prepare('UPDATE request_documents SET is_latest = 0 WHERE id = ?').run(latest.id);
      }

      const info = db.prepare(`
        INSERT INTO request_documents (
          request_id, checklist_item_id, doc_type, version, is_latest,
          original_name, stored_name, mime_type, size_bytes, status, uploaded_by
        ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, 'pending', ?)
      `).run(
        request.id,
        resolvedChecklistId,
        docType,
        nextVersion,
        sanitizeFilename(req.file.originalname),
        req.file.filename,
        sig.detectedMime || req.file.mimetype,
        req.file.size,
        req.user.id
      );

      // If this was a v2+ re-upload and no other flagged docs remain, move request back to doc_review
      if (nextVersion > 1 && request.stage === 'action_required') {
        const remainingFlagged = db
          .prepare("SELECT COUNT(*) AS count FROM request_documents WHERE request_id = ? AND is_latest = 1 AND status = 'flagged'")
          .get(request.id);
        if ((remainingFlagged?.count ?? 0) === 0 && canTransitionStage(request.stage, 'doc_review')) {
          db.prepare("UPDATE requests SET stage = 'doc_review', updated_at = datetime('now') WHERE id = ?")
            .run(request.id);
          if (request.agent_id) {
            createNotification({
              userId: request.agent_id,
              requestId: request.id,
              type: 'stage_change',
              title: `${request.ref_id}: v${nextVersion} re-uploaded`,
              message: `All flagged documents updated for ${request.ref_id}. Ready for review.`,
            });
          }
        }
      }

      writeAudit({
        actor: req.user,
        action: nextVersion > 1 ? 'DOCUMENT_REUPLOADED' : 'DOCUMENT_UPLOADED',
        entityType: 'request_document',
        entityId: info.lastInsertRowid,
        details: { ref_id: request.ref_id, doc_type: docType, version: nextVersion },
        req,
        strict: true,
      });

      return nextVersion;
    });

    res.status(201).json({ request: hydrateRequest(getRequestFullRow(request.id)), uploaded_version: uploadedVersion });
  } catch (err) {
    safeUnlink(uploadedPath);
    return handleHttpError(res, err);
  }
});

// Verified Agent claims an open request from the marketplace (409 on race/conflict)
router.post('/:id/claim', authenticate, requireVerifiedAgent, (req, res) => {
  try {
    withTransaction(() => {
      const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
      if (!request) {
        const e = new Error('Request not found');
        e.status = 404;
        throw e;
      }
      if (request.agent_id !== null || !canTransitionStage(request.stage, 'assigned')) {
        const e = new Error('This request has already been claimed by another agent.');
        e.status = 409;
        throw e;
      }

      const result = db.prepare(`
        UPDATE requests
        SET agent_id = ?, stage = 'assigned', assigned_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ? AND agent_id IS NULL AND stage = 'submitted'
      `).run(req.user.id, request.id);

      if (result.changes === 0) {
        const e = new Error('Request could not be claimed due to a concurrent update.');
        e.status = 409;
        throw e;
      }

      db.prepare(`
        UPDATE escrow_transactions SET payee_id = ?, updated_at = datetime('now')
        WHERE request_id = ? AND status IN ('initiated', 'held')
      `).run(req.user.id, request.id);

      writeAudit({
        actor: req.user,
        action: 'REQUEST_CLAIMED',
        entityType: 'request',
        entityId: request.ref_id,
        details: { agent_id: req.user.id },
        req,
        strict: true,
      });

      createNotification({
        userId: request.citizen_id,
        requestId: request.id,
        type: 'stage_change',
        title: `${request.ref_id} assigned to agent`,
        message: `${req.user.name} claimed your request and will begin document review.`,
      });
    });

    res.json({ request: hydrateRequest(getRequestFullRow(req.params.id)) });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Agent moves assigned request to doc_review
router.post('/:id/start-review', authenticate, requireVerifiedAgent, (req, res) => {
  try {
    withTransaction(() => {
      const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
      if (!request) {
        const e = new Error('Request not found');
        e.status = 404;
        throw e;
      }
      if (request.agent_id !== req.user.id) {
        const e = new Error('Forbidden: not assigned to you.');
        e.status = 403;
        throw e;
      }
      if (!canTransitionStage(request.stage, 'doc_review') || request.stage !== 'assigned') {
        const e = new Error(`Cannot start review from stage "${request.stage}".`);
        e.status = 409;
        throw e;
      }

      db.prepare("UPDATE requests SET stage = 'doc_review', updated_at = datetime('now') WHERE id = ?").run(request.id);

      writeAudit({
        actor: req.user,
        action: 'STAGE_DOC_REVIEW',
        entityType: 'request',
        entityId: request.ref_id,
        req,
        strict: true,
      });

      createNotification({
        userId: request.citizen_id,
        requestId: request.id,
        type: 'stage_change',
        title: `${request.ref_id} entered document review`,
        message: 'Your facilitator is inspecting the uploaded documents.',
      });
    });

    res.json({ request: hydrateRequest(getRequestFullRow(req.params.id)) });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Agent reviews individual document (approve or flag)
router.patch('/:id/documents/:docId/review', authenticate, requireVerifiedAgent, (req, res) => {
  const decision = req.body?.status;
  const note = String(req.body?.note || '').trim();
  if (!['approved', 'flagged'].includes(decision)) {
    return res.status(400).json({ error: 'Status must be "approved" or "flagged".' });
  }
  if (decision === 'flagged' && !note) {
    return res.status(400).json({ error: 'Please provide a clear reason when flagging a document.' });
  }

  try {
    withTransaction(() => {
      const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
      if (!request) {
        const e = new Error('Request not found');
        e.status = 404;
        throw e;
      }
      if (request.agent_id !== req.user.id) {
        const e = new Error('Forbidden: not assigned to you.');
        e.status = 403;
        throw e;
      }
      if (!isReviewAllowed(request.stage)) {
        const e = new Error(`Document reviews are locked while request is in stage "${request.stage}".`);
        e.status = 409;
        throw e;
      }

      const doc = db.prepare('SELECT * FROM request_documents WHERE id = ? AND request_id = ?').get(req.params.docId, request.id);
      if (!doc) {
        const e = new Error('Document not found');
        e.status = 404;
        throw e;
      }
      if (!doc.is_latest) {
        const e = new Error('Only the latest version of a document can be reviewed.');
        e.status = 409;
        throw e;
      }

      db.prepare(`
        UPDATE request_documents
        SET status = ?, reviewer_note = ?, reviewed_by = ?, reviewed_at = datetime('now')
        WHERE id = ?
      `).run(decision, note, req.user.id, doc.id);

      if (decision === 'flagged') {
        if (request.stage !== 'action_required' && !canTransitionStage(request.stage, 'action_required')) {
          const e = new Error(`Cannot flag document from stage "${request.stage}".`);
          e.status = 409;
          throw e;
        }
        db.prepare("UPDATE requests SET stage = 'action_required', updated_at = datetime('now') WHERE id = ?").run(request.id);
        createNotification({
          userId: request.citizen_id,
          requestId: request.id,
          type: 'doc_flagged',
          title: `Action required on ${request.ref_id}`,
          message: `Document "${doc.doc_type}" (v${doc.version}) was flagged: ${note}`,
        });
      } else if (request.stage === 'assigned' && canTransitionStage(request.stage, 'doc_review')) {
        db.prepare("UPDATE requests SET stage = 'doc_review', updated_at = datetime('now') WHERE id = ?").run(request.id);
        createNotification({
          userId: request.citizen_id,
          requestId: request.id,
          type: 'stage_change',
          title: `${request.ref_id} in document review`,
          message: `Document "${doc.doc_type}" (v${doc.version}) approved.`,
        });
      }

      writeAudit({
        actor: req.user,
        action: decision === 'approved' ? 'DOCUMENT_APPROVED' : 'DOCUMENT_FLAGGED',
        entityType: 'request_document',
        entityId: doc.id,
        details: { ref_id: request.ref_id, doc_type: doc.doc_type, version: doc.version, note },
        req,
        strict: true,
      });
    });

    res.json({ request: hydrateRequest(getRequestFullRow(req.params.id)) });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Agent submits Govt Portal Acknowledgement number -> govt_processing
router.post('/:id/govt-ack', authenticate, requireVerifiedAgent, (req, res) => {
  const ackNumber = String(req.body?.govt_ack_number || '').trim().toUpperCase();
  if (ackNumber.length < 4) {
    return res.status(400).json({ error: 'Please enter a valid government acknowledgement number.' });
  }

  try {
    withTransaction(() => {
      const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
      if (!request) {
        const e = new Error('Request not found');
        e.status = 404;
        throw e;
      }
      if (request.agent_id !== req.user.id) {
        const e = new Error('Forbidden: not assigned to you.');
        e.status = 403;
        throw e;
      }
      if (!canTransitionStage(request.stage, 'govt_processing')) {
        const e = new Error(`Cannot submit government acknowledgement from stage "${request.stage}". Complete document review first.`);
        e.status = 409;
        throw e;
      }

      // 1. Block if any latest uploaded doc is flagged or still pending
      const unapprovedDocs = db
        .prepare("SELECT doc_type, status FROM request_documents WHERE request_id = ? AND is_latest = 1 AND status != 'approved'")
        .all(request.id);
      if (unapprovedDocs.length > 0) {
        const e = new Error(`All uploaded documents must be approved before government submission. Unapproved: ${unapprovedDocs.map((d) => `${d.doc_type} (${d.status})`).join(', ')}.`);
        e.status = 409;
        throw e;
      }

      // 2. Require every active mandatory checklist item to have an approved latest document
      const requiredItems = db
        .prepare('SELECT id, doc_type, label FROM service_checklist_items WHERE service_id = ? AND is_required = 1 AND is_active = 1')
        .all(request.service_id);
      const approvedDocs = db
        .prepare("SELECT checklist_item_id, doc_type FROM request_documents WHERE request_id = ? AND is_latest = 1 AND status = 'approved'")
        .all(request.id);

      const missing = requiredItems.filter(
        (item) => !approvedDocs.some((d) => d.checklist_item_id === item.id || d.doc_type === item.doc_type)
      );
      if (missing.length > 0) {
        const e = new Error(`Missing approved mandatory document(s): ${missing.map((m) => m.label).join(', ')}.`);
        e.status = 409;
        throw e;
      }

      db.prepare(`
        UPDATE requests
        SET govt_ack_number = ?, govt_ack_date = datetime('now'), stage = 'govt_processing', updated_at = datetime('now')
        WHERE id = ?
      `).run(ackNumber, request.id);

      writeAudit({
        actor: req.user,
        action: 'GOVT_ACK_RECORDED',
        entityType: 'request',
        entityId: request.ref_id,
        details: { govt_ack_number: ackNumber },
        req,
        strict: true,
      });

      createNotification({
        userId: request.citizen_id,
        requestId: request.id,
        type: 'stage_change',
        title: `${request.ref_id} submitted to government portal`,
        message: `Acknowledgement No.: ${ackNumber}.`,
      });
    });

    res.json({ request: hydrateRequest(getRequestFullRow(req.params.id)) });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Agent issues final certificate PDF/image -> issued (ONLY from govt_processing, MUST have file)
router.post('/:id/issue', authenticate, requireVerifiedAgent, upload.single('certificate'), (req, res) => {
  const uploadedPath = req.file?.path;
  try {
    const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
    if (!request) {
      safeUnlink(uploadedPath);
      return res.status(404).json({ error: 'Request not found' });
    }
    if (request.agent_id !== req.user.id) {
      safeUnlink(uploadedPath);
      return res.status(403).json({ error: 'Forbidden: not assigned to you.' });
    }
    if (!canTransitionStage(request.stage, 'issued')) {
      safeUnlink(uploadedPath);
      return res.status(409).json({
        error: `Certificate can only be issued from stage "govt_processing" (current: "${request.stage}").`,
      });
    }

    const certNumber = String(req.body?.certificate_number || '').trim().toUpperCase();
    if (certNumber.length < 4) {
      safeUnlink(uploadedPath);
      return res.status(400).json({ error: 'Please provide the issued certificate number.' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'A certificate PDF or image file is required to issue a request.' });
    }

    const sig = validateFileSignature(req.file.path, req.file.mimetype);
    if (!sig.valid) {
      safeUnlink(uploadedPath);
      return res.status(400).json({ error: sig.error });
    }

    withTransaction(() => {
      db.prepare(`
        UPDATE requests
        SET certificate_number = ?,
            certificate_file_path = ?,
            certificate_file_name = ?,
            certificate_file_mime = ?,
            stage = 'issued',
            issued_at = datetime('now'),
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        certNumber,
        req.file.filename,
        sanitizeFilename(req.file.originalname),
        sig.detectedMime || req.file.mimetype,
        request.id
      );

      writeAudit({
        actor: req.user,
        action: 'CERTIFICATE_ISSUED',
        entityType: 'request',
        entityId: request.ref_id,
        details: { certificate_number: certNumber, has_file: true },
        req,
        strict: true,
      });

      createNotification({
        userId: request.citizen_id,
        requestId: request.id,
        type: 'stage_change',
        title: `Certificate issued for ${request.ref_id}`,
        message: `Certificate ${certNumber} is ready. Confirm receipt to release simulated escrow.`,
      });
    });

    res.json({ request: hydrateRequest(getRequestFullRow(request.id)) });
  } catch (err) {
    safeUnlink(uploadedPath);
    return handleHttpError(res, err);
  }
});

// Citizen confirms receipt -> completed & escrow released
router.post('/:id/complete', authenticate, requireRole('citizen', 'admin'), (req, res) => {
  try {
    withTransaction(() => {
      const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
      if (!request) {
        const e = new Error('Request not found');
        e.status = 404;
        throw e;
      }
      if (req.user.role === 'citizen' && request.citizen_id !== req.user.id) {
        const e = new Error('Forbidden: only the requesting citizen can confirm completion.');
        e.status = 403;
        throw e;
      }
      if (!canTransitionStage(request.stage, 'completed')) {
        const e = new Error(`Only issued requests can be marked completed (current: "${request.stage}").`);
        e.status = 409;
        throw e;
      }

      const openDispute = db
        .prepare("SELECT id FROM disputes WHERE request_id = ? AND status IN ('open', 'under_review') LIMIT 1")
        .get(request.id);
      if (openDispute) {
        const e = new Error('Cannot complete request or release escrow while a dispute is open.');
        e.status = 409;
        throw e;
      }

      const finalizedEscrow = db
        .prepare("SELECT status FROM escrow_transactions WHERE request_id = ? AND status IN ('refunded', 'partially_refunded') LIMIT 1")
        .get(request.id);

      const updReq = db.prepare("UPDATE requests SET stage = 'completed', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND stage = 'issued'")
        .run(request.id);
      if (updReq.changes === 0) {
        const e = new Error('Request completion conflicted with a concurrent update.');
        e.status = 409;
        throw e;
      }

      let releasedCount = 0;
      if (!finalizedEscrow) {
        const escRes = db.prepare(`
          UPDATE escrow_transactions
          SET status = 'released', notes = 'Simulated escrow released upon citizen confirmation.', updated_at = datetime('now')
          WHERE request_id = ? AND status IN ('initiated', 'held')
        `).run(request.id);
        releasedCount = escRes.changes;
      }

      if (request.agent_id) {
        db.prepare('UPDATE agent_profiles SET completed_count = completed_count + 1 WHERE user_id = ?').run(request.agent_id);
        createNotification({
          userId: request.agent_id,
          requestId: request.id,
          type: 'stage_change',
          title: `${request.ref_id} completed`,
          message: releasedCount > 0
            ? `Citizen confirmed receipt. Simulated escrow of ₹${request.agent_fee_inr} released.`
            : 'Citizen confirmed receipt.',
        });
      }

      writeAudit({
        actor: req.user,
        action: 'REQUEST_COMPLETED_ESCROW_RELEASED',
        entityType: 'request',
        entityId: request.ref_id,
        details: { released_agent_fee: releasedCount > 0 ? request.agent_fee_inr : 0 },
        req,
        strict: true,
      });
    });

    res.json({ request: hydrateRequest(getRequestFullRow(req.params.id)) });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Citizen rates completed/issued request
router.post('/:id/rating', authenticate, requireRole('citizen'), (req, res) => {
  const score = Number(req.body?.score);
  const comment = String(req.body?.comment || '').trim().slice(0, 500);
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    return res.status(400).json({ error: 'Score must be an integer between 1 and 5.' });
  }

  try {
    withTransaction(() => {
      const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
      if (!request) {
        const e = new Error('Request not found');
        e.status = 404;
        throw e;
      }
      if (request.citizen_id !== req.user.id) {
        const e = new Error('Forbidden');
        e.status = 403;
        throw e;
      }
      if (!['issued', 'completed'].includes(request.stage)) {
        const e = new Error('Ratings are allowed only after certificate issuance.');
        e.status = 409;
        throw e;
      }
      if (!request.agent_id) {
        const e = new Error('No agent assigned to rate.');
        e.status = 409;
        throw e;
      }

      const existing = db.prepare('SELECT id FROM ratings WHERE request_id = ?').get(request.id);
      if (existing) {
        const e = new Error('You have already rated this request.');
        e.status = 409;
        throw e;
      }

      db.prepare(`
        INSERT INTO ratings (request_id, citizen_id, agent_id, score, comment)
        VALUES (?, ?, ?, ?, ?)
      `).run(request.id, req.user.id, request.agent_id, score, comment);

      const avg = db.prepare('SELECT AVG(score) AS avg_score FROM ratings WHERE agent_id = ?').get(request.agent_id);
      db.prepare('UPDATE agent_profiles SET avg_rating = ? WHERE user_id = ?')
        .run(Number((avg?.avg_score || 0).toFixed(2)), request.agent_id);

      writeAudit({
        actor: req.user,
        action: 'AGENT_RATED',
        entityType: 'request',
        entityId: request.ref_id,
        details: { score, agent_id: request.agent_id },
        req,
        strict: true,
      });
    });

    res.status(201).json({ request: hydrateRequest(getRequestFullRow(req.params.id)) });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Citizen opens a dispute
router.post('/:id/dispute', authenticate, requireRole('citizen'), (req, res) => {
  const reason = String(req.body?.reason || '').trim();
  const description = String(req.body?.description || '').trim();
  if (reason.length < 3) {
    return res.status(400).json({ error: 'Please select or enter a dispute reason.' });
  }

  try {
    withTransaction(() => {
      const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
      if (!request) {
        const e = new Error('Request not found');
        e.status = 404;
        throw e;
      }
      if (request.citizen_id !== req.user.id) {
        const e = new Error('Forbidden');
        e.status = 403;
        throw e;
      }

      const openExisting = db
        .prepare("SELECT id FROM disputes WHERE request_id = ? AND status IN ('open', 'under_review')")
        .get(request.id);
      if (openExisting) {
        const e = new Error('An active dispute is already open for this request.');
        e.status = 409;
        throw e;
      }

      const info = db.prepare(`
        INSERT INTO disputes (request_id, opened_by, reason, description, status)
        VALUES (?, ?, ?, ?, 'open')
      `).run(request.id, req.user.id, reason, description);

      writeAudit({
        actor: req.user,
        action: 'DISPUTE_OPENED',
        entityType: 'dispute',
        entityId: info.lastInsertRowid,
        details: { ref_id: request.ref_id, reason },
        req,
        strict: true,
      });

      if (request.agent_id) {
        createNotification({
          userId: request.agent_id,
          requestId: request.id,
          type: 'dispute',
          title: `Dispute opened on ${request.ref_id}`,
          message: reason,
        });
      }
    });

    res.status(201).json({ request: hydrateRequest(getRequestFullRow(req.params.id)) });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Request messaging (strict RBAC: owning citizen, assigned agent, or admin)
router.get('/:id/messages', authenticate, (req, res) => {
  const request = db.prepare('SELECT id, citizen_id, agent_id FROM requests WHERE id = ?').get(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found' });

  const allowed =
    req.user.role === 'admin' ||
    (req.user.role === 'citizen' && request.citizen_id === req.user.id) ||
    (req.user.role === 'agent' && request.agent_id === req.user.id);
  if (!allowed) return res.status(403).json({ error: 'Forbidden: cannot view messages for this request.' });

  const messages = db
    .prepare(`
      SELECT m.*, u.name AS sender_name
      FROM request_messages m
      JOIN users u ON u.id = m.sender_id
      WHERE m.request_id = ?
      ORDER BY m.id ASC
    `)
    .all(request.id);

  res.json({ messages });
});

router.post('/:id/messages', authenticate, (req, res) => {
  const body = String(req.body?.body || '').trim();
  if (body.length < 1 || body.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
  }

  try {
    const message = withTransaction(() => {
      const request = db.prepare('SELECT id, ref_id, citizen_id, agent_id FROM requests WHERE id = ?').get(req.params.id);
      if (!request) {
        const e = new Error('Request not found');
        e.status = 404;
        throw e;
      }
      const allowed =
        req.user.role === 'admin' ||
        (req.user.role === 'citizen' && request.citizen_id === req.user.id) ||
        (req.user.role === 'agent' && request.agent_id === req.user.id);
      if (!allowed) {
        const e = new Error('Forbidden: cannot send messages on this request.');
        e.status = 403;
        throw e;
      }

      const info = db.prepare(`
        INSERT INTO request_messages (request_id, sender_id, sender_role, body)
        VALUES (?, ?, ?, ?)
      `).run(request.id, req.user.id, req.user.role, body);

      // Notify the other party
      if (req.user.role === 'citizen' && request.agent_id) {
        createNotification({
          userId: request.agent_id,
          requestId: request.id,
          type: 'message',
          title: `New message on ${request.ref_id}`,
          message: body.slice(0, 120),
        });
      } else if (req.user.role !== 'citizen') {
        createNotification({
          userId: request.citizen_id,
          requestId: request.id,
          type: 'message',
          title: `New message on ${request.ref_id}`,
          message: body.slice(0, 120),
        });
      }

      writeAudit({
        actor: req.user,
        action: 'REQUEST_MESSAGE_SENT',
        entityType: 'request',
        entityId: request.ref_id,
        details: { message_id: info.lastInsertRowid },
        req,
        strict: true,
      });

      return db.prepare(`
        SELECT m.*, u.name AS sender_name
        FROM request_messages m
        JOIN users u ON u.id = m.sender_id
        WHERE m.id = ?
      `).get(info.lastInsertRowid);
    });

    res.status(201).json({ message });
  } catch (err) {
    return handleHttpError(res, err);
  }
});

// Citizen escrow ledger
router.get('/ledger/mine', authenticate, requireRole('citizen'), (req, res) => {
  const rows = db
    .prepare(`
      SELECT e.*, r.ref_id, r.stage, s.name AS service_name, a.name AS agent_name
      FROM escrow_transactions e
      JOIN requests r ON r.id = e.request_id
      JOIN services s ON s.id = r.service_id
      LEFT JOIN users a ON a.id = e.payee_id
      WHERE e.payer_id = ?
      ORDER BY e.id DESC
    `)
    .all(req.user.id);
  res.json({ transactions: rows });
});

export default router;
