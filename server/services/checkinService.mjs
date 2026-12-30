import { randomUUID } from 'node:crypto';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { writeAuditEvent } from './authService.mjs';
import { generateOpaquePassToken } from './memberService.mjs';
import { ensureDatedSessionForBatch } from './capacityService.mjs';
import { enqueueOutboxMessage, getMemberPrimaryRecipient } from './whatsappService.mjs';
import { isTermActiveOnLocalDate, nowUtcIso, toIstDateString, toIstTimeString } from '../utils/timezone.mjs';

export function replaceMemberPass(db, { actor, memberId, reason = 'Lost or reissued pass' }) {
  const member = db.prepare('SELECT id, full_name FROM members WHERE id = ?').get(memberId);
  if (!member) throw new HttpError(404, 'Member not found.');
  const now = nowUtcIso();
  const newPassId = randomUUID();
  const newToken = generateOpaquePassToken();

  withImmediateTransaction(db, () => {
    const oldPasses = db
      .prepare("SELECT id FROM member_passes WHERE member_id = ? AND status = 'active'")
      .all(memberId);

    db.prepare(
      `INSERT INTO member_passes (id, member_id, token, status, issued_at_utc, issued_by)
       VALUES (?, ?, ?, 'active', ?, ?)`
    ).run(newPassId, memberId, newToken, now, actor.id);

    for (const op of oldPasses) {
      db.prepare(
        `UPDATE member_passes SET status = 'replaced', revoked_at_utc = ?, revoked_reason = ?, replaced_by_pass_id = ? WHERE id = ?`
      ).run(now, reason, newPassId, op.id);
    }

    writeAuditEvent(db, {
      actor,
      action: 'pass.replaced',
      entityType: 'member_pass',
      entityId: newPassId,
      reason,
      after: { memberId, revokedCount: oldPasses.length },
    });
  });

  return { passId: newPassId, token: newToken, memberId };
}

export function revokeMemberPass(db, { actor, passId, reason = 'Revoked by staff' }) {
  const pass = db.prepare('SELECT * FROM member_passes WHERE id = ?').get(passId);
  if (!pass) throw new HttpError(404, 'Pass not found.');
  const now = nowUtcIso();
  db.prepare(
    `UPDATE member_passes SET status = 'revoked', revoked_at_utc = ?, revoked_reason = ? WHERE id = ?`
  ).run(now, reason, passId);
  writeAuditEvent(db, {
    actor,
    action: 'pass.revoked',
    entityType: 'member_pass',
    entityId: passId,
    reason,
  });
  return { ok: true, passId, status: 'revoked' };
}

/**
 * Validated QR check-in flow (Blueprint page 6):
 *   01 Scan -> 02 Validate -> 03 Decide -> 04 Record (atomic attendance + outbox) -> 05 Notify
 * Guarantees:
 *   - Every scan writes an immutable `scan_attempts` row.
 *   - Only an accepted scan writes `attendance_records` (UNIQUE member_id + dated_session_id).
 *   - Rejected, expired, inactive, revoked/replaced, wrong-batch, and duplicate scans NEVER create automatic attendance or duplicate WhatsApp messages.
 */
export function scanPass(db, {
  actor,
  scope = 'all',
  token,
  datedSessionId = null,
  batchId = null,
  scanTimeIso = nowUtcIso(),
}) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) throw new HttpError(400, 'Please scan or enter a QR pass token.');

  const localDate = toIstDateString(scanTimeIso);
  const localTime = toIstTimeString(scanTimeIso);
  const tokenPrefix = cleanToken.slice(0, 14);

  return withImmediateTransaction(db, () => {
    const pass = db.prepare('SELECT * FROM member_passes WHERE token = ?').get(cleanToken);

    const recordAttempt = ({
      passId = null,
      memberId = null,
      sessionId = datedSessionId,
      targetBatchId = batchId,
      statusSnapshot = 'unknown',
      outcome,
      reason,
      needsReview = 0,
    }) => {
      const attemptId = randomUUID();
      db.prepare(
        `INSERT INTO scan_attempts
          (id, pass_token_prefix, pass_id, member_id, dated_session_id, batch_id, scanned_at_utc,
           local_date, local_time, membership_status_snapshot, outcome, reason, needs_review, scanned_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        attemptId, tokenPrefix, passId, memberId, sessionId, targetBatchId,
        scanTimeIso, localDate, localTime, statusSnapshot, outcome, reason, needsReview, actor.id
      );
      return attemptId;
    };

    // Unknown / revoked / replaced pass
    if (!pass || pass.status !== 'active') {
      const attemptId = recordAttempt({
        passId: pass?.id || null,
        memberId: pass?.member_id || null,
        statusSnapshot: pass ? pass.status : 'unknown',
        outcome: 'unknown_or_replaced',
        reason: pass ? `Pass ${pass.status}: ${pass.revoked_reason || 'replaced'}` : 'Pass token not recognised',
        needsReview: 0,
      });
      return {
        attemptId,
        outcome: 'unknown_or_replaced',
        displayMessage: 'Pass unavailable',
        detail: pass ? `This pass has been ${pass.status}. Please use manual staff lookup.` : 'Unknown QR pass. Offer manual lookup.',
        attendanceCreated: false,
      };
    }

    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(pass.member_id);
    if (!member || member.status !== 'active') {
      const attemptId = recordAttempt({
        passId: pass.id,
        memberId: pass.member_id,
        statusSnapshot: member?.status || 'inactive',
        outcome: 'inactive_flagged',
        reason: `Member profile is ${member?.status || 'missing'}`,
        needsReview: 1,
      });
      return {
        attemptId,
        outcome: 'inactive_flagged',
        member: member ? { id: member.id, memberCode: member.member_code, fullName: member.full_name, status: member.status } : null,
        displayMessage: 'Flagged for review — inactive member',
        attendanceCreated: false,
      };
    }

    // Resolve current membership term using exact IST local date boundary
    const terms = db
      .prepare('SELECT * FROM membership_terms WHERE member_id = ? ORDER BY end_date_local DESC, created_at_utc DESC')
      .all(member.id);
    const activeTerm = terms.find(
      (t) => t.status === 'active' && isTermActiveOnLocalDate(t.start_date_local, t.end_date_local, localDate)
    );
    const latestTerm = terms[0] || null;

    if (!activeTerm) {
      const snap = latestTerm ? (latestTerm.end_date_local < localDate ? 'expired' : latestTerm.status) : 'no_term';
      const outcome = snap === 'expired' ? 'expired_flagged' : 'inactive_flagged';
      const attemptId = recordAttempt({
        passId: pass.id,
        memberId: member.id,
        statusSnapshot: snap,
        outcome,
        reason: latestTerm ? `Latest term ended ${latestTerm.end_date_local} (${snap})` : 'No active membership term found',
        needsReview: 1,
      });
      return {
        attemptId,
        outcome,
        member: { id: member.id, memberCode: member.member_code, fullName: member.full_name },
        latestTermEnd: latestTerm?.end_date_local || null,
        displayMessage: outcome === 'expired_flagged' ? `Expired (${latestTerm?.end_date_local}) — flagged for review` : 'No active term — flagged for review',
        attendanceCreated: false,
      };
    }

    // Resolve target dated session
    let session = datedSessionId
      ? db.prepare('SELECT ds.*, b.name AS batch_name, b.trainer_id AS batch_trainer_id FROM dated_sessions ds JOIN batches b ON b.id = ds.batch_id WHERE ds.id = ?').get(datedSessionId)
      : null;

    if (!session && batchId) {
      const created = ensureDatedSessionForBatch(db, batchId, localDate);
      const b = db.prepare('SELECT name, trainer_id FROM batches WHERE id = ?').get(batchId);
      session = { ...created, batch_name: b?.name, batch_trainer_id: b?.trainer_id };
    }

    // Resolve member's active batch allocation for today
    const activeAlloc = db
      .prepare(
        `SELECT a.*, b.name AS batch_name
         FROM member_allocations a JOIN batches b ON b.id = a.batch_id
         WHERE a.member_id = ? AND a.membership_term_id = ? AND a.status = 'active'
           AND a.effective_from_local <= ? AND a.effective_to_local >= ?
         ORDER BY a.effective_to_local DESC LIMIT 1`
      )
      .get(member.id, activeTerm.id, localDate, localDate);

    if (!session && activeAlloc) {
      const created = ensureDatedSessionForBatch(db, activeAlloc.batch_id, localDate);
      session = { ...created, batch_name: activeAlloc.batch_name };
    }

    if (!session) {
      const attemptId = recordAttempt({
        passId: pass.id,
        memberId: member.id,
        statusSnapshot: 'active',
        outcome: 'wrong_batch',
        reason: 'No scheduled session or active batch allocation for today.',
        needsReview: 1,
      });
      return {
        attemptId,
        outcome: 'wrong_batch',
        member: { id: member.id, memberCode: member.member_code, fullName: member.full_name },
        displayMessage: 'No scheduled batch allocation — flagged for review',
        attendanceCreated: false,
      };
    }

    // Enforce trainer row scope
    if (scope === 'assigned' && session.trainer_id !== actor.trainerId) {
      throw new HttpError(403, 'Forbidden: trainers may only scan check-ins for their assigned sessions.');
    }

    // Verify member is allocated to the scanned batch
    const matchingAlloc = db
      .prepare(
        `SELECT a.* FROM member_allocations a
         WHERE a.member_id = ? AND a.batch_id = ? AND a.status = 'active'
           AND a.effective_from_local <= ? AND a.effective_to_local >= ?`
      )
      .get(member.id, session.batch_id, localDate, localDate);

    if (!matchingAlloc) {
      const attemptId = recordAttempt({
        passId: pass.id,
        memberId: member.id,
        sessionId: session.id,
        targetBatchId: session.batch_id,
        statusSnapshot: 'active',
        outcome: 'wrong_batch',
        reason: `Member is allocated to ${activeAlloc?.batch_name || 'no batch'}, not ${session.batch_name}.`,
        needsReview: 1,
      });
      return {
        attemptId,
        outcome: 'wrong_batch',
        member: { id: member.id, memberCode: member.member_code, fullName: member.full_name },
        displayMessage: `Wrong batch (${session.batch_name}) — flagged for review`,
        attendanceCreated: false,
      };
    }

    // Duplicate scan check: preserve diagnostic attempt, do NOT inflate attendance or send duplicate message
    const existingAtt = db
      .prepare('SELECT id, check_in_at_utc FROM attendance_records WHERE member_id = ? AND dated_session_id = ?')
      .get(member.id, session.id);
    if (existingAtt) {
      const priorTime = toIstTimeString(existingAtt.check_in_at_utc);
      const attemptId = recordAttempt({
        passId: pass.id,
        memberId: member.id,
        sessionId: session.id,
        targetBatchId: session.batch_id,
        statusSnapshot: 'active',
        outcome: 'duplicate',
        reason: `Already checked in at ${priorTime} IST`,
        needsReview: 0,
      });
      return {
        attemptId,
        outcome: 'duplicate',
        member: { id: member.id, memberCode: member.member_code, fullName: member.full_name },
        batchName: session.batch_name,
        priorCheckInTime: priorTime,
        displayMessage: `Already checked in at ${priorTime} IST`,
        attendanceCreated: false,
      };
    }

    // Valid pass -> commit scan attempt + attendance + WhatsApp outbox in ONE transaction
    const attemptId = recordAttempt({
      passId: pass.id,
      memberId: member.id,
      sessionId: session.id,
      targetBatchId: session.batch_id,
      statusSnapshot: 'active',
      outcome: 'accepted',
      reason: 'Valid pass & active allocation',
      needsReview: 0,
    });

    const attendanceId = randomUUID();
    db.prepare(
      `INSERT INTO attendance_records
        (id, member_id, dated_session_id, batch_id, membership_term_id, scan_attempt_id,
         attendance_date_local, check_in_at_utc, status, source, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'present', 'qr_scan', ?)`
    ).run(attendanceId, member.id, session.id, session.batch_id, activeTerm.id, attemptId, localDate, scanTimeIso, actor.id);

    const plan = db.prepare('SELECT name FROM plans WHERE id = ?').get(activeTerm.plan_id);
    const recipient = getMemberPrimaryRecipient(db, member.id);

    // Enqueue check-in notification transactionally (idempotent by member+session)
    enqueueOutboxMessage(db, {
      idempotencyKey: `checkin:${member.id}:${session.id}`,
      templateKey: 'checkin_confirmed',
      recipientPhone: recipient?.phone || null,
      recipientContactId: recipient?.contact_id || null,
      recipientMemberId: member.id,
      relatedTermId: activeTerm.id,
      variables: {
        memberName: member.full_name,
        planName: plan?.name || session.batch_name,
        checkInTime: `${localDate} ${localTime} IST`,
      },
    });

    return {
      attemptId,
      attendanceId,
      outcome: 'accepted',
      member: { id: member.id, memberCode: member.member_code, fullName: member.full_name },
      batchName: session.batch_name,
      termEndDate: activeTerm.end_date_local,
      checkInTimeLocal: `${localTime} IST`,
      displayMessage: `Checked in — ${member.full_name}`,
      attendanceCreated: true,
    };
  });
}

export function resolveScanAttempt(db, { actor, attemptId, decision, reason, datedSessionId = null }) {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw new HttpError(400, 'A reason is required for manual check-in review or override.');
  }
  const now = nowUtcIso();
  return withImmediateTransaction(db, () => {
    const attempt = db.prepare('SELECT * FROM scan_attempts WHERE id = ?').get(attemptId);
    if (!attempt) throw new HttpError(404, 'Scan attempt not found.');

    if (decision === 'approve_override') {
      const targetSessId = datedSessionId || attempt.dated_session_id;
      if (!attempt.member_id || !targetSessId) {
        throw new HttpError(400, 'Member and session are required for override admission.');
      }
      const sess = db.prepare('SELECT * FROM dated_sessions WHERE id = ?').get(targetSessId);
      if (!sess) throw new HttpError(404, 'Target session not found.');

      db.prepare(
        `UPDATE scan_attempts SET outcome = 'override_accepted', needs_review = 0, reviewed_by = ?, reviewed_at_utc = ?, review_note = ? WHERE id = ?`
      ).run(actor.id, now, cleanReason, attemptId);

      const exists = db
        .prepare('SELECT id FROM attendance_records WHERE member_id = ? AND dated_session_id = ?')
        .get(attempt.member_id, targetSessId);
      if (!exists) {
        db.prepare(
          `INSERT INTO attendance_records
            (id, member_id, dated_session_id, batch_id, scan_attempt_id, attendance_date_local, check_in_at_utc, status, source, recorded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'present', 'manual_override', ?)`
        ).run(randomUUID(), attempt.member_id, targetSessId, sess.batch_id, attemptId, sess.session_date_local, now, actor.id);
      }

      writeAuditEvent(db, {
        actor,
        action: 'checkin.override_accepted',
        entityType: 'scan_attempt',
        entityId: attemptId,
        reason: cleanReason,
      });
      return { ok: true, outcome: 'override_accepted' };
    }

    db.prepare(
      `UPDATE scan_attempts SET outcome = 'denied', needs_review = 0, reviewed_by = ?, reviewed_at_utc = ?, review_note = ? WHERE id = ?`
    ).run(actor.id, now, cleanReason, attemptId);
    writeAuditEvent(db, {
      actor,
      action: 'checkin.denied',
      entityType: 'scan_attempt',
      entityId: attemptId,
      reason: cleanReason,
    });
    return { ok: true, outcome: 'denied' };
  });
}

export function correctAttendance(db, { actor, attendanceId, newStatus, reason }) {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) throw new HttpError(400, 'A reason is required to correct attendance.');
  if (!['present', 'excused', 'corrected_absent'].includes(newStatus)) {
    throw new HttpError(400, 'Invalid attendance status.');
  }
  const rec = db.prepare('SELECT * FROM attendance_records WHERE id = ?').get(attendanceId);
  if (!rec) throw new HttpError(404, 'Attendance record not found.');
  const now = nowUtcIso();
  db.prepare(
    `UPDATE attendance_records
     SET previous_status = status, status = ?, correction_reason = ?, corrected_by = ?, corrected_at_utc = ?
     WHERE id = ?`
  ).run(newStatus, cleanReason, actor.id, now, attendanceId);
  writeAuditEvent(db, {
    actor,
    action: 'attendance.corrected',
    entityType: 'attendance_record',
    entityId: attendanceId,
    reason: cleanReason,
    before: { status: rec.status },
    after: { status: newStatus },
  });
  return { ok: true, id: attendanceId, previousStatus: rec.status, status: newStatus };
}

export function getCheckinDeskData(db, { user, scope, dateLocal = toIstDateString() }) {
  const scanClauses = ['sa.local_date = ?'];
  const scanParams = [dateLocal];
  const revClauses = ['sa.needs_review = 1'];
  const revParams = [];

  if (scope === 'assigned') {
    if (!user.trainerId) return { dateLocal, recentScans: [], reviewQueue: [], acceptedAttendance: [], todaySessions: [] };
    scanClauses.push('b.trainer_id = ?');
    scanParams.push(user.trainerId);
    revClauses.push('b.trainer_id = ?');
    revParams.push(user.trainerId);
  }

  const recentScans = db
    .prepare(
      `SELECT sa.*, m.full_name AS member_name, m.member_code, b.name AS batch_name, u.full_name AS scanned_by_name
       FROM scan_attempts sa
       LEFT JOIN members m ON m.id = sa.member_id
       LEFT JOIN batches b ON b.id = sa.batch_id
       LEFT JOIN users u ON u.id = sa.scanned_by
       WHERE ${scanClauses.join(' AND ')}
       ORDER BY sa.scanned_at_utc DESC LIMIT 100`
    )
    .all(...scanParams);

  const reviewQueue = db
    .prepare(
      `SELECT sa.*, m.full_name AS member_name, m.member_code, b.name AS batch_name
       FROM scan_attempts sa
       LEFT JOIN members m ON m.id = sa.member_id
       LEFT JOIN batches b ON b.id = sa.batch_id
       WHERE ${revClauses.join(' AND ')}
       ORDER BY sa.scanned_at_utc DESC LIMIT 100`
    )
    .all(...revParams);

  const attClauses = ['ar.attendance_date_local = ?'];
  const attParams = [dateLocal];
  if (scope === 'assigned') {
    attClauses.push('b.trainer_id = ?');
    attParams.push(user.trainerId);
  }

  const acceptedAttendance = db
    .prepare(
      `SELECT ar.*, m.full_name AS member_name, m.member_code, b.name AS batch_name
       FROM attendance_records ar
       JOIN members m ON m.id = ar.member_id
       JOIN batches b ON b.id = ar.batch_id
       WHERE ${attClauses.join(' AND ')}
       ORDER BY ar.check_in_at_utc DESC`
    )
    .all(...attParams);

  const sessClauses = ["ds.session_date_local = ?", "ds.status = 'scheduled'"];
  const sessParams = [dateLocal];
  if (scope === 'assigned') {
    sessClauses.push('ds.trainer_id = ?');
    sessParams.push(user.trainerId);
  }
  const todaySessions = db
    .prepare(
      `SELECT ds.*, b.name AS batch_name, b.code AS batch_code, b.slot_group, p.short_title AS programme_name
       FROM dated_sessions ds
       JOIN batches b ON b.id = ds.batch_id
       JOIN programmes p ON p.id = b.programme_id
       WHERE ${sessClauses.join(' AND ')}
       ORDER BY ds.start_time_local ASC`
    )
    .all(...sessParams);

  return { dateLocal, recentScans, reviewQueue, acceptedAttendance, todaySessions };
}
