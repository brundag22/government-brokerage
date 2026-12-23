# GovBridge

**Transparent, fee-capped civic certificate facilitation platform** built with Node.js, Express, built-in SQLite (`node:sqlite` with foreign keys and WAL mode), JWT, bcryptjs, Multer, `node-xlsx`, React 18 + Vite, and Chart.js.

Dual-deployable:
- **Live Backend Mode**: Express + `node:sqlite` starting cleanly with **First-Admin Setup**.
- **Static Demo Mode (`docs/`)**: Self-contained Vite bundle with `Staticfile` (`root: docs`) and a `localStorage` backend emulator pre-loaded with realistic Karnataka sample records for GitHub Pages and Wasmer Edge.

> **Disclaimer:** GovBridge uses **simulated escrow** for demonstration purposes and is an independent open-source civic facilitation platform **not affiliated with or endorsed by any government agency**.

---

## Tech Stack

- **Backend**: Node.js `>=22.5`, Express, `node:sqlite` (`DatabaseSync`, `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`), `jsonwebtoken`, `bcryptjs`, `multer` (private RBAC-gated uploads, PDF/JPEG/PNG/WebP up to 5 MB), `node-xlsx`, `qrcode`
- **Frontend**: React 18, Vite 6, Chart.js 4, `lucide-react`, Vanilla CSS (restrained civic glassmorphism)
- **Design**: Deep slate obsidian dark theme (`#070B14`) with persisted light mode toggle, two-layer frosted glass surfaces (`backdrop-filter: blur(18px)`), civic teal (`#0D9488`) & steel-blue accents, `Inter` + `JetBrains Mono` (`tabular-nums`), skeleton loaders, print-ready SVG QR acknowledgement receipts

---

## Normalized 11-Table SQLite Schema

1. `users` — Citizen, Agent, and Admin accounts
2. `agent_profiles` — Facilitator license, district, KYC status, rating, completed count
3. `service_categories` — Grouped certificate categories
4. `services` — Statutory govt fee, server-enforced max agent fee cap, SLA days
5. `service_checklist_items` — Per-service required/optional document rules
6. `requests` — 7-stage lifecycle (`submitted` → `assigned` → `doc_review` → `action_required` → `govt_processing` → `issued` → `completed`)
7. `request_documents` — Versioned uploads (`v1`, `v2`, ...) with `is_latest` and locked approved files
8. `escrow_transactions` — Simulated escrow ledger (`initiated` → `held` → `released` / `refunded`)
9. `ratings` — Unique 1–5 citizen reviews per completed request
10. `disputes` — Escalated issues resolved by Admin refund desk
11. `audit_logs` — Immutable append-only audit trail

---

## Quick Start (Live Backend Mode)

```bash
npm install
npm run build
npm start
```

Open `http://localhost:5000`. On first launch, GovBridge presents the **First-Admin Setup** screen. Optionally check **Load starter fee-capped service definitions** to populate the catalog (zero mock users or requests are seeded in live mode).

### Development Mode

Run the API and Vite dev server in two terminals:

```bash
npm run dev:server   # Express API on http://localhost:5000
npm run dev          # Vite dev server on http://localhost:5173 (proxied /api)
```

---

## Static Demo Bundle (`docs/` for Wasmer Edge & GitHub Pages)

```bash
npm run build:docs
```

This builds the static demo bundle into `docs/` (with relative `./` base path). The repository root includes `Staticfile`:

```yaml
root: docs
```

Demo accounts (password: `demo`):
- Citizen: `citizen@govbridge.demo`
- Verified Agent: `agent@govbridge.demo`
- Admin: `admin@govbridge.demo`

---

## Where to Host: Main Root (`/`) vs `docs/`

| Hosting Type | Platform Examples | Root Directory | Build Command | Start / Publish Setting |
| --- | --- | --- | --- | --- |
| **Live Full-Stack (Node + SQLite)** | Render, Railway, Fly.io, Heroku, VPS | `/` *(main root)* | `npm run build` | Start: `npm start` *(uses `Procfile`, serves `docs/`)* |
| **Static Demo (Wasmer Edge)** | Wasmer Edge | `/` *(main root)* | `npm run build` | Auto-reads `Staticfile` (`root: docs`) |
| **Static Demo (GitHub Pages)** | GitHub Pages | `main` branch | *(prebuilt)* | Folder: **`/docs`** *(includes `.nojekyll`)* |
| **Static Demo (Other CDNs)** | Netlify, Cloudflare Pages | `/` *(main root)* | `npm run build` | Publish / Output directory: **`docs`** |

---

## Core Role Workflows

- **Citizen**: Transparent fee-capped catalog, 4-step request wizard, 7-stage tracker, single-document `v2` re-upload without losing approved files, simulated escrow ledger, agent ratings, disputes, certificate PDF download, and print-ready SVG QR acknowledgement receipts.
- **Agent**: Admin-gated KYC onboarding, open request marketplace with 409 conflict protection, Kanban / List SLA queue, split-screen document workbench (zoom, rotate, approve/flag per file), government acknowledgement entry, certificate PDF issuance, and earnings view.
- **Admin**: 3 Chart.js analytics dashboards, service/fee/checklist manager, KYC verification queue, force-reassign & dispute refund desk, multi-sheet `.xlsx` exports (live backend) / CSV summary (demo mode), and immutable audit log with JSON inspection.
- **Public**: PII-free Reference ID verification exposing only status metadata, masked references, and escrow status.

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5000` | HTTP server port (binds to `0.0.0.0`) |
| `JWT_SECRET` | dev fallback *(blocked in prod)* | Required secret key (≥32 chars, non-placeholder) when `NODE_ENV=production` |
| `DB_PATH` | `data/govbridge.sqlite` | Path to SQLite database file (also accepts legacy `GOVBRIDGE_DB_PATH`) |
| `UPLOAD_DIR` | `uploads` | Directory for private RBAC-gated uploads |
| `LOGIN_RATE_LIMIT_MAX` | `20` | Max login requests per 15-minute window per IP |
| `REGISTER_RATE_LIMIT_MAX` | `10` | Max registration requests per 15-minute window per IP |

## License

MIT

---

## Step-by-Step Production Deployment (Single Node Service)

1. **Create a Node 22+ web service** (Render using `render.yaml`, or Docker using `Dockerfile`, or any VPS).
2. **Attach a persistent disk** (e.g., `/var/data`) so SQLite data and private uploads survive restarts and redeploys.
3. **Set environment variables** (see `.env.example`):
   - `NODE_ENV=production`
   - `PORT=5000`
   - `JWT_SECRET=<random string >= 32 chars>`
   - `VITE_DEMO_MODE=false` *(Live Mode only — no silent fallback to demo data)*
   - `DB_PATH=/var/data/govbridge.sqlite`
   - `UPLOAD_DIR=/var/data/uploads`
   - `BACKUP_DIR=/var/data/backups`
   - `APP_URL=https://your-domain.example`
   - Optional email relay: `MAIL_WEBHOOK_URL`, `MAIL_WEBHOOK_TOKEN`, `MAIL_FROM`
   - Optional Razorpay **Test Mode**: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
4. **Build & start**: `npm ci && npm run build` → `npm start`.
5. **Health check**: `GET /api/health` returns `{ ok: true, db: "ok", uploads: "writable" }` (or `503` if storage fails).
6. **First launch**: Open the app URL to complete **First-Admin Setup**.
7. **Automated Backups**: Schedule `npm run backup` (e.g., daily cron). Uses `node:sqlite` online backup into `BACKUP_DIR` and keeps the newest 14 snapshots by default (`--keep N`).
   - **Restore**: Stop the server, copy the chosen snapshot `.sqlite` file over `DB_PATH`, remove stale `-wal`/`-shm` files if present, and restart.
8. **Static Demo Build (Optional)**: Only when intentionally hosting a browser-only demo preview (e.g., GitHub Pages), run `npm run build:demo` (`VITE_DEMO_MODE=true`).