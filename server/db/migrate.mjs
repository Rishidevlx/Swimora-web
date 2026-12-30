import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, DEFAULT_DB_PATH } from './connection.mjs';
import { nowUtcIso } from '../utils/timezone.mjs';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

function ensureMigrationsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at_utc TEXT NOT NULL
    );
  `);
}

function listMigrationVersions() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.up.sql'))
    .map((f) => f.replace(/\.up\.sql$/, ''))
    .sort();
}

export function getAppliedMigrations(db) {
  ensureMigrationsTable(db);
  return db
    .prepare('SELECT version, applied_at_utc FROM schema_migrations ORDER BY version ASC')
    .all();
}

export function runMigrationsUp(db) {
  ensureMigrationsTable(db);
  const applied = new Set(getAppliedMigrations(db).map((r) => r.version));
  const versions = listMigrationVersions();
  const newlyApplied = [];

  for (const version of versions) {
    if (applied.has(version)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, `${version}.up.sql`), 'utf8');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(sql);
      db.prepare('INSERT OR REPLACE INTO schema_migrations (version, applied_at_utc) VALUES (?, ?)').run(
        version,
        nowUtcIso()
      );
      db.exec('COMMIT;');
      newlyApplied.push(version);
    } catch (err) {
      try { db.exec('ROLLBACK;'); } catch { /* noop */ }
      throw err;
    }
  }
  return newlyApplied;
}

export function runMigrationsDown(db, steps = 1) {
  ensureMigrationsTable(db);
  const applied = getAppliedMigrations(db).map((r) => r.version).reverse();
  const targets = applied.slice(0, Math.max(0, steps));
  const rolledBack = [];

  for (const version of targets) {
    const downPath = join(MIGRATIONS_DIR, `${version}.down.sql`);
    const sql = readFileSync(downPath, 'utf8');
    db.exec(sql);
    rolledBack.push(version);
  }
  return rolledBack;
}

// CLI entrypoint
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const action = process.argv[2] || 'up';
  if (action === 'check') {
    const testDb = openDatabase(':memory:');
    const up1 = runMigrationsUp(testDb);
    const down1 = runMigrationsDown(testDb, 99);
    const up2 = runMigrationsUp(testDb);
    testDb.close();
    console.log(JSON.stringify({ ok: true, up1, down1, up2 }));
    process.exit(0);
  }

  const db = openDatabase(DEFAULT_DB_PATH);
  try {
    if (action === 'up') {
      const applied = runMigrationsUp(db);
      console.log(`Migrations applied: ${applied.length ? applied.join(', ') : '(up to date)'}`);
    } else if (action === 'down') {
      const rolled = runMigrationsDown(db, Number(process.argv[3] || 1));
      console.log(`Migrations rolled back: ${rolled.length ? rolled.join(', ') : '(none)'}`);
    } else {
      console.error(`Unknown migrate action: ${action}`);
      process.exit(1);
    }
  } finally {
    db.close();
  }
}
