import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n');
const VALID_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const FAKE_PDF = Buffer.from('MZ\x90\x00not-a-real-pdf-at-all');

const PORT = 5091;
const BASE = `http://127.0.0.1:${PORT}`;
const SETUP_TOKEN = 'test-first-admin-setup-token-32-characters-minimum';
let tmpRoot;
let dbPath;
let uploadDir;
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

async function api(method, url, { token, body, formData, headers: extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!formData && body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers,
    body: formData ? formData : body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, data, headers: res.headers };
}

async function registerAndLogin(body) {
  const registered = await api('POST', '/api/auth/register', { body });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.token, undefined, 'unverified accounts must not receive a session token');
  assert.ok(registered.data.dev_verify_token);
  const verified = await api('POST', '/api/auth/verify-email', { body: { token: registered.data.dev_verify_token } });
  assert.equal(verified.status, 200);
  const login = await api('POST', '/api/auth/login', { body: { email: body.email, password: body.password } });
  assert.equal(login.status, 200);
  return { ...registered.data, ...login.data };
}

function pdfBlob(buf = VALID_PDF, type = 'application/pdf') {
  return new Blob([buf], { type });
}

describe('GovBridge live server (Phase 1 & Phase 2)', () => {
  before(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-test-'));
    dbPath = path.join(tmpRoot, 'data', 'test.sqlite');
    uploadDir = path.join(tmpRoot, 'uploads');

    child = spawn('node', ['server/index.js'], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(PORT),
        DB_PATH: dbPath,
        UPLOAD_DIR: uploadDir,
        JWT_SECRET: 'test-only-random-secret-key-at-least-32-chars-long',
        SETUP_TOKEN,
        APP_URL: 'https://govbridge.test',
        TRUST_PROXY: 'false',
        LOGIN_RATE_LIMIT_MAX: '100',
        REGISTER_RATE_LIMIT_MAX: '10',
        AUTH_RATE_LIMIT_WINDOW_MS: '60000',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitReady();
  });

  after(() => {
    if (child) child.kill('SIGTERM');
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  test('production refuses to start without a strong JWT_SECRET', () => {
    const prodTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-prod-'));
    try {
      const res = spawnSync('node', ['server/index.js'], {
        env: {
          PATH: process.env.PATH,
          NODE_ENV: 'production',
          PORT: '5099',
          DB_PATH: path.join(prodTmp, 'db.sqlite'),
          UPLOAD_DIR: path.join(prodTmp, 'up'),
        },
        encoding: 'utf8',
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stderr + res.stdout, /JWT_SECRET/);
    } finally {
      fs.rmSync(prodTmp, { recursive: true, force: true });
    }
  });

  test('production refuses to start without SETUP_TOKEN', () => {
    const prodTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-prod-setup-'));
    try {
      const res = spawnSync('node', ['server/index.js'], {
        env: {
          PATH: process.env.PATH,
          NODE_ENV: 'production',
          PORT: '5099',
          DB_PATH: path.join(prodTmp, 'db.sqlite'),
          UPLOAD_DIR: path.join(prodTmp, 'up'),
          JWT_SECRET: 'test-only-random-secret-key-at-least-32-chars-long',
          APP_URL: 'https://govbridge.example',
        },
        encoding: 'utf8',
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stderr + res.stdout, /SETUP_TOKEN/);
      const placeholder = spawnSync('node', ['server/index.js'], {
        env: {
          PATH: process.env.PATH,
          NODE_ENV: 'production',
          PORT: '5099',
          DB_PATH: path.join(prodTmp, 'db.sqlite'),
          UPLOAD_DIR: path.join(prodTmp, 'up'),
          JWT_SECRET: 'test-only-random-secret-key-at-least-32-chars-long',
          APP_URL: 'https://govbridge.example',
          SETUP_TOKEN: 'replace-with-a-separate-random-setup-token-of-at-least-32-characters',
        },
        encoding: 'utf8',
      });
      assert.notEqual(placeholder.status, 0);
      assert.match(placeholder.stderr + placeholder.stdout, /SETUP_TOKEN/);
    } finally {
      fs.rmSync(prodTmp, { recursive: true, force: true });
    }
  });

  test('production rejects missing or non-HTTPS APP_URL', () => {
    const prodTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-prod-url-'));
    const baseEnv = {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      PORT: '5099',
      DB_PATH: path.join(prodTmp, 'db.sqlite'),
      UPLOAD_DIR: path.join(prodTmp, 'up'),
      JWT_SECRET: 'test-only-random-secret-key-at-least-32-chars-long',
      SETUP_TOKEN,
    };
    try {
      const missing = spawnSync('node', ['server/index.js'], { env: baseEnv, encoding: 'utf8' });
      assert.notEqual(missing.status, 0);
      assert.match(missing.stderr + missing.stdout, /APP_URL/);
      const insecure = spawnSync('node', ['server/index.js'], { env: { ...baseEnv, APP_URL: 'http://govbridge.example' }, encoding: 'utf8' });
      assert.notEqual(insecure.status, 0);
      assert.match(insecure.stderr + insecure.stdout, /APP_URL/);
      const pathUrl = spawnSync('node', ['server/index.js'], { env: { ...baseEnv, APP_URL: 'https://govbridge.example/app' }, encoding: 'utf8' });
      assert.notEqual(pathUrl.status, 0);
      assert.match(pathUrl.stderr + pathUrl.stdout, /APP_URL/);
    } finally {
      fs.rmSync(prodTmp, { recursive: true, force: true });
    }
  });

  test('README documents port 5000 consistently', () => {
    const readme = fs.readFileSync(path.resolve('README.md'), 'utf8');
    assert.ok(readme.includes('http://localhost:5000'));
    assert.ok(!readme.includes('localhost:3001'));
  });

  test('first-admin setup requires SETUP_TOKEN and explicit privacy consent', async () => {
    const missing = await api('POST', '/api/setup/admin', { body: { name: 'Blocked Admin', email: 'blocked@test.local', password: 'password123', privacy_consent: true } });
    assert.equal(missing.status, 401);
    const missingConsent = await api('POST', '/api/setup/admin', {
      headers: { 'X-Setup-Token': SETUP_TOKEN },
      body: { name: 'Blocked Admin', email: 'blocked@test.local', password: 'password123' },
    });
    assert.equal(missingConsent.status, 400);
  });

  test('security headers, APP_URL-only CORS and generic parser errors', async () => {
    const allowed = await api('GET', '/api/health', { headers: { Origin: 'https://govbridge.test' } });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://govbridge.test');
    assert.match(allowed.headers.get('content-security-policy') || '', /script-src 'self'/);
    assert.equal(allowed.headers.get('x-content-type-options'), 'nosniff');
    const denied = await api('GET', '/api/health', { headers: { Origin: 'https://attacker.example' } });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
    const malformed = await api('POST', '/api/auth/login', { headers: { 'Content-Type': 'application/json' }, body: '{not-json' });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.data.error, 'Invalid request.');
  });

  test('full Phase 1 & Phase 2 workflow rules end-to-end', async () => {
    // 1. Setup admin with catalog preset
    const setup = await api('POST', '/api/setup/admin', {
      headers: { 'X-Setup-Token': SETUP_TOKEN },
      body: {
        name: 'Admin User',
        email: 'admin@test.local',
        password: 'password123',
        privacy_consent: true,
        loadCatalogPreset: true,
      },
    });
    assert.equal(setup.status, 201);
    const adminToken = setup.data.token;
    assert.equal((await api('POST', '/api/auth/login', { body: { email: 'admin@test.local', password: 'password123' } })).status, 200, 'setup/legacy accounts remain usable without email verification');
    assert.equal((await api('GET', `/api/auth/me?token=${encodeURIComponent(adminToken)}`)).status, 401, 'JWT in query string must not authenticate');

    // 2. Register citizen & two agents. A fresh account cannot sign in until verified.
    const c1Registration = await api('POST', '/api/auth/register', {
      body: { name: 'Citizen One', email: 'c1@test.local', password: 'password123', role: 'citizen', phone: '+919880011223', privacy_consent: true },
    });
    assert.equal(c1Registration.status, 201);
    assert.equal(c1Registration.data.token, undefined);
    assert.equal((await api('POST', '/api/auth/login', { body: { email: 'c1@test.local', password: 'password123' } })).status, 403);
    assert.equal((await api('POST', '/api/auth/verify-email', { body: { token: c1Registration.data.dev_verify_token } })).status, 200);
    const c1 = (await api('POST', '/api/auth/login', { body: { email: 'c1@test.local', password: 'password123' } })).data;
    const c2 = await registerAndLogin({ name: 'Citizen Two', email: 'c2@test.local', password: 'password123', role: 'citizen', phone: '+919880011224', privacy_consent: true });
    const ag = await registerAndLogin({ name: 'Agent One', email: 'ag@test.local', password: 'password123', role: 'agent', license_id: 'KA-LIC-01', privacy_consent: true });

    const deletionRequest = await api('POST', '/api/auth/data-deletion-request', { token: c1.token, body: { reason: 'Please review my account data.' } });
    assert.equal(deletionRequest.status, 201);
    assert.equal((await api('POST', '/api/auth/data-deletion-request', { token: c1.token, body: {} })).data.already_pending, true);
    const adminDeletionList = await api('GET', '/api/admin/data-deletion-requests', { token: adminToken });
    assert.equal(adminDeletionList.status, 200);
    assert.equal(adminDeletionList.data.requests[0].requester_email, 'c1@test.local');
    assert.equal((await api('PATCH', `/api/admin/data-deletion-requests/${deletionRequest.data.request_id}`, { token: adminToken, body: { status: 'reviewing', resolution_note: 'Reviewing manually.' } })).status, 200);

    assert.equal((await api('PATCH', `/api/admin/agents/${ag.user.id}/kyc`, {
      token: adminToken,
      body: { kyc_status: 'verified' },
    })).status, 200);

    // 3. Find Income Certificate (3 mandatory checklist docs)
    const services = (await api('GET', '/api/catalog/services')).data.services;
    const inc = services.find((s) => s.code === 'KA-INC-01');
    assert.equal(inc.checklist.length, 3);

    // 4. Create request A (happy path) & verify server-calculated fee
    const reqARes = await api('POST', '/api/requests', {
      token: c1.token,
      body: {
        service_id: inc.id,
        privacy_consent: true,
        applicant_name: 'Citizen One',
        applicant_phone: '+919880011223',
        district: 'Bengaluru Urban',
        govt_fee_inr: 0,
        agent_fee_inr: 9999,
        form_data: { annual_income_inr: 240000, family_members: 4 },
      },
    });
    assert.equal(reqARes.status, 201);
    const reqA = reqARes.data.request;
    assert.equal(reqA.total_fee_inr, inc.govt_fee_inr + inc.max_agent_fee_inr);

    // 5. Reject disguised fake PDF (magic byte check)
    const badFd = new FormData();
    badFd.append('file', pdfBlob(FAKE_PDF, 'application/pdf'), 'fake.pdf');
    badFd.append('doc_type', 'aadhaar_id');
    const badUpload = await api('POST', `/api/requests/${reqA.id}/documents`, { token: c1.token, formData: badFd });
    assert.equal(badUpload.status, 400);
    assert.match(badUpload.data.error, /signature/i);
    assert.equal(fs.readdirSync(uploadDir).length, 0, 'rejected file must be cleaned from disk');

    // 6. Upload valid PNG + PDFs (only 2 of 3 mandatory first)
    const uploadDoc = async (reqId, item, buf = VALID_PDF, mime = 'application/pdf', name = 'doc.pdf') => {
      const fd = new FormData();
      fd.append('file', pdfBlob(buf, mime), name);
      fd.append('doc_type', item.doc_type);
      fd.append('checklist_item_id', String(item.id));
      return api('POST', `/api/requests/${reqId}/documents`, { token: c1.token, formData: fd });
    };

    const u1 = await uploadDoc(reqA.id, inc.checklist[0], VALID_PNG, 'image/png', 'aadhaar.png');
    assert.equal(u1.status, 201);
    const privateDocId = u1.data.request.documents.find((d) => d.is_latest === 1).id;
    assert.equal((await api('GET', `/api/documents/${privateDocId}/file`, { token: c1.token })).status, 200, 'Bearer authorization still permits file download');
    assert.equal((await api('GET', `/api/documents/${privateDocId}/file?token=${encodeURIComponent(c1.token)}`)).status, 401, 'query token must not authorize document access');
    const u2 = await uploadDoc(reqA.id, inc.checklist[1]);
    assert.equal(u2.status, 201);

    // 7. Claim request A -> assigned
    assert.equal((await api('POST', `/api/requests/${reqA.id}/claim`, { token: ag.token })).status, 200);

    // Cannot skip straight from assigned -> govt_processing
    const skipAck = await api('POST', `/api/requests/${reqA.id}/govt-ack`, {
      token: ag.token,
      body: { govt_ack_number: 'RD00001122KA' },
    });
    assert.equal(skipAck.status, 409);

    // Start review -> doc_review
    assert.equal((await api('POST', `/api/requests/${reqA.id}/start-review`, { token: ag.token })).status, 200);

    // Cannot issue directly from doc_review
    const badIssueStage = new FormData();
    badIssueStage.append('certificate_number', 'KA-CERT-0001');
    badIssueStage.append('certificate', pdfBlob(), 'cert.pdf');
    assert.equal((await api('POST', `/api/requests/${reqA.id}/issue`, { token: ag.token, formData: badIssueStage })).status, 409);

    // Approve first 2 docs; still missing 3rd mandatory doc -> govt-ack must return 409
    let detail = (await api('GET', `/api/requests/${reqA.id}`, { token: ag.token })).data.request;
    for (const d of detail.documents) {
      assert.equal((await api('PATCH', `/api/requests/${reqA.id}/documents/${d.id}/review`, {
        token: ag.token,
        body: { status: 'approved', note: 'OK' },
      })).status, 200);
    }
    const missingMandatory = await api('POST', `/api/requests/${reqA.id}/govt-ack`, {
      token: ag.token,
      body: { govt_ack_number: 'RD00001122KA' },
    });
    assert.equal(missingMandatory.status, 409);
    assert.match(missingMandatory.data.error, /mandatory/i);

    // Edit service checklist (rename label & remove unreferenced? keep existing, add optional, remove doc 1 by omitting) -> linked doc stays intact!
    const origDoc1 = detail.documents.find((d) => d.doc_type === inc.checklist[0].doc_type);
    const editRes = await api('PATCH', `/api/admin/services/${inc.id}`, {
      token: adminToken,
      body: {
        checklist: [
          { id: inc.checklist[1].id, doc_type: inc.checklist[1].doc_type, label: 'Address Proof (Updated)', is_required: 1 },
          { id: inc.checklist[2].id, doc_type: inc.checklist[2].doc_type, label: inc.checklist[2].label, is_required: 1 },
          { label: 'Optional Photo', is_required: 0 },
        ],
      },
    });
    assert.equal(editRes.status, 200);
    const afterEdit = (await api('GET', `/api/requests/${reqA.id}`, { token: ag.token })).data.request;
    const stillLinked = afterEdit.documents.find((d) => d.id === origDoc1.id);
    assert.equal(stillLinked.checklist_item_id, inc.checklist[0].id, 'historical checklist_item_id must remain intact');

    // Upload & flag 3rd mandatory doc -> action_required + citizen notification
    const u3 = await uploadDoc(reqA.id, inc.checklist[2]);
    assert.equal(u3.status, 201);
    const doc3 = u3.data.request.documents.find((d) => d.doc_type === inc.checklist[2].doc_type);
    const flagRes = await api('PATCH', `/api/requests/${reqA.id}/documents/${doc3.id}/review`, {
      token: ag.token,
      body: { status: 'flagged', note: 'Signature cropped' },
    });
    assert.equal(flagRes.status, 200);
    assert.equal(flagRes.data.request.stage, 'action_required');

    // Check citizen received flagged notification
    const notifs = (await api('GET', '/api/notifications', { token: c1.token })).data;
    assert.ok(notifs.unread_count >= 1);
    assert.ok(notifs.notifications.some((n) => n.type === 'doc_flagged'));
    assert.equal((await api('PATCH', `/api/notifications/${notifs.notifications[0].id}/read`, { token: c1.token })).status, 200);

    // Re-upload v2 for doc3 -> auto-returns to doc_review; approve it
    const u3v2 = await uploadDoc(reqA.id, inc.checklist[2]);
    assert.equal(u3v2.status, 201);
    assert.equal(u3v2.data.uploaded_version, 2);
    assert.equal(u3v2.data.request.stage, 'doc_review');
    const doc3v2 = u3v2.data.request.documents.find((d) => d.doc_type === inc.checklist[2].doc_type && d.is_latest === 1);
    assert.equal((await api('PATCH', `/api/requests/${reqA.id}/documents/${doc3v2.id}/review`, {
      token: ag.token,
      body: { status: 'approved', note: 'Clear v2' },
    })).status, 200);

    // Now govt-ack succeeds -> govt_processing
    assert.equal((await api('POST', `/api/requests/${reqA.id}/govt-ack`, {
      token: ag.token,
      body: { govt_ack_number: 'RD00001122KA' },
    })).status, 200);
    const publicStatus = await api('GET', `/api/public/verify/${reqA.ref_id}`);
    assert.equal(publicStatus.status, 200);
    assert.notEqual(publicStatus.data.record.govt_ack_masked, 'RD00001122KA');
    assert.match(publicStatus.data.record.govt_ack_masked, /\*+KA$/);

    // Issue WITHOUT file fails (400)
    const noFileIssue = new FormData();
    noFileIssue.append('certificate_number', 'KA-CERT-0001');
    assert.equal((await api('POST', `/api/requests/${reqA.id}/issue`, { token: ag.token, formData: noFileIssue })).status, 400);

    // Issue WITH fake PDF fails (400)
    const fakeCertIssue = new FormData();
    fakeCertIssue.append('certificate_number', 'KA-CERT-0001');
    fakeCertIssue.append('certificate', pdfBlob(FAKE_PDF, 'application/pdf'), 'cert.pdf');
    assert.equal((await api('POST', `/api/requests/${reqA.id}/issue`, { token: ag.token, formData: fakeCertIssue })).status, 400);

    // Issue WITH valid PDF succeeds -> issued
    const validCertIssue = new FormData();
    validCertIssue.append('certificate_number', 'KA-CERT-0001');
    validCertIssue.append('certificate', pdfBlob(VALID_PDF, 'application/pdf'), 'cert.pdf');
    assert.equal((await api('POST', `/api/requests/${reqA.id}/issue`, { token: ag.token, formData: validCertIssue })).status, 200);

    // Uploads locked once issued (409)
    const uploadAfterIssue = await uploadDoc(reqA.id, inc.checklist[2]);
    assert.equal(uploadAfterIssue.status, 409);

    // Open dispute -> blocks completion (409)
    assert.equal((await api('POST', `/api/requests/${reqA.id}/dispute`, {
      token: c1.token,
      body: { reason: 'Delayed issue', description: 'Took extra days' },
    })).status, 201);
    assert.equal((await api('POST', `/api/requests/${reqA.id}/complete`, { token: c1.token })).status, 409);

    // Admin dismisses dispute -> completion allowed -> escrow released
    const disputeA = (await api('GET', '/api/admin/disputes', { token: adminToken })).data.disputes[0];
    assert.equal((await api('POST', `/api/admin/disputes/${disputeA.id}/resolve`, {
      token: adminToken,
      body: { status: 'dismissed', resolution_note: 'Certificate delivered.' },
    })).status, 200);
    assert.equal((await api('POST', `/api/requests/${reqA.id}/complete`, { token: c1.token })).status, 200);

    // Completed request locks reviews, uploads, and admin reassign
    assert.equal((await api('PATCH', `/api/requests/${reqA.id}/documents/${doc3v2.id}/review`, {
      token: ag.token,
      body: { status: 'flagged', note: 'Too late' },
    })).status, 409);
    assert.equal((await api('POST', `/api/admin/requests/${reqA.id}/reassign`, {
      token: adminToken,
      body: { agent_id: ag.user.id, reason: 'Try locked' },
    })).status, 409);

    // Escrow already released -> dispute refund attempt returns 409 (immutable)
    assert.equal((await api('POST', `/api/requests/${reqA.id}/dispute`, {
      token: c1.token,
      body: { reason: 'Post-release dispute', description: 'Try refund after release' },
    })).status, 201);
    const disputeA2 = (await api('GET', '/api/admin/disputes', { token: adminToken })).data.disputes.find((d) => d.status === 'open');
    const immut = await api('POST', `/api/admin/disputes/${disputeA2.id}/resolve`, {
      token: adminToken,
      body: { status: 'resolved_refund', refund_amount_inr: 50, resolution_note: 'Should fail' },
    });
    assert.equal(immut.status, 409);

    // 8. Request B: partial refund accounting + SLA overdue alert + search/pagination
    const reqBRes = await api('POST', '/api/requests', {
      token: c2.token,
      body: {
        service_id: inc.id,
        privacy_consent: true,
        applicant_name: 'Citizen Two',
        applicant_phone: '+919880011224',
        district: 'Mysuru',
        form_data: { annual_income_inr: 180000, family_members: 3 },
      },
    });
    const reqB = reqBRes.data.request;
    await api('POST', `/api/requests/${reqB.id}/claim`, { token: ag.token });
    await api('POST', `/api/requests/${reqB.id}/dispute`, {
      token: c2.token,
      body: { reason: 'Partial refund case', description: 'Agreed ₹60 refund' },
    });
    const disputeB = (await api('GET', '/api/admin/disputes', { token: adminToken })).data.disputes.find((d) => d.request_id === reqB.id);
    const partialRes = await api('POST', `/api/admin/disputes/${disputeB.id}/resolve`, {
      token: adminToken,
      body: { status: 'resolved_refund', refund_amount_inr: 60, resolution_note: 'Partial ₹60' },
    });
    assert.equal(partialRes.status, 200);
    assert.equal(partialRes.data.escrow_status, 'partially_refunded');
    assert.equal(partialRes.data.refund_amount_inr, 60);

    const analytics = (await api('GET', '/api/admin/analytics', { token: adminToken })).data;
    assert.equal(analytics.kpis.refunded_inr, 60);
    const earnings = (await api('GET', '/api/agent/earnings', { token: ag.token })).data;
    assert.equal(earnings.summary.refunded_inr, 60);
    assert.equal(earnings.summary.released_inr, inc.max_agent_fee_inr + Math.max(0, inc.max_agent_fee_inr - 60));

    // Backdate SLA of reqB directly in SQLite to verify SLA overdue alert + overdue filter
    const rawDb = new DatabaseSync(dbPath);
    rawDb.prepare("UPDATE requests SET sla_due_at = datetime('now', '-2 days') WHERE id = ?").run(reqB.id);
    rawDb.close();

    const c2Notifs = (await api('GET', '/api/notifications', { token: c2.token })).data;
    assert.equal(c2Notifs.overdue_alerts.length, 1);
    assert.equal(c2Notifs.overdue_alerts[0].id, reqB.id);

    const searchPage = (await api('GET', '/api/requests?q=mysuru&overdue=true&page=1&limit=1', { token: adminToken })).data;
    assert.equal(searchPage.requests.length, 1);
    assert.equal(searchPage.pagination.total, 1);
    assert.equal(searchPage.requests[0].id, reqB.id);
  });

  test('login endpoint enforces rate limit with 429 and Retry-After', async () => {
    let lastStatus = 0;
    let retryAfter = null;
    for (let i = 0; i < 101; i++) {
      const r = await api('POST', '/api/auth/login', {
        headers: { 'X-Forwarded-For': `198.51.100.${i + 1}` },
        body: { email: 'nobody@test.local', password: 'wrong' },
      });
      lastStatus = r.status;
      retryAfter = r.headers.get('retry-after');
    }
    assert.equal(lastStatus, 429);
    assert.ok(retryAfter, 'expected Retry-After header');
  });
});
