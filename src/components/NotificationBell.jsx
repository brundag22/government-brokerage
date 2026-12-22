import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Bell, AlertTriangle, CheckCheck, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { formatDateTime, formatSlaRemaining } from '../lib/format.js';

export function NotificationBell({ user }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [overdueAlerts, setOverdueAlerts] = useState([]);
  const wrapRef = useRef(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/notifications');
      setNotifications(data.notifications || []);
      setUnreadCount(Number(data.unread_count || 0));
      setOverdueAlerts(data.overdue_alerts || []);
    } catch (err) {
      setError(err.message || 'Failed to load alerts.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 45_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const markRead = async (id) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch { /* ignore */ }
  };

  const markAllRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      setUnreadCount(0);
    } catch { /* ignore */ }
  };

  if (!user) return null;
  const totalBadge = unreadCount + overdueAlerts.length;

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className="btn btn-secondary btn-icon"
        onClick={() => { setOpen((v) => !v); if (!open) load(); }}
        aria-label={`Notifications (${totalBadge})`}
        title="Notifications & SLA alerts"
        style={{ position: 'relative' }}
      >
        <Bell size={16} />
        {totalBadge > 0 && (
          <span
            className="mono"
            style={{
              position: 'absolute',
              top: -5,
              right: -5,
              minWidth: 18,
              height: 18,
              padding: '0 4px',
              borderRadius: 999,
              fontSize: 10,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: overdueAlerts.length > 0 ? 'var(--status-danger)' : 'var(--accent-teal)',
              color: '#fff',
            }}
          >
            {totalBadge > 99 ? '99+' : totalBadge}
          </span>
        )}
      </button>

      {open && (
        <div
          className="glass-elevated notif-popover"
          role="dialog"
          aria-label="Notifications panel"
        >
          <div className="row-between" style={{ padding: '10px 14px', borderBottom: '1px solid var(--border-hairline)' }}>
            <strong style={{ fontSize: 13 }}>Alerts & Notifications</strong>
            <div className="row" style={{ gap: 4 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={load} title="Refresh">
                <RefreshCw size={12} />
              </button>
              {unreadCount > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={markAllRead}>
                  <CheckCheck size={12} /> Read all
                </button>
              )}
            </div>
          </div>

          <div className="notif-body">
            {loading && notifications.length === 0 && overdueAlerts.length === 0 ? (
              <div className="stack-sm" style={{ padding: 12 }}>
                <div className="skeleton" style={{ height: 34 }} />
                <div className="skeleton" style={{ height: 34 }} />
              </div>
            ) : error ? (
              <div style={{ padding: 14 }} className="stack-sm">
                <div className="text-xs" style={{ color: 'var(--status-danger)' }}>{error}</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={load}>Retry</button>
              </div>
            ) : (
              <>
                {overdueAlerts.length > 0 && (
                  <div className="notif-section">
                    <div className="text-xs" style={{ color: 'var(--status-danger)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
                      <AlertTriangle size={12} /> SLA Overdue ({overdueAlerts.length})
                    </div>
                    {overdueAlerts.map((a) => (
                      <div key={`sla-${a.id}`} className="notif-item overdue">
                        <div className="row-between">
                          <span className="mono text-xs" style={{ fontWeight: 600 }}>{a.ref_id}</span>
                          <span className="mono text-xs" style={{ color: 'var(--status-danger)' }}>
                            {formatSlaRemaining(a.sla_due_at, a.stage).label}
                          </span>
                        </div>
                        <div className="text-xs text-secondary">{a.service_name} · {a.district}</div>
                      </div>
                    ))}
                  </div>
                )}

                {notifications.length === 0 ? (
                  <div className="text-xs text-muted" style={{ textAlign: 'center', padding: '20px 12px' }}>
                    No notifications yet.
                  </div>
                ) : (
                  <div className="notif-section">
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`notif-item ${n.is_read ? '' : 'unread'}`}
                        onClick={() => !n.is_read && markRead(n.id)}
                      >
                        <div className="row-between">
                          <strong className="text-xs">{n.title}</strong>
                          {!n.is_read && <span className="badge badge-teal" style={{ fontSize: 9, padding: '1px 6px' }}>New</span>}
                        </div>
                        {n.message && <div className="text-xs text-secondary" style={{ marginTop: 2 }}>{n.message}</div>}
                        <div className="text-xs mono text-muted" style={{ marginTop: 3 }}>{formatDateTime(n.created_at)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
