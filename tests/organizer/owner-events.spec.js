import { test, expect, emergencyContacts, signInFixture, signInLanding } from '../helpers/browser.js';

const omniumId = 'b0000000-0000-4000-8000-000000000001';
const club = {
  id: '00000000-0000-4000-8000-0000000000f1',
  name: 'Club Crit 2027',
  status: 'draft',
  volunteer_roles: [{ count: 89 }],
  volunteer_leader_domains: [{ count: 24 }],
};

test('an event owner opens their event from My Events, saves its waiver as a new version and publishes it', async ({ page, backend }) => {
  let savedVersion = 0;
  const statusCalls = [];
  backend.reply('GET', '/rest/v1/event_owners', [{ event_id: club.id }]);
  await signInFixture(page, backend, 'volunteer');
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.handle('GET', '/rest/v1/events', (_request, url) => {
    if (url.searchParams.get('id') === `eq.${club.id}`) return { body: [club] };
    expect(url.searchParams.get('event_owners.profile_id')).toMatch(/^eq\./);
    return { body: [{ id: club.id, name: club.name, status: club.status }] };
  });
  backend.handle('POST', '/rest/v1/rpc/can_manage_event', (request) => {
    expect(request.postDataJSON()).toEqual({ p_event: club.id });
    return { body: true };
  });
  backend.handle('GET', '/rest/v1/waiver_settings', (_request, url) => {
    expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
    return { body: [] };
  });
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.handle('POST', '/rest/v1/rpc/save_event_waiver', (request) => {
    savedVersion += 1;
    if (savedVersion === 1) return { body: { code: 'XX000', message: 'boom' }, status: 500 };
    expect(request.postDataJSON()).toEqual({ p_event_id: club.id, p_waiver_text: 'I accept the risks of marshalling.' });
    return { body: 1 };
  });
  backend.handle('POST', '/rest/v1/rpc/set_event_status', (request) => {
    const call = request.postDataJSON();
    statusCalls.push(call);
    if (statusCalls.length === 1) return { body: { code: 'XX000', message: 'boom' }, status: 500 };
    return { body: call.p_status };
  });

  await page.getByRole('link', { name: 'My Events' }).click();
  await expect(page).toHaveTitle(/^My events ·/);
  await page.getByRole('link', { name: 'Club Crit 2027' }).click();

  await expect(page.getByRole('heading', { name: 'Club Crit 2027', level: 1 })).toBeVisible();
  await expect(page.getByText('0 shifts · 0 teams')).toBeVisible();
  const publish = page.getByRole('region', { name: 'Publish' });
  await expect(publish.getByText(/This event is a draft\. Volunteers can’t see its shifts yet\. Save the volunteer waiver below before publishing\./)).toBeVisible();
  await expect(publish.getByRole('button', { name: 'Publish event' })).toBeDisabled();
  await expect(page.getByText('No waiver saved yet.')).toBeVisible();

  const save = page.getByRole('button', { name: 'Save waiver' });
  await expect(save).toBeDisabled();
  await page.getByLabel('Waiver text').fill('I accept the risks of marshalling.');
  await save.click();
  await expect(page.getByRole('alert')).toHaveText('Could not save the waiver. Try again.');
  await save.click();
  await expect(page.getByRole('status')).toHaveText('Waiver saved as version 1.');
  await expect(page.getByText('Current version: 1')).toBeVisible();
  await expect(save).toBeDisabled();

  // Publishing asks first; Keep as draft sends nothing.
  await publish.getByRole('button', { name: 'Publish event' }).click();
  await publish.getByRole('button', { name: 'Keep as draft' }).click();
  expect(statusCalls).toEqual([]);
  await publish.getByRole('button', { name: 'Publish event' }).click();
  await publish.getByRole('button', { name: 'Confirm publish Club Crit 2027' }).click();
  await expect(publish.getByRole('alert')).toHaveText('Could not change the event. Try again.');
  await expect(page.locator('.status')).toHaveText('Draft');
  await publish.getByRole('button', { name: 'Publish event' }).click();
  await publish.getByRole('button', { name: 'Confirm publish Club Crit 2027' }).click();
  await expect(publish.getByRole('status')).toHaveText('Club Crit 2027 is live. Volunteers can see its shifts and sign up.');
  await expect(page.locator('.status')).toHaveText('Live');

  await publish.getByRole('button', { name: 'Move back to draft' }).click();
  await expect(publish.getByText('Volunteers who already signed up keep their shifts, but no one new can sign up.')).toBeVisible();
  await publish.getByRole('button', { name: 'Confirm move to draft' }).click();
  await expect(publish.getByRole('status')).toHaveText('Club Crit 2027 is back to draft. No one new can sign up.');
  await expect(page.locator('.status')).toHaveText('Draft');
  expect(statusCalls).toEqual([
    { p_event_id: club.id, p_status: 'live' },
    { p_event_id: club.id, p_status: 'live' },
    { p_event_id: club.id, p_status: 'draft' },
  ]);
});

test('someone who does not manage an event sees no event data and no My Events link', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer');
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', false);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);

  await expect(page).toHaveURL(signInLanding.volunteer);
  await expect(page.getByRole('link', { name: 'My Signups' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'My Events' })).toHaveCount(0);
  await page.goto(`/#/events/${club.id}`);
  await expect(page.getByRole('heading', { name: 'Event not available' })).toBeVisible();
  expect(backend.calls('GET', '/rest/v1/events')).toBe(0);
  expect(backend.calls('GET', '/rest/v1/waiver_settings')).toBe(0);
});

test('Berkeley Omnium’s waiver is read-only on its event page', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(signInLanding.admin);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [{ ...club, id: omniumId, name: 'Berkeley Omnium', status: 'live' }]);
  backend.reply('GET', '/rest/v1/waiver_settings', [{ waiver_text: 'Omnium waiver', version: 3 }]);

  await page.goto(`/#/events/${omniumId}`);
  await expect(page.getByRole('heading', { name: 'Berkeley Omnium', level: 1 })).toBeVisible();
  await expect(page.getByText('Berkeley Omnium’s waiver is managed separately and isn’t changed here.')).toBeVisible();
  await expect(page.getByLabel('Waiver text')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Roles' }).last()).toHaveAttribute('href', '#/admin/roles');
  await expect(page.getByLabel('Shift name')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Domain' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Publish' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Replies to volunteer email' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Email volunteers' })).toHaveCount(0);
  expect(backend.calls('GET', '/rest/v1/event_mail_settings')).toBe(0);
});

test('an owner adds, edits and deletes their event’s teams and shifts, and a shift with signups stays', async ({ page, backend }) => {
  let teams = [{ id: 'team-course', name: 'Course', description: 'Marshals' }];
  let shifts = [{
    id: 'shift-booked', name: 'Booked marshal', description: null, event_date: '2027-06-05', completion_month: null,
    start_time: '08:00:00', end_time: '10:00:00', location: null, positions_total: 2, domain_id: 'team-course', signups: [{ id: 'signup-1', status: 'confirmed', volunteer: { id: 'vol-1', first_name: 'Riley', last_name: 'Rider', email: 'riley@example.invalid', phone: '510-555-0100' } }],
  }];
  const writes = [];
  const forEvent = (url) => expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
  backend.reply('GET', '/rest/v1/event_owners', [{ event_id: club.id }]);
  await signInFixture(page, backend, 'volunteer');
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.handle('GET', '/rest/v1/volunteer_leader_domains', (_request, url) => { forEvent(url); return { body: teams }; });
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => { forEvent(url); return { body: shifts }; });
  backend.handle('POST', '/rest/v1/volunteer_leader_domains', (request) => {
    const team = request.postDataJSON();
    writes.push(['add team', team]);
    if (team.name === 'Course') return { body: { code: '23505', message: 'duplicate' }, status: 409 };
    teams = [...teams, { id: 'team-start', ...team }];
    return { body: null, status: 201 };
  });
  backend.handle('DELETE', '/rest/v1/volunteer_leader_domains', (_request, url) => {
    forEvent(url);
    writes.push(['delete team', url.searchParams.get('id')]);
    teams = teams.filter((team) => `eq.${team.id}` !== url.searchParams.get('id'));
    // Mirrors ON DELETE SET NULL on volunteer_roles.domain_id.
    shifts = shifts.map((shift) => (`eq.${shift.domain_id}` === url.searchParams.get('id') ? { ...shift, domain_id: null } : shift));
    return { body: null, status: 204 };
  });
  backend.handle('POST', '/rest/v1/volunteer_roles', (request) => {
    const shift = request.postDataJSON();
    writes.push(['add shift', shift]);
    shifts = [...shifts, { id: 'shift-new', completion_month: null, signups: [], ...shift }];
    return { body: null, status: 201 };
  });
  backend.handle('PATCH', '/rest/v1/volunteer_roles', (request, url) => {
    forEvent(url);
    const changes = request.postDataJSON();
    writes.push(['edit shift', changes]);
    shifts = shifts.map((shift) => (`eq.${shift.id}` === url.searchParams.get('id') ? { ...shift, ...changes } : shift));
    return { body: null, status: 204 };
  });
  backend.handle('DELETE', '/rest/v1/volunteer_roles', (_request, url) => {
    forEvent(url);
    writes.push(['delete shift', url.searchParams.get('id')]);
    shifts = shifts.filter((shift) => `eq.${shift.id}` !== url.searchParams.get('id'));
    return { body: null, status: 204 };
  });

  await expect(page).toHaveURL(signInLanding.volunteer);
  await page.goto(`/#/events/${club.id}`);
  await expect(page.getByText('1 shifts · 1 teams')).toBeVisible();
  const shiftList = page.getByRole('region', { name: 'Shifts' });
  const teamList = page.getByRole('region', { name: 'Teams' });
  await expect(shiftList.locator('strong', { hasText: 'Booked marshal' })).toBeVisible();
  await expect(shiftList.getByText(/2 spots · Course · 1 signup/)).toBeVisible();
  await expect(shiftList.getByRole('button', { name: 'Delete Booked marshal' })).toHaveCount(0);

  await teamList.getByLabel('Team name').fill('Course');
  await teamList.getByRole('button', { name: 'Add team' }).click();
  await expect(teamList.getByRole('alert')).toHaveText('Another team in this event already has that name.');
  await teamList.getByLabel('Team name').fill('Start line');
  await teamList.getByRole('button', { name: 'Add team' }).click();
  await expect(teamList.getByRole('status')).toHaveText('Start line was added.');
  await expect(page.getByText('1 shifts · 2 teams')).toBeVisible();

  await shiftList.getByLabel('Shift name').fill('Start marshal');
  await shiftList.getByLabel('Date (optional)').fill('2027-06-05');
  await shiftList.getByLabel('Start time').fill('09:00');
  await shiftList.getByLabel('End time').fill('08:00');
  await shiftList.getByLabel('Spots').fill('3');
  await shiftList.getByLabel('Team').selectOption({ label: 'Start line' });
  await shiftList.getByRole('button', { name: 'Add shift' }).click();
  await expect(shiftList.getByRole('alert')).toHaveText('The end time must be after the start time.');
  await shiftList.getByLabel('End time').fill('11:00');
  await shiftList.getByRole('button', { name: 'Add shift' }).click();
  await expect(shiftList.getByRole('status')).toHaveText('Start marshal was added.');
  await expect(shiftList.getByText(/9:00 AM – 11:00 AM · 3 spots · Start line/)).toBeVisible();

  await shiftList.getByRole('button', { name: 'Edit Start marshal' }).click();
  await expect(shiftList.getByLabel('Start time')).toHaveValue('09:00');
  await shiftList.getByLabel('Spots').fill('4');
  await shiftList.getByRole('button', { name: 'Save shift' }).click();
  await expect(shiftList.getByRole('status')).toHaveText('Start marshal was updated.');
  await expect(shiftList.getByText(/4 spots · Start line/)).toBeVisible();

  await teamList.getByRole('button', { name: 'Delete Start line' }).click();
  await teamList.getByRole('button', { name: 'Keep Start line' }).click();
  await shiftList.getByRole('button', { name: 'Edit Start marshal' }).click();
  await expect(shiftList.getByLabel('Team')).toHaveValue('team-start');
  await teamList.getByRole('button', { name: 'Delete Start line' }).click();
  await teamList.getByRole('button', { name: 'Confirm delete Start line' }).click();
  await expect(teamList.getByRole('status')).toHaveText('Start line was deleted. Its shifts no longer have a team.');
  await expect(shiftList.getByLabel('Team')).toHaveValue('');
  await shiftList.getByRole('button', { name: 'Save shift' }).click();
  await expect(shiftList.getByRole('status')).toHaveText('Start marshal was updated.');

  await shiftList.getByRole('button', { name: 'Delete Start marshal' }).click();
  await shiftList.getByRole('button', { name: 'Confirm delete Start marshal' }).click();
  await expect(shiftList.getByRole('status')).toHaveText('Start marshal was deleted.');
  await expect(page.getByText('1 shifts · 1 teams')).toBeVisible();

  expect(writes).toEqual([
    ['add team', { name: 'Course', description: null, event_id: club.id }],
    ['add team', { name: 'Start line', description: null, event_id: club.id }],
    ['add shift', {
      name: 'Start marshal', event_date: '2027-06-05', start_time: '09:00', end_time: '11:00', location: null,
      positions_total: 3, domain_id: 'team-start', description: null, event_id: club.id,
    }],
    ['edit shift', {
      name: 'Start marshal', event_date: '2027-06-05', start_time: '09:00', end_time: '11:00', location: null,
      positions_total: 4, domain_id: 'team-start', description: null,
    }],
    ['delete team', 'eq.team-start'],
    ['edit shift', {
      name: 'Start marshal', event_date: '2027-06-05', start_time: '09:00', end_time: '11:00', location: null,
      positions_total: 4, domain_id: null, description: null,
    }],
    ['delete shift', 'eq.shift-new'],
  ]);
});

test('editing a shift or team opens in its row, keeps the unfinished new one, and returns focus to Edit', async ({ page, backend }) => {
  const shift = (number) => ({
    id: `shift-${number}`, name: `Marshal ${number}`, description: null, event_date: `2027-06-${String(number).padStart(2, '0')}`,
    completion_month: null, start_time: '08:00:00', end_time: '10:00:00', location: null, positions_total: 2, domain_id: null, signups: [],
  });
  let shifts = Array.from({ length: 20 }, (_, index) => shift(index + 1));
  let failSave = true;
  backend.reply('GET', '/rest/v1/event_owners', [{ event_id: club.id }]);
  await signInFixture(page, backend, 'volunteer');
  await expect(page).toHaveURL(signInLanding.volunteer);
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', [
    { id: 'team-1', name: 'Course', description: 'Marshals' }, { id: 'team-2', name: 'Start line', description: null },
  ]);
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: shifts }));
  backend.handle('PATCH', '/rest/v1/volunteer_roles', (request) => {
    if (failSave) return { status: 500, body: { message: 'Fixture failure' } };
    // The new date sorts this shift last.
    shifts = [...shifts.slice(1), { ...shifts[0], ...request.postDataJSON() }];
    return { body: null, status: 204 };
  });
  await page.goto(`/#/events/${club.id}`);

  const list = page.getByRole('region', { name: 'Shifts' });
  const editFirst = list.getByRole('button', { name: 'Edit Marshal 1', exact: true });
  await list.getByLabel('Shift name').fill('Half-typed shift');
  await editFirst.click();
  const row = list.getByRole('listitem').first();
  await expect(row.getByRole('group', { name: 'Edit Marshal 1' })).toBeVisible();
  await expect(row.getByLabel('Shift name')).toBeFocused();
  await expect(row.getByLabel('Shift name')).toBeInViewport();
  await expect(list.getByRole('button', { name: 'Add shift' })).toHaveCount(0);

  await row.getByLabel('Shift name').fill('');
  await row.getByRole('button', { name: 'Save shift' }).click();
  await expect(row.getByRole('alert')).toHaveText('Enter a shift name.');
  await row.getByRole('button', { name: 'Cancel' }).click();
  await expect(editFirst).toBeFocused();
  await expect(list.getByRole('alert')).toHaveCount(0);
  await expect(list.getByLabel('Shift name')).toHaveValue('Half-typed shift');

  await editFirst.click();
  await row.getByLabel('Date (optional)').fill('2027-06-30');
  await row.getByRole('button', { name: 'Save shift' }).click();
  await expect(row.getByRole('alert')).toHaveText('Could not save the shift. Try again.');
  await expect(row.getByLabel('Shift name')).toBeFocused();
  failSave = false;
  await row.getByRole('button', { name: 'Save shift' }).click();
  const moved = list.getByRole('listitem').last();
  await expect(moved.getByRole('status')).toHaveText('Marshal 1 was updated.');
  await expect(moved.getByRole('button', { name: 'Edit Marshal 1', exact: true })).toBeFocused();
  await expect(moved.getByRole('status')).toBeInViewport();

  const teamList = page.getByRole('region', { name: 'Teams' });
  await teamList.getByRole('button', { name: 'Edit Course' }).click();
  const team = teamList.getByRole('listitem').first();
  await expect(team.getByLabel('Team name')).toBeFocused();
  await expect(team.getByLabel('Team name')).toHaveValue('Course');
  await team.getByRole('button', { name: 'Cancel' }).click();
  await expect(teamList.getByRole('button', { name: 'Edit Course' })).toBeFocused();
  await expect(teamList.getByRole('button', { name: 'Add team' })).toBeVisible();
});

test('an owner sees who is confirmed for each shift and downloads the list safely', async ({ page, backend }) => {
  const person = (id, first_name, last_name, email, phone) => ({ id, first_name, last_name, email, phone });
  const shifts = [
    {
      id: 'shift-a', name: 'Start marshal', description: null, event_date: '2027-06-05', completion_month: null,
      start_time: '08:00:00', end_time: '10:00:00', location: null, positions_total: 3, domain_id: null,
      signups: [
        { id: 's1', status: 'confirmed', volunteer: person('v1', 'Riley', 'Rider', 'riley@example.invalid', '510-555-0100') },
        { id: 's2', status: 'cancelled', volunteer: person('v2', 'Casey', 'Cancelled', 'casey@example.invalid', null) },
        { id: 's3', status: 'confirmed', volunteer: person('v3', '=HYPERLINK("x")', 'Quote"d', 'q@example.invalid', null) },
      ],
    },
    {
      id: 'shift-b', name: 'Finish marshal', description: null, event_date: '2027-06-05', completion_month: null,
      start_time: '10:00:00', end_time: '12:00:00', location: null, positions_total: 2, domain_id: null, signups: [],
    },
  ];
  backend.reply('GET', '/rest/v1/event_owners', [{ event_id: club.id }]);
  await signInFixture(page, backend, 'volunteer');
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  await expect(page).toHaveURL(signInLanding.volunteer);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.reply('GET', '/rest/v1/volunteer_roles', shifts);
  const contactReads = [];
  backend.handle('POST', emergencyContacts, (request) => {
    contactReads.push(request.postDataJSON());
    return { body: [{ profile_id: 'v1', emergency_contact_name: 'Sam Rider', emergency_contact_phone: '510-555-0199', emergency_contact_relationship: 'Partner' }] };
  });

  await page.goto(`/#/events/${club.id}`);
  const roster = page.getByRole('region', { name: 'Volunteers' });
  await expect(roster.getByText('2 of 5 spots filled.')).toBeVisible();
  await expect(roster.getByRole('listitem').filter({ hasText: 'Riley Rider' })).toContainText('Emergency contact: Sam Rider (Partner) · 510-555-0199');
  await expect(roster.getByRole('link', { name: '510-555-0199' })).toHaveAttribute('href', 'tel:510-555-0199');
  await expect(roster.getByRole('listitem').filter({ hasText: 'q@example.invalid' })).toContainText('No emergency contact given');
  // Only confirmed volunteers' contacts are asked for, once.
  expect(contactReads).toEqual([{ p_profile_ids: ['v1', 'v3'] }]);
  await expect(roster.getByRole('heading', { name: /Start marshal · .* · 2 of 3/ })).toBeVisible();
  await expect(roster.getByText('Riley Rider')).toBeVisible();
  await expect(roster.getByRole('link', { name: 'riley@example.invalid' })).toHaveAttribute('href', 'mailto:riley@example.invalid');
  await expect(roster.getByRole('link', { name: '510-555-0100' })).toHaveAttribute('href', 'tel:510-555-0100');
  await expect(roster.getByText('Casey Cancelled')).toHaveCount(0);
  await expect(roster.getByRole('heading', { name: /Finish marshal · .* · 0 of 2/ })).toBeVisible();
  await expect(roster.getByText('No one yet.')).toBeVisible();
  // The cancelled signup still blocks deleting its shift.
  await expect(page.getByRole('region', { name: 'Shifts' }).getByRole('button', { name: 'Delete Start marshal' })).toHaveCount(0);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    roster.getByRole('button', { name: 'Download volunteer list (CSV)' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('club-crit-2027-volunteers.csv');
  const csv = await download.createReadStream().then(async (stream) => {
    let text = '';
    for await (const chunk of stream) text += chunk;
    return text;
  });
  expect(csv.split('\r\n')).toEqual([
    '"Shift","Date","Time","First name","Last name","Email","Phone"',
    expect.stringMatching(/^"Start marshal",".+","8:00 AM – 10:00 AM","Riley","Rider","riley@example.invalid","510-555-0100"$/),
    expect.stringMatching(/^"Start marshal",".+","8:00 AM – 10:00 AM","'=HYPERLINK\(""x""\)","Quote""d","q@example.invalid",""$/),
  ]);
  // Emergency contacts stay on the page, out of the downloaded file.
  expect(csv).not.toContain('Sam Rider');
});

test('an owner removes a volunteer from a shift after confirming, and the spot opens', async ({ page, backend }) => {
  let removed = false;
  const failFirst = { done: false };
  const shift = () => ({
    id: 'shift-a', name: 'Start marshal', description: null, event_date: '2027-06-05', completion_month: null,
    start_time: '08:00:00', end_time: '10:00:00', location: null, positions_total: 2, domain_id: null,
    signups: [{ id: 's1', status: removed ? 'cancelled' : 'confirmed', volunteer: { id: 'v1', first_name: 'Riley', last_name: 'Rider', email: 'riley@example.invalid', phone: null } }],
  });
  await signInFixture(page, backend, 'volunteer');
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [shift()] }));
  backend.handle('PATCH', '/rest/v1/signups', (request, url) => {
    expect(url.searchParams.get('id')).toBe('eq.s1');
    expect(request.postDataJSON()).toEqual({ status: 'cancelled' });
    if (!failFirst.done) { failFirst.done = true; return { body: { code: 'XX000', message: 'boom' }, status: 500 }; }
    removed = true;
    return { body: [] };
  });

  await page.goto(`/#/events/${club.id}`);
  const roster = page.getByRole('region', { name: 'Volunteers' });
  await expect(roster.getByText('1 of 2 spots filled.')).toBeVisible();
  await roster.getByRole('button', { name: 'Remove Riley Rider from Start marshal' }).click();
  await roster.getByRole('button', { name: 'Keep' }).click();
  expect(backend.calls('PATCH', '/rest/v1/signups')).toBe(0);

  await roster.getByRole('button', { name: 'Remove Riley Rider from Start marshal' }).click();
  await roster.getByRole('button', { name: 'Confirm remove Riley Rider' }).click();
  await expect(roster.getByRole('alert')).toHaveText('Could not remove Riley Rider. Try again.');
  await expect(roster.getByText('Riley Rider', { exact: true })).toBeVisible();

  await roster.getByRole('button', { name: 'Remove Riley Rider from Start marshal' }).click();
  await roster.getByRole('button', { name: 'Confirm remove Riley Rider' }).click();
  await expect(roster.getByRole('status')).toHaveText('Riley Rider was removed from Start marshal.');
  await expect(roster.getByText('0 of 2 spots filled.')).toBeVisible();
  await expect(roster.getByText('No one yet.')).toBeVisible();
});

test('an owner connects a domain, sees the DNS records to set, checks it and disconnects it', async ({ page, backend }) => {
  const records = [
    { type: 'CNAME', name: 'volunteer', value: 'abc.vercel-dns-017.com' },
    { type: 'TXT', name: '_vercel', value: 'vc-domain-verify=abc' },
  ];
  const requests = [];
  backend.reply('GET', '/rest/v1/event_owners', [{ event_id: club.id }]);
  await signInFixture(page, backend, 'volunteer');
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  await expect(page).toHaveURL(signInLanding.volunteer);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [{ ...club, domain: null, domain_status: 'none', domain_dns: [] }]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.handle('POST', '/functions/v1/manage-event-domain', (request) => {
    const body = request.postDataJSON();
    requests.push(body);
    if (body.domain === 'volunteer.berkeleyomnium.com') {
      return { status: 400, body: { error: 'That domain belongs to Berkeley Omnium or our hosting. Use your club’s own domain.' } };
    }
    if (body.action === 'connect') return { body: { domain: 'volunteer.club.example', status: 'pending', records } };
    if (body.action === 'check') return { body: { domain: 'volunteer.club.example', status: 'connected', records: records.slice(0, 1) } };
    return { body: { domain: null, status: 'none', records: [] } };
  });

  await page.goto(`/#/events/${club.id}`);
  const section = page.getByRole('region', { name: 'Domain' });
  await section.getByLabel('Your domain').fill('volunteer.berkeleyomnium.com');
  await section.getByRole('button', { name: 'Connect domain' }).click();
  await expect(section.getByRole('alert')).toHaveText('That domain belongs to Berkeley Omnium or our hosting. Use your club’s own domain.');

  await section.getByLabel('Your domain').fill('https://Volunteer.Club.Example/');
  await section.getByRole('button', { name: 'Connect domain' }).click();
  await expect(section.getByRole('status')).toHaveText('volunteer.club.example isn’t pointing at the site yet. Set the records below, then check again.');
  await expect(section.getByText('Waiting for DNS')).toBeVisible();
  const rows = section.getByRole('row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toHaveText(/CNAME\s*volunteer\s*abc\.vercel-dns-017\.com/);
  await expect(rows.nth(2)).toHaveText(/TXT\s*_vercel\s*vc-domain-verify=abc/);

  await section.getByRole('button', { name: 'Check again' }).click();
  await expect(section.getByRole('status')).toHaveText('volunteer.club.example is connected.');
  await expect(section.getByText('Connected', { exact: true })).toBeVisible();
  await expect(section.getByRole('table')).toHaveCount(0);

  await section.getByRole('button', { name: 'Disconnect' }).click();
  await section.getByRole('button', { name: 'Keep domain' }).click();
  await section.getByRole('button', { name: 'Disconnect' }).click();
  await section.getByRole('button', { name: 'Confirm disconnect volunteer.club.example' }).click();
  await expect(section.getByRole('status')).toHaveText('The domain was disconnected.');
  await expect(section.getByLabel('Your domain')).toHaveValue('');

  expect(requests).toEqual([
    { eventId: club.id, action: 'connect', domain: 'volunteer.berkeleyomnium.com' },
    { eventId: club.id, action: 'connect', domain: 'https://Volunteer.Club.Example/' },
    { eventId: club.id, action: 'check' },
    { eventId: club.id, action: 'disconnect' },
  ]);
});

test('an owner sends replies to their club’s address, and clearing it sends them to the owner again', async ({ page, backend }) => {
  const saves = [];
  await signInFixture(page, backend, 'volunteer');
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  backend.handle('GET', '/rest/v1/event_mail_settings', (_request, url) => {
    expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
    return { body: [] };
  });
  backend.handle('POST', '/rest/v1/rpc/save_event_reply_to', (request) => {
    const body = request.postDataJSON();
    saves.push(body);
    if (body.p_email === 'nobody@nowhere') return { body: { code: '22023', message: 'Enter one email address' }, status: 400 };
    return { body: body.p_email.trim() || null };
  });

  await page.goto(`/#/events/${club.id}`);
  const section = page.getByRole('region', { name: 'Replies to volunteer email' });
  await expect(section.getByText('Leave it blank to send replies to the event owner.')).toBeVisible();
  const address = section.getByLabel('Reply address');
  const save = section.getByRole('button', { name: 'Save reply address' });
  await expect(address).toHaveValue('');
  await expect(save).toBeDisabled();

  await address.fill('nobody@nowhere');
  await save.click();
  await expect(section.getByRole('alert')).toHaveText('Enter one email address, such as volunteers@yourclub.org.');

  await address.fill('volunteers@club.example');
  await save.click();
  await expect(section.getByRole('status')).toHaveText('Replies now go to volunteers@club.example.');
  await expect(save).toBeDisabled();

  await address.fill('');
  await save.click();
  await expect(section.getByRole('status')).toHaveText('Replies now go to the event owner.');
  expect(saves).toEqual([
    { p_event_id: club.id, p_email: 'nobody@nowhere' },
    { p_event_id: club.id, p_email: 'volunteers@club.example' },
    { p_event_id: club.id, p_email: '' },
  ]);
});

test('an owner emails their event’s confirmed volunteers, and a retry reuses the same message', async ({ page, backend }) => {
  const person = (id, email) => ({ id, first_name: id, last_name: 'Rider', email, phone: null });
  const shifts = [
    {
      id: '00000000-0000-4000-8000-0000000000a1', name: 'Start marshal', description: null, event_date: '2027-06-05', completion_month: null,
      start_time: '08:00:00', end_time: '10:00:00', location: null, positions_total: 3, domain_id: null,
      signups: [
        { id: 's1', status: 'confirmed', volunteer: person('v1', 'one@example.invalid') },
        { id: 's2', status: 'cancelled', volunteer: person('v2', 'two@example.invalid') },
      ],
    },
    {
      id: '00000000-0000-4000-8000-0000000000a2', name: 'Finish marshal', description: null, event_date: '2027-06-05', completion_month: null,
      start_time: '10:00:00', end_time: '12:00:00', location: null, positions_total: 2, domain_id: null,
      signups: [
        { id: 's3', status: 'confirmed', volunteer: person('v1', 'one@example.invalid') },
        { id: 's4', status: 'confirmed', volunteer: person('v3', 'three@example.invalid') },
      ],
    },
  ];
  const sends = [];
  await signInFixture(page, backend, 'volunteer');
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.reply('GET', '/rest/v1/volunteer_roles', shifts);
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.handle('POST', '/functions/v1/send-event-email', (request) => {
    sends.push(request.postDataJSON());
    if (sends.length === 1) return { status: 502, body: { error: 'Some messages weren’t sent. Send again; nobody gets it twice.' } };
    return { body: { success: true, recipients: 1, repeat: sends.length === 2 } };
  });

  await page.goto(`/#/events/${club.id}`);
  const section = page.getByRole('region', { name: 'Email volunteers' });
  await expect(section.getByText('2 volunteers will get this.')).toBeVisible();
  const sendButton = section.getByRole('button', { name: 'Send email' });
  await expect(sendButton).toBeDisabled();

  await section.getByLabel('Send to').selectOption(shifts[0].id);
  await expect(section.getByText('1 volunteer will get this.')).toBeVisible();
  await section.getByLabel('Subject').fill('Course walk');
  await section.getByLabel('Message').fill('Meet at the start <8am>.\n\nThanks!');
  await sendButton.click();
  await expect(section.getByText('Send “Course walk” to 1 volunteer (Start marshal)?')).toBeVisible();
  await section.getByRole('button', { name: 'Keep editing' }).click();
  expect(sends).toHaveLength(0);

  await sendButton.click();
  await section.getByRole('button', { name: 'Confirm send' }).click();
  await expect(section.getByRole('alert')).toHaveText('Some messages weren’t sent. Send again; nobody gets it twice.');
  await sendButton.click();
  await section.getByRole('button', { name: 'Confirm send' }).click();
  await expect(section.getByRole('status')).toHaveText('Sent to 1 volunteer.');
  await expect(section.getByLabel('Subject')).toHaveValue('');

  expect(sends[0]).toEqual({
    eventId: club.id, roleId: shifts[0].id, draftId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    subject: 'Course walk', message: 'Meet at the start <8am>.\n\nThanks!',
  });
  expect(sends[1]).toEqual(sends[0]);

  await section.getByLabel('Send to').selectOption('');
  await section.getByLabel('Subject').fill('Thanks');
  await section.getByLabel('Message').fill('See you next year.');
  await sendButton.click();
  await section.getByRole('button', { name: 'Confirm send' }).click();
  await expect(section.getByRole('status')).toHaveText('Sent to 1 volunteer.');
  expect(sends[2]).toMatchObject({ roleId: null, subject: 'Thanks' });
  expect(sends[2].draftId).not.toBe(sends[0].draftId);
});

test('an owner names a leader for a team and a shift after confirming, and removes one', async ({ page, backend }) => {
  const team = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Course', description: null, leader: null };
  const shift = {
    id: '00000000-0000-4000-8000-0000000000a1', name: 'Start marshal', description: null, event_date: '2027-06-05', completion_month: null,
    start_time: '08:00:00', end_time: '10:00:00', location: null, positions_total: 3, domain_id: null, signups: [], leader: null,
  };
  const calls = [];
  await signInFixture(page, backend, 'volunteer');
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.handle('GET', '/rest/v1/volunteer_leader_domains', (_request, url) => {
    expect(url.searchParams.get('select')).toContain('leader:profiles!leader_id');
    return { body: [team] };
  });
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    expect(url.searchParams.get('select')).toContain('leader:profiles!leader_id');
    return { body: [shift] };
  });
  backend.handle('POST', '/functions/v1/set-event-leader', (request) => {
    const body = request.postDataJSON();
    calls.push(body);
    if (body.email === 'taken@example.invalid') return { status: 400, body: { error: 'That email can’t lead this event.' } };
    const row = body.kind === 'team' ? team : shift;
    row.leader = body.email ? { id: 'p1', first_name: body.kind === 'team' ? 'Ada' : null, last_name: body.kind === 'team' ? 'Lead' : null, email: body.email } : null;
    if (!body.invite) return { body: { success: true, leader: row.leader } };
    return { body: { success: true, leader: row.leader, invited: body.email !== 'max@example.invalid' } };
  });

  await page.goto(`/#/events/${club.id}`);
  const section = page.getByRole('region', { name: 'Leaders' });
  await expect(section.getByText('No leaders yet.')).toBeVisible();
  const save = section.getByRole('button', { name: 'Save leader' });
  await expect(section.getByLabel('Leader’s email')).toBeDisabled();

  await section.getByLabel('Team or shift').selectOption(`team:${team.id}`);
  await section.getByLabel('Leader’s email').fill('ada@example.invalid');
  await expect(section.getByLabel('Email them an invitation')).toBeChecked();
  await save.click();
  await expect(section.getByText('ada@example.invalid will lead Course and see its confirmed volunteers’ details, emergency contacts included. They’ll get an invitation email.')).toBeVisible();
  await section.getByRole('button', { name: 'Keep editing' }).click();
  expect(calls).toHaveLength(0);
  await save.click();
  await section.getByRole('button', { name: 'Confirm leader' }).click();
  await expect(section.getByRole('status')).toHaveText('Ada Lead now leads Course. An invitation email is on its way.');
  await expect(section.getByRole('listitem').filter({ hasText: 'Course (team)' })).toContainText('Ada Lead · ada@example.invalid');

  await section.getByLabel('Team or shift').selectOption(`shift:${shift.id}`);
  await section.getByLabel('Leader’s email').fill('taken@example.invalid');
  await save.click();
  await section.getByRole('button', { name: 'Confirm leader' }).click();
  await expect(section.getByRole('alert')).toHaveText('That email can’t lead this event.');

  await section.getByLabel('Team or shift').selectOption(`shift:${shift.id}`);
  await section.getByLabel('Leader’s email').fill('sam@example.invalid');
  await section.getByLabel('Email them an invitation').uncheck();
  await save.click();
  await expect(section.getByText('sam@example.invalid will lead Start marshal and see its confirmed volunteers’ details, emergency contacts included.', { exact: true })).toBeVisible();
  await section.getByRole('button', { name: 'Confirm leader' }).click();
  await expect(section.getByRole('status')).toHaveText('sam@example.invalid now leads Start marshal.');

  await section.getByLabel('Team or shift').selectOption(`shift:${shift.id}`);
  await section.getByLabel('Leader’s email').fill('max@example.invalid');
  await expect(section.getByLabel('Email them an invitation')).toBeChecked();
  await save.click();
  await section.getByRole('button', { name: 'Confirm leader' }).click();
  await expect(section.getByRole('status')).toHaveText('max@example.invalid now leads Start marshal. The invitation email could not be sent, so let them know yourself.');

  await section.getByRole('button', { name: 'Remove leader of Course' }).click();
  await expect(section.getByRole('status')).toHaveText('Course has no leader now.');
  await expect(section.getByRole('listitem').filter({ hasText: 'Course (team)' })).toHaveCount(0);

  expect(calls).toEqual([
    { eventId: club.id, kind: 'team', id: team.id, email: 'ada@example.invalid', invite: true },
    { eventId: club.id, kind: 'shift', id: shift.id, email: 'taken@example.invalid', invite: true },
    { eventId: club.id, kind: 'shift', id: shift.id, email: 'sam@example.invalid', invite: false },
    { eventId: club.id, kind: 'shift', id: shift.id, email: 'max@example.invalid', invite: true },
    { eventId: club.id, kind: 'team', id: team.id, email: '', invite: false },
  ]);
});

test('an owner is told when emergency contacts can’t be loaded, and the list still shows', async ({ page, backend }) => {
  const shift = {
    id: 'shift-a', name: 'Start marshal', description: null, event_date: '2027-06-05', completion_month: null,
    start_time: '08:00:00', end_time: '10:00:00', location: null, positions_total: 2, domain_id: null,
    signups: [{ id: 's1', status: 'confirmed', volunteer: { id: 'v1', first_name: 'Riley', last_name: 'Rider', email: 'riley@example.invalid', phone: null } }],
  };
  await signInFixture(page, backend, 'volunteer');
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.reply('GET', '/rest/v1/volunteer_roles', [shift]);
  backend.reply('POST', emergencyContacts, { code: 'XX000', message: 'boom' }, 500);

  await page.goto(`/#/events/${club.id}`);
  const roster = page.getByRole('region', { name: 'Volunteers' });
  await expect(roster.getByRole('alert')).toHaveText('Emergency contacts couldn’t be loaded. Reload the page to try again.');
  await expect(roster.getByText('Riley Rider', { exact: true })).toBeVisible();
  await expect(roster.getByText('No emergency contact given')).toHaveCount(0);
});
