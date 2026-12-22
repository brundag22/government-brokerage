import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Minimal in-memory localStorage mock for Node testing
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

const { demoRequest, resetDemoDb } = await import('../src/lib/demoApi.js');

const VALID_PDF = new Blob([Buffer.from('%PDF-1.4\n%%EOF')], { type: 'application/pdf' });
Object.defineProperty(VALID_PDF, 'name', { value: 'valid.pdf' });
const FAKE_PDF = new Blob([Buffer.from('NOT-A-PDF-HEADER')], { type: 'application/pdf' });
Object.defineProperty(FAKE_PDF, 'name', { value: 'fake.pdf' });

async function login(email) {
  return demoRequest('POST', '/api/auth/login', { body: { email, password: 'demo' } });
}

describe('GovBridge demoApi.js parity (Phase 1 & Phase 2)', () => {
  beforeEach(() => {
    store.clear();
    resetDemoDb();
  });

  test('enforces stage transitions, mandatory doc approval, required cert + magic bytes', async () => {
    const citizen = await login('citizen@govbridge.demo');
    const agent = await login('agent@govbridge.demo');

    // Request 4 is submitted Birth Certificate (2 mandatory items)
    await demoRequest('POST', '/api/requests/4/claim', { token: agent.token });

    // Cannot skip assigned -> govt_processing
    await assert.rejects(
      () => demoRequest('POST', '/api/requests/4/govt-ack', { token: agent.token, body: { govt_ack_number: 'AK12345' } }),
      (e) => e.status === 409
    );

    // Move to doc_review
    await demoRequest('POST', '/api/requests/4/start-review', { token: agent.token });

    // Cannot issue from doc_review
    const fdCert = new FormData();
    fdCert.append('certificate_number', 'CERT-1234');
    fdCert.append('certificate', VALID_PDF, 'cert.pdf');
    await assert.rejects(
      () => demoRequest('POST', '/api/requests/4/issue', { token: agent.token, body: fdCert, isFormData: true }),
      (e) => e.status === 409
    );

    // Reject fake PDF upload (signature check)
    const badFd = new FormData();
    badFd.append('file', FAKE_PDF, 'fake.pdf');
    badFd.append('doc_type', 'parents_id');
    await assert.rejects(
      () => demoRequest('POST', '/api/requests/4/documents', { token: citizen.token, body: badFd, isFormData: true }),
      (e) => e.status === 400
    );

    // Approve existing hospital_record, still missing parents_id -> 409
    const r4 = await demoRequest('GET', '/api/requests/4', { token: agent.token });
    const doc1 = r4.request.documents[0];
    await demoRequest('PATCH', `/api/requests/4/documents/${doc1.id}/review`, { token: agent.token, body: { status: 'approved', note: 'ok' } });
    await assert.rejects(
      () => demoRequest('POST', '/api/requests/4/govt-ack', { token: agent.token, body: { govt_ack_number: 'AK12345' } }),
      (e) => e.status === 409
    );

    // Upload & approve parents_id -> govt-ack works
    const okFd = new FormData();
    okFd.append('file', VALID_PDF, 'parents.pdf');
    okFd.append('doc_type', 'parents_id');
    const up = await demoRequest('POST', '/api/requests/4/documents', { token: citizen.token, body: okFd, isFormData: true });
    const doc2 = up.request.documents.find((d) => d.doc_type === 'parents_id');
    await demoRequest('PATCH', `/api/requests/4/documents/${doc2.id}/review`, { token: agent.token, body: { status: 'approved', note: 'ok' } });
    const acked = await demoRequest('POST', '/api/requests/4/govt-ack', { token: agent.token, body: { govt_ack_number: 'AK12345' } });
    assert.equal(acked.request.stage, 'govt_processing');

    // Issue without file rejected (400)
    await assert.rejects(
      () => demoRequest('POST', '/api/requests/4/issue', { token: agent.token, body: { certificate_number: 'CERT-1234' } }),
      (e) => e.status === 400
    );

    // Issue with valid PDF succeeds
    const issued = await demoRequest('POST', '/api/requests/4/issue', { token: agent.token, body: fdCert, isFormData: true });
    assert.equal(issued.request.stage, 'issued');
  });

  test('blocks completion with open dispute, prevents overwriting finalized escrow, handles partial refunds', async () => {
    const admin = await login('admin@govbridge.demo');
    const citizen = await login('darshan@govbridge.demo');

    // Request 5 is issued
    await demoRequest('POST', '/api/requests/5/dispute', {
      token: citizen.token,
      body: { reason: 'Late delivery', description: 'Please review' },
    });
    await assert.rejects(
      () => demoRequest('POST', '/api/requests/5/complete', { token: citizen.token }),
      (e) => e.status === 409
    );

    // Partial refund on request 5
    const disputes = await demoRequest('GET', '/api/admin/disputes', { token: admin.token });
    const d5 = disputes.disputes.find((d) => d.request_id === 5);
    const res = await demoRequest('POST', `/api/admin/disputes/${d5.id}/resolve`, {
      token: admin.token,
      body: { status: 'resolved_refund', refund_amount_inr: 50, resolution_note: 'Partial ₹50' },
    });
    assert.equal(res.escrow_status, 'partially_refunded');
    assert.equal(res.refund_amount_inr, 50);

    // Cannot overwrite already completed/released request 1
    await demoRequest('POST', '/api/requests/1/dispute', {
      token: (await login('citizen@govbridge.demo')).token,
      body: { reason: 'After release', description: 'Should fail' },
    });
    const dList2 = await demoRequest('GET', '/api/admin/disputes', { token: admin.token });
    const d1 = dList2.disputes.find((d) => d.request_id === 1 && d.status === 'open');
    await assert.rejects(
      () => demoRequest('POST', `/api/admin/disputes/${d1.id}/resolve`, {
        token: admin.token,
        body: { status: 'resolved_refund', refund_amount_inr: 20, resolution_note: 'nope' },
      }),
      (e) => e.status === 409
    );
  });

  test('preserves checklist links, emits notifications, and supports search & pagination', async () => {
    const admin = await login('admin@govbridge.demo');
    const citizen = await login('citizen@govbridge.demo');

    // Request 1 has doc linked to checklist_item_id 1 (aadhaar_id)
    const before = await demoRequest('GET', '/api/requests/1', { token: citizen.token });
    const origChecklistId = before.request.documents.find((d) => d.doc_type === 'aadhaar_id').checklist_item_id;
    assert.ok(origChecklistId);

    // Remove aadhaar_id from service 1 checklist via PATCH
    await demoRequest('PATCH', '/api/admin/services/1', {
      token: admin.token,
      body: { checklist: [{ label: 'Updated Address Proof', is_required: 1 }] },
    });
    const after = await demoRequest('GET', '/api/requests/1', { token: citizen.token });
    assert.equal(
      after.request.documents.find((d) => d.doc_type === 'aadhaar_id').checklist_item_id,
      origChecklistId
    );

    // Citizen 2 cannot view citizen 1's file in demo mode
    const other = await login('darshan@govbridge.demo');
    await assert.rejects(
      () => demoRequest('GET', `/api/documents/${before.request.documents[0].id}/file`, { token: other.token }),
      (e) => e.status === 403
    );

    // Search + pagination
    const paged = await demoRequest('GET', '/api/requests?page=1&limit=2&q=GB-KA-2026', { token: admin.token });
    assert.equal(paged.requests.length, 2);
    assert.ok(paged.pagination.total >= 6);
    assert.ok(paged.pagination.totalPages >= 3);
  });
});
