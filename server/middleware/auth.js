import jwt from 'jsonwebtoken';
import { db } from '../db.js';

const DEV_FALLBACK_SECRET = 'govbridge-local-dev-secret-change-in-production';
const PLACEHOLDER_SECRETS = new Set([
  DEV_FALLBACK_SECRET,
  'change-this-to-a-long-random-secret',
  'secret',
  'changeme',
]);

export function resolveJwtSecret(env = process.env) {
  const configured = String(env.JWT_SECRET || '').trim();
  const isProd = env.NODE_ENV === 'production';

  if (isProd) {
    if (!configured || configured.length < 32 || PLACEHOLDER_SECRETS.has(configured)) {
      throw new Error(
        'JWT_SECRET must be set to a non-placeholder random string of at least 32 characters in production.'
      );
    }
    return configured;
  }

  if (!configured) {
    console.warn('[auth] JWT_SECRET not set; using development fallback secret (do not use in production).');
    return DEV_FALLBACK_SECRET;
  }
  return configured;
}

export const JWT_SECRET = resolveJwtSecret();

export function signToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, email: user.email, name: user.name },
    JWT_SECRET,
    { expiresIn: '24h' }
  );
}

export function authenticate(req, res, next) {
  let token = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (req.query?.token) {
    token = String(req.query.token);
  }

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare('SELECT id, name, email, role, phone, district, is_active, created_at FROM users WHERE id = ?')
      .get(payload.id);

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'Account unavailable or disabled' });
    }

    if (user.role === 'agent') {
      const profile = db
        .prepare('SELECT id, license_id, district, service_areas, kyc_status, kyc_notes, bio, avg_rating, completed_count, verified_at FROM agent_profiles WHERE user_id = ?')
        .get(user.id);
      user.agent_profile = profile || null;
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient role permissions' });
    }
    next();
  };
}

export function requireVerifiedAgent(req, res, next) {
  if (!req.user || req.user.role !== 'agent') {
    return res.status(403).json({ error: 'Forbidden: agent access required' });
  }
  const profile = db
    .prepare('SELECT kyc_status FROM agent_profiles WHERE user_id = ?')
    .get(req.user.id);
  if (!profile || profile.kyc_status !== 'verified') {
    return res.status(403).json({
      error: 'Admin KYC verification is required before accessing the marketplace or processing requests.',
      kyc_status: profile?.kyc_status || 'pending',
    });
  }
  next();
}
