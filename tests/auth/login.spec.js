import { test, expect, ownProfile, profile, role, signInFixture, signInLanding } from '../helpers/browser.js';

const endpoint = '/functions/v1/send-magic-link';
const sharePurpose = 'Sign in to manage your shifts and choose whether to show your name.';

// Requests a link and returns the address the email would send the volunteer back to.
async function requestLink(page, backend, path) {
  let sent;
  backend.handle('POST', endpoint, (request) => {
    sent = request.postDataJSON();
    return { body: { success: true } };
  });
  await page.goto(path);
  await page.getByRole('textbox', { name: 'Email' }).fill('volunteer@example.invalid');
  await page.getByRole('button', { name: 'Send sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();
  // Opening the emailed link loads the app again. A hash change on the same page would not.
  await page.goto('about:blank');
  return new URL(sent.redirectTo);
}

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

test('sign-in explains why only for a known intent, and a shift to return to comes first', async ({ page }) => {
  const generic = page.getByText("Enter your email and we'll send you a verification link.", { exact: false });
  await page.goto('/#/auth/login?intent=share-shift-name');
  await expect(page.getByText(sharePurpose)).toBeVisible();
  await expect(generic).toHaveCount(0);

  for (const intent of ['https://example.invalid/', '/admin', 'constructor', '']) {
    await page.goto(`/#/auth/login?intent=${encodeURIComponent(intent)}`);
    await expect(generic).toBeVisible();
    await expect(page.getByText(sharePurpose)).toHaveCount(0);
  }

  await page.goto(`/#/auth/login?signup_role=${role.id}&intent=share-shift-name`);
  await expect(page.getByText('takes you back to your shift', { exact: false })).toBeVisible();
  await expect(page.getByText(sharePurpose)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back to shift signup' })).toHaveAttribute('href', `#/signup/${role.id}`);
});

test('a leader who came to share their name lands on My shifts once', async ({ page, backend }) => {
  const destination = await requestLink(page, backend, '/#/auth/login?intent=share-shift-name');
  expect(destination.pathname + destination.search + destination.hash).toBe('/');
  await signInFixture(page, backend, 'volunteer_leader');
  await expect(page).toHaveURL(/#\/my-signups$/);
  await expect(page.getByRole('heading', { name: 'My Omnium shifts' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pendingSignInIntent'))).toBeNull();
});

test('an unknown intent leaves the usual landing page and email link unchanged', async ({ page, backend }) => {
  const destination = await requestLink(page, backend, `/#/auth/login?intent=${encodeURIComponent('/admin')}`);
  expect(destination.pathname + destination.search + destination.hash).toBe('/');
  await signInFixture(page, backend, 'volunteer_leader');
  await expect(page).toHaveURL(signInLanding.volunteer_leader);
});

test('sharing a name returns to My shifts after the emergency contact is saved', async ({ page, backend }) => {
  await requestLink(page, backend, '/#/auth/login?intent=share-shift-name');
  await signInFixture(page, backend, 'volunteer', { profileFields: { emergency_contact_name: null } });
  await expect(page).toHaveURL(/#\/onboarding$/);
  backend.handle('PATCH', '/rest/v1/profiles', () => {
    backend.reply('POST', ownProfile, profile);
    return { body: {} };
  });
  await page.getByLabel(/Emergency Contact Name/).fill('Test Contact');
  await page.getByLabel(/Emergency Contact Phone/).fill('5550100');
  await page.getByRole('button', { name: 'Complete Setup & Get Started' }).click();
  await expect(page).toHaveURL(/#\/my-signups$/);
});

test('on a phone the sign-in form sits near the top of the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/auth/login');
  const email = page.getByLabel('Email');
  await expect(email).toBeVisible();
  // Above the middle of the screen, so the keyboard does not cover it.
  expect((await email.boundingBox()).y).toBeLessThan(844 / 2 - 100);
});
