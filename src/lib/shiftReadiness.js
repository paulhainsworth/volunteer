import { calculateDuration, formatTimeRange } from './utils/timeDisplay';

export function publicTitle(role) {
  return role.public_title?.trim() || role.name?.replace(/\bBeneficiaries Photo Opp Photorapher\b/i, 'Photograph the beneficiaries');
}

// Require the explicit flexible-time pair so blank hours still need review.
export function flexibleRemote(role) {
  return role.location?.trim().toLowerCase() === 'remote'
    && [role.start_time, role.end_time].every(time => /^00:00(:00)?$/.test(time));
}

export function shiftHours(role) {
  return role.start_time && role.end_time ? formatTimeRange(role) : 'Hours pending';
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
