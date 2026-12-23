import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, withTransaction } from '../db.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { writeAudit, notifyAdmins } from '../utils/audit.js';
import { sendMail, getAppBaseUrl } from '../utils/mailer.js';

const router = Router();

const authWindowMs = Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const loginLimiter = createRateLimiter({
  windowMs: authWindowMs,
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 20),
  message: 'Too many login attempts. Please wait before trying again.',
});
const registerLimiter = createRateLimiter({
  windowMs: authWindowMs,
  max: Number(process.env.REGISTER_RATE_LIMIT_MAX || 10),
  message: 'Too many registration attempts. Please wait before trying again.',
});
const tokenLimiter = createRateLimiter({
  windowMs: authWindowMs,
  max: Number(process.env.TOKEN_RATE_LIMIT_MAX || 15),
  message: 'Too many verification/reset attempts. Please wait before trying again.',
});

function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function createAuthToken(userId, purpose, ttlHours = 24) {
  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();

  // Invalidate prior unused tokens of the same purpose for this user
  db.prepare("UPDATE auth_tokens SET used_at = datetime('now') WHERE user_id = ? AND purpose = ? AND used_at IS NULL")
    .run(userId, purpose);

  db.prepare(`
    INSERT INTO auth_tokens (user_id, token_hash, purpose, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(userId, tokenHash, purpose, expiresAt);

  return { rawToken, expiresAt };
}

router.post('/register', registerLimiter, async (req, res) => {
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

  const passwordHash = bcrypt.hashSync(password, 10);

  let created;
  try {
    created = withTransaction(() => {
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        const dup = new Error('An account with this email already exists.');
        dup.status = 409;
        throw dup;
      }

      const info = db.prepare(`
        INSERT INTO users (name, email, password_hash, role, phone, district, email_verified)
        VALUES (?, ?, ?, ?, ?, ?, 0)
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

      const createdUser = db
        .prepare('SELECT id, name, email, role, phone, district, is_active, email_verified, created_at FROM users WHERE id = ?')
        .get(userId);
      if (role === 'agent') {
        createdUser.agent_profile = db
          .prepare('SELECT id, license_id, district, service_areas, kyc_status, kyc_notes, bio, avg_rating, completed_count, verified_at FROM agent_profiles WHERE user_id = ?')
          .get(userId);
        notifyAdmins({
          type: 'kyc_submitted',
          title: `New agent KYC pending: ${createdUser.name}`,
          message: `License ${createdUser.agent_profile.license_id} (${district})`,
        });
      }

      const { rawToken } = createAuthToken(userId, 'email_verify', 24);

      writeAudit({
        actor: createdUser,
        action: role === 'agent' ? 'AGENT_REGISTERED' : 'CITIZEN_REGISTERED',
        entityType: 'user',
        entityId: createdUser.id,
        details: { email: createdUser.email, district },
        req,
        strict: true,
      });

      return { user: createdUser, verifyToken: rawToken };
    });
  } catch (err) {
    if (err?.status === 409) {
      return res.status(409).json({ error: err.message });
    }
    throw err;
  }

  const verifyUrl = `${getAppBaseUrl(req)}/#/verify-email?token=${encodeURIComponent(created.verifyToken)}`;
  await sendMail({
    to: created.user.email,
    subject: 'Verify your GovBridge email address',
    text: `Hello ${created.user.name}, please verify your email using this link: ${verifyUrl}`,
    actionUrl: verifyUrl,
  });

  const token = signToken(created.user);
  res.status(201).json({
    token,
    user: created.user,
    verification_email_sent: true,
    ...(process.env.NODE_ENV !== 'production' ? { dev_verify_token: created.verifyToken } : {}),
  });
});

router.post('/verify-email', tokenLimiter, (req, res) => {
  const rawToken = String(req.body?.token || '').trim();
  if (!rawToken) return res.status(400).json({ error: 'Verification token is required.' });

  const tokenHash = hashToken(rawToken);
  try {
    const user = withTransaction(() => {
      const row = db.prepare("SELECT * FROM auth_tokens WHERE token_hash = ? AND purpose = 'email_verify'").get(tokenHash);
      if (!row) {
        const e = new Error('Invalid verification token.');
        e.status = 400;
        throw e;
      }
      if (row.used_at) {
        const e = new Error('This verification link has already been used.');
        e.status = 409;
        throw e;
      }
      if (new Date(row.expires_at).getTime() < Date.now()) {
        const e = new Error('This verification link has expired. Request a new one.');
        e.status = 410;
        throw e;
      }

      db.prepare("UPDATE auth_tokens SET used_at = datetime('now') WHERE id = ?").run(row.id);
      db.prepare("UPDATE users SET email_verified = 1, email_verified_at = datetime('now') WHERE id = ?").run(row.user_id);

      const updated = db
        .prepare('SELECT id, name, email, role, phone, district, is_active, email_verified, email_verified_at, created_at FROM users WHERE id = ?')
        .get(row.user_id);

      writeAudit({
        actor: updated,
        action: 'EMAIL_VERIFIED',
        entityType: 'user',
        entityId: updated.id,
        req,
        strict: true,
      });

      return updated;
    });

    res.json({ ok: true, user });
  } catch (err) {
    if (err?.status) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

router.post('/resend-verification', authenticate, tokenLimiter, async (req, res) => {
  const row = db.prepare('SELECT id, name, email, email_verified FROM users WHERE id = ?').get(req.user.id);
  if (row?.email_verified) {
    return res.json({ ok: true, already_verified: true });
  }

  const { rawToken } = withTransaction(() => createAuthToken(row.id, 'email_verify', 24));
  const verifyUrl = `${getAppBaseUrl(req)}/#/verify-email?token=${encodeURIComponent(rawToken)}`;
  await sendMail({
    to: row.email,
    subject: 'Verify your GovBridge email address',
    text: `Hello ${row.name}, verify your email here: ${verifyUrl}`,
    actionUrl: verifyUrl,
  });

  res.json({
    ok: true,
    ...(process.env.NODE_ENV !== 'production' ? { dev_verify_token: rawToken } : {}),
  });
});

router.post('/forgot-password', tokenLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const genericMsg = 'If an account exists for this email, a password reset link has been sent.';
  if (!email) return res.status(400).json({ error: 'Email address is required.' });

  const row = db.prepare('SELECT id, name, email, is_active FROM users WHERE email = ?').get(email);
  let devToken;
  if (row && row.is_active) {
    const { rawToken } = withTransaction(() => createAuthToken(row.id, 'password_reset', 1));
    devToken = rawToken;
    const resetUrl = `${getAppBaseUrl(req)}/#/reset-password?token=${encodeURIComponent(rawToken)}`;
    await sendMail({
      to: row.email,
      subject: 'Reset your GovBridge password',
      text: `Hello ${row.name}, reset your password using this 1-hour link: ${resetUrl}`,
      actionUrl: resetUrl,
    });
    writeAudit({
      actor: { id: row.id, name: row.name, role: 'user' },
      action: 'PASSWORD_RESET_REQUESTED',
      entityType: 'user',
      entityId: row.id,
      req,
    });
  }

  res.json({
    ok: true,
    message: genericMsg,
    ...(process.env.NODE_ENV !== 'production' && devToken ? { dev_reset_token: devToken } : {}),
  });
});

router.post('/reset-password', tokenLimiter, (req, res) => {
  const rawToken = String(req.body?.token || '').trim();
  const newPassword = String(req.body?.password || '');

  if (!rawToken) return res.status(400).json({ error: 'Reset token is required.' });
  if (newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });

  const tokenHash = hashToken(rawToken);
  const passwordHash = bcrypt.hashSync(newPassword, 10);

  try {
    withTransaction(() => {
      const row = db.prepare("SELECT * FROM auth_tokens WHERE token_hash = ? AND purpose = 'password_reset'").get(tokenHash);
      if (!row) {
        const e = new Error('Invalid password reset token.');
        e.status = 400;
        throw e;
      }
      if (row.used_at) {
        const e = new Error('This password reset link has already been used.');
        e.status = 409;
        throw e;
      }
      if (new Date(row.expires_at).getTime() < Date.now()) {
        const e = new Error('This password reset link has expired. Please request a new one.');
        e.status = 410;
        throw e;
      }

      db.prepare("UPDATE auth_tokens SET used_at = datetime('now') WHERE id = ?").run(row.id);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, row.user_id);

      const user = db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(row.user_id);
      writeAudit({
        actor: user,
        action: 'PASSWORD_RESET_COMPLETED',
        entityType: 'user',
        entityId: row.user_id,
        req,
        strict: true,
      });
    });

    res.json({ ok: true, message: 'Password updated. You can now sign in.' });
  } catch (err) {
    if (err?.status) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

router.post('/login', loginLimiter, (req, res) => {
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
    email_verified: Boolean(row.email_verified),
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
  const extra = db.prepare('SELECT email_verified, email_verified_at FROM users WHERE id = ?').get(req.user.id);
  res.json({
    user: {
      ...req.user,
      email_verified: Boolean(extra?.email_verified),
      email_verified_at: extra?.email_verified_at || null,
    },
  });
});

export default router;
