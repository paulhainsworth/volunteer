import { test, expect } from '../helpers/browser.js';

const endpoint = '/functions/v1/send-magic-link';

test('validates email and prevents a second submission while sending', async ({ page, backend }) => {
  let finish;
  const response = new Promise((resolve) => { finish = resolve; });
  backend.handle('POST', endpoint, () => response);

  await page.goto('/#/auth/login');
  const email = page.getByRole('textbox', { name: 'Email' });
  const button = page.getByRole('button', { name: 'Send sign-in link' });
  await email.fill('invalid-email');
  await button.click();
  await expect(email).toBeFocused();
  expect(backend.calls('POST', endpoint)).toBe(0);

  await email.fill('volunteer@example.invalid');
  await button.click();
  await expect(page.getByRole('button', { name: 'Sending link...' })).toBeDisabled();
  finish({ body: { success: true } });
  await expect(page.getByText('Check your email')).toBeVisible();
  expect(backend.calls('POST', endpoint)).toBe(1);
});

test('shows a delivery failure and lets the volunteer retry', async ({ page, backend }) => {
  backend.reply('POST', endpoint, { error: 'Fixture mail unavailable' }, 503);
  await page.goto('/#/auth/login');
  await page.getByRole('textbox', { name: 'Email' }).fill('volunteer@example.invalid');
  const send = page.getByRole('button', { name: 'Send sign-in link' });
  await send.click();
  await expect(page.getByText('Fixture mail unavailable')).toBeVisible();

  backend.reply('POST', endpoint, { success: true });
  await send.click();
  await expect(page.getByText('Check your email')).toBeVisible();
  expect(backend.calls('POST', endpoint)).toBe(2);
});

test('after sending a link, a free-mail address gets a button to open its inbox', async ({ page, backend }) => {
  backend.reply('POST', endpoint, { success: true });
  await page.goto('/#/auth/login');
  await page.getByRole('textbox', { name: 'Email' }).fill('volunteer.fixture@gmail.com');
  await page.getByRole('button', { name: 'Send sign-in link' }).click();
  const open = page.getByRole('link', { name: /Open Gmail/ });
  await expect(open).toHaveAttribute('href', 'https://mail.google.com/mail/u/0/#inbox');
  await expect(open).toHaveAttribute('target', '_blank');
  // "try again." stays on one line with its period.
  const retry = page.getByRole('button', { name: 'try again' });
  const tail = await retry.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element.parentElement);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  expect(tail).toBe(1);

  await retry.click();
  await page.getByRole('textbox', { name: 'Email' }).fill('volunteer@berkeleybikeclub.org');
  await page.getByRole('button', { name: 'Send sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Open / })).toHaveCount(0);
});

test('on a phone the sign-in form sits near the top of the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/auth/login');
  const email = page.getByLabel('Email');
  await expect(email).toBeVisible();
  // Above the middle of the screen, so the keyboard does not cover it.
  expect((await email.boundingBox()).y).toBeLessThan(844 / 2 - 100);
});
