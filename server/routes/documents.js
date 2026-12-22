import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, UPLOADS_DIR } from '../db.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();

// Strictly RBAC-gated private file download/preview
router.get('/:id/file', authenticate, (req, res) => {
  const doc = db
    .prepare(`
      SELECT d.*, r.citizen_id, r.agent_id
      FROM request_documents d
      JOIN requests r ON r.id = d.request_id
      WHERE d.id = ?
    `)
    .get(req.params.id);

  if (!doc) {
    return res.status(404).json({ error: 'Document not found' });
  }

  const isOwnerCitizen = req.user.role === 'citizen' && doc.citizen_id === req.user.id;
  const isAssignedAgent = req.user.role === 'agent' && doc.agent_id === req.user.id;
  const isAdmin = req.user.role === 'admin';

  if (!isOwnerCitizen && !isAssignedAgent && !isAdmin) {
    return res.status(403).json({ error: 'Forbidden: you do not have permission to view this document.' });
  }

  const safePath = path.resolve(UPLOADS_DIR, path.basename(doc.stored_name));
  if (!safePath.startsWith(path.resolve(UPLOADS_DIR)) || !fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Document file is unavailable on disk.' });
  }

  res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${doc.original_name.replace(/"/g, '')}"`);
  res.sendFile(safePath);
});

// Download issued certificate PDF for a request
router.get('/certificate/:requestId', authenticate, (req, res) => {
  const request = db
    .prepare('SELECT id, citizen_id, agent_id, certificate_file_path, certificate_file_name, certificate_file_mime FROM requests WHERE id = ?')
    .get(req.params.requestId);

  if (!request) {
    return res.status(404).json({ error: 'Request not found' });
  }

  const isOwnerCitizen = req.user.role === 'citizen' && request.citizen_id === req.user.id;
  const isAssignedAgent = req.user.role === 'agent' && request.agent_id === req.user.id;
  const isAdmin = req.user.role === 'admin';

  if (!isOwnerCitizen && !isAssignedAgent && !isAdmin) {
    return res.status(403).json({ error: 'Forbidden: cannot access this certificate.' });
  }

  if (!request.certificate_file_path) {
    return res.status(404).json({ error: 'Certificate has not been issued yet.' });
  }

  const safePath = path.resolve(UPLOADS_DIR, path.basename(request.certificate_file_path));
  if (!safePath.startsWith(path.resolve(UPLOADS_DIR)) || !fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Certificate file is unavailable on disk.' });
  }

  res.setHeader('Content-Type', request.certificate_file_mime || 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${(request.certificate_file_name || 'certificate.pdf').replace(/"/g, '')}"`);
  res.sendFile(safePath);
});

export default router;
