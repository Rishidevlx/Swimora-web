import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { openDatabase } from '../server/db/connection.mjs';
import { runMigrationsUp } from '../server/db/migrate.mjs';
import { seedDevDatabase } from '../server/db/seed.mjs';
import { getUserWithPermissions } from '../server/services/authService.mjs';
import { submitPublicEnquiry } from '../server/services/publicService.mjs';
import { handleCalendlyWebhook } from '../server/services/calendlyService.mjs';
import { createOnlineOrder, handleRazorpayWebhook } from '../server/services/financeService.mjs';
import { createRazorpayAdapter } from '../server/adapters/razorpayAdapter.mjs';
import { enqueueOutboxMessage, processOutboxBatch } from '../server/services/whatsappService.mjs';
import { scanPass } from '../server/services/checkinService.mjs';
import { toIstDateString } from '../server/utils/timezone.mjs';

function signCalendly(raw, key) {
  const t = '1735000000';
  const v1 = createHmac('sha256', key).update(`${t}.${raw}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

test('Calendly out-of-order reschedule (BOTH orders) leaves one scheduled consultation and zero class allocations', () => {
  const key = 'test-cal-key';

  for (const order of ['create_first', 'cancel_first']) {
    const db = openDatabase(':memory:');
    runMigrationsUp(db);
    seedDevDatabase(db);
    const enq = submitPublicEnquiry(db, {
      mode: 'lets_talk',
      fullName: 'Call Tester',
      contactNumber: '+91 98111 00009',
      programmeId: 'the-first-stroke',
      followUpConsent: true,
      clientSubmissionId: `cal-${order}`,
    });
    const ref = enq.record.referenceId;
    const allocBefore = db.prepare('SELECT COUNT(*) AS cnt FROM member_allocations').get().cnt;

    const createEvt = JSON.stringify({
      event: 'invitee.created',
      event_id: `ev-c-${order}`,
      payload: {
        uri: 'https://api.calendly.com/invitees/OLD-1',
        name: 'Call Tester',
        scheduled_event: { uri: 'https://api.calendly.com/events/E1', name: 'Intro Call', start_time: '2026-12-30T05:00:00Z' },
        tracking: { utm_content: ref },
      },
    });
    const cancelEvt = JSON.stringify({
      event: 'invitee.canceled',
      event_id: `ev-x-${order}`,
      payload: {
        uri: 'https://api.calendly.com/invitees/OLD-1',
        new_invitee: 'https://api.calendly.com/invitees/NEW-2',
        rescheduled: true,
        tracking: { utm_content: ref },
      },
    });
    const newCreateEvt = JSON.stringify({
      event: 'invitee.created',
      event_id: `ev-c2-${order}`,
      payload: {
        uri: 'https://api.calendly.com/invitees/NEW-2',
        old_invitee: 'https://api.calendly.com/invitees/OLD-1',
        name: 'Call Tester',
        scheduled_event: { uri: 'https://api.calendly.com/events/E2', name: 'Intro Call', start_time: '2026-12-31T05:00:00Z' },
        tracking: { utm_content: ref },
      },
    });

    const seq = order === 'create_first' ? [createEvt, cancelEvt, newCreateEvt] : [cancelEvt, newCreateEvt, createEvt];
    for (const raw of seq) {
      handleCalendlyWebhook(db, { rawBody: raw, signatureHeader: signCalendly(raw, key), signingKey: key });
    }

    const scheduled = db.prepare("SELECT COUNT(*) AS cnt FROM consultations WHERE enquiry_id = ? AND status = 'scheduled'").get(enq.record.id).cnt;
    assert.equal(scheduled, 1, `Expected 1 active consultation for ${order}`);

    const allocAfter = db.prepare('SELECT COUNT(*) AS cnt FROM member_allocations').get().cnt;
    assert.equal(allocAfter, allocBefore, 'Calendly must NEVER allocate a swimming class seat');
    db.close();
  }
});

test('Razorpay webhooks: invalid sig rejected, duplicate posts once, wrong amount mismatched, late capture flagged', async () => {
  const db = openDatabase(':memory:');
  runMigrationsUp(db);
  seedDevDatabase(db);
  const fin = getUserWithPermissions(db, 'usr-finance');
  const adapter = createRazorpayAdapter({ webhookSecret: 'whsec_test_123', accountId: 'acc_test_1' });

  // Create order server-side for Arjun's partial balance (₹1,500 = 150000 paise)
  const order = await createOnlineOrder(db, {
    actor: fin,
    chargeId: 'chg-arjun-1',
    featureFlags: { ENABLE_ONLINE_PAYMENTS: true },
    adapter,
  });
  assert.equal(order.expectedAmountMinor, 150000);

  const makePayload = (amt, payId) => JSON.stringify({
    event: 'payment.captured',
    account_id: 'acc_test_1',
    payload: { payment: { entity: { id: payId, order_id: order.providerOrderId, amount: amt, currency: 'INR', status: 'captured' } } },
  });
  const sign = (raw) => createHmac('sha256', 'whsec_test_123').update(raw).digest('hex');

  // 1. Invalid signature -> 401
  const badRaw = makePayload(150000, 'pay_bad_sig');
  assert.throws(
    () => handleRazorpayWebhook(db, { rawBody: badRaw, signature: 'badhex', eventId: 'evt_bad', adapter }),
    (err) => err.status === 401
  );

  // 2. Wrong amount -> needs_review, unpaid
  const wrongRaw = makePayload(50000, 'pay_wrong_amt');
  const wrongRes = handleRazorpayWebhook(db, { rawBody: wrongRaw, signature: sign(wrongRaw), eventId: 'evt_wrong', adapter });
  assert.equal(wrongRes.status, 'needs_review');
  assert.equal(db.prepare("SELECT status FROM charges WHERE id = 'chg-arjun-1'").get().status, 'partial');

  // 3. Valid capture + duplicate replay -> posts ONCE
  const okRaw = makePayload(150000, 'pay_ok_1');
  const ok1 = handleRazorpayWebhook(db, { rawBody: okRaw, signature: sign(okRaw), eventId: 'evt_ok_1', adapter });
  const ok2 = handleRazorpayWebhook(db, { rawBody: okRaw, signature: sign(okRaw), eventId: 'evt_ok_1', adapter });
  assert.equal(ok1.status, 'processed');
  assert.equal(ok2.deduplicated, true);
  assert.equal(db.prepare("SELECT status FROM charges WHERE id = 'chg-arjun-1'").get().status, 'paid');
  assert.equal(db.prepare("SELECT COUNT(*) AS cnt FROM payments WHERE provider_payment_id = 'pay_ok_1'").get().cnt, 1);

  // 4. Late capture after hold expires -> flagged late_capture_review (no auto overbooking)
  const lateOrder = await createOnlineOrder(db, {
    actor: fin,
    chargeId: 'chg-dev-1',
    featureFlags: { ENABLE_ONLINE_PAYMENTS: true },
    adapter,
    holdMinutes: -5,
  });
  const lateRaw = JSON.stringify({
    event: 'payment.captured',
    account_id: 'acc_test_1',
    payload: { payment: { entity: { id: 'pay_late_1', order_id: lateOrder.providerOrderId, amount: 400000, currency: 'INR', status: 'captured' } } },
  });
  const lateRes = handleRazorpayWebhook(db, { rawBody: lateRaw, signature: sign(lateRaw), eventId: 'evt_late_1', adapter });
  assert.equal(lateRes.status, 'needs_review');
  assert.equal(db.prepare('SELECT status FROM provider_orders WHERE provider_order_id = ?').get(lateOrder.providerOrderId).status, 'late_capture_review');
  db.close();
});

test('WhatsApp opt-out suppresses messages and provider outage never rolls back attendance', async () => {
  const db = openDatabase(':memory:');
  runMigrationsUp(db);
  seedDevDatabase(db);
  const reception = getUserWithPermissions(db, 'usr-reception');
  const today = toIstDateString();

  // Kavya opted OUT of WhatsApp
  const kavyaScan = scanPass(db, { actor: reception, token: 'SWMP-DEMO-KAVYA-004', datedSessionId: `sess-bat-az-morn-${today}` });
  assert.equal(kavyaScan.outcome, 'accepted');

  // Failing provider outage adapter
  const failingAdapter = {
    mode: 'failing_sandbox',
    async send() { throw new Error('Simulated WhatsApp 503 outage'); },
  };
  enqueueOutboxMessage(db, {
    idempotencyKey: 'test-optin-fail',
    templateKey: 'welcome',
    recipientMemberId: 'mem-arjun',
    recipientPhone: '+91 90000 20002',
    variables: { memberName: 'Arjun', planName: 'First Stroke', expiryDate: '2027-01-31' },
  });

  const summary = await processOutboxBatch(db, { adapter: failingAdapter, featureFlags: {} });
  assert.ok(summary.suppressed >= 1, 'Opted-out recipient must be suppressed');
  assert.ok(summary.failed >= 1, 'Provider failure must stay visible in outbox');

  // Attendance committed BEFORE delivery MUST remain intact
  const att = db.prepare("SELECT status FROM attendance_records WHERE member_id = 'mem-kavya' AND attendance_date_local = ?").get(today);
  assert.equal(att.status, 'present');
  db.close();
});
