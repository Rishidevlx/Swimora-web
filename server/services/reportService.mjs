import { addDaysLocal, toIstDateString } from '../utils/timezone.mjs';

/**
 * Single source of truth for BOTH Overview dashboard KPIs AND all 6 standard reports.
 * Counts distinct people separately from active membership terms, and accepted visits
 * separately from distinct members.
 */
export function getOverviewSummary(db, { user, scope = 'all', dateLocal = toIstDateString() }) {
  const isAssigned = scope === 'assigned';
  if (isAssigned && !user.trainerId) {
    return {
      facilityDateLocal: dateLocal,
      facilityTimezone: 'Asia/Kolkata',
      kpis: { totalMembers: 0, activeTerms: 0, todayCheckIns: 0, todaySessions: 0, expiringSoon: 0, outstandingMinor: 0, openBalances: 0 },
      todaySessions: [],
      needsAttention: { unassignedEnquiries: 0, corporateRequests: 0, checkinsToReview: 0, remindersDue: 0 },
      recentActivity: [],
    };
  }

  const expiryWindowEnd = addDaysLocal(dateLocal, 7);

  const totalMembers = isAssigned
    ? db.prepare(
        `SELECT COUNT(DISTINCT m.id) AS cnt FROM members m
         JOIN member_allocations a ON a.member_id = m.id
         JOIN batches b ON b.id = a.batch_id
         WHERE m.status = 'active' AND a.status = 'active' AND b.trainer_id = ?`
      ).get(user.trainerId)?.cnt || 0
    : db.prepare("SELECT COUNT(*) AS cnt FROM members WHERE status = 'active'").get()?.cnt || 0;

  const activeTerms = isAssigned
    ? db.prepare(
        `SELECT COUNT(DISTINCT t.id) AS cnt FROM membership_terms t
         JOIN member_allocations a ON a.membership_term_id = t.id
         JOIN batches b ON b.id = a.batch_id
         WHERE t.status = 'active' AND t.start_date_local <= ? AND t.end_date_local >= ? AND b.trainer_id = ?`
      ).get(dateLocal, dateLocal, user.trainerId)?.cnt || 0
    : db.prepare(
        "SELECT COUNT(*) AS cnt FROM membership_terms WHERE status = 'active' AND start_date_local <= ? AND end_date_local >= ?"
      ).get(dateLocal, dateLocal)?.cnt || 0;

  const todayCheckIns = isAssigned
    ? db.prepare(
        `SELECT COUNT(*) AS cnt FROM attendance_records ar
         JOIN batches b ON b.id = ar.batch_id
         WHERE ar.attendance_date_local = ? AND ar.status = 'present' AND b.trainer_id = ?`
      ).get(dateLocal, user.trainerId)?.cnt || 0
    : db.prepare(
        "SELECT COUNT(*) AS cnt FROM attendance_records WHERE attendance_date_local = ? AND status = 'present'"
      ).get(dateLocal)?.cnt || 0;

  const sessClauses = ["ds.session_date_local = ?", "ds.status = 'scheduled'"];
  const sessParams = [dateLocal];
  if (isAssigned) {
    sessClauses.push('ds.trainer_id = ?');
    sessParams.push(user.trainerId);
  }
  const todaySessions = db
    .prepare(
      `SELECT ds.id, ds.start_time_local, ds.end_time_local, ds.capacity,
         b.id AS batch_id, b.name AS batch_name, p.short_title AS programme_name,
         (SELECT COUNT(*) FROM member_allocations a WHERE a.batch_id = b.id AND a.status = 'active' AND a.effective_from_local <= ? AND a.effective_to_local >= ?) AS seats_allocated,
         (SELECT COUNT(*) FROM attendance_records ar WHERE ar.dated_session_id = ds.id AND ar.status = 'present') AS present_count
       FROM dated_sessions ds
       JOIN batches b ON b.id = ds.batch_id
       JOIN programmes p ON p.id = b.programme_id
       WHERE ${sessClauses.join(' AND ')}
       ORDER BY ds.start_time_local ASC`
    )
    .all(dateLocal, dateLocal, ...sessParams);

  const expiringSoon = isAssigned
    ? db.prepare(
        `SELECT COUNT(DISTINCT t.id) AS cnt FROM membership_terms t
         JOIN member_allocations a ON a.membership_term_id = t.id
         JOIN batches b ON b.id = a.batch_id
         WHERE t.status = 'active' AND t.end_date_local >= ? AND t.end_date_local <= ? AND b.trainer_id = ?`
      ).get(dateLocal, expiryWindowEnd, user.trainerId)?.cnt || 0
    : db.prepare(
        "SELECT COUNT(*) AS cnt FROM membership_terms WHERE status = 'active' AND end_date_local >= ? AND end_date_local <= ?"
      ).get(dateLocal, expiryWindowEnd)?.cnt || 0;

  // Hide finance KPIs from trainers
  let outstandingMinor = null;
  let openBalances = null;
  if (!isAssigned && (user.isSuperAdmin || user.permissions?.['finance:read'] === 'all')) {
    const chgRows = db
      .prepare("SELECT id, amount_minor FROM charges WHERE status IN ('open', 'partial')")
      .all();
    const paidStmt = db.prepare(
      `SELECT COALESCE(SUM(pa.amount_minor), 0) AS total
       FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
       WHERE pa.charge_id = ? AND p.status != 'reversed'`
    );
    outstandingMinor = 0;
    openBalances = 0;
    for (const c of chgRows) {
      const bal = Math.max(0, c.amount_minor - (paidStmt.get(c.id)?.total || 0));
      if (bal > 0) {
        outstandingMinor += bal;
        openBalances += 1;
      }
    }
  }

  const unassignedEnquiries = isAssigned
    ? 0
    : db.prepare("SELECT COUNT(*) AS cnt FROM enquiries WHERE status = 'new' AND owner_user_id IS NULL AND merged_into_enquiry_id IS NULL").get()?.cnt || 0;
  const corporateRequests = isAssigned
    ? 0
    : db.prepare("SELECT COUNT(*) AS cnt FROM corporate_requests WHERE status = 'requested'").get()?.cnt || 0;
  const checkinsToReview = isAssigned
    ? db.prepare(
        `SELECT COUNT(*) AS cnt FROM scan_attempts sa JOIN batches b ON b.id = sa.batch_id WHERE sa.needs_review = 1 AND b.trainer_id = ?`
      ).get(user.trainerId)?.cnt || 0
    : db.prepare('SELECT COUNT(*) AS cnt FROM scan_attempts WHERE needs_review = 1').get()?.cnt || 0;
  const remindersDue = isAssigned
    ? 0
    : db.prepare("SELECT COUNT(*) AS cnt FROM outbox_messages WHERE status IN ('pending', 'failed')").get()?.cnt || 0;

  const recentActivity = db
    .prepare(
      `SELECT id, actor_email, action, entity_type, entity_id, reason, created_at_utc
       FROM audit_events
       ORDER BY created_at_utc DESC LIMIT 12`
    )
    .all();

  return {
    facilityDateLocal: dateLocal,
    facilityTimezone: 'Asia/Kolkata',
    kpis: {
      totalMembers,
      activeTerms,
      todayCheckIns,
      todaySessions: todaySessions.length,
      expiringSoon,
      outstandingMinor,
      outstandingInr: outstandingMinor !== null ? outstandingMinor / 100 : null,
      openBalances,
    },
    todaySessions,
    needsAttention: {
      unassignedEnquiries,
      corporateRequests,
      checkinsToReview,
      remindersDue,
    },
    recentActivity,
  };
}

/**
 * Generates any of the 6 standard Swimora reports with consistent totals.
 */
export function runReport(db, {
  user,
  scope = 'all',
  reportType,
  startDate = toIstDateString(),
  endDate = toIstDateString(),
  batchId = null,
  planId = null,
  status = null,
}) {
  const isAssigned = scope === 'assigned';
  if (isAssigned && !user.trainerId) {
    return { reportType, totals: {}, rows: [] };
  }

  switch (reportType) {
    case 'members': {
      const clauses = ["m.status != 'archived'"];
      const params = [];
      if (isAssigned) {
        clauses.push(`EXISTS (SELECT 1 FROM member_allocations a JOIN batches b ON b.id = a.batch_id WHERE a.member_id = m.id AND a.status = 'active' AND b.trainer_id = ?)`);
        params.push(user.trainerId);
      }
      if (status) { clauses.push('m.status = ?'); params.push(status); }
      if (batchId) {
        clauses.push(`EXISTS (SELECT 1 FROM member_allocations a WHERE a.member_id = m.id AND a.status = 'active' AND a.batch_id = ?)`);
        params.push(batchId);
      }
      if (planId) {
        clauses.push(`EXISTS (SELECT 1 FROM membership_terms t WHERE t.member_id = m.id AND t.plan_id = ?)`);
        params.push(planId);
      }
      const rows = db
        .prepare(
          `SELECT m.id, m.member_code, m.full_name, m.learner_age, m.status, m.is_minor,
             (SELECT COUNT(*) FROM membership_terms t WHERE t.member_id = m.id AND t.status = 'active' AND t.start_date_local <= ? AND t.end_date_local >= ?) AS active_term_count,
             (SELECT b.name FROM member_allocations a JOIN batches b ON b.id = a.batch_id WHERE a.member_id = m.id AND a.status = 'active' LIMIT 1) AS batch_name
           FROM members m
           WHERE ${clauses.join(' AND ')}
           ORDER BY m.member_code ASC`
        )
        .all(endDate, endDate, ...params);
      const totalActiveTerms = rows.reduce((s, r) => s + (r.active_term_count || 0), 0);
      return {
        reportType: 'members',
        filters: { startDate, endDate, batchId, planId, status },
        totals: { distinctMembers: rows.length, activeTerms: totalActiveTerms },
        rows,
      };
    }

    case 'attendance': {
      const clauses = ['ar.attendance_date_local >= ?', 'ar.attendance_date_local <= ?'];
      const params = [startDate, endDate];
      if (isAssigned) { clauses.push('b.trainer_id = ?'); params.push(user.trainerId); }
      if (batchId) { clauses.push('ar.batch_id = ?'); params.push(batchId); }
      if (status) { clauses.push('ar.status = ?'); params.push(status); }
      const rows = db
        .prepare(
          `SELECT ar.id, ar.attendance_date_local, ar.check_in_at_utc, ar.status, ar.source,
             m.member_code, m.full_name AS member_name, b.name AS batch_name
           FROM attendance_records ar
           JOIN members m ON m.id = ar.member_id
           JOIN batches b ON b.id = ar.batch_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY ar.attendance_date_local DESC, ar.check_in_at_utc DESC`
        )
        .all(...params);
      const presentRows = rows.filter((r) => r.status === 'present');
      const distinctMembers = new Set(presentRows.map((r) => r.member_code)).size;
      return {
        reportType: 'attendance',
        filters: { startDate, endDate, batchId, status },
        totals: { acceptedVisits: presentRows.length, distinctMembers, totalRecords: rows.length },
        rows,
      };
    }

    case 'checkin_attempts': {
      const clauses = ['sa.local_date >= ?', 'sa.local_date <= ?'];
      const params = [startDate, endDate];
      if (isAssigned) { clauses.push('b.trainer_id = ?'); params.push(user.trainerId); }
      if (batchId) { clauses.push('sa.batch_id = ?'); params.push(batchId); }
      if (status) { clauses.push('sa.outcome = ?'); params.push(status); }
      const rows = db
        .prepare(
          `SELECT sa.id, sa.local_date, sa.local_time, sa.outcome, sa.membership_status_snapshot,
             sa.reason, sa.needs_review, m.member_code, m.full_name AS member_name, b.name AS batch_name
           FROM scan_attempts sa
           LEFT JOIN members m ON m.id = sa.member_id
           LEFT JOIN batches b ON b.id = sa.batch_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY sa.scanned_at_utc DESC`
        )
        .all(...params);
      const byOutcome = {};
      for (const r of rows) byOutcome[r.outcome] = (byOutcome[r.outcome] || 0) + 1;
      return {
        reportType: 'checkin_attempts',
        filters: { startDate, endDate, batchId, status },
        totals: { totalAttempts: rows.length, byOutcome, needsReviewCount: rows.filter((r) => r.needs_review).length },
        rows,
      };
    }

    case 'expiry': {
      const clauses = ['t.end_date_local >= ?', 't.end_date_local <= ?'];
      const params = [startDate, endDate];
      if (isAssigned) {
        clauses.push(`EXISTS (SELECT 1 FROM member_allocations a JOIN batches b ON b.id = a.batch_id WHERE a.membership_term_id = t.id AND b.trainer_id = ?)`);
        params.push(user.trainerId);
      }
      if (planId) { clauses.push('t.plan_id = ?'); params.push(planId); }
      if (status) { clauses.push('t.status = ?'); params.push(status); }
      const rows = db
        .prepare(
          `SELECT t.id, t.start_date_local, t.end_date_local, t.status,
             m.member_code, m.full_name AS member_name, p.name AS plan_name
           FROM membership_terms t
           JOIN members m ON m.id = t.member_id
           JOIN plans p ON p.id = t.plan_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY t.end_date_local ASC`
        )
        .all(...params);
      return {
        reportType: 'expiry',
        filters: { startDate, endDate, planId, status },
        totals: {
          totalTerms: rows.length,
          activeExpiring: rows.filter((r) => r.status === 'active').length,
          renewed: rows.filter((r) => r.status === 'renewed').length,
          expired: rows.filter((r) => r.status === 'expired').length,
        },
        rows,
      };
    }

    case 'payment_status': {
      if (isAssigned) {
        throw Object.assign(new Error('Forbidden: trainers cannot view finance reports.'), { status: 403 });
      }
      const clauses = ['1=1'];
      const params = [];
      if (status) { clauses.push('c.status = ?'); params.push(status); }
      const raw = db
        .prepare(
          `SELECT c.id, c.charge_number, c.description, c.amount_minor, c.due_date_local, c.status,
             m.member_code, m.full_name AS member_name
           FROM charges c JOIN members m ON m.id = c.member_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY c.created_at_utc DESC`
        )
        .all(...params);
      const paidStmt = db.prepare(
        `SELECT COALESCE(SUM(pa.amount_minor), 0) AS total
         FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
         WHERE pa.charge_id = ? AND p.status != 'reversed'`
      );
      const rows = raw.map((c) => {
        const paidMinor = paidStmt.get(c.id)?.total || 0;
        const balanceMinor = c.status === 'void' ? 0 : Math.max(0, c.amount_minor - paidMinor);
        return {
          ...c,
          amount_inr: c.amount_minor / 100,
          paid_inr: paidMinor / 100,
          balance_inr: balanceMinor / 100,
          paidMinor,
          balanceMinor,
        };
      });
      return {
        reportType: 'payment_status',
        filters: { startDate, endDate, status },
        totals: {
          chargeCount: rows.length,
          totalBilledMinor: rows.reduce((s, r) => s + r.amount_minor, 0),
          totalPaidMinor: rows.reduce((s, r) => s + r.paidMinor, 0),
          totalOutstandingMinor: rows.reduce((s, r) => s + r.balanceMinor, 0),
          openBalancesCount: rows.filter((r) => r.balanceMinor > 0).length,
        },
        rows,
      };
    }

    case 'batch_summary': {
      const clauses = ["b.status = 'active'"];
      const params = [];
      if (isAssigned) { clauses.push('b.trainer_id = ?'); params.push(user.trainerId); }
      if (batchId) { clauses.push('b.id = ?'); params.push(batchId); }
      const batches = db
        .prepare(
          `SELECT b.id, b.code, b.name, b.slot_group, b.start_time_local, b.end_time_local, b.capacity,
             p.short_title AS programme_name, t.display_name AS trainer_name
           FROM batches b
           JOIN programmes p ON p.id = b.programme_id
           LEFT JOIN trainers t ON t.id = b.trainer_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY b.start_time_local ASC`
        )
        .all(...params);
      const rows = batches.map((b) => {
        const allocated = db
          .prepare("SELECT COUNT(*) AS cnt FROM member_allocations WHERE batch_id = ? AND status = 'active' AND effective_from_local <= ? AND effective_to_local >= ?")
          .get(b.id, endDate, startDate)?.cnt || 0;
        const acceptedVisits = db
          .prepare("SELECT COUNT(*) AS cnt FROM attendance_records WHERE batch_id = ? AND attendance_date_local >= ? AND attendance_date_local <= ? AND status = 'present'")
          .get(b.id, startDate, endDate)?.cnt || 0;
        const sessionsHeld = db
          .prepare("SELECT COUNT(*) AS cnt FROM dated_sessions WHERE batch_id = ? AND session_date_local >= ? AND session_date_local <= ? AND status = 'scheduled'")
          .get(b.id, startDate, endDate)?.cnt || 0;
        return {
          ...b,
          allocated,
          remaining: Math.max(0, b.capacity - allocated),
          sessionsHeld,
          acceptedVisits,
        };
      });
      return {
        reportType: 'batch_summary',
        filters: { startDate, endDate, batchId },
        totals: {
          batchCount: rows.length,
          totalCapacity: rows.reduce((s, r) => s + r.capacity, 0),
          totalAllocated: rows.reduce((s, r) => s + r.allocated, 0),
          totalAcceptedVisits: rows.reduce((s, r) => s + r.acceptedVisits, 0),
        },
        rows,
      };
    }

    default:
      throw Object.assign(new Error(`Unknown report type: ${reportType}`), { status: 400 });
  }
}

export function reportRowsToCsv(rows) {
  if (!rows || rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}
