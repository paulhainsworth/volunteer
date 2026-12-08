// Race weekend dates worked out from the shifts themselves. The shift list prefers the
// organizers' published dates and uses these only for a season that has none recorded yet.
const DAY_MS = 86400000;

const dateOf = (role) => (role?.event_date ? String(role.event_date).slice(0, 10) : null);

/** 'bhrr' or 'bsc' when the shift or its team names the race, otherwise null. */
function namedRace(role) {
  for (const name of [role?.name, role?.domain?.name]) {
    if (/\b(BHRR|Hills Road Race)\b/i.test(name ?? '')) return 'bhrr';
    if (/\b(BSC|Streets Criterium)\b/i.test(name ?? '')) return 'bsc';
  }
  return null;
}

function addDays(date, days) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * For each year with shifts that name a race, the most common date of each race's shifts.
 * The criterium is the day after the road race, so a missing date is filled from the other.
 */
export function deriveRaceDatesByYear(roles = []) {
  const counts = {};
  for (const role of roles) {
    const date = dateOf(role);
    const race = date && namedRace(role);
    if (!race) continue;
    const year = date.slice(0, 4);
    const byDate = ((counts[year] ??= { bhrr: new Map(), bsc: new Map() })[race]);
    byDate.set(date, (byDate.get(date) ?? 0) + 1);
  }
  const mostCommon = (byDate) => [...byDate].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  const result = {};
  for (const [year, races] of Object.entries(counts)) {
    let bhrr = mostCommon(races.bhrr);
    let bsc = mostCommon(races.bsc);
    if (bhrr && !bsc) bsc = addDays(bhrr, 1);
    if (bsc && !bhrr) bhrr = addDays(bsc, -1);
    result[year] = { bhrr, bsc };
  }
  return result;
}

/** The race line on a shift card, by event day. Undated shifts get no line. */
export const raceCardLabels = {
  bhrr: 'Berkeley Hills Road Race',
  bsc: 'Berkeley Streets Criterium',
  'pre-race': 'Before race weekend',
  'post-race': 'After race weekend',
};
