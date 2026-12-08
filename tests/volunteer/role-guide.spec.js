import { expect, role, test } from '../helpers/browser.js';

const duty = 'Go to your assigned spot: a junction, a driveway, a park entrance or a pedestrian crossing.';

function listRoles(pageRoles) {
  return (_request, url) => ({
    body: url.searchParams.has('id') ? pageRoles.find((item) => url.searchParams.get('id') === `eq.${item.id}`) || pageRoles[0] : pageRoles,
  });
}

test('a role page lists duties, time, checks, and its open shift', async ({ page, backend }) => {
  const past = { ...role, id: '00000000-0000-4000-8000-000000000011', name: 'Course marshal past', event_date: '2020-04-18' };
  const full = { ...role, id: '00000000-0000-4000-8000-000000000012', name: 'Course marshal full', positions_total: 1 };
  const rows = [role, past, full];
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles(rows));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: full.id, cnt: 1 }]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);

  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ['dark', 'light']) {
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await page.goto('/#/roles/course-marshal');
    await expect(page.getByRole('heading', { level: 1, name: 'Course marshal' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Duties', exact: true })).toBeVisible();
    await expect(page.getByText(duty)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Time commitment', exact: true })).toBeVisible();
    await expect(page.getByText('During racing', { exact: true })).toBeVisible();
    await expect(page.getByText('Saturday: road race, Sunday: criterium', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Required checks', exact: true })).toBeVisible();
    await expect(page.getByText('No cycling experience needed', { exact: true })).toBeVisible();
    await expect(page.getByText('First-time volunteers can do this job.', { exact: true })).toBeVisible();
    await expect(page.getByText('Everyone signs the liability waiver.', { exact: true })).toBeVisible();
    await expect(page.getByText('A parent or guardian signs for anyone under 18.', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: past.name })).toHaveCount(0);
    await expect(page.getByRole('link', { name: full.name })).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    expect(overflow).toBe(false);
  }

  const shift = page.getByRole('link', { name: new RegExp(role.name) });
  await expect(shift).toHaveAttribute('href', `#/signup/${role.id}`);
  await shift.click();
  await expect(page).toHaveURL(new RegExp(`#/signup/${role.id}$`));
  await expect(page.getByRole('heading', { name: 'Sign Up to Volunteer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Duties, time commitment, and required checks' })).toHaveAttribute('href', '#/roles/course-marshal');
});

test('an unknown role says it is not listed', async ({ page }) => {
  await page.goto('/#/roles/not-a-job');
  await expect(page.getByText("This role isn't listed.")).toBeVisible();
  await expect(page.getByRole('link', { name: 'All roles' })).toHaveAttribute('href', '#/roles');
  await expect(page.getByRole('link', { name: 'Browse open shifts' })).toHaveAttribute('href', '#/volunteer');
});

test('the role index lists published jobs', async ({ page }) => {
  await page.goto('/#/roles');
  await expect(page.getByRole('heading', { name: 'BHRR' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Course marshal' })).toHaveAttribute('href', '#/roles/course-marshal');
  await expect(page.getByRole('link', { name: 'Follow car driver' })).toHaveAttribute('href', '#/roles/follow-car');
});

test('a failed shift list can be tried again', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', { message: 'Fixture roles unavailable' }, 503);
  await page.goto('/#/roles/course-marshal');
  await expect(page.getByRole('heading', { name: 'Duties', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Shifts could not load. Check your connection and try again.');
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles([role]));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('link', { name: new RegExp(role.name) })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
