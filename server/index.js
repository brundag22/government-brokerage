import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, initDatabase, UPLOADS_DIR } from './db.js';
import setupRoutes from './routes/setup.js';
import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import publicRoutes from './routes/public.js';
import requestsRoutes from './routes/requests.js';
import agentRoutes from './routes/agent.js';
import adminRoutes from './routes/admin.js';
import documentRoutes from './routes/documents.js';
import notificationRoutes from './routes/notifications.js';
import paymentRoutes, { razorpayWebhookHandler } from './routes/payments.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

initDatabase();

const app = express();
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';

const appUrl = String(process.env.APP_URL || (process.env.NODE_ENV === 'production' ? '' : `http://localhost:${PORT}`)).trim();
let appOrigin = '';
if (appUrl) {
  try {
    const parsedAppUrl = new URL(appUrl);
    if (!['http:', 'https:'].includes(parsedAppUrl.protocol)) throw new Error('Unsupported protocol');
    if (process.env.NODE_ENV === 'production' && parsedAppUrl.protocol !== 'https:') throw new Error('HTTPS required');
    if (parsedAppUrl.username || parsedAppUrl.password || parsedAppUrl.pathname !== '/' || parsedAppUrl.search || parsedAppUrl.hash) {
      throw new Error('APP_URL must be an origin only.');
    }
    appOrigin = parsedAppUrl.origin;
  } catch {
    throw new Error('APP_URL must be a valid HTTPS application URL in production.');
  }
} else if (process.env.NODE_ENV === 'production') {
  throw new Error('APP_URL must be configured in production.');
}
const setupToken = String(process.env.SETUP_TOKEN || '').trim();
const setupTokenLooksLikePlaceholder = /^(change|replace|your|example|placeholder|sample)([-_\s]|$)/i.test(setupToken);
if (process.env.NODE_ENV === 'production' && (setupToken.length < 32 || setupTokenLooksLikePlaceholder)) {
  throw new Error('SETUP_TOKEN must be configured with at least 32 characters in production.');
}

const proxySetting = String(process.env.TRUST_PROXY || '').trim();
const trustProxy = !proxySetting || proxySetting === 'false'
  ? false
  : proxySetting === 'true'
    ? 1
    : /^\d+$/.test(proxySetting)
      ? Number(proxySetting)
      : proxySetting;
app.set('trust proxy', trustProxy);

app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      ...(process.env.NODE_ENV === 'production' ? { upgradeInsecureRequests: [] } : {}),
    },
  },
}));
app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === appOrigin) return callback(null, true);
    const error = new Error('Origin is not allowed.');
    error.status = 403;
    callback(error);
  },
  optionsSuccessStatus: 204,
}));

// Mount raw-body Razorpay webhook BEFORE express.json() so HMAC signature matches exact payload bytes
app.post(
  '/api/payments/webhook',
  express.raw({ type: 'application/json', limit: '1mb' }),
  razorpayWebhookHandler
);

app.use(express.json({ limit: '2mb' }));

// Health check verifying SQLite connectivity and writable uploads storage
app.get('/api/health', (_req, res) => {
  try {
    db.prepare('SELECT 1 AS ok').get();
    fs.accessSync(UPLOADS_DIR, fs.constants.W_OK);
    res.json({
      ok: true,
      service: 'govbridge-api',
      db: 'ok',
      uploads: 'writable',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      service: 'govbridge-api',
      error: 'Storage is unavailable.',
      timestamp: new Date().toISOString(),
    });
  }
});

// Mount API routes
app.use('/api/setup', setupRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/requests', requestsRoutes);
app.use('/api/agent', agentRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/payments', paymentRoutes);

// Explicitly block sensitive server/config paths from ever being served
const BLOCKED_PATH_RE = /^\/(\.env|\.git|server\.js|package(-lock)?\.json|Procfile|Staticfile|Dockerfile|render\.yaml|vite\.config\.js|scripts(\/|$)|server(\/|$)|db(\/|$)|routes(\/|$)|data(\/|$)|uploads(\/|$)|backups(\/|$)|src(\/|$)|tests(\/|$)|node_modules(\/|$))/i;
app.use((req, res, next) => {
  if (BLOCKED_PATH_RE.test(req.path)) {
    return res.status(404).json({ error: 'Not found' });
  }
  next();
});

// Global error handler (including Multer 5MB limit / file type errors)
app.use((err, _req, res, _next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File exceeds the 5 MB upload limit.' });
  }
  if (err) {
    if (err.status && err.status < 500) {
      return res.status(err.status).json({ error: err.status === 403 ? 'Request origin is not allowed.' : 'Invalid request.' });
    }
    console.error('[server] Request failed:', err.message || 'unknown error');
    return res.status(500).json({ error: 'Internal server error.' });
  }
  res.status(500).json({ error: 'Internal server error.' });
});

// Serve strictly the built public frontend from docs/ (or dist/ fallback)
const publicDir = fs.existsSync(path.join(ROOT_DIR, 'docs', 'index.html'))
  ? path.join(ROOT_DIR, 'docs')
  : path.join(ROOT_DIR, 'dist');

if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir, { dotfiles: 'ignore', index: 'index.html' }));
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api/')) {
      res.sendFile(path.join(publicDir, 'index.html'));
    } else {
      res.status(404).json({ error: 'API route not found' });
    }
  });
}

app.listen(PORT, HOST, () => {
  console.log(`GovBridge API running on http://${HOST}:${PORT} (serving ${path.relative(ROOT_DIR, publicDir) || 'API only'})`);
});
