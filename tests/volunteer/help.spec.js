// @covers src/routes/Help.svelte
// @covers src/lib/stores/clubAccess.js
// @covers src/lib/components/Layout.svelte
import { test, expect, omniumEventId, signInFixture } from '../helpers/browser.js';

const heading = (page, name) => page.getByRole('main').getByRole('heading', { name });

test('a signed-in volunteer opens Help from the menu and reads the guide and a question', async ({ page, backend }) => {
  await signInFixture(page, backend);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page).toHaveURL(/#\/help$/);
  await expect(page).toHaveTitle('Help · Berkeley Omnium Volunteer Hub');
  await expect(heading(page, 'Sign up and get ready for your shift')).toBeVisible();

  const answer = page.getByText('expires after 60 minutes');
  await expect(answer).toBeHidden();
  await page.getByText('Why is there no password?').press('Enter');
  await expect(answer).toBeVisible();

  for (const hidden of [/^If you lead/, /^If you run a club event/, /administrator/]) {
    await expect(heading(page, hidden)).toHaveCount(0);
  }
});

test('leaders, club event owners and administrators each see their own section', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer_leader');
  backend.reply('GET', '/rest/v1/event_owners', [{ event_id: omniumEventId }]);
  await page.goto('/#/help');
  await page.reload();
  await expect(heading(page, 'If you lead shifts, manage them under Shifts I lead')).toBeVisible();
  await expect(heading(page, /^If you run a club event/)).toBeVisible();
  await expect(heading(page, /administrator/)).toHaveCount(0);
});

test('an administrator opens Help from the footer, sees the admin section, and the page fits a phone', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Help', exact: true }).click();
  await expect(heading(page, /administrator/)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('Help on a club event’s own site uses its menu names and leaves out Berkeley Omnium’s pages', async ({ page, backend }) => {
  const club = { id: '00000000-0000-4000-8000-0000000000c6', name: 'Club Crit 2027', status: 'live' };
  backend.reply('GET', '/rest/v1/events', [club]);
  await page.addInitScript(() => localStorage.setItem('volunteer:site-host', 'volunteer.club.example'));
  await signInFixture(page, backend, 'volunteer', { eventId: club.id });
  await page.goto('/#/help');
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'My shifts' }).first()).toBeVisible();
  await expect(main.getByText('reply to any email you got about Club Crit 2027')).toBeVisible();
  await expect(main.getByRole('link', { name: 'Find a shift' })).toHaveCount(0);
  await expect(main.getByText(/Omnium|job guides/)).toHaveCount(0);
});

test('Help sends a signed-out visitor to sign in and is not in their menu', async ({ page }) => {
  await page.goto('/#/help');
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expect(page.getByRole('link', { name: 'Help', exact: true })).toHaveCount(0);
});
