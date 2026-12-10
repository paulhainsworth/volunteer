// Berkeley Omnium is the first event; its id is fixed by the events migration
// (supabase/migrations/20261210120000_add_events.sql). The frontend copy is src/lib/events.js.
export const BERKELEY_OMNIUM_EVENT_ID = 'b0000000-0000-4000-8000-000000000001'

type WithSignups<S> = { signups?: S[] | null }

/** Keeps only each profile's signups for shifts in the given event. */
export function signupsInEvent<S extends { role?: { event_id?: string } | null }, P extends WithSignups<S>>(
  profiles: P[],
  eventId: string,
): P[] {
  return profiles.map((profile) => ({
    ...profile,
    signups: (profile.signups || []).filter((signup) => signup.role?.event_id === eventId),
  }))
}
