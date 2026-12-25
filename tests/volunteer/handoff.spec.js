import { test, expect, role, signInFixture } from '../helpers/browser.js';

const handoffId = '00000000-0000-4000-8000-0000000000d1';
const handoffs = '/rest/v1/shift_handoffs';
const details = {
  id: handoffId,
  status: 'pending',
  expiresAt: '2099-04-18T07:00:00Z',
  fromFirstName: 'Gina',
  roleId: role.id,
  roleName: role.name,
  eventDate: role.event_date,
  completionMonth: null,
  startTime: role.start_time,
  endTime: role.end_time,
  location: 'Start line',
};

test('a volunteer offers a shift to someone and can cancel the offer', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role }],
  });
  let pending = [];
  backend.handle('GET', handoffs, () => ({ body: pending }));
  backend.handle('POST', '/rest/v1/rpc/create_shift_handoff', (request) => {
    expect(request.postDataJSON()).toEqual({ p_signup_id: 'fixture-signup', p_recipient_email: 'taker@example.invalid' });
    pending = [{ id: handoffId, signup_id: 'fixture-signup', recipient_email: 'taker@example.invalid', expires_at: '2099-04-18T07:00:00Z' }];
    return { body: handoffId };
  });
  backend.handle('POST', '/functions/v1/send-email', (request) => {
    expect(request.postDataJSON()).toEqual({ notification: { kind: 'handoff_invite', reference: handoffId } });
    return { body: { success: true } };
  });
  backend.handle('POST', '/rest/v1/rpc/cancel_shift_handoff', (request) => {
    expect(request.postDataJSON()).toEqual({ p_handoff_id: handoffId });
    pending = [];
    return { body: null };
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: role.name, exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Hand off shift' }).click();
  const dialog = page.getByRole('dialog', { name: `Hand off ${role.name}` });
  await dialog.getByRole('button', { name: 'Send hand-off' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Enter the email address');
  await dialog.getByLabel('Their email address').fill('taker@example.invalid');
  await dialog.getByRole('button', { name: 'Send hand-off' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('We emailed taker@example.invalid');
  await expect(page.getByText('Offered to taker@example.invalid')).toBeVisible();

  await page.getByRole('button', { name: 'Cancel hand-off' }).click();
  await page.getByRole('dialog', { name: 'Cancel this hand-off?' }).getByRole('button', { name: 'Cancel hand-off' }).click();
  await expect(page.getByText('Offered to taker@example.invalid')).toHaveCount(0);
  expect(backend.calls('POST', '/rest/v1/rpc/cancel_shift_handoff')).toBe(1);
});

test('a signed-out recipient is asked to sign in and the link is kept for after sign-in', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto(`/#/handoff/${handoffId}`);
  await expect(page.getByRole('heading', { name: 'Take over a volunteer shift' })).toBeVisible();
  await page.getByRole('button', { name: 'New to the volunteer hub? Create an account' }).click();
  await expect(page.getByLabel('Emergency contact name')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in to continue' }).click();
  await expect(page).toHaveURL(/#\/auth\/login$/);
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('pendingHandoff'))).id).toBe(handoffId);
});

test('the recipient signs the waiver first, then accepts the shift', async ({ page, backend }) => {
  await signInFixture(page, backend);
  let waiverSigned = false;
  backend.reply('POST', '/rest/v1/rpc/get_shift_handoff', details);
  backend.handle('POST', '/rest/v1/rpc/accept_shift_handoff', (request) => {
    expect(request.postDataJSON()).toEqual({ p_handoff_id: handoffId });
    return waiverSigned
      ? { body: { signup: { id: 'new-signup' }, roleId: role.id } }
      : { status: 400, body: { code: 'P0001', message: 'Sign the current waiver before accepting this shift', hint: 'waiver_required', details: null } };
  });
  backend.handle('POST', '/functions/v1/send-email', (request) => {
    expect(request.postDataJSON()).toEqual({ notification: { kind: 'handoff_accepted', reference: handoffId } });
    return { body: { success: true } };
  });
  await page.goto(`/#/handoff/${handoffId}`);
  await expect(page.getByText("Gina can't make this shift and offered it to you:")).toBeVisible();
  await expect(page.getByText(role.name, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Accept this shift' }).click();
  const waiverLink = page.getByRole('link', { name: 'Sign the waiver' });
  await expect(waiverLink).toHaveAttribute('href', `#/volunteer/waiver?return=${encodeURIComponent(`/handoff/${handoffId}`)}`);
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(0);

  waiverSigned = true;
  await page.reload();
  await page.getByRole('button', { name: 'Accept this shift' }).click();
  await expect(page.getByRole('status').filter({ hasText: "You're signed up." })).toBeVisible();
  await expect.poll(() => backend.calls('POST', '/functions/v1/send-email')).toBe(1);
});

test('a hand-off opened by the wrong account or after it lapsed explains why', async ({ page, backend }) => {
  await signInFixture(page, backend);
  backend.reply('POST', '/rest/v1/rpc/get_shift_handoff', null);
  await page.goto(`/#/handoff/${handoffId}`);
  await expect(page.getByText('This hand-off was sent to a different email address.')).toBeVisible();

  backend.reply('POST', '/rest/v1/rpc/get_shift_handoff', { ...details, status: 'expired' });
  await page.reload();
  await expect(page.getByText('This invitation has expired.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept this shift' })).toHaveCount(0);

  backend.reply('POST', '/rest/v1/rpc/get_shift_handoff', { ...details, status: 'accepted', acceptedByYou: true });
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: "You're signed up." })).toBeVisible();
});

test('a club event’s shift accepted on Berkeley Omnium’s site opens and signs that event’s waiver', async ({ page, backend }) => {
  const club = { id: '00000000-0000-4000-8000-0000000000c6', name: 'Club Crit 2027' };
  await signInFixture(page, backend, 'volunteer', { eventId: club.id });
  backend.reply('POST', '/rest/v1/rpc/event_waiver_is_current', false);
  backend.reply('POST', '/rest/v1/rpc/get_shift_handoff', { ...details, eventId: club.id });
  backend.reply('POST', '/rest/v1/rpc/accept_shift_handoff', { code: 'P0001', message: 'Sign the current waiver before accepting this shift', hint: 'waiver_required', details: null }, 400);
  backend.reply('GET', '/rest/v1/events', [{ name: club.name }]);
  backend.handle('GET', '/rest/v1/waiver_settings', (_request, url) => {
    expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
    return { body: { version: 3, waiver_text: 'Club terms' } };
  });
  backend.handle('POST', '/rest/v1/rpc/sign_event_waiver', (request) => {
    expect(request.postDataJSON()).toMatchObject({ p_event_id: club.id, p_consent: { version: 3, is_minor: false } });
    return { body: '00000000-0000-4000-8000-0000000000e1' };
  });

  await page.goto(`/#/handoff/${handoffId}`);
  await page.getByRole('button', { name: 'Accept this shift' }).click();
  await page.getByRole('link', { name: 'Sign the waiver' }).click();
  await expect(page.getByText('You need to sign the Club Crit 2027 waiver before taking this shift.')).toBeVisible();
  await expect(page.getByText('Club terms')).toBeVisible();
  await page.getByLabel('I am 18 or older today').check();
  await page.getByRole('checkbox', { name: /I have read/i }).check();
  await page.getByRole('button', { name: 'Sign waiver', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/handoff/${handoffId}$`));
  expect(backend.calls('POST', '/rest/v1/rpc/sign_event_waiver')).toBe(1);
});

test('the cancel dialog points to the club’s contact page when a shift has no leader', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role: { ...role, domain: null, direct_leader: null } }],
  });
  await page.getByRole('button', { name: 'Cancel Signup' }).click();
  await page.getByRole('button', { name: /Contact My Leader First/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Contact Your Volunteer Leader' });
  await expect(dialog.getByRole('link', { name: 'Contact the Berkeley Bicycle Club' })).toHaveAttribute('href', 'https://berkeleybikeclub.org/contact');
  await expect(dialog.getByText(/mailinator/)).toHaveCount(0);
});
