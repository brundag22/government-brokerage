import crypto from 'node:crypto';
import { Router } from 'express';
import { db, withTransaction } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { writeAudit, createNotification } from '../utils/audit.js';
import { isFinalizedEscrow } from '../utils/workflow.js';

const router = Router();

export const PAYMENT_LABEL = 'Test Money (not real escrow)';

/** Constant-time HMAC-SHA256 verification for Razorpay Checkout payment signatures. */
export function verifyRazorpayPaymentSignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Constant-time HMAC-SHA256 verification for Razorpay webhook raw body signatures. */
export function verifyRazorpayWebhookSignature({ rawBody, signature, webhookSecret }) {
  if (!rawBody || !signature || !webhookSecret) return false;
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getRazorpayConfig() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const isProd = process.env.NODE_ENV === 'production';
  const hasRealKeys = Boolean(keyId && keySecret);
  const simulatorEnabled = !isProd && !hasRealKeys && process.env.RAZORPAY_TEST_SIMULATOR !== 'false';
  return { keyId, keySecret, webhookSecret, hasRealKeys, simulatorEnabled, isProd };
}

// Public config for frontend checkout (never leaks secrets)
router.get('/config', (_req, res) => {
  const cfg = getRazorpayConfig();
  res.json({
    mode: 'test',
    label: PAYMENT_LABEL,
    enabled: cfg.hasRealKeys || cfg.simulatorEnabled,
    provider: cfg.hasRealKeys ? 'razorpay_test' : cfg.simulatorEnabled ? 'razorpay_test_simulator' : 'unconfigured',
    key_id: cfg.hasRealKeys ? cfg.keyId : '',
  });
});

// Create a Razorpay Test Mode order for a citizen's request
router.post('/create-order', authenticate, requireRole('citizen'), async (req, res) => {
  const requestId = Number(req.body?.request_id);
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
  if (!request) return res.status(404).json({ error: 'Request not found.' });
  if (request.citizen_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden: you can only pay for your own request.' });
  }
  if (request.stage === 'completed') {
    return res.status(409).json({ error: 'This request is already completed.' });
  }

  const existingTx = db
    .prepare('SELECT * FROM escrow_transactions WHERE request_id = ? ORDER BY id DESC LIMIT 1')
    .get(request.id);

  if (existingTx && ['held', 'released', 'refunded', 'partially_refunded'].includes(existingTx.status)) {
    return res.status(409).json({
      error: `Payment for this request is already ${existingTx.status.replace('_', ' ')}.`,
    });
  }

  const amountPaise = Math.round(Number(request.total_fee_inr) * 100);
  const cfg = getRazorpayConfig();

  if (!cfg.hasRealKeys && !cfg.simulatorEnabled) {
    return res.status(503).json({
      error: 'Razorpay test keys are not configured on the server (set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET).',
    });
  }

  let orderId;
  let paymentMode = 'razorpay_test';

  if (cfg.hasRealKeys) {
    try {
      const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: request.ref_id,
          notes: {
            request_id: String(request.id),
            ref_id: request.ref_id,
            label: PAYMENT_LABEL,
          },
        }),
      });
      if (!rzpRes.ok) {
        const txt = await rzpRes.text();
        console.error('[payments] Razorpay order create failed:', rzpRes.status, txt);
        return res.status(502).json({ error: 'Could not create Razorpay test order. Check test API credentials.' });
      }
      const order = await rzpRes.json();
      orderId = order.id;
    } catch (err) {
      console.error('[payments] Razorpay order error:', err.message);
      return res.status(502).json({ error: 'Unable to reach Razorpay API.' });
    }
  } else {
    orderId = `order_test_${crypto.randomBytes(6).toString('hex')}`;
    paymentMode = 'razorpay_test_simulator';
  }

  withTransaction(() => {
    if (existingTx) {
      db.prepare(`
        UPDATE escrow_transactions
        SET razorpay_order_id = ?, payment_mode = ?, status = 'initiated',
            notes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(orderId, paymentMode, `${PAYMENT_LABEL} order created.`, existingTx.id);
    } else {
      db.prepare(`
        INSERT INTO escrow_transactions (
          request_id, payer_id, amount_inr, govt_fee_inr, agent_fee_inr, refund_amount_inr,
          status, reference_code, razorpay_order_id, payment_mode, notes
        ) VALUES (?, ?, ?, ?, ?, 0, 'initiated', ?, ?, ?, ?)
      `).run(
        request.id,
        req.user.id,
        request.total_fee_inr,
        request.govt_fee_inr,
        request.agent_fee_inr,
        `ESC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        orderId,
        paymentMode,
        `${PAYMENT_LABEL} order created.`
      );
    }

    writeAudit({
      actor: req.user,
      action: 'PAYMENT_ORDER_CREATED',
      entityType: 'request',
      entityId: request.ref_id,
      details: { order_id: orderId, amount_inr: request.total_fee_inr, mode: paymentMode },
      req,
      strict: true,
    });
  });

  res.status(201).json({
    order_id: orderId,
    amount_paise: amountPaise,
    amount_inr: request.total_fee_inr,
    currency: 'INR',
    key_id: cfg.hasRealKeys ? cfg.keyId : '',
    payment_mode: paymentMode,
    label: PAYMENT_LABEL,
  });
});

// Server-side HMAC-SHA256 payment signature verification
router.post('/verify', authenticate, requireRole('citizen'), (req, res) => {
  const orderId = String(req.body?.razorpay_order_id || '').trim();
  const paymentId = String(req.body?.razorpay_payment_id || '').trim();
  const signature = String(req.body?.razorpay_signature || '').trim();

  if (!orderId || !paymentId || !signature) {
    return res.status(400).json({ error: 'order_id, payment_id, and signature are required.' });
  }

  const tx = db.prepare('SELECT * FROM escrow_transactions WHERE razorpay_order_id = ?').get(orderId);
  if (!tx) return res.status(404).json({ error: 'Payment order not found.' });
  if (tx.payer_id !== req.user.id) return res.status(403).json({ error: 'Forbidden: payment belongs to another user.' });

  if (tx.status === 'held' && tx.razorpay_payment_id === paymentId) {
    return res.json({ ok: true, status: 'held', already_verified: true, label: PAYMENT_LABEL });
  }
  if (isFinalizedEscrow(tx.status)) {
    return res.status(409).json({ error: `Payment is already finalized as ${tx.status}.` });
  }

  const cfg = getRazorpayConfig();
  const secret = cfg.hasRealKeys ? cfg.keySecret : (cfg.simulatorEnabled ? 'local-test-simulator-secret' : '');
  if (!secret) {
    return res.status(503).json({ error: 'Payment verification secret is not configured.' });
  }

  const valid = verifyRazorpayPaymentSignature({ orderId, paymentId, signature, secret });
  if (!valid) {
    writeAudit({
      actor: req.user,
      action: 'PAYMENT_SIGNATURE_FAILED',
      entityType: 'escrow_transaction',
      entityId: tx.id,
      details: { order_id: orderId, payment_id: paymentId },
      req,
    });
    return res.status(400).json({ error: 'Invalid payment signature. Payment was not recorded.' });
  }

  withTransaction(() => {
    db.prepare(`
      UPDATE escrow_transactions
      SET status = 'held',
          razorpay_payment_id = ?,
          razorpay_signature = ?,
          notes = ?,
          updated_at = datetime('now')
      WHERE id = ? AND status = 'initiated'
    `).run(paymentId, signature, `${PAYMENT_LABEL} verified via HMAC-SHA256 signature.`, tx.id);

    const request = db.prepare('SELECT id, ref_id, citizen_id FROM requests WHERE id = ?').get(tx.request_id);
    writeAudit({
      actor: req.user,
      action: 'PAYMENT_VERIFIED_TEST',
      entityType: 'request',
      entityId: request?.ref_id || tx.request_id,
      details: { order_id: orderId, payment_id: paymentId, amount_inr: tx.amount_inr, mode: tx.payment_mode },
      req,
      strict: true,
    });

    if (request) {
      createNotification({
        userId: request.citizen_id,
        requestId: request.id,
        type: 'payment_verified',
        title: `Test payment received for ${request.ref_id}`,
        message: `₹${tx.amount_inr} recorded (${PAYMENT_LABEL}).`,
      });
    }
  });

  res.json({ ok: true, status: 'held', label: PAYMENT_LABEL });
});

// Raw-body Razorpay webhook handler (mounted BEFORE express.json() in server/index.js)
export function razorpayWebhookHandler(req, res) {
  const cfg = getRazorpayConfig();
  const signature = String(req.headers['x-razorpay-signature'] || '').trim();
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));

  if (!cfg.webhookSecret) {
    return res.status(503).json({ error: 'RAZORPAY_WEBHOOK_SECRET is not configured.' });
  }

  if (!verifyRazorpayWebhookSignature({ rawBody, signature, webhookSecret: cfg.webhookSecret })) {
    return res.status(400).json({ error: 'Invalid webhook signature.' });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON webhook body.' });
  }

  const eventId = String(req.headers['x-razorpay-event-id'] || payload?.event_id || crypto.createHash('sha256').update(rawBody).digest('hex'));
  const eventType = String(payload?.event || 'unknown');

  try {
    const outcome = withTransaction(() => {
      const seen = db.prepare('SELECT id FROM payment_webhook_events WHERE event_id = ?').get(eventId);
      if (seen) {
        return { duplicate: true };
      }

      db.prepare(`
        INSERT INTO payment_webhook_events (event_id, event_type, payload_json)
        VALUES (?, ?, ?)
      `).run(eventId, eventType, rawBody.toString('utf8').slice(0, 8000));

      const entity = payload?.payload?.payment?.entity;
      const orderId = entity?.order_id;
      const paymentId = entity?.id;

      if (orderId && (eventType === 'payment.captured' || eventType === 'order.paid')) {
        const tx = db.prepare('SELECT * FROM escrow_transactions WHERE razorpay_order_id = ?').get(orderId);
        if (tx && tx.status === 'initiated') {
          db.prepare(`
            UPDATE escrow_transactions
            SET status = 'held',
                razorpay_payment_id = COALESCE(NULLIF(razorpay_payment_id, ''), ?),
                notes = ?,
                updated_at = datetime('now')
            WHERE id = ?
          `).run(paymentId || '', `${PAYMENT_LABEL} confirmed via webhook (${eventType}).`, tx.id);

          writeAudit({
            actor: null,
            action: 'PAYMENT_WEBHOOK_CAPTURED',
            entityType: 'escrow_transaction',
            entityId: tx.id,
            details: { event_id: eventId, order_id: orderId, payment_id: paymentId || '' },
            req,
            strict: true,
          });
        }
      } else if (orderId && eventType === 'payment.failed') {
        const tx = db.prepare('SELECT * FROM escrow_transactions WHERE razorpay_order_id = ?').get(orderId);
        if (tx && tx.status === 'initiated') {
          db.prepare(`
            UPDATE escrow_transactions
            SET notes = ?, updated_at = datetime('now')
            WHERE id = ?
          `).run(`${PAYMENT_LABEL}: webhook reported payment.failed.`, tx.id);

          writeAudit({
            actor: null,
            action: 'PAYMENT_WEBHOOK_FAILED',
            entityType: 'escrow_transaction',
            entityId: tx.id,
            details: { event_id: eventId, order_id: orderId },
            req,
            strict: true,
          });
        }
      }

      return { duplicate: false };
    });

    res.json({ ok: true, duplicate: outcome.duplicate, event_type: eventType });
  } catch (err) {
    console.error('[payments:webhook] Error:', err.message);
    res.status(500).json({ error: 'Failed to process webhook.' });
  }
}

export default router;
