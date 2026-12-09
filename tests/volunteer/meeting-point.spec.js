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
  await page.getByRole('button', { name: /General Opportunities/ }).click();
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
  await expect(page.getByText('Meet at: Registration, Orinda BART parking lot')).toHaveCount(1);
  await expect(page.getByText('Volunteer leader\'s house')).toBeVisible();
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
  const criterium = page.getByRole('region', { name: 'Race-day meeting points' }).getByRole('form', { name: /Criterium/ });
  await criterium.getByLabel('Street address').fill('1600 Hearst Ave, Berkeley');
  await criterium.getByRole('button', { name: 'Save meeting point' }).click();
  await expect(criterium.getByRole('status')).toContainText('Saved');
});
