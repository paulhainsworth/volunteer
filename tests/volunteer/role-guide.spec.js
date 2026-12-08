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
    await expect(page.getByText('Saturday road race · Sunday criterium', { exact: true })).toBeVisible();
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
  await expect(page.getByText("This job isn't listed.")).toBeVisible();
  await expect(page.getByRole('link', { name: 'All jobs' })).toHaveAttribute('href', '#/roles');
  await expect(page.getByRole('link', { name: 'Browse open shifts' })).toHaveAttribute('href', '#/volunteer');
});

test('the job index shows the race weekend, filters jobs, and counts open shifts', async ({ page, backend }) => {
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [role] }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/roles');
  await expect(page.getByRole('heading', { level: 1, name: 'Volunteer jobs' })).toBeVisible();
  // Published counts: 27 jobs, 20 welcome first-timers, 19 need no cycling experience.
  await expect(page.getByText('jobs on race weekend')).toBeVisible();
  await expect(page.locator('.stats dd')).toHaveText(['27', '20', '19']);
  await expect(page.getByRole('figure', { name: 'Race weekend at a glance' })).toBeVisible();

  const marshal = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: /^Course marshal/ }) });
  await expect(marshal.getByRole('link', { name: /^Course marshal/ })).toHaveAttribute('href', '#/roles/course-marshal');
  await expect(marshal).toContainText('When: During racing.');
  await expect(marshal).toContainText('1 open shift');
  await expect(page.getByRole('link', { name: /^Follow car driver/ })).toHaveAttribute('href', '#/roles/follow-car');

  await page.getByRole('button', { name: 'Sunday criterium' }).click();
  await expect(page.getByRole('button', { name: 'Sunday criterium' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: /^Follow car driver/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Announcer/ })).toBeVisible();
  await page.getByLabel('First-timer friendly only').check();
  await expect(page.getByRole('link', { name: /^Announcer/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Kids race helper/ })).toBeVisible();

  await page.getByRole('button', { name: 'Before or after' }).click();
  await expect(page.getByRole('link', { name: /^Race planning and projects/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Course prep days/ })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test('the job index says when open shift counts fail and loads them on retry', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', { message: 'Fixture roles unavailable' }, 503);
  await page.goto('/#/roles');
  await expect(page.getByRole('alert')).toContainText("Open shift counts didn't load.");
  await expect(page.getByText('No open shifts')).toHaveCount(0);
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [role] }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('1 open shift', { exact: true })).toBeVisible();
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
