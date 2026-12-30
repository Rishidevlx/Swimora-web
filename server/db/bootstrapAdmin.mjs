import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DEFAULT_DB_PATH, openDatabase } from './connection.mjs';
import { runMigrationsUp } from './migrate.mjs';
import { ensureSystemRoles } from './seed.mjs';
import { hashPassword } from '../services/authService.mjs';
import { nowUtcIso } from '../utils/timezone.mjs';

export function hashOpaqueToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function createSetupToken(db, ttlMinutes = 60) {
  const token = process.env.SWIMORA_BOOTSTRAP_TOKEN || `swm_setup_${randomBytes(18).toString('base64url')}`;
  const now = new Date();
  const expires = new Date(now.getTime() + ttlMinutes * 60_000).toISOString();
  db.prepare(
    `INSERT INTO setup_tokens (id, token_hash, expires_at_utc, used_at_utc, created_at_utc)
     VALUES (?, ?, ?, NULL, ?)`
  ).run(randomUUID(), hashOpaqueToken(token), expires, now.toISOString());
  return { token, expiresAtUtc: expires };
}

export function ensureBootstrapState(db) {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  if (countRow && countRow.cnt > 0) {
    return { needsBootstrap: false };
  }
  const activeToken = db
    .prepare(
      `SELECT id, expires_at_utc FROM setup_tokens
       WHERE used_at_utc IS NULL AND expires_at_utc > ?
       ORDER BY created_at_utc DESC LIMIT 1`
    )
    .get(nowUtcIso());
  if (!activeToken) {
    const created = createSetupToken(db);
    return { needsBootstrap: true, createdToken: created.token, expiresAtUtc: created.expiresAtUtc };
  }
  return { needsBootstrap: true, expiresAtUtc: activeToken.expires_at_utc };
}

export function bootstrapFirstSuperAdmin(db, { setupToken, email, fullName, password }) {
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get()?.cnt ?? 0;
  if (userCount > 0) {
    throw new Error('Initial Super Admin has already been created.');
  }
  if (!setupToken) {
    throw new Error('A valid one-time setup token is required.');
  }
  const tokenHash = hashOpaqueToken(setupToken.trim());
  const row = db
    .prepare('SELECT * FROM setup_tokens WHERE token_hash = ? AND used_at_utc IS NULL')
    .get(tokenHash);
  if (!row || row.expires_at_utc <= nowUtcIso()) {
    throw new Error('Invalid or expired setup token.');
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(fullName || '').trim();
  const pwd = String(password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new Error('Please provide a valid email address.');
  }
  if (cleanName.length < 2) {
    throw new Error('Please provide the Super Admin full name.');
  }
  if (pwd.length < 10) {
    throw new Error('Password must be at least 10 characters long.');
  }

  ensureSystemRoles(db);
  const superRole = db.prepare("SELECT id FROM roles WHERE name = 'super_admin'").get();
  const userId = randomUUID();
  const now = nowUtcIso();

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(
      `INSERT INTO users (id, email, full_name, password_hash, is_active, token_version, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, 1, 1, ?, ?)`
    ).run(userId, cleanEmail, cleanName, hashPassword(pwd), now, now);

    db.prepare(
      `INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at_utc)
       VALUES (?, ?, ?, ?)`
    ).run(userId, superRole.id, userId, now);

    db.prepare('UPDATE setup_tokens SET used_at_utc = ? WHERE id = ?').run(now, row.id);

    db.prepare(
      `INSERT INTO audit_events (id, actor_user_id, actor_email, action, entity_type, entity_id, reason, created_at_utc)
       VALUES (?, ?, ?, 'auth.bootstrap_super_admin', 'user', ?, 'Initial one-time Super Admin setup', ?)`
    ).run(randomUUID(), userId, cleanEmail, userId, now);

    db.exec('COMMIT;');
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch { /* noop */ }
    throw err;
  }

  return { id: userId, email: cleanEmail, fullName: cleanName };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = openDatabase(DEFAULT_DB_PATH);
  try {
    runMigrationsUp(db);
    ensureSystemRoles(db);
    const email = process.env.SWIMORA_ADMIN_EMAIL;
    const fullName = process.env.SWIMORA_ADMIN_NAME || 'Swimora Super Admin';
    const password = process.env.SWIMORA_ADMIN_PASSWORD;
    if (email && password) {
      const { token } = createSetupToken(db);
      const user = bootstrapFirstSuperAdmin(db, { setupToken: token, email, fullName, password });
      console.log(`Bootstrapped Super Admin: ${user.email} (${user.id})`);
    } else {
      const state = ensureBootstrapState(db);
      if (!state.needsBootstrap) {
        console.log('Users already exist. Bootstrap not needed.');
      } else if (state.createdToken) {
        console.log(`One-time setup token (expires ${state.expiresAtUtc}): ${state.createdToken}`);
        console.log('Open /staff/login to complete initial Super Admin setup.');
      } else {
        console.log(`An active setup token already exists (expires ${state.expiresAtUtc}).`);
      }
    }
  } finally {
    db.close();
  }
}
