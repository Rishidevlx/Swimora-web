import { randomUUID } from 'node:crypto';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { writeAuditEvent } from './authService.mjs';
import { enqueueOutboxMessage, getMemberPrimaryRecipient } from './whatsappService.mjs';
import { createRazorpayAdapter, verifyRazorpaySignature } from '../adapters/razorpayAdapter.mjs';
import { formatInrAmount } from '../enquiryStore.mjs';
import { nowUtcIso, toIstDateString } from '../utils/timezone.mjs';

function recalculateChargeStatus(db, chargeId) {
  const chg = db.prepare('SELECT id, amount_minor, status FROM charges WHERE id = ?').get(chargeId);
  if (!chg || chg.status === 'void') return null;

  const netPaid = db
    .prepare(
      `SELECT COALESCE(SUM(
        CASE p.status
          WHEN 'captured' THEN pa.amount_minor
          WHEN 'partially_reversed' THEN MAX(0, pa.amount_minor - COALESCE((
            SELECT SUM(r.amount_minor) FROM payment_reversals r WHERE r.payment_id = p.id AND r.status = 'approved'
          ), 0))
          ELSE 0
        END
      ), 0) AS total
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      WHERE pa.charge_id = ?`
    )
    .get(chargeId)?.total || 0;

  const nextStatus = netPaid <= 0 ? 'open' : netPaid >= chg.amount_minor ? 'paid' : 'partial';
  db.prepare('UPDATE charges SET status = ?, updated_at_utc = ? WHERE id = ?').run(nextStatus, nowUtcIso(), chargeId);
  return { paidMinor: netPaid, balanceMinor: Math.max(0, chg.amount_minor - netPaid), status: nextStatus };
}

export function getFinanceOverview(db, { scope = 'all' } = {}) {
  // Reception gets minimal status only (no detailed ledger amounts)
  if (scope === 'own') {
    const statuses = db
      .prepare(
        `SELECT c.id, c.charge_number, m.member_code, m.full_name AS member_name, c.status, c.due_date_local
         FROM charges c JOIN members m ON m.id = c.member_id
         ORDER BY c.created_at_utc DESC LIMIT 100`
      )
      .all();
    return { minimalOnly: true, statuses };
  }

  const chargesRaw = db
    .prepare(
      `SELECT c.*, m.member_code, m.full_name AS member_name, ct.full_name AS payer_name
       FROM charges c
       JOIN members m ON m.id = c.member_id
       LEFT JOIN contacts ct ON ct.id = c.payer_contact_id
       ORDER BY c.created_at_utc DESC`
    )
    .all();

  const paidStmt = db.prepare(
    `SELECT COALESCE(SUM(pa.amount_minor), 0) AS total
     FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
     WHERE pa.charge_id = ? AND p.status != 'reversed'`
  );

  const charges = chargesRaw.map((c) => {
    const paidMinor = paidStmt.get(c.id)?.total || 0;
    const balanceMinor = c.status === 'void' ? 0 : Math.max(0, c.amount_minor - paidMinor);
    return {
      ...c,
      paidMinor,
      balanceMinor,
      amountInr: c.amount_minor / 100,
      paidInr: paidMinor / 100,
      balanceInr: balanceMinor / 100,
    };
  });

  const payments = db
    .prepare(
      `SELECT p.*, ct.full_name AS payer_name, m.full_name AS member_name, u.full_name AS recorded_by_name
       FROM payments p
       LEFT JOIN contacts ct ON ct.id = p.payer_contact_id
       LEFT JOIN members m ON m.id = p.member_id
       LEFT JOIN users u ON u.id = p.recorded_by
       ORDER BY p.created_at_utc DESC LIMIT 200`
    )
    .all()
    .map((p) => ({
      ...p,
      amountInr: p.amount_minor / 100,
      allocations: db
        .prepare(
          `SELECT pa.charge_id, pa.amount_minor, c.charge_number, m.full_name AS member_name
           FROM payment_allocations pa
           JOIN charges c ON c.id = pa.charge_id
           JOIN members m ON m.id = c.member_id
           WHERE pa.payment_id = ?`
        )
        .all(p.id),
    }));

  const reversals = db
    .prepare(
      `SELECT r.*, p.receipt_number, req.full_name AS requested_by_name, app.full_name AS approved_by_name
       FROM payment_reversals r
       JOIN payments p ON p.id = r.payment_id
       JOIN users req ON req.id = r.requested_by
       LEFT JOIN users app ON app.id = r.approved_by
       ORDER BY r.requested_at_utc DESC`
    )
    .all();

  const providerOrders = db
    .prepare(
      `SELECT po.*, c.charge_number, m.full_name AS member_name
       FROM provider_orders po
       JOIN charges c ON c.id = po.charge_id
       JOIN members m ON m.id = c.member_id
       ORDER BY po.created_at_utc DESC LIMIT 100`
    )
    .all();

  const totalOutstandingMinor = charges.reduce((acc, c) => acc + c.balanceMinor, 0);
  const openBalancesCount = charges.filter((c) => c.balanceMinor > 0).length;
  const totalCollectedMinor = payments
    .filter((p) => p.status !== 'reversed')
    .reduce((acc, p) => acc + p.amount_minor, 0);

  return {
    minimalOnly: false,
    summary: {
      totalOutstandingMinor,
      totalOutstandingInr: totalOutstandingMinor / 100,
      openBalancesCount,
      totalCollectedMinor,
      totalCollectedInr: totalCollectedMinor / 100,
    },
    charges,
    payments,
    reversals,
    providerOrders,
  };
}

/**
 * Records a manual receipt (cash, bank transfer, UPI, card) supporting split allocations
 * across multiple charges (e.g., one family receipt paying for two children!).
 */
export function recordManualPayment(db, {
  actor,
  payerContactId = null,
  method = 'upi_manual',
  referenceNo = '',
  receivedDateLocal = toIstDateString(),
  allocations = [],
  notes = '',
}) {
  if (!Array.isArray(allocations) || allocations.length === 0) {
    throw new HttpError(400, 'Please allocate the receipt to at least one charge.');
  }
  const cleanAllocs = allocations.map((a) => ({
    chargeId: String(a.chargeId || '').trim(),
    amountMinor: Math.round(Number(a.amountMinor !== undefined ? a.amountMinor : Number(a.amountInr) * 100)),
  }));
  for (const a of cleanAllocs) {
    if (!a.chargeId || !Number.isInteger(a.amountMinor) || a.amountMinor <= 0) {
      throw new HttpError(400, 'Each allocation must reference a valid charge and positive amount.');
    }
  }
  const totalMinor = cleanAllocs.reduce((sum, a) => sum + a.amountMinor, 0);
  const now = nowUtcIso();

  return withImmediateTransaction(db, () => {
    const paymentId = randomUUID();
    const receiptNo = `RCP-${new Date().getFullYear()}-${paymentId.slice(0, 6).toUpperCase()}`;

    const firstCharge = db.prepare('SELECT * FROM charges WHERE id = ?').get(cleanAllocs[0].chargeId);
    if (!firstCharge) throw new HttpError(404, 'Target charge not found.');

    db.prepare(
      `INSERT INTO payments
        (id, receipt_number, payer_contact_id, member_id, method, amount_minor, currency,
         reference_no, received_date_local, status, notes, recorded_by, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, 'captured', ?, ?, ?)`
    ).run(
      paymentId,
      receiptNo,
      payerContactId || firstCharge.payer_contact_id || null,
      cleanAllocs.length === 1 ? firstCharge.member_id : null,
      method,
      totalMinor,
      referenceNo || null,
      receivedDateLocal,
      notes || null,
      actor.id,
      now
    );

    const updatedCharges = [];
    for (const alloc of cleanAllocs) {
      const chg = db.prepare('SELECT * FROM charges WHERE id = ?').get(alloc.chargeId);
      if (!chg) throw new HttpError(404, `Charge not found: ${alloc.chargeId}`);
      if (chg.status === 'void') throw new HttpError(400, `Charge ${chg.charge_number} is voided.`);
      const alreadyPaid = db
        .prepare(
          `SELECT COALESCE(SUM(pa.amount_minor), 0) AS total
           FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
           WHERE pa.charge_id = ? AND p.status != 'reversed'`
        )
        .get(chg.id)?.total || 0;
      const remaining = chg.amount_minor - alreadyPaid;
      if (alloc.amountMinor > remaining) {
        throw new HttpError(400, `Allocation exceeds remaining balance (${remaining / 100} INR) on ${chg.charge_number}.`);
      }

      db.prepare(
        `INSERT INTO payment_allocations (id, payment_id, charge_id, amount_minor, created_at_utc)
         VALUES (?, ?, ?, ?, ?)`
      ).run(randomUUID(), paymentId, chg.id, alloc.amountMinor, now);

      const recalc = recalculateChargeStatus(db, chg.id);
      updatedCharges.push({ chargeId: chg.id, chargeNumber: chg.charge_number, ...recalc });

      // Cancel stale payment_pending reminders if settled
      if (recalc?.status === 'paid') {
        db.prepare(
          `UPDATE outbox_messages SET status = 'cancelled', suppression_reason = 'Charge paid', updated_at_utc = ?
           WHERE related_charge_id = ? AND template_key = 'payment_pending' AND status = 'pending'`
        ).run(now, chg.id);
      }
    }

    const recipient = firstCharge.payer_contact_id
      ? db.prepare('SELECT id AS contact_id, phone FROM contacts WHERE id = ?').get(firstCharge.payer_contact_id)
      : getMemberPrimaryRecipient(db, firstCharge.member_id);

    enqueueOutboxMessage(db, {
      idempotencyKey: `pay_confirmed:${paymentId}`,
      templateKey: 'payment_confirmed',
      recipientPhone: recipient?.phone || null,
      recipientContactId: recipient?.contact_id || null,
      recipientMemberId: firstCharge.member_id,
      relatedChargeId: firstCharge.id,
      variables: {
        memberName: cleanAllocs.length > 1 ? 'Swimora Family' : (db.prepare('SELECT full_name FROM members WHERE id = ?').get(firstCharge.member_id)?.full_name || 'Member'),
        planName: firstCharge.description,
        amount: formatInrAmount(totalMinor / 100),
      },
    });

    writeAuditEvent(db, {
      actor,
      action: 'payment.recorded_manual',
      entityType: 'payment',
      entityId: paymentId,
      reason: `Receipt ${receiptNo}`,
      after: { method, totalMinor, allocations: cleanAllocs },
    });

    return { paymentId, receiptNumber: receiptNo, totalMinor, updatedCharges };
  });
}

/**
 * Segregation of duties: requester can request a reversal; ONLY a DIFFERENT user with finance:approve may approve it.
 */
export function requestPaymentReversal(db, { actor, paymentId, amountMinor = null, reason }) {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) throw new HttpError(400, 'A reason is required to request a reversal.');
  const pay = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!pay) throw new HttpError(404, 'Payment not found.');
  if (pay.status === 'reversed') throw new HttpError(400, 'Payment is already reversed.');

  const revMinor = amountMinor ? Math.round(Number(amountMinor)) : pay.amount_minor;
  if (!Number.isInteger(revMinor) || revMinor <= 0 || revMinor > pay.amount_minor) {
    throw new HttpError(400, 'Reversal amount must be between ₹0.01 and the original payment amount.');
  }

  const id = randomUUID();
  const now = nowUtcIso();
  db.prepare(
    `INSERT INTO payment_reversals (id, payment_id, amount_minor, reason, status, requested_by, requested_at_utc)
     VALUES (?, ?, ?, ?, 'requested', ?, ?)`
  ).run(id, paymentId, revMinor, cleanReason, actor.id, now);

  writeAuditEvent(db, {
    actor,
    action: 'payment_reversal.requested',
    entityType: 'payment_reversal',
    entityId: id,
    reason: cleanReason,
    after: { paymentId, amountMinor: revMinor },
  });
  return { id, status: 'requested', paymentId, amountMinor: revMinor };
}

export function decidePaymentReversal(db, { actor, reversalId, decision, note = '' }) {
  const now = nowUtcIso();
  return withImmediateTransaction(db, () => {
    const rev = db.prepare('SELECT * FROM payment_reversals WHERE id = ?').get(reversalId);
    if (!rev) throw new HttpError(404, 'Reversal request not found.');
    if (rev.status !== 'requested') throw new HttpError(409, `Reversal request is already ${rev.status}.`);

    // STRICT separation of duties: requester !== approver
    if (rev.requested_by === actor.id) {
      throw new HttpError(403, 'Separation of duties violation: the requester cannot approve or reject their own reversal.');
    }

    if (decision === 'reject') {
      db.prepare("UPDATE payment_reversals SET status = 'rejected', approved_by = ?, approved_at_utc = ?, decision_note = ? WHERE id = ?").run(
        actor.id, now, note, reversalId
      );
      writeAuditEvent(db, { actor, action: 'payment_reversal.rejected', entityType: 'payment_reversal', entityId: reversalId, reason: note });
      return { id: reversalId, status: 'rejected' };
    }

    const pay = db.prepare('SELECT * FROM payments WHERE id = ?').get(rev.payment_id);
    const totalRev = (db
      .prepare("SELECT COALESCE(SUM(amount_minor), 0) AS t FROM payment_reversals WHERE payment_id = ? AND status = 'approved'")
      .get(pay.id)?.t || 0) + rev.amount_minor;

    const nextPayStatus = totalRev >= pay.amount_minor ? 'reversed' : 'partially_reversed';
    db.prepare("UPDATE payment_reversals SET status = 'approved', approved_by = ?, approved_at_utc = ?, decision_note = ? WHERE id = ?").run(
      actor.id, now, note, reversalId
    );
    db.prepare('UPDATE payments SET status = ? WHERE id = ?').run(nextPayStatus, pay.id);

    // Recalculate linked charges WITHOUT deleting attendance or auto-cancelling terms
    const allocs = db.prepare('SELECT charge_id FROM payment_allocations WHERE payment_id = ?').all(pay.id);
    for (const a of allocs) recalculateChargeStatus(db, a.charge_id);

    writeAuditEvent(db, {
      actor,
      action: 'payment_reversal.approved',
      entityType: 'payment_reversal',
      entityId: reversalId,
      reason: note || rev.reason,
      after: { paymentId: pay.id, paymentStatus: nextPayStatus },
    });
    return { id: reversalId, status: 'approved', paymentStatus: nextPayStatus };
  });
}

export async function createOnlineOrder(db, { actor, chargeId, featureFlags, adapter = createRazorpayAdapter(), holdMinutes = 30 }) {
  if (!featureFlags.ENABLE_ONLINE_PAYMENTS) {
    throw new HttpError(403, 'Online payments are currently disabled. Use manual receipt recording instead.');
  }
  const chg = db.prepare('SELECT * FROM charges WHERE id = ?').get(chargeId);
  if (!chg) throw new HttpError(404, 'Charge not found.');
  if (chg.status === 'paid' || chg.status === 'void') {
    throw new HttpError(400, `Cannot create checkout order for a ${chg.status} charge.`);
  }
  const paid = db
    .prepare(
      `SELECT COALESCE(SUM(pa.amount_minor), 0) AS total
       FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
       WHERE pa.charge_id = ? AND p.status != 'reversed'`
    )
    .get(chg.id)?.total || 0;
  const remainingMinor = chg.amount_minor - paid;
  if (remainingMinor <= 0) throw new HttpError(400, 'Charge has zero remaining balance.');

  // Strictly derive order amount server-side in minor units (paise)
  const gatewayOrder = await adapter.createOrder({
    amountMinor: remainingMinor,
    currency: 'INR',
    receipt: chg.charge_number,
  });

  const now = nowUtcIso();
  const holdExp = new Date(Date.now() + holdMinutes * 60_000).toISOString();
  const id = randomUUID();

  db.prepare(
    `INSERT INTO provider_orders
      (id, provider, provider_order_id, provider_account_id, charge_id, expected_amount_minor, currency, checkout_url, hold_expires_at_utc, status, created_by, created_at_utc, updated_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, 'created', ?, ?, ?)`
  ).run(
    id, adapter.provider, gatewayOrder.providerOrderId, gatewayOrder.providerAccountId,
    chg.id, remainingMinor, gatewayOrder.checkoutUrl, holdExp, actor.id, now, now
  );

  writeAuditEvent(db, {
    actor,
    action: 'payment_order.created',
    entityType: 'provider_order',
    entityId: id,
    after: { providerOrderId: gatewayOrder.providerOrderId, expectedAmountMinor: remainingMinor, mode: gatewayOrder.mode },
  });

  return {
    id,
    providerOrderId: gatewayOrder.providerOrderId,
    expectedAmountMinor: remainingMinor,
    currency: 'INR',
    checkoutUrl: gatewayOrder.checkoutUrl,
    mode: gatewayOrder.mode,
    holdExpiresAtUtc: holdExp,
  };
}

/**
 * Signed Razorpay webhook handler:
 *  - Verifies HMAC-SHA256 against EXACT raw bytes
 *  - Deduplicates eventId in `webhook_inbox` and `provider_payment_id` in `payments`
 *  - Matches order, account, currency=INR, amount===expected_amount_minor, status=captured
 *  - Late capture after hold expiry rechecks batch capacity and never overbooks
 *  - Updates ledger, receipt, and outbox ONCE
 */
export function handleRazorpayWebhook(db, { rawBody, signature, eventId, adapter = createRazorpayAdapter() }) {
  const sigValid = verifyRazorpaySignature(rawBody, signature, adapter.webhookSecret);
  let payload;
  try {
    payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));
  } catch {
    throw new HttpError(400, 'Invalid JSON webhook payload.');
  }

  const resolvedEventId = String(eventId || payload?.event_id || payload?.id || randomUUID());
  const eventType = String(payload?.event || 'unknown');
  const now = nowUtcIso();

  if (!sigValid) {
    db.prepare(
      `INSERT OR IGNORE INTO webhook_inbox (id, provider, external_event_id, event_type, signature_valid, payload_raw, status, processing_note, received_at_utc)
       VALUES (?, 'razorpay', ?, ?, 0, ?, 'rejected', 'Invalid webhook signature', ?)`
    ).run(randomUUID(), `invalid:${resolvedEventId}:${randomUUID().slice(0, 6)}`, eventType, String(rawBody), now);
    throw new HttpError(401, 'Invalid webhook signature.');
  }

  return withImmediateTransaction(db, () => {
    const existingInbox = db
      .prepare("SELECT * FROM webhook_inbox WHERE provider = 'razorpay' AND external_event_id = ?")
      .get(resolvedEventId);
    if (existingInbox) {
      return { ok: true, deduplicated: true, status: existingInbox.status };
    }

    const inboxId = randomUUID();
    db.prepare(
      `INSERT INTO webhook_inbox (id, provider, external_event_id, event_type, signature_valid, payload_raw, status, received_at_utc)
       VALUES (?, 'razorpay', ?, ?, 1, ?, 'received', ?)`
    ).run(inboxId, resolvedEventId, eventType, Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody), now);

    const finalizeInbox = (status, note) => {
      db.prepare('UPDATE webhook_inbox SET status = ?, processing_note = ?, processed_at_utc = ? WHERE id = ?').run(
        status, note, nowUtcIso(), inboxId
      );
      return { ok: true, deduplicated: false, status, note };
    };

    if (eventType !== 'payment.captured') {
      return finalizeInbox('ignored_stale', `Ignored non-capture event: ${eventType}`);
    }

    const entity = payload?.payload?.payment?.entity || {};
    const providerOrderId = String(entity.order_id || '');
    const providerPaymentId = String(entity.id || '');
    const amountMinor = Number(entity.amount);
    const currency = String(entity.currency || '');
    const status = String(entity.status || '');
    const accountId = String(payload?.account_id || adapter.accountId);

    const order = db.prepare('SELECT * FROM provider_orders WHERE provider_order_id = ?').get(providerOrderId);
    if (!order) {
      return finalizeInbox('needs_review', `Unknown order_id: ${providerOrderId}`);
    }

    // Deduplicate by provider payment ID
    const existingPayment = db.prepare('SELECT id FROM payments WHERE provider_payment_id = ?').get(providerPaymentId);
    if (existingPayment || order.status === 'captured') {
      return finalizeInbox('processed', 'Payment already recorded (deduplicated).');
    }

    // Validate account, amount, currency, captured status
    if (
      accountId !== order.provider_account_id ||
      currency !== 'INR' ||
      amountMinor !== order.expected_amount_minor ||
      status !== 'captured'
    ) {
      db.prepare("UPDATE provider_orders SET status = 'mismatch', updated_at_utc = ? WHERE id = ?").run(now, order.id);
      return finalizeInbox(
        'needs_review',
        `Mismatch: expected INR ${order.expected_amount_minor} on ${order.provider_account_id}, got ${currency} ${amountMinor} on ${accountId}`
      );
    }

    // Check late capture after hold expiry -> ensure seat capacity is NOT overbooked
    const holdExpired = order.hold_expires_at_utc && order.hold_expires_at_utc <= now;
    if (order.status === 'expired' || holdExpired) {
      db.prepare("UPDATE provider_orders SET status = 'late_capture_review', updated_at_utc = ? WHERE id = ?").run(now, order.id);
      return finalizeInbox('needs_review', 'Late capture received after hold expired. Manual seat check required before allocation.');
    }

    const chg = db.prepare('SELECT * FROM charges WHERE id = ?').get(order.charge_id);
    const paymentId = randomUUID();
    const receiptNo = `RCP-ONL-${paymentId.slice(0, 6).toUpperCase()}`;

    db.prepare(
      `INSERT INTO payments
        (id, receipt_number, payer_contact_id, member_id, method, amount_minor, currency,
         reference_no, provider, provider_order_id, provider_payment_id, received_date_local, status, notes, created_at_utc)
       VALUES (?, ?, ?, ?, 'razorpay_online', ?, 'INR', ?, 'razorpay', ?, ?, ?, 'captured', 'Verified via signed webhook', ?)`
    ).run(
      paymentId, receiptNo, chg.payer_contact_id, chg.member_id, amountMinor,
      providerPaymentId, providerOrderId, providerPaymentId, toIstDateString(now), now
    );

    db.prepare(
      `INSERT INTO payment_allocations (id, payment_id, charge_id, amount_minor, created_at_utc)
       VALUES (?, ?, ?, ?, ?)`
    ).run(randomUUID(), paymentId, chg.id, amountMinor, now);

    db.prepare("UPDATE provider_orders SET status = 'captured', updated_at_utc = ? WHERE id = ?").run(now, order.id);
    recalculateChargeStatus(db, chg.id);

    const recipient = chg.payer_contact_id
      ? db.prepare('SELECT id AS contact_id, phone FROM contacts WHERE id = ?').get(chg.payer_contact_id)
      : getMemberPrimaryRecipient(db, chg.member_id);

    enqueueOutboxMessage(db, {
      idempotencyKey: `pay_confirmed:${providerPaymentId}`,
      templateKey: 'payment_confirmed',
      recipientPhone: recipient?.phone || null,
      recipientContactId: recipient?.contact_id || null,
      recipientMemberId: chg.member_id,
      relatedChargeId: chg.id,
      variables: {
        memberName: db.prepare('SELECT full_name FROM members WHERE id = ?').get(chg.member_id)?.full_name || 'Member',
        planName: chg.description,
        amount: formatInrAmount(amountMinor / 100),
      },
    });

    return finalizeInbox('processed', `Captured ${receiptNo} (${providerPaymentId}).`);
  });
}
