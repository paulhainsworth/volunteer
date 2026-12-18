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
  await expect(page.getByRole('link', { name: /Course Marshal.*1 spot open/ })).toBeVisible();
  await page.getByRole('link', { name: 'Browse volunteer shifts' }).click();
  await expect(page.getByRole('heading', { name: 'Volunteer shifts' })).toBeVisible();
});

test('homepage states how proceeds are used and serves a favicon', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  await page.goto('/#/');
  await expect(page.getByRole('status')).toHaveText('No open shifts right now.');
  await expect(page.getByRole('link', { name: 'Browse volunteer shifts' })).toHaveCount(2);
  const support = page.getByText('Proceeds from the Berkeley Omnium support East Bay youth cycling.');
  await expect(support).toBeVisible();
  await expect(page.getByRole('link', { name: 'Where the proceeds go' })).toHaveAttribute('href', 'https://berkeleyomnium.com/impact');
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


test.describe('phone dialog dismissal', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('outside taps close shift details and preserve guest signup edits until discarded', async ({ page, backend }) => {
    backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    backend.reply('GET', '/rest/v1/team_club_affiliations', []);
    await page.goto('/#/');
    await page.getByRole('link', { name: new RegExp(role.name) }).click();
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

test('teams start open and remember keyboard collapse across filtering', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  const team = page.getByRole('button', { name: /General Opportunities/ });
  const title = page.getByRole('heading', { name: role.name });
  await expect(title).toBeVisible();
  await expect(page.locator('.toggle-icon')).toHaveCSS('transition-property', 'transform');
  await team.press('Space');
  await expect(title).toBeHidden();
  const search = page.getByRole('searchbox');
  await search.fill('No matches');
  await expect(team).toBeHidden();
  await search.clear();
  await expect(team).toHaveAttribute('aria-expanded', 'false');
  await team.press('Enter');
  await expect(title).toBeVisible();
  await expect(team).toBeFocused();
});

test('spotlight and team cards show one duration when known and use decorative line icons', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    role,
    { ...role, id: 'urgent', name: 'Setup', critical: true, estimate_duration_hours: 1.5 },
    { ...role, id: 'flex', name: 'Runner', start_time: null, end_time: null },
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  const cards = page.locator('.role-card');
  await expect(cards).toHaveCount(3);
  await expect(page.locator('.critical-spotlight .role-card')).toContainText('(est. 1h 30m)');
  await expect(cards.filter({ hasText: role.name })).toContainText('(2h)');
  await expect(cards.filter({ hasText: 'Runner' }).getByText('Flexible', { exact: true })).toBeVisible();
  for (const card of await cards.all()) {
    await expect(card).not.toContainText(/Est\. —|📅|🕐|⏱|👥/);
    await expect(card.locator('svg[aria-hidden="true"]').first()).toBeVisible();
  }
  await cards.filter({ hasText: 'Setup' }).getByRole('button', { name: 'Info' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('(est. 1h 30m)');
  await expect(dialog).not.toContainText(/Est\. duration|\(2h\)/);
});

test('enlarged phone text keeps filters separate and shift actions on screen', async ({ page, backend }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, location: 'Registration tent' }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  await page.addStyleTag({ content: 'html { font-size: 32px !important }' });
  await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
  const filters = page.getByRole('button', { name: 'Filters' });
  const availability = await page.getByRole('combobox', { name: 'Availability' }).boundingBox();
  expect((await filters.boundingBox()).y).toBeGreaterThanOrEqual(availability.y + availability.height);
  await filters.press('Enter');
  await expect(page.locator('.toggle-icon')).toHaveCSS('transition-duration', '0s');
  const brand = await page.locator('.nav-title').boundingBox();
  const menu = await page.getByRole('button', { name: 'Toggle menu' }).boundingBox();
  expect(brand.x + brand.width).toBeLessThanOrEqual(menu.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
