import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../server/db/connection.mjs';
import { runMigrationsDown, runMigrationsUp } from '../server/db/migrate.mjs';
import { backupDatabase, restoreDatabase } from '../server/db/backup.mjs';
import { seedDevDatabase } from '../server/db/seed.mjs';
import { getUserWithPermissions, hasPermission } from '../server/services/authService.mjs';
import { getOverviewSummary, runReport } from '../server/services/reportService.mjs';
import { toIstDateString } from '../server/utils/timezone.mjs';

test('All 6 reports reconcile identically to Overview dashboard KPIs; export permission gated separately', () => {
  const db = openDatabase(':memory:');
  runMigrationsUp(db);
  seedDevDatabase(db);
  const superAdmin = getUserWithPermissions(db, 'usr-super');
  const reception = getUserWithPermissions(db, 'usr-reception');
  const today = toIstDateString();

  const overview = getOverviewSummary(db, { user: superAdmin, scope: 'all', dateLocal: today });

  const repMembers = runReport(db, { user: superAdmin, reportType: 'members', startDate: today, endDate: today });
  assert.equal(repMembers.totals.distinctMembers, overview.kpis.totalMembers);
  assert.equal(repMembers.totals.activeTerms, overview.kpis.activeTerms);

  const repAttendance = runReport(db, { user: superAdmin, reportType: 'attendance', startDate: today, endDate: today });
  assert.equal(repAttendance.totals.acceptedVisits, overview.kpis.todayCheckIns);

  const repAttempts = runReport(db, { user: superAdmin, reportType: 'checkin_attempts', startDate: today, endDate: today });
  assert.ok(repAttempts.totals.totalAttempts >= repAttendance.totals.acceptedVisits);

  const repExpiry = runReport(db, { user: superAdmin, reportType: 'expiry', startDate: today, endDate: '2099-12-31' });
  assert.ok(repExpiry.totals.totalTerms >= overview.kpis.activeTerms);

  const repPayments = runReport(db, { user: superAdmin, reportType: 'payment_status', startDate: today, endDate: today });
  assert.equal(repPayments.totals.totalOutstandingMinor, overview.kpis.outstandingMinor);
  assert.equal(repPayments.totals.openBalancesCount, overview.kpis.openBalances);

  const repBatch = runReport(db, { user: superAdmin, reportType: 'batch_summary', startDate: today, endDate: today });
  assert.equal(repBatch.totals.totalAcceptedVisits, overview.kpis.todayCheckIns);

  // Export permission restricted separately from read
  assert.equal(hasPermission(superAdmin, 'reports', 'export'), true);
  assert.equal(hasPermission(reception, 'reports', 'export'), false);
  db.close();
});

test('Migration rollback up->down->up and SQLite backup/restore integrity check pass', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'swimora-backup-'));
  const dbPath = join(dir, 'live.sqlite');
  const backupPath = join(dir, 'backup.sqlite');
  const restoredPath = join(dir, 'restored.sqlite');

  try {
    const db = openDatabase(dbPath);
    const up1 = runMigrationsUp(db);
    assert.deepEqual(up1, ['001_initial_schema']);
    seedDevDatabase(db);

    const outPath = await backupDatabase(db, backupPath);
    assert.equal(outPath, backupPath);
    db.close();

    // Restore and confirm member rows + integrity check
    const restored = await restoreDatabase(backupPath, restoredPath);
    assert.equal(restored.integrity, 'ok');
    const checkDb = openDatabase(restoredPath);
    assert.equal(checkDb.prepare('SELECT COUNT(*) AS cnt FROM members').get().cnt, 5);

    // Rollback and re-apply cleanly on disposable DB
    const down = runMigrationsDown(checkDb, 1);
    assert.deepEqual(down, ['001_initial_schema']);
    const up2 = runMigrationsUp(checkDb);
    assert.deepEqual(up2, ['001_initial_schema']);
    checkDb.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
