// How the published job facts in rolePages.js place a job on the race weekend.

/** The race weekend in order. `when` values in rolePages.js map onto these. */
export const PHASES = [
  { id: 'weeks', label: 'Weeks before', short: 'Weeks', when: 'Weeks before' },
  { id: 'days', label: 'Days before', short: 'Days', when: 'Before race weekend' },
  { id: 'morning', label: 'Race morning', short: 'Morning', when: 'Race morning' },
  { id: 'racing', label: 'During racing', short: 'Racing', when: 'During racing' },
  { id: 'after', label: 'After racing', short: 'After', when: 'After racing' },
  { id: 'next', label: 'The day after', short: 'Next day', when: 'The day after' },
];

/** Phase ids for a job, in weekend order. */
export function phasesOf(page) {
  const listed = new Set(String(page?.when || '').split(',').map((part) => part.trim()));
  return PHASES.filter((phase) => listed.has(phase.when)).map((phase) => phase.id);
}

/** 'both', 'bhrr', 'bsc', or 'off' for a job that happens away from the race days. */
export function raceOf(page) {
  const days = String(page?.days || '');
  const saturday = days.includes('Saturday');
  const sunday = days.includes('Sunday');
  if (saturday && sunday) return 'both';
  if (saturday) return 'bhrr';
  if (sunday) return 'bsc';
  return 'off';
}

export const raceLabels = {
  both: 'Saturday and Sunday',
  bhrr: 'Saturday · Road race',
  bsc: 'Sunday · Criterium',
  off: 'Before or after race weekend',
};

/** 1 to 3, from no experience needed to experience needed. */
export function experienceLevel(page) {
  if (page?.experience === 'Experience needed') return 3;
  if (page?.experience === 'Helps to understand racing') return 2;
  return 1;
}

export const welcomesFirstTimers = (page) => page?.firstTime === 'Yes';
