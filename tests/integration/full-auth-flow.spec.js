import { test, expect, ownProfile, profile, role as shift, signInFixture, signInLanding, user } from '../helpers/browser.js';

for (const [role, nav] of [['volunteer', 'Find a shift'], ['volunteer_leader', 'Shifts I lead'], ['admin', 'Dashboard']]) {
  test(`magic link signs in the ${role} session and sign-out clears it`, async ({ page, backend }) => {
    backend.reply('POST', '/auth/v1/logout', {});
    await signInFixture(page, backend, role);
    await expect(page).toHaveURL(signInLanding[role]);
    const navigation = page.getByRole('navigation');
    await expect(navigation.getByRole('link', { name: nav, exact: true })).toBeVisible();
    await navigation.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page).toHaveURL(/#\/auth\/login$/);
    await expect(navigation.getByRole('link', { name: 'Sign In' })).toBeVisible();
    await page.reload();
    await expect(navigation.getByRole('link', { name: 'Sign In' })).toBeVisible();
  });
}

test('reload keeps a signed-in volunteer on My shifts', async ({ page, backend }) => {
  await signInFixture(page, backend);
  await expect(page).toHaveURL(/#\/my-signups$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'My Omnium shifts' })).toBeVisible();
  await expect(page).toHaveURL(/#\/my-signups$/);
});

test('a signed-out visit to My shifts redirects to sign-in', async ({ page, backend }) => {
  await page.goto('/#/my-signups');
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  expect(backend.calls('GET', '/rest/v1/signups')).toBe(0);
});

test('first login without an emergency contact opens the shift list, and the signup form asks for one', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', { profileFields: { emergency_contact_name: null } });
  await expect(page).toHaveURL(/#\/volunteer$/);
  await expect(page.getByRole('heading', { name: 'Volunteer shifts' })).toBeVisible();

  const confirmation = '/rest/v1/rpc/confirm_volunteer_signup';
  backend.reply('GET', '/rest/v1/volunteer_roles', shift);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: shift.id, cnt: 0 }]);
  backend.reply('POST', '/functions/v1/send-email', { success: true });
  backend.reply('POST', confirmation, { signup: { id: 'fixture-assignment' }, created: true });
  backend.handle('PATCH', '/rest/v1/profiles', (request) => {
    expect(request.postDataJSON()).toEqual({
      emergency_contact_name: 'Test Contact',
      emergency_contact_phone: '5550100',
      emergency_contact_relationship: 'Friend',
    });
    backend.reply('POST', ownProfile, profile);
    return { body: {} };
  });
  await page.goto(`/#/signup/${shift.id}`);
  await page.getByRole('button', { name: 'Confirm Signup' }).click();
  // The required fields stop the submit and focus the first empty one.
  await expect(page.getByLabel(/Emergency Contact Name/)).toBeFocused();
  expect(backend.calls('PATCH', '/rest/v1/profiles')).toBe(0);
  expect(backend.calls('POST', confirmation)).toBe(0);

  await page.getByLabel(/Emergency Contact Name/).fill('Test Contact');
  await page.getByLabel(/Emergency Contact Phone/).fill('5550100');
  await page.getByLabel(/Relationship/).selectOption('Friend');
  await page.getByRole('button', { name: 'Confirm Signup' }).click();
  await expect(page.getByText("You're all set!")).toBeVisible();
  expect(backend.calls('PATCH', '/rest/v1/profiles')).toBe(1);
  expect(backend.calls('POST', confirmation)).toBe(1);
});

test('a saved contact without a phone is asked for again on the signup form', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', { profileFields: { emergency_contact_phone: ' ' } });
  backend.reply('GET', '/rest/v1/volunteer_roles', shift);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: shift.id, cnt: 0 }]);
  await page.goto(`/#/signup/${shift.id}`);
  // The server refuses a signup without both a name and a phone, so the form asks first.
  await expect(page.getByLabel(/Emergency Contact Phone/)).toBeVisible();
});

test('a contact that does not save stops the signup before a seat is confirmed', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', { profileFields: { emergency_contact_name: null } });
  await expect(page).toHaveURL(/#\/volunteer$/);
  const confirmation = '/rest/v1/rpc/confirm_volunteer_signup';
  backend.reply('GET', '/rest/v1/volunteer_roles', shift);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: shift.id, cnt: 0 }]);
  backend.reply('POST', confirmation, { signup: { id: 'fixture-assignment' }, created: true });
  // No row updated, as when the profile row is hidden or missing: PostgREST answers .single() with 406.
  backend.reply('PATCH', '/rest/v1/profiles', { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, 406);
  await page.goto(`/#/signup/${shift.id}`);
  await page.getByLabel(/Emergency Contact Name/).fill('Test Contact');
  await page.getByLabel(/Emergency Contact Phone/).fill('5550100');
  await page.getByRole('button', { name: 'Confirm Signup' }).click();
  await expect(page.getByText('Your emergency contact could not be saved. Try again.')).toBeVisible();
  expect(backend.calls('POST', confirmation)).toBe(0);
});

test('My shifts asks for an emergency contact on the welcome page first', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/website_messages', {
    event_year: 2027,
    onboarding_title: 'Welcome, {year} volunteers!',
    onboarding_message: 'Thank you for joining in {year}.',
  });
  await signInFixture(page, backend, 'volunteer', { profileFields: { emergency_contact_name: null } });
  await expect(page).toHaveURL(/#\/volunteer$/);
  await page.goto('/#/my-signups');
  await expect(page).toHaveURL(/#\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Welcome, 2027 volunteers!' })).toBeVisible();
  await expect(page.getByText('Thank you for joining in 2027.')).toBeVisible();
  backend.handle('PATCH', '/rest/v1/profiles', (request) => {
    // The relationship is optional, the same as on the signup form.
    expect(request.postDataJSON()).toMatchObject({ emergency_contact_relationship: null });
    backend.reply('POST', ownProfile, profile);
    return { body: {} };
  });
  await page.getByLabel(/Emergency Contact Name/).fill('Test Contact');
  await page.getByLabel(/Emergency Contact Phone/).fill('5550100');
  const submit = page.getByRole('button', { name: 'Complete Setup & Get Started' });
  await submit.click();
  await expect(page).toHaveURL(/#\/volunteer$/);
  expect(backend.calls('PATCH', '/rest/v1/profiles')).toBe(1);
});

for (const role of ['volunteer', 'volunteer_leader']) {
  test(`the ${role} cannot open the organizer roles screen`, async ({ page, backend }) => {
    await signInFixture(page, backend, role);
    await expect(page).toHaveURL(signInLanding[role]);
    backend.reply('GET', '/rest/v1/volunteer_roles', []);
    // The menu may check whether they lead a club team; nothing else reads the team list.
    const teamReads = [];
    backend.handle('GET', '/rest/v1/volunteer_leader_domains', (_request, url) => {
      teamReads.push(url.searchParams.get('leader_id'));
      return { body: [] };
    });
    await page.goto('/#/admin/roles');
    await expect(page).toHaveURL(/#\/volunteer$/);
    await expect(page.getByRole('heading', { name: 'Volunteer shifts' })).toBeVisible();
    await page.goto('/#/admin/communications/website-messages');
    await expect(page).toHaveURL(/#\/volunteer$/);
    await expect(page.getByRole('heading', { name: 'Website Messages' })).toHaveCount(0);
    await page.goto('/#/admin/volunteers/season');
    await expect(page).toHaveURL(/#\/volunteer$/);
    await expect(page.getByRole('heading', { name: 'Season rollover' })).toHaveCount(0);
    if (role === 'volunteer') expect(teamReads.filter((leader) => leader !== `eq.${user.id}`)).toEqual([]);
  });
}
