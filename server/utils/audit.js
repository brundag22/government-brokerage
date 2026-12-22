import { db } from '../db.js';

export function writeAudit({
  actor = null,
  action,
  entityType,
  entityId = '',
  details = {},
  req = null,
}) {
  try {
    const ip = req
      ? (req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.socket?.remoteAddress || '')
      : '';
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
  } catch (err) {
    console.error('[audit] Failed to write audit log:', err.message);
  }
}
