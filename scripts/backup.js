import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, backup } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const dbPath = process.env.DB_PATH || process.env.GOVBRIDGE_DB_PATH
  ? path.resolve(ROOT_DIR, process.env.DB_PATH || process.env.GOVBRIDGE_DB_PATH)
  : path.join(ROOT_DIR, 'data', 'govbridge.sqlite');

const backupDir = process.env.BACKUP_DIR
  ? path.resolve(ROOT_DIR, process.env.BACKUP_DIR)
  : path.join(ROOT_DIR, 'backups');

const keepArgIdx = process.argv.indexOf('--keep');
const keepCount = keepArgIdx !== -1
  ? Math.max(1, parseInt(process.argv[keepArgIdx + 1] || '14', 10) || 14)
  : Math.max(1, parseInt(process.env.BACKUP_KEEP || '14', 10) || 14);

if (!fs.existsSync(dbPath)) {
  console.error(`[backup] Database file not found at ${dbPath}`);
  process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destPath = path.join(backupDir, `govbridge-${stamp}.sqlite`);

const sourceDb = new DatabaseSync(dbPath, { readOnly: true });
try {
  if (typeof backup === 'function') {
    await backup(sourceDb, destPath);
  } else {
    sourceDb.exec(`VACUUM INTO '${destPath.replace(/'/g, "''")}';`);
  }
} finally {
  sourceDb.close();
}

const stat = fs.statSync(destPath);
console.log(`[backup] Created ${destPath} (${stat.size} bytes)`);

// Prune older snapshots beyond keepCount
const snapshots = fs
  .readdirSync(backupDir)
  .filter((name) => name.startsWith('govbridge-') && name.endsWith('.sqlite'))
  .sort()
  .reverse();

for (const old of snapshots.slice(keepCount)) {
  fs.unlinkSync(path.join(backupDir, old));
  console.log(`[backup] Pruned old snapshot ${old}`);
}
