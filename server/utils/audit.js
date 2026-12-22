import { db } from '../db.js';

export function writeAudit({
  actor = null,
  action,
  entityType,
  entityId = '',
  details = {},
  req = null,
  strict = false,
}) {
  const ip = req
    ? (req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.socket?.remoteAddress || '')
    : '';
  const run = () =>
    db.prepare(`
      INSERT INTO audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, details_json, ip_address)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      actor?.id ?? null,
      actor?.name ?? 'system',
      actor?.role ?? 'system',
      action,
      entityType,
      String(entityId ?? ''),
      JSON.stringify(details ?? {}),
      ip
    );

  if (strict) {
    return run();
  }
  try {
    return run();
  } catch (err) {
    console.error('[audit] Failed to write audit log:', err.message);
    return null;
  }
}

export function createNotification({ userId, requestId = null, type, title, message = '' }) {
  if (!userId || !title) return null;
  try {
    return db.prepare(`
      INSERT INTO notifications (user_id, request_id, type, title, message)
      VALUES (?, ?, ?, ?, ?)
    `).run(userId, requestId, type, title, message);
  } catch (err) {
    console.error('[notifications] Failed to create notification:', err.message);
    return null;
  }
}

export function notifyAdmins({ requestId = null, type, title, message = '' }) {
  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin' AND is_active = 1").all();
  for (const admin of admins) {
    createNotification({ userId: admin.id, requestId, type, title, message });
  }
}
