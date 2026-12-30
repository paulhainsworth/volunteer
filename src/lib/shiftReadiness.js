import { calculateDuration, formatTimeRange, formatEstimateDuration } from './utils/timeDisplay';
import { courseMarshalPlace } from './courseMarshalPlace.js';
import { isOmniumShift } from './events';

export function publicTitle(role) {
  if (role.public_title?.trim()) return role.public_title.trim();
  if (/^sag vehicle$/i.test(role.name)) return 'SAG vehicle · Pick up stranded riders';
  if (/^follow car - full race$/i.test(role.name)) return 'Follow car - full race · Stay with the field';
  return role.name?.replace(/\bBeneficiaries Photo Opp Photorapher\b/i, 'Photograph the beneficiaries');
}

// Require the explicit flexible-time pair so blank hours still need review.
export function flexibleRemote(role) {
  return role.location?.trim().toLowerCase() === 'remote'
    && [role.start_time, role.end_time].every(time => /^00:00(:00)?$/.test(time));
}

// Use explicit instructions in the Omnium roster. A date alone is not evidence
// of extra work, and a race-day estimate cannot cover a separate pickup.
export function conflictingArrival(role) {
  return /confirm the Saturday arrival time/i.test(role.requirements) && /overnight/i.test(role.requirements);
}

export function extraCommitment(role) {
  const instructions = role.requirements || '';
  if (conflictingArrival(role))
    return 'Friday pickup, loading and overnight parking required. Confirm Saturday hours with the lead.';
  if (/night before|day before/i.test(instructions)) return 'Includes work the day before.';
  if (/overnight parking|park the truck overnight|keep the rental truck overnight/i.test(instructions))
    return 'Includes overnight parking.';
  if (/buy .*Friday.*Saturday/i.test(instructions)) return 'Plan for a Friday purchase and a Saturday handoff.';
  return '';
}

export function pendingLogistics(role, leaderName = '') {
  const pending = missingDetails(role).filter(field =>
    ['hours', 'meeting point', 'date'].includes(field) || (field === 'leader' && !leaderName));
  if (extraCommitment(role) && !pending.includes('hours')) pending.push('total time commitment');
  return pending;
}

export function remoteTimeEstimate(role) {
  return role.estimate_duration_hours > 0
    ? `About ${formatEstimateDuration(role.estimate_duration_hours)}`
    : 'Time estimate pending';
}

// A Streets Criterium marshal shift whose stored estimate disagrees with its published hours.
// Neither value explains the other, so the organizer has to confirm the total. A shift with a known
// extra commitment already asks for that confirmation.
export function estimateConflict(role) {
  if (!isOmniumShift(role) || courseMarshalPlace(role)?.id !== 'bsc' || extraCommitment(role)) return false;
  const scheduled = calculateDuration(role.start_time, role.end_time);
  const estimate = Number(role.estimate_duration_hours);
  return scheduled > 0 && estimate > 0 && Math.round(scheduled * 60) !== Math.round(estimate * 60);
}

/** What the organizer still has to confirm about a shift's length, or null when nothing is open. */
export function openTimeQuestion(role) {
  if (estimateConflict(role)) {
    const estimate = formatEstimateDuration(Number(role.estimate_duration_hours));
    return {
      label: `Estimate of ${estimate} is unconfirmed`,
      note: 'The organizer still needs to confirm the total time commitment.',
      ask: 'Ask about the total time',
      subject: `Total time for ${publicTitle(role)} ${role.event_date || ''} (scheduled ${formatTimeRange(role)}, listed estimate ${estimate})`,
    };
  }
  if (flexibleRemote(role) && !(role.estimate_duration_hours > 0) && !extraCommitment(role)) {
    return {
      label: remoteTimeEstimate(role),
      note: 'The schedule is flexible. The organizer still needs to confirm how long the work takes.',
      ask: 'Ask how long this shift takes',
      subject: `Time estimate for ${publicTitle(role)}`,
    };
  }
  return null;
}

export function shiftHours(role) {
  if (conflictingArrival(role))
    return 'Saturday hours pending';
  if (estimateConflict(role)) return `Scheduled ${formatTimeRange(role)}`;
  return role.start_time && role.end_time ? formatTimeRange(role) : 'Hours pending';
}

export function scheduleSummary(role) {
  const extra = extraCommitment(role) || (estimateConflict(role) && 'Total time unconfirmed');
  return extra ? shiftHours(role) + ' · ' + extra : shiftHours(role);
}

export function missingDetails(role) {
  const missing = [];
  if (!publicTitle(role)?.trim()) missing.push('title');
  if (!role.description?.trim()) missing.push('duties');
  if (!role.location?.trim()) missing.push('meeting point');
  if (!role.event_date) missing.push('date');
  if (!flexibleRemote(role) && !(calculateDuration(role.start_time, role.end_time) > 0)) missing.push('hours');
  if (!(role.positions_total > 0)) missing.push('spots');
  if (!(role.leader_id || role.leader || role.direct_leader || role.domain?.leader_id || role.domain?.leader)) missing.push('leader');
  if (!role.requirements?.trim()) missing.push('requirements');
  return missing;
}

export function firstTimeJob(role) {
  return role.first_time_friendly === true && !missingDetails(role).length;
}
