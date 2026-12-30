import { randomUUID } from 'node:crypto';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { writeAuditEvent } from './authService.mjs';
import { addDaysLocal, nowUtcIso, toIstDateString } from '../utils/timezone.mjs';

export function renderTemplate(bodyTemplate, variables = {}) {
  return String(bodyTemplate || '').replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const val = variables[key];
    return val !== undefined && val !== null ? String(val) : '';
  });
}

export function enqueueOutboxMessage(db, {
  idempotencyKey,
  templateKey,
  recipientPhone = null,
  recipientContactId = null,
  recipientMemberId = null,
  relatedTermId = null,
  relatedChargeId = null,
  variables = {},
  runAtUtc = nowUtcIso(),
  maxAttempts = 3,
}) {
  const now = nowUtcIso();
  const id = randomUUID();
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO outbox_messages
        (id, idempotency_key, channel, template_key, recipient_phone, recipient_contact_id, recipient_member_id,
         related_term_id, related_charge_id, variables_json, status, attempt_count, max_attempts, next_attempt_at_utc, created_at_utc, updated_at_utc)
       VALUES (?, ?, 'whatsapp', ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)`
    )
    .run(
      id,
      idempotencyKey,
      templateKey,
      recipientPhone,
      recipientContactId,
      recipientMemberId,
      relatedTermId,
      relatedChargeId,
      JSON.stringify(variables),
      maxAttempts,
      runAtUtc,
      now,
      now
    );
  if (info.changes === 0) {
    return { deduplicated: true, existing: db.prepare('SELECT * FROM outbox_messages WHERE idempotency_key = ?').get(idempotencyKey) };
  }
  return { deduplicated: false, id };
}

export function cancelPendingRemindersForTerm(db, termId, reason = 'Superseded by renewal or term update') {
  const now = nowUtcIso();
  const info = db
    .prepare(
      `UPDATE outbox_messages
       SET status = 'cancelled', suppression_reason = ?, updated_at_utc = ?
       WHERE related_term_id = ?
         AND template_key IN ('membership_expiry', 'attendance_reminder')
         AND status IN ('pending', 'failed')`
    )
    .run(reason, now, termId);
  return info.changes;
}

export function getMemberPrimaryRecipient(db, memberId) {
  // Prefer guardian_and_payer / payer / guardian / self contact for consent & phone
  const rel = db
    .prepare(
      `SELECT c.id AS contact_id, c.full_name, c.phone, c.whatsapp_opt_in
       FROM contact_member_relationships r
       JOIN contacts c ON c.id = r.contact_id
       WHERE r.member_id = ?
       ORDER BY r.is_primary DESC, CASE r.relationship_type
         WHEN 'guardian_and_payer' THEN 1
         WHEN 'guardian' THEN 2
         WHEN 'payer' THEN 3
         WHEN 'self' THEN 4
         ELSE 5 END ASC
       LIMIT 1`
    )
    .get(memberId);
  if (rel && rel.phone) return rel;
  const member = db.prepare('SELECT id, whatsapp_opt_in FROM members WHERE id = ?').get(memberId);
  return member ? { contact_id: null, phone: null, whatsapp_opt_in: member.whatsapp_opt_in } : null;
}

function checkMessageEligibility(db, msg, featureFlags) {
  // Check attendance reminder sending gate
  if (msg.template_key === 'attendance_reminder') {
    const setting = db.prepare("SELECT value_json FROM system_settings WHERE key = 'attendance_reminder_sending_enabled'").get();
    const dbEnabled = setting ? JSON.parse(setting.value_json) === true : false;
    if (!featureFlags.WHATSAPP_ATTENDANCE_REMINDER_SENDING && !dbEnabled) {
      return { eligible: false, reason: 'Attendance reminder sending is disabled pending policy confirmation.' };
    }
  }

  // Check recipient opt-in consent
  if (msg.recipient_contact_id) {
    const contact = db.prepare('SELECT phone, whatsapp_opt_in FROM contacts WHERE id = ?').get(msg.recipient_contact_id);
    if (!contact || !contact.whatsapp_opt_in) {
      return { eligible: false, reason: 'Recipient has opted out of WhatsApp messages.' };
    }
    if (!contact.phone) {
      return { eligible: false, reason: 'Recipient has no phone number on file.' };
    }
  } else if (msg.recipient_member_id) {
    const recipient = getMemberPrimaryRecipient(db, msg.recipient_member_id);
    if (!recipient || !recipient.whatsapp_opt_in) {
      return { eligible: false, reason: 'Member/guardian has opted out of WhatsApp messages.' };
    }
    if (!msg.recipient_phone && !recipient.phone) {
      return { eligible: false, reason: 'No WhatsApp phone number available.' };
    }
  }

  // Recheck live balance for payment_pending reminders
  if (msg.template_key === 'payment_pending' && msg.related_charge_id) {
    const chg = db.prepare('SELECT amount_minor, status FROM charges WHERE id = ?').get(msg.related_charge_id);
    if (!chg || chg.status === 'paid' || chg.status === 'void') {
      return { eligible: false, reason: 'Balance already settled or charge voided.' };
    }
    const paid = db
      .prepare(
        `SELECT COALESCE(SUM(pa.amount_minor), 0) AS total
         FROM payment_allocations pa
         JOIN payments p ON p.id = pa.payment_id
         WHERE pa.charge_id = ? AND p.status != 'reversed'`
      )
      .get(msg.related_charge_id)?.total || 0;
    if (paid >= chg.amount_minor) {
      return { eligible: false, reason: 'Charge balance is zero at send time.' };
    }
  }

  // Recheck term validity for expiry reminders
  if (msg.template_key === 'membership_expiry' && msg.related_term_id) {
    const term = db.prepare('SELECT status FROM membership_terms WHERE id = ?').get(msg.related_term_id);
    if (!term || term.status === 'renewed' || term.status === 'cancelled') {
      return { eligible: false, reason: `Term is already ${term?.status || 'missing'}.` };
    }
  }

  return { eligible: true };
}

export function createSandboxWhatsAppAdapter() {
  return {
    mode: 'sandbox',
    async send({ to, templateKey, renderedBody }) {
      if (!to) {
        throw new Error('Missing recipient phone number.');
      }
      return {
        providerMessageId: `wa_sandbox_${randomUUID().slice(0, 12)}`,
        status: 'sent',
        preview: `[SANDBOX] (${templateKey}) -> ${to}: ${renderedBody}`,
      };
    },
  };
}

export async function processOutboxBatch(db, {
  adapter = createSandboxWhatsAppAdapter(),
  featureFlags = {},
  limit = 25,
  nowIso = nowUtcIso(),
  triggeredByUserId = null,
  retryReason = null,
} = {}) {
  const due = db
    .prepare(
      `SELECT * FROM outbox_messages
       WHERE status = 'pending' AND next_attempt_at_utc <= ?
       ORDER BY created_at_utc ASC
       LIMIT ?`
    )
    .all(nowIso, limit);

  const summary = { processed: 0, sent: 0, failed: 0, suppressed: 0 };

  for (const msg of due) {
    summary.processed += 1;
    const elig = checkMessageEligibility(db, msg, featureFlags);
    const attemptNumber = (msg.attempt_count || 0) + 1;

    if (!elig.eligible) {
      db.prepare(
        `UPDATE outbox_messages
         SET status = 'suppressed', suppression_reason = ?, attempt_count = ?, updated_at_utc = ?
         WHERE id = ?`
      ).run(elig.reason, attemptNumber, nowUtcIso(), msg.id);
      db.prepare(
        `INSERT INTO delivery_attempts
          (id, outbox_message_id, attempt_number, provider_mode, outcome, error_message, triggered_by_user_id, retry_reason, attempted_at_utc)
         VALUES (?, ?, ?, ?, 'suppressed', ?, ?, ?, ?)`
      ).run(randomUUID(), msg.id, attemptNumber, adapter.mode || 'sandbox', elig.reason, triggeredByUserId, retryReason, nowUtcIso());
      summary.suppressed += 1;
      continue;
    }

    const tpl = db.prepare('SELECT body_template FROM whatsapp_templates WHERE template_key = ?').get(msg.template_key);
    let vars = {};
    try { vars = JSON.parse(msg.variables_json || '{}'); } catch { /* noop */ }
    const renderedBody = renderTemplate(tpl?.body_template || '{{message}}', vars);
    const recipientPhone = msg.recipient_phone || getMemberPrimaryRecipient(db, msg.recipient_member_id)?.phone;

    try {
      const res = await adapter.send({ to: recipientPhone, templateKey: msg.template_key, variables: vars, renderedBody });
      db.prepare(
        `UPDATE outbox_messages
         SET status = 'sent', attempt_count = ?, provider_message_id = ?, last_error = NULL, updated_at_utc = ?
         WHERE id = ?`
      ).run(attemptNumber, res.providerMessageId, nowUtcIso(), msg.id);
      db.prepare(
        `INSERT INTO delivery_attempts
          (id, outbox_message_id, attempt_number, provider_mode, outcome, provider_message_id, triggered_by_user_id, retry_reason, attempted_at_utc)
         VALUES (?, ?, ?, ?, 'sent', ?, ?, ?, ?)`
      ).run(randomUUID(), msg.id, attemptNumber, adapter.mode || 'sandbox', res.providerMessageId, triggeredByUserId, retryReason, nowUtcIso());
      summary.sent += 1;
    } catch (err) {
      const errMsg = err?.message || 'WhatsApp provider error';
      const exhausted = attemptNumber >= (msg.max_attempts || 3);
      const backoffMinutes = Math.min(60, Math.pow(2, attemptNumber) * 5);
      const nextRetry = new Date(Date.now() + backoffMinutes * 60_000).toISOString();
      db.prepare(
        `UPDATE outbox_messages
         SET status = ?, attempt_count = ?, last_error = ?, next_attempt_at_utc = ?, updated_at_utc = ?
         WHERE id = ?`
      ).run(exhausted ? 'failed' : 'pending', attemptNumber, errMsg, nextRetry, nowUtcIso(), msg.id);
      db.prepare(
        `INSERT INTO delivery_attempts
          (id, outbox_message_id, attempt_number, provider_mode, outcome, error_message, triggered_by_user_id, retry_reason, attempted_at_utc)
         VALUES (?, ?, ?, ?, 'failed', ?, ?, ?, ?)`
      ).run(randomUUID(), msg.id, attemptNumber, adapter.mode || 'sandbox', errMsg, triggeredByUserId, retryReason, nowUtcIso());
      summary.failed += 1;
    }
  }

  return summary;
}

export function listTemplates(db) {
  return db.prepare('SELECT * FROM whatsapp_templates ORDER BY template_key ASC').all().map((t) => ({
    id: t.id,
    templateKey: t.template_key,
    displayName: t.display_name,
    providerTemplateName: t.provider_template_name,
    version: t.version,
    bodyTemplate: t.body_template,
    variables: JSON.parse(t.variables_json || '[]'),
    isApproved: Boolean(t.is_approved),
    updatedAtUtc: t.updated_at_utc,
  }));
}

export function listOutboxMessages(db, { status, limit = 100 } = {}) {
  const where = status ? 'WHERE status = ?' : '';
  const args = status ? [status, limit] : [limit];
  const rows = db
    .prepare(
      `SELECT o.*, m.full_name AS member_name, c.full_name AS contact_name
       FROM outbox_messages o
       LEFT JOIN members m ON m.id = o.recipient_member_id
       LEFT JOIN contacts c ON c.id = o.recipient_contact_id
       ${where}
       ORDER BY o.created_at_utc DESC
       LIMIT ?`
    )
    .all(...args);
  const attStmt = db.prepare(
    'SELECT * FROM delivery_attempts WHERE outbox_message_id = ? ORDER BY attempt_number DESC'
  );
  return rows.map((r) => ({
    id: r.id,
    idempotencyKey: r.idempotency_key,
    templateKey: r.template_key,
    recipientPhone: r.recipient_phone,
    recipientName: r.contact_name || r.member_name || '—',
    variables: JSON.parse(r.variables_json || '{}'),
    status: r.status,
    suppressionReason: r.suppression_reason,
    attemptCount: r.attempt_count,
    maxAttempts: r.max_attempts,
    nextAttemptAtUtc: r.next_attempt_at_utc,
    providerMessageId: r.provider_message_id,
    lastError: r.last_error,
    createdAtUtc: r.created_at_utc,
    attempts: attStmt.all(r.id),
  }));
}

export function manualRetryOutboxMessage(db, { actor, messageId, reason }) {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw new HttpError(400, 'Please provide a reason for retrying this message.');
  }
  const msg = db.prepare('SELECT * FROM outbox_messages WHERE id = ?').get(messageId);
  if (!msg) throw new HttpError(404, 'Outbox message not found.');
  if (!['failed', 'pending'].includes(msg.status)) {
    throw new HttpError(400, `Cannot retry a message with status "${msg.status}".`);
  }
  const now = nowUtcIso();
  withImmediateTransaction(db, () => {
    db.prepare(
      `UPDATE outbox_messages SET status = 'pending', max_attempts = attempt_count + 2, next_attempt_at_utc = ?, updated_at_utc = ? WHERE id = ?`
    ).run(now, now, messageId);
    writeAuditEvent(db, {
      actor,
      action: 'whatsapp.manual_retry',
      entityType: 'outbox_message',
      entityId: messageId,
      reason: cleanReason,
    });
  });
  return { ok: true, id: messageId };
}

export function previewAnnouncementAudience(db, { audienceType = 'active_members', programmeId = null }) {
  let sql = `
    SELECT DISTINCT m.id AS member_id, m.member_code, m.full_name,
      COALESCE(c.id, '') AS contact_id,
      COALESCE(c.full_name, m.full_name) AS recipient_name,
      c.phone,
      COALESCE(c.whatsapp_opt_in, m.whatsapp_opt_in) AS opted_in
    FROM members m
    LEFT JOIN contact_member_relationships r ON r.member_id = m.id AND r.is_primary = 1
    LEFT JOIN contacts c ON c.id = r.contact_id
    WHERE m.status = 'active'
  `;
  const params = [];
  if (audienceType === 'programme' && programmeId) {
    sql += ` AND EXISTS (
      SELECT 1 FROM member_allocations a
      JOIN batches b ON b.id = a.batch_id
      WHERE a.member_id = m.id AND a.status = 'active' AND b.programme_id = ?
    )`;
    params.push(programmeId);
  }
  const all = db.prepare(sql).all(...params);
  const eligible = all.filter((r) => r.opted_in && r.phone);
  const suppressed = all.filter((r) => !r.opted_in || !r.phone);
  return {
    totalMatched: all.length,
    eligibleCount: eligible.length,
    suppressedCount: suppressed.length,
    recipients: all,
  };
}

export function queueAnnouncement(db, { actor, audienceType, programmeId, message }) {
  const text = String(message || '').trim();
  if (text.length < 5) throw new HttpError(400, 'Announcement text is too short.');
  const preview = previewAnnouncementAudience(db, { audienceType, programmeId });
  const batchKey = randomUUID().slice(0, 8);
  let queued = 0;

  withImmediateTransaction(db, () => {
    for (const r of preview.recipients) {
      if (!r.opted_in || !r.phone) continue;
      const res = enqueueOutboxMessage(db, {
        idempotencyKey: `ann:${batchKey}:${r.member_id}`,
        templateKey: 'announcement',
        recipientPhone: r.phone,
        recipientContactId: r.contact_id || null,
        recipientMemberId: r.member_id,
        variables: { message: text },
      });
      if (!res.deduplicated) queued += 1;
    }
    writeAuditEvent(db, {
      actor,
      action: 'whatsapp.announcement_queued',
      entityType: 'announcement',
      entityId: batchKey,
      reason: `Queued to ${queued} opted-in recipients (${preview.suppressedCount} suppressed)`,
      after: { audienceType, programmeId, queued, suppressed: preview.suppressedCount },
    });
  });

  return { batchKey, queued, suppressedCount: preview.suppressedCount };
}

/**
 * Computes candidate attendance reminders for members who missed an eligible session
 * at least `intervalDays` ago (3–5 days) with no later attendance, excluding closures,
 * cancelled sessions, and paused terms.
 * NOTE: Does NOT send while attendance_reminder_sending_enabled is false.
 */
export function getAttendanceReminderCandidates(db, { todayLocal = toIstDateString(), intervalDays = 3 } = {}) {
  const cutoff = addDaysLocal(todayLocal, -Math.max(3, Math.min(5, Number(intervalDays) || 3)));
  const candidates = db
    .prepare(
      `SELECT DISTINCT m.id AS member_id, m.member_code, m.full_name,
         t.id AS term_id, b.name AS batch_name,
         MAX(s.session_date_local) AS last_missed_date
       FROM member_allocations a
       JOIN membership_terms t ON t.id = a.membership_term_id
       JOIN members m ON m.id = a.member_id
       JOIN batches b ON b.id = a.batch_id
       JOIN dated_sessions s ON s.batch_id = a.batch_id
       WHERE a.status = 'active'
         AND t.status = 'active'
         AND m.status = 'active'
         AND s.status = 'scheduled'
         AND s.session_date_local <= ?
         AND s.session_date_local >= a.effective_from_local
         AND s.session_date_local <= a.effective_to_local
         AND NOT EXISTS (
           SELECT 1 FROM closures cl
           WHERE cl.status = 'active'
             AND cl.closure_date_local = s.session_date_local
             AND (cl.resource_id IS NULL OR cl.resource_id = s.resource_id)
         )
         AND NOT EXISTS (
           SELECT 1 FROM attendance_records ar
           WHERE ar.member_id = m.id
             AND ar.status = 'present'
             AND ar.attendance_date_local >= s.session_date_local
         )
       GROUP BY m.id, t.id, b.name`
    )
    .all(cutoff);
  return { cutoffDateLocal: cutoff, intervalDays, sendingEnabled: false, candidates };
}

export function listConsentDirectory(db) {
  return db
    .prepare(
      `SELECT c.id, c.full_name, c.phone, c.email, c.whatsapp_opt_in, c.follow_up_consent, c.consent_updated_at_utc,
         GROUP_CONCAT(m.full_name, ', ') AS linked_members
       FROM contacts c
       LEFT JOIN contact_member_relationships r ON r.contact_id = c.id
       LEFT JOIN members m ON m.id = r.member_id
       GROUP BY c.id
       ORDER BY c.updated_at_utc DESC`
    )
    .all()
    .map((r) => ({
      id: r.id,
      fullName: r.full_name,
      phone: r.phone,
      email: r.email,
      whatsappOptIn: Boolean(r.whatsapp_opt_in),
      followUpConsent: Boolean(r.follow_up_consent),
      consentUpdatedAtUtc: r.consent_updated_at_utc,
      linkedMembers: r.linked_members || '',
    }));
}

export function updateContactConsent(db, { actor, contactId, whatsappOptIn, followUpConsent }) {
  const c = db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId);
  if (!c) throw new HttpError(404, 'Contact not found.');
  const now = nowUtcIso();
  const nextWa = typeof whatsappOptIn === 'boolean' ? (whatsappOptIn ? 1 : 0) : c.whatsapp_opt_in;
  const nextFu = typeof followUpConsent === 'boolean' ? (followUpConsent ? 1 : 0) : c.follow_up_consent;
  db.prepare(
    'UPDATE contacts SET whatsapp_opt_in = ?, follow_up_consent = ?, consent_updated_at_utc = ?, updated_at_utc = ? WHERE id = ?'
  ).run(nextWa, nextFu, now, now, contactId);
  db.prepare(
    `UPDATE members SET whatsapp_opt_in = ?, updated_at_utc = ?
     WHERE id IN (SELECT member_id FROM contact_member_relationships WHERE contact_id = ?)`
  ).run(nextWa, now, contactId);
  writeAuditEvent(db, {
    actor,
    action: 'consent.updated',
    entityType: 'contact',
    entityId: contactId,
    before: { whatsappOptIn: Boolean(c.whatsapp_opt_in), followUpConsent: Boolean(c.follow_up_consent) },
    after: { whatsappOptIn: Boolean(nextWa), followUpConsent: Boolean(nextFu) },
  });
  return { id: contactId, whatsappOptIn: Boolean(nextWa), followUpConsent: Boolean(nextFu) };
}
