import { test, expect, role } from '../helpers/browser.js';

test('loads fill counts, filters roles, and opens signup', async ({ page, backend }) => {
  let finish;
  const results = new Promise((resolve) => { finish = resolve; });
  backend.handle('GET', '/rest/v1/volunteer_roles', () => results);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 1 }]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');
  await expect(page.getByText('Loading shifts…')).toBeVisible();
  for (const name of ['Sort by', 'Event day', 'Availability', 'Duration']) {
    await expect(page.getByRole('combobox', { name, exact: true })).toBeVisible();
  }
  finish({ body: [role, { ...role, id: 'other-role', name: 'Registration Desk' }] });
  await page.getByRole('button', { name: /General Opportunities/ }).click();
  await expect(page.getByText(role.name, { exact: true })).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Search shifts' });
  await search.fill('Marshal');
  await expect(page.getByText('Registration Desk', { exact: true })).toHaveCount(0);
  await expect(page.getByText('2 of 3 spots open')).toBeVisible();
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
  await expect(page.getByRole('heading', { name: `Sign up for ${role.name}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue signup' })).toBeVisible();
});

test('phone filters keep search and availability visible and retain selections', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, location: 'Finish line' }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');

  await expect(page.getByRole('searchbox', { name: 'Search shifts' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Availability' })).toBeVisible();
  const filters = page.getByRole('button', { name: /^Filters/ });
  const duration = page.getByRole('combobox', { name: 'Duration', exact: true });
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await expect(duration).toBeHidden();
  await page.getByRole('button', { name: /General Opportunities/ }).click();
  await expect(page.getByText(role.name, { exact: true })).toBeInViewport();
  await expect(page.getByText('Finish line', { exact: true })).toBeVisible();
  await expect(page.getByText('3 of 3 spots open', { exact: true })).toBeVisible();

  await filters.press('Enter');
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
  await duration.selectOption('1-or-less');
  await expect(page.getByText('No shifts match these filters.')).toBeVisible();
  await filters.press('Enter');
  await expect(filters).toHaveAccessibleName('Filters (1)');
  await expect(duration).toBeHidden();
  await filters.press('Enter');
  await expect(duration).toHaveValue('1-or-less');
  await duration.selectOption('all');
  await expect(page.getByRole('button', { name: /General Opportunities/ })).toBeVisible();
});

test('the signup dialog affiliation select matches the full-width form fields in both themes', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'fixture-team', name: 'Fixture Cycling' }]);
  await page.goto('/#/volunteer');
  await page.getByRole('button', { name: /General Opportunities/ }).click();
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
  const affiliation = page.getByRole('combobox', { name: /Team \/ Club Affiliation/ });
  const email = page.getByLabel(/Email Address/);
  await expect(affiliation).toBeVisible();
  expect(await affiliation.boundingBox()).toMatchObject({ width: (await email.boundingBox()).width });
  await expect(affiliation).toHaveCSS('min-height', '44px');
  await expect(affiliation).toHaveCSS('background-color', 'rgb(27, 30, 36)');
  await expect(affiliation).toHaveCSS('color', 'rgb(226, 232, 240)');
  await affiliation.selectOption('fixture-team');
  await expect(affiliation).toHaveValue('fixture-team');

  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  const menu = page.getByRole('button', { name: 'Toggle menu' });
  await menu.click();
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await menu.press('Escape');
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
  await expect(affiliation).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('homepage leads to volunteer shifts and shows open spots', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 2 }]);
  await page.goto('/#/');
  await expect(page.getByRole('heading', { name: 'Find a volunteer shift' })).toBeVisible();
  await expect(page.getByText(/proceeds go to six East Bay high school mountain bike teams.*let's grow the sport together/)).toBeVisible();
  // The full shift list is on the homepage, so no extra click to another page is needed.
  await expect(page.getByRole('heading', { level: 2, name: 'Volunteer shifts' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByLabel('Search shifts')).toBeVisible();
  await page.getByRole('button', { name: /General Opportunities/ }).click();
  await expect(page.getByText(role.name, { exact: true })).toBeVisible();
  await expect(page.getByText('1 of 3 spots open')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse volunteer shifts' })).toHaveCount(0);
  await expect(page).toHaveURL(/#\/$/);
});

test('homepage shows captioned volunteer photos, one on phones', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/');
  const photos = page.getByRole('list', { name: 'Volunteers at past races' }).getByRole('img');
  await expect(photos).toHaveCount(3);
  for (const caption of ['Hand up bottles at the feed zone', 'Check riders in at registration', 'Help run the race on course']) {
    await expect(page.getByText(caption, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole('img', { name: 'A smiling volunteer handing up water bottles at a feed zone' })).toBeVisible();
  for (const img of await photos.all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Hand up bottles at the feed zone', { exact: true })).toBeVisible();
  await expect(page.getByText('Check riders in at registration', { exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('homepage states how proceeds are used and serves a favicon', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  await page.goto('/#/');
  await expect(page.getByRole('heading', { level: 2, name: 'Volunteer shifts' })).toBeVisible();
  const support = page.getByText('Proceeds go to East Bay high school teams in NICA, the National Interscholastic Cycling Association.');
  await expect(support).toBeVisible();
  await expect(page.getByRole('link', { name: 'Where the proceeds go' })).toHaveAttribute('href', 'https://berkeleyomnium.com/impact');
  await expect(page.getByRole('link', { name: 'See the jobs at each race on berkeleyomnium.com' }))
    .toHaveAttribute('href', 'https://berkeleyomnium.com/volunteer');
  await expect(page.getByText('$28,610')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await expect(page).toHaveTitle('Berkeley Omnium Volunteer Hub');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg');
  const favicon = await page.request.get('/favicon.svg');
  expect(favicon.ok()).toBe(true);
  expect(favicon.headers()['content-type']).toContain('image/svg+xml');
});

for (const [status, response, message] of [
  [200, [], 'No shifts match these filters.'],
  [503, { message: 'Fixture roles unavailable' }, 'Fixture roles unavailable'],
]) {
  test(`distinguishes a roles response with status ${status}`, async ({ page, backend }) => {
    backend.reply('GET', '/rest/v1/volunteer_roles', response, status);
    await page.goto('/#/volunteer');
    await expect(page.getByText(message)).toBeVisible();
  });
}


test('each team shows a photo of its job, and shift info describes it', async ({ page, backend }) => {
  const feedZone = { ...role, domain_id: 'fixture-feed', domain: { id: 'fixture-feed', name: 'BHRR Feed Zone' } };
  const lunch = { ...role, id: '00000000-0000-4000-8000-000000000031', name: 'Lunch', domain_id: 'fixture-lunch',
    domain: { id: 'fixture-lunch', name: 'BHRR Lunch' } };
  backend.reply('GET', '/rest/v1/volunteer_roles', [feedZone, lunch]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');

  const rowPhoto = (team) => page.locator('.domain-section', { hasText: team }).locator('.team-photo img');
  // Row photos are decorative because the team name already labels the row.
  await expect(rowPhoto('BHRR Feed Zone')).toHaveAttribute('alt', '');
  await expect(rowPhoto('BHRR Feed Zone')).toHaveAttribute('src', '/images/volunteers/volunteers-01.jpg');
  // A team with no photo of its own job gets its race's photo.
  await expect(rowPhoto('BHRR Lunch')).toHaveAttribute('src', '/images/teams/road-race-pack.jpg');
  for (const team of ['BHRR Feed Zone', 'BHRR Lunch']) {
    await expect.poll(() => rowPhoto(team).evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  }

  await page.getByRole('button', { name: /BHRR Feed Zone/ }).click();
  await page.getByRole('button', { name: 'Info', exact: true }).first().click();
  const details = page.getByRole('dialog', { name: role.name, exact: true });
  const infoPhoto = details.getByRole('img', { name: 'A smiling volunteer handing up water bottles at a feed zone' });
  await expect(infoPhoto).toBeVisible();
  await expect.poll(() => infoPhoto.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
});

test.describe('phone dialog dismissal', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('outside taps close shift details and preserve guest signup edits until discarded', async ({ page, backend }) => {
    backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    backend.reply('GET', '/rest/v1/team_club_affiliations', []);
    await page.goto('/#/');
    await page.getByRole('button', { name: /General Opportunities/ }).click();
    await page.getByRole('button', { name: 'Info', exact: true }).click();
    const details = page.getByRole('dialog', { name: role.name, exact: true });
    await expect(details).toBeVisible();
    await page.touchscreen.tap(1, 1);
    await expect(details).toBeHidden();

    const opener = page.getByRole('button', { name: 'Sign Up', exact: true });
    const form = page.getByRole('dialog', { name: `Sign up for ${role.name}` });
    const email = form.getByLabel(/Email Address/);
    const prompt = page.getByRole('dialog', { name: 'Discard changes?' });
    await opener.click();
    await email.fill('draft@example.invalid');
    await page.touchscreen.tap(1, 1);
    await prompt.getByRole('button', { name: 'Keep editing' }).click();
    await expect(prompt).toHaveCount(0);
    await expect(email).toHaveValue('draft@example.invalid');
    await page.touchscreen.tap(1, 1);
    await prompt.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await expect(form).toBeHidden();
    await opener.click();
    await expect(email).toHaveValue('');
    await page.touchscreen.tap(1, 1);
    await expect(form).toBeHidden();
    await expect(prompt).toBeHidden();
  });
});
