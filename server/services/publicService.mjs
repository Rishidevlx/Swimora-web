import { randomUUID } from 'node:crypto';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { formatInrAmount, validateEnquiryServerPayload } from '../enquiryStore.mjs';
import { addDaysLocal, nowUtcIso, toIstDateString } from '../utils/timezone.mjs';

export function getPublicContentVersion(db) {
  const row = db.prepare("SELECT value_json FROM system_settings WHERE key = 'public_content_version'").get();
  if (!row) return 1;
  try { return Number(JSON.parse(row.value_json)) || 1; } catch { return 1; }
}

export function bumpPublicContentVersion(db) {
  const next = getPublicContentVersion(db) + 1;
  db.prepare(
    `INSERT OR REPLACE INTO system_settings (key, value_json, is_secret, updated_at_utc) VALUES ('public_content_version', ?, 0, ?)`
  ).run(JSON.stringify(next), nowUtcIso());
  return next;
}

/**
 * Strictly allowlisted public catalog:
 *   - Published programmes & approved descriptions/eligibility only
 *   - Public trainer display profiles only (NO phone, NO internal notes)
 *   - Dated session availability labels only (NO member names, rosters, or contacts)
 *   - Explicitly public approved INR fees only (otherwise retains team-confirmed policy)
 */
export function getPublicCatalog(db) {
  const version = getPublicContentVersion(db);
  const todayLocal = toIstDateString();
  const nextWeekLocal = addDaysLocal(todayLocal, 14);

  const programmes = db
    .prepare(
      `SELECT id, source_code, slug, short_title, title, subtitle_tagline, discovery_summary,
         description_json, learning_focus_json, audience_label, level_label, suitability_notes,
         requires_coach_assessment, enquiry_programme_id, pillar_id, image_url, image_alt,
         fee_policy, content_version
       FROM programmes
       WHERE is_published = 1
       ORDER BY sort_order ASC, short_title ASC`
    )
    .all();

  const publicFeeStmt = db.prepare(
    `SELECT fv.id, fv.amount_minor, fv.currency, fv.billing_unit, fv.effective_from_local, p.name AS plan_name
     FROM fee_versions fv
     JOIN plans p ON p.id = fv.plan_id
     WHERE p.programme_id = ?
       AND p.status = 'active'
       AND fv.approval_status = 'approved'
       AND fv.is_public = 1
       AND fv.effective_from_local <= ?
       AND (fv.effective_to_local IS NULL OR fv.effective_to_local >= ?)
     ORDER BY fv.effective_from_local DESC, fv.version_number DESC
     LIMIT 1`
  );

  const trainers = db
    .prepare(
      `SELECT id, display_name, specialty, public_bio
       FROM trainers
       WHERE is_active = 1 AND is_public_profile = 1
       ORDER BY display_name ASC`
    )
    .all()
    .map((t) => ({
      id: t.id,
      displayName: t.display_name,
      specialty: t.specialty,
      bio: t.public_bio,
    }));

  const batches = db
    .prepare(
      `SELECT b.id, b.name, b.programme_id, b.slot_group, b.start_time_local, b.end_time_local, b.capacity,
         t.display_name AS trainer_name
       FROM batches b
       LEFT JOIN trainers t ON t.id = b.trainer_id AND t.is_public_profile = 1
       WHERE b.is_public = 1 AND b.status = 'active'
       ORDER BY b.start_time_local ASC`
    )
    .all();

  const allocCountStmt = db.prepare(
    `SELECT COUNT(*) AS cnt FROM member_allocations
     WHERE batch_id = ? AND status = 'active'
       AND effective_from_local <= ? AND effective_to_local >= ?`
  );

  const publicBatches = batches.map((b) => {
    const used = allocCountStmt.get(b.id, todayLocal, todayLocal)?.cnt || 0;
    const remaining = Math.max(0, b.capacity - used);
    const availabilityLabel =
      remaining <= 0 ? 'Full — Join waitlist' : remaining <= 3 ? 'Limited seats' : 'Seats available';
    return {
      id: b.id,
      name: b.name,
      programmeId: b.programme_id,
      slotGroup: b.slot_group,
      startTimeLocal: b.start_time_local,
      endTimeLocal: b.end_time_local,
      timezone: 'Asia/Kolkata',
      trainerName: b.trainer_name || 'Swimora Coaching Team',
      availabilityLabel,
    };
  });

  const closures = db
    .prepare(
      `SELECT closure_date_local, start_time_local, end_time_local, title
       FROM closures
       WHERE status = 'active' AND closure_date_local >= ? AND closure_date_local <= ?
       ORDER BY closure_date_local ASC`
    )
    .all(todayLocal, nextWeekLocal)
    .map((c) => ({
      dateLocal: c.closure_date_local,
      startTimeLocal: c.start_time_local,
      endTimeLocal: c.end_time_local,
      notice: c.title,
    }));

  return {
    contentVersion: version,
    facilityTimezone: 'Asia/Kolkata',
    generatedAtUtc: nowUtcIso(),
    programmes: programmes.map((p) => {
      const pubFee = p.fee_policy === 'public_approved' ? publicFeeStmt.get(p.id, todayLocal, todayLocal) : null;
      return {
        id: p.id,
        sourceCode: p.source_code,
        shortTitle: p.short_title,
        title: p.title,
        subtitleTagline: p.subtitle_tagline,
        discoverySummary: p.discovery_summary,
        descriptionParagraphs: JSON.parse(p.description_json || '[]'),
        learningFocus: JSON.parse(p.learning_focus_json || '[]'),
        audience: p.audience_label,
        levelLabel: p.level_label,
        suitabilityNotes: p.suitability_notes,
        requiresCoachAssessment: Boolean(p.requires_coach_assessment),
        enquiryProgrammeId: p.enquiry_programme_id,
        pillarId: p.pillar_id,
        image: p.image_url,
        imageAlt: p.image_alt,
        feePolicy: pubFee ? 'public_approved' : 'team_confirmed',
        publicFee: pubFee
          ? {
              planName: pubFee.plan_name,
              amountInr: pubFee.amount_minor / 100,
              currency: 'INR',
              billingUnit: pubFee.billing_unit,
              formatted: formatInrAmount(pubFee.amount_minor / 100, pubFee.billing_unit),
              effectiveFromLocal: pubFee.effective_from_local,
            }
          : null,
        availability: publicBatches.filter((b) => b.programmeId === p.id),
      };
    }),
    trainers,
    batches: publicBatches,
    upcomingClosures: closures,
  };
}

/**
 * Supports BOTH:
 *  - Original Swimora website enquiry form payload (validated identically)
 *  - Streamlined "Let's Talk" sheet enquiry payload (minimal guardian/adult contact, optional skill/slot, separate WhatsApp consent)
 */
export function submitPublicEnquiry(db, body) {
  const isLetsTalk = Boolean(body?.mode === 'lets_talk');
  let sanitized;
  let errors;

  if (isLetsTalk) {
    const errs = {};
    const fullName = String(body.fullName || '').trim();
    if (fullName.length < 2 || fullName.length > 120) errs.fullName = 'Please enter a name (2 to 120 characters).';
    const contactNumber = String(body.contactNumber || '').trim();
    const digits = contactNumber.replace(/[\s\-()+]/g, '');
    if (!/^\d{10,15}$/.test(digits)) errs.contactNumber = 'Please enter a valid phone number (10 to 15 digits).';
    const email = String(body.email || '').trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errs.email = 'Please enter a valid email address.';
    const followUpConsent = body.followUpConsent === true;
    if (!followUpConsent) errs.followUpConsent = 'Please confirm permission for Swimora to follow up on your enquiry.';
    const programmeId = String(body.programmeId || 'not-sure').trim();
    if (Object.keys(errs).length > 0) {
      return { ok: false, status: 400, errors: errs };
    }
    sanitized = {
      fullName,
      isChildEnquiry: Boolean(body.isChildEnquiry) || programmeId === 'little-waves',
      guardianName: String(body.guardianName || '').trim() || null,
      contactNumber,
      email: email || null,
      learnerAge: body.learnerAge ? Number(body.learnerAge) : null,
      programmeId,
      experienceLevel: String(body.experienceLevel || 'Beginner').trim(),
      preferredSession: String(body.preferredSession || 'Flexible').trim(),
      preferredTimeWindow: String(body.preferredTimeWindow || '').trim() || null,
      preferredCoachingFormat: String(body.preferredCoachingFormat || 'Need guidance').trim(),
      message: String(body.message || '').trim().slice(0, 1500) || null,
      sourcePage: String(body.sourcePage || '/').slice(0, 200),
      followUpConsent: 1,
      whatsappConsent: body.whatsappConsent === true ? 1 : 0,
      clientSubmissionId: String(body.clientSubmissionId || randomUUID()).trim().slice(0, 100),
    };
  } else {
    const validated = validateEnquiryServerPayload(body);
    errors = validated.errors;
    if (errors || !validated.sanitized) {
      return { ok: false, status: 400, errors };
    }
    sanitized = {
      ...validated.sanitized,
      sourcePage: String(body.sourcePage || '/#contact').slice(0, 200),
      followUpConsent: body.followUpConsent === false ? 0 : 1,
      whatsappConsent: body.whatsappConsent === true ? 1 : 0,
    };
  }

  return withImmediateTransaction(db, () => {
    const existing = db
      .prepare('SELECT id, reference_id, created_at_utc, programme_id, status FROM enquiries WHERE client_submission_id = ?')
      .get(sanitized.clientSubmissionId);
    if (existing) {
      return {
        ok: true,
        status: 201,
        deduplicated: true,
        record: {
          id: existing.id,
          referenceId: existing.reference_id,
          createdAt: existing.created_at_utc,
          programmeId: existing.programme_id,
          status: existing.status,
        },
      };
    }

    const now = nowUtcIso();
    const id = randomUUID();
    const referenceId = `SWM-${id.slice(0, 6).toUpperCase()}`;

    // Always create a distinct contact record for new enquiry (never merge automatically by phone)
    const contactId = randomUUID();
    db.prepare(
      `INSERT INTO contacts (id, full_name, phone, email, whatsapp_opt_in, follow_up_consent, consent_updated_at_utc, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      contactId,
      sanitized.guardianName || sanitized.fullName,
      sanitized.contactNumber,
      sanitized.email,
      sanitized.whatsappConsent,
      sanitized.followUpConsent,
      now,
      now,
      now
    );

    // Optional default owner assignment if an active Admin exists
    const defaultOwner = db
      .prepare(
        `SELECT u.id FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.is_active = 1 AND r.name = 'admin'
         ORDER BY u.created_at_utc ASC LIMIT 1`
      )
      .get();

    const initialStatus = defaultOwner ? 'assigned' : 'new';

    db.prepare(
      `INSERT INTO enquiries
        (id, reference_id, client_submission_id, contact_id, full_name, is_child_enquiry, guardian_name,
         contact_number, email, learner_age, programme_id, experience_level, preferred_session,
         preferred_time_window, preferred_coaching_format, source_page, message, follow_up_consent,
         whatsapp_consent, status, owner_user_id, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id, referenceId, sanitized.clientSubmissionId, contactId, sanitized.fullName,
      sanitized.isChildEnquiry ? 1 : 0, sanitized.guardianName, sanitized.contactNumber,
      sanitized.email, sanitized.learnerAge, sanitized.programmeId, sanitized.experienceLevel,
      sanitized.preferredSession, sanitized.preferredTimeWindow, sanitized.preferredCoachingFormat,
      sanitized.sourcePage, sanitized.message, sanitized.followUpConsent, sanitized.whatsappConsent,
      initialStatus, defaultOwner?.id || null, now, now
    );

    db.prepare(
      `INSERT INTO enquiry_history (id, enquiry_id, event_type, note, meta_json, created_at_utc)
       VALUES (?, ?, 'created', ?, ?, ?)`
    ).run(
      randomUUID(), id,
      `Enquiry received from ${sanitized.sourcePage} for ${sanitized.programmeId}.`,
      JSON.stringify({ whatsappConsent: Boolean(sanitized.whatsappConsent), assignedOwnerId: defaultOwner?.id || null }),
      now
    );

    return {
      ok: true,
      status: 201,
      deduplicated: false,
      record: {
        id,
        referenceId,
        createdAt: now,
        programmeId: sanitized.programmeId,
        status: initialStatus,
      },
    };
  });
}

export function submitPublicCorporateRequest(db, body) {
  const org = String(body?.organisationName || '').trim();
  const coord = String(body?.coordinatorName || '').trim();
  const phone = String(body?.coordinatorPhone || '').trim();
  const email = String(body?.coordinatorEmail || '').trim() || null;
  const groupSize = Number(body?.groupSize || 0);
  const dateLocal = String(body?.requestedDateLocal || '').trim();
  const start = String(body?.startTimeLocal || '11:00').trim();
  const end = String(body?.endTimeLocal || '12:30').trim();
  const notes = String(body?.notes || '').trim().slice(0, 1000) || null;

  if (org.length < 2) throw new HttpError(400, 'Please enter the organisation name.');
  if (coord.length < 2) throw new HttpError(400, 'Please enter the coordinator name.');
  if (!/^\d{10,15}$/.test(phone.replace(/[\s\-()+]/g, ''))) throw new HttpError(400, 'Please enter a valid coordinator phone number.');
  if (!Number.isInteger(groupSize) || groupSize < 1 || groupSize > 200) throw new HttpError(400, 'Group size must be between 1 and 200.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateLocal)) throw new HttpError(400, 'Please choose a valid requested date.');

  const id = randomUUID();
  const ref = `CRP-${id.slice(0, 6).toUpperCase()}`;
  const now = nowUtcIso();

  db.prepare(
    `INSERT INTO corporate_requests
      (id, reference_id, organisation_name, coordinator_name, coordinator_phone, coordinator_email,
       group_size, requested_date_local, start_time_local, end_time_local, exclusive_use, status,
       notes, source, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'requested', ?, 'public', ?, ?)`
  ).run(id, ref, org, coord, phone, email, groupSize, dateLocal, start, end, notes, now, now);

  return {
    id,
    referenceId: ref,
    status: 'requested',
    message: 'Your corporate swim request has been received and is pending staff confirmation.',
  };
}
