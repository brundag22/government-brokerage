import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { writeAudit } from '../utils/audit.js';

const router = Router();

router.post('/register', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const role = req.body?.role === 'agent' ? 'agent' : 'citizen';
  const phone = String(req.body?.phone || '').trim();
  const district = String(req.body?.district || 'Bengaluru Urban').trim();

  if (name.length < 2) {
    return res.status(400).json({ error: 'Name must be at least 2 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, phone, district)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(name, email, passwordHash, role, phone, district);

  const userId = info.lastInsertRowid;

  if (role === 'agent') {
    const licenseId = String(req.body?.license_id || `KA-FAC-${String(userId).padStart(4, '0')}`).trim();
    const serviceAreas = String(req.body?.service_areas || district).trim();
    const bio = String(req.body?.bio || '').trim();
    db.prepare(`
      INSERT INTO agent_profiles (user_id, license_id, district, service_areas, kyc_status, bio)
      VALUES (?, ?, ?, ?, 'pending', ?)
    `).run(userId, licenseId, district, serviceAreas, bio);
  }

  const user = db
    .prepare('SELECT id, name, email, role, phone, district, is_active, created_at FROM users WHERE id = ?')
    .get(userId);
  if (role === 'agent') {
    user.agent_profile = db
      .prepare('SELECT id, license_id, district, service_areas, kyc_status, kyc_notes, bio, avg_rating, completed_count, verified_at FROM agent_profiles WHERE user_id = ?')
      .get(userId);
  }

  writeAudit({
    actor: user,
    action: role === 'agent' ? 'AGENT_REGISTERED' : 'CITIZEN_REGISTERED',
    entityType: 'user',
    entityId: user.id,
    details: { email: user.email, district },
    req,
  });

  const token = signToken(user);
  res.status(201).json({ token, user });
});

router.post('/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (!row.is_active) {
    return res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
  }

  const user = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    phone: row.phone,
    district: row.district,
    is_active: row.is_active,
    created_at: row.created_at,
  };

  if (user.role === 'agent') {
    user.agent_profile = db
      .prepare('SELECT id, license_id, district, service_areas, kyc_status, kyc_notes, bio, avg_rating, completed_count, verified_at FROM agent_profiles WHERE user_id = ?')
      .get(user.id) || null;
  }

  writeAudit({
    actor: user,
    action: 'USER_LOGIN',
    entityType: 'user',
    entityId: user.id,
    details: { role: user.role },
    req,
  });

  const token = signToken(user);
  res.json({ token, user });
});

router.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

export default router;
