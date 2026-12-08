import { expect, fixtureSession, ownProfile, profile, role, test, user, waiver } from '../helpers/browser.js';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('a phone volunteer joins a shift, reloads the roster, and releases the seat @rehearsal', async ({ page, backend }, testInfo) => {
  const roles = '/rest/v1/volunteer_roles';
  const signupPath = '/rest/v1/signups';
  const mail = '/functions/v1/send-email';
  const assignments = [];
  let emergencyContact = null;
  let currentWaiver = false;
  const notifications = [];
  const evidence = (step) => page.screenshot({ path: testInfo.outputPath(`${step}.png`) });

  backend.handle('GET', roles, (_, url) => ({ body: url.searchParams.has('id') ? role : [role] }));
  backend.handle('POST', '/rest/v1/rpc/get_confirmed_signup_counts', () => ({
    body: [{ role_id: role.id, cnt: assignments.length }],
  }));
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/waiver_settings', waiver);
  backend.reply('GET', '/auth/v1/user', user);
  backend.reply('GET', '/rest/v1/shift_handoffs', []);
  backend.reply('POST', '/rest/v1/rpc/get_my_team_volunteer_count', []);
  backend.handle('GET', signupPath, () => ({ body: assignments }));
  backend.handle('POST', ownProfile, () => ({
    body: { ...profile, emergency_contact_name: emergencyContact },
  }));
  backend.handle('PATCH', '/rest/v1/profiles', (request) => {
    emergencyContact = request.postDataJSON().emergency_contact_name;
    return { body: null };
  });
  backend.handle('POST', '/rest/v1/rpc/volunteer_waiver_is_current', () => ({ body: currentWaiver }));
  backend.handle('POST', '/rest/v1/rpc/sign_volunteer_waiver', (request) => {
    expect(request.postDataJSON()).toEqual({
      p_consent: { version: 1, is_minor: false, signature_name: 'Test Volunteer' },
    });
    currentWaiver = true;
    return { body: 'fixture-signed-waiver' };
  });
  backend.reply('POST', '/functions/v1/send-magic-link', { success: true });
  backend.handle('POST', '/rest/v1/rpc/confirm_volunteer_signup', (request) => {
    expect(request.postDataJSON()).toMatchObject({
      p_role_id: role.id,
      p_consent: null,
    });
    expect(currentWaiver).toBe(true);
    const signup = { id: 'fixture-assignment', role_id: role.id, status: 'confirmed', role };
    assignments.push(signup);
    return { body: { signup, created: true } };
  });
  backend.handle('PATCH', signupPath, () => {
    assignments.length = 0;
    return { body: null };
  });
  backend.handle('POST', mail, (request) => {
    notifications.push(request.postDataJSON().notification.kind);
    return { body: { success: true } };
  });

  await test.step('1. Open the volunteer list', async () => {
    await page.goto('/#/volunteer');
    await page.getByRole('button', { name: /General Opportunities/ }).click();
    await expect(page.getByText(role.name, { exact: true })).toBeVisible();
    await evidence('1-shift-list');
  });

  await test.step('2. Request a magic link', async () => {
    await page.goto('/#/auth/login');
    await page.getByRole('textbox', { name: 'Email' }).fill(user.email);
    await page.getByRole('button', { name: 'Send sign-in link' }).click();
    await expect(page.getByText('Check your email')).toBeVisible();
    expect(backend.calls('POST', '/functions/v1/send-magic-link')).toBe(1);
    await evidence('2-sign-in-request');
  });

  await test.step('3. Complete emergency-contact and waiver steps when prompted', async () => {
    // Exercise the real callback route with a synthetic session in place of provider delivery.
    const session = fixtureSession();
    const callback = new URLSearchParams({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: '3600',
      token_type: 'bearer',
      type: 'magiclink',
    });
    await page.goto('about:blank');
    await page.goto(`/#${callback}`);
    await expect(page).toHaveURL(/#\/onboarding$/);
    await page.getByLabel('Emergency Contact Name').fill('Fixture Contact');
    await page.getByLabel('Emergency Contact Phone').fill('5550100');
    await page.getByLabel('Relationship').selectOption('Friend');
    await page.getByRole('button', { name: 'Complete Setup & Get Started' }).click();
    await expect(page.getByRole('heading', { name: 'Liability Waiver' })).toBeVisible();
    await page.getByRole('radio', { name: 'I am 18 or older today' }).check();
    await page.getByLabel('Digital signature (full name)').fill('Test Volunteer');
    await page.getByRole('checkbox', { name: /I have read and agree/ }).check();
    await evidence('3-waiver');
    await page.getByRole('button', { name: 'Sign waiver' }).click();
    await expect(page).toHaveURL(/#\/volunteer$/);
  });

  await test.step('4. Sign up', async () => {
    await page.goto(`/#/signup/${role.id}`);
    await page.getByRole('button', { name: 'Confirm Signup' }).click();
    await expect(page.getByText("You're all set!")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add to Calendar' })).toBeVisible();
    await expect.poll(() => notifications).toContain('confirmation');
    await evidence('4-confirmed');
  });

  await test.step('5. Reload My Signups', async () => {
    await page.getByRole('link', { name: 'View My Signups' }).click();
    await expect(page).toHaveURL(/#\/my-signups$/);
    await page.reload();
    await expect(page.getByRole('heading', { name: role.name, exact: true })).toBeVisible();
    await evidence('5-saved-assignment');
  });

  await test.step('6. Cancel a test assignment and check both roster and capacity', async () => {
    await page.getByRole('button', { name: 'Cancel Signup', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, Cancel Signup' }).click();
    await expect(page.getByRole('heading', { name: role.name, exact: true })).toHaveCount(0);
    await expect.poll(() => notifications).toContain('cancellation');
    await page.goto('/#/volunteer');
    await page.getByRole('button', { name: /General Opportunities/ }).click();
    await expect(page.getByText('3 of 3 spots open')).toBeVisible();
    await evidence('6-capacity-restored');
  });
});
