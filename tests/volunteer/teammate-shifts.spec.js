import { test, expect, role, signInFixture } from '../helpers/browser.js';

const endpoint = '/rest/v1/rpc/get_my_teammate_shifts';
const shared = {
  team_name: 'Fixture Cycling',
  shifts: [{ ...role, name: 'Finish Line Marshal', names: ['Jamie R.', 'Avery N.'] }],
};

test('My Signups shows the position and time of shared teammate shifts', async ({ page, backend }) => {
  backend.reply('POST', endpoint, [shared]);
  backend.handle('GET', '/rest/v1/volunteer_roles', (_, url) => ({
    body: url.searchParams.has('id') ? shared.shifts[0] : shared.shifts,
  }));
  const own = { ...role, name: 'Registration Desk', id: 'fixture-own-shift' };
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-own-signup', role: own, role_id: own.id, status: 'confirmed' }],
  });

  const teammateShifts = page.getByRole('region', { name: 'Teammate shifts' });
  const upcoming = page.getByRole('region', { name: 'Upcoming (1)' });
  await expect(upcoming).toBeVisible();
  await expect(teammateShifts.getByText('Upcoming shifts shared by volunteers from Fixture Cycling.')).toBeVisible();
  await expect(teammateShifts.getByText('Jamie R., Avery N.')).toBeVisible();
  await expect(teammateShifts.getByText(/April 18.*8:00 AM.*10:00 AM/i)).toBeVisible();
  const desktop = await upcoming.boundingBox();
  expect((await teammateShifts.boundingBox()).x).toBeGreaterThan(desktop.x + desktop.width);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const mobile = await upcoming.boundingBox();
    expect((await teammateShifts.boundingBox()).y).toBeGreaterThan(mobile.y + mobile.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await teammateShifts.getByRole('link', { name: 'Finish Line Marshal' }).press('Enter');
  await expect(page).toHaveURL(`/#/signup/${role.id}`);
});

test('My Signups offers a retry and distinguishes an empty team from no affiliation', async ({ page, backend }) => {
  backend.reply('POST', endpoint, { message: 'Fixture failure' }, 503);
  await signInFixture(page, backend);
  const teammateShifts = page.getByRole('region', { name: 'Teammate shifts' });
  await expect(page.getByRole('heading', { name: 'No signups yet' })).toBeVisible();
  await expect(teammateShifts.getByRole('alert')).toBeVisible();

  backend.reply('POST', endpoint, [{ ...shared, shifts: [] }]);
  await teammateShifts.getByRole('button', { name: 'Try again' }).click();
  await expect(teammateShifts.getByText('No one from Fixture Cycling has shared an upcoming shift yet.')).toBeVisible();

  backend.reply('POST', endpoint, []);
  await page.reload();
  await expect(teammateShifts.getByRole('link', { name: 'Add a team or club to your profile' })).toHaveAttribute('href', '#/profile');
});
