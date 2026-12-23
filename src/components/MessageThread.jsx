import React, { useEffect, useState, useCallback } from 'react';
import { Send, RefreshCw, MessageSquare } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useI18n } from '../lib/i18n.jsx';

export function MessageThread({ requestId, currentUser, onToast }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const loadMessages = useCallback(async () => {
    if (!requestId) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(`/api/requests/${requestId}/messages`);
      setMessages(data.messages || []);
    } catch (err) {
      setError(err.message || 'Could not load messages.');
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  const handleSend = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    try {
      const data = await apiRequest(`/api/requests/${requestId}/messages`, {
        method: 'POST',
        body: { body: text },
      });
      setMessages((prev) => [...prev, data.message]);
      setDraft('');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="glass-card stack-sm" style={{ padding: 14 }}>
      <div className="row-between">
        <div className="row" style={{ gap: 6 }}>
          <MessageSquare size={14} color="var(--accent-teal-hover)" />
          <strong style={{ fontSize: 13 }}>{t('messages')}</strong>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={loadMessages} title="Refresh messages">
          <RefreshCw size={12} />
        </button>
      </div>

      {loading ? (
        <div className="skeleton" style={{ height: 64 }} />
      ) : error ? (
        <div className="error-state" style={{ padding: 10 }}>
          <span className="text-xs">{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadMessages}>Retry</button>
        </div>
      ) : messages.length === 0 ? (
        <p className="text-xs text-muted" style={{ padding: '10px 0' }}>{t('noMessages')}</p>
      ) : (
        <div className="stack-sm" style={{ maxHeight: 220, overflowY: 'auto', paddingRight: 4 }}>
          {messages.map((m) => {
            const mine = m.sender_id === currentUser?.id;
            return (
              <div
                key={m.id}
                style={{
                  alignSelf: mine ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  padding: '8px 12px',
                  borderRadius: 10,
                  border: '1px solid var(--border-hairline)',
                  background: mine ? 'var(--accent-teal-soft)' : 'var(--glass-input)',
                }}
              >
                <div className="row" style={{ gap: 6, marginBottom: 2 }}>
                  <strong className="text-xs">{m.sender_name || m.sender_role}</strong>
                  <span className="badge badge-neutral" style={{ fontSize: 9, padding: '1px 5px', textTransform: 'capitalize' }}>
                    {m.sender_role}
                  </span>
                </div>
                <div className="text-sm" style={{ whiteSpace: 'pre-wrap', color: 'var(--text-primary)' }}>{m.body}</div>
                <div className="text-xs mono text-muted" style={{ marginTop: 3 }}>{formatDateTime(m.created_at)}</div>
              </div>
            );
          })}
        </div>
      )}

      <form className="row" style={{ gap: 8 }} onSubmit={handleSend}>
        <input
          className="input"
          placeholder="Write a message..."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={2000}
          aria-label="Message text"
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={sending || !draft.trim()}>
          <Send size={13} /> {t('sendMessage')}
        </button>
      </form>
    </div>
  );
}
