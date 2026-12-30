import { flexibleRemote, publicTitle } from './shiftReadiness';
import { calculateDuration } from './utils/timeDisplay';

function normalize(text) {
  return text.toLowerCase().replace(/\bphoto(?:s|graphs?|graphers?|graphy)?\b/g, 'photo');
}

// Keep names out of interest matching and give job titles priority over passing mentions.
export function shiftRank(role, query, names = []) {
  if (!query.trim()) return 0;
  const words = normalize(query.trim()).split(/\s+/);
  const title = normalize([publicTitle(role), role.name].join(' '));
  if (words.every(word => title.includes(word))) return 0;
  const details = normalize([title, role.description, role.domain?.name, role.location].join(' '));
  if (words.every(word => details.includes(word))) return 1;
  return names.some(name => name.toLowerCase().includes(query.trim().toLowerCase())) ? 2 : -1;
}

export function matchesPeriod(role, period) {
  if (period === 'all' || flexibleRemote(role)) return true;
  if (!(calculateDuration(role.start_time, role.end_time) > 0)) return false;
  const hour = Number(role.start_time.split(':')[0]);
  return period === (hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening');
}
