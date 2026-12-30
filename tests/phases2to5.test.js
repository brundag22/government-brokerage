import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { spawn, spawnSync } from 'node:child_process';
import { getNextAction } from '../src/lib/nextAction.js';

const PORT = 5094;
const BASE = `http://127.0.0.1:${PORT}`;
const WEBHOOK_SECRET = 'test-webhook-secret-xyz-123';
const SIMULATOR_SECRET = 'local-test-simulator-secret';
const SETUP_TOKEN = 'test-first-admin-setup-token-32-characters-minimum';

let tmpRoot;
let dbPath;
let uploadDir;
let backupDir;
let child;

async function waitReady() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server failed to start');
}

async function api(method, url, { token, body, headers: extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, data };
}

function readDb(sql, ...params) {
  const database = new DatabaseSync(dbPath);
  try { return database.prepare(sql).get(...params); }
  finally { database.close(); }
}

async function registerAndLogin(body) {
  const registered = await api('POST', '/api/auth/register', { body });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.token, undefined);
  assert.ok(registered.data.dev_verify_token);
  assert.equal((await api('POST', '/api/auth/verify-email', { body: { token: registered.data.dev_verify_token } })).status, 200);
  const login = await api('POST', '/api/auth/login', { body: { email: body.email, password: body.password } });
  assert.equal(login.status, 200);
  return { status: registered.status, data: { ...registered.data, ...login.data } };
}

describe('Phase 2: guided next-action helper', () => {
  test('returns accurate status, whoActsNext, and ctaAction across stages and roles', () => {
    const unpaid = getNextAction({ stage: 'submitted', escrow_status: 'initiated' }, 'citizen');
    assert.equal(unpaid.whoActsNext, 'You (Citizen)');
    assert.equal(unpaid.ctaAction, 'pay');

    const submitted = getNextAction({ stage: 'submitted', escrow_status: 'held' }, 'agent');
    assert.equal(submitted.ctaAction, 'claim');

    const flagged = getNextAction({ stage: 'action_required', flagged_doc_count: 2 }, 'citizen');
    assert.equal(flagged.ctaAction, 'reupload');
    assert.match(flagged.statusLabel, /2 file/);

    const dispute = getNextAction({ stage: 'issued', open_dispute_count: 1 }, 'citizen');
    assert.equal(dispute.whoActsNext, 'Admin');
    assert.equal(dispute.tone, 'danger');

    const done = getNextAction({ stage: 'completed' }, 'citizen');
    assert.equal(done.whoActsNext, 'None — Done');
  });
});

describe('Phases 3, 4 & 5: auth tokens, service forms, messaging, Razorpay test mode, health & backup', () => {
  before(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-p345-'));
    dbPath = path.join(tmpRoot, 'data', 'govbridge.sqlite');
    uploadDir = path.join(tmpRoot, 'uploads');
    backupDir = path.join(tmpRoot, 'backups');

    child = spawn('node', ['server/index.js'], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(PORT),
        DB_PATH: dbPath,
        UPLOAD_DIR: uploadDir,
        BACKUP_DIR: backupDir,
        JWT_SECRET: 'test-only-random-secret-key-at-least-32-chars-long',
        SETUP_TOKEN,
        APP_URL: 'https://govbridge.test',
        TRUST_PROXY: 'false',
        RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
        RAZORPAY_TEST_SIMULATOR: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitReady();
  });

  after(() => {
    if (child) child.kill('SIGTERM');
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  test('Phase 5: /api/health reports db ok and writable uploads', async () => {
    const r = await api('GET', '/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
    assert.equal(r.data.db, 'ok');
    assert.equal(r.data.uploads, 'writable');
  });

  test('Phase 3: email verification, password reset, service detail, dynamic forms, messaging RBAC', async () => {
    const admin = (await api('POST', '/api/setup/admin', {
      headers: { 'X-Setup-Token': SETUP_TOKEN },
      body: { name: 'Admin', email: 'admin@p3.local', password: 'password123', privacy_consent: true, loadCatalogPreset: true },
    })).data;
    assert.equal((await api('POST', '/api/auth/login', { body: { email: 'admin@p3.local', password: 'password123' } })).status, 200, 'unverified legacy/admin accounts are not locked out');
    const adminConsent = readDb('SELECT privacy_consent_at, privacy_notice_version FROM users WHERE email = ?', 'admin@p3.local');
    assert.ok(adminConsent.privacy_consent_at);
    assert.equal(adminConsent.privacy_notice_version, 'draft-1');
    const workbookResponse = await fetch(`${BASE}/api/admin/export/xlsx`, { headers: { Authorization: `Bearer ${admin.token}` } });
    assert.equal(workbookResponse.status, 200);
    assert.match(workbookResponse.headers.get('content-type') || '', /spreadsheetml\.sheet/i);
    const workbookBytes = new Uint8Array(await workbookResponse.arrayBuffer());
    assert.deepEqual(Array.from(workbookBytes.slice(0, 2)), [0x50, 0x4b], 'XLSX workbook is a ZIP container');

    // Register citizen -> verify email (single use)
    const reg = await api('POST', '/api/auth/register', {
      body: { name: 'Maya', email: 'maya@p3.local', password: 'oldpassword1', role: 'citizen', phone: '+919900112233', privacy_consent: true },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.token, undefined);
    assert.ok(reg.data.dev_verify_token);
    const accountConsent = readDb('SELECT privacy_consent_at, privacy_notice_version FROM users WHERE email = ?', 'maya@p3.local');
    assert.ok(accountConsent.privacy_consent_at);
    assert.equal(accountConsent.privacy_notice_version, 'draft-1');
    const pendingEmailLogin = await api('POST', '/api/auth/login', { body: { email: 'maya@p3.local', password: 'oldpassword1' } });
    assert.equal(pendingEmailLogin.status, 403, 'new accounts must verify email before sign-in');
    const resend = await api('POST', '/api/auth/resend-verification', { body: { email: 'maya@p3.local' } });
    assert.equal(resend.status, 200);
    assert.ok(resend.data.dev_verify_token);
    assert.equal((await api('POST', '/api/auth/verify-email', { body: { token: reg.data.dev_verify_token } })).status, 409, 'resending invalidates the prior token');
    assert.equal((await api('POST', '/api/auth/verify-email', { body: { token: resend.data.dev_verify_token } })).status, 200);
    assert.equal((await api('POST', '/api/auth/verify-email', { body: { token: resend.data.dev_verify_token } })).status, 409);
    const unknownResend = await api('POST', '/api/auth/resend-verification', { body: { email: 'unknown@p3.local' } });
    assert.equal(unknownResend.data.message, resend.data.message, 'resend response does not reveal whether an account exists');

    // Forgot & reset password (single use, generic response)
    const fpUnknown = await api('POST', '/api/auth/forgot-password', { body: { email: 'nope@p3.local' } });
    assert.equal(fpUnknown.status, 200);
    assert.equal(fpUnknown.data.dev_reset_token, undefined);

    const fp = await api('POST', '/api/auth/forgot-password', { body: { email: 'maya@p3.local' } });
    assert.equal(fp.status, 200);
    assert.ok(fp.data.dev_reset_token);

    assert.equal((await api('POST', '/api/auth/reset-password', {
      body: { token: fp.data.dev_reset_token, password: 'newpassword2' },
    })).status, 200);
    assert.equal((await api('POST', '/api/auth/reset-password', {
      body: { token: fp.data.dev_reset_token, password: 'newpassword3' },
    })).status, 409);

    const loginNew = await api('POST', '/api/auth/login', { body: { email: 'maya@p3.local', password: 'newpassword2' } });
    assert.equal(loginNew.status, 200);
    const citizenToken = loginNew.data.token;

    // Service detail by code returns sample/unverified flag + eligibility + form_schema
    const svcRes = await api('GET', '/api/catalog/services/KA-INC-01');
    assert.equal(svcRes.status, 200);
    assert.equal(svcRes.data.service.is_verified_data, false);
    assert.match(svcRes.data.service.eligibility_text, /SAMPLE/i);
    assert.ok(svcRes.data.service.form_schema.length >= 2);
    const svc = svcRes.data.service;

    // Missing required per-service form field rejected (400)
    const badForm = await api('POST', '/api/requests', {
      token: citizenToken,
      body: { service_id: svc.id, privacy_consent: true, applicant_name: 'Maya', applicant_phone: '+919900112233', district: 'Mysuru', form_data: {} },
    });
    assert.equal(badForm.status, 400);

    // Valid per-service form + defer_payment starts escrow as 'initiated'
    const reqRes = await api('POST', '/api/requests', {
      token: citizenToken,
      body: {
        service_id: svc.id,
        privacy_consent: true,
        applicant_name: 'Maya',
        applicant_phone: '+919900112233',
        district: 'Mysuru',
        form_data: { annual_income_inr: 150000, family_members: 3 },
        defer_payment: true,
      },
    });
    assert.equal(reqRes.status, 201);
    const reqObj = reqRes.data.request;
    assert.ok(reqObj.privacy_consent_at);
    assert.equal(reqObj.privacy_notice_version, 'draft-1');
    assert.equal(reqObj.escrow_status, 'initiated');
    assert.equal(reqObj.form_data.annual_income_inr, 150000);

    // Messaging RBAC
    const other = (await registerAndLogin({ name: 'Other', email: 'other@p3.local', password: 'password123', role: 'citizen', privacy_consent: true })).data;
    assert.equal((await api('GET', `/api/requests/${reqObj.id}/messages`, { token: other.token })).status, 403);
    assert.equal((await api('POST', `/api/requests/${reqObj.id}/messages`, { token: other.token, body: { body: 'hi' } })).status, 403);

    const sent = await api('POST', `/api/requests/${reqObj.id}/messages`, {
      token: citizenToken,
      body: { body: 'Hello, checking document requirements.' },
    });
    assert.equal(sent.status, 201);
    const list = await api('GET', `/api/requests/${reqObj.id}/messages`, { token: admin.token });
    assert.equal(list.status, 200);
    assert.equal(list.data.messages.length, 1);

    // Phase 4: Payment config labels Test Money and exposes no secret
    const pCfg = await api('GET', '/api/payments/config');
    assert.equal(pCfg.status, 200);
    assert.match(pCfg.data.label, /Test Money/i);
    assert.equal(pCfg.data.key_secret, undefined);

    // Create test-mode order -> verify rejects bad signature, accepts valid HMAC-SHA256
    const order = await api('POST', '/api/payments/create-order', { token: citizenToken, body: { request_id: reqObj.id } });
    assert.equal(order.status, 201);
    const orderId = order.data.order_id;
    const paymentId = 'pay_test_123456';

    assert.equal((await api('POST', '/api/payments/verify', {
      token: citizenToken,
      body: { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: 'tampered' },
    })).status, 400);

    const goodSig = crypto.createHmac('sha256', SIMULATOR_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
    const verified = await api('POST', '/api/payments/verify', {
      token: citizenToken,
      body: { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: goodSig },
    });
    assert.equal(verified.status, 200);
    assert.equal(verified.data.status, 'held');

    // Webhook signature + idempotency
    const webhookPayload = JSON.stringify({
      event: 'payment.captured',
      event_id: 'evt_test_001',
      payload: { payment: { entity: { id: 'pay_wh_1', order_id: orderId } } },
    });
    assert.equal((await api('POST', '/api/payments/webhook', {
      body: webhookPayload,
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': 'bad' },
    })).status, 400);

    const whSig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(webhookPayload).digest('hex');
    const wh1 = await api('POST', '/api/payments/webhook', {
      body: webhookPayload,
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': whSig, 'x-razorpay-event-id': 'evt_test_001' },
    });
    assert.equal(wh1.status, 200);
    assert.equal(wh1.data.duplicate, false);

    const wh2 = await api('POST', '/api/payments/webhook', {
      body: webhookPayload,
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': whSig, 'x-razorpay-event-id': 'evt_test_001' },
    });
    assert.equal(wh2.status, 200);
    assert.equal(wh2.data.duplicate, true);
  });

  test('Phase 5: scripts/backup.js creates a valid online SQLite snapshot', () => {
    const res = spawnSync('node', ['scripts/backup.js', '--keep', '3'], {
      env: { ...process.env, DB_PATH: dbPath, BACKUP_DIR: backupDir },
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr);
    const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.sqlite'));
    assert.equal(files.length, 1);
    assert.ok(fs.statSync(path.join(backupDir, files[0])).size > 0);
  });
});
