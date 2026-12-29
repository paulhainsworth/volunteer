import { compareMarshalNeed } from './courseMarshalPlace';
import { getCriticalOpenSpots } from './utils/criticalSpots';
import { getRoleScheduleSortTime, isRoleScheduleInPast } from './utils/timeDisplay';

const nameKey = (role) => String(role?.name ?? '').trim().toLowerCase();
const openSpots = (role) => Math.max((Number(role?.positions_total) || 0) - (Number(role?.positions_filled) || 0), 0);
const fill = (role) => (Number(role.positions_filled) || 0) / (Number(role.positions_total) || 1);

/**
 * Open upcoming shifts to suggest to a volunteer with nothing upcoming.
 * Shifts sharing a name with one they worked before come first ("returning"),
 * then the rest by need: race course marshals, open critical spots, then the lowest fill, then the soonest.
 */
export function suggestShifts(roles = [], signups = [], limit = 3) {
  const signedUp = new Set(signups.map((signup) => signup.role_id ?? signup.role?.id));
  const workedBefore = new Set(
    signups.filter((signup) => isRoleScheduleInPast(signup.role)).map((signup) => nameKey(signup.role))
  );
  return roles
    .filter((role) => !signedUp.has(role.id) && openSpots(role) > 0 && !isRoleScheduleInPast(role))
    .map((role) => ({ role, returning: workedBefore.has(nameKey(role)), openSpots: openSpots(role) }))
    .sort((a, b) =>
      Number(b.returning) - Number(a.returning)
      || compareMarshalNeed(a.role, b.role)
      || getCriticalOpenSpots(b.role) - getCriticalOpenSpots(a.role)
      || fill(a.role) - fill(b.role)
      || getRoleScheduleSortTime(a.role) - getRoleScheduleSortTime(b.role))
    .slice(0, limit);
}
