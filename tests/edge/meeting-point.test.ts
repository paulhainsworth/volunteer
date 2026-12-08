import { deepEqual, equal, match } from 'node:assert/strict';
import { meetingPoint, raceDatesByYear, registrationPlaceByRace } from '../../src/lib/raceDays.js';
import { meetingPointByDate, meetingPointFor } from '../../supabase/functions/_shared/meeting-point.ts';
import { buildVolunteerMail } from '../../supabase/functions/send-email/volunteer-templates.ts';

Deno.test('email meeting points match the race dates and registration places the site uses', () => {
  const fromSite: Record<string, string> = {};
  for (const dates of Object.values(raceDatesByYear) as Array<{ bhrr: string; bsc: string }>) {
    fromSite[dates.bhrr] = `Registration, ${registrationPlaceByRace.bhrr}`;
    fromSite[dates.bsc] = `Registration, ${registrationPlaceByRace.bsc}`;
  }
  deepEqual(meetingPointByDate, fromSite);
  for (const [date, place] of Object.entries(fromSite)) equal(meetingPoint({ event_date: date }), place);
});

Deno.test('only race-day shifts get a meeting point', () => {
  equal(meetingPointFor('2027-04-17'), 'Registration, Orinda BART parking lot');
  equal(meetingPointFor('2027-04-18T00:00:00Z'), 'Registration, Ohlone Park at McGee');
  equal(meetingPointFor('2027-04-15'), null);
  equal(meetingPointFor(null), null);
  equal(meetingPoint({ event_date: '2027-04-15' }), null);
});

Deno.test('a race-day shift email says where to meet', () => {
  const notice = {
    signupId: 's', recipients: ['v@example.invalid'], volunteerName: 'Val', firstName: 'Val', guardianName: null,
    roleId: 'r', roleName: 'Course Marshal', roleDate: '2027-04-18', roleMonth: null,
    roleStart: '08:00:00', roleEnd: '10:00:00', roleLocation: 'Corner 3',
  };
  const { html } = buildVolunteerMail('confirmation', notice);
  match(html, /<li>Location: Corner 3<\/li><li>Meet at: Registration, Ohlone Park at McGee<\/li>/);
  const offDay = buildVolunteerMail('confirmation', { ...notice, roleDate: '2027-04-15' });
  equal(offDay.html.includes('Meet at'), false);
});

Deno.test('a race-day calendar file says where to meet before the description', async () => {
  const { buildRoleCalendarFile } = await import('../../src/lib/utils/timeDisplay.js');
  const ics = buildRoleCalendarFile(
    { id: 'r', name: 'Course Marshal', description: 'Wave riders through.', event_date: '2027-04-17', start_time: '08:00:00', end_time: '10:00:00', location: 'Corner 3' },
    { uid: 'fixture', now: new Date('2026-12-08T00:00:00Z') },
  ).replace(/\r\n /g, '');
  match(ics, /DESCRIPTION:Meet at: Registration\\, Orinda BART parking lot\\n\\nWave riders through\./);
  match(ics, /LOCATION:Corner 3/);
});
