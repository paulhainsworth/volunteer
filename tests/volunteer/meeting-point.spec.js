// @covers src/lib/utils/downloadRoleCalendar.js
// @covers src/routes/volunteer/MySignups.svelte
// @covers src/routes/volunteer/Signup.svelte
import { readFile } from 'node:fs/promises';
import { test, expect, role, signInFixture } from '../helpers/browser.js';

const roadRace = { ...role, id: '00000000-0000-4000-8000-000000000401', name: 'Course Marshal', event_date: '2027-04-17', location: 'Corner 3' };
const setup = { ...role, id: '00000000-0000-4000-8000-000000000402', name: 'Numbering Setup', event_date: '2027-04-15', location: 'Volunteer leader\'s house' };

function shifts(backend) {
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => ({
    body: url.searchParams.has('id') ? roadRace : [roadRace, setup],
  }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/waiver_settings', { id: 'fixture-waiver', version: 1, waiver_text: 'Synthetic waiver terms' });
}

test('race-day shifts say to meet at that day\'s registration and others keep their own place', async ({ page, backend }) => {
  shifts(backend);
  const meet = page.getByText('Meet at: Registration, Orinda BART parking lot');
  await page.goto('/#/volunteer?race=bhrr');
  await expect(meet.first()).toBeVisible();
  await expect(page.getByText('Corner 3').first()).toBeVisible();

  await page.goto(`/#/signup/${roadRace.id}`);
  await expect(page.locator('.detail', { hasText: 'Check in' })).toContainText('Registration, Orinda BART parking lot');
});

test('My Signups shows the meeting point only for a race-day shift', async ({ page, backend }) => {
  shifts(backend);
  await signInFixture(page, backend, 'volunteer', {
    signups: [
      { id: 'race-signup', role_id: roadRace.id, status: 'confirmed', role: roadRace },
      { id: 'setup-signup', role_id: setup.id, status: 'confirmed', role: setup },
    ],
  });
  await expect(page.getByRole('heading', { name: 'Upcoming (2)' })).toBeVisible();
  const meet = page.locator('.signup-details p', { hasText: 'Meet at:' });
  await expect(meet).toHaveCount(1);
  await expect(meet).toContainText('Registration, Orinda BART parking lot');

  await expect(page.getByText('Volunteer leader\'s house')).toBeVisible();
});

test('a race-day shift\'s calendar file from My Signups names the meeting point @smoke', async ({ page, backend }) => {
  // The fixture shift is a 2027 race day. Freeze earlier so My Signups keeps it upcoming.
  await page.clock.setFixedTime(new Date('2026-12-01T15:00:00Z'));
  shifts(backend);
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'race-signup', role_id: roadRace.id, status: 'confirmed', role: roadRace }],
  });
  const card = page.locator('.signup-card', { has: page.getByRole('heading', { name: 'Course Marshal', exact: true }) });
  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Add to Calendar' }).click();
  const ics = await readFile(await (await download).path(), 'utf8');
  expect(ics).toContain('LOCATION:Corner 3');
  expect(ics).toContain('Meet at: Registration\\, Orinda BART parking lot');
});

test('the signup page reads in short paragraphs with a named link, and check-in says registration when the shift is there', async ({ page, backend }) => {
  const sag = {
    ...roadRace,
    id: '00000000-0000-4000-8000-000000000403',
    name: 'Sag vehicle',
    location: 'Orinda BART parking lot',
    description: 'You need your own car. Bring a friend if you like. Meet at staging. Watch for riders who need help. You will be reimbursed for gas. Details: https://usacycling.org/get-involved/support-role/domestic-drive-license',
  };
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => ({ body: url.searchParams.has('id') ? sag : [sag] }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto(`/#/signup/${sag.id}`);
  await expect(page.locator('.detail', { hasText: 'Check in' })).toContainText('At registration');
  await expect(page.locator('.detail', { hasText: 'Spots' })).toContainText('3 of 3 open');
  const about = page.getByRole('region', { name: 'About this shift' });
  await expect(about.locator('p')).toHaveCount(2);
  await expect(about.getByRole('link', { name: /usacycling\.org/ }))
    .toHaveAttribute('href', 'https://usacycling.org/get-involved/support-role/domestic-drive-license');
  await expect(about).not.toContainText('https://');
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('an admin edits a race-day meeting point and shift pages show the new place with a map link', async ({ page, backend }) => {
  let points = [];
  backend.handle('GET', '/rest/v1/race_meeting_points', () => ({ body: points }));
  backend.handle('PATCH', '/rest/v1/race_meeting_points', (request, url) => {
    expect(url.searchParams.get('race')).toBe('eq.bhrr');
    const fields = request.postDataJSON();
    points = [{ race: 'bhrr', place: fields.place, address: fields.address }];
    return { body: { race: 'bhrr' } };
  });
  await signInFixture(page, backend, 'admin');
  const card = page.getByRole('region', { name: 'Race-day meeting points' });
  await expect(card).toContainText('Sat: Registration, Orinda BART parking lot');
  await card.getByRole('button', { name: 'Edit race-day meeting points' }).click();
  const roadRaceForm = card.getByRole('form', { name: /Road race/ });
  await expect(roadRaceForm.getByLabel('Meeting place')).toHaveValue('Registration, Orinda BART parking lot');
  await roadRaceForm.getByLabel('Meeting place').fill('Registration tent');
  await roadRaceForm.getByLabel('Street address').fill('11 Camino Pablo, Orinda');
  await roadRaceForm.getByRole('button', { name: 'Save meeting point' }).click();
  await expect(roadRaceForm.getByRole('status')).toContainText('Saved');

  shifts(backend);
  await page.goto(`/#/signup/${roadRace.id}`);
  const checkIn = page.locator('.detail', { hasText: 'Check in' });
  await expect(checkIn).toContainText('Registration tent, 11 Camino Pablo, Orinda');
  await expect(checkIn.getByRole('link', { name: /11 Camino Pablo, Orinda/ }))
    .toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=11%20Camino%20Pablo%2C%20Orinda');
});

test('a leader can edit meeting points from the leader dashboard', async ({ page, backend }) => {
  backend.handle('PATCH', '/rest/v1/race_meeting_points', () => ({ body: { race: 'bsc' } }));
  await signInFixture(page, backend, 'volunteer_leader');
  const points = page.getByRole('region', { name: 'Race-day meeting points' });
  await expect(points.getByRole('form')).toHaveCount(0);
  await points.getByRole('button', { name: 'Edit race-day meeting points' }).click();
  const criterium = points.getByRole('form', { name: /Criterium/ });
  await criterium.getByLabel('Street address').fill('1600 Hearst Ave, Berkeley');
  await criterium.getByRole('button', { name: 'Save meeting point' }).click();
  await expect(criterium.getByRole('status')).toContainText('Saved');
});

test('My Signups explains each shift: what you will do, when, and where to meet', async ({ page, backend }) => {
  const marketing = { ...role, id: '00000000-0000-4000-8000-000000000404', name: 'Marketing', event_date: null, completion_month: null, start_time: null, end_time: null, location: null };
  await signInFixture(page, backend, 'volunteer', {
    signups: [
      { id: 'race-signup', role_id: roadRace.id, status: 'confirmed', role: { ...roadRace, start_time: '07:15:00', end_time: '14:00:00' } },
      { id: 'marketing-signup', role_id: marketing.id, status: 'confirmed', role: marketing },
    ],
  });
  const card = (name) => page.locator('.signup-card', { has: page.getByRole('heading', { name, exact: true }) });

  const race = card('Course Marshal');
  await expect(race.getByText("What you'll do")).toBeVisible();
  await expect(race.getByRole('link', { name: /What this job involves/ })).toHaveAttribute('href', '#/roles/course-marshal');
  await expect(race.locator('.shift-schedule')).toContainText('Saturday, April 17, 2027');
  await expect(race.locator('.shift-schedule')).toContainText('7:15 AM – 2:00 PM');
  await expect(race.locator('.signup-details p', { hasText: 'Meet at:' })).toContainText('Registration, Orinda BART parking lot');
  await expect(race).not.toContainText(roadRace.description);

  const flexible = card('Marketing');
  await expect(flexible.getByRole('link', { name: /What this job involves/ })).toHaveAttribute('href', '#/roles/marketing');
  await expect(flexible.locator('.shift-schedule')).toHaveText('Flexible. Your leader will set a time with you.');
  await expect(flexible.locator('.signup-details p', { hasText: 'Where:' })).toContainText('Your leader will tell you where to go.');
  await expect(flexible).not.toContainText('Meet at');
});

test('past shifts on My Signups also say what the volunteer did, with the job link', async ({ page, backend }) => {
  const past = { ...roadRace, id: '00000000-0000-4000-8000-000000000405', event_date: '2020-04-18', start_time: '08:00:00', end_time: '10:00:00' };
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'past-signup', role_id: past.id, status: 'confirmed', role: past }],
  });
  const row = page.locator('.history-row', { has: page.getByRole('heading', { name: past.name }) });
  await expect(row.getByText('Stand at an assigned spot', { exact: false })).toBeVisible();
  await expect(row.getByRole('link', { name: /What this job involves/ })).toHaveAttribute('href', '#/roles/course-marshal');
  await expect(row).toContainText('April 18, 2020');
});

test('a volunteer can invite a friend to a shift from My Signups', async ({ page, backend, context }) => {
  const shift = { ...roadRace, start_time: '07:15:00', end_time: '14:00:00' };
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async (invitation) => { window.testInvitation = invitation; } });
  });
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'race-signup', role_id: shift.id, status: 'confirmed', role: shift }],
  });
  await page.getByRole('button', { name: `Invite a friend to ${shift.name}` }).click();
  expect(await page.evaluate(() => window.testInvitation)).toMatchObject({
    title: shift.name,
    url: new URL(`/#/signup/${shift.id}`, page.url()).href,
    text: expect.stringContaining('7:15 AM – 2:00 PM'),
  });
});

test('without a share sheet, Invite a friend copies the shift link', async ({ page, backend, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined }); });
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'race-signup', role_id: roadRace.id, status: 'confirmed', role: roadRace }],
  });
  await page.getByRole('button', { name: `Invite a friend to ${roadRace.name}` }).click();
  await expect(page.getByText('Link copied. Send it to a friend.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(`/#/signup/${roadRace.id}`, page.url()).href);
});
