import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DB_PATH = process.env.DB_PATH || process.env.GOVBRIDGE_DB_PATH
  ? path.resolve(ROOT_DIR, process.env.DB_PATH || process.env.GOVBRIDGE_DB_PATH)
  : path.join(ROOT_DIR, 'data', 'govbridge.sqlite');

const DATA_DIR = path.dirname(DB_PATH);

export const UPLOADS_DIR = process.env.UPLOAD_DIR
  ? path.resolve(ROOT_DIR, process.env.UPLOAD_DIR)
  : path.join(ROOT_DIR, 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

// Enable WAL mode and enforce foreign keys on every connection
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function initDatabase() {
  db.exec(`
    -- 1. users
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('citizen', 'agent', 'admin')),
      phone TEXT DEFAULT '',
      district TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 2. agent_profiles
    CREATE TABLE IF NOT EXISTS agent_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      license_id TEXT NOT NULL,
      district TEXT NOT NULL,
      service_areas TEXT NOT NULL DEFAULT '',
      kyc_status TEXT NOT NULL DEFAULT 'pending' CHECK (kyc_status IN ('pending', 'verified', 'rejected')),
      kyc_notes TEXT DEFAULT '',
      bio TEXT DEFAULT '',
      verified_by INTEGER,
      verified_at TEXT,
      avg_rating REAL NOT NULL DEFAULT 0,
      completed_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
    );

    -- 3. service_categories
    CREATE TABLE IF NOT EXISTS service_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    -- 4. services
    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      department TEXT NOT NULL,
      description TEXT DEFAULT '',
      govt_fee_inr INTEGER NOT NULL CHECK (govt_fee_inr >= 0),
      max_agent_fee_inr INTEGER NOT NULL CHECK (max_agent_fee_inr >= 0),
      sla_days INTEGER NOT NULL DEFAULT 7 CHECK (sla_days > 0),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES service_categories(id) ON DELETE RESTRICT
    );

    -- 5. service_checklist_items
    CREATE TABLE IF NOT EXISTS service_checklist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_id INTEGER NOT NULL,
      doc_type TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT DEFAULT '',
      is_required INTEGER NOT NULL DEFAULT 1,
      accepted_formats TEXT NOT NULL DEFAULT 'pdf,jpg,jpeg,png,webp',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
    );

    -- 6. requests
    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ref_id TEXT NOT NULL UNIQUE,
      citizen_id INTEGER NOT NULL,
      agent_id INTEGER,
      service_id INTEGER NOT NULL,
      stage TEXT NOT NULL DEFAULT 'submitted' CHECK (
        stage IN (
          'submitted',
          'assigned',
          'doc_review',
          'action_required',
          'govt_processing',
          'issued',
          'completed'
        )
      ),
      applicant_name TEXT NOT NULL,
      applicant_phone TEXT NOT NULL,
      district TEXT NOT NULL,
      taluk TEXT DEFAULT '',
      purpose TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      govt_fee_inr INTEGER NOT NULL CHECK (govt_fee_inr >= 0),
      agent_fee_inr INTEGER NOT NULL CHECK (agent_fee_inr >= 0),
      total_fee_inr INTEGER NOT NULL CHECK (total_fee_inr >= 0),
      govt_ack_number TEXT DEFAULT '',
      govt_ack_date TEXT,
      certificate_number TEXT DEFAULT '',
      certificate_file_path TEXT DEFAULT '',
      certificate_file_name TEXT DEFAULT '',
      certificate_file_mime TEXT DEFAULT '',
      sla_due_at TEXT NOT NULL,
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      assigned_at TEXT,
      issued_at TEXT,
      completed_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (citizen_id) REFERENCES users(id) ON DELETE RESTRICT,
      FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE RESTRICT
    );

    -- 7. request_documents
    CREATE TABLE IF NOT EXISTS request_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      checklist_item_id INTEGER,
      doc_type TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      is_latest INTEGER NOT NULL DEFAULT 1,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'flagged')),
      reviewer_note TEXT DEFAULT '',
      reviewed_by INTEGER,
      reviewed_at TEXT,
      uploaded_by INTEGER NOT NULL,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE,
      FOREIGN KEY (checklist_item_id) REFERENCES service_checklist_items(id) ON DELETE SET NULL,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT
    );

    -- 8. escrow_transactions
    CREATE TABLE IF NOT EXISTS escrow_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      payer_id INTEGER NOT NULL,
      payee_id INTEGER,
      amount_inr INTEGER NOT NULL CHECK (amount_inr >= 0),
      govt_fee_inr INTEGER NOT NULL CHECK (govt_fee_inr >= 0),
      agent_fee_inr INTEGER NOT NULL CHECK (agent_fee_inr >= 0),
      refund_amount_inr INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount_inr >= 0),
      status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'held', 'released', 'refunded', 'partially_refunded')),
      reference_code TEXT NOT NULL UNIQUE,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE,
      FOREIGN KEY (payer_id) REFERENCES users(id) ON DELETE RESTRICT,
      FOREIGN KEY (payee_id) REFERENCES users(id) ON DELETE SET NULL
    );

    -- 9. ratings
    CREATE TABLE IF NOT EXISTS ratings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL UNIQUE,
      citizen_id INTEGER NOT NULL,
      agent_id INTEGER NOT NULL,
      score INTEGER NOT NULL CHECK (score >= 1 AND score <= 5),
      comment TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE,
      FOREIGN KEY (citizen_id) REFERENCES users(id) ON DELETE RESTRICT,
      FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE RESTRICT
    );

    -- 10. disputes
    CREATE TABLE IF NOT EXISTS disputes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      opened_by INTEGER NOT NULL,
      reason TEXT NOT NULL,
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved_refund', 'resolved_release', 'dismissed')),
      resolution_note TEXT DEFAULT '',
      refund_amount_inr INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount_inr >= 0),
      resolved_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT,
      FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE,
      FOREIGN KEY (opened_by) REFERENCES users(id) ON DELETE RESTRICT,
      FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL
    );

    -- 11. audit_logs (immutable append-only)
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      actor_name TEXT NOT NULL DEFAULT 'system',
      actor_role TEXT NOT NULL DEFAULT 'system',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details_json TEXT DEFAULT '{}',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
    );

    -- 12. notifications (Phase 2 in-app notifications & SLA alerts)
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      request_id INTEGER,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE
    );

    -- Indexes for performance
    CREATE INDEX IF NOT EXISTS idx_requests_citizen ON requests(citizen_id);
    CREATE INDEX IF NOT EXISTS idx_requests_agent ON requests(agent_id);
    CREATE INDEX IF NOT EXISTS idx_requests_stage ON requests(stage);
    CREATE INDEX IF NOT EXISTS idx_requests_ref_id ON requests(ref_id);
    CREATE INDEX IF NOT EXISTS idx_request_docs_req ON request_documents(request_id);
    CREATE INDEX IF NOT EXISTS idx_escrow_req ON escrow_transactions(request_id);
    CREATE INDEX IF NOT EXISTS idx_disputes_status ON disputes(status);
    CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
  `);

  runMigrations();
}

function runMigrations() {
  // 1. Ensure service_checklist_items has is_active
  const chkCols = db.prepare('PRAGMA table_info(service_checklist_items)').all().map((c) => c.name);
  if (!chkCols.includes('is_active')) {
    db.exec('ALTER TABLE service_checklist_items ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;');
  }

  // 2. Ensure escrow_transactions has refund_amount_inr and partially_refunded CHECK constraint
  const escRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'escrow_transactions'").get();
  const escSql = escRow?.sql || '';
  if (!escSql.includes('partially_refunded') || !escSql.includes('refund_amount_inr')) {
    const hasRefundCol = db.prepare('PRAGMA table_info(escrow_transactions)').all().some((c) => c.name === 'refund_amount_inr');
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec('BEGIN IMMEDIATE;');
      db.exec(`
        CREATE TABLE escrow_transactions_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          request_id INTEGER NOT NULL,
          payer_id INTEGER NOT NULL,
          payee_id INTEGER,
          amount_inr INTEGER NOT NULL CHECK (amount_inr >= 0),
          govt_fee_inr INTEGER NOT NULL CHECK (govt_fee_inr >= 0),
          agent_fee_inr INTEGER NOT NULL CHECK (agent_fee_inr >= 0),
          refund_amount_inr INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount_inr >= 0),
          status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'held', 'released', 'refunded', 'partially_refunded')),
          reference_code TEXT NOT NULL UNIQUE,
          notes TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE,
          FOREIGN KEY (payer_id) REFERENCES users(id) ON DELETE RESTRICT,
          FOREIGN KEY (payee_id) REFERENCES users(id) ON DELETE SET NULL
        );
      `);
      db.exec(`
        INSERT INTO escrow_transactions_new (
          id, request_id, payer_id, payee_id, amount_inr, govt_fee_inr, agent_fee_inr,
          refund_amount_inr, status, reference_code, notes, created_at, updated_at
        )
        SELECT
          id, request_id, payer_id, payee_id, amount_inr, govt_fee_inr, agent_fee_inr,
          ${hasRefundCol ? 'refund_amount_inr' : 'CASE WHEN status = \'refunded\' THEN amount_inr ELSE 0 END'},
          status, reference_code, notes, created_at, updated_at
        FROM escrow_transactions;
      `);
      db.exec('DROP TABLE escrow_transactions;');
      db.exec('ALTER TABLE escrow_transactions_new RENAME TO escrow_transactions;');
      db.exec('CREATE INDEX IF NOT EXISTS idx_escrow_req ON escrow_transactions(request_id);');
      db.exec('COMMIT;');
    } catch (err) {
      try { db.exec('ROLLBACK;'); } catch { /* ignore */ }
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
}

export function withTransaction(fn) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch { /* ignore */ }
    throw err;
  }
}

export function generateRefId() {
  const year = new Date().getFullYear();
  const row = db
    .prepare("SELECT ref_id FROM requests WHERE ref_id LIKE ? ORDER BY id DESC LIMIT 1")
    .get(`GB-KA-${year}-%`);
  let seq = 1;
  if (row?.ref_id) {
    const parts = row.ref_id.split('-');
    const last = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(last)) seq = last + 1;
  }
  return `GB-KA-${year}-${String(seq).padStart(4, '0')}`;
}

export function generateEscrowRef() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `ESC-${ts}-${rand}`;
}

export function sanitizeFilename(name) {
  return path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}
