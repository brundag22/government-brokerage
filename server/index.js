import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './db.js';
import setupRoutes from './routes/setup.js';
import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import publicRoutes from './routes/public.js';
import requestsRoutes from './routes/requests.js';
import agentRoutes from './routes/agent.js';
import adminRoutes from './routes/admin.js';
import documentRoutes from './routes/documents.js';
import notificationRoutes from './routes/notifications.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

initDatabase();

const app = express();
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';

app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'govbridge-api', timestamp: new Date().toISOString() });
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

// Explicitly block sensitive server/config paths from ever being served
const BLOCKED_PATH_RE = /^\/(\.env|\.git|server\.js|package(-lock)?\.json|Procfile|Staticfile|vite\.config\.js|server(\/|$)|db(\/|$)|routes(\/|$)|data(\/|$)|uploads(\/|$)|src(\/|$)|node_modules(\/|$))/i;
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
    return res.status(400).json({ error: err.message || 'Bad request' });
  }
  res.status(500).json({ error: 'Internal server error' });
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
