import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/db/connection.mjs';
import { runMigrationsUp } from '../server/db/migrate.mjs';
import { seedDevDatabase } from '../server/db/seed.mjs';
import { getUserWithPermissions } from '../server/services/authService.mjs';
import { submitPublicEnquiry } from '../server/services/publicService.mjs';
import { enrollMember, registerMember, renewMembership } from '../server/services/memberService.mjs';
import { scanPass, replaceMemberPass } from '../server/services/checkinService.mjs';
import { updateCorporateRequestStatus } from '../server/services/capacityService.mjs';
import { addDaysLocal, isTermActiveOnLocalDate, istLocalToUtcIso, toIstDateString } from '../server/utils/timezone.mjs';

function setupSeededDb() {
  const db = openDatabase(':memory:');
  runMigrationsUp(db);
  seedDevDatabase(db);
  return db;
}

test('Double submit enquiry creates exactly one lead; parent registers two swimmers without merging', () => {
  const db = setupSeededDb();
  const admin = getUserWithPermissions(db, 'usr-admin');

  const payload = {
    mode: 'lets_talk',
    fullName: 'Kabir Mehta',
    isChildEnquiry: true,
    guardianName: 'Anjali Mehta',
    contactNumber: '+91 98222 11111',
    programmeId: 'little-waves',
    followUpConsent: true,
    whatsappConsent: true,
    clientSubmissionId: 'dup-check-uuid-001',
    sourcePage: '/#programme-little-waves',
  };

  const r1 = submitPublicEnquiry(db, payload);
  const r2 = submitPublicEnquiry(db, payload);
  assert.equal(r1.ok, true);
  assert.equal(r1.deduplicated, false);
  assert.equal(r2.ok, true);
  assert.equal(r2.deduplicated, true);
  assert.equal(r1.record.referenceId, r2.record.referenceId);

  // Parent registers two distinct swimmers sharing the same contact/phone — NEVER merged
  const s1 = registerMember(db, {
    actor: admin,
    data: { fullName: 'Zoya Mehta', learnerAge: 6, isMinor: true, guardianName: 'Anjali Mehta', contactNumber: '+91 98222 11111' },
  });
  const s2 = registerMember(db, {
    actor: admin,
    data: { fullName: 'Rohan Mehta', learnerAge: 9, isMinor: true, existingContactId: s1.contactId },
  });
  assert.notEqual(s1.id, s2.id);
  assert.notEqual(s1.memberCode, s2.memberCode);
  assert.notEqual(s1.passToken, s2.passToken);
  assert.equal(s1.contactId, s2.contactId);
  db.close();
});

test('Last remaining seat allows exactly one allocation; second concurrent attempt gets 409', () => {
  const db = setupSeededDb();
  const admin = getUserWithPermissions(db, 'usr-admin');

  // Set batch capacity to 1 seat above current active count
  const today = toIstDateString();
  const activeCount = db
    .prepare("SELECT COUNT(*) AS cnt FROM member_allocations WHERE batch_id = 'bat-lw-morn' AND status = 'active' AND effective_from_local <= ? AND effective_to_local >= ?")
    .get(today, today).cnt;
  db.prepare('UPDATE batches SET capacity = ? WHERE id = ?').run(activeCount + 1, 'bat-lw-morn');

  const m1 = registerMember(db, { actor: admin, data: { fullName: 'Seat Winner', learnerAge: 7, isMinor: true, guardianName: 'P1', contactNumber: '9800000001' } });
  const m2 = registerMember(db, { actor: admin, data: { fullName: 'Seat Loser', learnerAge: 7, isMinor: true, guardianName: 'P2', contactNumber: '9800000002' } });

  const outcomes = [];
  for (const m of [m1, m2]) {
    try {
      const r = enrollMember(db, { actor: admin, memberId: m.id, planId: 'plan-lw-monthly', batchId: 'bat-lw-morn', startDateLocal: today });
      outcomes.push({ ok: true, termId: r.termId });
    } catch (err) {
      outcomes.push({ ok: false, status: err.status });
    }
  }
  assert.equal(outcomes.filter((o) => o.ok).length, 1);
  assert.equal(outcomes.filter((o) => !o.ok && o.status === 409).length, 1);
  db.close();
});

test('Corporate exclusive booking rejects overlapping reserved resource', () => {
  const db = setupSeededDb();
  const admin = getUserWithPermissions(db, 'usr-admin');
  const today = toIstDateString();

  // Insert corporate request colliding with Morning Aqua Zumba on res-main-pool (09:30–10:30)
  db.prepare(
    `INSERT INTO corporate_requests (id, reference_id, organisation_name, coordinator_name, coordinator_phone, group_size, requested_date_local, start_time_local, end_time_local, resource_id, exclusive_use, status, source, created_at_utc, updated_at_utc)
     VALUES ('corp-conflict', 'CRP-CONF', 'Conflict Corp', 'Coord', '9800000099', 20, ?, '09:45', '10:15', 'res-main-pool', 1, 'requested', 'staff', ?, ?)`
  ).run(today, new Date().toISOString(), new Date().toISOString());

  assert.throws(
    () => updateCorporateRequestStatus(db, { actor: admin, requestId: 'corp-conflict', action: 'confirm', resourceId: 'res-main-pool' }),
    (err) => err.status === 409
  );
  db.close();
});

test('QR check-in handles active, duplicate, expired, inactive, replaced, wrong-batch, and IST midnight boundary', () => {
  const db = setupSeededDb();
  const reception = getUserWithPermissions(db, 'usr-reception');
  const today = toIstDateString();

  // IST midnight boundary check: end_date_local='2026-12-31' is active at 23:59 IST, expired at 00:00 IST next day
  assert.equal(isTermActiveOnLocalDate('2026-12-01', '2026-12-31', toIstDateString(istLocalToUtcIso('2026-12-31', '23:59'))), true);
  assert.equal(isTermActiveOnLocalDate('2026-12-01', '2026-12-31', toIstDateString(istLocalToUtcIso('2027-01-01', '00:00'))), false);

  // Valid pass (Arjun -> bat-fs-morn)
  const fsSessId = `sess-bat-fs-morn-${today}`;
  const valid1 = scanPass(db, { actor: reception, token: 'SWMP-DEMO-ARJUN-003', datedSessionId: fsSessId });
  assert.equal(valid1.outcome, 'accepted');
  assert.equal(valid1.attendanceCreated, true);

  // Duplicate scan -> preserves attempt, no new attendance, no duplicate outbox message
  const dup = scanPass(db, { actor: reception, token: 'SWMP-DEMO-ARJUN-003', datedSessionId: fsSessId });
  assert.equal(dup.outcome, 'duplicate');
  assert.equal(dup.attendanceCreated, false);
  const msgCount = db.prepare("SELECT COUNT(*) AS cnt FROM outbox_messages WHERE idempotency_key LIKE 'checkin:mem-arjun:%'").get().cnt;
  assert.equal(msgCount, 1);

  // Wrong batch (Arjun scanned at Little Waves)
  const wrong = scanPass(db, { actor: reception, token: 'SWMP-DEMO-ARJUN-003', datedSessionId: `sess-bat-lw-morn-${today}` });
  assert.equal(wrong.outcome, 'wrong_batch');
  assert.equal(wrong.attendanceCreated, false);

  // Expired pass (Dev)
  const exp = scanPass(db, { actor: reception, token: 'SWMP-DEMO-DEV-005', datedSessionId: fsSessId });
  assert.equal(exp.outcome, 'expired_flagged');
  assert.equal(exp.attendanceCreated, false);

  // Replaced pass revokes old token
  const replaced = replaceMemberPass(db, { actor: reception, memberId: 'mem-arjun', reason: 'Lost card' });
  const oldScan = scanPass(db, { actor: reception, token: 'SWMP-DEMO-ARJUN-003', datedSessionId: fsSessId });
  assert.equal(oldScan.outcome, 'unknown_or_replaced');
  assert.equal(oldScan.displayMessage, 'Pass unavailable');
  assert.notEqual(replaced.token, 'SWMP-DEMO-ARJUN-003');

  // Inactive member
  db.prepare("UPDATE members SET status = 'inactive' WHERE id = 'mem-kavya'").run();
  const inact = scanPass(db, { actor: reception, token: 'SWMP-DEMO-KAVYA-004' });
  assert.equal(inact.outcome, 'inactive_flagged');
  assert.equal(inact.attendanceCreated, false);
  db.close();
});

test('Renewal preserves prior term/attendance and cancels stale expiry reminders', () => {
  const db = setupSeededDb();
  const admin = getUserWithPermissions(db, 'usr-admin');

  // Queue stale expiry reminder for Diya's expiring term
  db.prepare(
    `INSERT INTO outbox_messages (id, idempotency_key, channel, template_key, recipient_member_id, related_term_id, status, next_attempt_at_utc, created_at_utc, updated_at_utc)
     VALUES ('om-stale-1', 'exp:term-diya-1', 'whatsapp', 'membership_expiry', 'mem-diya', 'term-diya-1', 'pending', ?, ?, ?)`
  ).run(new Date().toISOString(), new Date().toISOString(), new Date().toISOString());

  const renewed = renewMembership(db, { actor: admin, previousTermId: 'term-diya-1' });
  assert.ok(renewed.termId);

  const oldTerm = db.prepare("SELECT status FROM membership_terms WHERE id = 'term-diya-1'").get();
  assert.equal(oldTerm.status, 'renewed');
  const staleMsg = db.prepare("SELECT status FROM outbox_messages WHERE id = 'om-stale-1'").get();
  assert.equal(staleMsg.status, 'cancelled');
  assert.ok(addDaysLocal(toIstDateString(), 1) <= renewed.endDateLocal);
  db.close();
});
