import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { nowUtcIso } from '../utils/timezone.mjs';

export const STAFF_COOKIE_NAME = 'swimora_erp_session';
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

export const ALL_MODULES = [
  'overview',
  'admissions',
  'members',
  'programmes',
  'calendar',
  'checkin',
  'finance',
  'communications',
  'documents',
  'reports',
  'settings',
];

export const ALL_ACTIONS = ['read', 'create', 'edit', 'archive', 'approve', 'export', 'configure'];
export const ALL_SCOPES = ['own', 'assigned', 'all'];

const SCOPE_RANK = { own: 1, assigned: 2, all: 3 };

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  const derived = scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function hashSessionToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function writeAuditEvent(db, {
  actor = null,
  action,
  entityType,
  entityId = null,
  reason = null,
  before = null,
  after = null,
  ipAddress = null,
}) {
  db.prepare(
    `INSERT INTO audit_events
      (id, actor_user_id, actor_email, action, entity_type, entity_id, reason, before_json, after_json, ip_address, created_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    actor?.id || null,
    actor?.email || null,
    action,
    entityType,
    entityId,
    reason,
    before !== null ? JSON.stringify(before) : null,
    after !== null ? JSON.stringify(after) : null,
    ipAddress,
    nowUtcIso()
  );
}

export function getUserWithPermissions(db, userId) {
  const user = db
    .prepare(
      `SELECT id, email, full_name, is_active, token_version, last_login_at_utc, created_at_utc
       FROM users WHERE id = ?`
    )
    .get(userId);
  if (!user || !user.is_active) return null;

  const roles = db
    .prepare(
      `SELECT r.id, r.name, r.display_name, r.is_system, r.is_protected
       FROM roles r
       JOIN user_roles ur ON ur.role_id = r.id
       WHERE ur.user_id = ?
       ORDER BY r.is_protected DESC, r.display_name ASC`
    )
    .all(userId);

  const rawPerms = db
    .prepare(
      `SELECT rp.module, rp.action, rp.scope
       FROM role_permissions rp
       JOIN user_roles ur ON ur.role_id = rp.role_id
       WHERE ur.user_id = ?`
    )
    .all(userId);

  // Merge permissions by keeping the widest scope for each (module, action)
  const permMap = {};
  for (const p of rawPerms) {
    const key = `${p.module}:${p.action}`;
    const current = permMap[key];
    if (!current || (SCOPE_RANK[p.scope] || 0) > (SCOPE_RANK[current] || 0)) {
      permMap[key] = p.scope;
    }
  }

  const trainer = db
    .prepare('SELECT id, display_name FROM trainers WHERE user_id = ?')
    .get(userId);

  const isSuperAdmin = roles.some((r) => r.name === 'super_admin');

  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    isActive: Boolean(user.is_active),
    tokenVersion: user.token_version,
    lastLoginAtUtc: user.last_login_at_utc,
    roles,
    isSuperAdmin,
    trainerId: trainer?.id || null,
    permissions: permMap,
  };
}

export function getEffectiveScope(user, module, action) {
  if (!user) return null;
  if (user.isSuperAdmin) return 'all';
  return user.permissions?.[`${module}:${action}`] || null;
}

export function hasPermission(user, module, action) {
  return Boolean(getEffectiveScope(user, module, action));
}

export function requireAuth(db, req) {
  const cookies = parseCookies(req.headers?.cookie);
  let token = cookies[STAFF_COOKIE_NAME];
  if (!token && req.headers?.authorization?.startsWith('Bearer ')) {
    token = req.headers.authorization.slice(7).trim();
  }
  if (!token) {
    throw new HttpError(401, 'Authentication required.');
  }
  const tokenHash = hashSessionToken(token);
  const sess = db
    .prepare(
      `SELECT id, user_id, token_version, expires_at_utc, revoked_at_utc
       FROM staff_sessions WHERE token_hash = ?`
    )
    .get(tokenHash);
  if (!sess || sess.revoked_at_utc || sess.expires_at_utc <= nowUtcIso()) {
    throw new HttpError(401, 'Session expired or invalid. Please sign in again.');
  }

  const user = getUserWithPermissions(db, sess.user_id);
  if (!user || user.tokenVersion !== sess.token_version) {
    throw new HttpError(401, 'Your permissions have changed or account is disabled. Please sign in again.');
  }
  return { user, sessionId: sess.id };
}

export function requirePermission(db, req, module, action) {
  const auth = requireAuth(db, req);
  const scope = getEffectiveScope(auth.user, module, action);
  if (!scope) {
    throw new HttpError(403, `Forbidden: missing permission ${module}:${action}.`);
  }
  return { ...auth, scope };
}

export function loginWithPassword(db, { email, password, ipAddress = null, isSecure = null }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const row = db
    .prepare('SELECT id, email, password_hash, is_active, token_version FROM users WHERE email = ?')
    .get(cleanEmail);

  if (!row || !row.is_active || !verifyPassword(password, row.password_hash)) {
    throw new HttpError(401, 'Invalid email or password.');
  }

  const rawToken = randomBytes(32).toString('base64url');
  const now = nowUtcIso();
  const expires = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  withImmediateTransaction(db, () => {
    db.prepare(
      `INSERT INTO staff_sessions (id, token_hash, user_id, token_version, expires_at_utc, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(randomUUID(), hashSessionToken(rawToken), row.id, row.token_version, expires, now);

    db.prepare('UPDATE users SET last_login_at_utc = ?, updated_at_utc = ? WHERE id = ?').run(now, now, row.id);

    writeAuditEvent(db, {
      actor: { id: row.id, email: row.email },
      action: 'auth.login',
      entityType: 'user',
      entityId: row.id,
      reason: 'Staff sign-in',
      ipAddress,
    });
  });

  const user = getUserWithPermissions(db, row.id);
  const envSecure = process.env.COOKIE_SECURE;
  const secureCookie =
    envSecure === 'true'
      ? true
      : envSecure === 'false'
        ? false
        : Boolean(isSecure ?? process.env.NODE_ENV === 'production');
  const cookieHeader = `${STAFF_COOKIE_NAME}=${encodeURIComponent(rawToken)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secureCookie ? '; Secure' : ''}`;
  return { user, token: rawToken, cookieHeader, expiresAtUtc: expires };
}

export function logoutSession(db, req) {
  const cookies = parseCookies(req.headers?.cookie);
  const token = cookies[STAFF_COOKIE_NAME];
  if (token) {
    db.prepare('UPDATE staff_sessions SET revoked_at_utc = ? WHERE token_hash = ?').run(
      nowUtcIso(),
      hashSessionToken(token)
    );
  }
  const clearCookie = `${STAFF_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`;
  return { clearCookie };
}

export function countActiveSuperAdmins(db) {
  const row = db
    .prepare(
      `SELECT COUNT(DISTINCT u.id) AS cnt
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id
       WHERE u.is_active = 1 AND r.name = 'super_admin'`
    )
    .get();
  return row?.cnt || 0;
}

export function listRoles(db) {
  const roles = db.prepare('SELECT * FROM roles ORDER BY is_protected DESC, is_system DESC, display_name ASC').all();
  const permStmt = db.prepare('SELECT module, action, scope FROM role_permissions WHERE role_id = ? ORDER BY module, action');
  const userCountStmt = db.prepare('SELECT COUNT(*) AS cnt FROM user_roles WHERE role_id = ?');
  return roles.map((r) => ({
    id: r.id,
    name: r.name,
    displayName: r.display_name,
    description: r.description,
    isSystem: Boolean(r.is_system),
    isProtected: Boolean(r.is_protected),
    userCount: userCountStmt.get(r.id)?.cnt || 0,
    permissions: permStmt.all(r.id),
    createdAtUtc: r.created_at_utc,
    updatedAtUtc: r.updated_at_utc,
  }));
}

export function listStaffUsers(db) {
  const users = db
    .prepare('SELECT id, email, full_name, is_active, last_login_at_utc, created_at_utc, updated_at_utc FROM users ORDER BY created_at_utc ASC')
    .all();
  const roleStmt = db.prepare(
    `SELECT r.id, r.name, r.display_name
     FROM roles r JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = ? ORDER BY r.is_protected DESC, r.display_name ASC`
  );
  return users.map((u) => ({
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    isActive: Boolean(u.is_active),
    lastLoginAtUtc: u.last_login_at_utc,
    createdAtUtc: u.created_at_utc,
    roles: roleStmt.all(u.id),
  }));
}

function validatePermissionEntries(permissions) {
  if (!Array.isArray(permissions)) {
    throw new HttpError(400, 'Permissions must be an array.');
  }
  const clean = [];
  const seen = new Set();
  for (const p of permissions) {
    const module = String(p.module || '').trim();
    const action = String(p.action || '').trim();
    const scope = String(p.scope || 'all').trim();
    if (!ALL_MODULES.includes(module)) {
      throw new HttpError(400, `Unknown module: ${module}`);
    }
    if (!ALL_ACTIONS.includes(action)) {
      throw new HttpError(400, `Unknown action: ${action}`);
    }
    if (!ALL_SCOPES.includes(scope)) {
      throw new HttpError(400, `Unknown scope: ${scope}`);
    }
    const key = `${module}:${action}`;
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push({ module, action, scope });
  }
  return clean;
}

export function createOrUpdateRole(db, { actor, roleId = null, name, displayName, description, permissions, reason, featureFlags }) {
  if (!featureFlags.ENABLE_CUSTOM_ROLES) {
    throw new HttpError(403, 'Custom role editing is currently disabled by configuration.');
  }
  if (!actor.isSuperAdmin && !hasPermission(actor, 'settings', 'configure')) {
    throw new HttpError(403, 'Only Super Admin may create or edit roles.');
  }
  const cleanPerms = validatePermissionEntries(permissions);
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw new HttpError(400, 'A reason is required when modifying roles or permissions.');
  }

  const now = nowUtcIso();

  return withImmediateTransaction(db, () => {
    if (roleId) {
      const existing = db.prepare('SELECT * FROM roles WHERE id = ?').get(roleId);
      if (!existing) throw new HttpError(404, 'Role not found.');
      if (existing.is_protected) {
        throw new HttpError(403, 'The protected Super Admin role cannot be weakened or altered.');
      }

      const prevPerms = db.prepare('SELECT module, action, scope FROM role_permissions WHERE role_id = ?').all(roleId);
      db.prepare(
        `UPDATE roles SET display_name = ?, description = ?, updated_at_utc = ? WHERE id = ?`
      ).run(String(displayName || existing.display_name).trim(), description ?? existing.description, now, roleId);

      db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId);
      const ins = db.prepare(
        `INSERT INTO role_permissions (id, role_id, module, action, scope) VALUES (?, ?, ?, ?, ?)`
      );
      for (const p of cleanPerms) {
        ins.run(randomUUID(), roleId, p.module, p.action, p.scope);
      }

      // Immediately invalidate sessions for users holding this role
      db.prepare(
        `UPDATE users SET token_version = token_version + 1, updated_at_utc = ?
         WHERE id IN (SELECT user_id FROM user_roles WHERE role_id = ?)`
      ).run(now, roleId);

      writeAuditEvent(db, {
        actor,
        action: 'role.updated',
        entityType: 'role',
        entityId: roleId,
        reason: cleanReason,
        before: { displayName: existing.display_name, permissions: prevPerms },
        after: { displayName: displayName || existing.display_name, permissions: cleanPerms },
      });
      return listRoles(db).find((r) => r.id === roleId);
    }

    const cleanSlug = String(name || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (cleanSlug.length < 2) {
      throw new HttpError(400, 'Role identifier must contain at least 2 characters.');
    }
    const existingSlug = db.prepare('SELECT id FROM roles WHERE name = ?').get(cleanSlug);
    if (existingSlug) {
      throw new HttpError(409, `Role "${cleanSlug}" already exists.`);
    }

    const newId = randomUUID();
    db.prepare(
      `INSERT INTO roles (id, name, display_name, description, is_system, is_protected, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, 0, 0, ?, ?)`
    ).run(newId, cleanSlug, String(displayName || cleanSlug).trim(), description || '', now, now);

    const ins = db.prepare(
      `INSERT INTO role_permissions (id, role_id, module, action, scope) VALUES (?, ?, ?, ?, ?)`
    );
    for (const p of cleanPerms) {
      ins.run(randomUUID(), newId, p.module, p.action, p.scope);
    }

    writeAuditEvent(db, {
      actor,
      action: 'role.created',
      entityType: 'role',
      entityId: newId,
      reason: cleanReason,
      after: { name: cleanSlug, displayName, permissions: cleanPerms },
    });
    return listRoles(db).find((r) => r.id === newId);
  });
}

export function updateUserAccess(db, { actor, targetUserId, roleIds, isActive, reason }) {
  if (!actor.isSuperAdmin && !hasPermission(actor, 'settings', 'configure')) {
    throw new HttpError(403, 'Forbidden: only Super Admin can change user roles or status.');
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
  if (!target) throw new HttpError(404, 'Staff user not found.');

  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw new HttpError(400, 'A reason is required for access changes.');
  }

  // Prevent non-SuperAdmin from ever self-escalating
  if (targetUserId === actor.id && !actor.isSuperAdmin) {
    throw new HttpError(403, 'Self-escalation is not permitted.');
  }

  const now = nowUtcIso();

  return withImmediateTransaction(db, () => {
    const prevRoles = db
      .prepare('SELECT r.id, r.name FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?')
      .all(targetUserId);
    const wasSuper = prevRoles.some((r) => r.name === 'super_admin');
    const nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : target.is_active;

    let nextRoleRows = prevRoles;
    if (Array.isArray(roleIds)) {
      if (roleIds.length === 0) {
        throw new HttpError(400, 'A staff account must retain at least one role.');
      }
      const placeholders = roleIds.map(() => '?').join(',');
      nextRoleRows = db.prepare(`SELECT id, name FROM roles WHERE id IN (${placeholders})`).all(...roleIds);
      if (nextRoleRows.length !== roleIds.length) {
        throw new HttpError(400, 'One or more role IDs are invalid.');
      }
      if (!actor.isSuperAdmin && nextRoleRows.some((r) => r.name === 'super_admin')) {
        throw new HttpError(403, 'Only a Super Admin can grant the Super Admin role.');
      }
    }

    const willBeSuper = nextRoleRows.some((r) => r.name === 'super_admin');
    if (wasSuper && target.is_active && (!willBeSuper || !nextActive)) {
      if (countActiveSuperAdmins(db) <= 1) {
        throw new HttpError(409, 'Cannot remove or deactivate the last active Super Admin.');
      }
    }

    if (Array.isArray(roleIds)) {
      db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(targetUserId);
      const ins = db.prepare(
        'INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at_utc) VALUES (?, ?, ?, ?)'
      );
      for (const r of nextRoleRows) {
        ins.run(targetUserId, r.id, actor.id, now);
      }
    }

    // Always bump token_version to promptly invalidate stale permissions
    db.prepare(
      'UPDATE users SET is_active = ?, token_version = token_version + 1, updated_at_utc = ? WHERE id = ?'
    ).run(nextActive, now, targetUserId);

    writeAuditEvent(db, {
      actor,
      action: 'user.access_updated',
      entityType: 'user',
      entityId: targetUserId,
      reason: cleanReason,
      before: { isActive: Boolean(target.is_active), roles: prevRoles.map((r) => r.name) },
      after: { isActive: Boolean(nextActive), roles: nextRoleRows.map((r) => r.name) },
    });

    return getUserWithPermissions(db, targetUserId) || { id: targetUserId, isActive: Boolean(nextActive), roles: nextRoleRows };
  });
}

export function createStaffInvitation(db, { actor, email, fullName, roleId }) {
  if (!actor.isSuperAdmin && !hasPermission(actor, 'settings', 'configure')) {
    throw new HttpError(403, 'Only Super Admin can invite staff accounts.');
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(fullName || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new HttpError(400, 'Please enter a valid email address.');
  }
  if (cleanName.length < 2) {
    throw new HttpError(400, 'Please enter the staff member name.');
  }
  const role = db.prepare('SELECT id, name FROM roles WHERE id = ?').get(roleId);
  if (!role) throw new HttpError(400, 'Invalid role selected.');
  if (role.name === 'super_admin' && !actor.isSuperAdmin) {
    throw new HttpError(403, 'Only a Super Admin can invite another Super Admin.');
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (existing) {
    throw new HttpError(409, 'A staff account with this email already exists.');
  }

  const rawToken = `swm_inv_${randomBytes(24).toString('base64url')}`;
  const expires = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
  const id = randomUUID();
  const now = nowUtcIso();

  db.prepare(
    `INSERT INTO staff_invitations (id, email, full_name, role_id, token_hash, invited_by, expires_at_utc, created_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, cleanEmail, cleanName, role.id, hashSessionToken(rawToken), actor.id, expires, now);

  writeAuditEvent(db, {
    actor,
    action: 'user.invited',
    entityType: 'staff_invitation',
    entityId: id,
    reason: `Invited ${cleanEmail} as ${role.name}`,
    after: { email: cleanEmail, fullName: cleanName, role: role.name },
  });

  return {
    id,
    email: cleanEmail,
    fullName: cleanName,
    roleName: role.name,
    inviteUrl: `/staff/accept-invite?token=${rawToken}`,
    expiresAtUtc: expires,
  };
}

export function acceptStaffInvitation(db, { token, password }) {
  const cleanPwd = String(password || '');
  if (cleanPwd.length < 10) {
    throw new HttpError(400, 'Password must be at least 10 characters long.');
  }
  const hash = hashSessionToken(String(token || '').trim());
  const inv = db
    .prepare('SELECT * FROM staff_invitations WHERE token_hash = ? AND accepted_at_utc IS NULL')
    .get(hash);
  if (!inv || inv.expires_at_utc <= nowUtcIso()) {
    throw new HttpError(400, 'Invalid or expired invitation token.');
  }

  const userId = randomUUID();
  const now = nowUtcIso();
  withImmediateTransaction(db, () => {
    db.prepare(
      `INSERT INTO users (id, email, full_name, password_hash, is_active, token_version, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, 1, 1, ?, ?)`
    ).run(userId, inv.email, inv.full_name, hashPassword(cleanPwd), now, now);
    db.prepare(
      'INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at_utc) VALUES (?, ?, ?, ?)'
    ).run(userId, inv.role_id, inv.invited_by, now);
    db.prepare('UPDATE staff_invitations SET accepted_at_utc = ? WHERE id = ?').run(now, inv.id);
    writeAuditEvent(db, {
      actor: { id: userId, email: inv.email },
      action: 'user.invitation_accepted',
      entityType: 'user',
      entityId: userId,
      reason: 'Accepted staff invitation',
    });
  });

  return getUserWithPermissions(db, userId);
}
