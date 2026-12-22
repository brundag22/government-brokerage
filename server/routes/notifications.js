import { Router } from 'express';
import { db } from '../db.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();

router.use(authenticate);

// List user's in-app notifications + live overdue SLA alerts scoped by role
router.get('/', (req, res) => {
  const notifications = db
    .prepare(`
      SELECT n.*, r.ref_id
      FROM notifications n
      LEFT JOIN requests r ON r.id = n.request_id
      WHERE n.user_id = ?
      ORDER BY n.id DESC
      LIMIT 40
    `)
    .all(req.user.id);

  const unreadCount = Number(
    db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id)?.count || 0
  );

  // Live SLA overdue alerts (role-scoped)
  let overdueSql = `
    SELECT r.id, r.ref_id, r.stage, r.sla_due_at, r.district, s.name AS service_name
    FROM requests r
    JOIN services s ON s.id = r.service_id
    WHERE r.stage NOT IN ('issued', 'completed') AND datetime(r.sla_due_at) < datetime('now')
  `;
  const params = [];
  if (req.user.role === 'citizen') {
    overdueSql += ' AND r.citizen_id = ?';
    params.push(req.user.id);
  } else if (req.user.role === 'agent') {
    overdueSql += ' AND r.agent_id = ?';
    params.push(req.user.id);
  }
  overdueSql += ' ORDER BY r.sla_due_at ASC LIMIT 25';

  const overdueAlerts = db.prepare(overdueSql).all(...params);

  res.json({
    notifications,
    unread_count: unreadCount,
    overdue_alerts: overdueAlerts,
  });
});

router.patch('/:id/read', (req, res) => {
  const info = db
    .prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user.id);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Notification not found' });
  }
  res.json({ ok: true });
});

router.post('/read-all', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(req.user.id);
  res.json({ ok: true });
});

export default router;
