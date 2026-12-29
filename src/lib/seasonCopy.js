// Builds next season's shifts from a past season: same domain, leader, and details, new dates.
import { parseEventDate } from './utils/timeDisplay.js';

const DAY_MS = 86400000;
// Database-managed and per-season fields that a copied shift must not inherit.
const NOT_COPIED = ['id', 'reviewed_shift_id', 'first_time_friendly', 'created_at', 'updated_at', 'created_by', 'signups', 'positions_filled'];

function toDateString(date) {
  return date.toISOString().slice(0, 10);
}

/** The same weekday about one year later, so a Saturday event stays on a Saturday. */
export function sameWeekdayNextYear(dateString) {
  const date = parseEventDate(dateString);
  if (!date) return '';
  const year = date.getUTCFullYear();
  const later = new Date(date.getTime() + 364 * DAY_MS);
  // Early January plus 52 weeks can land in the same year; move one more week.
  return toDateString(later.getUTCFullYear() === year ? new Date(later.getTime() + 7 * DAY_MS) : later);
}

/** The same month one year later, as the YYYY-MM-01 value completion_month stores. */
function sameMonthNextYear(monthString) {
  const [year, month] = monthString.split('-');
  return `${Number(year) + 1}-${month}-01`;
}

/** PostgREST filter for shifts dated, or due, within a calendar year. */
export function seasonFilter(year) {
  const range = (column) => `and(${column}.gte.${year}-01-01,${column}.lte.${year}-12-31)`;
  return `${range('event_date')},${range('completion_month')}`;
}

/** Distinct event days in the source shifts, with the default new date for each. */
export function seasonEventDays(roles) {
  const counts = new Map();
  for (const role of roles) {
    if (role.event_date) counts.set(role.event_date, (counts.get(role.event_date) ?? 0) + 1);
  }
  return [...counts.keys()].sort().map((date) => ({ date, shifts: counts.get(date), newDate: sameWeekdayNextYear(date) }));
}

function shiftKey(role) {
  return [role.name.trim().toLowerCase(), role.event_date ?? '', role.completion_month ?? '', role.start_time ?? ''].join('|');
}

/**
 * New shift rows for the target year. Shifts already present in the target year
 * (same name, date, and start time) are skipped so a repeated copy adds nothing.
 */
export function buildSeasonCopy(sourceRoles, newDates, existingRoles = []) {
  const existing = new Set(existingRoles.map(shiftKey));
  const rows = [];
  let skipped = 0;
  for (const role of sourceRoles) {
    let schedule;
    if (role.event_date) schedule = { event_date: newDates[role.event_date] };
    else if (role.completion_month) schedule = { completion_month: sameMonthNextYear(role.completion_month) };
    else continue;
    const row = { ...role, ...schedule };
    for (const field of NOT_COPIED) delete row[field];
    const key = shiftKey(row);
    if (existing.has(key)) {
      skipped += 1;
      continue;
    }
    existing.add(key);
    rows.push(row);
  }
  return { rows, skipped };
}
