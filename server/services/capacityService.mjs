import { randomUUID } from 'node:crypto';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { writeAuditEvent } from './authService.mjs';
import { bumpPublicContentVersion } from './publicService.mjs';
import { expireProvisionalHolds } from '../worker/outboxWorker.mjs';
import { addDaysLocal, istLocalToUtcIso, nowUtcIso, timeRangesOverlap, toIstDateString } from '../utils/timezone.mjs';

export function listProgrammesAndPlans(db) {
  const programmes = db.prepare('SELECT * FROM programmes ORDER BY sort_order ASC, short_title ASC').all();
  const plans = db.prepare('SELECT * FROM plans ORDER BY created_at_utc ASC').all();
  const feeVersions = db
    .prepare(
      `SELECT fv.*, u.full_name AS approved_by_name
       FROM fee_versions fv LEFT JOIN users u ON u.id = fv.approved_by
       ORDER BY fv.version_number DESC`
    )
    .all();

  return programmes.map((p) => ({
    id: p.id,
    sourceCode: p.source_code,
    shortTitle: p.short_title,
    title: p.title,
    subtitleTagline: p.subtitle_tagline,
    discoverySummary: p.discovery_summary,
    descriptionParagraphs: JSON.parse(p.description_json || '[]'),
    audienceLabel: p.audience_label,
    levelLabel: p.level_label,
    suitabilityNotes: p.suitability_notes,
    requiresCoachAssessment: Boolean(p.requires_coach_assessment),
    isPublished: Boolean(p.is_published),
    feePolicy: p.fee_policy,
    contentVersion: p.content_version,
    plans: plans
      .filter((pl) => pl.programme_id === p.id)
      .map((pl) => ({
        id: pl.id,
        name: pl.name,
        durationDays: pl.duration_days,
        sessionsPerWeek: pl.sessions_per_week,
        coachingFormat: pl.coaching_format,
        renewalRule: pl.renewal_rule,
        termsSummary: pl.terms_summary,
        status: pl.status,
        feeVersions: feeVersions
          .filter((fv) => fv.plan_id === pl.id)
          .map((fv) => ({
            id: fv.id,
            versionNumber: fv.version_number,
            amountMinor: fv.amount_minor,
            amountInr: fv.amount_minor / 100,
            currency: fv.currency,
            billingUnit: fv.billing_unit,
            effectiveFromLocal: fv.effective_from_local,
            effectiveToLocal: fv.effective_to_local,
            isPublic: Boolean(fv.is_public),
            approvalStatus: fv.approval_status,
            approvedByName: fv.approved_by_name,
            notes: fv.notes,
          })),
      })),
  }));
}

export function updateProgramme(db, { actor, programmeId, patch }) {
  const prog = db.prepare('SELECT * FROM programmes WHERE id = ?').get(programmeId);
  if (!prog) throw new HttpError(404, 'Programme not found.');
  const now = nowUtcIso();
  const nextFeePolicy = patch.feePolicy && actor.isSuperAdmin ? patch.feePolicy : prog.fee_policy;
  const nextPublished = typeof patch.isPublished === 'boolean' && actor.isSuperAdmin
    ? (patch.isPublished ? 1 : 0)
    : prog.is_published;

  withImmediateTransaction(db, () => {
    db.prepare(
      `UPDATE programmes
       SET level_label = ?, suitability_notes = ?, discovery_summary = ?, is_published = ?, fee_policy = ?,
           content_version = content_version + 1, updated_by = ?, updated_at_utc = ?
       WHERE id = ?`
    ).run(
      patch.levelLabel ?? prog.level_label,
      patch.suitabilityNotes ?? prog.suitability_notes,
      patch.discoverySummary ?? prog.discovery_summary,
      nextPublished,
      nextFeePolicy,
      actor.id,
      now,
      programmeId
    );
    bumpPublicContentVersion(db);
    writeAuditEvent(db, {
      actor,
      action: 'programme.updated',
      entityType: 'programme',
      entityId: programmeId,
      before: { feePolicy: prog.fee_policy, isPublished: Boolean(prog.is_published) },
      after: { feePolicy: nextFeePolicy, isPublished: Boolean(nextPublished) },
    });
  });

  return listProgrammesAndPlans(db).find((p) => p.id === programmeId);
}

export function createFeeVersion(db, { actor, planId, amountInr, billingUnit = 'per month', effectiveFromLocal = toIstDateString(), isPublic = false, notes = '' }) {
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId);
  if (!plan) throw new HttpError(404, 'Plan not found.');
  const amountMinor = Math.round(Number(amountInr) * 100);
  if (!Number.isInteger(amountMinor) || amountMinor < 0) {
    throw new HttpError(400, 'Please enter a valid positive INR fee amount.');
  }
  const maxVer = db.prepare('SELECT COALESCE(MAX(version_number), 0) AS mv FROM fee_versions WHERE plan_id = ?').get(planId)?.mv || 0;
  const id = randomUUID();
  const now = nowUtcIso();

  // Only Super Admin may propose already-public approved versions; Admin/Content always enter 'proposed'
  const approvalStatus = 'proposed';
  db.prepare(
    `INSERT INTO fee_versions
      (id, plan_id, version_number, amount_minor, currency, billing_unit, effective_from_local, is_public, approval_status, proposed_by, notes, created_at_utc)
     VALUES (?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, planId, maxVer + 1, amountMinor, billingUnit, effectiveFromLocal, isPublic ? 1 : 0, approvalStatus, actor.id, notes, now);

  writeAuditEvent(db, {
    actor,
    action: 'fee_version.proposed',
    entityType: 'fee_version',
    entityId: id,
    reason: notes || `Proposed v${maxVer + 1}`,
    after: { planId, versionNumber: maxVer + 1, amountMinor, isPublic: Boolean(isPublic) },
  });
  return { id, versionNumber: maxVer + 1, amountMinor, approvalStatus };
}

export function approveFeeVersion(db, { actor, feeVersionId, makePublic = false }) {
  if (!actor.isSuperAdmin) {
    throw new HttpError(403, 'Only Super Admin may approve and publish fee versions.');
  }
  const fv = db.prepare('SELECT * FROM fee_versions WHERE id = ?').get(feeVersionId);
  if (!fv) throw new HttpError(404, 'Fee version not found.');
  const now = nowUtcIso();

  withImmediateTransaction(db, () => {
    db.prepare(
      `UPDATE fee_versions SET approval_status = 'approved', is_public = ?, approved_by = ?, approved_at_utc = ? WHERE id = ?`
    ).run(makePublic ? 1 : fv.is_public, actor.id, now, feeVersionId);
    if (makePublic) {
      const plan = db.prepare('SELECT programme_id FROM plans WHERE id = ?').get(fv.plan_id);
      if (plan) {
        db.prepare("UPDATE programmes SET fee_policy = 'public_approved', content_version = content_version + 1, updated_at_utc = ? WHERE id = ?").run(
          now, plan.programme_id
        );
      }
    }
    bumpPublicContentVersion(db);
    writeAuditEvent(db, {
      actor,
      action: 'fee_version.approved',
      entityType: 'fee_version',
      entityId: feeVersionId,
      after: { approvalStatus: 'approved', makePublic },
    });
  });

  return { ok: true, id: feeVersionId, approvalStatus: 'approved', isPublic: Boolean(makePublic || fv.is_public) };
}

export function listResourcesAndTrainers(db) {
  const resources = db.prepare('SELECT * FROM pool_resources ORDER BY code ASC').all();
  const trainers = db.prepare('SELECT id, user_id, display_name, specialty, public_bio, is_public_profile, is_active FROM trainers ORDER BY display_name ASC').all();
  const batches = db.prepare(
    `SELECT b.*, p.short_title AS programme_name, t.display_name AS trainer_name, r.name AS resource_name
     FROM batches b
     JOIN programmes p ON p.id = b.programme_id
     LEFT JOIN trainers t ON t.id = b.trainer_id
     LEFT JOIN pool_resources r ON r.id = b.resource_id
     ORDER BY b.start_time_local ASC`
  ).all();
  return { resources, trainers, batches };
}

function findOverlappingResources(db, resourceId, dateLocal, startTime, endTime, excludeCorpId = null) {
  // Check parent/child resource conflict (e.g. Main Pool vs Lane 1)
  const res = db.prepare('SELECT id, parent_resource_id FROM pool_resources WHERE id = ?').get(resourceId);
  const relatedIds = [resourceId];
  if (res?.parent_resource_id) relatedIds.push(res.parent_resource_id);
  const children = db.prepare('SELECT id FROM pool_resources WHERE parent_resource_id = ?').all(resourceId);
  for (const c of children) relatedIds.push(c.id);

  const ph = relatedIds.map(() => '?').join(',');
  const activeResv = db
    .prepare(
      `SELECT * FROM resource_reservations
       WHERE reservation_date_local = ? AND resource_id IN (${ph}) AND status IN ('held', 'active')`
    )
    .all(dateLocal, ...relatedIds);

  const conflicts = [];
  for (const rv of activeResv) {
    if (excludeCorpId && rv.corporate_request_id === excludeCorpId) continue;
    if (timeRangesOverlap(startTime, endTime, rv.start_time_local, rv.end_time_local)) {
      conflicts.push(rv);
    }
  }
  return conflicts;
}

export function createClosure(db, { actor, title, resourceId = null, closureDateLocal, startTimeLocal = '00:00', endTimeLocal = '23:59', reason = '' }) {
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(closureDateLocal)) {
    throw new HttpError(400, 'Closure title and valid date are required.');
  }
  const now = nowUtcIso();
  const id = randomUUID();
  return withImmediateTransaction(db, () => {
    db.prepare(
      `INSERT INTO closures (id, title, resource_id, closure_date_local, start_time_local, end_time_local, reason, status, created_by, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run(id, title.trim(), resourceId || null, closureDateLocal, startTimeLocal, endTimeLocal, reason, actor.id, now);

    const affected = resourceId
      ? findOverlappingResources(db, resourceId, closureDateLocal, startTimeLocal, endTimeLocal)
      : db.prepare("SELECT * FROM dated_sessions WHERE session_date_local = ? AND status = 'scheduled'").all(closureDateLocal);

    writeAuditEvent(db, {
      actor,
      action: 'closure.created',
      entityType: 'closure',
      entityId: id,
      reason: title,
      after: { closureDateLocal, startTimeLocal, endTimeLocal, affectedCount: affected.length },
    });
    bumpPublicContentVersion(db);
    return { id, affectedCount: affected.length };
  });
}

export function updateCorporateRequestStatus(db, { actor, requestId, action, holdMinutes = 60, resourceId = null, trainerId = null, exclusiveUse = null }) {
  const now = nowUtcIso();
  return withImmediateTransaction(db, () => {
    expireProvisionalHolds(db, now);
    const corp = db.prepare('SELECT * FROM corporate_requests WHERE id = ?').get(requestId);
    if (!corp) throw new HttpError(404, 'Corporate request not found.');

    const targetResId = resourceId || corp.resource_id;
    const targetTrainerId = trainerId !== null ? trainerId : corp.trainer_id;
    const targetExclusive = exclusiveUse !== null ? (exclusiveUse ? 1 : 0) : corp.exclusive_use;

    if (action === 'cancel') {
      db.prepare("UPDATE corporate_requests SET status = 'cancelled', updated_at_utc = ? WHERE id = ?").run(now, corp.id);
      db.prepare("UPDATE resource_reservations SET status = 'released' WHERE corporate_request_id = ?").run(corp.id);
      writeAuditEvent(db, { actor, action: 'corporate.cancelled', entityType: 'corporate_request', entityId: corp.id });
      return { id: corp.id, status: 'cancelled' };
    }
    if (action === 'complete') {
      db.prepare("UPDATE corporate_requests SET status = 'completed', updated_at_utc = ? WHERE id = ?").run(now, corp.id);
      writeAuditEvent(db, { actor, action: 'corporate.completed', entityType: 'corporate_request', entityId: corp.id });
      return { id: corp.id, status: 'completed' };
    }
    if (action === 'hold' || action === 'confirm') {
      if (!targetResId) throw new HttpError(400, 'Please assign a pool area or lane before holding or confirming.');

      // Conflict check against closures, sessions, and other corporate events
      const closureHit = db
        .prepare(
          `SELECT * FROM closures WHERE status = 'active' AND closure_date_local = ? AND (resource_id IS NULL OR resource_id = ?)`
        )
        .all(corp.requested_date_local, targetResId)
        .find((cl) => timeRangesOverlap(corp.start_time_local, corp.end_time_local, cl.start_time_local, cl.end_time_local));
      if (closureHit) {
        throw new HttpError(409, `Conflict with pool closure: ${closureHit.title}`);
      }

      const conflicts = findOverlappingResources(db, targetResId, corp.requested_date_local, corp.start_time_local, corp.end_time_local, corp.id);
      if (conflicts.length > 0 && (targetExclusive || conflicts.some((c) => c.exclusive_use))) {
        throw new HttpError(409, 'Resource conflict: selected pool area/lane is already reserved during this slot.');
      }

      if (targetTrainerId) {
        const trainerSession = db
          .prepare(
            `SELECT name, start_time_local, end_time_local FROM dated_sessions ds
             JOIN batches b ON b.id = ds.batch_id
             WHERE ds.trainer_id = ? AND ds.session_date_local = ? AND ds.status = 'scheduled'`
          )
          .all(targetTrainerId, corp.requested_date_local)
          .find((s) => timeRangesOverlap(corp.start_time_local, corp.end_time_local, s.start_time_local, s.end_time_local));
        if (trainerSession) {
          throw new HttpError(409, `Trainer conflict: assigned trainer is already teaching ${trainerSession.name}.`);
        }
      }

      const nextStatus = action === 'hold' ? 'held' : 'confirmed';
      const holdExp = action === 'hold' ? new Date(Date.now() + holdMinutes * 60_000).toISOString() : null;

      db.prepare(
        `UPDATE corporate_requests
         SET resource_id = ?, trainer_id = ?, exclusive_use = ?, status = ?, hold_expires_at_utc = ?, updated_at_utc = ?
         WHERE id = ?`
      ).run(targetResId, targetTrainerId, targetExclusive, nextStatus, holdExp, now, corp.id);

      db.prepare('DELETE FROM resource_reservations WHERE corporate_request_id = ?').run(corp.id);
      db.prepare(
        `INSERT INTO resource_reservations
          (id, resource_id, reservation_type, corporate_request_id, reservation_date_local, start_time_local, end_time_local, exclusive_use, seats_reserved, status, hold_expires_at_utc, created_at_utc)
         VALUES (?, ?, 'corporate_event', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(), targetResId, corp.id, corp.requested_date_local, corp.start_time_local, corp.end_time_local,
        targetExclusive, corp.group_size, action === 'hold' ? 'held' : 'active', holdExp, now
      );

      writeAuditEvent(db, {
        actor,
        action: `corporate.${nextStatus}`,
        entityType: 'corporate_request',
        entityId: corp.id,
        after: { resourceId: targetResId, trainerId: targetTrainerId, exclusiveUse: Boolean(targetExclusive), holdExpiresAtUtc: holdExp },
      });
      return { id: corp.id, status: nextStatus, holdExpiresAtUtc: holdExp };
    }

    throw new HttpError(400, `Unsupported corporate request action: ${action}`);
  });
}

export function getStaffCalendar(db, { user, scope, startDate = toIstDateString(), endDate = addDaysLocal(toIstDateString(), 6), slotFilter = 'all' }) {
  expireProvisionalHolds(db);

  const sessClauses = ['ds.session_date_local >= ?', 'ds.session_date_local <= ?'];
  const sessParams = [startDate, endDate];
  if (scope === 'assigned') {
    if (!user.trainerId) return { sessions: [], closures: [], corporateRequests: [], consultations: [] };
    sessClauses.push('ds.trainer_id = ?');
    sessParams.push(user.trainerId);
  }
  if (slotFilter === 'morning') {
    sessClauses.push("b.slot_group = 'Morning'");
  } else if (slotFilter === 'evening') {
    sessClauses.push("b.slot_group IN ('Afternoon', 'Evening')");
  }

  const sessions = db
    .prepare(
      `SELECT ds.*, b.name AS batch_name, b.code AS batch_code, b.slot_group,
         p.short_title AS programme_name, t.display_name AS trainer_name, r.name AS resource_name,
         (SELECT COUNT(*) FROM member_allocations a WHERE a.batch_id = b.id AND a.status = 'active' AND a.effective_from_local <= ds.session_date_local AND a.effective_to_local >= ds.session_date_local) AS allocated_count,
         (SELECT COUNT(*) FROM attendance_records ar WHERE ar.dated_session_id = ds.id AND ar.status = 'present') AS present_count
       FROM dated_sessions ds
       JOIN batches b ON b.id = ds.batch_id
       JOIN programmes p ON p.id = b.programme_id
       LEFT JOIN trainers t ON t.id = ds.trainer_id
       LEFT JOIN pool_resources r ON r.id = ds.resource_id
       WHERE ${sessClauses.join(' AND ')}
       ORDER BY ds.session_date_local ASC, ds.start_time_local ASC`
    )
    .all(...sessParams);

  const closures = db
    .prepare(
      `SELECT c.*, r.name AS resource_name FROM closures c
       LEFT JOIN pool_resources r ON r.id = c.resource_id
       WHERE c.status = 'active' AND c.closure_date_local >= ? AND c.closure_date_local <= ?
       ORDER BY c.closure_date_local ASC`
    )
    .all(startDate, endDate);

  const corporateRequests =
    scope === 'assigned'
      ? []
      : db
          .prepare(
            `SELECT cr.*, r.name AS resource_name, t.display_name AS trainer_name
             FROM corporate_requests cr
             LEFT JOIN pool_resources r ON r.id = cr.resource_id
             LEFT JOIN trainers t ON t.id = cr.trainer_id
             ORDER BY cr.requested_date_local ASC`
          )
          .all();

  const consultations =
    scope === 'assigned'
      ? []
      : db
          .prepare(
            `SELECT c.*, e.reference_id AS enquiry_ref, e.full_name AS enquiry_name
             FROM consultations c
             LEFT JOIN enquiries e ON e.id = c.enquiry_id
             ORDER BY c.created_at_utc DESC LIMIT 100`
          )
          .all();

  return { startDate, endDate, sessions, closures, corporateRequests, consultations };
}

export function ensureDatedSessionForBatch(db, batchId, dateLocal) {
  const existing = db
    .prepare('SELECT * FROM dated_sessions WHERE batch_id = ? AND session_date_local = ?')
    .get(batchId, dateLocal);
  if (existing) return existing;
  const b = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId);
  if (!b) throw new HttpError(404, 'Batch not found.');
  const id = `sess-${batchId}-${dateLocal}`;
  const now = nowUtcIso();
  db.prepare(
    `INSERT OR IGNORE INTO dated_sessions
      (id, batch_id, session_date_local, start_time_local, end_time_local, starts_at_utc, ends_at_utc, trainer_id, resource_id, capacity, status, created_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`
  ).run(id, b.id, dateLocal, b.start_time_local, b.end_time_local, istLocalToUtcIso(dateLocal, b.start_time_local), istLocalToUtcIso(dateLocal, b.end_time_local), b.trainer_id, b.resource_id, b.capacity, now);
  return db.prepare('SELECT * FROM dated_sessions WHERE batch_id = ? AND session_date_local = ?').get(batchId, dateLocal);
}
