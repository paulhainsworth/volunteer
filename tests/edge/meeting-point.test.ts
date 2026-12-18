import { deepEqual, equal, match } from 'node:assert/strict';
import { defaultMeetingPoints as siteDefaults, raceDatesByYear } from '../../src/lib/raceDays.js';
import { defaultMeetingPoints, meetingPointFor, raceByDate, readMeetingPoints } from '../../supabase/functions/_shared/meeting-point.ts';
import { buildVolunteerMail } from '../../supabase/functions/send-email/volunteer-templates.ts';

Deno.test('email race dates and default meeting points match the site', () => {
  const fromSite: Record<string, string> = {};
  for (const dates of Object.values(raceDatesByYear) as Array<{ bhrr: string; bsc: string }>) {
    fromSite[dates.bhrr] = 'bhrr';
    fromSite[dates.bsc] = 'bsc';
  }
  deepEqual(raceByDate, fromSite);
  deepEqual(defaultMeetingPoints, siteDefaults);
});

Deno.test('only race-day dates get a meeting point, with the address when one is set', () => {
  const points = { ...defaultMeetingPoints, bhrr: { place: 'Registration tent', address: '11 Camino Pablo, Orinda' } };
  equal(meetingPointFor('2027-04-17', points), 'Registration tent, 11 Camino Pablo, Orinda');
  equal(meetingPointFor('2027-04-18T00:00:00Z', points), 'Registration, Ohlone Park at McGee');
  equal(meetingPointFor('2027-04-15', points), null);
  equal(meetingPointFor(null), null);
});

Deno.test('edited meeting points are read, and the defaults are used when the read fails', async () => {
  const client = (result: unknown) => ({ from: () => ({ select: () => Promise.resolve(result) }) });
  const edited = await readMeetingPoints(client({ data: [{ race: 'bsc', place: 'Park tent', address: '1 Hearst Ave' }], error: null }));
  deepEqual(edited.bsc, { place: 'Park tent', address: '1 Hearst Ave' });
  deepEqual(edited.bhrr, defaultMeetingPoints.bhrr);
  deepEqual(await readMeetingPoints(client({ data: null, error: { code: '42P01' } })), defaultMeetingPoints);
  deepEqual(await readMeetingPoints({ from: () => { throw new Error('offline'); } } as never), defaultMeetingPoints);
});

Deno.test('a race-day shift email says where to meet, using the edited point', () => {
  const notice = {
    signupId: 's', recipients: ['v@example.invalid'], volunteerName: 'Val', firstName: 'Val', guardianName: null,
    roleId: 'r', roleName: 'Course Marshal', roleDate: '2027-04-18', roleMonth: null,
    roleStart: '08:00:00', roleEnd: '10:00:00', roleLocation: 'Corner 3',
  };
  const points = { ...defaultMeetingPoints, bsc: { place: 'Park tent', address: '1 Hearst Ave' } };
  const { html } = buildVolunteerMail('confirmation', notice, points);
  match(html, /<li>Location: Corner 3<\/li><li>Meet at: Park tent, 1 Hearst Ave<\/li>/);
  equal(buildVolunteerMail('confirmation', { ...notice, roleDate: '2027-04-15' }, points).html.includes('Meet at'), false);
});

Deno.test('a race-day calendar file says where to meet before the description', async () => {
  const { buildRoleCalendarFile } = await import('../../src/lib/utils/timeDisplay.js');
  const ics = buildRoleCalendarFile(
    { id: 'r', name: 'Course Marshal', description: 'Wave riders through.', event_date: '2027-04-17', start_time: '08:00:00', end_time: '10:00:00', location: 'Corner 3' },
    { uid: 'fixture', now: new Date('2026-12-08T00:00:00Z'), meetAt: 'Registration, Orinda BART parking lot' },
  ).replace(/\r\n /g, '');
  match(ics, /DESCRIPTION:Meet at: Registration\\, Orinda BART parking lot\\n\\nWave riders through\./);
  match(ics, /LOCATION:Corner 3/);
});
