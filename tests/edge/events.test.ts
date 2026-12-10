import { deepEqual } from 'node:assert/strict';
import { BERKELEY_OMNIUM_EVENT_ID, signupsInEvent } from '../../supabase/functions/_shared/events.ts';

Deno.test("a coach digest keeps only the event's signups", () => {
  const omnium = { id: 's1', role: { event_id: BERKELEY_OMNIUM_EVENT_ID } };
  const club = { id: 's2', role: { event_id: 'club-event' } };
  const deleted = { id: 's3', role: null };
  deepEqual(
    signupsInEvent([{ id: 'p1', signups: [omnium, club, deleted] }, { id: 'p2', signups: null }], BERKELEY_OMNIUM_EVENT_ID),
    [{ id: 'p1', signups: [omnium] }, { id: 'p2', signups: [] }],
  );
});
