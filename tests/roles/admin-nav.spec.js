// @covers src/lib/components/AdminNav.svelte
// @covers src/lib/components/Layout.svelte
import { AxeBuilder } from '@axe-core/playwright';
import { test, expect, profile, role, signInFixture } from '../helpers/browser.js';

const labels = ['Dashboard', 'Shifts', 'Users', 'Communications', 'Events', 'Shifts I lead', 'Find a shift', 'My shifts', 'Help'];
const sidebar = (page) => page.getByRole('navigation', { name: 'Main', exact: true });
const link = (page, name) => sidebar(page).getByRole('link', { name, exact: true });
const openMenu = (page) => page.getByRole('button', { name: 'Open menu' });
const closeMenu = (page) => page.getByRole('button', { name: 'Close menu' });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function signInAdmin(page, backend, options) {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/email_digest_settings', { admin_daily_volunteer_summary_enabled: false });
  backend.reply('GET', '/rest/v1/events', [{ id: role.id, name: 'Club Crit', status: 'draft', event_owners: [] }]);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  await signInFixture(page, backend, 'admin', options);
  await expect(page).toHaveURL(/#\/admin$/);
}

test('administrators get every link in a sidebar that fits its window', async ({ page, backend }) => {
  const email = 'fixture.long.administrator.account.address@example.invalid';
  await signInAdmin(page, backend, { profileFields: { email } });
  for (const [width, height] of [[1440, 900], [1141, 720], [1141, 420]]) {
    await page.setViewportSize({ width, height });
    await expect(openMenu(page)).toBeHidden();
    const nav = await sidebar(page).boundingBox();
    expect(nav).toMatchObject({ x: 0, y: 0, height });
    expect((await page.getByRole('main').boundingBox()).x).toBeGreaterThanOrEqual(nav.width);
    for (const name of labels) {
      // A short window scrolls the sidebar rather than cutting links off. Scrolling can land on a part pixel.
      await link(page, name).scrollIntoViewIfNeeded();
      await expect(link(page, name)).toBeInViewport({ ratio: 0.99 });
    }
    await expect(sidebar(page).getByRole('button', { name: 'Sign Out' })).toBeInViewport({ ratio: 1 });
    await expect(link(page, email).locator('span')).toHaveCSS('text-overflow', 'ellipsis');
    expect(await sidebar(page).evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    expect(await overflow(page)).toBe(0);
  }

  // The sidebar stays in place while the page scrolls.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect((await sidebar(page).boundingBox()).y).toBe(0);
});

test('the sidebar keeps its section highlighted on the pages inside it', async ({ page, backend }) => {
  await signInAdmin(page, backend);
  for (const [path, name, state] of [
    ['/admin', 'Dashboard', 'page'],
    ['/admin/roles', 'Shifts', 'page'],
    [`/admin/roles/${role.id}`, 'Shifts', 'true'],
    ['/admin/volunteers', 'Users', 'page'],
    ['/admin/volunteers/season', 'Users', 'true'],
    ['/admin/communications', 'Communications', 'page'],
    ['/admin/communications/website-messages', 'Communications', 'true'],
    ['/admin/events', 'Events', 'page'],
    [`/events/${role.id}`, 'Events', 'true'],
    [`/signup/${role.id}`, 'Find a shift', 'true'],
    ['/help', 'Help', 'page'],
  ]) {
    await page.goto(`/#${path}`);
    await expect(link(page, name), path).toHaveAttribute('aria-current', state);
    await expect(sidebar(page).locator('[aria-current]'), path).toHaveCount(1);
  }
  await link(page, 'My shifts').click();
  await expect(page).toHaveURL(/#\/my-signups$/);
  await expect(link(page, 'My shifts')).toHaveAttribute('aria-current', 'page');
});

test('pointing at a sidebar link looks different from the current page', async ({ page, backend }) => {
  await signInAdmin(page, backend);
  const background = (name) => link(page, name).evaluate((element) => getComputedStyle(element).backgroundColor);
  for (const theme of ['Light mode', 'Dark mode']) {
    await page.mouse.move(700, 400);
    const [plain, current] = [await background('Shifts'), await background('Dashboard')];
    await link(page, 'Shifts').hover();
    expect([plain, current]).not.toContain(await background('Shifts'));
    await link(page, 'Dashboard').hover();
    expect(await background('Dashboard')).toBe(current);
    await sidebar(page).getByRole('button', { name: `Switch to ${theme.toLowerCase()}` }).click();
  }
});

test('on a narrow window the sidebar opens as a panel and closes every way it should', async ({ page, backend }) => {
  await signInAdmin(page, backend);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(sidebar(page)).toBeHidden();
  expect(await openMenu(page).boundingBox()).toMatchObject({ width: 44, height: 44 });

  await openMenu(page).press('Enter');
  await expect(closeMenu(page)).toBeFocused();
  await expect(sidebar(page)).toBeInViewport({ ratio: 1 });
  for (const name of labels) await expect(link(page, name)).toBeVisible();
  // The page behind the panel can't be reached, and doesn't scroll.
  await expect(page.locator('[inert] main')).toHaveCount(1);
  await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');

  for (const theme of ['Light mode', 'Dark mode']) {
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))));
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await sidebar(page).getByRole('button', { name: `Switch to ${theme.toLowerCase()}` }).click();
  }

  await page.keyboard.press('Escape');
  await expect(sidebar(page)).toBeHidden();
  await expect(openMenu(page)).toBeFocused();
  await expect(page.locator('[inert]')).toHaveCount(0);

  await openMenu(page).click();
  await closeMenu(page).click();
  await expect(sidebar(page)).toBeHidden();

  await openMenu(page).click();
  await page.mouse.click(10, 400);
  await expect(sidebar(page)).toBeHidden();

  await openMenu(page).click();
  await link(page, 'Users').click();
  await expect(page).toHaveURL(/#\/admin\/volunteers$/);
  await expect(sidebar(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Users', level: 1 })).toBeVisible();
});

test('widening the window while the panel is open leaves the page usable', async ({ page, backend }) => {
  await signInAdmin(page, backend);
  await page.setViewportSize({ width: 1140, height: 800 });
  await openMenu(page).click();
  await expect(page.locator('[inert] main')).toHaveCount(1);
  await page.setViewportSize({ width: 1141, height: 800 });
  await expect(sidebar(page)).toBeVisible();
  await expect(page.locator('[inert]')).toHaveCount(0);
  await page.setViewportSize({ width: 1140, height: 800 });
  await expect(sidebar(page)).toBeHidden();
});

test('signing out from the panel returns to sign-in with the usual bar', async ({ page, backend }) => {
  backend.reply('POST', '/auth/v1/logout', {});
  await signInAdmin(page, backend);
  await page.setViewportSize({ width: 390, height: 844 });
  await openMenu(page).click();
  await sidebar(page).getByRole('button', { name: 'Sign Out' }).click();
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  await expect(openMenu(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Toggle menu' })).toBeVisible();
});

test('admin pages fit beside the sidebar and on a phone', async ({ page, backend }) => {
  await signInAdmin(page, backend);
  backend.reply('GET', '/rest/v1/profiles', [{ ...profile, role: 'admin' }]);
  for (const [path, heading] of [
    ['/admin', 'Dashboard'], ['/admin/roles', 'Shifts'], ['/admin/volunteers', 'Users'], ['/admin/events', 'Events'],
    ['/admin/communications', 'Communications'], ['/leader', 'Shifts I lead'], ['/volunteer', 'Volunteer shifts'], ['/my-signups', /./],
  ]) {
    await page.setViewportSize({ width: 1141, height: 800 });
    await page.goto(`/#${path}`);
    await expect(page.getByRole('main').getByRole('heading', { level: 1, name: heading })).toBeVisible();
    for (const width of [1141, 1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await overflow(page), `${path} at ${width}px`).toBe(0);
    }
  }
});
