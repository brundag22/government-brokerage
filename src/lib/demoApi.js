import { buildDemoSeed } from './demoSeed.js';
import { generateQrSvg } from './qr.js';

const STORAGE_KEY = 'govbridge_demo_db_v1';

const STAGE_TRANSITIONS = {
  submitted: ['assigned'],
  assigned: ['doc_review', 'action_required'],
  doc_review: ['action_required', 'govt_processing'],
  action_required: ['doc_review'],
  govt_processing: ['govt_processing', 'issued'],
  issued: ['completed'],
  completed: [],
};

const canTransitionStage = (from, to) => Boolean(STAGE_TRANSITIONS[from]?.includes(to));
const isUploadLocked = (stage) => stage === 'issued' || stage === 'completed';
const isReviewAllowed = (stage) => ['assigned', 'doc_review', 'action_required'].includes(stage);
const isFinalizedEscrow = (status) => ['released', 'refunded', 'partially_refunded'].includes(status);

const ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

async function validateDemoFileSignature(file) {
  if (!file) return { valid: false, error: 'Please attach a valid PDF or image file (max 5 MB).' };
  if (file.size > 5 * 1024 * 1024) return { valid: false, error: 'File exceeds the 5 MB upload limit.' };
  const mime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
  if (!ALLOWED_MIMES.has(mime)) {
    return { valid: false, error: 'Only PDF, JPEG, PNG, and WebP files up to 5 MB are allowed.' };
  }
  if (typeof file.arrayBuffer === 'function') {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isPdf = bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    const isWebp = bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    const match =
      (mime === 'application/pdf' && isPdf) ||
      (mime === 'image/jpeg' && isJpeg) ||
      (mime === 'image/png' && isPng) ||
      (mime === 'image/webp' && isWebp);
    if (!match) {
      return { valid: false, error: 'File content does not match a valid PDF, JPEG, PNG, or WebP signature.' };
    }
  }
  return { valid: true, detectedMime: mime };
}

function normalizeDb(db) {
  if (!Array.isArray(db.notifications)) db.notifications = [];
  if (Array.isArray(db.service_checklist_items)) {
    db.service_checklist_items.forEach((c) => {
      if (c.is_active === undefined) c.is_active = 1;
    });
  }
  if (Array.isArray(db.escrow_transactions)) {
    db.escrow_transactions.forEach((e) => {
      if (e.refund_amount_inr === undefined) {
        e.refund_amount_inr = e.status === 'refunded' ? Number(e.amount_inr || 0) : 0;
      }
    });
  }
  return db;
}

function loadDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeDb(JSON.parse(raw));
  } catch {
    // ignore corrupt storage
  }
  const seed = normalizeDb(buildDemoSeed());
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
  const seed = normalizeDb(buildDemoSeed());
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

function notify(db, { userId, requestId = null, type, title, message = '' }) {
  if (!userId || !title) return;
  db.notifications.unshift({
    id: nextId(db.notifications),
    user_id: userId,
    request_id: requestId,
    type,
    title,
    message,
    is_read: 0,
    created_at: new Date().toISOString(),
  });
}

function notifyAdmins(db, { requestId = null, type, title, message = '' }) {
  db.users
    .filter((u) => u.role === 'admin' && u.is_active)
    .forEach((a) => notify(db, { userId: a.id, requestId, type, title, message }));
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
    .map((d) => {
      const ci = db.service_checklist_items.find((x) => x.id === d.checklist_item_id);
      return {
        ...d,
        checklist_label: ci?.label || d.doc_type,
        checklist_is_required: ci?.is_required ?? 0,
        checklist_is_active: ci?.is_active ?? 1,
        uploaded_by_name: db.users.find((u) => u.id === d.uploaded_by)?.name || '',
        reviewed_by_name: db.users.find((u) => u.id === d.reviewed_by)?.name || '',
      };
    });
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
    .filter((c) => c.service_id === r.service_id && c.is_active !== 0)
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
    refund_amount_inr: escrow_transactions.reduce((sum, e) => sum + Number(e.refund_amount_inr || 0), 0),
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
    if (!file || typeof FileReader === 'undefined') return resolve('');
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

function requireVerifiedAgentDemo(user) {
  if (user.role !== 'agent' || user.agent_profile?.kyc_status !== 'verified') {
    throw err(403, 'Admin KYC verification is required before accessing the marketplace or processing requests.');
  }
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
    const name = String(body?.name || '').trim();
    const password = String(body?.password || '');
    if (name.length < 2) throw err(400, 'Name must be at least 2 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err(400, 'Please provide a valid email address.');
    if (password.length < 6) throw err(400, 'Password must be at least 6 characters.');
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      throw err(409, 'An account with this email already exists.');
    }
    const id = nextId(db.users);
    const role = body?.role === 'agent' ? 'agent' : 'citizen';
    const u = {
      id,
      name,
      email,
      password,
      role,
      phone: String(body?.phone || '').trim(),
      district: String(body?.district || 'Bengaluru Urban').trim(),
      is_active: 1,
      created_at: new Date().toISOString(),
    };
    db.users.push(u);
    if (role === 'agent') {
      const licenseId = String(body?.license_id || `KA-FAC-${id}`).trim();
      db.agent_profiles.push({
        id: nextId(db.agent_profiles),
        user_id: id,
        license_id: licenseId,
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
      notifyAdmins(db, {
        type: 'kyc_submitted',
        title: `New agent KYC pending: ${name}`,
        message: `License ${licenseId} (${u.district})`,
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
          checklist: db.service_checklist_items
            .filter((c) => c.service_id === s.id && c.is_active !== 0)
            .sort((a, b) => a.sort_order - b.sort_order),
          max_total_fee_inr: s.govt_fee_inr + s.max_agent_fee_inr,
        };
      })
      .filter((s) => catSlug === 'all' || s.category_slug === catSlug)
      .filter((s) => !q || `${s.name} ${s.department} ${s.code} ${s.description}`.toLowerCase().includes(q));
    return { services };
  }

  const svcDetailMatch = path.match(/^\/catalog\/services\/(.+)$/);
  if (svcDetailMatch && method === 'GET') {
    const key = decodeURIComponent(svcDetailMatch[1]).trim();
    const s = /^\d+$/.test(key)
      ? db.services.find((x) => x.id === Number(key))
      : db.services.find((x) => x.code.toUpperCase() === key.toUpperCase());
    if (!s) throw err(404, 'Service not found');
    const cat = db.service_categories.find((c) => c.id === s.category_id);
    return {
      service: {
        ...s,
        category_name: cat?.name || '',
        category_slug: cat?.slug || '',
        checklist: db.service_checklist_items
          .filter((c) => c.service_id === s.id && c.is_active !== 0)
          .sort((a, b) => a.sort_order - b.sort_order),
        max_total_fee_inr: s.govt_fee_inr + s.max_agent_fee_inr,
        form_schema: Array.isArray(s.form_schema) ? s.form_schema : [],
        is_verified_data: Boolean(s.is_verified_data),
      },
    };
  }

  if (path === '/payments/config' && method === 'GET') {
    return {
      mode: 'test',
      label: 'Test Money (not real escrow)',
      enabled: true,
      provider: 'demo_test_simulator',
      key_id: '',
    };
  }

  // Protected routes below
  if (!user) throw err(401, 'Authentication required');

  // Messages on a request (strict RBAC)
  const msgMatch = path.match(/^\/requests\/(\d+)\/messages$/);
  if (msgMatch && (method === 'GET' || method === 'POST')) {
    if (!Array.isArray(db.request_messages)) db.request_messages = [];
    const r = db.requests.find((x) => x.id === Number(msgMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    const allowed =
      user.role === 'admin' ||
      (user.role === 'citizen' && r.citizen_id === user.id) ||
      (user.role === 'agent' && r.agent_id === user.id);
    if (!allowed) throw err(403, 'Forbidden: cannot access messages for this request.');

    if (method === 'GET') {
      const messages = db.request_messages
        .filter((m) => m.request_id === r.id)
        .map((m) => ({ ...m, sender_name: db.users.find((u) => u.id === m.sender_id)?.name || m.sender_role }));
      return { messages };
    }

    const text = String(body?.body || '').trim();
    if (text.length < 1 || text.length > 2000) throw err(400, 'Message must be between 1 and 2000 characters.');
    const msg = {
      id: nextId(db.request_messages),
      request_id: r.id,
      sender_id: user.id,
      sender_role: user.role,
      body: text,
      created_at: new Date().toISOString(),
    };
    db.request_messages.push(msg);
    if (user.role === 'citizen' && r.agent_id) {
      notify(db, { userId: r.agent_id, requestId: r.id, type: 'message', title: `New message on ${r.ref_id}`, message: text.slice(0, 120) });
    } else if (user.role !== 'citizen') {
      notify(db, { userId: r.citizen_id, requestId: r.id, type: 'message', title: `New message on ${r.ref_id}`, message: text.slice(0, 120) });
    }
    audit(db, user, 'REQUEST_MESSAGE_SENT', 'request', r.ref_id, { message_id: msg.id });
    saveDb(db);
    return { message: { ...msg, sender_name: user.name } };
  }

  // Notifications & SLA overdue alerts
  if (path === '/notifications' && method === 'GET') {
    const notifications = db.notifications
      .filter((n) => n.user_id === user.id)
      .slice(0, 40)
      .map((n) => ({
        ...n,
        ref_id: n.request_id ? (db.requests.find((r) => r.id === n.request_id)?.ref_id || '') : '',
      }));
    const unread_count = db.notifications.filter((n) => n.user_id === user.id && !n.is_read).length;

    const nowMs = Date.now();
    let overdueList = db.requests.filter(
      (r) => !['issued', 'completed'].includes(r.stage) && new Date(r.sla_due_at).getTime() < nowMs
    );
    if (user.role === 'citizen') overdueList = overdueList.filter((r) => r.citizen_id === user.id);
    if (user.role === 'agent') overdueList = overdueList.filter((r) => r.agent_id === user.id);
    const overdue_alerts = overdueList
      .sort((a, b) => new Date(a.sla_due_at) - new Date(b.sla_due_at))
      .slice(0, 25)
      .map((r) => ({
        id: r.id,
        ref_id: r.ref_id,
        stage: r.stage,
        sla_due_at: r.sla_due_at,
        district: r.district,
        service_name: db.services.find((s) => s.id === r.service_id)?.name || '',
      }));

    return { notifications, unread_count, overdue_alerts };
  }

  const notifReadMatch = path.match(/^\/notifications\/(\d+)\/read$/);
  if (notifReadMatch && method === 'PATCH') {
    const n = db.notifications.find((x) => x.id === Number(notifReadMatch[1]) && x.user_id === user.id);
    if (!n) throw err(404, 'Notification not found');
    n.is_read = 1;
    saveDb(db);
    return { ok: true };
  }

  if (path === '/notifications/read-all' && method === 'POST') {
    db.notifications.forEach((n) => {
      if (n.user_id === user.id) n.is_read = 1;
    });
    saveDb(db);
    return { ok: true };
  }

  // Requests list (with search, stage filter, overdue filter, and pagination)
  if (path === '/requests' && method === 'GET') {
    const stage = query.get('stage') || 'all';
    const q = (query.get('q') || '').trim().toLowerCase();
    const overdueOnly = query.get('overdue') === 'true' || query.get('overdue') === '1';
    const hasPaging = query.has('page') || query.has('limit');
    const page = Math.max(1, parseInt(query.get('page') || '1', 10) || 1);
    const limit = hasPaging ? Math.min(100, Math.max(1, parseInt(query.get('limit') || '20', 10) || 20)) : 1000;

    let list = db.requests.slice();
    if (user.role === 'citizen') list = list.filter((r) => r.citizen_id === user.id);
    if (user.role === 'agent') list = list.filter((r) => r.agent_id === user.id);
    if (stage !== 'all') list = list.filter((r) => r.stage === stage);
    if (overdueOnly) {
      const nowMs = Date.now();
      list = list.filter((r) => !['issued', 'completed'].includes(r.stage) && new Date(r.sla_due_at).getTime() < nowMs);
    }
    if (q) {
      list = list.filter((r) => {
        const svc = db.services.find((s) => s.id === r.service_id);
        return `${r.ref_id} ${svc?.name || ''} ${r.district} ${r.applicant_name} ${r.govt_ack_number || ''}`.toLowerCase().includes(q);
      });
    }
    list.sort((a, b) => b.id - a.id);

    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const sliced = list.slice((page - 1) * limit, page * limit);
    return {
      requests: sliced.map((r) => hydrateRequest(db, r)),
      pagination: { page, limit, total, totalPages },
    };
  }

  // Citizen escrow ledger
  if (path === '/requests/ledger/mine' && method === 'GET') {
    if (user.role !== 'citizen') throw err(403, 'Forbidden: citizen access required.');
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
    const svc = db.services.find((s) => s.id === Number(body?.service_id) && s.is_active);
    if (!svc) throw err(404, 'Selected service is not available.');
    const applicantName = String(body?.applicant_name || user.name).trim();
    const applicantPhone = String(body?.applicant_phone || user.phone || '').trim();
    if (applicantName.length < 2) throw err(400, 'Applicant name is required.');
    if (!/^[0-9+\-\s]{7,15}$/.test(applicantPhone)) throw err(400, 'Please enter a valid phone number.');

    const id = nextId(db.requests);
    const refId = `GB-KA-${new Date().getFullYear()}-${String(id).padStart(4, '0')}`;
    const govtFee = Number(svc.govt_fee_inr);
    const reqAgent = body?.agent_fee_inr !== undefined ? Number(body.agent_fee_inr) : Number(svc.max_agent_fee_inr);
    const agentFee = Number.isFinite(reqAgent) && reqAgent >= 0
      ? Math.min(Math.round(reqAgent), Number(svc.max_agent_fee_inr))
      : Number(svc.max_agent_fee_inr);
    const totalFee = govtFee + agentFee;
    const now = new Date().toISOString();
    const row = {
      id,
      ref_id: refId,
      citizen_id: user.id,
      agent_id: null,
      service_id: svc.id,
      stage: 'submitted',
      applicant_name: applicantName,
      applicant_phone: applicantPhone,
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
      refund_amount_inr: 0,
      status: 'held',
      reference_code: `ESC-DEMO-${id}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      notes: 'Simulated escrow initiated and held pending certificate issuance.',
      created_at: now,
      updated_at: now,
    });
    audit(db, user, 'REQUEST_SUBMITTED', 'request', refId, { govt_fee_inr: govtFee, agent_fee_inr: agentFee });
    notify(db, { userId: user.id, requestId: id, type: 'stage_change', title: `Request ${refId} submitted`, message: `${svc.name} created with ₹${totalFee} held in simulated escrow.` });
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
    if (user.role === 'agent' && r.agent_id !== user.id) throw err(403, 'Forbidden');
    if (isUploadLocked(r.stage)) {
      throw err(409, `Document uploads are locked once a request is ${r.stage}.`);
    }

    const file = isFormData ? body.get('file') : null;
    const sig = await validateDemoFileSignature(file);
    if (!sig.valid) throw err(400, sig.error);

    const docType = isFormData ? String(body.get('doc_type') || 'supporting_doc').trim() : String(body?.doc_type || 'supporting_doc').trim();
    const rawChecklistItemId = isFormData && body.get('checklist_item_id') ? Number(body.get('checklist_item_id')) : null;
    const latest = db.request_documents.find((d) => d.request_id === r.id && d.doc_type === docType && d.is_latest);
    if (latest && latest.status === 'approved') {
      throw err(409, 'This document is already approved and locked. Only flagged documents can be re-uploaded.');
    }

    const resolvedChecklistId = rawChecklistItemId ?? latest?.checklist_item_id ?? (
      db.service_checklist_items.find((c) => c.service_id === r.service_id && c.doc_type === docType && c.is_active !== 0)?.id ?? null
    );

    const nextVersion = latest ? latest.version + 1 : 1;
    if (latest) latest.is_latest = 0;

    const dataUrl = await fileToDataUrl(file);
    const id = nextId(db.request_documents);
    db.request_documents.push({
      id,
      request_id: r.id,
      checklist_item_id: resolvedChecklistId,
      doc_type: docType,
      version: nextVersion,
      is_latest: 1,
      original_name: file.name || `${docType}_v${nextVersion}.pdf`,
      stored_name: `demo-doc-${id}`,
      mime_type: sig.detectedMime || file.type,
      size_bytes: file.size || 0,
      status: 'pending',
      reviewer_note: '',
      reviewed_by: null,
      reviewed_at: null,
      uploaded_by: user.id,
      uploaded_at: new Date().toISOString(),
      data_url: dataUrl,
    });

    if (nextVersion > 1 && r.stage === 'action_required') {
      const stillFlagged = db.request_documents.some((d) => d.request_id === r.id && d.is_latest && d.status === 'flagged');
      if (!stillFlagged && canTransitionStage(r.stage, 'doc_review')) {
        r.stage = 'doc_review';
        if (r.agent_id) {
          notify(db, { userId: r.agent_id, requestId: r.id, type: 'stage_change', title: `${r.ref_id}: v${nextVersion} re-uploaded`, message: 'All flagged documents updated. Ready for review.' });
        }
      }
      r.updated_at = new Date().toISOString();
    }
    audit(db, user, nextVersion > 1 ? 'DOCUMENT_REUPLOADED' : 'DOCUMENT_UPLOADED', 'request_document', id, { ref_id: r.ref_id, doc_type: docType, version: nextVersion });
    saveDb(db);
    return { request: hydrateRequest(db, r), uploaded_version: nextVersion };
  }

  // Claim request
  const claimMatch = path.match(/^\/requests\/(\d+)\/claim$/);
  if (claimMatch && method === 'POST') {
    requireVerifiedAgentDemo(user);
    const r = db.requests.find((x) => x.id === Number(claimMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (r.agent_id !== null || !canTransitionStage(r.stage, 'assigned')) throw err(409, 'Request already claimed.');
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
    notify(db, { userId: r.citizen_id, requestId: r.id, type: 'stage_change', title: `${r.ref_id} assigned to agent`, message: `${user.name} claimed your request.` });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Start doc review
  const startReviewMatch = path.match(/^\/requests\/(\d+)\/start-review$/);
  if (startReviewMatch && method === 'POST') {
    requireVerifiedAgentDemo(user);
    const r = db.requests.find((x) => x.id === Number(startReviewMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (r.agent_id !== user.id) throw err(403, 'Forbidden: not assigned to you.');
    if (!canTransitionStage(r.stage, 'doc_review') || r.stage !== 'assigned') {
      throw err(409, `Cannot start review from stage "${r.stage}".`);
    }
    r.stage = 'doc_review';
    r.updated_at = new Date().toISOString();
    audit(db, user, 'STAGE_DOC_REVIEW', 'request', r.ref_id);
    notify(db, { userId: r.citizen_id, requestId: r.id, type: 'stage_change', title: `${r.ref_id} entered document review`, message: 'Your facilitator is inspecting the uploaded documents.' });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Review document (approve / flag)
  const reviewMatch = path.match(/^\/requests\/(\d+)\/documents\/(\d+)\/review$/);
  if (reviewMatch && method === 'PATCH') {
    requireVerifiedAgentDemo(user);
    const r = db.requests.find((x) => x.id === Number(reviewMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (r.agent_id !== user.id) throw err(403, 'Forbidden: not assigned to you.');
    if (!isReviewAllowed(r.stage)) {
      throw err(409, `Document reviews are locked while request is in stage "${r.stage}".`);
    }
    const d = db.request_documents.find((x) => x.id === Number(reviewMatch[2]) && x.request_id === r.id);
    if (!d) throw err(404, 'Document not found.');
    if (!d.is_latest) throw err(409, 'Only the latest version of a document can be reviewed.');
    const decision = body?.status;
    const note = String(body?.note || '').trim();
    if (!['approved', 'flagged'].includes(decision)) throw err(400, 'Status must be "approved" or "flagged".');
    if (decision === 'flagged' && !note) throw err(400, 'Please provide a clear reason when flagging a document.');

    d.status = decision;
    d.reviewer_note = note;
    d.reviewed_by = user.id;
    d.reviewed_at = new Date().toISOString();
    if (decision === 'flagged') {
      r.stage = 'action_required';
      notify(db, { userId: r.citizen_id, requestId: r.id, type: 'doc_flagged', title: `Action required on ${r.ref_id}`, message: `Document "${d.doc_type}" (v${d.version}) was flagged: ${note}` });
    } else if (r.stage === 'assigned' && canTransitionStage(r.stage, 'doc_review')) {
      r.stage = 'doc_review';
      notify(db, { userId: r.citizen_id, requestId: r.id, type: 'stage_change', title: `${r.ref_id} in document review`, message: `Document "${d.doc_type}" (v${d.version}) approved.` });
    }
    r.updated_at = new Date().toISOString();
    audit(db, user, decision === 'approved' ? 'DOCUMENT_APPROVED' : 'DOCUMENT_FLAGGED', 'request_document', d.id, { ref_id: r.ref_id, doc_type: d.doc_type, note });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Govt Ack
  const ackMatch = path.match(/^\/requests\/(\d+)\/govt-ack$/);
  if (ackMatch && method === 'POST') {
    requireVerifiedAgentDemo(user);
    const r = db.requests.find((x) => x.id === Number(ackMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (r.agent_id !== user.id) throw err(403, 'Forbidden: not assigned to you.');
    if (!canTransitionStage(r.stage, 'govt_processing')) {
      throw err(409, `Cannot submit government acknowledgement from stage "${r.stage}". Complete document review first.`);
    }
    const ackNumber = String(body?.govt_ack_number || '').trim().toUpperCase();
    if (ackNumber.length < 4) throw err(400, 'Please enter a valid government acknowledgement number.');

    const unapproved = db.request_documents.filter((d) => d.request_id === r.id && d.is_latest && d.status !== 'approved');
    if (unapproved.length > 0) {
      throw err(409, `All uploaded documents must be approved before government submission. Unapproved: ${unapproved.map((d) => `${d.doc_type} (${d.status})`).join(', ')}.`);
    }
    const requiredItems = db.service_checklist_items.filter((c) => c.service_id === r.service_id && c.is_required && c.is_active !== 0);
    const approvedDocs = db.request_documents.filter((d) => d.request_id === r.id && d.is_latest && d.status === 'approved');
    const missing = requiredItems.filter((item) => !approvedDocs.some((d) => d.checklist_item_id === item.id || d.doc_type === item.doc_type));
    if (missing.length > 0) {
      throw err(409, `Missing approved mandatory document(s): ${missing.map((m) => m.label).join(', ')}.`);
    }

    r.govt_ack_number = ackNumber;
    r.govt_ack_date = new Date().toISOString();
    r.stage = 'govt_processing';
    r.updated_at = r.govt_ack_date;
    audit(db, user, 'GOVT_ACK_RECORDED', 'request', r.ref_id, { govt_ack_number: r.govt_ack_number });
    notify(db, { userId: r.citizen_id, requestId: r.id, type: 'stage_change', title: `${r.ref_id} submitted to government portal`, message: `Acknowledgement No.: ${ackNumber}.` });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Issue certificate (ONLY from govt_processing, MUST include certificate file)
  const issueMatch = path.match(/^\/requests\/(\d+)\/issue$/);
  if (issueMatch && method === 'POST') {
    requireVerifiedAgentDemo(user);
    const r = db.requests.find((x) => x.id === Number(issueMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (r.agent_id !== user.id) throw err(403, 'Forbidden: not assigned to you.');
    if (!canTransitionStage(r.stage, 'issued')) {
      throw err(409, `Certificate can only be issued from stage "govt_processing" (current: "${r.stage}").`);
    }
    const certNum = (isFormData ? String(body.get('certificate_number') || '') : String(body?.certificate_number || '')).trim().toUpperCase();
    if (certNum.length < 4) throw err(400, 'Please provide the issued certificate number.');
    const file = isFormData ? body.get('certificate') : null;
    if (!file) throw err(400, 'A certificate PDF or image file is required to issue a request.');
    const sig = await validateDemoFileSignature(file);
    if (!sig.valid) throw err(400, sig.error);

    r.certificate_data_url = await fileToDataUrl(file);
    r.certificate_file_name = file.name;
    r.certificate_file_mime = sig.detectedMime || file.type;
    r.certificate_file_path = `demo-cert-${r.id}`;
    r.certificate_number = certNum;
    r.stage = 'issued';
    r.issued_at = new Date().toISOString();
    r.updated_at = r.issued_at;
    audit(db, user, 'CERTIFICATE_ISSUED', 'request', r.ref_id, { certificate_number: r.certificate_number, has_file: true });
    notify(db, { userId: r.citizen_id, requestId: r.id, type: 'stage_change', title: `Certificate issued for ${r.ref_id}`, message: `Certificate ${certNum} is ready.` });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Complete & release escrow
  const completeMatch = path.match(/^\/requests\/(\d+)\/complete$/);
  if (completeMatch && method === 'POST') {
    if (!['citizen', 'admin'].includes(user.role)) throw err(403, 'Forbidden');
    const r = db.requests.find((x) => x.id === Number(completeMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (user.role === 'citizen' && r.citizen_id !== user.id) throw err(403, 'Forbidden: only the requesting citizen can confirm completion.');
    if (!canTransitionStage(r.stage, 'completed')) throw err(409, `Only issued requests can be marked completed (current: "${r.stage}").`);
    if (db.disputes.some((dp) => dp.request_id === r.id && ['open', 'under_review'].includes(dp.status))) {
      throw err(409, 'Cannot complete request or release escrow while a dispute is open.');
    }

    const alreadyRefunded = db.escrow_transactions.some((e) => e.request_id === r.id && ['refunded', 'partially_refunded'].includes(e.status));
    r.stage = 'completed';
    r.completed_at = new Date().toISOString();
    r.updated_at = r.completed_at;
    let releasedCount = 0;
    if (!alreadyRefunded) {
      db.escrow_transactions.forEach((e) => {
        if (e.request_id === r.id && ['initiated', 'held'].includes(e.status)) {
          e.status = 'released';
          e.notes = 'Simulated escrow released upon citizen confirmation.';
          e.updated_at = r.completed_at;
          releasedCount++;
        }
      });
    }
    const prof = db.agent_profiles.find((p) => p.user_id === r.agent_id);
    if (prof) prof.completed_count += 1;
    if (r.agent_id) {
      notify(db, { userId: r.agent_id, requestId: r.id, type: 'stage_change', title: `${r.ref_id} completed`, message: releasedCount > 0 ? `Simulated escrow of ₹${r.agent_fee_inr} released.` : 'Citizen confirmed receipt.' });
    }
    audit(db, user, 'REQUEST_COMPLETED_ESCROW_RELEASED', 'request', r.ref_id, { released_agent_fee: releasedCount > 0 ? r.agent_fee_inr : 0 });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Rating
  const ratingMatch = path.match(/^\/requests\/(\d+)\/rating$/);
  if (ratingMatch && method === 'POST') {
    if (user.role !== 'citizen') throw err(403, 'Forbidden');
    const r = db.requests.find((x) => x.id === Number(ratingMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (r.citizen_id !== user.id) throw err(403, 'Forbidden');
    if (!['issued', 'completed'].includes(r.stage)) throw err(409, 'Ratings are allowed only after certificate issuance.');
    if (!r.agent_id) throw err(409, 'No agent assigned to rate.');
    const score = Number(body?.score);
    if (!Number.isInteger(score) || score < 1 || score > 5) throw err(400, 'Score must be an integer between 1 and 5.');
    if (db.ratings.some((rt) => rt.request_id === r.id)) throw err(409, 'You have already rated this request.');
    db.ratings.push({
      id: nextId(db.ratings),
      request_id: r.id,
      citizen_id: user.id,
      agent_id: r.agent_id,
      score,
      comment: String(body?.comment || '').trim().slice(0, 500),
      created_at: new Date().toISOString(),
    });
    const agentRatings = db.ratings.filter((rt) => rt.agent_id === r.agent_id);
    const prof = db.agent_profiles.find((p) => p.user_id === r.agent_id);
    if (prof) {
      prof.avg_rating = Number((agentRatings.reduce((s, x) => s + x.score, 0) / agentRatings.length).toFixed(2));
    }
    audit(db, user, 'AGENT_RATED', 'request', r.ref_id, { score });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Dispute
  const disputeMatch = path.match(/^\/requests\/(\d+)\/dispute$/);
  if (disputeMatch && method === 'POST') {
    if (user.role !== 'citizen') throw err(403, 'Forbidden');
    const r = db.requests.find((x) => x.id === Number(disputeMatch[1]));
    if (!r) throw err(404, 'Request not found.');
    if (r.citizen_id !== user.id) throw err(403, 'Forbidden');
    const reason = String(body?.reason || '').trim();
    if (reason.length < 3) throw err(400, 'Please select or enter a dispute reason.');
    if (db.disputes.some((d) => d.request_id === r.id && ['open', 'under_review'].includes(d.status))) {
      throw err(409, 'An active dispute is already open for this request.');
    }
    db.disputes.push({
      id: nextId(db.disputes),
      request_id: r.id,
      opened_by: user.id,
      reason,
      description: String(body?.description || '').trim(),
      status: 'open',
      resolution_note: '',
      refund_amount_inr: 0,
      resolved_by: null,
      created_at: new Date().toISOString(),
      resolved_at: null,
    });
    if (r.agent_id) {
      notify(db, { userId: r.agent_id, requestId: r.id, type: 'dispute', title: `Dispute opened on ${r.ref_id}`, message: reason });
    }
    audit(db, user, 'DISPUTE_OPENED', 'dispute', r.ref_id, { reason });
    saveDb(db);
    return { request: hydrateRequest(db, r) };
  }

  // Agent endpoints
  if (path === '/agent/kyc' && method === 'POST') {
    if (user.role !== 'agent') throw err(403, 'Forbidden');
    const licenseId = String(body?.license_id || '').trim();
    if (licenseId.length < 4) throw err(400, 'Valid license / facilitator ID is required.');
    let prof = db.agent_profiles.find((p) => p.user_id === user.id);
    if (prof) {
      Object.assign(prof, {
        license_id: licenseId,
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
        license_id: licenseId,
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
    requireVerifiedAgentDemo(user);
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
    if (user.role !== 'agent') throw err(403, 'Forbidden');
    const ledger = db.escrow_transactions
      .filter((e) => e.payee_id === user.id)
      .sort((a, b) => b.id - a.id)
      .map((e) => {
        const r = db.requests.find((x) => x.id === e.request_id);
        const s = r ? db.services.find((x) => x.id === r.service_id) : null;
        return { ...e, ref_id: r?.ref_id || '', stage: r?.stage || '', district: r?.district || '', service_name: s?.name || '' };
      });
    const summary = {
      released_inr: ledger.reduce((sum, e) => {
        if (e.status === 'released') return sum + e.agent_fee_inr;
        if (e.status === 'partially_refunded') return sum + Math.max(0, e.agent_fee_inr - (e.refund_amount_inr || 0));
        return sum;
      }, 0),
      held_inr: ledger.filter((e) => ['initiated', 'held'].includes(e.status)).reduce((s, e) => s + e.agent_fee_inr, 0),
      refunded_inr: ledger.reduce((s, e) => s + (e.refund_amount_inr || 0), 0),
      total_jobs: ledger.length,
    };
    const profile = db.agent_profiles.find((p) => p.user_id === user.id) || {};
    return { summary, ledger, profile };
  }

  // Document preview URL in demo mode with RBAC check
  const docFileMatch = path.match(/^\/documents\/(\d+)\/file$/);
  if (docFileMatch && method === 'GET') {
    const d = db.request_documents.find((x) => x.id === Number(docFileMatch[1]));
    if (!d) throw err(404, 'Document not found');
    const r = db.requests.find((x) => x.id === d.request_id);
    if (!r) throw err(404, 'Request not found');
    const allowed =
      user.role === 'admin' ||
      (user.role === 'citizen' && r.citizen_id === user.id) ||
      (user.role === 'agent' && r.agent_id === user.id);
    if (!allowed) throw err(403, 'Forbidden: you do not have permission to view this document.');
    return { dataUrl: d.data_url || '', mime_type: d.mime_type, original_name: d.original_name };
  }

  const certFileMatch = path.match(/^\/documents\/certificate\/(\d+)$/);
  if (certFileMatch && method === 'GET') {
    const r = db.requests.find((x) => x.id === Number(certFileMatch[1]));
    if (!r) throw err(404, 'Certificate not found');
    const allowed =
      user.role === 'admin' ||
      (user.role === 'citizen' && r.citizen_id === user.id) ||
      (user.role === 'agent' && r.agent_id === user.id);
    if (!allowed) throw err(403, 'Forbidden: cannot access this certificate.');
    if (!r.certificate_file_path) throw err(404, 'Certificate has not been issued yet.');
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
        if (!trendMap[day]) trendMap[day] = { day, total_inr: 0, govt_inr: 0, agent_inr: 0, refunded_inr: 0, tx_count: 0 };
        trendMap[day].total_inr += e.amount_inr - (e.refund_amount_inr || 0);
        trendMap[day].govt_inr += e.govt_fee_inr;
        trendMap[day].agent_inr += e.agent_fee_inr;
        trendMap[day].refunded_inr += e.refund_amount_inr || 0;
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
          escrow_volume_inr: db.escrow_transactions
            .filter((e) => ['held', 'released', 'partially_refunded'].includes(e.status))
            .reduce((s, e) => s + (e.amount_inr - (e.refund_amount_inr || 0)), 0),
          released_fees_inr: db.escrow_transactions.reduce((s, e) => {
            if (e.status === 'released') return s + e.agent_fee_inr;
            if (e.status === 'partially_refunded') return s + Math.max(0, e.agent_fee_inr - (e.refund_amount_inr || 0));
            return s;
          }, 0),
          refunded_inr: db.escrow_transactions.reduce((s, e) => s + (e.refund_amount_inr || 0), 0),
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
          checklist: db.service_checklist_items
            .filter((c) => c.service_id === s.id && c.is_active !== 0)
            .sort((a, b) => a.sort_order - b.sort_order),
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
            doc_type: String(item.doc_type || item.label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
            label: item.label,
            description: item.description || '',
            is_required: item.is_required ? 1 : 0,
            sort_order: idx + 1,
            is_active: 1,
          });
        }
      });
      audit(db, user, 'SERVICE_CREATED', 'service', svc.code, { name: svc.name });
      saveDb(db);
      return { service: { ...svc, checklist: db.service_checklist_items.filter((c) => c.service_id === id && c.is_active !== 0) } };
    }

    // Preserve document links when editing checklists (upsert in place, soft-deactivate referenced removed items)
    const patchSvcMatch = path.match(/^\/admin\/services\/(\d+)$/);
    if (patchSvcMatch && method === 'PATCH') {
      const svc = db.services.find((s) => s.id === Number(patchSvcMatch[1]));
      if (!svc) throw err(404, 'Service not found');
      Object.assign(svc, {
        name: body.name ?? svc.name,
        department: body.department ?? svc.department,
        description: body.description ?? svc.description,
        govt_fee_inr: body.govt_fee_inr !== undefined ? Math.max(0, Math.round(Number(body.govt_fee_inr))) : svc.govt_fee_inr,
        max_agent_fee_inr: body.max_agent_fee_inr !== undefined ? Math.max(0, Math.round(Number(body.max_agent_fee_inr))) : svc.max_agent_fee_inr,
        sla_days: body.sla_days !== undefined ? Math.max(1, Math.round(Number(body.sla_days))) : svc.sla_days,
        is_active: body.is_active !== undefined ? (body.is_active ? 1 : 0) : svc.is_active,
        updated_at: new Date().toISOString(),
      });
      if (Array.isArray(body.checklist)) {
        const currentItems = db.service_checklist_items.filter((c) => c.service_id === svc.id);
        const keptIds = new Set();

        body.checklist.forEach((item, idx) => {
          const label = String(item?.label || '').trim();
          if (!label) return;
          const docType = String(item.doc_type || label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
          const matchById = item.id ? currentItems.find((c) => c.id === Number(item.id)) : null;
          const match = matchById || currentItems.find((c) => c.doc_type === docType);

          if (match && !keptIds.has(match.id)) {
            Object.assign(match, {
              doc_type: docType,
              label,
              description: String(item.description || '').trim(),
              is_required: item.is_required ? 1 : 0,
              sort_order: idx + 1,
              is_active: 1,
            });
            keptIds.add(match.id);
          } else {
            const newId = nextId(db.service_checklist_items);
            db.service_checklist_items.push({
              id: newId,
              service_id: svc.id,
              doc_type: docType,
              label,
              description: String(item.description || '').trim(),
              is_required: item.is_required ? 1 : 0,
              sort_order: idx + 1,
              is_active: 1,
            });
            keptIds.add(newId);
          }
        });

        currentItems.forEach((oldItem) => {
          if (keptIds.has(oldItem.id)) return;
          const hasDocs = db.request_documents.some((d) => d.checklist_item_id === oldItem.id);
          if (hasDocs) {
            oldItem.is_active = 0;
          } else {
            db.service_checklist_items = db.service_checklist_items.filter((c) => c.id !== oldItem.id);
          }
        });
      }
      audit(db, user, 'SERVICE_UPDATED', 'service', svc.code, { govt_fee_inr: svc.govt_fee_inr, max_agent_fee_inr: svc.max_agent_fee_inr });
      saveDb(db);
      return { service: { ...svc, checklist: db.service_checklist_items.filter((c) => c.service_id === svc.id && c.is_active !== 0) } };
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
      if (!['verified', 'rejected', 'pending'].includes(body?.kyc_status)) throw err(400, 'Invalid KYC status.');
      ap.kyc_status = body.kyc_status;
      ap.kyc_notes = String(body.kyc_notes || '');
      ap.verified_by = user.id;
      if (ap.kyc_status === 'verified') ap.verified_at = new Date().toISOString();
      audit(db, user, `AGENT_KYC_${ap.kyc_status.toUpperCase()}`, 'agent_profile', ap.id, { notes: ap.kyc_notes });
      notify(db, { userId: ap.user_id, type: 'kyc_update', title: `KYC status updated: ${ap.kyc_status}`, message: ap.kyc_notes });
      saveDb(db);
      return { ok: true, kyc_status: ap.kyc_status };
    }

    const reassignMatch = path.match(/^\/admin\/requests\/(\d+)\/reassign$/);
    if (reassignMatch && method === 'POST') {
      const r = db.requests.find((x) => x.id === Number(reassignMatch[1]));
      if (!r) throw err(404, 'Request not found');
      if (r.stage === 'completed') throw err(409, 'Completed requests cannot be reassigned.');
      const agent = db.users.find((u) => u.id === Number(body?.agent_id) && u.role === 'agent');
      const ap = agent ? db.agent_profiles.find((p) => p.user_id === agent.id) : null;
      if (!agent || ap?.kyc_status !== 'verified') throw err(400, 'Target agent must be KYC-verified.');
      r.agent_id = agent.id;
      if (r.stage === 'submitted') r.stage = 'assigned';
      r.assigned_at = new Date().toISOString();
      r.updated_at = r.assigned_at;
      db.escrow_transactions.forEach((e) => {
        if (e.request_id === r.id && ['initiated', 'held'].includes(e.status)) e.payee_id = agent.id;
      });
      audit(db, user, 'REQUEST_FORCE_REASSIGNED', 'request', r.ref_id, { new_agent_name: agent.name, reason: body?.reason });
      notify(db, { userId: agent.id, requestId: r.id, type: 'stage_change', title: `Assigned ${r.ref_id}`, message: 'Admin reassigned this request to you.' });
      notify(db, { userId: r.citizen_id, requestId: r.id, type: 'stage_change', title: `${r.ref_id} reassigned`, message: `Now handled by ${agent.name}.` });
      saveDb(db);
      return { ok: true, ref_id: r.ref_id, agent_name: agent.name };
    }

    if (path === '/admin/disputes' && method === 'GET') {
      const disputes = db.disputes.map((d) => {
        const r = db.requests.find((x) => x.id === d.request_id);
        const s = r ? db.services.find((x) => x.id === r.service_id) : null;
        const c = db.users.find((u) => u.id === d.opened_by);
        const a = r?.agent_id ? db.users.find((u) => u.id === r.agent_id) : null;
        const escRows = r ? db.escrow_transactions.filter((e) => e.request_id === r.id).sort((x, y) => y.id - x.id) : [];
        return {
          ...d,
          ref_id: r?.ref_id || '', stage: r?.stage || '', govt_fee_inr: r?.govt_fee_inr || 0,
          agent_fee_inr: r?.agent_fee_inr || 0, total_fee_inr: r?.total_fee_inr || 0,
          district: r?.district || '', service_name: s?.name || '', citizen_name: c?.name || '',
          agent_name: a?.name || '',
          escrow_status: escRows[0]?.status || 'held',
          escrow_refund_amount_inr: escRows.reduce((sum, e) => sum + Number(e.refund_amount_inr || 0), 0),
        };
      });
      return { disputes };
    }

    const resolveMatch = path.match(/^\/admin\/disputes\/(\d+)\/resolve$/);
    if (resolveMatch && method === 'POST') {
      const d = db.disputes.find((x) => x.id === Number(resolveMatch[1]));
      if (!d) throw err(404, 'Dispute not found');
      if (!['open', 'under_review'].includes(d.status)) throw err(409, 'This dispute has already been resolved.');
      const decision = body?.status;
      if (!['resolved_refund', 'resolved_release', 'dismissed'].includes(decision)) {
        throw err(400, 'Invalid resolution decision.');
      }

      const r = db.requests.find((x) => x.id === d.request_id);
      const escRows = db.escrow_transactions.filter((e) => e.request_id === r.id);
      if (['resolved_refund', 'resolved_release'].includes(decision) && escRows.some((e) => isFinalizedEscrow(e.status))) {
        throw err(409, 'Payment has already been finalized (released or refunded) and cannot be modified.');
      }

      let refundAmount = 0;
      let escrowStatusAfter = escRows[0]?.status || 'held';
      const note = String(body?.resolution_note || '').trim();

      if (decision === 'resolved_refund') {
        const rawRefund = body?.refund_amount_inr !== undefined ? Number(body.refund_amount_inr) : r.total_fee_inr;
        if (!Number.isFinite(rawRefund) || rawRefund <= 0 || Math.round(rawRefund) > r.total_fee_inr) {
          throw err(400, `Refund amount must be between ₹1 and ₹${r.total_fee_inr}.`);
        }
        refundAmount = Math.round(rawRefund);
        const isPartial = refundAmount < r.total_fee_inr;
        escrowStatusAfter = isPartial ? 'partially_refunded' : 'refunded';
        escRows.forEach((e) => {
          if (['initiated', 'held'].includes(e.status)) {
            e.status = escrowStatusAfter;
            e.refund_amount_inr = refundAmount;
            e.notes = isPartial
              ? `Simulated partial refund of ₹${refundAmount} (net remaining ₹${r.total_fee_inr - refundAmount}): ${note || 'Admin dispute resolution'}`
              : `Simulated full refund of ₹${refundAmount}: ${note || 'Admin dispute resolution'}`;
            e.updated_at = new Date().toISOString();
          }
        });
      } else if (decision === 'resolved_release') {
        escrowStatusAfter = 'released';
        escRows.forEach((e) => {
          if (['initiated', 'held'].includes(e.status)) {
            e.status = 'released';
            e.notes = `Simulated escrow released: ${note}`;
            e.updated_at = new Date().toISOString();
          }
        });
      }

      d.status = decision;
      d.resolution_note = note;
      d.refund_amount_inr = refundAmount;
      d.resolved_by = user.id;
      d.resolved_at = new Date().toISOString();
      audit(db, user, `DISPUTE_${decision.toUpperCase()}`, 'dispute', d.id, { ref_id: r?.ref_id, refund_amount_inr: refundAmount, escrow_status: escrowStatusAfter });
      notify(db, { userId: d.opened_by, requestId: r.id, type: 'dispute_resolved', title: `Dispute resolved for ${r.ref_id}`, message: decision === 'resolved_refund' ? `Refund of ₹${refundAmount} approved.` : `Resolution: ${decision.replace('_', ' ')}.` });
      saveDb(db);
      return { ok: true, status: d.status, refund_amount_inr: refundAmount, escrow_status: escrowStatusAfter };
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
