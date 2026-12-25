import { derived, writable } from 'svelte/store';
import { supabase } from '../supabaseClient';
import { fetchEmergencyContacts } from '../profileAccess';
import { withSupabaseReadTimeout } from '../utils/withTimeout';
import { isArchivedShift, readVolunteerSeason } from '../volunteerSeason';
import { calculateDuration } from '../utils/timeDisplay';
import { BERKELEY_OMNIUM_EVENT_ID } from '../events';

const roster = writable({ activeYear: null, active: [], archived: [] });
export const archivedVolunteers = derived(roster, ($roster) => $roster.archived);
export const activeRosterYear = derived(roster, ($roster) => $roster.activeYear);

function createVolunteersStore() {
  const { subscribe } = derived(roster, ($roster) => $roster.active);

  return {
    subscribe,
    
    fetchVolunteers: async ({ includeEmergencyContacts = false } = {}) => {
      const [season, { data, error }] = await Promise.all([readVolunteerSeason(), withSupabaseReadTimeout(
        () => supabase
          .from('profiles')
          .select(`
            id, email, role, first_name, last_name, phone, team_club_affiliation_id,
            signups:signups!volunteer_id(
              id,
              role:volunteer_roles!role_id(
                id,
                event_id,
                name,
                event_date,
                completion_month,
                start_time,
                end_time
              ),
              status,
              signed_up_at
            ),
            waivers:waivers(
              id,
              agreed_at,
              waiver_version,
              declared_minor,
              age_assessment_date,
              parent_signed_at
            )
          `)
          // Only waivers signed for Berkeley Omnium count on its roster and reminders.
          .eq('waivers.event_id', BERKELEY_OMNIUM_EVENT_ID)
          .order('last_name', { ascending: true }),
        'volunteers.fetchVolunteers'
      )]);

      if (error) throw error;

      const emergencyContacts = includeEmergencyContacts
        ? await fetchEmergencyContacts(data.map(({ id }) => id))
        : [];
      const contactsByProfile = new Map(emergencyContacts.map(({ profile_id, ...contact }) => [profile_id, contact]));

      const activeYear = season?.active_year ?? null;
      const active = [];
      const archived = [];
      for (const profile of data) {
        // Other clubs' events share these profiles. Their shifts do not count here, and a
        // volunteer who has only signed up for another event is not on Berkeley Omnium's lists.
        const omniumSignups = profile.signups?.filter((signup) => signup.role?.event_id === BERKELEY_OMNIUM_EVENT_ID) ?? [];
        if (profile.role === 'volunteer' && profile.signups?.length && !omniumSignups.length && !profile.waivers?.length) continue;
        const volunteer = { ...profile, signups: omniumSignups };
        const confirmed = omniumSignups.filter((signup) => signup.status === 'confirmed');
        const current = confirmed.filter((signup) => !isArchivedShift(signup.role, activeYear));
        const isArchived = volunteer.role === 'volunteer' && confirmed.length > 0 && current.length === 0;
        const confirmedSignups = isArchived ? confirmed : current;
        
        const totalHours = confirmedSignups.reduce((sum, signup) => {
          if (!signup.role) return sum;
          
          // Flexible or unparseable times count as zero hours.
          return sum + (calculateDuration(signup.role.start_time, signup.role.end_time) || 0);
        }, 0);

        const list = isArchived ? archived : active;
        list.push({
          ...volunteer,
          ...contactsByProfile.get(volunteer.id),
          signups: confirmedSignups,
          confirmedSignups: confirmed,
          totalSignups: confirmedSignups.length,
          totalHours: Math.round(totalHours * 10) / 10,
          hasSignedWaiver: volunteer.waivers && volunteer.waivers.length > 0
        });
      }

      roster.set({ activeYear, active, archived });
      return active;
    }
  };
}

export const volunteers = createVolunteersStore();

