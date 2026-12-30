import { flexibleRemote, publicTitle, conflictingArrival } from './shiftReadiness';
import { calculateDuration } from './utils/timeDisplay';

function normalize(text) {
  return text.toLowerCase()
    .replace(/\bcheck[\s-]?ins?\b/g, 'check-in')
    .replace(/\bmarshall\b/g, 'marshal')
    .replace(/\bphoto(?:s|graphs?|graphers?|graphy)?\b/g, 'photo');
}

// Whole phrases only, so a title such as “Sunday morning registration” stays searchable.
export function searchSchedule(query) {
  const match = /^(sat(?:urday)?|sun(?:day)?)\s+(morning|afternoon|evening)$/i.exec(query.trim());
  if (!match) return null;
  return { day: /^sat/i.test(match[1]) ? 'bhrr' : 'bsc', period: match[2].toLowerCase() };
}

export const LOCATION_MATCH = 3;

// Exact queries are shortcuts. Longer phrases such as “Beginner Race Program”
// still search titles and duties, including experienced instructor positions.
export function searchIntent(query) {
  const value = query.toLowerCase().trim();
  if (/^(beginners?|first[ -]?time|new volunteer|no experience(?: (?:needed|required))?)$/.test(value)) return 'beginner';
  if (/^short(?: shifts?)?$/.test(value)) return 'short';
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
  // Directions often repeat the meeting point in the job description.
  const duties = (role.description || '').replace(/\bparking lot\b/gi, '');
  const details = normalize([title, duties, role.domain?.name].join(' '));
  if (words.every(word => details.includes(word))) return 1;
  if (names.some(name => name.toLowerCase().includes(query.trim().toLowerCase()))) return 2;
  const withLocation = normalize([details, role.description, role.location].join(' '));
  if (!words.every(word => withLocation.includes(word))) return -1;
  return query.trim().toLowerCase() === 'remote' ? 1 : LOCATION_MATCH;
}

export function matchesPeriod(role, period) {
  if (period === 'all' || flexibleRemote(role)) return true;
  if (conflictingArrival(role)) return false;
  if (!(calculateDuration(role.start_time, role.end_time) > 0)) return false;
  const hour = Number(role.start_time.split(':')[0]);
  return period === (hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening');
}
