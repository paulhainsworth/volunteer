import { calculateDuration } from './utils/timeDisplay';

export function publicTitle(role) {
  return role.public_title?.trim() || role.name?.replace(/\bBeneficiaries Photo Opp Photorapher\b/i, 'Photograph the beneficiaries');
}

export function missingDetails(role) {
  const missing = [];
  if (!publicTitle(role)?.trim()) missing.push('title');
  if (!role.description?.trim()) missing.push('duties');
  if (!role.location?.trim()) missing.push('meeting point');
  if (!role.event_date) missing.push('date');
  if (!(calculateDuration(role.start_time, role.end_time) > 0)) missing.push('hours');
  if (!(role.positions_total > 0)) missing.push('spots');
  if (!(role.leader_id || role.leader || role.direct_leader || role.domain?.leader_id || role.domain?.leader)) missing.push('leader');
  if (!role.requirements?.trim()) missing.push('requirements');
  return missing;
}

export function firstTimeJob(role) {
  return role.first_time_friendly === true && !missingDetails(role).length;
}
