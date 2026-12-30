import { randomBytes, randomUUID } from 'node:crypto';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { writeAuditEvent } from './authService.mjs';
import { cancelPendingRemindersForTerm, enqueueOutboxMessage, getMemberPrimaryRecipient } from './whatsappService.mjs';
import { addDaysLocal, isTermActiveOnLocalDate, nowUtcIso, toIstDateString } from '../utils/timezone.mjs';

export function generateOpaquePassToken() {
  return `SWMP-${randomBytes(12).toString('base64url')}`;
}

export function listMembers(db, { user, scope, q, status, batchId, limit = 100, offset = 0 }) {
  const todayLocal = toIstDateString();
  const clauses = ["m.status != 'archived'"];
  const params = [];

  if (scope === 'assigned') {
    if (!user.trainerId) return { total: 0, members: [] };
    clauses.push(`EXISTS (
      SELECT 1 FROM member_allocations ma
      JOIN batches b ON b.id = ma.batch_id
      WHERE ma.member_id = m.id AND ma.status = 'active' AND b.trainer_id = ?
    )`);
    params.push(user.trainerId);
  }
  if (status) {
    clauses.push('m.status = ?');
    params.push(status);
  }
  if (batchId) {
    clauses.push(`EXISTS (SELECT 1 FROM member_allocations ma WHERE ma.member_id = m.id AND ma.status = 'active' AND ma.batch_id = ?)`);
    params.push(batchId);
  }
  if (q) {
    const like = `%${String(q).trim()}%`;
    clauses.push(`(m.full_name LIKE ? OR m.member_code LIKE ? OR EXISTS (
      SELECT 1 FROM contact_member_relationships r JOIN contacts c ON c.id = r.contact_id
      WHERE r.member_id = m.id AND (c.full_name LIKE ? OR c.phone LIKE ?)
    ))`);
    params.push(like, like, like, like);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS cnt FROM members m ${whereSql}`).get(...params)?.cnt || 0;

  const rows = db
    .prepare(
      `SELECT m.*,
         (SELECT c.full_name FROM contact_member_relationships r JOIN contacts c ON c.id = r.contact_id WHERE r.member_id = m.id ORDER BY r.is_primary DESC LIMIT 1) AS primary_contact_name,
         (SELECT c.phone FROM contact_member_relationships r JOIN contacts c ON c.id = r.contact_id WHERE r.member_id = m.id ORDER BY r.is_primary DESC LIMIT 1) AS primary_phone,
         (SELECT t.end_date_local FROM membership_terms t WHERE t.member_id = m.id ORDER BY t.end_date_local DESC LIMIT 1) AS latest_term_end,
         (SELECT t.status FROM membership_terms t WHERE t.member_id = m.id ORDER BY t.end_date_local DESC LIMIT 1) AS latest_term_status,
         (SELECT b.name FROM member_allocations a JOIN batches b ON b.id = a.batch_id WHERE a.member_id = m.id AND a.status = 'active' ORDER BY a.effective_to_local DESC LIMIT 1) AS current_batch_name,
         (SELECT mp.token FROM member_passes mp WHERE mp.member_id = m.id AND mp.status = 'active' LIMIT 1) AS active_pass_token
       FROM members m
       ${whereSql}
       ORDER BY m.member_code ASC
       LIMIT ? OFFSET ?`
    )
    .all(...params, Number(limit), Number(offset));

  return {
    total,
    members: rows.map((r) => ({
      id: r.id,
      memberCode: r.member_code,
      fullName: r.full_name,
      learnerAge: r.learner_age,
      isMinor: Boolean(r.is_minor),
      experienceLevel: r.experience_level,
      status: r.status,
      whatsappOptIn: Boolean(r.whatsapp_opt_in),
      primaryContactName: r.primary_contact_name,
      primaryPhone: r.primary_phone,
      latestTermEnd: r.latest_term_end,
      latestTermStatus:
        r.latest_term_status === 'active' && r.latest_term_end && r.latest_term_end < todayLocal
          ? 'expired'
          : r.latest_term_status,
      currentBatchName: r.current_batch_name,
      activePassToken: r.active_pass_token,
      createdAtUtc: r.created_at_utc,
    })),
  };
}

export function getMemberProfile(db, { memberId, user, scope }) {
  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
  if (!member) throw new HttpError(404, 'Member not found.');

  if (scope === 'assigned') {
    const allowed = user.trainerId && db.prepare(
      `SELECT 1 FROM member_allocations a JOIN batches b ON b.id = a.batch_id
       WHERE a.member_id = ? AND a.status = 'active' AND b.trainer_id = ?`
    ).get(memberId, user.trainerId);
    if (!allowed) throw new HttpError(403, 'Forbidden: member is not in your assigned batch.');
  }

  const relationships = db
    .prepare(
      `SELECT r.id AS rel_id, r.relationship_type, r.is_primary,
         c.id AS contact_id, c.full_name, c.phone, c.email, c.whatsapp_opt_in, c.follow_up_consent
       FROM contact_member_relationships r
       JOIN contacts c ON c.id = r.contact_id
       WHERE r.member_id = ?
       ORDER BY r.is_primary DESC`
    )
    .all(memberId);

  const terms = db
    .prepare(
      `SELECT t.*, p.name AS plan_name, p.programme_id, fv.version_number AS fee_version_number, fv.billing_unit
       FROM membership_terms t
       JOIN plans p ON p.id = t.plan_id
       JOIN fee_versions fv ON fv.id = t.fee_version_id
       WHERE t.member_id = ?
       ORDER BY t.start_date_local DESC, t.created_at_utc DESC`
    )
    .all(memberId);

  const allocations = db
    .prepare(
      `SELECT a.*, b.name AS batch_name, b.slot_group, b.start_time_local, b.end_time_local, tr.display_name AS trainer_name
       FROM member_allocations a
       JOIN batches b ON b.id = a.batch_id
       LEFT JOIN trainers tr ON tr.id = b.trainer_id
       WHERE a.member_id = ?
       ORDER BY a.effective_from_local DESC`
    )
    .all(memberId);

  const passes = db
    .prepare('SELECT id, token, status, issued_at_utc, revoked_at_utc, revoked_reason, replaced_by_pass_id FROM member_passes WHERE member_id = ? ORDER BY issued_at_utc DESC')
    .all(memberId);

  const attendance = db
    .prepare(
      `SELECT ar.*, b.name AS batch_name
       FROM attendance_records ar JOIN batches b ON b.id = ar.batch_id
       WHERE ar.member_id = ? ORDER BY ar.attendance_date_local DESC LIMIT 50`
    )
    .all(memberId);

  // Trainers must NOT see finance data
  let finance = null;
  if (scope !== 'assigned' && (user.isSuperAdmin || user.permissions?.['finance:read'])) {
    const charges = db.prepare('SELECT * FROM charges WHERE member_id = ? ORDER BY created_at_utc DESC').all(memberId);
    const paidStmt = db.prepare(
      `SELECT COALESCE(SUM(pa.amount_minor), 0) AS total
       FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
       WHERE pa.charge_id = ? AND p.status != 'reversed'`
    );
    finance = charges.map((ch) => {
      const paidMinor = paidStmt.get(ch.id)?.total || 0;
      return {
        ...ch,
        paidMinor,
        balanceMinor: Math.max(0, ch.amount_minor - paidMinor),
      };
    });
  }

  return { member, relationships, terms, allocations, passes, attendance, finance };
}

/**
 * Registers a member WITHOUT merging solely by phone number.
 * Supports linking to an existing guardian/payer contact ID so one parent
 * can represent multiple distinct swimmers.
 */
export function registerMember(db, { actor, data }) {
  const fullName = String(data.fullName || '').trim();
  if (fullName.length < 2) throw new HttpError(400, 'Member full name is required.');

  const isMinor = Boolean(data.isMinor) || (data.learnerAge && Number(data.learnerAge) < 18);
  const learnerAge = data.learnerAge ? Number(data.learnerAge) : null;
  const experienceLevel = String(data.experienceLevel || 'Beginner').trim();
  const whatsappOptIn = data.whatsappOptIn === true ? 1 : 0;
  const now = nowUtcIso();

  return withImmediateTransaction(db, () => {
    const count = db.prepare('SELECT COUNT(*) AS cnt FROM members').get()?.cnt || 0;
    const memberId = randomUUID();
    const memberCode = `M-${String(count + 1).padStart(3, '0')}-${randomUUID().slice(0, 3).toUpperCase()}`;

    db.prepare(
      `INSERT INTO members (id, member_code, full_name, date_of_birth_local, learner_age, gender, experience_level, medical_notes, is_minor, status, whatsapp_opt_in, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
    ).run(
      memberId,
      memberCode,
      fullName,
      data.dateOfBirthLocal || null,
      learnerAge,
      data.gender || null,
      experienceLevel,
      data.medicalNotes || null,
      isMinor ? 1 : 0,
      whatsappOptIn,
      now,
      now
    );

    // Link existing contact (e.g., parent representing multiple kids) OR create a new contact record
    let contactId = data.existingContactId || null;
    if (contactId) {
      const exists = db.prepare('SELECT id FROM contacts WHERE id = ?').get(contactId);
      if (!exists) throw new HttpError(404, 'Specified guardian/payer contact not found.');
    } else if (data.guardianName || data.contactNumber) {
      contactId = randomUUID();
      db.prepare(
        `INSERT INTO contacts (id, full_name, phone, email, whatsapp_opt_in, follow_up_consent, consent_updated_at_utc, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
      ).run(
        contactId,
        String(data.guardianName || fullName).trim(),
        String(data.contactNumber || '').trim() || null,
        String(data.email || '').trim() || null,
        whatsappOptIn,
        now,
        now,
        now
      );
    }

    if (contactId) {
      const relType = isMinor ? 'guardian_and_payer' : (data.relationshipType || 'self');
      db.prepare(
        `INSERT INTO contact_member_relationships (id, contact_id, member_id, relationship_type, is_primary, created_at_utc)
         VALUES (?, ?, ?, ?, 1, ?)`
      ).run(randomUUID(), contactId, memberId, relType, now);
    }

    // Issue individual opaque revocable QR pass
    const passId = randomUUID();
    const passToken = generateOpaquePassToken();
    db.prepare(
      `INSERT INTO member_passes (id, member_id, token, status, issued_at_utc, issued_by)
       VALUES (?, ?, ?, 'active', ?, ?)`
    ).run(passId, memberId, passToken, now, actor.id);

    writeAuditEvent(db, {
      actor,
      action: 'member.registered',
      entityType: 'member',
      entityId: memberId,
      reason: `Registered ${memberCode}`,
      after: { memberCode, fullName, isMinor, contactId },
    });

    return { id: memberId, memberCode, fullName, contactId, passId, passToken };
  });
}

export function listContacts(db, { q } = {}) {
  const like = q ? `%${String(q).trim()}%` : null;
  const rows = like
    ? db.prepare('SELECT id, full_name, phone, email, whatsapp_opt_in FROM contacts WHERE full_name LIKE ? OR phone LIKE ? OR email LIKE ? ORDER BY full_name ASC LIMIT 50').all(like, like, like)
    : db.prepare('SELECT id, full_name, phone, email, whatsapp_opt_in FROM contacts ORDER BY created_at_utc DESC LIMIT 50').all();
  return rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    phone: r.phone,
    email: r.email,
    whatsappOptIn: Boolean(r.whatsapp_opt_in),
  }));
}

/**
 * Concurrency-safe atomic enrolment:
 *  - Uses BEGIN IMMEDIATE to lock the database against concurrent last-seat races
 *  - Checks batch capacity on effective date range -> throws 409 if full
 *  - Snapshots approved fee version amount/terms onto membership_term (immutable history)
 *  - Creates member_allocation, charge, active QR pass (if none), and welcome outbox message
 */
export function enrollMember(db, {
  actor,
  memberId,
  planId,
  feeVersionId = null,
  batchId,
  startDateLocal = toIstDateString(),
  payerContactId = null,
  exceptionReason = null,
  isRenewal = false,
  previousTermId = null,
}) {
  const now = nowUtcIso();

  return withImmediateTransaction(db, () => {
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
    if (!member) throw new HttpError(404, 'Member not found.');
    const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId);
    if (!plan) throw new HttpError(404, 'Membership plan not found.');
    const batch = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId);
    if (!batch || batch.status !== 'active') throw new HttpError(400, 'Selected batch is not active.');

    const feeVersion = feeVersionId
      ? db.prepare("SELECT * FROM fee_versions WHERE id = ? AND approval_status = 'approved'").get(feeVersionId)
      : db.prepare(
          `SELECT * FROM fee_versions
           WHERE plan_id = ? AND approval_status = 'approved' AND effective_from_local <= ?
           ORDER BY effective_from_local DESC, version_number DESC LIMIT 1`
        ).get(plan.id, startDateLocal);
    if (!feeVersion) {
      throw new HttpError(400, 'No approved fee version is available for this plan.');
    }

    const endDateLocal = addDaysLocal(startDateLocal, plan.duration_days - 1);

    // Check overlapping active seat count in batch under immediate write lock
    const activeInBatch = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM member_allocations
         WHERE batch_id = ? AND status = 'active'
           AND effective_from_local <= ? AND effective_to_local >= ?`
      )
      .get(batch.id, endDateLocal, startDateLocal)?.cnt || 0;

    // Exclude the member's own previous allocation when renewing into the same batch
    const alreadyInBatch = db
      .prepare(
        `SELECT id FROM member_allocations
         WHERE member_id = ? AND batch_id = ? AND status = 'active'
           AND effective_from_local <= ? AND effective_to_local >= ?`
      )
      .get(member.id, batch.id, endDateLocal, startDateLocal);

    if (!alreadyInBatch && activeInBatch >= batch.capacity) {
      throw new HttpError(409, `Batch "${batch.name}" is full (${activeInBatch}/${batch.capacity}). Seat could not be reserved.`);
    }

    // If renewing, mark previous term as 'renewed' and cancel stale expiry reminders
    if (isRenewal && previousTermId) {
      db.prepare("UPDATE membership_terms SET status = 'renewed', updated_at_utc = ? WHERE id = ?").run(now, previousTermId);
      db.prepare("UPDATE member_allocations SET status = 'ended' WHERE membership_term_id = ? AND status = 'active'").run(previousTermId);
      cancelPendingRemindersForTerm(db, previousTermId, 'Member renewed membership term');
    }

    const recipient = payerContactId
      ? db.prepare('SELECT id AS contact_id, phone, whatsapp_opt_in FROM contacts WHERE id = ?').get(payerContactId)
      : getMemberPrimaryRecipient(db, member.id);

    const termId = randomUUID();
    db.prepare(
      `INSERT INTO membership_terms
        (id, member_id, plan_id, fee_version_id, payer_contact_id, agreed_amount_minor, currency,
         agreed_terms_snapshot, start_date_local, end_date_local, previous_term_id, status,
         exception_reason, approved_by, created_by, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
    ).run(
      termId,
      member.id,
      plan.id,
      feeVersion.id,
      recipient?.contact_id || null,
      feeVersion.amount_minor,
      plan.terms_summary || '',
      startDateLocal,
      endDateLocal,
      previousTermId,
      exceptionReason,
      exceptionReason ? actor.id : null,
      actor.id,
      now,
      now
    );

    const allocId = randomUUID();
    db.prepare(
      `INSERT INTO member_allocations
        (id, member_id, membership_term_id, batch_id, effective_from_local, effective_to_local, status, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
    ).run(allocId, member.id, termId, batch.id, startDateLocal, endDateLocal, now);

    // Ensure an active opaque QR pass exists for the swimmer
    let activePass = db
      .prepare("SELECT id, token FROM member_passes WHERE member_id = ? AND status = 'active' LIMIT 1")
      .get(member.id);
    if (!activePass) {
      const passId = randomUUID();
      const token = generateOpaquePassToken();
      db.prepare(
        `INSERT INTO member_passes (id, member_id, token, status, issued_at_utc, issued_by)
         VALUES (?, ?, ?, 'active', ?, ?)`
      ).run(passId, member.id, token, now, actor.id);
      activePass = { id: passId, token };
    }

    // Create charge linked to term & snapshotted fee version
    const chargeId = randomUUID();
    const chargeNo = `CHG-${new Date().getFullYear()}-${chargeId.slice(0, 6).toUpperCase()}`;
    db.prepare(
      `INSERT INTO charges
        (id, charge_number, member_id, payer_contact_id, membership_term_id, fee_version_id,
         description, amount_minor, currency, due_date_local, status, created_by, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, 'open', ?, ?, ?)`
    ).run(
      chargeId,
      chargeNo,
      member.id,
      recipient?.contact_id || null,
      termId,
      feeVersion.id,
      `${plan.name} (${startDateLocal} to ${endDateLocal})`,
      feeVersion.amount_minor,
      startDateLocal,
      actor.id,
      now,
      now
    );

    // Queue welcome or renewal WhatsApp message transactionally
    const templateKey = isRenewal ? 'membership_renewal' : 'welcome';
    enqueueOutboxMessage(db, {
      idempotencyKey: `${templateKey}:${termId}`,
      templateKey,
      recipientPhone: recipient?.phone || null,
      recipientContactId: recipient?.contact_id || null,
      recipientMemberId: member.id,
      relatedTermId: termId,
      relatedChargeId: chargeId,
      variables: {
        memberName: member.full_name,
        planName: plan.name,
        expiryDate: endDateLocal,
      },
    });

    writeAuditEvent(db, {
      actor,
      action: isRenewal ? 'membership.renewed' : 'membership.enrolled',
      entityType: 'membership_term',
      entityId: termId,
      reason: exceptionReason || `${isRenewal ? 'Renewed' : 'Enrolled'} in ${batch.name}`,
      after: { memberId, batchId, startDateLocal, endDateLocal, amountMinor: feeVersion.amount_minor, chargeNo },
    });

    return {
      termId,
      allocationId: allocId,
      chargeId,
      chargeNumber: chargeNo,
      passToken: activePass.token,
      startDateLocal,
      endDateLocal,
      agreedAmountMinor: feeVersion.amount_minor,
      isActiveToday: isTermActiveOnLocalDate(startDateLocal, endDateLocal, toIstDateString()),
    };
  });
}

export function renewMembership(db, { actor, previousTermId, batchId = null, startDateLocal = null }) {
  const prev = db.prepare('SELECT * FROM membership_terms WHERE id = ?').get(previousTermId);
  if (!prev) throw new HttpError(404, 'Previous membership term not found.');
  const prevAlloc = db
    .prepare('SELECT batch_id FROM member_allocations WHERE membership_term_id = ? ORDER BY effective_to_local DESC LIMIT 1')
    .get(previousTermId);
  const nextBatch = batchId || prevAlloc?.batch_id;
  if (!nextBatch) throw new HttpError(400, 'Please select a batch for renewal.');
  const todayLocal = toIstDateString();
  const nextStart = startDateLocal || (prev.end_date_local >= todayLocal ? addDaysLocal(prev.end_date_local, 1) : todayLocal);

  return enrollMember(db, {
    actor,
    memberId: prev.member_id,
    planId: prev.plan_id,
    batchId: nextBatch,
    startDateLocal: nextStart,
    payerContactId: prev.payer_contact_id,
    isRenewal: true,
    previousTermId: prev.id,
  });
}
