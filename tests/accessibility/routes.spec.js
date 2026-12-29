import { readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { emergencyContacts, expect, profile, role, signInFixture, test, waiver } from '../helpers/browser.js';

const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'));

const routes = [
  { path: '/', ready: role.name },
  { path: '/auth/login', ready: 'Sign In' },
  { path: '/volunteer', ready: role.name },
  { path: '/volunteer/friends', ready: 'Search by volunteer name' },
  { path: '/signup/:id', ready: role.name },
  { path: '/roles/course-marshal', ready: 'Duties' },
  { path: '/roles/follow-car', ready: 'Duties' },
  { path: '/kids', ready: 'Free Kids Skills Clinic and Race' },
  { path: '/for-clubs', ready: 'You start with a copy of our race setup' },
  { path: '/bike-race-volunteers', ready: 'Course marshals take a quarter of the spots' },
  { path: '/bike-race-volunteer-timeline', ready: 'Race week takes 35 spots before anyone races' },
  { path: '/volunteer-shift-description', ready: 'Put anything that rules people out near the top' },
  { path: '/volunteer-reminder-emails', ready: 'Put these six things in both reminders' },
  { path: '/privacy', ready: 'Only the people running the event see your details' },
  { path: '/privacy', host: 'volunteer.club.example', label: '/privacy on an event domain', ready: 'This site doesn’t use analytics or advertising cookies' },
  { path: '/my-signups', account: 'volunteer', ready: 'No signups yet' },
  { path: '/profile', account: 'volunteer', ready: 'Emergency Contact Name' },
  { path: '/help', account: 'admin', ready: 'Common questions' },
  { path: '/volunteer/waiver', account: 'volunteer', ready: 'Liability Waiver' },
  { path: '/leader', account: 'volunteer_leader', ready: role.name },
  { path: '/leading', account: 'volunteer', ready: 'No one is confirmed yet.' },
  { path: '/race-day', account: 'admin', ready: '1 of 1 here' },
  { path: '/admin', account: 'admin', ready: 'Fill these first' },
  { path: '/admin/roles', account: 'admin', ready: role.name },
  { path: '/admin/volunteers', account: 'admin', ready: 'Test Volunteer' },
  { path: '/admin/volunteers?view=nica', account: 'admin', ready: 'Daily email to coaches' },
  { path: '/admin/events', account: 'admin', ready: 'Create an event' },
  { path: '/events', account: 'admin', ready: 'Berkeley Omnium' },
  { path: '/events/:id', account: 'admin', ready: 'Your first race day' },
  { path: '/events/:id?finished', account: 'admin', ready: 'Run it again' },
  { path: '/events/:id?tab=shifts', account: 'admin', ready: 'Edit teams' },
  { path: '/events/:id?tab=volunteers', account: 'admin', ready: 'Jamie Rider' },
  { path: '/events/:id?tab=email', account: 'admin', ready: 'Subject' },
  { path: '/admin/communications', account: 'admin', ready: 'Communications' },
];

for (const theme of ['light', 'dark']) {
  for (const { path, account, ready, host, label = path } of routes) {
    test(`${label} in ${theme} mode`, async ({ page, backend }, testInfo) => {
      await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
      backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => ({
        body: url.searchParams.has('id') ? role : [role],
      }));
      backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
      if (path === '/volunteer/friends') {
        await page.setViewportSize({ width: 390, height: 844 });
        backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 1 }]);
        backend.reply('POST', '/rest/v1/rpc/get_public_shift_names', [{ role_id: role.id, display_name: 'Jamie R.' }]);
      }
      if (path === '/my-signups') {
        backend.reply('POST', '/rest/v1/rpc/get_my_teammate_shifts', [{
          team_name: 'Fixture Cycling', shifts: [{ ...role, names: ['Jamie R.'] }],
        }]);
      }
      backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
      backend.reply('GET', '/rest/v1/nica_coaches', [{ id: 'fixture-coach', first_name: 'Dana', last_name: 'Reyes', team_club_affiliation_id: 'fixture-nica', email_end_date: '2099-04-18' }]);
      backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'fixture-team', name: 'Fixture Club' }, { id: 'fixture-nica', name: 'Albany' }]);
      backend.reply('GET', '/rest/v1/email_digest_settings', { admin_daily_volunteer_summary_enabled: false });
      backend.reply('GET', '/rest/v1/waiver_settings', waiver);
      backend.reply('GET', '/rest/v1/events', [{
        id: 'b0000000-0000-4000-8000-000000000001', slug: 'berkeley-omnium', name: 'Berkeley Omnium', status: 'live',
        event_owners: [{ profile_id: 'fixture-owner', profiles: { first_name: 'Olive', last_name: 'Owner', email: 'olive@example.invalid' } }],
      }]);

      if (host) {
        // An event's own domain, through the development-only address override.
        await page.addInitScript((value) => localStorage.setItem('volunteer:site-host', value), host);
        backend.reply('GET', '/rest/v1/events', [{ id: role.id, name: 'Club Crit', status: 'live' }]);
      }

      if (path.startsWith('/events/:id')) {
        backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
        backend.handle('GET', '/rest/v1/events', (_request, url) => ({ body: url.searchParams.has('repeat_of') ? [] : [{ id: role.id, name: 'Club Crit', ...(path.endsWith('?finished') ? { status: 'live', race_day: '2020-04-18' } : { status: 'draft' }), volunteer_roles: [{ count: 2 }], volunteer_leader_domains: [{ count: 1 }] }] }));
        backend.reply('GET', '/rest/v1/waiver_settings', [{ waiver_text: 'Club waiver', version: 1 }]);
        backend.reply('GET', '/rest/v1/event_mail_settings', []);
        backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, ...(path.endsWith('?finished') && { event_date: '2020-04-18' }), signups: [{ id: 'fixture-signup', status: 'confirmed',
          volunteer: { id: 'fixture-volunteer', first_name: 'Jamie', last_name: 'Rider', email: 'jamie@example.invalid', phone: '510-555-0100' } }] }]);
      }

      if (path === '/race-day') {
        backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
        backend.reply('POST', '/rest/v1/rpc/get_shift_check_ins', [{ signup_id: 'fixture-signup', checked_in_at: '2020-04-18T15:02:00Z' }]);
        backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, event_date: '2020-04-18', leader: { first_name: 'Lee', last_name: 'Lead', phone: '510-555-0101' }, team: { name: 'Course' }, signups: [{ id: 'fixture-signup', status: 'confirmed',
          volunteer: { id: 'fixture-volunteer', first_name: 'Jamie', last_name: 'Rider', phone: '510-555-0100' } }] }]);
      }

      if (account) {
        await signInFixture(page, backend, account);
        const landing = { admin: '/admin', volunteer_leader: '/leader' }[account] ?? '/my-signups';
        await expect(page).toHaveURL(`/#${landing}`);
        backend.handle('GET', '/rest/v1/profiles', (_request, url) => ({
          body: url.searchParams.has('id') ? [{ ...profile, role: account }] : [profile],
        }));
        if (path === '/race-day') {
          backend.handle('POST', emergencyContacts, () => ({ body: [{ profile_id: 'fixture-volunteer', emergency_contact_name: 'Cam Rider', emergency_contact_phone: '510-555-0199' }] }));
        }
        if (path === '/volunteer/waiver') {
          backend.reply('POST', '/rest/v1/rpc/volunteer_waiver_is_current', false);
        }
      }

      const url = `/#${path.replace(':id', role.id)}`;
      await page.goto(url);
      await expect(page).toHaveURL(url);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const main = page.getByRole('main');
      await expect(main.getByText(ready, { exact: true }).first()).toBeVisible();
      await expect(main.locator('.loading')).toHaveCount(0);
      if (path === '/my-signups') {
        await expect(main.getByRole('region', { name: 'Teammate shifts' }).getByText('Jamie R.')).toBeVisible();
      }
      if (path === '/admin') {
        // Check the opened day and the meeting point form as well.
        await main.getByRole('region', { name: 'Day by day' }).getByRole('button').first().click();
        await main.getByRole('button', { name: 'Edit race-day meeting points' }).click();
        await expect(main.getByRole('form').first()).toBeVisible();
        await main.getByText('Volunteer and organizer outcomes', { exact: true }).click();
        await expect(main.getByRole('button', { name: 'Show outcomes' })).toBeVisible();
      }
      if (path === '/race-day') {
        await main.getByLabel('Show emergency contacts').check();
        await expect(main.getByText('Emergency: Cam Rider')).toBeVisible();
      }
      if (path === '/admin/volunteers') {
        await main.getByRole('button', { name: /^Test Volunteer/ }).click();
        await main.getByRole('button', { name: 'Assign a shift' }).click();
        await expect(main.getByRole('button', { name: 'Assign shift' })).toBeVisible();
      }

      // Hover and theme transitions change colors briefly. Without this, contrast checks
      // sometimes read a header mid-transition and miss a known finding.
      await page.evaluate(() => Promise.all(document.getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {}))));

      const { violations } = await new AxeBuilder({ page }).analyze();
      // Svelte's generated scope classes change when a component is edited.
      const findings = violations.flatMap(({ id, nodes }) =>
        nodes.map(({ target }) => `${id}: ${target.join(' > ').replace(/\.s-[\w-]+/g, '*')}`),
      ).sort();
      await testInfo.attach('axe-violations', {
        body: JSON.stringify(violations, null, 2),
        contentType: 'application/json',
      });
      expect(findings, 'New violations must be fixed. Remove baseline entries for verified fixes.')
        .toEqual(baseline[`${label} in ${theme} mode`] ?? []);
    });
  }
}
