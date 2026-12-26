import { deriveRaceDatesByYear } from './raceDays';
import { sameWeekdayNextYear } from './seasonCopy';

const DAY_MS = 86400000;
const noon = (date) => Date.parse(`${date}T12:00:00Z`);

/** The date a number of days later, or earlier when negative. */
export const addDays = (date, days) => new Date(noon(date) + days * DAY_MS).toISOString().slice(0, 10);

/** Days with shifts, in order, with how many shifts each has. */
export function shiftDays(shifts) {
  const counts = new Map();
  for (const { event_date } of shifts) {
    if (event_date) counts.set(event_date.slice(0, 10), (counts.get(event_date.slice(0, 10)) ?? 0) + 1);
  }
  return [...counts].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The first race day the shifts seem to be planned around: the road race day on shifts copied from
 * Berkeley Omnium, which name their race, and otherwise the day with the most shifts.
 */
export function guessRaceDay(shifts, teams = []) {
  const days = shiftDays(shifts);
  if (!days.length) return '';
  const named = Object.values(deriveRaceDatesByYear(shifts.map((shift) => ({
    ...shift, domain: teams.find((team) => team.id === shift.domain_id),
  })))).at(-1)?.bhrr;
  if (days.some(({ date }) => date === named)) return named;
  return days.reduce((busiest, day) => (day.count > busiest.count ? day : busiest)).date;
}

/** What move_event_shifts will do: how many shifts move, and the first and last day before and after. */
export function previewMove(shifts, from, to) {
  const days = Math.round((noon(to) - noon(from)) / DAY_MS);
  const dated = shiftDays(shifts);
  const monthChanges = from.slice(0, 7) !== to.slice(0, 7);
  const moving = days === 0 ? 0 : shifts.filter((shift) => shift.event_date || (shift.completion_month && monthChanges)).length;
  return {
    days,
    moving,
    undated: shifts.filter((shift) => !shift.event_date && !shift.completion_month).length,
    before: dated.length ? [dated[0].date, dated.at(-1).date] : null,
    after: dated.length ? [addDays(dated[0].date, days), addDays(dated.at(-1).date, days)] : null,
  };
}

/** Whether a club event is over: its race day has passed and no shift is dated today or later. */
export const eventIsOver = (event, shifts, today) =>
  !!event.race_day && event.race_day < today && !shifts.some(({ event_date }) => event_date?.slice(0, 10) >= today);

/** The same weekday a year on, or as many years on as it takes to reach a day still to come. */
export function nextRaceDay(raceDay, today) {
  let day = sameWeekdayNextYear(raceDay);
  while (day && day <= today) day = sameWeekdayNextYear(day);
  return day;
}

/** The event's name for the new race day: "Club Crit 2027" becomes "Club Crit 2028". */
export function nextEventName(name, raceDay) {
  const year = raceDay.slice(0, 4);
  return /\b20\d\d\b/.test(name) ? name.replace(/\b20\d\d\b/, year) : `${name} ${year}`.slice(0, 120);
}

/** Confirmed signups on a shift. */
export const confirmedSignups = (shift) => (shift.signups ?? []).filter((signup) => signup.status === 'confirmed');
