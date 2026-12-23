// Minimal zero-dependency email adapter.
// - If MAIL_WEBHOOK_URL is set, POSTs `{ to, subject, text, html }` as JSON (works with Resend/Brevo/Mailgun relays or custom webhooks).
// - Otherwise logs a concise notice in non-production environments (never logs tokens in production).

export async function sendMail({ to, subject, text, actionUrl = '' }) {
  const webhookUrl = String(process.env.MAIL_WEBHOOK_URL || '').trim();
  const from = String(process.env.MAIL_FROM || 'no-reply@govbridge.local').trim();

  if (webhookUrl) {
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.MAIL_WEBHOOK_TOKEN ? { Authorization: `Bearer ${process.env.MAIL_WEBHOOK_TOKEN}` } : {}),
        },
        body: JSON.stringify({ from, to, subject, text }),
      });
      if (!res.ok) {
        console.error(`[mail] Webhook delivery failed with HTTP ${res.status} for ${to}`);
        return { delivered: false, transport: 'webhook' };
      }
      return { delivered: true, transport: 'webhook' };
    } catch (err) {
      console.error('[mail] Webhook delivery error:', err.message);
      return { delivered: false, transport: 'webhook' };
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    console.log(`[mail:dev] To: ${to} | Subject: ${subject}${actionUrl ? ` | Link: ${actionUrl}` : ''}`);
  } else {
    console.warn(`[mail] MAIL_WEBHOOK_URL is not configured; email "${subject}" to ${to} was skipped.`);
  }
  return { delivered: false, transport: 'console' };
}

export function getAppBaseUrl(req) {
  const configured = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = req?.headers?.['x-forwarded-proto'] || 'http';
  const host = req?.headers?.host || `localhost:${process.env.PORT || 5000}`;
  return `${proto}://${host}`;
}
