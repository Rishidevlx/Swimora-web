/**
 * Swimora Facility Timezone & Date Utilities
 *
 * Event instants are always stored in UTC ISO-8601.
 * Displayed schedules, membership validity dates, and reminders use
 * the facility local timezone (default: Asia/Kolkata, IST, UTC+05:30).
 *
 * Membership validity rule:
 *   Inclusive of both `start_date_local` and `end_date_local` (`YYYY-MM-DD`).
 *   A term with `end_date_local = '2026-12-31'` is active through `2026-12-31T23:59:59.999+05:30`
 *   and expires at `2027-01-01T00:00:00.000+05:30` (`2026-12-31T18:30:00.000Z`).
 */

export const FACILITY_TIMEZONE = 'Asia/Kolkata';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;

export function nowUtcIso() {
  return new Date().toISOString();
}

export function getLocalDateFormatter(timeZone = FACILITY_TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

export function getLocalTimeFormatter(timeZone = FACILITY_TIMEZONE) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function toIstDateString(input = new Date(), timeZone = FACILITY_TIMEZONE) {
  if (typeof input === 'string' && DATE_RE.test(input)) {
    return input;
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date value: ${String(input)}`);
  }
  const parts = getLocalDateFormatter(timeZone).formatToParts(d);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

export function toIstTimeString(input = new Date(), timeZone = FACILITY_TIMEZONE) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date value: ${String(input)}`);
  }
  return getLocalTimeFormatter(timeZone).format(d);
}

export function toIstDisplayTimestamp(input, timeZone = FACILITY_TIMEZONE) {
  if (!input) return '';
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return String(input);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: true,
  }).format(d);
}

export function isValidLocalDate(dateStr) {
  if (typeof dateStr !== 'string' || !DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

/**
 * Converts a local facility date + time (`YYYY-MM-DD`, `HH:mm` or `HH:mm:ss`) in Asia/Kolkata
 * to a UTC ISO-8601 instant.
 * (Asia/Kolkata has a fixed UTC+05:30 offset with no DST.)
 */
export function istLocalToUtcIso(dateLocal, timeLocal = '00:00') {
  if (!isValidLocalDate(dateLocal)) {
    throw new Error(`Invalid local date: ${dateLocal}`);
  }
  if (!TIME_RE.test(timeLocal)) {
    throw new Error(`Invalid local time: ${timeLocal}`);
  }
  const normalizedTime = timeLocal.length === 5 ? `${timeLocal}:00` : timeLocal;
  const isoWithOffset = `${dateLocal}T${normalizedTime}+05:30`;
  const d = new Date(isoWithOffset);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Could not convert local datetime: ${isoWithOffset}`);
  }
  return d.toISOString();
}

export function addDaysLocal(dateLocal, days) {
  if (!isValidLocalDate(dateLocal)) {
    throw new Error(`Invalid local date: ${dateLocal}`);
  }
  const [y, m, d] = dateLocal.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Number(days));
  return dt.toISOString().slice(0, 10);
}

export function dayOfWeekLocal(dateLocal) {
  if (!isValidLocalDate(dateLocal)) {
    throw new Error(`Invalid local date: ${dateLocal}`);
  }
  const [y, m, d] = dateLocal.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
}

/**
 * Inclusive local date boundary check for membership terms.
 * Active when start_date_local <= checkDateLocal <= end_date_local.
 */
export function isTermActiveOnLocalDate(startDateLocal, endDateLocal, checkDateLocal) {
  if (!startDateLocal || !endDateLocal || !checkDateLocal) return false;
  return startDateLocal <= checkDateLocal && checkDateLocal <= endDateLocal;
}

export function timeWindowGroup(startTimeLocal) {
  const hour = Number(String(startTimeLocal || '00:00').split(':')[0]);
  if (hour < 12) return 'Morning';
  if (hour < 16) return 'Afternoon';
  return 'Evening';
}

export function timeRangesOverlap(startA, endA, startB, endB) {
  return String(startA) < String(endB) && String(startB) < String(endA);
}

export function getMonthStartEndLocal(dateLocal = toIstDateString()) {
  const [y, m] = dateLocal.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}
