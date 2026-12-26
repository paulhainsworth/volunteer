import { test, expect, emergencyContacts, signInFixture, signInLanding } from '../helpers/browser.js';

const omniumId = 'b0000000-0000-4000-8000-000000000001';
const club = {
  id: '00000000-0000-4000-8000-0000000000f1',
  name: 'Club Crit 2027',
  status: 'draft',
  volunteer_roles: [{ count: 89 }],
  volunteer_leader_domains: [{ count: 24 }],
};

const openTab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
/** Opens one line of the setup list and returns it. */
async function openStep(page, name) {
  const step = page.getByRole('region', { name, exact: true });
  const button = step.getByRole('button', { name }).first();
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  return step;
}

test('an event owner opens their event from My events, saves its waiver as a new version and publishes it', async ({ page, backend }) => {
  let savedVersion = 0;
  const statusCalls = [];
  backend.reply('GET', '/rest/v1/event_owners', [{ event_id: club.id }]);
  await signInFixture(page, backend, 'volunteer');
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.handle('GET', '/rest/v1/events', (_request, url) => {
    if (url.searchParams.get('id') === `eq.${club.id}`) return { body: [{ ...club, race_day: '2027-06-05', shifts_checked_at: '2027-01-02T00:00:00Z' }] };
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
  backend.reply('GET', '/rest/v1/volunteer_roles', [{
    id: 'shift-1', name: 'Marshal', description: null, event_date: '2027-06-05', completion_month: null,
    start_time: null, end_time: null, location: null, positions_total: 2, domain_id: null, signups: [],
  }]);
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

  await page.getByRole('link', { name: 'My events' }).click();
  await expect(page).toHaveTitle(/^My events ·/);
  await page.getByRole('link', { name: 'Club Crit 2027' }).click();

  await expect(page.getByRole('heading', { name: 'Club Crit 2027', level: 1 })).toBeVisible();
  await expect(page.locator('.event-heading .status')).toHaveText('Not open yet');
  const publish = await openStep(page, 'Open signups');
  await expect(publish.getByText('Finish this step first: Add your waiver.')).toBeVisible();
  await expect(publish.getByRole('button', { name: 'Open signups', exact: true }).last()).toBeDisabled();

  const step = await openStep(page, 'Add your waiver');
  const save = step.getByRole('button', { name: 'Save waiver' });
  await expect(save).toBeDisabled();
  await step.getByLabel('Waiver text').fill('I accept the risks of marshalling.');
  await save.click();
  await expect(step.getByRole('alert')).toHaveText('Could not save the waiver. Try again.');
  await save.click();
  await expect(step.getByRole('status')).toHaveText('Waiver saved.');
  await expect(save).toBeDisabled();
  await expect(step.getByText('If you change it, everyone who already signed has to sign again.')).toBeVisible();

  // Opening signups asks first; Not yet sends nothing.
  await openStep(page, 'Open signups');
  const start = publish.locator('#step-panel-open').getByRole('button', { name: 'Open signups' });
  await expect(publish.getByText('Your web address isn’t connected yet, so they can’t find your shifts until you add it.', { exact: false })).toBeVisible();
  await start.click();
  // The buttons swap places and keyboard focus follows, landing on the answer that changes nothing.
  await expect(publish.getByRole('button', { name: 'Not yet' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(start).toBeFocused();
  expect(statusCalls).toEqual([]);
  await start.click();
  await publish.getByRole('button', { name: 'Yes, open signups' }).click();
  await expect(publish.getByRole('alert')).toHaveText('Could not open signups. Try again.');
  await expect(start).toBeFocused();
  await expect(page.locator('.event-heading .status')).toHaveText('Not open yet');
  await start.click();
  await publish.getByRole('button', { name: 'Yes, open signups' }).click();
  await expect(publish.getByRole('status')).toHaveText('Signups are open.');
  await expect(publish.getByRole('status')).toBeFocused();
  await expect(page.locator('.event-heading .status')).toHaveText('Signups open');
  await expect(page.getByRole('heading', { name: 'Signups are open' })).toBeVisible();
  await page.getByRole('button', { name: 'Connect your web address', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your web address' })).toBeVisible();

  await openStep(page, 'Open signups');
  await publish.getByRole('button', { name: 'Close signups' }).click();
  await expect(publish.getByText('Close signups? People who already signed up keep their shifts, but no one new can sign up.')).toBeVisible();
  await publish.getByRole('button', { name: 'Yes, close signups' }).click();
  await expect(publish.getByRole('status')).toHaveText('Signups are closed.');
  await expect(page.locator('.event-heading .status')).toHaveText('Not open yet');
  expect(statusCalls).toEqual([
    { p_event_id: club.id, p_status: 'live' },
    { p_event_id: club.id, p_status: 'live' },
    { p_event_id: club.id, p_status: 'draft' },
  ]);
});

test('someone who does not manage an event sees no event data and no My events link', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer');
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', false);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);

  await expect(page).toHaveURL(signInLanding.volunteer);
  await expect(page.getByRole('link', { name: 'My shifts' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'My events' })).toHaveCount(0);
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
  await expect(page.getByRole('link', { name: 'Shifts' }).last()).toHaveAttribute('href', '#/admin/roles');
  await expect(page.getByLabel('Shift name')).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveCount(0);
  expect(backend.calls('GET', '/rest/v1/event_mail_settings')).toBe(0);
});

test('an owner adds, edits and deletes their event’s teams and shifts, and a shift with signups stays', async ({ page, backend }) => {
  let teams = [{ id: 'team-course', name: 'Course', description: 'Marshals' }];
  let shifts = [{
    id: 'shift-booked', name: 'Booked marshal', description: null, event_date: '2027-06-05', completion_month: null,
    start_time: '08:00:00', end_time: '10:00:00', location: null, positions_total: 2, domain_id: 'team-course', signups: [{ id: 'signup-1', status: 'confirmed', volunteer: { id: 'vol-1', first_name: 'Riley', last_name: 'Rider', email: 'riley@example.invalid', phone: '510-555-0100' } }],
  }];
  const writes = [];
  // The first try at deleting a team, and a shift, fails.
  const failing = new Set(['team', 'shift']);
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
    if (failing.delete('team')) return { body: { code: 'XX000', message: 'boom' }, status: 500 };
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
    if (failing.delete('shift')) return { body: { code: 'XX000', message: 'boom' }, status: 500 };
    writes.push(['delete shift', url.searchParams.get('id')]);
    shifts = shifts.filter((shift) => `eq.${shift.id}` !== url.searchParams.get('id'));
    return { body: null, status: 204 };
  });

  await expect(page).toHaveURL(signInLanding.volunteer);
  await page.goto(`/#/events/${club.id}`);
  await openTab(page, 'Shifts');
  await expect(page.getByText('1 shift in 1 team.')).toBeVisible();
  const shiftList = page.getByRole('region', { name: 'Shifts' });
  const teamList = page.getByRole('region', { name: 'Teams' });
  await expect(shiftList.locator('strong', { hasText: 'Booked marshal' })).toBeVisible();
  await expect(shiftList.getByText(/Course · 2 people needed · 1 signed up/)).toBeVisible();
  await expect(shiftList.getByRole('button', { name: 'Delete Booked marshal' })).toHaveCount(0);

  const toTeams = () => shiftList.getByRole('button', { name: 'Edit teams' }).click();
  const toShifts = () => teamList.getByRole('button', { name: 'Back to shifts' }).click();
  await toTeams();
  await expect(teamList.getByRole('button', { name: 'Back to shifts' })).toBeFocused();
  await teamList.getByLabel('Team name').fill('Course');
  await teamList.getByRole('button', { name: 'Add team' }).click();
  await expect(teamList.getByRole('alert')).toHaveText('Another team in this event already has that name.');
  await teamList.getByLabel('Team name').fill('Start line');
  await teamList.getByRole('button', { name: 'Add team' }).click();
  await expect(teamList.getByRole('status')).toHaveText('Start line was added.');
  await toShifts();
  await expect(page.getByText('1 shift in 2 teams.')).toBeVisible();

  await shiftList.getByRole('button', { name: 'Add a shift' }).click();
  await expect(shiftList.getByLabel('Shift name')).toBeFocused();
  await shiftList.getByLabel('Shift name').fill('Start marshal');
  await shiftList.getByLabel('Date (optional)').fill('2027-06-05');
  await shiftList.getByLabel('Start time').fill('09:00');
  await shiftList.getByLabel('End time').fill('08:00');
  await shiftList.getByLabel('People needed').fill('3');
  await shiftList.getByLabel('Team').selectOption({ label: 'Start line' });
  await shiftList.getByRole('button', { name: 'Add shift' }).click();
  await expect(shiftList.getByRole('alert')).toHaveText('The end time must be after the start time.');
  await shiftList.getByLabel('End time').fill('11:00');
  await shiftList.getByRole('button', { name: 'Add shift' }).click();
  await expect(shiftList.getByRole('status')).toHaveText('Start marshal was added.');
  await expect(shiftList.getByText(/9:00 AM – 11:00 AM · Start line · 3 people needed/)).toBeVisible();

  await shiftList.getByRole('button', { name: 'Edit Start marshal' }).click();
  await expect(shiftList.getByLabel('Start time')).toHaveValue('09:00');
  await shiftList.getByLabel('People needed').fill('4');
  await shiftList.getByRole('button', { name: 'Save shift' }).click();
  await expect(shiftList.getByRole('status')).toHaveText('Start marshal was updated.');
  await expect(shiftList.getByText(/Start line · 4 people needed/)).toBeVisible();

  await toTeams();
  await teamList.getByRole('button', { name: 'Delete Start line' }).click();
  await expect(teamList.getByRole('button', { name: 'Keep Start line' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(teamList.getByRole('button', { name: 'Delete Start line' })).toBeFocused();
  await toShifts();
  await shiftList.getByRole('button', { name: 'Edit Start marshal' }).click();
  await expect(shiftList.getByLabel('Team')).toHaveValue('team-start');
  await toTeams();
  await teamList.getByRole('button', { name: 'Delete Start line' }).click();
  await teamList.getByRole('button', { name: 'Confirm delete Start line' }).click();
  await expect(teamList.getByRole('alert')).toHaveText('Could not delete Start line. Try again.');
  await expect(teamList.getByRole('button', { name: 'Delete Start line' })).toBeFocused();
  await page.keyboard.press('Enter');
  await teamList.getByRole('button', { name: 'Confirm delete Start line' }).click();
  await expect(teamList.getByRole('status')).toHaveText('Start line was deleted. Its shifts no longer have a team.');
  await expect(teamList.getByRole('button', { name: 'Edit Course' })).toBeFocused();
  await toShifts();
  await expect(shiftList.getByLabel('Team')).toHaveValue('');
  await shiftList.getByRole('button', { name: 'Save shift' }).click();
  await expect(shiftList.getByRole('status')).toHaveText('Start marshal was updated.');

  await shiftList.getByRole('button', { name: 'Delete Start marshal' }).click();
  await expect(shiftList.getByRole('button', { name: 'Keep Start marshal' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(shiftList.getByRole('button', { name: 'Delete Start marshal' })).toBeFocused();
  await page.keyboard.press('Enter');
  await shiftList.getByRole('button', { name: 'Confirm delete Start marshal' }).click();
  await expect(shiftList.getByRole('alert')).toHaveText('Could not delete Start marshal. Try again.');
  await expect(shiftList.getByRole('button', { name: 'Delete Start marshal' })).toBeFocused();
  await page.keyboard.press('Enter');
  await shiftList.getByRole('button', { name: 'Confirm delete Start marshal' }).click();
  await expect(shiftList.getByRole('status')).toHaveText('Start marshal was deleted.');
  await expect(shiftList.getByRole('button', { name: /^Edit (?!teams)/ })).toBeFocused();
  await expect(page.getByText('1 shift in 1 team.')).toBeVisible();

  expect(writes).toEqual([
    ['add team', { name: 'Course', description: null, event_id: club.id }],
    ['add team', { name: 'Start line', description: null, event_id: club.id }],
    ['add shift', {
      name: 'Start marshal', event_date: '2027-06-05', start_time: '09:00', end_time: '11:00', location: null,
      positions_total: 3, domain_id: 'team-start', description: null, event_id: club.id,
    }],
    ['edit shift', {
      name: 'Start marshal', start_time: '09:00', end_time: '11:00', location: null,
      positions_total: 4, domain_id: 'team-start', description: null,
    }],
    ['delete team', 'eq.team-start'],
    ['edit shift', {
      name: 'Start marshal', start_time: '09:00', end_time: '11:00', location: null,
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

  await openTab(page, 'Shifts');
  const list = page.getByRole('region', { name: 'Shifts' });
  const editFirst = list.getByRole('button', { name: 'Edit Marshal 1', exact: true });
  await list.getByRole('button', { name: 'Add a shift' }).click();
  await list.getByLabel('Shift name').fill('Half-typed shift');
  await editFirst.click();
  const row = list.getByRole('listitem').first();
  await expect(row.getByRole('group', { name: 'Edit Marshal 1' })).toBeVisible();
  await expect(row.getByLabel('Shift name')).toBeFocused();
  await expect(row.getByLabel('Shift name')).toBeInViewport();
  await expect(list.getByRole('button', { name: 'Add shift', exact: true })).toHaveCount(0);

  await row.getByLabel('Shift name').fill('');
  await row.getByRole('button', { name: 'Save shift' }).click();
  await expect(row.getByRole('alert')).toHaveText('Enter a shift name.');
  await row.getByRole('button', { name: 'Cancel' }).click();
  await expect(editFirst).toBeFocused();
  await expect(list.getByRole('alert')).toHaveCount(0);
  await expect(list.getByLabel('Shift name')).toHaveValue('Half-typed shift');

  // Leaving a changed row asks first; an unchanged one just closes.
  await editFirst.click();
  await row.getByLabel('People needed').fill('5');
  await list.getByRole('button', { name: 'Edit Marshal 2', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Keep editing' }).click();
  await expect(row.getByLabel('People needed')).toHaveValue('5');
  await list.getByRole('button', { name: 'Edit Marshal 2', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard changes' }).click();
  await expect(list.getByRole('group', { name: 'Edit Marshal 2' })).toBeVisible();
  await expect(list.getByLabel('Shift name')).toBeFocused();

  // Search keeps matching rows, and the row being edited.
  await list.getByRole('searchbox', { name: 'Find a shift' }).fill('marshal 13');
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await list.getByRole('button', { name: 'Cancel' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('searchbox', { name: 'Find a shift' }).fill('zebra');
  await expect(list.getByText('No shift matches “zebra”.')).toBeVisible();
  await list.getByRole('searchbox', { name: 'Find a shift' }).fill('');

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

  await list.getByRole('button', { name: 'Edit teams' }).click();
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
  await openTab(page, 'Volunteers');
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
  await roster.getByText('1 shift has no one yet').click();
  await expect(roster.getByRole('listitem').filter({ hasText: /Finish marshal · .* · 2 spots/ })).toBeVisible();
  // The cancelled signup still blocks deleting its shift.
  await openTab(page, 'Shifts');
  await expect(page.getByRole('button', { name: 'Edit Start marshal' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete Start marshal' })).toHaveCount(0);
  await openTab(page, 'Volunteers');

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
  await openTab(page, 'Volunteers');
  const roster = page.getByRole('region', { name: 'Volunteers' });
  await expect(roster.getByText('1 of 2 spots filled.')).toBeVisible();
  await roster.getByRole('button', { name: 'Remove Riley Rider from Start marshal' }).click();
  await expect(roster.getByRole('button', { name: 'Keep' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(roster.getByRole('button', { name: 'Remove Riley Rider from Start marshal' })).toBeFocused();
  expect(backend.calls('PATCH', '/rest/v1/signups')).toBe(0);

  await roster.getByRole('button', { name: 'Remove Riley Rider from Start marshal' }).click();
  await roster.getByRole('button', { name: 'Confirm remove Riley Rider' }).click();
  await expect(roster.getByRole('alert')).toHaveText('Could not remove Riley Rider. Try again.');
  await expect(roster.getByRole('button', { name: 'Remove Riley Rider from Start marshal' })).toBeFocused();
  await expect(roster.getByText('Riley Rider', { exact: true })).toBeVisible();

  await roster.getByRole('button', { name: 'Remove Riley Rider from Start marshal' }).click();
  await roster.getByRole('button', { name: 'Confirm remove Riley Rider' }).click();
  await expect(roster.getByRole('status')).toHaveText('Riley Rider was removed from Start marshal.');
  await expect(roster.getByRole('status')).toBeFocused();
  await expect(roster.getByText('No one yet. People appear here once they sign up.')).toBeVisible();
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
  const section = await openStep(page, 'Connect your web address');
  await section.getByLabel('Your web address').fill('volunteer.berkeleyomnium.com');
  await section.getByRole('button', { name: 'Connect address' }).click();
  await expect(section.getByRole('alert')).toHaveText('That domain belongs to Berkeley Omnium or our hosting. Use your club’s own domain.');

  await section.getByLabel('Your web address').fill('https://Volunteer.Club.Example/');
  await section.getByRole('button', { name: 'Connect address' }).click();
  await expect(section.getByRole('status')).toHaveText('volunteer.club.example isn’t pointing at the site yet. Set the records below, then check again.');
  await expect(section.getByText('Not finished', { exact: true })).toBeVisible();
  const rows = section.getByRole('row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toHaveText(/CNAME\s*volunteer\s*abc\.vercel-dns-017\.com/);
  await expect(rows.nth(2)).toHaveText(/TXT\s*_vercel\s*vc-domain-verify=abc/);

  await section.getByRole('button', { name: 'Check again' }).click();
  await expect(section.getByRole('status')).toHaveText('volunteer.club.example is connected.');
  await expect(section.getByText('Connected', { exact: true })).toBeVisible();
  await expect(section.getByRole('table')).toHaveCount(0);

  await section.getByRole('button', { name: 'Disconnect' }).click();
  await expect(section.getByRole('button', { name: 'Keep address' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(section.getByRole('button', { name: 'Disconnect' })).toBeFocused();
  await section.getByRole('button', { name: 'Disconnect' }).click();
  await section.getByRole('button', { name: 'Confirm disconnect volunteer.club.example' }).click();
  await expect(section.getByRole('status')).toHaveText('The web address was disconnected.');
  await expect(section.getByRole('status')).toBeFocused();
  await expect(section.getByLabel('Your web address')).toHaveValue('');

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
  const section = await openStep(page, 'Replies to your email');
  await expect(section.getByText('Leave it blank to send replies to the event owner.', { exact: false })).toBeVisible();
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
  await openTab(page, 'Email');
  const section = page.getByRole('region', { name: 'Email your volunteers' });
  await expect(section.getByText('2 volunteers will get this.')).toBeVisible();
  const sendButton = section.getByRole('button', { name: 'Send email' });
  await expect(sendButton).toBeDisabled();

  await section.getByLabel('Send to').selectOption(shifts[0].id);
  await expect(section.getByText('1 volunteer will get this.')).toBeVisible();
  await section.getByLabel('Subject').fill('Course walk');
  await section.getByLabel('Message').fill('Meet at the start <8am>.\n\nThanks!');
  await sendButton.click();
  await expect(section.getByText('Send “Course walk” to 1 volunteer (Start marshal)?')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sendButton).toBeFocused();
  expect(sends).toHaveLength(0);

  await sendButton.click();
  await section.getByRole('button', { name: 'Confirm send' }).click();
  await expect(section.getByRole('alert')).toHaveText('Some messages weren’t sent. Send again; nobody gets it twice.');
  await expect(sendButton).toBeFocused();
  await sendButton.click();
  await section.getByRole('button', { name: 'Confirm send' }).click();
  await expect(section.getByRole('status')).toHaveText('Sent to 1 volunteer.');
  await expect(section.getByRole('status')).toBeFocused();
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
  const section = await openStep(page, 'Choose leaders');
  await expect(section.getByText('No leaders yet.')).toBeVisible();
  const save = section.getByRole('button', { name: 'Save leader' });
  await expect(section.getByLabel('Leader’s email')).toBeDisabled();

  await section.getByLabel('Team or shift').selectOption(`team:${team.id}`);
  await section.getByLabel('Leader’s email').fill('ada@example.invalid');
  await expect(section.getByLabel('Email them an invitation')).toBeChecked();
  await save.click();
  await expect(section.getByText('ada@example.invalid will lead Course and see its confirmed volunteers’ details, emergency contacts included. They’ll get an invitation email.')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(save).toBeFocused();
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
  await expect(save).toBeFocused();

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
  await expect(section.getByRole('status')).toBeFocused();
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
  await openTab(page, 'Volunteers');
  const roster = page.getByRole('region', { name: 'Volunteers' });
  await expect(roster.getByRole('alert')).toHaveText('Emergency contacts couldn’t be loaded. Reload the page to try again.');
  await expect(roster.getByText('Riley Rider', { exact: true })).toBeVisible();
  await expect(roster.getByText('No emergency contact given')).toHaveCount(0);
});

test('an owner runs a finished event again, and last year’s address moves when signups open', async ({ page, backend }) => {
  const oldEvent = { ...club, name: 'Club Crit 2020', status: 'live', race_day: '2020-04-18', shifts_checked_at: '2020-01-01T00:00:00Z', domain: 'crit.club.example', domain_status: 'connected', domain_dns: [], repeat_of: null };
  const newEvent = {
    id: '00000000-0000-4000-8000-0000000000f2', name: 'Club Crit 2098', status: 'draft', race_day: '2098-04-19', shifts_checked_at: null, domain: null, domain_status: 'none', domain_dns: [],
    repeat_of: club.id,
  };
  const shift = (id, event_date) => ({
    id, name: 'Marshal', description: null, event_date, completion_month: null, start_time: '08:00:00', end_time: '10:00:00', location: null, positions_total: 2, domain_id: null, signups: [],
  });
  const calls = [];
  let created = false;
  backend.reply('GET', '/rest/v1/event_owners', [{ event_id: club.id }]);
  await signInFixture(page, backend, 'volunteer');
  await expect(page).toHaveURL(signInLanding.volunteer);
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/waiver_settings', [{ waiver_text: 'Club waiver', version: 1, updated_at: '2020-01-01T00:00:00Z' }]);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.handle('GET', '/rest/v1/events', (_request, url) => {
    // The hosted API refuses to embed an event in itself this way.
    if (url.searchParams.get('select')?.includes('repeat_of(')) return { status: 400, body: { code: 'PGRST200', message: 'no relationship' } };
    if (url.searchParams.get('repeat_of')) return { body: created ? [{ id: newEvent.id, name: newEvent.name }] : [] };
    if (url.searchParams.get('id')) return { body: [url.searchParams.get('id') === `eq.${newEvent.id}` ? newEvent : oldEvent] };
    return { body: created ? [{ ...oldEvent, volunteer_roles: [] }, { ...newEvent, volunteer_roles: [{ event_date: '2098-04-19' }] }] : [{ ...oldEvent, volunteer_roles: [] }] };
  });
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => ({ body: url.searchParams.get('event_id') === `eq.${newEvent.id}` ? [shift('n1', '2098-04-19')] : [shift('o1', '2020-04-18')] }));
  backend.handle('POST', '/rest/v1/rpc/repeat_event', (request) => {
    calls.push(request.postDataJSON());
    if (calls.length === 1) return { status: 500, body: { code: 'XX000', message: 'boom' } };
    created = true;
    return { body: newEvent.id };
  });
  backend.reply('POST', '/rest/v1/rpc/mark_event_shifts_checked', '2098-01-02T00:00:00Z');
  backend.reply('POST', '/rest/v1/rpc/set_event_status', 'live');

  await page.goto('/#/events');
  const row = (name) => page.getByRole('main').getByRole('listitem').filter({ hasText: name });
  await expect(row('Club Crit 2020')).toContainText('Finished');
  await page.getByRole('link', { name: 'Club Crit 2020' }).click();
  await expect(page.getByRole('heading', { name: 'Club Crit 2020 is over' })).toBeVisible();
  const form = page.getByRole('form', { name: 'Run it again' });
  // The race day starts on the same weekday, a Saturday, in a year still to come, and the name follows it.
  const day = await form.getByLabel('First race day').inputValue();
  expect(new Date(`${day}T12:00:00Z`).getUTCDay()).toBe(6);
  expect(Date.parse(day)).toBeGreaterThan(Date.now());
  await expect(form.getByLabel('Name')).toHaveValue(`Club Crit ${day.slice(0, 4)}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await form.getByLabel('First race day').fill('2021-04-17');
  await form.getByLabel('Name').fill('Club Crit 2098');
  await form.evaluate((element) => { element.noValidate = true; });
  const create = form.getByRole('button', { name: 'Create the new event' });
  await create.click();
  await expect(form.getByRole('alert')).toHaveText('Enter a race day that is still to come.');
  expect(calls).toEqual([]);
  await form.getByLabel('First race day').fill('2098-04-19');
  await create.click();
  await expect(form.getByRole('alert')).toHaveText('Could not create the event. Nothing was copied. Try again.');
  await create.click();

  // The same page now shows the new event, with only the shifts left to look at.
  await expect(page).toHaveURL(new RegExp(`#/events/${newEvent.id}$`));
  expect(calls[1]).toEqual({ p_event_id: club.id, p_name: 'Club Crit 2098', p_race_day: '2098-04-19' });
  await expect(page.getByRole('heading', { name: 'Club Crit 2098', level: 1 })).toBeVisible();
  await expect(page.getByText('3 of 6 done.', { exact: false })).toBeVisible();
  await expect(page.getByText('Copied from Club Crit 2020. Read it through')).toBeVisible();
  const address = await openStep(page, 'Connect your web address');
  await expect(address.getByText('crit.club.example still shows Club Crit 2020.', { exact: false })).toBeVisible();
  const shiftsStep = await openStep(page, 'Check your shifts');
  await shiftsStep.getByRole('button', { name: 'They look right' }).click();
  // Signups are the only step left, so it opens by itself.
  const open = page.getByRole('region', { name: 'Open signups' });
  await expect(open.getByText('crit.club.example will show this event from then on.', { exact: false })).toBeVisible();
  await open.getByRole('button', { name: 'Open signups' }).last().click();
  await open.getByRole('button', { name: 'Yes, open signups' }).click();
  await expect(page.getByRole('heading', { name: 'Signups are open' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'crit.club.example' })).toHaveAttribute('href', 'https://crit.club.example');

  // Going back to last year's event points to the new one instead of offering another copy.
  await page.goto(`/#/events/${club.id}`);
  await expect(page.getByRole('link', { name: 'Club Crit 2098' })).toHaveAttribute('href', `#/events/${newEvent.id}`);
  await expect(page.getByRole('form', { name: 'Run it again' })).toHaveCount(0);
});

test('an owner moves every shift to their race day, checks them, and is told what is left', async ({ page, backend }) => {
  const shift = (id, name, event_date, fields = {}) => ({
    id, name, description: null, event_date, completion_month: null, start_time: '08:00:00', end_time: '10:00:00',
    location: null, positions_total: 2, domain_id: null, signups: [], ...fields,
  });
  let shifts = [
    shift('s1', 'Barrier setup', '2098-04-18'),
    shift('s2', 'BHRR marshal', '2098-04-19'),
    shift('s3', 'BSC marshal', '2098-04-20', { signups: [{ id: 'x1', status: 'confirmed', volunteer: { id: 'v1', first_name: 'Riley', last_name: 'Rider', email: 'riley@example.invalid', phone: null } }] }),
    shift('s4', 'BSC finish', '2098-04-20'),
    shift('s5', 'Poster run', null),
  ];
  const moves = [];
  await signInFixture(page, backend, 'volunteer');
  await expect(page).toHaveURL(signInLanding.volunteer);
  backend.reply('GET', '/rest/v1/event_mail_settings', []);
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [{ ...club, race_day: null, shifts_checked_at: null }]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  // Holding the list back leaves the old dates on screen after the move.
  let reload = Promise.resolve();
  let showNewDates;
  backend.handle('GET', '/rest/v1/volunteer_roles', async () => {
    await reload;
    return { body: shifts };
  });
  const saved = [];
  backend.handle('PATCH', '/rest/v1/volunteer_roles', (request) => {
    saved.push(request.postDataJSON());
    return { status: 204 };
  });
  backend.handle('POST', '/rest/v1/rpc/move_event_shifts', (request) => {
    moves.push(request.postDataJSON());
    if (moves.length === 1) return { status: 500, body: { code: 'XX000', message: 'boom' } };
    reload = new Promise((resolve) => (showNewDates = resolve));
    shifts = shifts.map((row) => ({ ...row, event_date: { '2098-04-18': '2098-05-02', '2098-04-19': '2098-05-03', '2098-04-20': '2098-05-04' }[row.event_date] ?? null }));
    return { body: 4 };
  });
  backend.reply('POST', '/rest/v1/rpc/mark_event_shifts_checked', '2098-01-02T00:00:00Z');

  await page.goto(`/#/events/${club.id}`);
  await expect(page.getByText('0 of 6 done.', { exact: false })).toBeVisible();
  // The first step is already open, and the race day is read from the shifts that name their race.
  const dates = page.getByRole('region', { name: 'Set your race day' });
  await expect(dates.getByLabel('First race day in the shifts now')).toHaveValue('2098-04-19');
  await dates.getByRole('button', { name: 'Save race day' }).click();
  await expect(dates.getByRole('alert')).toHaveText('Enter your first race day.');
  await dates.getByLabel('Your first race day').fill('2020-04-19');
  await dates.getByRole('button', { name: /^Move/ }).click();
  await expect(dates.getByRole('alert')).toHaveText('That day has passed. Enter your next race day.');
  expect(moves).toEqual([]);

  await dates.getByLabel('Your first race day').fill('2098-05-04');
  await expect(dates.getByText('Saturday shifts will be on a Sunday.')).toBeVisible();
  await dates.getByLabel('Your first race day').fill('2098-05-03');
  await expect(dates.getByText('4 shifts will move')).toBeVisible();
  await expect(dates.getByText('Now: Friday, April 18, 2098 to Sunday, April 20, 2098')).toBeVisible();
  await expect(dates.getByText('New: Friday, May 2, 2098 to Sunday, May 4, 2098')).toBeVisible();
  await expect(dates.getByText('1 shift without a date stays that way.')).toBeVisible();
  await expect(dates.getByText(/shifts will be on a/)).toHaveCount(0);

  // An unsaved new shift and a shift being edited are left open on the Shifts tab.
  await openTab(page, 'Shifts');
  await page.getByRole('button', { name: 'Add a shift' }).click();
  await page.getByLabel('Shift name').fill('Water table');
  await page.getByLabel('Date (optional)').fill('2098-04-18');
  await page.getByRole('button', { name: 'Edit BHRR marshal' }).click();
  await page.getByLabel('People needed').fill('5');
  await openTab(page, 'Setup');

  const move = dates.getByRole('button', { name: 'Move 4 shifts' });
  const check = page.getByRole('dialog', { name: 'Move 4 shifts?' });
  await move.click();
  await expect(check).toContainText('1 volunteer has already signed up. They aren’t told about the new dates, so email them afterward.');
  await check.getByRole('button', { name: 'Cancel' }).click();
  expect(moves).toEqual([]);
  await move.click();
  await check.getByRole('button', { name: 'Move 4 shifts' }).click();
  await expect(dates.getByRole('alert')).toHaveText('Could not save your race day, so no shifts moved. Try again.');
  await move.click();
  await check.getByRole('button', { name: 'Move 4 shifts' }).click();
  await expect(dates.getByRole('status')).toHaveText('4 shifts moved. Your first race day is Saturday, May 3, 2098.');
  await expect(page.getByText('1 of 6 done.', { exact: false })).toBeVisible();
  expect(moves[1]).toEqual({ p_event_id: club.id, p_from: '2098-04-19', p_to: '2098-05-03' });
  await expect(dates.getByLabel('First race day in the shifts now')).toHaveCount(0);

  // A shift saved before the list reloads doesn't get its old date back.
  await openTab(page, 'Shifts');
  await expect(page.getByLabel('Date (optional)')).toHaveValue('2098-04-19');
  await page.getByRole('button', { name: 'Save shift' }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ name: 'BHRR marshal', positions_total: 5 });
  expect(saved[0]).not.toHaveProperty('event_date');
  await page.getByRole('button', { name: 'Edit BSC finish' }).click();
  await page.getByLabel('Location (optional)').fill('Finish');
  showNewDates();
  // Both open forms are kept, with their dates moved like the rest.
  await expect(page.getByLabel('Date (optional)')).toHaveValue('2098-05-04');
  await expect(page.getByLabel('Location (optional)')).toHaveValue('Finish');
  await page.getByRole('button', { name: 'Save shift' }).click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).not.toHaveProperty('event_date');
  await expect(page.getByLabel('Shift name')).toHaveValue('Water table');
  await expect(page.getByLabel('Date (optional)')).toHaveValue('2098-05-02');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await openTab(page, 'Setup');

  await dates.getByRole('button', { name: 'Next: Check your shifts' }).click();
  const checkShifts = page.getByRole('region', { name: 'Check your shifts' });
  await expect(checkShifts.getByRole('button', { name: /^Check your shifts/ })).toBeFocused();
  await checkShifts.getByRole('button', { name: 'See the shifts' }).click();
  await expect(page.getByRole('tab', { name: 'Shifts' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Sat, May 3' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No date yet' })).toBeVisible();
  await expect(page.getByLabel('Shift name')).toHaveCount(0);

  // Arrow keys move between tabs, and a reload comes back to the open one.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Volunteers' })).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Volunteers' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/events/${club.id}\\?tab=volunteers$`));
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Volunteers' })).toHaveAttribute('aria-selected', 'true');
  await openTab(page, 'Setup');
  await openStep(page, 'Check your shifts');
  await checkShifts.getByRole('button', { name: 'They look right' }).click();
  await expect(checkShifts.getByRole('button', { name: /Done/ })).toHaveAttribute('aria-expanded', 'false');
  expect(backend.calls('POST', '/rest/v1/rpc/mark_event_shifts_checked')).toBe(1);
  const open = await openStep(page, 'Open signups');
  await expect(open.getByText('Finish these steps first: Set your race day, Add your waiver.')).toBeVisible();
});
