import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, withTransaction } from '../db.js';
import { signToken } from '../middleware/auth.js';
import { writeAudit } from '../utils/audit.js';
import { KARNATAKA_CATALOG_PRESET } from '../utils/catalogPreset.js';
import crypto from 'node:crypto';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = Router();
const setupLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.SETUP_RATE_LIMIT_MAX || 5),
  message: 'Too many setup attempts. Please wait before trying again.',
});

export function hasAdminUser() {
  const row = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get();
  return (row?.count ?? 0) > 0;
}

router.get('/status', (_req, res) => {
  const needsSetup = !hasAdminUser();
  res.json({
    needsSetup,
    mode: 'live',
  });
});

router.post('/admin', setupLimiter, (req, res) => {
  const configuredToken = String(process.env.SETUP_TOKEN || '');
  const suppliedToken = String(req.get('x-setup-token') || req.body?.setup_token || '');
  const configured = Buffer.from(configuredToken);
  const supplied = Buffer.from(suppliedToken);
  const tokenValid = configured.length >= 32 && supplied.length === configured.length && crypto.timingSafeEqual(configured, supplied);
  if (!tokenValid) {
    return res.status(configured.length >= 32 ? 401 : 503).json({
      error: configured.length >= 32 ? 'A valid setup token is required.' : 'First-admin setup is not configured.',
    });
  }
  if (req.body?.privacy_consent !== true) {
    return res.status(400).json({ error: 'Please review the privacy notice and consent before creating the administrator account.' });
  }

  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const phone = String(req.body?.phone || '').trim();
  const district = String(req.body?.district || 'Bengaluru Urban').trim();
  const loadCatalogPreset = Boolean(req.body?.loadCatalogPreset);

  if (name.length < 2) {
    return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);

  let result;
  try {
    result = withTransaction(() => {
      if (hasAdminUser()) {
        const conflict = new Error('Initial setup has already been completed. Please sign in.');
        conflict.status = 409;
        throw conflict;
      }

      const info = db.prepare(`
        INSERT INTO users (name, email, password_hash, role, phone, district, privacy_consent_at, privacy_notice_version)
        VALUES (?, ?, ?, 'admin', ?, ?, datetime('now'), 'draft-1')
      `).run(name, email, passwordHash, phone, district);

      const user = db
        .prepare('SELECT id, name, email, role, phone, district, is_active, created_at FROM users WHERE id = ?')
        .get(info.lastInsertRowid);

      let presetLoaded = false;
      if (loadCatalogPreset) {
        insertCatalogPreset();
        presetLoaded = true;
      }

      writeAudit({
        actor: user,
        action: 'SETUP_ADMIN_CREATED',
        entityType: 'user',
        entityId: user.id,
        details: { email: user.email, presetLoaded },
        req,
        strict: true,
      });

      return { user, presetLoaded };
    });
  } catch (err) {
    if (err?.status === 409) {
      return res.status(409).json({ error: err.message });
    }
    throw err;
  }

  const token = signToken(result.user);
  res.status(201).json({ token, user: result.user, presetLoaded: result.presetLoaded });
});

export function insertCatalogPreset() {
  const catStmt = db.prepare(`
    INSERT OR IGNORE INTO service_categories (name, slug, description, sort_order)
    VALUES (?, ?, ?, ?)
  `);
  const getCatStmt = db.prepare('SELECT id FROM service_categories WHERE slug = ?');
  const svcStmt = db.prepare(`
    INSERT OR IGNORE INTO services (
      category_id, code, name, department, description,
      eligibility_text, timeline_note, form_schema_json, is_verified_data,
      govt_fee_inr, max_agent_fee_inr, sla_days
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const getSvcStmt = db.prepare('SELECT id FROM services WHERE code = ?');
  const chkCountStmt = db.prepare('SELECT COUNT(*) AS count FROM service_checklist_items WHERE service_id = ?');
  const chkStmt = db.prepare(`
    INSERT INTO service_checklist_items (service_id, doc_type, label, description, is_required, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  let servicesAdded = 0;
  for (const cat of KARNATAKA_CATALOG_PRESET) {
    catStmt.run(cat.name, cat.slug, cat.description, cat.sort_order);
    const catRow = getCatStmt.get(cat.slug);
    for (const svc of cat.services) {
      const res = svcStmt.run(
        catRow.id,
        svc.code,
        svc.name,
        svc.department,
        svc.description,
        svc.eligibility_text || '',
        svc.timeline_note || '',
        JSON.stringify(svc.form_schema || []),
        svc.is_verified_data ? 1 : 0,
        svc.govt_fee_inr,
        svc.max_agent_fee_inr,
        svc.sla_days
      );
      if (res.changes > 0) servicesAdded++;
      const svcRow = getSvcStmt.get(svc.code);
      const existingChk = chkCountStmt.get(svcRow.id);
      if ((existingChk?.count ?? 0) === 0) {
        svc.checklist.forEach((item, idx) => {
          chkStmt.run(svcRow.id, item.doc_type, item.label, item.description, item.is_required, idx + 1);
        });
      }
    }
  }
  return servicesAdded;
}

export default router;
