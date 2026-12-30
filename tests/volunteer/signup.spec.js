import { readFile } from 'node:fs/promises';
import { test, expect, ownProfile, fixtureSession, profile, role, signInFixture, user, waiver } from '../helpers/browser.js';

const confirmation = '/rest/v1/rpc/confirm_volunteer_signup';

async function openSignup(page, backend, authResponse = user) {
  backend.reply('GET', '/rest/v1/volunteer_roles', role);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 1 }]);
  backend.reply('GET', '/rest/v1/waiver_settings', waiver);
  backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'fixture-team', name: 'Fixture Club' }]);
  backend.handle('POST', '/auth/v1/signup', (_request, url) => {
    const destination = new URL(url.searchParams.get('redirect_to'));
    expect(destination.searchParams.get('signup_role')).toBe(role.id);
    return { body: authResponse };
  });
  await page.goto(`/#/signup/${role.id}`);
  await page.getByLabel('First Name').fill('Test');
  await page.getByLabel('Last Name').fill('Volunteer');
  await page.getByLabel(/Email Address/).fill(user.email);
  await page.getByLabel(/Emergency Contact Name/).fill('Fixture Contact');
  await page.getByLabel(/Emergency Contact Phone/).fill('5550100');
  await page.locator('#guest-affiliation').selectOption('fixture-team');
}

test('requests identity verification before collecting consent or assigning a seat', async ({ page, backend }) => {
  await openSignup(page, backend);
  const submit = page.getByRole('button', { name: 'Email me the link' });
  await expect(page.getByRole('heading', { name: 'Liability Waiver' })).toHaveCount(0);
  const steps = page.getByRole('list', { name: 'Steps to sign up' });
  await expect(steps.getByRole('listitem')).toHaveText([/Have your email and an emergency contact’s name and phone ready/, /Open the link we email you/, /Sign the waiver to get your spot/]);
  await expect(steps.locator('[aria-current="step"]')).toContainText('Have your email and an emergency contact’s name and phone ready');
  await submit.click();
  await expect(steps.locator('[aria-current="step"]')).toContainText('Open the link we email you');
  await expect(page.getByRole('heading', { name: 'Check your email to finish signing up' })).toBeVisible();
  await expect(page.getByText('A spot has not been reserved.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to Calendar' })).toHaveCount(0);
  expect(backend.calls('POST', confirmation)).toBe(0);
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(0);
});

test('a failed confirmation keeps the role form available and sends no email', async ({ page, backend }) => {
  await signInFixture(page, backend);
  await expect(page).toHaveURL(/#\/my-signups$/);
  backend.reply('GET', '/rest/v1/volunteer_roles', role);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 0 }]);
  backend.reply('POST', confirmation, { message: 'This role is already full' }, 409);
  await page.goto(`/#/signup/${role.id}`);
  await page.getByRole('button', { name: 'Confirm Signup' }).click();
  await expect(page.getByText('This shift is already full', { exact: true })).toBeVisible();
  await expect(page.getByText("You're all set!")).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Steps to sign up' })).toHaveCount(0);
  expect(backend.calls('POST', confirmation)).toBe(1);
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(0);
});

test('a returning volunteer sees the existing signup instead of a second checkout form', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role }],
  });
  await expect(page.getByRole('heading', { name: role.name, exact: true })).toBeVisible();
  backend.reply('GET', '/rest/v1/volunteer_roles', role);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 1 }]);
  await page.goto(`/#/signup/${role.id}`);
  await expect(page.getByText("You're signed up!")).toBeVisible();
  // Reminder emails link here. A full shift must not send its own volunteers to another one.
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: role.positions_total }]);
  await page.reload();
  await expect(page.getByText("You're signed up!")).toBeVisible();
  await expect(page.getByText(`0 of ${role.positions_total} open`)).toBeVisible();
  await expect(page.getByText('This shift is full.', { exact: false })).toHaveCount(0);
  expect(backend.calls('POST', confirmation)).toBe(0);
});

test('completed signups remain readable in both themes at phone width', async ({ page, backend }) => {
  const pastRole = { ...role, event_date: '2026-04-19', end_time: '11:00:00', name: 'Demo · BSC Course Marshal' };
  await page.clock.setFixedTime(new Date('2026-11-18T20:00:00Z'));
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-completed-signup', role_id: role.id, status: 'confirmed', role: pastRole }],
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Past (1)' })).toBeVisible();
  const history = page.getByRole('region', { name: 'Past (1)' });
  const time = history.getByText('8:00 AM – 11:00 AM', { exact: true });
  const duration = history.getByText('(3 hours)', { exact: true });

  for (const mode of ['dark', 'light']) {
    await expect(page.locator('html')).toHaveCSS('color-scheme', mode);
    await expect(history.getByRole('heading', { name: pastRole.name })).toBeVisible();
    await expect(history.getByText('Sunday, April 19, 2026', { exact: true })).toBeVisible();
    await expect(time).toBeVisible();
    await expect(duration).toBeVisible();
    const timeBox = await time.boundingBox();
    const durationBox = await duration.boundingBox();
    expect(durationBox.x - (timeBox.x + timeBox.width)).toBeGreaterThan(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    if (mode === 'dark') {
      const menu = page.getByRole('button', { name: 'Toggle menu' });
      await menu.click();
      await page.getByRole('button', { name: 'Switch to light mode' }).click();
      await menu.press('Escape');
    }
  }
});

test('volunteer cancellation removes the assignment from My shifts', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role }],
  });
  backend.reply('PATCH', '/rest/v1/signups', {});
  backend.handle('POST', '/functions/v1/send-email', (request) => {
    expect(request.postDataJSON()).toEqual({
      notification: { kind: 'cancellation', reference: 'fixture-signup' },
    });
    return { body: { success: true } };
  });
  await expect(page.getByText(role.name, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel Signup', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, Cancel Signup' }).click();
  await expect(page.getByText(role.name, { exact: true })).toHaveCount(0);
  expect(backend.calls('PATCH', '/rest/v1/signups')).toBe(1);
});

test('signed-in volunteers can confirm one assignment and see it in My shifts', async ({ page, backend }) => {
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'light');
    Object.defineProperty(navigator, 'share', {
      value: async (invitation) => { window.testInvitation = invitation; },
    });
  });
  await signInFixture(page, backend);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page).toHaveURL(/#\/my-signups$/);
  const assignments = [];
  backend.reply('GET', '/rest/v1/volunteer_roles', role);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 0 }]);
  backend.handle('GET', '/rest/v1/signups', () => ({ body: assignments }));
  backend.reply('POST', '/functions/v1/send-email', { success: true });
  backend.handle('POST', '/rest/v1/rpc/get_my_shift_name_sharing', () => ({
    body: assignments.map(({ id }) => ({ signup_id: id, display_name: 'Test V.', shared: false })),
  }));
  backend.handle('POST', confirmation, (request) => {
    const row = request.postDataJSON();
    expect(row).toEqual({ p_role_id: role.id, p_phone: '', p_consent: null });
    const saved = { id: 'fixture-assignment', volunteer_id: user.id, role_id: role.id, status: 'confirmed', role };
    assignments.push(saved);
    return { body: { signup: saved, created: true } };
  });
  await page.goto(`/#/signup/${role.id}`);
  const confirm = page.getByRole('button', { name: 'Confirm Signup' });
  const otherShifts = page.getByRole('region', { name: 'Other open shifts' });
  expect((await confirm.boundingBox()).y).toBeLessThan((await otherShifts.boundingBox()).y);
  await confirm.click();
  await expect(page.getByText("You're all set!")).toBeVisible();
  // The confirmation stays up with next steps instead of jumping away.
  await expect(page).toHaveURL(new RegExp(`#/signup/${role.id}$`));
  await expect(page.getByRole('button', { name: 'Invite a friend' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show my name' })).toBeVisible();
  expect(backend.calls('POST', '/rest/v1/rpc/set_my_shift_name_sharing')).toBe(0);
  await page.getByRole('button', { name: 'Invite a friend' }).click();
  expect(await page.evaluate(() => window.testInvitation)).toMatchObject({
    url: new URL(`/#/signup/${role.id}`, page.url()).href,
    text: expect.stringContaining('8:00 AM – 10:00 AM'),
  });
  await expect(page.getByRole('heading', { name: 'Shifts that still need people' })).toBeVisible();
  const confirmationDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add to Calendar' }).click();
  const confirmedCalendar = await readFile(await (await confirmationDownload).path(), 'utf8');
  expect(confirmedCalendar).toContain('UID:fixture-assignment@volunteer-manager');
  expect(confirmedCalendar).toContain('DTSTART;TZID=America/Los_Angeles:20990418T080000');
  await page.getByRole('link', { name: 'See my shifts' }).click();
  await expect(page).toHaveURL(/#\/my-signups$/);
  await expect(page.getByRole('heading', { name: role.name, exact: true })).toBeVisible();
  const savedDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add to Calendar' }).click();
  const savedCalendar = await readFile(await (await savedDownload).path(), 'utf8');
  expect(savedCalendar).toContain('UID:fixture-assignment@volunteer-manager');
  expect(backend.calls('POST', confirmation)).toBe(1);

  await page.goto(`/#/signup/${role.id}`);
  await expect(page.getByRole('heading', { name: "You're signed up!" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show my name' })).toBeVisible();
});

test('a road race signup suggests a shift at the criterium and opens the list on that race', async ({ page, backend }) => {
  const roadRaceShift = { ...role, name: 'BHRR Course Marshal' };
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role: roadRaceShift }],
  });
  await expect(page).toHaveURL(/#\/my-signups$/);
  backend.reply('GET', '/rest/v1/volunteer_roles', roadRaceShift);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 1 }]);
  await page.goto(`/#/signup/${role.id}`);
  await expect(page.getByText("You're signed up!")).toBeVisible();
  const otherRace = page.getByRole('link', { name: /Help at the Berkeley Streets Criterium too/ });
  await expect(otherRace).toHaveAttribute('href', '#/volunteer?race=bsc');
  await otherRace.click();
  await expect(page.getByRole('button', { name: /BSC/ })).toHaveAttribute('aria-pressed', 'true');
});

test('shifts the volunteer already holds stay out of the open shift list', async ({ page, backend }) => {
  const held = { ...role, id: '00000000-0000-4000-8000-000000000041', name: 'Held shift' };
  const open = { ...role, id: '00000000-0000-4000-8000-000000000042', name: 'Open shift' };
  await signInFixture(page, backend, 'volunteer', {
    signups: [
      { id: 'fixture-signup', role_id: role.id, status: 'confirmed', role },
      { id: 'fixture-held', role_id: held.id, status: 'confirmed', role: held },
    ],
  });
  await expect(page).toHaveURL(/#\/my-signups$/);
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => ({
    body: url.searchParams.get('id') ? role : [role, held, open],
  }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto(`/#/signup/${role.id}`);
  const list = page.getByRole('region', { name: 'Shifts that still need people' });
  await expect(list.getByRole('link', { name: /Open shift/ })).toBeVisible();
  await expect(list.getByRole('link', { name: /Held shift/ })).toHaveCount(0);
});

for (const entry of ['dialog', 'page']) {
  async function openGuestForm(page, backend) {
    await page.setViewportSize({ width: 390, height: 844 });
    backend.reply('GET', '/rest/v1/volunteer_roles', entry === 'dialog' ? [role] : role);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'fixture-team', name: 'Fixture Club' }]);
    await page.goto(entry === 'dialog' ? '/#/volunteer' : `/#/signup/${role.id}`);
    if (entry === 'dialog') await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
  }

  test(`returning volunteer sign-in protects an edited signup ${entry}`, async ({ page, backend }) => {
    await openGuestForm(page, backend);
    const signIn = page.getByRole('link', { name: 'Sign in to use your saved details' });
    const prompt = page.getByRole('dialog', { name: 'Discard changes?' });
    const team = page.getByRole('combobox', { name: /Team \/ Club Affiliation/ });
    await team.selectOption('fixture-team');
    await signIn.press('Enter');
    await prompt.getByRole('button', { name: 'Keep editing' }).click();
    await expect(team).toHaveValue('fixture-team');
    await expect(signIn).toBeFocused();

    const email = page.getByLabel(/Email Address/);
    await team.selectOption('');
    await email.fill(user.email);
    await signIn.click();
    await expect(prompt).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(prompt).toBeHidden();
    await expect(email).toHaveValue(user.email);

    await signIn.click();
    await prompt.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await expect(page).toHaveURL(`/#/auth/login?signup_role=${role.id}`);
    await expect(page.getByRole('link', { name: 'Back to shift signup' })).toHaveAttribute('href', `#/signup/${role.id}`);
    expect(backend.calls('POST', '/auth/v1/signup')).toBe(0);
  });

  test(`returning volunteer sign-in is unavailable while the signup ${entry} submits`, async ({ page, backend }) => {
    await openGuestForm(page, backend);
    await page.getByLabel('First Name').fill('Test');
    await page.getByLabel('Last Name').fill('Volunteer');
    await page.getByLabel(/Email Address/).fill(user.email);
    await page.getByLabel(/Emergency Contact Name/).fill('Fixture Contact');
    await page.getByLabel(/Emergency Contact Phone/).fill('5550100');
    await page.getByRole('combobox', { name: /Team \/ Club Affiliation/ }).selectOption('fixture-team');

    let finish;
    const pending = new Promise((resolve) => { finish = resolve; });
    backend.handle('POST', '/auth/v1/signup', () => pending);
    const signIn = page.getByText('Sign in to use your saved details', { exact: true });
    await page.getByRole('button', { name: entry === 'dialog' ? 'Email me my signup link' : 'Email me the link' }).click();
    try {
      await expect(signIn).toHaveAttribute('aria-disabled', 'true');
      await expect(signIn).not.toHaveAttribute('href', /.+/);
    } finally {
      finish({ status: 400, body: { message: 'Fixture failure' } });
    }
    await expect(signIn).toHaveAttribute('href', `#/auth/login?signup_role=${role.id}`);
    await expect(page.getByLabel('First Name')).toHaveValue('Test');
  });
}

test('a returning volunteer can sign in from a shift and reuse their saved profile', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', role);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  let destination;
  backend.handle('POST', '/functions/v1/send-magic-link', (request) => {
    const { to, redirectTo } = request.postDataJSON();
    expect(to).toBe(user.email);
    destination = new URL(redirectTo);
    expect(destination.origin).toBe(new URL(page.url()).origin);
    expect(destination.search).toBe(`?signup_role=${role.id}`);
    return { body: { success: true } };
  });

  await page.goto(`/#/signup/${role.id}`);
  await page.getByRole('link', { name: 'Sign in to use your saved details' }).click();
  await expect(page.getByLabel('First Name')).toHaveCount(0);
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByRole('button', { name: 'Send sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();

  await signInFixture(page, backend, 'volunteer', {
    search: destination.search,
    profileFields: { phone: '5550102' },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page).toHaveURL(new RegExp(`#/signup/${role.id}$`));
  await expect(page.getByLabel('Phone Number (optional)')).toHaveValue('5550102');
  await expect(page.getByRole('button', { name: 'Confirm Signup' })).toBeVisible();
  expect(backend.calls('POST', confirmation)).toBe(0);
  expect(backend.calls('POST', '/auth/v1/signup')).toBe(0);
});

test('a verification callback returns the volunteer to the selected role', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', role);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 0 }]);
  await signInFixture(page, backend, 'volunteer', { search: `?signup_role=${role.id}` });
  await expect(page).toHaveURL(new RegExp(`#/signup/${role.id}$`));
  await expect(page.getByRole('heading', { name: role.name })).toBeVisible();
  expect(backend.calls('POST', confirmation)).toBe(0);
});

test('a guest with an immediate session signs the waiver before confirming the seat', async ({ page, backend }) => {
  backend.reply('POST', ownProfile, { ...profile, phone: '5550102' });
  backend.reply('POST', '/functions/v1/send-welcome-with-magic-link', { success: true });
  backend.reply('POST', '/rest/v1/rpc/volunteer_waiver_is_current', false);
  backend.reply('GET', '/rest/v1/signups', []);
  backend.reply('POST', '/functions/v1/send-email', { success: true });
  backend.handle('POST', confirmation, (request) => {
    expect(request.postDataJSON()).toMatchObject({
      p_role_id: role.id,
      p_phone: '5550102',
      p_consent: { version: 1, signature_name: 'Test Volunteer' },
    });
    return { body: { signup: { id: 'fixture-assignment' }, created: true } };
  });
  await openSignup(page, backend, fixtureSession());
  await page.getByRole('button', { name: 'Email me the link' }).click();
  const confirm = page.getByRole('button', { name: 'Confirm Signup' });
  await confirm.click();
  await expect(page.getByRole('checkbox', { name: /I have read and agree/ })).toBeFocused();
  expect(backend.calls('POST', confirmation)).toBe(0);
  await expect(page.getByLabel('Digital Signature (Full Name)')).toHaveValue('Test Volunteer');
  await page.getByRole('checkbox', { name: /I have read and agree/ }).check();
  await confirm.click();
  await expect(page.getByText("You're all set!")).toBeVisible();
  expect(backend.calls('POST', confirmation)).toBe(1);
});

test('changing shifts clears the waiver agreement and submits the waiver on screen', async ({ page, backend }) => {
  const omniumId = 'b0000000-0000-4000-8000-000000000001';
  const clubId = '00000000-0000-4000-8000-0000000000c6';
  const first = { ...role, event_id: omniumId };
  const second = {
    ...role,
    id: '00000000-0000-4000-8000-000000000021',
    name: 'Feed Zone',
    event_id: clubId,
    start_time: '11:00:00',
    end_time: '13:00:00',
    positions_total: 4,
  };
  await signInFixture(page, backend);
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    const id = url.searchParams.get('id');
    if (id) return { body: id === `eq.${second.id}` ? second : first };
    return { body: [first, second] };
  });
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [
    { role_id: first.id, cnt: 0 },
    { role_id: second.id, cnt: 0 },
  ]);
  backend.reply('POST', '/rest/v1/rpc/volunteer_waiver_is_current', false);
  backend.handle('GET', '/rest/v1/waiver_settings', (_request, url) => {
    if (url.searchParams.get('event_id') === `eq.${clubId}`) {
      return { body: { waiver_text: 'Club Crit waiver for marshals.', version: 4 } };
    }
    expect(url.searchParams.get('id')).toBe('eq.1');
    return { body: { waiver_text: 'Omnium waiver for marshals.', version: 2 } };
  });
  backend.handle('POST', confirmation, (request) => {
    expect(request.postDataJSON()).toEqual({
      p_role_id: second.id,
      p_phone: '',
      p_consent: {
        version: 4,
        signature_name: 'Test Volunteer',
        is_minor: false,
        parent_guardian_name: null,
        parent_guardian_email: null,
        parent_guardian_phone: null,
        parent_signature_name: null,
      },
    });
    return { body: { signup: { id: 'fixture-assignment' }, created: true } };
  });
  backend.reply('POST', '/functions/v1/send-email', { success: true });

  await page.goto(`/#/signup/${first.id}`);
  await expect(page.getByText('Omnium waiver for marshals.')).toBeVisible();
  const signature = page.getByLabel('Digital Signature (Full Name)');
  const agreement = page.getByRole('checkbox', { name: /I have read and agree/ });
  await signature.fill('Different Name');
  await agreement.check();

  await page.getByRole('region', { name: 'Other open shifts' }).getByRole('link', { name: /Feed Zone/ }).click();
  await expect(page).toHaveURL(new RegExp(`#/signup/${second.id}$`));
  await expect(page.getByText('Club Crit waiver for marshals.')).toBeVisible();
  await expect(page.getByText('Omnium waiver for marshals.')).toHaveCount(0);
  await expect(agreement).not.toBeChecked();
  await expect(signature).toHaveValue('Test Volunteer');
  await agreement.check();
  await page.getByRole('button', { name: 'Confirm Signup' }).click();
  await expect(page.getByText("You're all set!")).toBeVisible();
  expect(backend.calls('POST', confirmation)).toBe(1);
});

test('the cancel dialog is a native modal that closes on Escape and returns focus', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role }],
  });
  const opener = page.getByRole('button', { name: 'Cancel Signup', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Cancel Signup Confirmation' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((node) => node.matches(':modal'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(backend.calls('PATCH', '/rest/v1/signups')).toBe(0);
});

test('a signup page lists other open shifts and opens the one you pick', async ({ page, backend }) => {
  const feed = {
    ...role,
    id: '00000000-0000-4000-8000-000000000021',
    name: 'Feed Zone',
    start_time: '11:00:00',
    end_time: '13:00:00',
    positions_total: 4,
  };
  const registration = {
    ...role,
    id: '00000000-0000-4000-8000-000000000022',
    name: 'Registration',
    event_date: '2099-04-19',
    start_time: '07:00:00',
    end_time: '09:00:00',
    positions_total: 2,
  };
  const past = {
    ...role,
    id: '00000000-0000-4000-8000-000000000023',
    name: 'Past Packet Pickup',
    event_date: '2000-04-01',
    positions_total: 2,
  };
  const full = {
    ...role,
    id: '00000000-0000-4000-8000-000000000024',
    name: 'Full Course Marshal',
    start_time: '06:00:00',
    end_time: '08:00:00',
    positions_total: 1,
  };
  const shifts = [role, feed, registration, past, full];
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    const id = url.searchParams.get('id');
    if (id) {
      const match = shifts.find((shift) => id === `eq.${shift.id}`);
      return { body: match ?? role };
    }
    expect(url.searchParams.get('event_id')).toBe('eq.b0000000-0000-4000-8000-000000000001');
    return { body: shifts };
  });
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [
    { role_id: role.id, cnt: 0 },
    { role_id: feed.id, cnt: 1 },
    { role_id: registration.id, cnt: 0 },
    { role_id: past.id, cnt: 0 },
    { role_id: full.id, cnt: 1 },
  ]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/signup/${role.id}`);
  const others = page.getByRole('region', { name: 'Other open shifts' });
  const feedLink = others.getByRole('link', { name: /Feed Zone/ });
  const registrationLink = others.getByRole('link', { name: /Registration/ });
  await expect(feedLink).toBeVisible();
  await expect(registrationLink).toBeVisible();
  const submit = page.getByRole('button', { name: 'Email me the link' });
  expect((await submit.boundingBox()).y).toBeLessThan((await others.boundingBox()).y);
  await expect(others.getByText('3 spots open')).toBeVisible();
  await expect(others.getByRole('link', { name: /Past Packet Pickup/ })).toHaveCount(0);
  await expect(others.getByRole('link', { name: /Full Course Marshal/ })).toHaveCount(0);
  await expect(others.getByRole('link', { name: 'Browse all shifts' })).toHaveAttribute('href', '#/volunteer');
  expect((await feedLink.boundingBox()).y).toBeLessThan((await registrationLink.boundingBox()).y);

  await page.getByRole('button', { name: 'See other shifts' }).click();
  await expect(others).toBeInViewport();
  await expect(others.getByRole('heading', { name: 'Other open shifts' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(others.getByRole('link', { name: 'Browse all shifts' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await feedLink.click();
  await expect(page).toHaveURL(new RegExp(`#/signup/${feed.id}$`));
  await expect(page.getByRole('heading', { name: 'Feed Zone', exact: true })).toBeVisible();
  const next = page.getByRole('region', { name: 'Other open shifts' });
  await expect(next.getByRole('link', { name: /Course Marshal/ })).toBeVisible();
  await expect(next.getByRole('link', { name: /Feed Zone/ })).toHaveCount(0);
});

test.describe('calendar export from a device outside Pacific time', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('keeps the Pacific shift time and escapes text fields', async ({ page, backend }) => {
    const detailedRole = {
      ...role,
      description: 'Bring water, sunscreen; arrive early.\nCheck in at the tent.',
      location: 'Start/finish, Tilden',
    };
    await signInFixture(page, backend, 'volunteer', {
      signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role: detailedRole }],
    });
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /Add to Calendar/ }).click();
    const ics = await readFile(await (await download).path(), 'utf8');
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:America/Los_Angeles');
    expect(ics).toContain('DTSTART;TZID=America/Los_Angeles:20990418T080000');
    expect(ics).toContain('DTEND;TZID=America/Los_Angeles:20990418T100000');
    expect(ics).not.toMatch(/DTSTART:\d{8}T\d{6}Z/);
    expect(ics).toContain('DESCRIPTION:Bring water\\, sunscreen\\; arrive early.\\nCheck in at the tent.');
    expect(ics).toContain('LOCATION:Start/finish\\, Tilden');
  });
});

test('month-only shifts do not get a calendar date', async ({ page, backend }) => {
  const monthlyRole = { ...role, event_date: null, completion_month: '2099-04-01' };
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-monthly-signup', role_id: role.id, status: 'confirmed', role: monthlyRole }],
  });
  await expect(page.getByRole('heading', { name: role.name, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to Calendar' })).toHaveCount(0);
});

test('a failed cancellation says so in the dialog and can be retried', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role }],
  });
  backend.reply('PATCH', '/rest/v1/signups', { message: 'raw database text' }, 500);
  backend.reply('POST', '/functions/v1/send-email', { success: true });
  await page.getByRole('button', { name: 'Cancel Signup', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Yes, Cancel Signup' }).click();
  await expect(dialog.getByRole('alert')).toContainText(`You’re still signed up for ${role.name}.`);
  await expect(page.getByText('raw database text')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Upcoming (1)', includeHidden: true })).toHaveCount(1);
  backend.reply('PATCH', '/rest/v1/signups', {});
  await dialog.getByRole('button', { name: 'Yes, Cancel Signup' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: role.name })).toHaveCount(0);
});

test('My shifts can be loaded again after a failure', async ({ page, backend }) => {
  await signInFixture(page, backend);
  await expect(page.getByRole('heading', { name: 'No signups yet' })).toBeVisible();
  backend.reply('GET', '/rest/v1/signups', { message: 'raw database text' }, 400);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Your shifts couldn’t be loaded.');
  await expect(page.getByText('raw database text')).toHaveCount(0);
  backend.reply('GET', '/rest/v1/signups', [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role }]);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: role.name })).toBeVisible();
});

test('a refused signup shows its reason beside the button on a phone', async ({ page, backend }) => {
  await signInFixture(page, backend);
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/volunteer_roles', { ...role, start_time: '08:00:00', end_time: '09:20:00' });
  backend.reply('POST', confirmation, { message: 'This role is already full' }, 400);
  await page.goto(`/#/signup/${role.id}`);
  await expect(page.getByText('8:00 AM – 9:20 AM (1 hour 20 min)')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm Signup' }).click();
  const message = page.getByRole('alert').filter({ hasText: 'This shift is already full' });
  await expect(message).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Confirm Signup' })).toBeEnabled();
});

test('resend keeps the shift and changing email preserves signup details', async ({ page, backend }) => {
  await openSignup(page, backend);
  backend.handle('POST', '/auth/v1/resend', (request, url) => {
    expect(request.postDataJSON().type).toBe('signup');
    expect(new URL(url.searchParams.get('redirect_to')).searchParams.get('signup_role')).toBe(role.id);
    return { body: {} };
  });
  await page.getByRole('button', { name: 'Email me the link' }).click();
  await page.getByText('Resend link').click();
  await expect(page.getByText(/inbox for the new link/)).toBeVisible();
  await page.getByText('Change email address').click();
  await expect(page.getByLabel('First Name')).toHaveValue('Test');
  expect(backend.calls('POST', '/auth/v1/signup')).toBe(1);
});

test('remote signup explains emergency access and independent affiliation before submission', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', { ...role, location: 'Remote', leader_id: 'staff',
    start_time: '00:00', end_time: '00:00' });
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'solo', name: 'N/A' }]);
  await page.goto(`/#/signup/${role.id}`);
  await expect(page.getByText(/Even for remote work/)).toBeVisible();
  await expect(page.getByText(/No club membership needed/)).toBeVisible();
  await expect(page.locator('#guest-affiliation')).toHaveAttribute('required', '');
});

test('shared signup separates a multi-day pickup from unconfirmed truck hours and jumps to the form', async ({page,backend}) => {
  backend.reply('GET','/rest/v1/volunteer_roles',{ ...role, name:'Staging truck driver', requirements:'Pick up Friday and park overnight. Confirm the Saturday arrival time with the lead.', description:'Bring your ID. '.repeat(45) });
  backend.reply('POST','/rest/v1/rpc/get_confirmed_signup_counts',[]);
  backend.reply('GET','/rest/v1/team_club_affiliations',[]);
  await page.setViewportSize({width:320,height:720});
  await page.goto('/#/signup/'+role.id);
  await expect(page.locator('.summary-details')).toContainText('Saturday hours pending');
  await page.getByRole('button',{name:'Go to signup form'}).click();
  await expect(page.locator('#guest-first')).toBeFocused();
  await expect(page.locator('#guest-first')).toBeInViewport({ratio:1});
});

test('remote alternatives prioritize approved flexible work over pending hours', async ({ page, backend }) => {
  const current = { ...role, location: 'Remote' };
  const pending = { ...current, id: 'pending', name: 'Pending work', start_time: null, end_time: null };
  const helper = { ...current, id: 'helper', name: 'Sound permit helper', event_date: '2099-04-24',
    first_time_friendly: true, description: 'Review paperwork', requirements: 'No experience needed',
    leader_id: user.id, start_time: '00:00:00', end_time: '00:00:00' };
  backend.handle('GET', '/rest/v1/volunteer_roles', (_, url) => ({
    body: url.searchParams.has('id') ? current : [current, pending, helper],
  }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/waiver_settings', waiver);
  await page.goto('/#/signup/' + role.id);
  const links = page.locator('.other-shift-list a');
  await expect(links.first()).toContainText('Sound permit helper');
  await expect(links.first()).toContainText('Remote · Flexible · Beginner friendly');
  await expect(links.last()).toContainText('Hours pending');
});

test('the signup page separates the schedule from a time commitment nobody has confirmed', async ({ page, backend }) => {
  const id = (n) => `00000000-0000-4000-8000-0000000000${n}`;
  const marshal = { ...role, id: id('b1'), name: 'Course marshal - early morning', event_date: '2027-04-18',
    start_time: '07:15:00', end_time: '11:00:00', estimate_duration_hours: 3.5 };
  const late = { ...marshal, id: id('b2'), name: 'Course marshal - late afternoon',
    start_time: '14:15:00', end_time: '18:15:00', estimate_duration_hours: 4.5 };
  const desk = { ...marshal, id: id('b3'), name: 'Results desk', start_time: '08:00:00', end_time: '11:00:00', estimate_duration_hours: 2.5 };
  const pending = { ...role, id: id('b4'), name: 'Sound permit helper', location: 'Remote', start_time: '00:00:00', end_time: '00:00:00' };
  const known = { ...pending, id: id('b5'), name: 'Course map helper', estimate_duration_hours: 1.5 };
  const rows = [marshal, late, desk, pending, known];
  backend.handle('GET', '/rest/v1/volunteer_roles', (_, url) => ({
    body: rows.find((row) => url.searchParams.get('id') === `eq.${row.id}`) ?? rows,
  }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/waiver_settings', waiver);

  const summary = page.locator('.summary-details');
  const row = (label) => summary.locator('.detail', { has: page.getByText(label, { exact: true }) }).locator('dd');
  const open = async (shift) => {
    await page.goto(`/#/signup/${shift.id}`);
    await expect(page.getByRole('heading', { name: shift.name, exact: true, level: 2 })).toBeVisible();
  };

  await open(marshal);
  await expect(row('Time')).toHaveText('Scheduled 7:15 AM – 11:00 AM (3 hours 45 min)');
  await expect(row('Time needed')).toContainText('Estimate of 3 hours 30 min is unconfirmed');
  await expect(row('Time needed').getByRole('link', { name: 'Ask about the total time' })).toHaveAttribute('href', /^mailto:berkeleyomnium@gmail\.com\?subject=Total%20time/);
  await expect(page.getByRole('link', { name: 'Ask about the total time' })).toHaveCount(1);
  await expect(page.locator('.other-shift-list a').filter({ hasText: late.name }))
    .toContainText('Scheduled 2:15 PM – 6:15 PM · Total time unconfirmed');

  // The same kind of mismatch on another job keeps its usual estimate.
  await open(desk);
  await expect(row('Time')).toHaveText('8:00 AM – 11:00 AM (Est. 2 hours 30 min)');
  await expect(row('Time needed')).toHaveCount(0);

  await open(pending);
  await expect(row('Time')).toHaveText('Flexible');
  await expect(row('Time needed')).toContainText('Time estimate pending');
  await expect(row('Time needed').getByRole('link', { name: 'Ask how long this shift takes' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ask how long this shift takes' })).toHaveCount(1);

  await open(known);
  await expect(row('Time')).toHaveText('Flexible');
  await expect(row('Time needed')).toHaveText('About 1 hour 30 min');
  await expect(page.getByRole('link', { name: 'Ask how long this shift takes' })).toHaveCount(0);
});
