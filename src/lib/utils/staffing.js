import { hasShiftEnded } from './timeDisplay';

/** What a role's row shows about staffing. A role without a limit has no open spots to count. */
export function describeStaffing(role) {
  const ended = hasShiftEnded(role);
  const filled = Number(role.positions_filled) || 0;
  const total = role.positions_total > 0 ? role.positions_total : null;
  const open = total === null ? 0 : Math.max(0, total - filled);
  const full = total !== null && open === 0;
  let label = `${open} of ${total} open`;
  if (total === null) label = `${filled} signed up`;
  else if (full) label = 'Full';
  else if (ended) label = `${filled} of ${total} filled`;
  return { ended, filled, total, open, full, label, needsPeople: open > 0 && !ended };
}
