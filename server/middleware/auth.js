import jwt from 'jsonwebtoken';
import { db } from '../db.js';

export const JWT_SECRET = process.env.JWT_SECRET || 'govbridge-local-dev-secret-change-in-production';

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
