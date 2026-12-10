import { test, expect, signInFixture } from '../helpers/browser.js';

const omnium = { id: 'b0000000-0000-4000-8000-000000000001', slug: 'berkeley-omnium', name: 'Berkeley Omnium', status: 'live', event_owners: [] };

test('an administrator creates a draft event, adds an owner with an invitation, and removes them', async ({ page, backend }) => {
  const club = { id: '00000000-0000-4000-8000-0000000000e1', slug: 'club-crit-2027', name: 'Club Crit 2027', status: 'draft', event_owners: [] };
  let events = [omnium];
  await signInFixture(page, backend, 'admin');
  backend.handle('GET', '/rest/v1/events', () => ({ body: events }));
  backend.handle('POST', '/rest/v1/events', (request) => {
    expect(request.postDataJSON()).toEqual({ name: 'Club Crit 2027', slug: 'club-crit-2027' });
    events = [omnium, club];
    return { body: null, status: 201 };
  });
  backend.handle('POST', '/functions/v1/add-event-owner', (request) => {
    expect(request.postDataJSON()).toEqual({ eventId: club.id, first_name: 'Olive', last_name: 'Owner', email: 'olive@example.invalid' });
    club.event_owners = [{ profile_id: 'fixture-olive', profiles: { first_name: 'Olive', last_name: 'Owner', email: 'olive@example.invalid' } }];
    return { body: { success: true, userId: 'fixture-olive', created: true, alreadyOwner: false } };
  });
  backend.handle('POST', '/functions/v1/send-email', (request) => {
    const mail = request.postDataJSON();
    expect(mail.to).toBe('olive@example.invalid');
    expect(mail.subject).toBe("You're an owner of Club Crit 2027 on the Volunteer Hub");
    return { body: { ok: true } };
  });
  backend.handle('DELETE', '/rest/v1/event_owners', (_request, url) => {
    expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
    expect(url.searchParams.get('profile_id')).toBe('eq.fixture-olive');
    club.event_owners = [];
    return { body: null, status: 204 };
  });

  await page.getByRole('link', { name: 'Events', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Berkeley Omnium' })).toBeVisible();
  await expect(page.getByText('Live', { exact: true })).toBeVisible();

  await page.getByLabel('Event name').fill('Club Crit 2027');
  await expect(page.getByLabel('Short name')).toHaveValue('club-crit-2027');
  await page.getByRole('button', { name: 'Create draft event' }).click();
  await expect(page.getByRole('status')).toHaveText('Club Crit 2027 was created as a draft.');

  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Club Crit 2027' }) });
  await expect(card.getByText('Draft', { exact: true })).toBeVisible();
  await card.getByLabel('First name').fill('Olive');
  await card.getByLabel('Last name').fill('Owner');
  await card.getByLabel('Email', { exact: true }).fill('olive@example.invalid');
  await card.getByLabel('Email them an invitation now').check();
  await card.getByRole('button', { name: 'Add owner' }).click();
  await expect(page.getByRole('status')).toHaveText('Olive Owner now owns Club Crit 2027. An invitation email is on its way.');
  await expect(card.getByText('olive@example.invalid', { exact: false })).toBeVisible();
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(1);

  await card.getByRole('button', { name: 'Remove Olive Owner' }).click();
  await expect(page.getByRole('status')).toHaveText('Olive Owner no longer owns Club Crit 2027.');
  await expect(card.getByText('No owners yet.')).toBeVisible();
});

test('adding an owner without the invitation sends no email, and a taken short name is explained', async ({ page, backend }) => {
  const club = { ...omnium, id: '00000000-0000-4000-8000-0000000000e2', slug: 'quiet-race', name: 'Quiet Race', status: 'draft', event_owners: [] };
  await signInFixture(page, backend, 'admin');
  backend.reply('GET', '/rest/v1/events', [omnium, club]);
  backend.reply('POST', '/rest/v1/events', { code: '23505', message: 'duplicate key' }, 409);
  backend.reply('POST', '/functions/v1/add-event-owner', { success: true, userId: 'fixture-quinn', created: false, alreadyOwner: false });
  backend.reply('POST', '/functions/v1/send-email', { ok: true });

  await page.goto('/#/admin/events');
  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Quiet Race' }) });
  await card.getByLabel('First name').fill('Quinn');
  await card.getByLabel('Last name').fill('Owner');
  await card.getByLabel('Email', { exact: true }).fill('quinn@example.invalid');
  await card.getByRole('button', { name: 'Add owner' }).click();
  await expect(page.getByRole('status')).toHaveText('Quinn Owner now owns Quiet Race.');
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(0);

  await page.getByLabel('Event name').fill('Berkeley Omnium');
  await page.getByRole('button', { name: 'Create draft event' }).click();
  await expect(page.getByRole('alert')).toHaveText('That short name is already used by another event.');
});

test('the events page is for administrators only', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer');
  await expect(page).toHaveURL(/#\/my-signups$/);
  backend.reply('GET', '/rest/v1/events', [omnium]);
  await page.goto('/#/admin/events');
  await expect(page).toHaveURL(/#\/volunteer$/);
  expect(backend.calls('GET', '/rest/v1/events')).toBe(0);
});
