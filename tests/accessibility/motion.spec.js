import { expect, test } from '../helpers/browser.js';

// Press feedback, hover on touch screens, and reduced motion, checked on the sign-in button.
const pressedTransform = async (page) => {
  const button = page.getByRole('button', { name: 'Send sign-in link' });
  await button.hover();
  await page.mouse.down();
  const transform = await button.evaluate((el) => getComputedStyle(el).transform);
  await page.mouse.up();
  return transform;
};

test('a pressed button scales down slightly', async ({ page }) => {
  await page.goto('/#/auth/login');
  expect(await pressedTransform(page)).toMatch(/^matrix\(0\.97, 0, 0, 0\.97/);
});

test('reduced motion keeps a pressed button still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/auth/login');
  expect(await pressedTransform(page)).toBe('none');
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('hover colors do not stick after a tap', async ({ page }) => {
    await page.goto('/#/auth/login');
    const button = page.getByRole('button', { name: 'Send sign-in link' });
    const resting = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)).toBe(false);
    await button.hover();
    await expect.poll(() => button.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(resting);
  });
});
