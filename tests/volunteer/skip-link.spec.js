import { expect, test } from '../helpers/browser.js';

test('skip link keeps the current page', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  await page.goto('/#/volunteer');
  const heading = page.getByRole('heading', { name: 'Volunteer shifts', level: 1 });
  await expect(heading).toBeVisible();
  await page.locator('a.skip-link').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  await expect(page).toHaveURL(/#\/volunteer$/);
  await expect(heading).toBeVisible();
});
