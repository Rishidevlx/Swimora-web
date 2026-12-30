import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { nowUtcIso } from '../utils/timezone.mjs';

export function verifyCalendlySignature(rawBody, signatureHeader, signingKey) {
  if (!rawBody || !signatureHeader || !signingKey) return false;
  // Calendly header format: t=<timestamp>,v1=<hex_hmac> OR raw hex for sandbox tests
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
  const headerStr = String(signatureHeader).trim();
  const parts = Object.fromEntries(
    headerStr.split(',').map((p) => {
      const idx = p.indexOf('=');
      return idx === -1 ? [p.trim(), ''] : [p.slice(0, idx).trim(), p.slice(idx + 1).trim()];
    })
  );
  const payloadToSign = parts.t && parts.v1 ? `${parts.t}.${bodyStr}` : bodyStr;
  const supplied = parts.v1 || headerStr;
  const expected = createHmac('sha256', signingKey).update(payloadToSign).digest('hex');
  const bufA = Buffer.from(supplied, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Handles Calendly webhooks with out-of-order reschedule resilience:
 *  - Deduplicates event deliveries in `webhook_inbox`.
 *  - Links both `invitee.created` and `invitee.canceled` regardless of arrival order!
 *    Case A: created arrives first, then canceled (with old_invitee === first URI)
 *    Case B: canceled arrives first (marks cancelled / stores tombstone), then created arrives with rescheduled_from_invitee_uri === canceled URI
 *  - Result: ONLY ONE active `scheduled` consultation linked to the enquiry.
 *  - NEVER allocates a swimming class seat or activates a membership.
 */
export function handleCalendlyWebhook(db, { rawBody, signatureHeader, signingKey = process.env.CALENDLY_WEBHOOK_SIGNING_KEY || 'sandbox-calendly-signing-key' }) {
  if (!verifyCalendlySignature(rawBody, signatureHeader, signingKey)) {
    throw new HttpError(401, 'Invalid Calendly webhook signature.');
  }

  let body;
  try {
    body = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));
  } catch {
    throw new HttpError(400, 'Invalid JSON Calendly webhook payload.');
  }

  const eventType = String(body?.event || '');
  const payload = body?.payload || {};
  const inviteeUri = String(payload?.uri || payload?.invitee_uri || '');
  const eventUri = String(payload?.event || payload?.scheduled_event?.uri || '');
  const externalEventId = String(body?.event_id || `${eventType}:${inviteeUri || randomUUID()}`);
  const oldInviteeUri = payload?.old_invitee ? String(payload.old_invitee) : null;
  const newInviteeUri = payload?.new_invitee ? String(payload.new_invitee) : null;
  const isRescheduledFlag = Boolean(payload?.rescheduled || oldInviteeUri || newInviteeUri);
  const trackingRef = String(payload?.tracking?.utm_content || payload?.tracking?.salesforce_uuid || payload?.external_ref || '').trim() || null;

  const now = nowUtcIso();

  return withImmediateTransaction(db, () => {
    const dup = db
      .prepare("SELECT * FROM webhook_inbox WHERE provider = 'calendly' AND external_event_id = ?")
      .get(externalEventId);
    if (dup) {
      return { ok: true, deduplicated: true, status: dup.status };
    }

    const inboxId = randomUUID();
    db.prepare(
      `INSERT INTO webhook_inbox (id, provider, external_event_id, event_type, signature_valid, payload_raw, status, received_at_utc)
       VALUES (?, 'calendly', ?, ?, 1, ?, 'received', ?)`
    ).run(inboxId, externalEventId, eventType, Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody), now);

    // Match enquiry by opaque reference if supplied
    let matchedEnquiry = trackingRef
      ? db.prepare('SELECT id, status FROM enquiries WHERE reference_id = ?').get(trackingRef)
      : null;

    if (eventType === 'invitee.created') {
      // Check if a cancellation for this invitee or a sibling reschedule already arrived out of order
      const priorCancelForMe = db
        .prepare('SELECT * FROM consultations WHERE provider_invitee_uri = ?')
        .get(inviteeUri);

      if (priorCancelForMe) {
        // Already cancelled out of order — do NOT resurrect as scheduled
        db.prepare(
          `UPDATE consultations SET invitee_name = COALESCE(invitee_name, ?), invitee_email = COALESCE(invitee_email, ?),
             starts_at_utc = COALESCE(starts_at_utc, ?), ends_at_utc = COALESCE(ends_at_utc, ?), updated_at_utc = ?
           WHERE id = ?`
        ).run(payload?.name || null, payload?.email || null, payload?.scheduled_event?.start_time || null, payload?.scheduled_event?.end_time || null, now, priorCancelForMe.id);
        db.prepare("UPDATE webhook_inbox SET status = 'ignored_stale', processing_note = 'Out-of-order create after cancellation kept cancelled', processed_at_utc = ? WHERE id = ?").run(now, inboxId);
        return { ok: true, deduplicated: false, status: 'ignored_stale', consultationId: priorCancelForMe.id };
      }

      // If this event replaces an earlier invitee (reschedule), mark old one rescheduled_cancelled & inherit enquiry link
      let oldRow = oldInviteeUri
        ? db.prepare('SELECT * FROM consultations WHERE provider_invitee_uri = ?').get(oldInviteeUri)
        : db.prepare('SELECT * FROM consultations WHERE rescheduled_to_invitee_uri = ?').get(inviteeUri);

      if (oldRow) {
        if (!matchedEnquiry && oldRow.enquiry_id) {
          matchedEnquiry = { id: oldRow.enquiry_id };
        }
        db.prepare(
          `UPDATE consultations SET status = 'rescheduled_cancelled', rescheduled_to_invitee_uri = ?, updated_at_utc = ? WHERE id = ?`
        ).run(inviteeUri, now, oldRow.id);
      }

      const status = matchedEnquiry ? 'scheduled' : 'needs_review';
      const id = randomUUID();
      db.prepare(
        `INSERT INTO consultations
          (id, enquiry_id, provider, provider_event_type, provider_event_uri, provider_invitee_uri,
           rescheduled_from_invitee_uri, invitee_name, invitee_email, starts_at_utc, ends_at_utc,
           status, external_ref, raw_meta_json, created_at_utc, updated_at_utc)
         VALUES (?, ?, 'calendly', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        matchedEnquiry?.id || null,
        payload?.scheduled_event?.name || 'Consultation',
        eventUri || null,
        inviteeUri || null,
        oldInviteeUri || oldRow?.provider_invitee_uri || null,
        payload?.name || null,
        payload?.email || null,
        payload?.scheduled_event?.start_time || null,
        payload?.scheduled_event?.end_time || null,
        status,
        trackingRef,
        JSON.stringify({ rescheduled: isRescheduledFlag }),
        now,
        now
      );

      if (matchedEnquiry) {
        // Update enquiry status to 'booked' only (NEVER creates a seat allocation or membership term!)
        db.prepare("UPDATE enquiries SET status = 'booked', updated_at_utc = ? WHERE id = ? AND status IN ('new', 'assigned', 'callback_due')").run(
          now, matchedEnquiry.id
        );
        db.prepare(
          `INSERT INTO enquiry_history (id, enquiry_id, event_type, note, created_at_utc)
           VALUES (?, ?, 'consultation_booked', ?, ?)`
        ).run(randomUUID(), matchedEnquiry.id, `Calendly consultation booked (${inviteeUri}). No class seat allocated.`, now);
      }

      db.prepare("UPDATE webhook_inbox SET status = 'processed', processing_note = ?, processed_at_utc = ? WHERE id = ?").run(
        `Consultation ${status}`, now, inboxId
      );
      return { ok: true, deduplicated: false, status, consultationId: id };
    }

    if (eventType === 'invitee.canceled') {
      const existing = db
        .prepare('SELECT * FROM consultations WHERE provider_invitee_uri = ?')
        .get(inviteeUri);
      const nextStatus = isRescheduledFlag ? 'rescheduled_cancelled' : 'cancelled';

      if (existing) {
        db.prepare(
          `UPDATE consultations SET status = ?, rescheduled_to_invitee_uri = COALESCE(rescheduled_to_invitee_uri, ?), updated_at_utc = ? WHERE id = ?`
        ).run(nextStatus, newInviteeUri, now, existing.id);
      } else {
        // Tombstone row so a late out-of-order `invitee.created` won't resurrect it
        db.prepare(
          `INSERT INTO consultations
            (id, enquiry_id, provider, provider_event_uri, provider_invitee_uri, rescheduled_to_invitee_uri,
             invitee_name, invitee_email, status, external_ref, created_at_utc, updated_at_utc)
           VALUES (?, ?, 'calendly', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          randomUUID(), matchedEnquiry?.id || null, eventUri || null, inviteeUri || null, newInviteeUri,
          payload?.name || null, payload?.email || null, nextStatus, trackingRef, now, now
        );
      }

      // If the replacement invitee already arrived first, link it to this enquiry cleanly
      if (newInviteeUri) {
        const replacement = db.prepare('SELECT * FROM consultations WHERE provider_invitee_uri = ?').get(newInviteeUri);
        if (replacement) {
          const targetEnqId = replacement.enquiry_id || existing?.enquiry_id || matchedEnquiry?.id || null;
          db.prepare(
            `UPDATE consultations SET rescheduled_from_invitee_uri = ?, enquiry_id = COALESCE(enquiry_id, ?), status = CASE WHEN ? IS NOT NULL THEN 'scheduled' ELSE status END, updated_at_utc = ? WHERE id = ?`
          ).run(inviteeUri, targetEnqId, targetEnqId, now, replacement.id);
        }
      }

      db.prepare("UPDATE webhook_inbox SET status = 'processed', processing_note = ?, processed_at_utc = ? WHERE id = ?").run(
        `Processed cancellation (${nextStatus})`, now, inboxId
      );
      return { ok: true, deduplicated: false, status: nextStatus };
    }

    db.prepare("UPDATE webhook_inbox SET status = 'ignored_stale', processing_note = ?, processed_at_utc = ? WHERE id = ?").run(
      `Ignored event: ${eventType}`, now, inboxId
    );
    return { ok: true, deduplicated: false, status: 'ignored_stale' };
  });
}

export function reconcileConsultation(db, { consultationId, enquiryId }) {
  const c = db.prepare('SELECT * FROM consultations WHERE id = ?').get(consultationId);
  if (!c) throw new HttpError(404, 'Consultation not found.');
  const e = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(enquiryId);
  if (!e) throw new HttpError(404, 'Enquiry not found.');
  const now = nowUtcIso();
  db.prepare("UPDATE consultations SET enquiry_id = ?, status = 'scheduled', updated_at_utc = ? WHERE id = ?").run(
    e.id, now, c.id
  );
  db.prepare(
    `INSERT INTO enquiry_history (id, enquiry_id, event_type, note, created_at_utc)
     VALUES (?, ?, 'consultation_linked', ?, ?)`
  ).run(randomUUID(), e.id, `Manually linked consultation ${c.id} after review.`, now);
  return { ok: true, consultationId, enquiryId };
}
