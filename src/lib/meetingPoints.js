import { writable } from 'svelte/store';
import { supabase } from './supabaseClient';
import { supabasePublic } from './supabasePublic';
import { defaultMeetingPoints, raceEventDay } from './raceDays';

// Where race-day volunteers check in. Leaders and admins edit these in race_meeting_points; until
// the table loads, or if it cannot be read, the site shows defaultMeetingPoints from raceDays.js.
export { defaultMeetingPoints };

export const meetingPoints = writable(defaultMeetingPoints);

let loading = null;

/** Load the meeting points once per page view. */
export function loadMeetingPoints({ force = false } = {}) {
  if (loading && !force) return loading;
  loading = (async () => {
    try {
      const { data, error } = await supabasePublic.from('race_meeting_points').select('race, place, address');
      if (error) throw error;
      const points = { ...defaultMeetingPoints };
      for (const row of data || []) {
        if (points[row.race]) points[row.race] = { place: row.place, address: row.address || '' };
      }
      meetingPoints.set(points);
    } catch {
      loading = null; // Keep the defaults and try again next time.
    }
  })();
  return loading;
}

/** Save one race's meeting point. The database lets only leaders and admins change it. */
export async function saveMeetingPoint(race, { place, address }) {
  const fields = { place: String(place ?? '').trim(), address: String(address ?? '').trim() || null };
  if (!fields.place) throw new Error('Enter a meeting place.');
  const { data, error } = await supabase
    .from('race_meeting_points')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('race', race)
    .select('race')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('You do not have permission to change the meeting point.');
  meetingPoints.update((points) => ({ ...points, [race]: { place: fields.place, address: fields.address || '' } }));
}

/** The meeting point for a race-day shift, or null for other shifts. */
export function meetingPointFor(role, points, derived = {}) {
  return points?.[raceEventDay(role, derived)] ?? null;
}

/** One line of text: "place, address", without repeating an address the place already names. */
export function meetingPointText(point) {
  if (!point) return '';
  const { place, address } = point;
  return address && !place.toLowerCase().includes(address.toLowerCase()) ? `${place}, ${address}` : place;
}

/** A map search link for the address, or for the place when there is no address. */
export function meetingPointMapUrl(point) {
  const query = point?.address || point?.place;
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : '';
}

/**
 * "At registration" when the shift's own location is already the meeting place (the place minus
 * a leading "Registration,"), so the page doesn't repeat it; otherwise '' to show the full place.
 */
export function meetingPointLabel(point, location) {
  const key = (text) => String(text ?? '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).join(' ');
  const place = key(String(point?.place ?? '').replace(/^Registration,\s*/i, ''));
  return place && place === key(location) ? 'At registration' : '';
}
