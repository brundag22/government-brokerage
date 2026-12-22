import { Router } from 'express';
import { db } from '../db.js';

const router = Router();

router.get('/categories', (_req, res) => {
  const categories = db
    .prepare('SELECT * FROM service_categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC')
    .all();
  res.json({ categories });
});

router.get('/services', (req, res) => {
  const categorySlug = String(req.query?.category || '').trim();
  const q = String(req.query?.q || '').trim().toLowerCase();

  let sql = `
    SELECT s.*, c.name AS category_name, c.slug AS category_slug
    FROM services s
    JOIN service_categories c ON c.id = s.category_id
    WHERE s.is_active = 1 AND c.is_active = 1
  `;
  const params = [];

  if (categorySlug && categorySlug !== 'all') {
    sql += ' AND c.slug = ?';
    params.push(categorySlug);
  }
  if (q) {
    sql += ' AND (LOWER(s.name) LIKE ? OR LOWER(s.department) LIKE ? OR LOWER(s.code) LIKE ? OR LOWER(s.description) LIKE ?)';
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  sql += ' ORDER BY c.sort_order ASC, s.name ASC';

  const services = db.prepare(sql).all(...params);
  const chkStmt = db.prepare(
    'SELECT id, service_id, doc_type, label, description, is_required, accepted_formats, sort_order FROM service_checklist_items WHERE service_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC'
  );

  for (const svc of services) {
    svc.checklist = chkStmt.all(svc.id);
    svc.max_total_fee_inr = svc.govt_fee_inr + svc.max_agent_fee_inr;
  }

  res.json({ services });
});

router.get('/services/:id', (req, res) => {
  const svc = db
    .prepare(`
      SELECT s.*, c.name AS category_name, c.slug AS category_slug
      FROM services s
      JOIN service_categories c ON c.id = s.category_id
      WHERE s.id = ?
    `)
    .get(req.params.id);

  if (!svc) {
    return res.status(404).json({ error: 'Service not found' });
  }
  svc.checklist = db
    .prepare('SELECT id, service_id, doc_type, label, description, is_required, accepted_formats, sort_order FROM service_checklist_items WHERE service_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all(svc.id);
  svc.max_total_fee_inr = svc.govt_fee_inr + svc.max_agent_fee_inr;

  res.json({ service: svc });
});

export default router;
