import { supabase } from './supabaseClient';
import { BERKELEY_OMNIUM_EVENT_ID } from './events';
import { readVolunteerSeason } from './volunteerSeason';
import { isFlexibleTime } from './utils/timeDisplay';

/**
 * Which of an event's shifts this person runs on the day: every shift for an administrator or the
 * event's owner, otherwise the shifts they lead and those in a team they lead.
 * Returns a function that narrows a volunteer_roles query to those shifts.
 */
export async function runnableShifts(eventId, userId) {
  const manages = await supabase.rpc('can_manage_event', { p_event: eventId });
  if (manages.error) throw manages.error;
  // Past seasons of Berkeley Omnium stay out of the list of days.
  const season = eventId === BERKELEY_OMNIUM_EVENT_ID ? await readVolunteerSeason() : null;
  const inSeason = (query) => (season?.active_year ? query.gte('event_date', `${season.active_year}-01-01`) : query);
  if (manages.data === true) return (query) => inSeason(query.eq('event_id', eventId));

  const teams = await supabase.from('volunteer_leader_domains').select('id').eq('leader_id', userId).eq('event_id', eventId);
  if (teams.error) throw teams.error;
  const teamIds = (teams.data ?? []).map((team) => team.id);
  const mine = teamIds.length ? `leader_id.eq.${userId},domain_id.in.(${teamIds.join(',')})` : `leader_id.eq.${userId}`;
  return (query) => inSeason(query.eq('event_id', eventId).or(mine));
}

/** The event's name, or an empty string when it can't be read. */
export async function readEventName(eventId) {
  const { data } = await supabase.from('events').select('name').eq('id', eventId).maybeSingle();
  return data?.name ?? '';
}

/** The days with shifts to run, earliest first. */
export async function readDays(narrow) {
  const { data, error } = await narrow(supabase.from('volunteer_roles').select('event_date').not('event_date', 'is', null));
  if (error) throw error;
  return [...new Set((data ?? []).map((shift) => shift.event_date))].sort();
}

/** Today if it has shifts, otherwise the next day that does, otherwise the last one. */
export function defaultDay(days, today) {
  return days.find((day) => day >= today) ?? days.at(-1) ?? '';
}

/** One day's shifts in time order, flexible ones last, each with its confirmed people by name. */
export async function readDay(narrow, day) {
  const { data, error } = await narrow(supabase
    .from('volunteer_roles')
    .select('id, name, event_date, start_time, end_time, location, positions_total, leader:profiles!leader_id(first_name, last_name, phone), team:volunteer_leader_domains!domain_id(name, leader:profiles!leader_id(first_name, last_name, phone)), signups(id, status, phone, volunteer:profiles!volunteer_id(id, first_name, last_name, email, phone))'))
    .eq('event_date', day);
  if (error) throw error;
  const startOf = (shift) => (isFlexibleTime(shift) ? '99' : shift.start_time);
  return (data ?? [])
    .map((shift) => ({
      ...shift,
      // The team's leader comes first, as on My shifts and in reminder emails.
      leader: shift.team?.leader ?? shift.leader,
      people: (shift.signups ?? [])
        .filter((signup) => signup.status === 'confirmed')
        .map((signup) => ({
          signupId: signup.id,
          profileId: signup.volunteer?.id,
          name: fullName(signup.volunteer) || signup.volunteer?.email || 'Name not available',
          phone: signup.phone || signup.volunteer?.phone || '',
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => startOf(a).localeCompare(startOf(b)) || a.name.localeCompare(b.name));
}

export function fullName(person) {
  return [person?.first_name, person?.last_name].filter(Boolean).join(' ');
}

/** When each checked-in volunteer was marked, by signup id. */
export async function readCheckIns(eventId, day) {
  const { data, error } = await supabase.rpc('get_shift_check_ins', { p_event: eventId, p_date: day });
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((row) => [row.signup_id, row.checked_in_at]));
}

/** Long enough for weak signal at a race, short enough to say it wasn't saved. */
const SAVE_TIMEOUT_MS = 15000;

/** Marks a volunteer as here or not. Returns the time they were marked, or null. */
export async function setCheckIn(signupId, here) {
  const { data, error } = await supabase.rpc('set_shift_check_in', { p_signup: signupId, p_here: here }).abortSignal(AbortSignal.timeout(SAVE_TIMEOUT_MS));
  if (error) throw error;
  return data;
}
