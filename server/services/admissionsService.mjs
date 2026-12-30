import { randomUUID } from 'node:crypto';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { writeAuditEvent } from './authService.mjs';
import { nowUtcIso } from '../utils/timezone.mjs';

const VALID_STATUSES = ['new', 'assigned', 'callback_due', 'booked', 'converted', 'closed'];

export function listEnquiries(db, { user, scope, status, programmeId, ownerId, q, limit = 100, offset = 0 }) {
  const clauses = ['e.merged_into_enquiry_id IS NULL'];
  const params = [];

  if (scope === 'own' || scope === 'assigned') {
    clauses.push('e.owner_user_id = ?');
    params.push(user.id);
  }
  if (status && VALID_STATUSES.includes(status)) {
    clauses.push('e.status = ?');
    params.push(status);
  }
  if (programmeId) {
    clauses.push('e.programme_id = ?');
    params.push(programmeId);
  }
  if (ownerId === 'unassigned') {
    clauses.push('e.owner_user_id IS NULL');
  } else if (ownerId) {
    clauses.push('e.owner_user_id = ?');
    params.push(ownerId);
  }
  if (q) {
    const like = `%${String(q).trim()}%`;
    clauses.push('(e.full_name LIKE ? OR e.guardian_name LIKE ? OR e.reference_id LIKE ? OR e.contact_number LIKE ? OR e.email LIKE ?)');
    params.push(like, like, like, like, like);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS cnt FROM enquiries e ${whereSql}`).get(...params)?.cnt || 0;

  const rows = db
    .prepare(
      `SELECT e.*, u.full_name AS owner_name,
         (SELECT COUNT(*) FROM consultations c WHERE c.enquiry_id = e.id AND c.status = 'scheduled') AS scheduled_calls,
         (SELECT COUNT(*) FROM enquiries d WHERE d.contact_number = e.contact_number AND d.id != e.id AND d.merged_into_enquiry_id IS NULL) AS possible_duplicates
       FROM enquiries e
       LEFT JOIN users u ON u.id = e.owner_user_id
       ${whereSql}
       ORDER BY e.created_at_utc DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, Number(limit), Number(offset));

  const countsByStatus = {};
  for (const st of VALID_STATUSES) {
    const cWhere = scope === 'own' || scope === 'assigned'
      ? `WHERE merged_into_enquiry_id IS NULL AND owner_user_id = ? AND status = ?`
      : `WHERE merged_into_enquiry_id IS NULL AND status = ?`;
    const cParams = scope === 'own' || scope === 'assigned' ? [user.id, st] : [st];
    countsByStatus[st] = db.prepare(`SELECT COUNT(*) AS cnt FROM enquiries ${cWhere}`).get(...cParams)?.cnt || 0;
  }

  return {
    total,
    countsByStatus,
    enquiries: rows.map((r) => ({
      id: r.id,
      referenceId: r.reference_id,
      fullName: r.full_name,
      isChildEnquiry: Boolean(r.is_child_enquiry),
      guardianName: r.guardian_name,
      contactNumber: r.contact_number,
      email: r.email,
      learnerAge: r.learner_age,
      programmeId: r.programme_id,
      experienceLevel: r.experience_level,
      preferredSession: r.preferred_session,
      preferredTimeWindow: r.preferred_time_window,
      preferredCoachingFormat: r.preferred_coaching_format,
      sourcePage: r.source_page,
      message: r.message,
      followUpConsent: Boolean(r.follow_up_consent),
      whatsappConsent: Boolean(r.whatsapp_consent),
      status: r.status,
      ownerUserId: r.owner_user_id,
      ownerName: r.owner_name || null,
      nextFollowUpAtUtc: r.next_follow_up_at_utc,
      convertedMemberId: r.converted_member_id,
      scheduledCalls: r.scheduled_calls,
      possibleDuplicates: r.possible_duplicates,
      createdAt: r.created_at_utc,
      createdAtUtc: r.created_at_utc,
    })),
  };
}

export function getEnquiryDetail(db, { enquiryId }) {
  const r = db
    .prepare(
      `SELECT e.*, u.full_name AS owner_name FROM enquiries e LEFT JOIN users u ON u.id = e.owner_user_id WHERE e.id = ?`
    )
    .get(enquiryId);
  if (!r) throw new HttpError(404, 'Enquiry not found.');

  const history = db
    .prepare(
      `SELECT h.*, u.full_name AS actor_name
       FROM enquiry_history h LEFT JOIN users u ON u.id = h.actor_user_id
       WHERE h.enquiry_id = ? ORDER BY h.created_at_utc DESC`
    )
    .all(enquiryId);

  const consultations = db
    .prepare('SELECT * FROM consultations WHERE enquiry_id = ? ORDER BY created_at_utc DESC')
    .all(enquiryId);

  const duplicates = db
    .prepare(
      `SELECT id, reference_id, full_name, programme_id, status, created_at_utc
       FROM enquiries
       WHERE contact_number = ? AND id != ? AND merged_into_enquiry_id IS NULL`
    )
    .all(r.contact_number, r.id);

  return { enquiry: r, history, consultations, possibleDuplicates: duplicates };
}

export function updateEnquiry(db, { actor, enquiryId, status, ownerUserId, nextFollowUpAtUtc, note }) {
  const enq = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(enquiryId);
  if (!enq) throw new HttpError(404, 'Enquiry not found.');

  const nextStatus = status && VALID_STATUSES.includes(status) ? status : enq.status;
  const nextOwner = ownerUserId !== undefined ? (ownerUserId || null) : enq.owner_user_id;
  const nextFollowUp = nextFollowUpAtUtc !== undefined ? (nextFollowUpAtUtc || null) : enq.next_follow_up_at_utc;
  const now = nowUtcIso();

  withImmediateTransaction(db, () => {
    db.prepare(
      `UPDATE enquiries
       SET status = ?, owner_user_id = ?, next_follow_up_at_utc = ?, updated_at_utc = ?
       WHERE id = ?`
    ).run(nextStatus, nextOwner, nextFollowUp, now, enquiryId);

    const summary = note?.trim() || `Updated status to ${nextStatus}${nextOwner !== enq.owner_user_id ? ' / reassigned owner' : ''}`;
    db.prepare(
      `INSERT INTO enquiry_history (id, enquiry_id, actor_user_id, event_type, note, created_at_utc)
       VALUES (?, ?, ?, 'updated', ?, ?)`
    ).run(randomUUID(), enquiryId, actor.id, summary, now);

    writeAuditEvent(db, {
      actor,
      action: 'enquiry.updated',
      entityType: 'enquiry',
      entityId: enquiryId,
      reason: summary,
      before: { status: enq.status, ownerUserId: enq.owner_user_id },
      after: { status: nextStatus, ownerUserId: nextOwner },
    });
  });

  return getEnquiryDetail(db, { enquiryId });
}

export function mergeEnquiries(db, { actor, sourceEnquiryId, targetEnquiryId, confirmed, reason }) {
  if (confirmed !== true) {
    throw new HttpError(400, 'Explicit staff confirmation is required before merging enquiries.');
  }
  if (sourceEnquiryId === targetEnquiryId) {
    throw new HttpError(400, 'Cannot merge an enquiry into itself.');
  }
  const source = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(sourceEnquiryId);
  const target = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(targetEnquiryId);
  if (!source || !target) throw new HttpError(404, 'Enquiry not found.');

  const now = nowUtcIso();
  const cleanReason = String(reason || 'Staff-confirmed duplicate enquiry merge').trim();

  withImmediateTransaction(db, () => {
    db.prepare('UPDATE enquiries SET merged_into_enquiry_id = ?, status = ?, updated_at_utc = ? WHERE id = ?').run(
      target.id, 'closed', now, source.id
    );
    db.prepare('UPDATE consultations SET enquiry_id = ? WHERE enquiry_id = ?').run(target.id, source.id);
    db.prepare(
      `INSERT INTO enquiry_history (id, enquiry_id, actor_user_id, event_type, note, created_at_utc)
       VALUES (?, ?, ?, 'merged', ?, ?)`
    ).run(randomUUID(), target.id, actor.id, `Merged ${source.reference_id} into ${target.reference_id}: ${cleanReason}`, now);

    writeAuditEvent(db, {
      actor,
      action: 'enquiry.merged',
      entityType: 'enquiry',
      entityId: target.id,
      reason: cleanReason,
      before: { sourceId: source.id, targetId: target.id },
    });
  });

  return { ok: true, targetEnquiryId: target.id, mergedSourceId: source.id };
}

/**
 * Converts an enquiry to a member record (without activating a plan automatically).
 */
export function convertEnquiryToMember(db, { actor, enquiryId, existingMemberId = null }) {
  const enq = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(enquiryId);
  if (!enq) throw new HttpError(404, 'Enquiry not found.');
  if (enq.converted_member_id) {
    throw new HttpError(409, 'Enquiry is already converted to a member.');
  }
  const now = nowUtcIso();

  return withImmediateTransaction(db, () => {
    let memberId = existingMemberId;
    if (!memberId) {
      const count = db.prepare('SELECT COUNT(*) AS cnt FROM members').get()?.cnt || 0;
      memberId = randomUUID();
      const memberCode = `M-${String(count + 1).padStart(3, '0')}-${randomUUID().slice(0, 3).toUpperCase()}`;
      db.prepare(
        `INSERT INTO members (id, member_code, full_name, learner_age, experience_level, is_minor, status, whatsapp_opt_in, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
      ).run(
        memberId,
        memberCode,
        enq.full_name,
        enq.learner_age,
        enq.experience_level || 'Beginner',
        enq.is_child_enquiry ? 1 : 0,
        enq.whatsapp_consent ? 1 : 0,
        now,
        now
      );

      if (enq.contact_id) {
        db.prepare(
          `INSERT OR IGNORE INTO contact_member_relationships (id, contact_id, member_id, relationship_type, is_primary, created_at_utc)
           VALUES (?, ?, ?, ?, 1, ?)`
        ).run(randomUUID(), enq.contact_id, memberId, enq.is_child_enquiry ? 'guardian_and_payer' : 'self', now);
      }
    }

    db.prepare('UPDATE enquiries SET status = ?, converted_member_id = ?, updated_at_utc = ? WHERE id = ?').run(
      'converted', memberId, now, enquiryId
    );
    db.prepare(
      `INSERT INTO enquiry_history (id, enquiry_id, actor_user_id, event_type, note, created_at_utc)
       VALUES (?, ?, ?, 'converted', ?, ?)`
    ).run(randomUUID(), enquiryId, actor.id, `Converted to member ${memberId}. Plan activation requires separate enrolment.`, now);

    writeAuditEvent(db, {
      actor,
      action: 'enquiry.converted',
      entityType: 'enquiry',
      entityId: enquiryId,
      reason: 'Converted after admissions review (no automatic plan activation)',
      after: { memberId },
    });

    return { enquiryId, memberId };
  });
}
