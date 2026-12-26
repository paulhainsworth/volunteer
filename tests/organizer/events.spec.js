import { test, expect, signInFixture } from '../helpers/browser.js';

const omnium = { id: 'b0000000-0000-4000-8000-000000000001', slug: 'berkeley-omnium', name: 'Berkeley Omnium', status: 'live', event_owners: [] };

// The confirmation can share the page with "Loading events…" while the list refreshes.
const notice = (page) => page.getByRole('status').filter({ hasNotText: 'Loading events…' });

test('an administrator creates a draft event from the template, adds an owner with an invitation, and removes them', async ({ page, backend }) => {
  const club = { id: '00000000-0000-4000-8000-0000000000e1', slug: 'club-crit-2027', name: 'Club Crit 2027', status: 'draft', event_owners: [] };
  let events = [omnium];
  let removals = 0;
  await signInFixture(page, backend, 'admin');
  backend.handle('GET', '/rest/v1/events', () => ({ body: events }));
  backend.handle('POST', '/rest/v1/events', (request) => {
    expect(request.postDataJSON()).toEqual({ name: 'Club Crit 2027', slug: 'club-crit-2027' });
    events = [omnium, club];
    return { body: { id: club.id }, status: 201 };
  });
  backend.handle('POST', '/rest/v1/rpc/copy_event_template', (request) => {
    expect(request.postDataJSON()).toEqual({ p_event_id: club.id });
    Object.assign(club, { volunteer_roles: [{ count: 89 }], volunteer_leader_domains: [{ count: 24 }] });
    return { body: { teams: 24, shifts: 89 } };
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
    removals += 1;
    if (removals === 1) return { body: { code: 'XX000', message: 'boom' }, status: 500 };
    club.event_owners = [];
    return { body: null, status: 204 };
  });

  await page.getByRole('link', { name: 'Events', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Berkeley Omnium' })).toBeVisible();
  await expect(page.getByText('Live', { exact: true })).toBeVisible();

  await page.getByLabel('Event name').fill('Club Crit 2027');
  await expect(page.getByLabel('Short name')).toHaveValue('club-crit-2027');
  await page.getByRole('button', { name: 'Create draft event' }).click();
  await expect(notice(page)).toHaveText(
    'Club Crit 2027 was created as a draft. Berkeley Omnium’s 89 shifts and 24 teams were copied into it, with no leaders yet.');

  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Club Crit 2027' }) });
  await expect(card.getByText('Draft', { exact: true })).toBeVisible();
  await expect(card.getByText('89 shifts · 24 teams')).toBeVisible();
  await expect(card.getByRole('button', { name: /Copy Berkeley Omnium/ })).toHaveCount(0);
  await card.getByLabel('First name').fill('Olive');
  await card.getByLabel('Last name').fill('Owner');
  await card.getByLabel('Email', { exact: true }).fill('olive@example.invalid');
  await card.getByLabel('Email them an invitation now').check();
  await card.getByRole('button', { name: 'Add owner' }).click();
  await expect(notice(page)).toHaveText('Olive Owner now owns Club Crit 2027. An invitation email is on its way.');
  await expect(card.getByText('olive@example.invalid', { exact: false })).toBeVisible();
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(1);

  await card.getByRole('button', { name: 'Remove Olive Owner' }).click();
  await expect(page.getByRole('alert')).toHaveText('Could not remove the owner. Try again.');
  await expect(card.getByRole('button', { name: 'Remove Olive Owner' })).toBeFocused();
  await card.getByRole('button', { name: 'Remove Olive Owner' }).click();
  await expect(notice(page)).toHaveText('Olive Owner no longer owns Club Crit 2027.');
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
  await expect(notice(page)).toHaveText('Quinn Owner now owns Quiet Race.');
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(0);

  await page.getByLabel('Event name').fill('Berkeley Omnium');
  await page.getByRole('button', { name: 'Create draft event' }).click();
  await expect(page.getByRole('alert')).toHaveText('That short name is already used by another event.');
});

test('an empty draft can be copied from the template later, and a failed copy says how to retry', async ({ page, backend }) => {
  const blank = { id: '00000000-0000-4000-8000-0000000000e3', slug: 'blank-race', name: 'Blank Race', status: 'draft', event_owners: [] };
  const events = [{ ...omnium, volunteer_roles: [{ count: 167 }], volunteer_leader_domains: [{ count: 24 }] }, blank];
  let attempts = 0;
  await signInFixture(page, backend, 'admin');
  backend.handle('GET', '/rest/v1/events', () => ({ body: events }));
  backend.handle('POST', '/rest/v1/rpc/copy_event_template', (request) => {
    expect(request.postDataJSON()).toEqual({ p_event_id: blank.id });
    attempts += 1;
    if (attempts === 1) return { body: { code: '22023', message: 'This event already has shifts or teams' }, status: 400 };
    Object.assign(blank, { volunteer_roles: [{ count: 89 }], volunteer_leader_domains: [{ count: 24 }] });
    return { body: { teams: 24, shifts: 89 } };
  });

  await page.goto('/#/admin/events');
  const omniumCard = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Berkeley Omnium' }) });
  await expect(omniumCard.getByText('167 shifts · 24 teams')).toBeVisible();
  await expect(omniumCard.getByRole('button', { name: /Copy Berkeley Omnium/ })).toHaveCount(0);

  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Blank Race' }) });
  await expect(card.getByText('0 shifts · 0 teams')).toBeVisible();
  await card.getByRole('button', { name: 'Copy Berkeley Omnium’s shifts and teams' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Berkeley Omnium’s shifts and teams could not be copied into Blank Race; use the copy button on the event to try again.');
  await card.getByRole('button', { name: 'Copy Berkeley Omnium’s shifts and teams' }).click();
  await expect(notice(page)).toHaveText(
    'Berkeley Omnium’s 89 shifts and 24 teams were copied into Blank Race, with no leaders yet.');
  await expect(card.getByText('89 shifts · 24 teams')).toBeVisible();
  await expect(card.getByRole('button', { name: /Copy Berkeley Omnium/ })).toHaveCount(0);
  expect(attempts).toBe(2);
});

test('an administrator deletes a draft after confirming, and a refusal says what to do', async ({ page, backend }) => {
  const draft = { id: '00000000-0000-4000-8000-0000000000e3', slug: 'practice', name: 'Practice', status: 'draft', event_owners: [] };
  const live = { ...draft, id: '00000000-0000-4000-8000-0000000000e4', slug: 'club-crit', name: 'Club Crit', status: 'live' };
  let events = [omnium, draft, live];
  const answers = [{ status: 400, body: { code: '22023', hint: 'has_volunteers', message: 'refused' } }, { status: 500, body: { message: 'boom' } }];
  await signInFixture(page, backend, 'admin');
  backend.handle('GET', '/rest/v1/events', () => ({ body: events }));
  backend.handle('POST', '/rest/v1/rpc/delete_draft_event', (request) => {
    expect(request.postDataJSON()).toEqual({ p_event_id: draft.id });
    if (answers.length) return answers.shift();
    events = [omnium, live];
    return { body: null, status: 204 };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/admin/events');
  const remove = page.getByRole('button', { name: /^Delete this draft/ });
  // Only the draft offers it: never Berkeley Omnium or an event with signups open.
  await expect(remove).toHaveCount(1);
  await remove.click();
  await expect(page.getByText('Delete Practice? Its shifts, teams and waiver are deleted too. You can’t undo this.')).toBeVisible();
  // The buttons swap places, and keyboard focus follows, landing on the safe answer first.
  const keep = page.getByRole('button', { name: 'Keep it' });
  await expect(keep).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(remove).toBeFocused();
  expect(backend.calls('POST', '/rest/v1/rpc/delete_draft_event')).toBe(0);

  await remove.click();
  const confirm = page.getByRole('button', { name: 'Yes, delete it' });
  await confirm.click();
  await expect(page.getByRole('alert')).toHaveText('Volunteers have signed up for this event, so it can’t be deleted.');
  await expect(confirm).toBeFocused();
  await confirm.click();
  await expect(page.getByRole('alert')).toHaveText('Could not delete the event. Try again.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await confirm.click();
  await expect(notice(page)).toHaveText('Practice was deleted.');
  await expect(notice(page)).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Practice' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Club Crit' })).toBeVisible();
});

test('the events page is for administrators only', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer');
  await expect(page).toHaveURL(/#\/my-signups$/);
  backend.reply('GET', '/rest/v1/events', [omnium]);
  await page.goto('/#/admin/events');
  await expect(page).toHaveURL(/#\/volunteer$/);
  expect(backend.calls('GET', '/rest/v1/events')).toBe(0);
});
