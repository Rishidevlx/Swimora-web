import { fileURLToPath } from 'node:url';
import { DEFAULT_DB_PATH, openDatabase } from '../db/connection.mjs';
import { runMigrationsUp } from '../db/migrate.mjs';
import { getFeatureFlags } from '../config/featureFlags.mjs';
import { processOutboxBatch } from '../services/whatsappService.mjs';
import { nowUtcIso } from '../utils/timezone.mjs';

export function expireProvisionalHolds(db, nowIso = nowUtcIso()) {
  const expiredCorp = db
    .prepare(
      `SELECT id FROM corporate_requests WHERE status = 'held' AND hold_expires_at_utc IS NOT NULL AND hold_expires_at_utc <= ?`
    )
    .all(nowIso);
  for (const c of expiredCorp) {
    db.prepare(`UPDATE corporate_requests SET status = 'cancelled', updated_at_utc = ? WHERE id = ?`).run(nowIso, c.id);
    db.prepare(
      `UPDATE resource_reservations SET status = 'released' WHERE corporate_request_id = ? AND status = 'held'`
    ).run(c.id);
  }
  const expiredOrders = db
    .prepare(
      `UPDATE provider_orders SET status = 'expired', updated_at_utc = ?
       WHERE status = 'created' AND hold_expires_at_utc IS NOT NULL AND hold_expires_at_utc <= ?`
    )
    .run(nowIso, nowIso);
  return { releasedCorporateHolds: expiredCorp.length, expiredProviderOrders: expiredOrders.changes };
}

export async function runWorkerTick(db, options = {}) {
  const featureFlags = options.featureFlags || getFeatureFlags();
  const holds = expireProvisionalHolds(db, options.nowIso);
  const outbox = await processOutboxBatch(db, {
    adapter: options.adapter,
    featureFlags,
    nowIso: options.nowIso,
  });
  return { holds, outbox };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = openDatabase(DEFAULT_DB_PATH);
  runMigrationsUp(db);
  const once = process.argv.includes('--once');
  const tick = async () => {
    const res = await runWorkerTick(db);
    if (once || res.outbox.processed > 0 || res.holds.releasedCorporateHolds > 0) {
      console.log(JSON.stringify({ ts: nowUtcIso(), ...res }));
    }
  };
  await tick();
  if (once) {
    db.close();
  } else {
    setInterval(() => {
      void tick().catch((err) => console.error('Worker tick failed:', err.message));
    }, 10_000);
    console.log('Swimora outbox worker running (10s interval).');
  }
}
