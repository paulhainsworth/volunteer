import { flexibleRemote, publicTitle, conflictingArrival } from './shiftReadiness';
import { calculateDuration } from './utils/timeDisplay';

function normalize(text) {
  return text.toLowerCase()
    .replace(/\bcheck[\s-]?ins?\b/g, 'check-in')
    .replace(/\bmarshall\b/g, 'marshal')
    .replace(/\bphoto(?:s|graphs?|graphers?|graphy)?\b/g, 'photo');
}

// Keep the text editable while the visitor types. Removing one detected phrase
// leaves the other choices and the job words intact.
const phrases = {
  day: /\b(?:before race weekend|after race weekend|pre[- ]race|post[- ]race|sat(?:urday)?|sun(?:day)?)\b/i,
  period: /\b(?:morning|afternoon|evening|before noon|noon to 5 pm|5 pm or later)\b/i,
  duration: /\b(?:short(?: shifts?)?|(?:up to )?(one|\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?)(?: or less)?)\b/i,
  beginner: /\b(?:beginners?(?! race program)|first[ -]?time|new volunteer|no experience(?: needed| required)?)\b/i,
};

export function parseShiftQuery(query) {
  let job = query.trim();
  const filters = {};
  const without = {};
  function take(key, value) {
    const match = job.match(phrases[key]);
    if (!match) return;
    const choice = value(match[0].toLowerCase(), match);
    if (!choice) return;
    filters[key] = choice;
    without[key] = query.replace(phrases[key], ' ').trim().replace(/\s+/g, ' ');
    job = job.replace(phrases[key], ' ').trim().replace(/\s+/g, ' ');
  }
  take('day', text => {
    if (text.startsWith('sat')) return 'bhrr';
    if (text.startsWith('sun')) return 'bsc';
    return /^(before|pre)/.test(text) ? 'pre-race' : 'post-race';
  });
  // Keep title phrases like “Registration - mid morning” searchable as written.
  if (!/\b(early|mid|late)[ -](morning|afternoon|evening)\b/i.test(job)) {
    take('period', text => ({ 'before noon': 'morning', 'noon to 5 pm': 'afternoon', '5 pm or later': 'evening' })[text] || text);
  }
  take('duration', (text, match) => {
    const amount = !match[1] || /^one$/i.test(match[1]) ? 1 : Number(match[1]);
    const minutes = Math.round(amount * (/^m/i.test(match[2]) ? 1 : 60));
    if (!Number.isSafeInteger(minutes) || minutes <= 0) return null;
    return minutes === 60 ? '1-or-less' : 'max-' + minutes;
  });
  take('beginner', () => true);
  return { job, filters, without };
}

export function limitLabel(value) {
  if (value === '1-or-less') return 'Up to 1 hour';
  const minutes = Number(value.slice(4));
  if (minutes === 1) return 'Up to 1 minute';
  return minutes % 60 ? 'Up to ' + minutes + ' minutes' : 'Up to ' + minutes / 60 + ' hours';
}

export const LOCATION_MATCH = 3;
export const RELATED_MATCH = 4;

function jobMatch(title, term) {
  if (/^drivers?$/.test(term)) return /\bdriver\b|^(?:bhrr |bsc )?(?:follow car|sag vehicle|sag driver)\b/.test(title);
  if (/^sag(?: driver| vehicle)?$/.test(term)) return /\bsag (driver|vehicle)\b/.test(title);
  if (/^(course )?marshals?$/.test(term)) return /\bmarshal\b/.test(title);
  if (/^follow cars?( driver)?$/.test(term)) return /^(?:bhrr |bsc )?(?:full[- ]race )?follow car\b/.test(title);
  return null;
}

// Keep names out of interest matching and give job titles priority over passing mentions.
export function shiftRank(role, query, names = []) {
  if (!query.trim()) return 0;
  const words = normalize(query.trim()).split(/\s+/);
  const title = normalize([publicTitle(role), role.name].join(' '));
  const direct = jobMatch(title, words.join(' '));
  if (direct || (direct === null && words.every(word => title.includes(word)))) return 0;
  // Directions often repeat the meeting point in the job description.
  const duties = (role.description || '').replace(/\bparking lot\b/gi, '');
  const details = normalize([title, duties, role.domain?.name].join(' '));
  if (words.every(word => details.includes(word))) return direct === false ? RELATED_MATCH : 1;
  if (names.some(name => name.toLowerCase().includes(query.trim().toLowerCase()))) return 2;
  const withLocation = normalize([details, role.description, role.location].join(' '));
  if (!words.every(word => withLocation.includes(word))) return -1;
  return query.trim().toLowerCase() === 'remote' ? 1 : LOCATION_MATCH;
}

// Suggest a single edit to a job word only when the visible roster makes it unambiguous.
export function suggestJobWord(job, roles) {
  if (!/^[a-z]{5,24}$/i.test(job)) return null;
  const word = job.toLowerCase();
  const close = new Set();
  for (const role of roles) {
    const title = normalize(publicTitle(role) || '');
    for (const candidate of title.match(/[a-z]+/g) || []) {
      if (candidate === word || candidate.length < 5 || Math.abs(word.length - candidate.length) > 1) continue;
      let first = 0;
      while (first < word.length && word[first] === candidate[first]) first++;
      const left = word.slice(first);
      const right = candidate.slice(first);
      const oneEdit = word.length === candidate.length
        ? left.slice(1) === right.slice(1)
          || (left[0] === right[1] && left[1] === right[0] && left.slice(2) === right.slice(2))
        : left.slice(word.length > candidate.length ? 1 : 0) === right.slice(candidate.length > word.length ? 1 : 0);
      if (oneEdit) close.add(candidate);
    }
  }
  return close.size === 1 ? [...close][0] : null;
}

export function matchesPeriod(role, period) {
  if (period === 'all' || flexibleRemote(role)) return true;
  if (conflictingArrival(role)) return false;
  if (!(calculateDuration(role.start_time, role.end_time) > 0)) return false;
  const hour = Number(role.start_time.split(':')[0]);
  return period === (hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening');
}
