import { readFile } from 'node:fs/promises';
import { test, expect, emergencyContacts, profile, role, signInFixture } from '../helpers/browser.js';

const profiles = '/rest/v1/profiles';
const affiliations = '/rest/v1/team_club_affiliations';
const signed = [{ waiver_version: 1, declared_minor: false, age_assessment_date: '2020-01-01', agreed_at: '2027-03-05T03:00:00Z' }];

test.use({ timezoneId: 'America/Los_Angeles' });

const person = (id, first, last, fields = {}) => ({
  ...profile, id, first_name: first, last_name: last, email: `${id}@example.invalid`, role: 'volunteer', signups: [], waivers: [], ...fields,
});
const shift = (id, name, fields = {}) => ({ id: `signup-${id}`, status: 'confirmed', role: { ...role, id, name, ...fields } });

const early = shift('early', 'Barrier setup', { event_date: '2099-04-17' });
const late = shift('late', 'Course teardown', { event_date: '2099-04-19', start_time: '15:00:00', end_time: '20:00:00' });

async function openUsers(page, backend, people, contacts = []) {
  backend.reply('GET', profiles, people);
  backend.handleDefault('GET', affiliations, () => ({ body: [{ id: 'fixture-club', name: 'Fixture Club' }] }));
  await signInFixture(page, backend, 'admin');
  backend.reply('POST', emergencyContacts, contacts);
  await page.goto('/#/admin/volunteers');
  await expect(page.locator('.people')).toBeVisible();
}

const rows = (page) => page.locator('.people h2');

test('rows show the next shift and flag a waiver only for people with a confirmed shift', async ({ page, backend }) => {
  await openUsers(page, backend, [
    person('ann', 'Ann', 'Able', { signups: [late, early], team_club_affiliation_id: 'fixture-club' }),
    person('bo', 'Bo', 'Baker', { signups: [early], waivers: signed }),
    person('cy', 'Cy', 'Cole', { signups: [early], waivers: [{ ...signed[0], waiver_version: 0 }], role: 'volunteer_leader' }),
    person('di', 'Di', 'Dunn'),
  ]);
  await expect(page.locator('.summary')).toHaveText('4 volunteers. 3 have a shift, and 2 of them still need to sign the waiver.');
  await expect(rows(page).nth(0)).toContainText(/Ann Able\s*Fixture Club\s*Barrier setup\s*Fri, Apr 17 · 1 more\s*Waiver needed/);
  await expect(rows(page).nth(1)).not.toContainText('Waiver needed');
  // A waiver from an earlier version no longer counts.
  await expect(rows(page).nth(2)).toContainText('Waiver needed');
  await expect(rows(page).nth(2)).toContainText('Leader');
  await expect(rows(page).nth(3)).toContainText('No shift yet');
  await expect(rows(page).nth(3)).not.toContainText('Waiver needed');

  await rows(page).nth(1).getByRole('button').click();
  await expect(page.getByText('Signed Mar 4, 2027')).toBeVisible();
  await rows(page).nth(2).getByRole('button').click();
  await expect(page.getByText('Needs to sign again')).toBeVisible();
  await rows(page).nth(3).getByRole('button').click();
  await expect(page.getByText('Not signed', { exact: true })).toBeVisible();
});

test('search, quick filters, menus and sorting narrow the same list', async ({ page, backend }) => {
  await openUsers(page, backend, [
    person('ann', 'zoe', 'Able', { signups: [early] }),
    person('bo', 'Bo', 'Baker', { signups: [late], waivers: signed, team_club_affiliation_id: 'fixture-club' }),
    person('cy', 'Cy', 'Cole', { role: 'admin' }),
  ]);
  await expect(rows(page)).toContainText(['zoe Able', 'Bo Baker', 'Cy Cole']);
  await page.getByLabel('Sort').selectOption('first');
  // Lowercase names sort with their capitalized neighbors.
  await expect(rows(page)).toContainText(['Bo Baker', 'Cy Cole', 'zoe Able']);
  await page.getByLabel('Sort').selectOption('hours');
  await expect(rows(page)).toContainText(['Bo Baker', 'zoe Able', 'Cy Cole']);

  const show = page.getByRole('group', { name: 'Show volunteers' });
  await show.getByRole('button', { name: 'Waiver needed' }).click();
  await expect(rows(page)).toContainText(['zoe Able']);
  await expect(page.getByRole('status').filter({ hasText: '1 of 3 volunteers' })).toBeVisible();
  await show.getByRole('button', { name: 'No shift' }).click();
  await expect(rows(page)).toContainText(['Cy Cole']);
  await show.getByRole('button', { name: 'Leaders and admins' }).click();
  await expect(rows(page)).toContainText(['Cy Cole']);
  await show.getByRole('button', { name: 'All' }).click();
  await page.getByLabel('Team or club').selectOption('fixture-club');
  await expect(rows(page)).toContainText(['Bo Baker']);
  await page.getByLabel('Search by name or email').fill('zoe');
  await expect(page.getByText('No one matches. Try another name or filter.')).toBeVisible();
  await page.getByLabel('Team or club').selectOption('');
  await expect(rows(page)).toContainText(['zoe Able']);
  await page.getByLabel('Search by name or email').fill('BO@example');
  await expect(rows(page)).toContainText(['Bo Baker']);
});

test('an opened person shows contact details and can get their own waiver reminder', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/email_digest_settings', {});
  await openUsers(page, backend, [
    person('ann', 'Ann', 'Able', { signups: [early], phone: '510-555-0113' }),
    person('bo', 'Bo', 'Baker', { signups: [early] }),
  ], [{ profile_id: 'ann', emergency_contact_name: 'Robin Able', emergency_contact_phone: '510-555-0143', emergency_contact_relationship: 'Sibling' }]);
  await rows(page).nth(0).getByRole('button').click();
  const contact = page.getByRole('region', { name: 'Contact' });
  await expect(contact.getByRole('link', { name: 'ann@example.invalid' })).toHaveAttribute('href', 'mailto:ann@example.invalid');
  await expect(contact.getByRole('link', { name: '510-555-0113' })).toHaveAttribute('href', 'tel:510-555-0113');
  await expect(contact).toContainText('Robin Able (Sibling)');
  await page.getByRole('link', { name: 'Send waiver reminder' }).click();
  await expect(page.getByLabel('Waiver reminder recipients')).toHaveValue('ann');
  await expect(page.getByRole('button', { name: 'Send Email to 1 Recipient' })).toBeVisible();
});

test('a failed waiver check can be retried without hiding the list', async ({ page, backend }) => {
  backend.reply('GET', profiles, [person('ann', 'Ann', 'Able', { signups: [early] })]);
  backend.reply('GET', affiliations, []);
  await signInFixture(page, backend, 'admin');
  await expect(page.getByRole('heading', { name: '1 volunteer hasn’t signed the waiver' })).toBeVisible();
  backend.reply('GET', '/rest/v1/waiver_settings', { message: 'fixture failure' }, 400);
  await page.goto('/#/admin/volunteers');
  await expect(page.getByText('We couldn’t check who has signed the waiver.')).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).not.toContainText('Waiver needed');
  backend.reply('GET', '/rest/v1/waiver_settings', { version: 1 });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(rows(page)).toContainText('Waiver needed');
});

test('the list export quotes names and uses the current waiver', async ({ page, backend }) => {
  await openUsers(page, backend, [
    person('ann', 'Ann "Ace"', 'Able', { signups: [early], waivers: [{ ...signed[0], waiver_version: 0 }] }),
    person('bo', 'Bo', 'Baker', { signups: [early], waivers: signed }),
    person('cy', '=HYPERLINK("https://example.invalid")', 'Cole', { signups: [early], waivers: signed, phone: '+1-510-555-0113' }),
  ]);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Export list' }).click();
  const csv = await readFile(await (await downloaded).path(), 'utf8');
  expect(csv.split('\n')).toEqual([
    'First Name,Last Name,Email,Phone,Total Signups,Total Hours,Waiver Signed',
    '"Ann ""Ace""","Able","ann@example.invalid","","1","2","No"',
    '"Bo","Baker","bo@example.invalid","","1","2","Yes"',
    // A spreadsheet must show these as text, not run them.
    `"'=HYPERLINK(""https://example.invalid"")","Cole","cy@example.invalid","'+1-510-555-0113","1","2","Yes"`,
  ]);

  const roster = page.waitForEvent('download');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Export shift roster' }).click();
  const rosterCsv = await readFile(await (await roster).path(), 'utf8');
  expect(rosterCsv).toContain(`"'=HYPERLINK(""https://example.invalid"") Cole","cy@example.invalid","'+1-510-555-0113"`);
});

test('a failed assignment keeps the form open, and a full shift can’t be chosen', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    { ...role, id: 'open', name: 'Open shift' },
    { ...role, id: 'full', name: 'Full shift', positions_total: 1 },
    { ...role, id: 'gone', name: 'Finished shift', event_date: '2020-04-18' },
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: 'full', cnt: 1 }]);
  await openUsers(page, backend, [person('ann', 'Ann', 'Able')]);
  backend.reply('GET', '/rest/v1/signups', []);
  backend.reply('POST', '/rest/v1/signups', { message: 'This shift is full' }, 400);
  await rows(page).getByRole('button').click();
  await page.getByRole('button', { name: 'Assign a shift' }).click();
  const picker = page.getByRole('region', { name: 'Shifts' }).getByLabel('Shift');
  await expect(picker).toBeFocused();
  await expect(picker.getByRole('option')).toHaveText(['Choose a shift', /Open shift, Sat, Apr 18 · 3 of 3 open/, /Full shift/]);
  await expect(picker.getByRole('option', { name: /Full shift/ })).toBeDisabled();
  await picker.selectOption('open');
  await page.getByRole('button', { name: 'Assign shift', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This shift is full');
  await expect(picker).toHaveValue('open');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Assign a shift' })).toBeFocused();
});

test('a saved change isn’t reported as failed when the list can’t refresh', async ({ page, backend }) => {
  await openUsers(page, backend, [person('ann', 'Ann', 'Able')]);
  await rows(page).getByRole('button').click();
  backend.handle('POST', '/rest/v1/rpc/set_volunteer_profile_role', () => {
    backend.reply('GET', profiles, { message: 'fixture failure' }, 400);
    return { body: null };
  });
  await page.getByLabel('Access', { exact: true }).selectOption('volunteer_leader');
  await page.getByRole('button', { name: 'Make Leader' }).click();
  const notices = page.getByRole('region', { name: 'Notifications' });
  await expect(notices).toContainText('Saved, but the list couldn’t refresh.');
  await expect(notices).not.toContainText('Could not change access');
});

test('both views fit a 320px phone', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/nica_coaches', [{ id: 'coach', first_name: 'Alexandria', last_name: 'Montgomery-Whitfield', team_club_affiliation_id: 'nica', email_end_date: '2020-01-31' }]);
  backend.reply('GET', '/rest/v1/email_digest_settings', {});
  backend.reply('GET', affiliations, [{ id: 'nica', name: 'Oakland Technical High School MTB' }]);
  await openUsers(page, backend, [
    person('a-very-long-address-that-does-not-wrap-anywhere', 'Bartholomew', 'Featherstonehaugh', { role: 'volunteer_leader', signups: [early, late], team_club_affiliation_id: 'nica' }),
  ]);
  await page.setViewportSize({ width: 320, height: 800 });
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  await rows(page).getByRole('button').click();
  await page.getByRole('button', { name: 'Filter and sort' }).click();
  await expect(page.getByLabel('Team or club')).toBeVisible();
  expect(await width()).toBeLessThanOrEqual(320);
  await page.getByRole('link', { name: 'NICA teams' }).click();
  const team = page.getByRole('listitem').filter({ hasText: 'Oakland Technical' });
  await expect(team).toContainText('emails ended January 31, 2020');
  await expect(team).toContainText('8 to go');
  expect(await width()).toBeLessThanOrEqual(320);
  await page.goBack();
  await expect(rows(page)).toHaveCount(1);
});
