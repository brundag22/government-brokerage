import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, UPLOADS_DIR, generateRefId, generateEscrowRef, sanitizeFilename } from '../db.js';
import { authenticate, requireRole, requireVerifiedAgent } from '../middleware/auth.js';
import { writeAudit } from '../utils/audit.js';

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

function hydrateRequest(row) {
  if (!row) return null;
  const documents = db
    .prepare(`
      SELECT d.*, ci.label AS checklist_label, u.name AS uploaded_by_name, rv.name AS reviewed_by_name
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
    .prepare('SELECT * FROM service_checklist_items WHERE service_id = ? ORDER BY sort_order ASC, id ASC')
    .all(row.service_id);

  return {
    ...row,
    documents,
    escrow_transactions: escrow,
    escrow_status: escrow[0]?.status || 'initiated',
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

// List requests scoped strictly by role
router.get('/', authenticate, (req, res) => {
  const stage = String(req.query?.stage || '').trim();
  const params = [];
  let sql = `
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
      (SELECT COUNT(*) FROM request_documents d WHERE d.request_id = r.id AND d.is_latest = 1 AND d.status = 'flagged') AS flagged_doc_count,
      (SELECT COUNT(*) FROM request_documents d WHERE d.request_id = r.id AND d.is_latest = 1) AS doc_count,
      (SELECT COUNT(*) FROM disputes dp WHERE dp.request_id = r.id AND dp.status IN ('open', 'under_review')) AS open_dispute_count
    FROM requests r
    JOIN services s ON s.id = r.service_id
    JOIN users c ON c.id = r.citizen_id
    LEFT JOIN users a ON a.id = r.agent_id
    WHERE 1=1
  `;

  if (req.user.role === 'citizen') {
    sql += ' AND r.citizen_id = ?';
    params.push(req.user.id);
  } else if (req.user.role === 'agent') {
    sql += ' AND r.agent_id = ?';
    params.push(req.user.id);
  }

  if (stage && stage !== 'all') {
    sql += ' AND r.stage = ?';
    params.push(stage);
  }

  sql += ' ORDER BY r.id DESC';
  const rows = db.prepare(sql).all(...params);
  res.json({ requests: rows });
});

// Citizen creates a new request with server-calculated fees and simulated escrow
router.post('/', authenticate, requireRole('citizen'), (req, res) => {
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

  // Server-calculated fee breakdown — NEVER trust client totals
  const govtFee = Number(service.govt_fee_inr);
  const requestedAgentFee = req.body?.agent_fee_inr !== undefined ? Number(req.body.agent_fee_inr) : Number(service.max_agent_fee_inr);
  const agentFee = Number.isFinite(requestedAgentFee) && requestedAgentFee >= 0
    ? Math.min(Math.round(requestedAgentFee), Number(service.max_agent_fee_inr))
    : Number(service.max_agent_fee_inr);
  const totalFee = govtFee + agentFee;

  const refId = generateRefId();
  const slaDue = new Date(Date.now() + service.sla_days * 24 * 60 * 60 * 1000).toISOString();

  const info = db.prepare(`
    INSERT INTO requests (
      ref_id, citizen_id, service_id, stage, applicant_name, applicant_phone,
      district, taluk, purpose, notes, govt_fee_inr, agent_fee_inr, total_fee_inr, sla_due_at
    ) VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    refId, req.user.id, service.id, applicantName, applicantPhone,
    district, taluk, purpose, notes, govtFee, agentFee, totalFee, slaDue
  );

  const requestId = info.lastInsertRowid;

  // Simulated escrow: Initiated -> Held immediately upon submission
  const escRef = generateEscrowRef();
  db.prepare(`
    INSERT INTO escrow_transactions (
      request_id, payer_id, amount_inr, govt_fee_inr, agent_fee_inr, status, reference_code, notes
    ) VALUES (?, ?, ?, ?, ?, 'held', ?, ?)
  `).run(
    requestId,
    req.user.id,
    totalFee,
    govtFee,
    agentFee,
    escRef,
    'Simulated escrow initiated and held pending certificate issuance.'
  );

  writeAudit({
    actor: req.user,
    action: 'REQUEST_SUBMITTED',
    entityType: 'request',
    entityId: refId,
    details: { service_code: service.code, govt_fee_inr: govtFee, agent_fee_inr: agentFee, total_fee_inr: totalFee, escrow_ref: escRef },
    req,
  });

  const hydrated = hydrateRequest(getRequestFullRow(requestId));
  res.status(201).json({ request: hydrated });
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
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!request) {
    return res.status(404).json({ error: 'Request not found' });
  }

  if (req.user.role === 'citizen' && request.citizen_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden: you cannot upload to another citizen\'s request.' });
  }
  if (req.user.role === 'agent' && request.agent_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden: not assigned to this request.' });
  }

  if (!req.file) {
    return res.status(400).json({ error: 'Please attach a valid PDF or image file (max 5 MB).' });
  }

  const docType = String(req.body?.doc_type || 'supporting_doc').trim();
  const checklistItemId = req.body?.checklist_item_id ? Number(req.body.checklist_item_id) : null;

  const latest = db
    .prepare('SELECT * FROM request_documents WHERE request_id = ? AND doc_type = ? AND is_latest = 1')
    .get(request.id, docType);

  if (latest && latest.status === 'approved') {
    return res.status(409).json({
      error: 'This document is already approved and locked. Only flagged documents can be re-uploaded.',
    });
  }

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
    checklistItemId ?? latest?.checklist_item_id ?? null,
    docType,
    nextVersion,
    sanitizeFilename(req.file.originalname),
    req.file.filename,
    req.file.mimetype,
    req.file.size,
    req.user.id
  );

  // If this was a v2+ re-upload and no other flagged docs remain, move request back to doc_review
  if (nextVersion > 1 && request.stage === 'action_required') {
    const remainingFlagged = db
      .prepare("SELECT COUNT(*) AS count FROM request_documents WHERE request_id = ? AND is_latest = 1 AND status = 'flagged'")
      .get(request.id);
    if ((remainingFlagged?.count ?? 0) === 0) {
      db.prepare("UPDATE requests SET stage = 'doc_review', updated_at = datetime('now') WHERE id = ?")
        .run(request.id);
    }
  }

  writeAudit({
    actor: req.user,
    action: nextVersion > 1 ? 'DOCUMENT_REUPLOADED' : 'DOCUMENT_UPLOADED',
    entityType: 'request_document',
    entityId: info.lastInsertRowid,
    details: { ref_id: request.ref_id, doc_type: docType, version: nextVersion },
    req,
  });

  const hydrated = hydrateRequest(getRequestFullRow(request.id));
  res.status(201).json({ request: hydrated, uploaded_version: nextVersion });
});

// Verified Agent claims an open request from the marketplace (409 on race/conflict)
router.post('/:id/claim', authenticate, requireVerifiedAgent, (req, res) => {
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!request) {
    return res.status(404).json({ error: 'Request not found' });
  }
  if (request.agent_id !== null || request.stage !== 'submitted') {
    return res.status(409).json({ error: 'This request has already been claimed by another agent.' });
  }

  const result = db.prepare(`
    UPDATE requests
    SET agent_id = ?, stage = 'assigned', assigned_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ? AND agent_id IS NULL AND stage = 'submitted'
  `).run(req.user.id, request.id);

  if (result.changes === 0) {
    return res.status(409).json({ error: 'Request could not be claimed due to a concurrent update.' });
  }

  // Attach payee to active escrow transaction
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
  });

  res.json({ request: hydrateRequest(getRequestFullRow(request.id)) });
});

// Agent moves assigned request to doc_review
router.post('/:id/start-review', authenticate, requireVerifiedAgent, (req, res) => {
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (request.agent_id !== req.user.id) return res.status(403).json({ error: 'Forbidden: not assigned to you.' });
  if (request.stage !== 'assigned') return res.status(409).json({ error: 'Request is not in assigned stage.' });

  db.prepare("UPDATE requests SET stage = 'doc_review', updated_at = datetime('now') WHERE id = ?").run(request.id);

  writeAudit({
    actor: req.user,
    action: 'STAGE_DOC_REVIEW',
    entityType: 'request',
    entityId: request.ref_id,
    req,
  });

  res.json({ request: hydrateRequest(getRequestFullRow(request.id)) });
});

// Agent reviews individual document (approve or flag)
router.patch('/:id/documents/:docId/review', authenticate, requireVerifiedAgent, (req, res) => {
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (request.agent_id !== req.user.id) return res.status(403).json({ error: 'Forbidden: not assigned to you.' });

  const doc = db.prepare('SELECT * FROM request_documents WHERE id = ? AND request_id = ?').get(req.params.docId, request.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  if (!doc.is_latest) return res.status(409).json({ error: 'Only the latest version of a document can be reviewed.' });

  const decision = req.body?.status;
  const note = String(req.body?.note || '').trim();
  if (!['approved', 'flagged'].includes(decision)) {
    return res.status(400).json({ error: 'Status must be "approved" or "flagged".' });
  }
  if (decision === 'flagged' && !note) {
    return res.status(400).json({ error: 'Please provide a clear reason when flagging a document.' });
  }

  db.prepare(`
    UPDATE request_documents
    SET status = ?, reviewer_note = ?, reviewed_by = ?, reviewed_at = datetime('now')
    WHERE id = ?
  `).run(decision, note, req.user.id, doc.id);

  if (decision === 'flagged') {
    db.prepare("UPDATE requests SET stage = 'action_required', updated_at = datetime('now') WHERE id = ?").run(request.id);
  } else if (request.stage === 'assigned') {
    db.prepare("UPDATE requests SET stage = 'doc_review', updated_at = datetime('now') WHERE id = ?").run(request.id);
  }

  writeAudit({
    actor: req.user,
    action: decision === 'approved' ? 'DOCUMENT_APPROVED' : 'DOCUMENT_FLAGGED',
    entityType: 'request_document',
    entityId: doc.id,
    details: { ref_id: request.ref_id, doc_type: doc.doc_type, version: doc.version, note },
    req,
  });

  res.json({ request: hydrateRequest(getRequestFullRow(request.id)) });
});

// Agent submits Govt Portal Acknowledgement number -> govt_processing
router.post('/:id/govt-ack', authenticate, requireVerifiedAgent, (req, res) => {
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (request.agent_id !== req.user.id) return res.status(403).json({ error: 'Forbidden: not assigned to you.' });
  if (!['assigned', 'doc_review', 'govt_processing'].includes(request.stage)) {
    return res.status(409).json({ error: `Cannot submit government acknowledgement from stage "${request.stage}".` });
  }

  const flagged = db
    .prepare("SELECT COUNT(*) AS count FROM request_documents WHERE request_id = ? AND is_latest = 1 AND status = 'flagged'")
    .get(request.id);
  if ((flagged?.count ?? 0) > 0) {
    return res.status(409).json({ error: 'Resolve all flagged documents before submitting to the government portal.' });
  }

  const ackNumber = String(req.body?.govt_ack_number || '').trim().toUpperCase();
  if (ackNumber.length < 4) {
    return res.status(400).json({ error: 'Please enter a valid government acknowledgement number.' });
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
  });

  res.json({ request: hydrateRequest(getRequestFullRow(request.id)) });
});

// Agent issues final certificate PDF -> issued
router.post('/:id/issue', authenticate, requireVerifiedAgent, upload.single('certificate'), (req, res) => {
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (request.agent_id !== req.user.id) return res.status(403).json({ error: 'Forbidden: not assigned to you.' });
  if (!['govt_processing', 'doc_review'].includes(request.stage)) {
    return res.status(409).json({ error: `Certificate cannot be issued from stage "${request.stage}".` });
  }

  const certNumber = String(req.body?.certificate_number || '').trim().toUpperCase();
  if (certNumber.length < 4) {
    return res.status(400).json({ error: 'Please provide the issued certificate number.' });
  }

  const filePath = req.file ? req.file.filename : request.certificate_file_path;
  const fileName = req.file ? sanitizeFilename(req.file.originalname) : request.certificate_file_name;
  const fileMime = req.file ? req.file.mimetype : request.certificate_file_mime;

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
  `).run(certNumber, filePath, fileName, fileMime, request.id);

  writeAudit({
    actor: req.user,
    action: 'CERTIFICATE_ISSUED',
    entityType: 'request',
    entityId: request.ref_id,
    details: { certificate_number: certNumber, has_file: Boolean(req.file) },
    req,
  });

  res.json({ request: hydrateRequest(getRequestFullRow(request.id)) });
});

// Citizen confirms receipt -> completed & escrow released
router.post('/:id/complete', authenticate, requireRole('citizen', 'admin'), (req, res) => {
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (req.user.role === 'citizen' && request.citizen_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden: only the requesting citizen can confirm completion.' });
  }
  if (request.stage !== 'issued') {
    return res.status(409).json({ error: 'Only issued requests can be marked completed.' });
  }

  db.prepare("UPDATE requests SET stage = 'completed', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
    .run(request.id);

  db.prepare(`
    UPDATE escrow_transactions
    SET status = 'released', notes = 'Simulated escrow released upon citizen confirmation.', updated_at = datetime('now')
    WHERE request_id = ? AND status IN ('initiated', 'held')
  `).run(request.id);

  if (request.agent_id) {
    db.prepare('UPDATE agent_profiles SET completed_count = completed_count + 1 WHERE user_id = ?').run(request.agent_id);
  }

  writeAudit({
    actor: req.user,
    action: 'REQUEST_COMPLETED_ESCROW_RELEASED',
    entityType: 'request',
    entityId: request.ref_id,
    details: { released_agent_fee: request.agent_fee_inr },
    req,
  });

  res.json({ request: hydrateRequest(getRequestFullRow(request.id)) });
});

// Citizen rates completed/issued request
router.post('/:id/rating', authenticate, requireRole('citizen'), (req, res) => {
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (request.citizen_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  if (!['issued', 'completed'].includes(request.stage)) {
    return res.status(409).json({ error: 'Ratings are allowed only after certificate issuance.' });
  }
  if (!request.agent_id) {
    return res.status(409).json({ error: 'No agent assigned to rate.' });
  }

  const score = Number(req.body?.score);
  const comment = String(req.body?.comment || '').trim().slice(0, 500);
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    return res.status(400).json({ error: 'Score must be an integer between 1 and 5.' });
  }

  const existing = db.prepare('SELECT id FROM ratings WHERE request_id = ?').get(request.id);
  if (existing) {
    return res.status(409).json({ error: 'You have already rated this request.' });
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
  });

  res.status(201).json({ request: hydrateRequest(getRequestFullRow(request.id)) });
});

// Citizen opens a dispute
router.post('/:id/dispute', authenticate, requireRole('citizen'), (req, res) => {
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (request.citizen_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });

  const reason = String(req.body?.reason || '').trim();
  const description = String(req.body?.description || '').trim();
  if (reason.length < 3) {
    return res.status(400).json({ error: 'Please select or enter a dispute reason.' });
  }

  const openExisting = db
    .prepare("SELECT id FROM disputes WHERE request_id = ? AND status IN ('open', 'under_review')")
    .get(request.id);
  if (openExisting) {
    return res.status(409).json({ error: 'An active dispute is already open for this request.' });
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
  });

  res.status(201).json({ request: hydrateRequest(getRequestFullRow(request.id)) });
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
