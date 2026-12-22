import { buildDemoSeed } from './demoSeed.js';
import { generateQrSvg } from './qr.js';

const STORAGE_KEY = 'govbridge_demo_db_v1';

function loadDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore corrupt storage
  }
  const seed = buildDemoSeed();
  saveDb(seed);
  return seed;
}

function saveDb(db) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (err) {
    console.warn('[demoApi] localStorage quota warning:', err);
  }
}

export function resetDemoDb() {
  const seed = buildDemoSeed();
  saveDb(seed);
  return seed;
}

function nextId(arr) {
  return arr.reduce((m, r) => Math.max(m, Number(r.id || 0)), 0) + 1;
}

function err(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function audit(db, actor, action, entity_type, entity_id, details = {}) {
  db.audit_logs.unshift({
    id: nextId(db.audit_logs),
    actor_id: actor?.id ?? null,
    actor_name: actor?.name ?? 'system',
    actor_role: actor?.role ?? 'system',
    action,
    entity_type,
    entity_id: String(entity_id ?? ''),
    details_json: JSON.stringify(details),
    ip_address: 'demo-local',
    created_at: new Date().toISOString(),
  });
}

function sanitizeUser(db, u) {
  if (!u) return null;
  const out = {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    phone: u.phone,
    district: u.district,
    is_active: u.is_active,
    created_at: u.created_at,
  };
  if (u.role === 'agent') {
    out.agent_profile = db.agent_profiles.find((p) => p.user_id === u.id) || null;
  }
  return out;
}

function hydrateRequest(db, r) {
  if (!r) return null;
  const svc = db.services.find((s) => s.id === r.service_id);
  const citizen = db.users.find((u) => u.id === r.citizen_id);
  const agent = r.agent_id ? db.users.find((u) => u.id === r.agent_id) : null;
  const agentProf = r.agent_id ? db.agent_profiles.find((p) => p.user_id === r.agent_id) : null;
  const documents = db.request_documents
    .filter((d) => d.request_id === r.id)
    .sort((a, b) => a.doc_type.localeCompare(b.doc_type) || b.version - a.version)
    .map((d) => ({
      ...d,
      checklist_label: db.service_checklist_items.find((ci) => ci.id === d.checklist_item_id)?.label || d.doc_type,
      uploaded_by_name: db.users.find((u) => u.id === d.uploaded_by)?.name || '',
      reviewed_by_name: db.users.find((u) => u.id === d.reviewed_by)?.name || '',
    }));
  const escrow_transactions = db.escrow_transactions
    .filter((e) => e.request_id === r.id)
    .sort((a, b) => b.id - a.id);
  const rating = db.ratings.find((rt) => rt.request_id === r.id) || null;
  const disputes = db.disputes
    .filter((dp) => dp.request_id === r.id)
    .sort((a, b) => b.id - a.id)
    .map((dp) => ({
      ...dp,
      opened_by_name: db.users.find((u) => u.id === dp.opened_by)?.name || '',
      resolved_by_name: db.users.find((u) => u.id === dp.resolved_by)?.name || '',
    }));
  const checklist = db.service_checklist_items
    .filter((c) => c.service_id === r.service_id)
    .sort((a, b) => a.sort_order - b.sort_order);

  return {
    ...r,
    service_name: svc?.name || '',
    service_code: svc?.code || '',
    department: svc?.department || '',
    sla_days: svc?.sla_days || 7,
    max_agent_fee_inr: svc?.max_agent_fee_inr || 0,
    citizen_name: citizen?.name || '',
    citizen_email: citizen?.email || '',
    agent_name: agent?.name || '',
    agent_email: agent?.email || '',
    agent_license_id: agentProf?.license_id || '',
    agent_avg_rating: agentProf?.avg_rating || 0,
    escrow_status: escrow_transactions[0]?.status || 'initiated',
    flagged_doc_count: documents.filter((d) => d.is_latest && d.status === 'flagged').length,
    doc_count: documents.filter((d) => d.is_latest).length,
    open_dispute_count: disputes.filter((d) => ['open', 'under_review'].includes(d.status)).length,
    documents,
    escrow_transactions,
    rating,
    disputes,
    checklist,
  };
}

function getAuthUser(db, token) {
  if (!token || !token.startsWith('demo:')) return null;
  const id = Number(token.slice(5));
  const u = db.users.find((x) => x.id === id);
  return u ? sanitizeUser(db, u) : null;
}

function fileToDataUrl(file) {
  return new Promise((resolve) => {
    if (!file) return resolve('');
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

function maskMid(val) {
  if (!val) return '';
  if (val.length <= 6) return val;
  return `${val.slice(0, 3)}${'*'.repeat(Math.min(4, val.length - 6))}${val.slice(-3)}`;
}

export async function demoRequest(method, url, { body = null, token = null, isFormData = false } = {}) {
  const db = loadDb();
  const [rawPath, queryStr] = url.split('?');
  const path = rawPath.replace(/^\/api/, '');
  const query = new URLSearchParams(queryStr || '');
  const user = getAuthUser(db, token);

  // Setup status
  if (path === '/setup/status' && method === 'GET') {
    return {
      needsSetup: false,
      mode: 'demo',
      counts: {
        services: db.services.length,
        users: db.users.length,
        requests: db.requests.length,
      },
    };
  }

  // Auth
  if (path === '/auth/login' && method === 'POST') {
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const found = db.users.find((u) => u.email.toLowerCase() === email && u.password === password);
    if (!found) throw err(401, 'Invalid email or password. Try demo quick sign-in buttons.');
    audit(db, found, 'USER_LOGIN', 'user', found.id, { role: found.role });
    saveDb(db);
    return { token: `demo:${found.id}`, user: sanitizeUser(db, found) };
  }

  if (path === '/auth/register' && method === 'POST') {
    const email = String(body?.email || '').trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      throw err(409, 'An account with this email already exists.');
    }
    const id = nextId(db.users);
    const role = body?.role === 'agent' ? 'agent' : 'citizen';
    const u = {
      id,
      name: String(body?.name || '').trim(),
      email,
      password: String(body?.password || 'demo'),
      role,
      phone: String(body?.phone || '').trim(),
      district: String(body?.district || 'Bengaluru Urban').trim(),
      is_active: 1,
      created_at: new Date().toISOString(),
    };
    db.users.push(u);
    if (role === 'agent') {
      db.agent_profiles.push({
        id: nextId(db.agent_profiles),
        user_id: id,
        license_id: String(body?.license_id || `KA-FAC-${id}`).trim(),
        district: u.district,
        service_areas: String(body?.service_areas || u.district).trim(),
        kyc_status: 'pending',
        kyc_notes: '',
        bio: String(body?.bio || '').trim(),
        verified_by: null,
        verified_at: null,
        avg_rating: 0,
        completed_count: 0,
        created_at: new Date().toISOString(),
      });
    }
    audit(db, u, role === 'agent' ? 'AGENT_REGISTERED' : 'CITIZEN_REGISTERED', 'user', id, { district: u.district });
    saveDb(db);
    return { token: `demo:${id}`, user: sanitizeUser(db, u) };
  }

  if (path === '/auth/me' && method === 'GET') {
    if (!user) throw err(401, 'Authentication required');
    return { user };
  }

  // Public stats & verify
  if (path === '/public/stats' && method === 'GET') {
    return {
      stats: {
        active_services: db.services.filter((s) => s.is_active).length,
        total_requests: db.requests.length,
        issued_count: db.requests.filter((r) => ['issued', 'completed'].includes(r.stage)).length,
        verified_agents: db.agent_profiles.filter((a) => a.kyc_status === 'verified').length,
      },
    };
  }

  const verifyMatch = path.match(/^\/public\/verify\/(.+)$/);
  if (verifyMatch && method === 'GET') {
    const refId = decodeURIComponent(verifyMatch[1]).trim().toUpperCase();
    const r = db.requests.find((x) => x.ref_id.toUpperCase() === refId);
    if (!r) throw err(404, `No record found for Reference ID ${refId}.`);
    const svc = db.services.find((s) => s.id === r.service_id);
    const esc = db.escrow_transactions.filter((e) => e.request_id === r.id).sort((a, b) => b.id - a.id)[0];
    return {
      verified: true,
      record: {
        ref_id: r.ref_id,
        service_name: svc?.name || '',
        service_code: svc?.code || '',
        department: svc?.department || '',
        district: r.district,
        stage: r.stage,
        escrow_status: esc?.status || 'held',
        govt_ack_masked: maskMid(r.govt_ack_number),
        certificate_ref_masked: maskMid(r.certificate_number),
        submitted_at: r.submitted_at,
        assigned_at: r.assigned_at,
        issued_at: r.issued_at,
        completed_at: r.completed_at,
        sla_due_at: r.sla_due_at,
        pii_notice: 'Public verification exposes status metadata only. Applicant identity and documents are strictly protected.',
      },
    };
  }

  const qrMatch = path.match(/^\/public\/qr\/(.+)$/);
  if (qrMatch && method === 'GET') {
    const svg = await generateQrSvg(`GOVBRIDGE:${decodeURIComponent(qrMatch[1]).toUpperCase()}`, 180);
    return { svg };
  }

  // Catalog
  if (path === '/catalog/categories' && method === 'GET') {
    return { categories: db.service_categories.filter((c) => c.is_active) };
  }

  if (path === '/catalog/services' && method === 'GET') {
    const catSlug = query.get('category') || 'all';
    const q = (query.get('q') || '').trim().toLowerCase();
    const services = db.services
      .filter((s) => s.is_active)
      .map((s) => {
        const cat = db.service_categories.find((c) => c.id === s.category_id);
        return {
          ...s,
          category_name: cat?.name || '',
          category_slug: cat?.slug || '',
          checklist: db.service_checklist_items.filter((c) => c.service_id === s.id).sort((a, b) => a.sort_order - b.sort_order),
          max_total_fee_inr: s.govt_fee_inr + s.max_agent_fee_inr,
        };
      })
      .filter((s) => catSlug === 'all' || s.category_slug === catSlug)
      .filter((s) => !q || `${s.name} ${s.department} ${s.code} ${s.description}`.toLowerCase().includes(q));
    return { services };
  }

  // Protected routes below
  if (!user) throw err(401, 'Authentication required');

  // Requests list
  if (path === '/requests' && method === 'GET') {
    const stage = query.get('stage') || 'all';
    let list = db.requests.slice();
    if (user.role === 'citizen') list = list.filter((r) => r.citizen_id === user.id);
    if (user.role === 'agent') list = list.filter((r) => r.agent_id === user.id);
    if (stage !== 'all') list = list.filter((r) => r.stage === stage);
    list.sort((a, b) => b.id - a.id);
    return { requests: list.map((r) => hydrateRequest(db, r)) };
  }

  // Citizen escrow ledger
  if (path === '/requests/ledger/mine' && method === 'GET') {
    const transactions = db.escrow_transactions
      .filter((e) => e.payer_id === user.id)
      .sort((a, b) => b.id - a.id)
      .map((e) => {
        const r = db.requests.find((x) => x.id === e.request_id);
        const s = r ? db.services.find((x) => x.id === r.service_id) : null;
        const a = e.payee_id ? db.users.find((x) => x.id === e.payee_id) : null;
        return { ...e, ref_id: r?.ref_id || '', stage: r?.stage || '', service_name: s?.name || '', agent_name: a?.name || '' };
      });
    return { transactions };
  }

  // Create request
  if (path === '/requests' && method === 'POST') {
    if (user.role !== 'citizen') throw err(403, 'Only citizens can submit requests.');
    const svc = db.services.find((s) => s.id === Number(body?.service_id));
    if (!svc) throw err(404, 'Service not found.');
    const id = nextId(db.requests);
    const refId = `GB-KA-${new Date().getFullYear()}-${String(id).padStart(4, '0')}`;
    const govtFee = Number(svc.govt_fee_inr);
    const reqAgent = body?.agent_fee_inr !== undefined ? Number(body.agent_fee_inr) : Number(svc.max_agent_fee_inr);
    const agentFee = Math.min(Math.max(0, Math.round(reqAgent)), Number(svc.max_agent_fee_inr));
    const totalFee = govtFee + agentFee;
    const now = new Date().toISOString();
    const row = {
      id,
      ref_id: refId,
      citizen_id: user.id,
      agent_id: null,
      service_id: svc.id,
      stage: 'submitted',
      applicant_name: String(body?.applicant_name || user.name).trim(),
      applicant_phone: String(body?.applicant_phone || user.phone || '').trim(),
      district: String(body?.district || user.district || 'Bengaluru Urban').trim(),
      taluk: String(body?.taluk || '').trim(),
      purpose: String(body?.purpose || '').trim(),
      notes: String(body?.notes || '').trim(),
      govt_fee_inr: govtFee,
      agent_fee_inr: agentFee,
      total_fee_inr: totalFee,
      govt_ack_number: '',
      govt_ack_date: null,
      certificate_number: '',
      certificate_file_path: '',
      certificate_file_name: '',
      certificate_file_mime: '',
      sla_due_at: new Date(Date.now() + svc.sla_days * 86400000).toISOString(),
      submitted_at: now,
      assigned_at: null,
      issued_at: null,
      completed_at: null,
      updated_at: now,
    };
    db.requests.push(row);
    db.escrow_transactions.push({
      id: nextId(db.escrow_transactions),
      request_id: id,
      payer_id: user.id,
      payee_id: null,
      amount_inr: totalFee,
      govt_fee_inr: govtFee,
      agent_fee_inr: agentFee,
      status: 'held',
      reference_code: `ESC-DEMO-${id}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      notes: 'Simulated escrow initiated and held pending certificate issuance.',
      created_at: now,
      updated_at: now,
    });
    audit(db, user, 'REQUEST_SUBMITTED', 'request', refId, { govt_fee_inr: govtFee, agent_fee_inr: agentFee });
    saveDb(db);
    return { request: hydrateRequest(db, row) };
  }

  // Single request detail
  const reqIdMatch = path.match(/^\/requests\/(\d+)$/);
  if (reqIdMatch && method === 'GET') {
    const r = db.requests.find((x) => x.id === Number(reqIdMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (user.role === 'citizen' && r.citizen_id !== user.id) throw err(403, 'Forbidden');
    if (user.role === 'agent' && r.agent_id !== user.id) throw err(403, 'Forbidden');
    return { request: hydrateRequest(db, r) };
  }

  // Upload document (v1 or v2 re-upload)
  const docUploadMatch = path.match(/^\/requests\/(\d+)\/documents$/);
  if (docUploadMatch && method === 'POST') {
    const r = db.requests.find((x) => x.id === Number(docUploadMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (user.role === 'citizen' && r.citizen_id !== user.id) throw err(403, 'Forbidden');
    const file = isFormData ? body.get('file') : null;
    const docType = isFormData ? String(body.get('doc_type') || 'supporting_doc') : String(body?.doc_type || 'supporting_doc');
    const checklistItemId = isFormData && body.get('checklist_item_id') ? Number(body.get('checklist_item_id')) : null;
    const latest = db.request_documents.find((d) => d.request_id === r.id && d.doc_type === docType && d.is_latest);
    if (latest && latest.status === 'approved') {
      throw err(409, 'This document is already approved and locked. Only flagged documents can be re-uploaded.');
    }
    const nextVersion = latest ? latest.version + 1 : 1;
    if (latest) latest.is_latest = 0;

    let dataUrl = '';
    if (file) dataUrl = await fileToDataUrl(file);
    const id = nextId(db.request_documents);
    const doc = {
      id,
      request_id: r.id,
      checklist_item_id: checklistItemId ?? latest?.checklist_item_id ?? null,
      doc_type: docType,
      version: nextVersion,
      is_latest: 1,
      original_name: file?.name || `${docType}_v${nextVersion}.pdf`,
      stored_name: `demo-doc-${id}`,
      mime_type: file?.type || 'image/svg+xml',
      size_bytes: file?.size || 96000,
      status: 'pending',
      reviewer_note: '',
      reviewed_by: null,
      reviewed_at: null,
      uploaded_by: user.id,
      uploaded_at: new Date().toISOString(),
      data_url: dataUrl,
    };
    db.request_documents.push(doc);

    if (nextVersion > 1 && r.stage === 'action_required') {
      const stillFlagged = db.request_documents.some((d) => d.request_id === r.id && d.is_latest && d.status === 'flagged');
      if (!stillFlagged) r.stage = 'doc_review';
      r.updated_at = new Date().toISOString();
    }
    audit(db, user, nextVersion > 1 ? 'DOCUMENT_REUPLOADED' : 'DOCUMENT_UPLOADED', 'request_document', id, { ref_id: r.ref_id, doc_type: docType, version: nextVersion });
    saveDb(db);
    return { request: hydrateRequest(db, r), uploaded_version: nextVersion };
  }

  // Claim request
  const claimMatch = path.match(/^\/requests\/(\d+)\/claim$/);
  if (claimMatch && method === 'POST') {
    if (user.role !== 'agent' || user.agent_profile?.kyc_status !== 'verified') {
      throw err(403, 'Admin KYC verification is required to claim requests.');
    }
    const r = db.requests.find((x) => x.id === Number(claimMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (r.agent_id !== null || r.stage !== 'submitted') throw err(409, 'Request already claimed.');
    r.agent_id = user.id;
    r.stage = 'assigned';
    r.assigned_at = new Date().toISOString();
    r.updated_at = r.assigned_at;
    db.escrow_transactions.forEach((e) => {
      if (e.request_id === r.id && ['initiated', 'held'].includes(e.status)) {
        e.payee_id = user.id;
        e.status = 'held';
      }
    });
    audit(db, user, 'REQUEST_CLAIMED', 'request', r.ref_id, { agent_id: user.id });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Start doc review
  const startReviewMatch = path.match(/^\/requests\/(\d+)\/start-review$/);
  if (startReviewMatch && method === 'POST') {
    const r = db.requests.find((x) => x.id === Number(startReviewMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    r.stage = 'doc_review';
    r.updated_at = new Date().toISOString();
    audit(db, user, 'STAGE_DOC_REVIEW', 'request', r.ref_id);
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Review document (approve / flag)
  const reviewMatch = path.match(/^\/requests\/(\d+)\/documents\/(\d+)\/review$/);
  if (reviewMatch && method === 'PATCH') {
    const r = db.requests.find((x) => x.id === Number(reviewMatch[1]));
    const d = db.request_documents.find((x) => x.id === Number(reviewMatch[2]) && x.request_id === r?.id);
    if (!r || !d) throw err(404, 'Document not found.');
    d.status = body.status;
    d.reviewer_note = String(body.note || '').trim();
    d.reviewed_by = user.id;
    d.reviewed_at = new Date().toISOString();
    if (d.status === 'flagged') r.stage = 'action_required';
    else if (r.stage === 'assigned') r.stage = 'doc_review';
    r.updated_at = new Date().toISOString();
    audit(db, user, d.status === 'approved' ? 'DOCUMENT_APPROVED' : 'DOCUMENT_FLAGGED', 'request_document', d.id, { ref_id: r.ref_id, doc_type: d.doc_type, note: d.reviewer_note });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Govt Ack
  const ackMatch = path.match(/^\/requests\/(\d+)\/govt-ack$/);
  if (ackMatch && method === 'POST') {
    const r = db.requests.find((x) => x.id === Number(ackMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (db.request_documents.some((d) => d.request_id === r.id && d.is_latest && d.status === 'flagged')) {
      throw err(409, 'Resolve all flagged documents before submitting to government portal.');
    }
    r.govt_ack_number = String(body.govt_ack_number || '').trim().toUpperCase();
    r.govt_ack_date = new Date().toISOString();
    r.stage = 'govt_processing';
    r.updated_at = r.govt_ack_date;
    audit(db, user, 'GOVT_ACK_RECORDED', 'request', r.ref_id, { govt_ack_number: r.govt_ack_number });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Issue certificate
  const issueMatch = path.match(/^\/requests\/(\d+)\/issue$/);
  if (issueMatch && method === 'POST') {
    const r = db.requests.find((x) => x.id === Number(issueMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    const certNum = isFormData ? String(body.get('certificate_number') || '') : String(body?.certificate_number || '');
    const file = isFormData ? body.get('certificate') : null;
    if (file) {
      r.certificate_data_url = await fileToDataUrl(file);
      r.certificate_file_name = file.name;
      r.certificate_file_mime = file.type;
      r.certificate_file_path = `demo-cert-${r.id}`;
    } else if (!r.certificate_data_url) {
      r.certificate_file_name = `Certificate_${r.ref_id}.svg`;
      r.certificate_file_mime = 'image/svg+xml';
      r.certificate_file_path = `demo-cert-${r.id}`;
    }
    r.certificate_number = certNum.trim().toUpperCase();
    r.stage = 'issued';
    r.issued_at = new Date().toISOString();
    r.updated_at = r.issued_at;
    audit(db, user, 'CERTIFICATE_ISSUED', 'request', r.ref_id, { certificate_number: r.certificate_number });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Complete & release escrow
  const completeMatch = path.match(/^\/requests\/(\d+)\/complete$/);
  if (completeMatch && method === 'POST') {
    const r = db.requests.find((x) => x.id === Number(completeMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    r.stage = 'completed';
    r.completed_at = new Date().toISOString();
    r.updated_at = r.completed_at;
    db.escrow_transactions.forEach((e) => {
      if (e.request_id === r.id && ['initiated', 'held'].includes(e.status)) {
        e.status = 'released';
        e.notes = 'Simulated escrow released upon citizen confirmation.';
        e.updated_at = new Date().toISOString();
      }
    });
    const prof = db.agent_profiles.find((p) => p.user_id === r.agent_id);
    if (prof) prof.completed_count += 1;
    audit(db, user, 'REQUEST_COMPLETED_ESCROW_RELEASED', 'request', r.ref_id, { released_agent_fee: r.agent_fee_inr });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Rating
  const ratingMatch = path.match(/^\/requests\/(\d+)\/rating$/);
  if (ratingMatch && method === 'POST') {
    const r = db.requests.find((x) => x.id === Number(ratingMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (db.ratings.some((rt) => rt.request_id === r.id)) throw err(409, 'Already rated.');
    db.ratings.push({
      id: nextId(db.ratings),
      request_id: r.id,
      citizen_id: user.id,
      agent_id: r.agent_id,
      score: Number(body.score),
      comment: String(body.comment || '').trim(),
      created_at: new Date().toISOString(),
    });
    const agentRatings = db.ratings.filter((rt) => rt.agent_id === r.agent_id);
    const prof = db.agent_profiles.find((p) => p.user_id === r.agent_id);
    if (prof) {
      prof.avg_rating = Number((agentRatings.reduce((s, x) => s + x.score, 0) / agentRatings.length).toFixed(2));
    }
    audit(db, user, 'AGENT_RATED', 'request', r.ref_id, { score: Number(body.score) });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Dispute
  const disputeMatch = path.match(/^\/requests\/(\d+)\/dispute$/);
  if (disputeMatch && method === 'POST') {
    const r = db.requests.find((x) => x.id === Number(disputeMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    db.disputes.push({
      id: nextId(db.disputes),
      request_id: r.id,
      opened_by: user.id,
      reason: String(body.reason || '').trim(),
      description: String(body.description || '').trim(),
      status: 'open',
      resolution_note: '',
      refund_amount_inr: 0,
      resolved_by: null,
      created_at: new Date().toISOString(),
      resolved_at: null,
    });
    audit(db, user, 'DISPUTE_OPENED', 'dispute', r.ref_id, { reason: body.reason });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Agent endpoints
  if (path === '/agent/kyc' && method === 'POST') {
    let prof = db.agent_profiles.find((p) => p.user_id === user.id);
    if (prof) {
      Object.assign(prof, {
        license_id: String(body.license_id || prof.license_id),
        district: String(body.district || prof.district),
        service_areas: String(body.service_areas || prof.service_areas),
        bio: String(body.bio || ''),
        kyc_status: 'pending',
        kyc_notes: '',
      });
    } else {
      prof = {
        id: nextId(db.agent_profiles),
        user_id: user.id,
        license_id: String(body.license_id || ''),
        district: String(body.district || user.district),
        service_areas: String(body.service_areas || ''),
        bio: String(body.bio || ''),
        kyc_status: 'pending',
        kyc_notes: '',
        avg_rating: 0,
        completed_count: 0,
        created_at: new Date().toISOString(),
      };
      db.agent_profiles.push(prof);
    }
    audit(db, user, 'AGENT_KYC_SUBMITTED', 'agent_profile', prof.id, { license_id: prof.license_id });
    saveDb(db);
    return { profile: prof };
  }

  if (path === '/agent/marketplace' && method === 'GET') {
    if (user.role !== 'agent' || user.agent_profile?.kyc_status !== 'verified') {
      throw err(403, 'Admin KYC verification is required before accessing the marketplace.');
    }
    const district = query.get('district') || 'all';
    const serviceId = query.get('service_id') ? Number(query.get('service_id')) : null;
    const requests = db.requests
      .filter((r) => r.agent_id === null && r.stage === 'submitted')
      .filter((r) => district === 'all' || r.district === district)
      .filter((r) => !serviceId || r.service_id === serviceId)
      .map((r) => hydrateRequest(db, r));
    return { requests };
  }

  if (path === '/agent/earnings' && method === 'GET') {
    const ledger = db.escrow_transactions
      .filter((e) => e.payee_id === user.id)
      .sort((a, b) => b.id - a.id)
      .map((e) => {
        const r = db.requests.find((x) => x.id === e.request_id);
        const s = r ? db.services.find((x) => x.id === r.service_id) : null;
        return { ...e, ref_id: r?.ref_id || '', stage: r?.stage || '', district: r?.district || '', service_name: s?.name || '' };
      });
    const summary = {
      released_inr: ledger.filter((e) => e.status === 'released').reduce((s, e) => s + e.agent_fee_inr, 0),
      held_inr: ledger.filter((e) => ['initiated', 'held'].includes(e.status)).reduce((s, e) => s + e.agent_fee_inr, 0),
      refunded_inr: ledger.filter((e) => e.status === 'refunded').reduce((s, e) => s + e.agent_fee_inr, 0),
      total_jobs: ledger.length,
    };
    const profile = db.agent_profiles.find((p) => p.user_id === user.id) || {};
    return { summary, ledger, profile };
  }

  // Document preview URL in demo mode
  const docFileMatch = path.match(/^\/documents\/(\d+)\/file$/);
  if (docFileMatch && method === 'GET') {
    const d = db.request_documents.find((x) => x.id === Number(docFileMatch[1]));
    if (!d) throw err(404, 'Document not found');
    return { dataUrl: d.data_url || '', mime_type: d.mime_type, original_name: d.original_name };
  }

  const certFileMatch = path.match(/^\/documents\/certificate\/(\d+)$/);
  if (certFileMatch && method === 'GET') {
    const r = db.requests.find((x) => x.id === Number(certFileMatch[1]));
    if (!r) throw err(404, 'Certificate not found');
    return { dataUrl: r.certificate_data_url || '', mime_type: r.certificate_file_mime || 'image/svg+xml', original_name: r.certificate_file_name || 'certificate.svg' };
  }

  // Admin routes
  if (path.startsWith('/admin/')) {
    if (user.role !== 'admin') throw err(403, 'Admin access required.');

    if (path === '/admin/analytics' && method === 'GET') {
      const byStageMap = {};
      db.requests.forEach((r) => { byStageMap[r.stage] = (byStageMap[r.stage] || 0) + 1; });
      const byStage = Object.entries(byStageMap).map(([stage, count]) => ({ stage, count }));

      const byCategory = db.service_categories.map((c) => {
        const svcIds = db.services.filter((s) => s.category_id === c.id).map((s) => s.id);
        const reqs = db.requests.filter((r) => svcIds.includes(r.service_id));
        return {
          category: c.name,
          total: reqs.length,
          completed: reqs.filter((r) => ['issued', 'completed'].includes(r.stage)).length,
          overdue: reqs.filter((r) => !['issued', 'completed'].includes(r.stage) && new Date(r.sla_due_at) < new Date()).length,
        };
      });

      const trendMap = {};
      db.escrow_transactions.forEach((e) => {
        const day = e.created_at.slice(0, 10);
        if (!trendMap[day]) trendMap[day] = { day, total_inr: 0, govt_inr: 0, agent_inr: 0, tx_count: 0 };
        trendMap[day].total_inr += e.amount_inr;
        trendMap[day].govt_inr += e.govt_fee_inr;
        trendMap[day].agent_inr += e.agent_fee_inr;
        trendMap[day].tx_count += 1;
      });
      const volumeTrend = Object.values(trendMap).sort((a, b) => a.day.localeCompare(b.day));

      return {
        kpis: {
          total_requests: db.requests.length,
          active_requests: db.requests.filter((r) => r.stage !== 'completed').length,
          issued_requests: db.requests.filter((r) => ['issued', 'completed'].includes(r.stage)).length,
          pending_kyc: db.agent_profiles.filter((a) => a.kyc_status === 'pending').length,
          open_disputes: db.disputes.filter((d) => ['open', 'under_review'].includes(d.status)).length,
          escrow_volume_inr: db.escrow_transactions.filter((e) => ['held', 'released'].includes(e.status)).reduce((s, e) => s + e.amount_inr, 0),
          released_fees_inr: db.escrow_transactions.filter((e) => e.status === 'released').reduce((s, e) => s + e.agent_fee_inr, 0),
          refunded_inr: db.escrow_transactions.filter((e) => e.status === 'refunded').reduce((s, e) => s + e.agent_fee_inr, 0),
        },
        byStage,
        byCategory,
        volumeTrend,
      };
    }

    if (path === '/admin/services' && method === 'GET') {
      return {
        categories: db.service_categories,
        services: db.services.map((s) => ({
          ...s,
          category_name: db.service_categories.find((c) => c.id === s.category_id)?.name || '',
          checklist: db.service_checklist_items.filter((c) => c.service_id === s.id),
        })),
      };
    }

    if (path === '/admin/services' && method === 'POST') {
      const id = nextId(db.services);
      const svc = {
        id,
        category_id: Number(body.category_id),
        code: String(body.code || '').toUpperCase(),
        name: String(body.name || ''),
        department: String(body.department || ''),
        description: String(body.description || ''),
        govt_fee_inr: Math.max(0, Number(body.govt_fee_inr || 0)),
        max_agent_fee_inr: Math.max(0, Number(body.max_agent_fee_inr || 0)),
        sla_days: Math.max(1, Number(body.sla_days || 7)),
        is_active: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      db.services.push(svc);
      (body.checklist || []).forEach((item, idx) => {
        if (item.label) {
          db.service_checklist_items.push({
            id: nextId(db.service_checklist_items),
            service_id: id,
            doc_type: String(item.doc_type || item.label).toLowerCase().replace(/[^a-z0-9]+/g, '_'),
            label: item.label,
            description: item.description || '',
            is_required: item.is_required ? 1 : 0,
            sort_order: idx + 1,
          });
        }
      });
      audit(db, user, 'SERVICE_CREATED', 'service', svc.code, { name: svc.name });
      saveDb(db);
      return { service: svc };
    }

    const patchSvcMatch = path.match(/^\/admin\/services\/(\d+)$/);
    if (patchSvcMatch && method === 'PATCH') {
      const svc = db.services.find((s) => s.id === Number(patchSvcMatch[1]));
      if (!svc) throw err(404, 'Service not found');
      Object.assign(svc, {
        name: body.name ?? svc.name,
        department: body.department ?? svc.department,
        description: body.description ?? svc.description,
        govt_fee_inr: body.govt_fee_inr !== undefined ? Number(body.govt_fee_inr) : svc.govt_fee_inr,
        max_agent_fee_inr: body.max_agent_fee_inr !== undefined ? Number(body.max_agent_fee_inr) : svc.max_agent_fee_inr,
        sla_days: body.sla_days !== undefined ? Number(body.sla_days) : svc.sla_days,
        is_active: body.is_active !== undefined ? (body.is_active ? 1 : 0) : svc.is_active,
        updated_at: new Date().toISOString(),
      });
      if (Array.isArray(body.checklist)) {
        db.service_checklist_items = db.service_checklist_items.filter((c) => c.service_id !== svc.id);
        body.checklist.forEach((item, idx) => {
          if (item.label) {
            db.service_checklist_items.push({
              id: nextId(db.service_checklist_items),
              service_id: svc.id,
              doc_type: String(item.doc_type || item.label).toLowerCase().replace(/[^a-z0-9]+/g, '_'),
              label: item.label,
              description: item.description || '',
              is_required: item.is_required ? 1 : 0,
              sort_order: idx + 1,
            });
          }
        });
      }
      audit(db, user, 'SERVICE_UPDATED', 'service', svc.code, { govt_fee_inr: svc.govt_fee_inr, max_agent_fee_inr: svc.max_agent_fee_inr });
      saveDb(db);
      return { service: svc };
    }

    if (path === '/admin/agents' && method === 'GET') {
      const agents = db.users
        .filter((u) => u.role === 'agent')
        .map((u) => {
          const ap = db.agent_profiles.find((p) => p.user_id === u.id) || {};
          return {
            user_id: u.id, name: u.name, email: u.email, phone: u.phone, user_district: u.district, created_at: u.created_at,
            profile_id: ap.id, license_id: ap.license_id, district: ap.district, service_areas: ap.service_areas,
            kyc_status: ap.kyc_status || 'pending', kyc_notes: ap.kyc_notes || '', bio: ap.bio || '',
            avg_rating: ap.avg_rating || 0, completed_count: ap.completed_count || 0, verified_at: ap.verified_at,
          };
        });
      return { agents };
    }

    const kycMatch = path.match(/^\/admin\/agents\/(\d+)\/kyc$/);
    if (kycMatch && method === 'PATCH') {
      const ap = db.agent_profiles.find((p) => p.user_id === Number(kycMatch[1]));
      if (!ap) throw err(404, 'Agent profile not found');
      ap.kyc_status = body.kyc_status;
      ap.kyc_notes = String(body.kyc_notes || '');
      ap.verified_by = user.id;
      if (ap.kyc_status === 'verified') ap.verified_at = new Date().toISOString();
      audit(db, user, `AGENT_KYC_${ap.kyc_status.toUpperCase()}`, 'agent_profile', ap.id, { notes: ap.kyc_notes });
      saveDb(db);
      return { ok: true, kyc_status: ap.kyc_status };
    }

    const reassignMatch = path.match(/^\/admin\/requests\/(\d+)\/reassign$/);
    if (reassignMatch && method === 'POST') {
      const r = db.requests.find((x) => x.id === Number(reassignMatch[1]));
      const agent = db.users.find((u) => u.id === Number(body.agent_id));
      if (!r || !agent) throw err(404, 'Request or agent not found');
      r.agent_id = agent.id;
      if (r.stage === 'submitted') r.stage = 'assigned';
      r.assigned_at = new Date().toISOString();
      r.updated_at = r.assigned_at;
      db.escrow_transactions.forEach((e) => {
        if (e.request_id === r.id && ['initiated', 'held'].includes(e.status)) e.payee_id = agent.id;
      });
      audit(db, user, 'REQUEST_FORCE_REASSIGNED', 'request', r.ref_id, { new_agent_name: agent.name, reason: body.reason });
      saveDb(db);
      return { ok: true, ref_id: r.ref_id, agent_name: agent.name };
    }

    if (path === '/admin/disputes' && method === 'GET') {
      const disputes = db.disputes.map((d) => {
        const r = db.requests.find((x) => x.id === d.request_id);
        const s = r ? db.services.find((x) => x.id === r.service_id) : null;
        const c = db.users.find((u) => u.id === d.opened_by);
        const a = r?.agent_id ? db.users.find((u) => u.id === r.agent_id) : null;
        const esc = r ? db.escrow_transactions.filter((e) => e.request_id === r.id).sort((x, y) => y.id - x.id)[0] : null;
        return {
          ...d,
          ref_id: r?.ref_id || '', stage: r?.stage || '', govt_fee_inr: r?.govt_fee_inr || 0,
          agent_fee_inr: r?.agent_fee_inr || 0, total_fee_inr: r?.total_fee_inr || 0,
          district: r?.district || '', service_name: s?.name || '', citizen_name: c?.name || '',
          agent_name: a?.name || '', escrow_status: esc?.status || 'held',
        };
      });
      return { disputes };
    }

    const resolveMatch = path.match(/^\/admin\/disputes\/(\d+)\/resolve$/);
    if (resolveMatch && method === 'POST') {
      const d = db.disputes.find((x) => x.id === Number(resolveMatch[1]));
      if (!d) throw err(404, 'Dispute not found');
      const r = db.requests.find((x) => x.id === d.request_id);
      d.status = body.status;
      d.resolution_note = String(body.resolution_note || '');
      d.resolved_by = user.id;
      d.resolved_at = new Date().toISOString();
      if (d.status === 'resolved_refund') {
        d.refund_amount_inr = Math.min(Number(body.refund_amount_inr ?? r.total_fee_inr), r.total_fee_inr);
        db.escrow_transactions.forEach((e) => {
          if (e.request_id === r.id) {
            e.status = 'refunded';
            e.notes = `Simulated refund of ₹${d.refund_amount_inr}: ${d.resolution_note}`;
          }
        });
      } else if (d.status === 'resolved_release') {
        db.escrow_transactions.forEach((e) => {
          if (e.request_id === r.id) {
            e.status = 'released';
            e.notes = `Simulated escrow released: ${d.resolution_note}`;
          }
        });
      }
      audit(db, user, `DISPUTE_${d.status.toUpperCase()}`, 'dispute', d.id, { ref_id: r?.ref_id, refund_amount_inr: d.refund_amount_inr });
      saveDb(db);
      return { ok: true, status: d.status, refund_amount_inr: d.refund_amount_inr };
    }

    if (path === '/admin/audit-logs' && method === 'GET') {
      const action = query.get('action') || 'all';
      const role = query.get('role') || 'all';
      const q = (query.get('q') || '').trim().toLowerCase();
      const logs = db.audit_logs
        .filter((l) => action === 'all' || l.action === action)
        .filter((l) => role === 'all' || l.actor_role === role)
        .filter((l) => !q || `${l.actor_name} ${l.action} ${l.entity_id} ${l.details_json}`.toLowerCase().includes(q));
      return { logs };
    }

    if (path === '/admin/export/xlsx' && method === 'GET') {
      // Static demo mode produces a clean multi-section CSV/SpreadsheetML workbook download
      const rows = [
        ['GovBridge Demo Export (Static Mode)'],
        ['Generated At', new Date().toISOString()],
        [],
        ['Ref ID', 'Service', 'District', 'Stage', 'Govt Fee (INR)', 'Agent Fee (INR)', 'Total (INR)', 'Govt Ack', 'Cert No'],
        ...db.requests.map((r) => {
          const svc = db.services.find((s) => s.id === r.service_id);
          return [r.ref_id, svc?.name || '', r.district, r.stage, r.govt_fee_inr, r.agent_fee_inr, r.total_fee_inr, r.govt_ack_number || '', r.certificate_number || ''];
        }),
      ];
      const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      audit(db, user, 'XLSX_EXPORT_GENERATED', 'report', 'demo-export');
      saveDb(db);
      return { demoExportCsv: csv, filename: `govbridge-demo-report-${new Date().toISOString().slice(0, 10)}.csv` };
    }
  }

  throw err(404, `Demo API route not implemented: ${method} ${path}`);
}
