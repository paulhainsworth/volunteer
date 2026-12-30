import { flexibleRemote, publicTitle, conflictingArrival } from './shiftReadiness';
import { calculateDuration } from './utils/timeDisplay';

function normalize(text) {
  return text.toLowerCase()
    .replace(/\bcheck[\s-]?ins?\b/g, 'check-in')
    .replace(/\bmarshall\b/g, 'marshal')
    .replace(/\bphoto(?:s|graphs?|graphers?|graphy)?\b/g, 'photo');
}

// Exact queries are shortcuts. Longer phrases such as “Beginner Race Program”
// still search titles and duties, including experienced instructor positions.
export function searchIntent(query) {
  const value = query.toLowerCase().trim();
  if (/^(beginners?|first[ -]?time|new volunteer)$/.test(value)) return 'beginner';
  if (/^(1|one)\s*(h|hr|hour)( or less)?$/.test(value)) return 'short';
  if (/^sat(urday)?$/.test(value)) return 'bhrr';
  if (/^sun(day)?$/.test(value)) return 'bsc';
  return '';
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
  if (conflictingArrival(role)) return false;
  if (!(calculateDuration(role.start_time, role.end_time) > 0)) return false;
  const hour = Number(role.start_time.split(':')[0]);
  return period === (hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening');
}
