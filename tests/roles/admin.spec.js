import { readFile } from 'node:fs/promises';
import { test, expect, fixtureSession, profile, role, signInFixture } from '../helpers/browser.js';

const roles = '/rest/v1/volunteer_roles';
const domains = '/rest/v1/volunteer_leader_domains';

function mockAdminReads(backend) {
  backend.reply('GET', '/rest/v1/profiles', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', domains, []);
  backend.reply('GET', roles, []);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
}

test('admin dashboard follows the theme and opens the new role form', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.reply('GET', roles, [role]);
  await page.goto('/#/admin');
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  const themeToggle = page.getByRole('button', { name: 'Switch to light mode' });
  await expect(page.locator('.admin-dashboard .panel').first()).toHaveCSS('background-color', 'rgb(27, 30, 36)');
  await themeToggle.click();
  await expect(page.locator('.admin-dashboard .panel').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.getByRole('link', { name: /create shift/i }).click();
  await expect(page.getByRole('heading', { name: 'Create a shift' })).toBeVisible();
});

test('dashboard staffing shortcuts open and focus only the selected roster', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);

  const upcoming = {
    ...role,
    id: '00000000-0000-4000-8000-000000000099',
    name: 'Fixture upcoming shift',
    event_date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
  };
  backend.reply('GET', roles, [{ ...role, critical_positions_required: 2 }, upcoming]);
  const rosterQueries = [];
  backend.handle('GET', '/rest/v1/signups', (_, url) => {
    rosterQueries.push(url.searchParams.get('role_id'));
    expect(url.searchParams.get('role_id')).toBe(`eq.${role.id}`);
    expect(url.searchParams.get('status')).toBe('eq.confirmed');
    return { body: [] };
  });

  // Sign-in already opened the dashboard with empty data; leave and return to load the fixtures.
  await page.goto('/#/my-signups');
  await page.goto('/#/admin');
  const urgent = page.getByRole('region', { name: 'Fill these first' });
  await expect(urgent.getByRole('link', { name: new RegExp(upcoming.name) })).toBeVisible();
  await urgent.getByRole('link', { name: new RegExp(role.name) }).click();
  await expect(page).toHaveURL(`/#/admin/roles?roster=${role.id}`);
  const selected = page.getByRole('button', { name: new RegExp(role.name) });
  await expect(selected).toHaveAttribute('aria-expanded', 'true');
  await expect(selected).toBeFocused();
  await expect(page.getByRole('button', { name: new RegExp(upcoming.name) })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText('No volunteers yet.')).toBeVisible();
  await expect.poll(() => rosterQueries).toEqual([`eq.${role.id}`]);
});

test('dashboard waiver shortcut selects eligible recipients without starting a send', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  const confirmed = { ...profile, signups: [{ status: 'confirmed', role }], waivers: [] };
  backend.reply('GET', '/rest/v1/profiles', [
    confirmed,
    {
      ...confirmed,
      id: '00000000-0000-4000-8000-000000000099',
      email: 'signed@example.invalid',
      waivers: [{ waiver_version: 1, declared_minor: false, age_assessment_date: '2020-01-01' }],
    },
  ]);
  backend.reply('GET', '/rest/v1/email_digest_settings', { admin_daily_volunteer_summary_enabled: true });

  // Sign-in already opened the dashboard with empty data; leave and return to load the fixtures.
  await page.goto('/#/my-signups');
  await page.goto('/#/admin');
  await page.getByRole('link', { name: 'Send reminder', exact: true }).click();
  await expect(page.getByRole('radio', { name: /haven't signed the current waiver/ })).toBeChecked();
  const picker = page.getByLabel('Waiver reminder recipients');
  await expect(picker.getByRole('option')).toHaveCount(2);
  await expect(picker.getByRole('option', { name: /volunteer@example.invalid/ })).toBeAttached();
  await expect(page.getByLabel('Subject')).toHaveValue('');
  await page.getByRole('button', { name: 'Send Email to 1 Recipient' }).click();
  await expect(page.getByText('Subject and body are required')).toBeVisible();
  // The template names the event with the year set on Website messages.
  backend.reply('GET', '/rest/v1/website_messages', { event_year: 2027 });
  await page.getByRole('button', { name: 'Use waiver reminder template' }).click();
  await expect(page.getByLabel('Subject')).toHaveValue('Action required: Sign the volunteer waiver for the 2027 Berkeley Omnium');
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(/volunteer at the 2027 Berkeley Omnium/);
  expect(backend.calls('POST', '/functions/v1/send-magic-link')).toBe(0);
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(0);
});

test('Berkeley Omnium’s volunteer lists leave out shifts and volunteers from other clubs’ events', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  const clubShift = { ...role, id: 'fixture-club-shift', name: 'Club marshal', event_id: '00000000-0000-4000-8000-0000000000c6' };
  backend.reply('GET', '/rest/v1/profiles', [
    { ...profile, signups: [{ status: 'confirmed', role }], waivers: [] },
    {
      ...profile,
      id: 'fixture-club-only',
      first_name: 'Clubonly',
      email: 'club-only@example.invalid',
      signups: [{ status: 'confirmed', role: clubShift }],
      waivers: [],
    },
    {
      ...profile,
      id: 'fixture-both-events',
      first_name: 'Both',
      email: 'both@example.invalid',
      signups: [{ status: 'confirmed', role }, { status: 'confirmed', role: clubShift }],
      waivers: [],
    },
  ]);
  backend.reply('GET', '/rest/v1/email_digest_settings', { admin_daily_volunteer_summary_enabled: true });

  await page.goto('/#/admin/communications?recipient=waiver_unsigned');
  await expect(page.getByRole('radio', { name: /All Volunteers \(2\)/ })).toBeAttached();
  const picker = page.getByLabel('Waiver reminder recipients');
  await expect(picker.getByRole('option', { name: /both@example.invalid/ })).toBeAttached();
  await expect(picker.getByRole('option', { name: /club-only@example.invalid/ })).toHaveCount(0);

  await page.goto('/#/admin/volunteers');
  await expect(page.getByRole('button', { name: /^Both Volunteer/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Clubonly/ })).toHaveCount(0);
  await expect(page.getByText('Club marshal')).toHaveCount(0);
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(0);
});

test('admin updates the event year and publishes website messages', async ({ page, backend }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T20:00:00Z'));
  const endpoint = '/rest/v1/website_messages';
  let published = {
    event_year: 2026,
    opportunities_message: 'Help fill critical shifts for {year}.',
    homepage_thanks: 'Thank you for volunteering in {year}.',
    onboarding_title: 'Welcome to the {year} Berkeley Omnium!',
    onboarding_message: 'Thank you for joining.',
    revision: 1,
  };
  backend.handle('GET', endpoint, () => ({ body: published }));
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.reply('GET', '/rest/v1/email_digest_settings', [{ admin_daily_volunteer_summary_enabled: true }]);
  await page.getByRole('link', { name: 'Communications' }).click();
  await page.getByRole('link', { name: 'edit website messages' }).click();
  await expect(page.getByRole('heading', { name: 'Website Messages' })).toBeVisible();

  const year = page.getByLabel('Event year');
  const banner = page.getByLabel('Volunteer shifts banner');
  await expect(year).toHaveValue('2026');
  await year.fill('2027');
  await banner.fill('Join our {year} crew. <strong>Thank you!</strong>');
  await page.getByLabel('Homepage thank-you').fill('Your {year} shift helps East Bay riders.');
  await page.getByLabel('New volunteer welcome heading').fill('Welcome, {year} volunteers!');
  await page.getByLabel('New volunteer welcome message').fill('Thank you for joining in {year}.');

  const publish = page.getByRole('button', { name: 'Publish messages' });
  backend.reply('PATCH', endpoint, { message: 'Fixture temporary failure' }, 503);
  await publish.click();
  await expect(page.getByRole('alert')).toContainText('Your edits are still here');
  await expect(year).toHaveValue('2027');

  backend.handle('PATCH', endpoint, (request, url) => {
    expect(url.searchParams.get('revision')).toBe('eq.1');
    const edits = request.postDataJSON();
    expect(edits).toEqual({
      event_year: 2027,
      opportunities_message: 'Join our {year} crew. <strong>Thank you!</strong>',
      homepage_thanks: 'Your {year} shift helps East Bay riders.',
      onboarding_title: 'Welcome, {year} volunteers!',
      onboarding_message: 'Thank you for joining in {year}.',
    });
    published = { ...edits, revision: 2 };
    return { body: published };
  });
  await publish.click();
  await expect(page.getByRole('status')).toContainText('Website messages published.');
  backend.reply('PATCH', endpoint, null);
  await publish.click();
  await expect(page.getByRole('alert')).toContainText('messages have changed since you opened this page');

  backend.reply('POST', '/auth/v1/logout', {});
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await page.goto('/#/');
  await expect(page.getByText('Your 2027 shift helps East Bay riders.')).toBeVisible();
  await expect(page.getByText('Proceeds go to East Bay high school teams in NICA, the National Interscholastic Cycling Association.')).toBeVisible();

  backend.reply('GET', roles, [{ ...role, critical_positions_required: 1 }]);
  await page.goto('/#/volunteer');
  const spotlight = page.getByRole('region', { name: 'Shifts that need people' });
  await expect(spotlight.getByText('Join our 2027 crew. <strong>Thank you!</strong>', { exact: true })).toBeVisible();

  published = { ...published, opportunities_message: '' };
  await page.reload();
  await expect(spotlight.getByText('Join our 2027 crew.', { exact: false })).toHaveCount(0);
  await expect(spotlight.getByRole('heading', { name: role.name })).toBeVisible();
});

test('admin previews and starts the 2027 roster while keeping staff and returning volunteers', async ({ page, backend }) => {
  const seasonEndpoint = '/rest/v1/volunteer_season';
  const previewEndpoint = '/rest/v1/rpc/preview_volunteer_season';
  const oldShift = { ...role, event_date: '2026-04-19' };
  const newShift = { ...role, event_date: '2027-04-17' };
  const oldSignup = { id: 'past-assignment', status: 'confirmed', role: oldShift };
  const currentSignup = { id: 'new-assignment', status: 'confirmed', role: newShift };
  let activeYear = null;
  let archivedSignupList = [oldSignup];
  backend.handle('GET', seasonEndpoint, () => ({ body: [{ active_year: activeYear }] }));
  backend.handle('POST', previewEndpoint, (request) => {
    expect(request.postDataJSON()).toEqual({ p_active_year: 2027 });
    return { body: { archived_shifts: 1, inactive_volunteers: 1, retained_staff: 2 } };
  });
  backend.handle('PATCH', seasonEndpoint, (request, url) => {
    expect(url.searchParams.get('active_year')).toBe('is.null');
    expect(request.postDataJSON()).toEqual({ active_year: 2027 });
    activeYear = 2027;
    return { body: { active_year: activeYear } };
  });
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.handle('GET', '/rest/v1/profiles', () => ({ body: [
    { ...profile, role: 'admin' },
    { ...profile, id: 'archived', first_name: 'Prior', last_name: 'Volunteer', email: 'prior@example.invalid', signups: archivedSignupList },
    { ...profile, id: 'returning', first_name: 'Returning', last_name: 'Volunteer', email: 'returning@example.invalid', signups: [oldSignup, currentSignup] },
    { ...profile, id: 'leader', role: 'volunteer_leader', first_name: 'Kept', last_name: 'Leader', email: 'leader@example.invalid', signups: [oldSignup] },
  ] }));
  backend.reply('GET', '/rest/v1/email_digest_settings', [{ admin_daily_volunteer_summary_enabled: true }]);

  await page.getByRole('link', { name: 'Users', exact: true }).click();
  const priorVolunteer = page.getByRole('button', { name: /^Prior Volunteer/ });
  await expect(priorVolunteer).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('link', { name: 'Start a new season' }).click();
  await page.getByLabel('New roster year').fill('2027');
  await page.getByRole('button', { name: 'Preview rollover' }).click();
  await expect(page.getByRole('region', { name: 'Preview for 2027' })).toContainText('1 regular volunteer moves');
  const start = page.getByRole('button', { name: 'Start 2027 roster' });
  await expect(start).toBeDisabled();
  expect(backend.calls('PATCH', seasonEndpoint)).toBe(0);
  await page.getByLabel('Confirm the roster rollover to 2027').check();
  await start.click();
  await expect(page.getByRole('status')).toContainText('starts in 2027');
  expect(backend.calls('PATCH', seasonEndpoint)).toBe(1);

  await page.getByRole('link', { name: 'Back to Users' }).click();
  await expect(page.getByText('3 volunteers in the 2027 season.')).toBeVisible();
  await expect(priorVolunteer).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Returning Volunteer/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Kept Leader/ })).toBeVisible();
  await page.getByLabel('Past seasons').check();
  await expect(priorVolunteer).toBeVisible();

  await page.getByRole('link', { name: 'Communications', exact: true }).click();
  await expect(page.getByText('All Volunteers (3)', { exact: true })).toBeVisible();
  activeYear = 2028;
  await page.getByLabel('Subject').fill('Fixture notice');
  await page.getByLabel('Message', { exact: true }).fill('Fixture body');
  await page.getByRole('button', { name: 'Send Email to 3 Recipients' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send to 3 people' }).click();
  await expect(page.getByText('The roster year changed. Reload Communications to review the current recipients.')).toBeVisible();
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(0);
  activeYear = 2027;


  archivedSignupList = [oldSignup, currentSignup];
  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await expect(priorVolunteer).toBeVisible();
});

test('admin copies last season’s shifts to the same weekend next year, with editable dates', async ({ page, backend }) => {
  const shift = (id, name, fields) => ({
    id: `00000000-0000-4000-8000-0000000002${id}`, name, description: `${name} duties`, start_time: '08:00:00', end_time: '10:00:00',
    location: 'Grizzly Peak', positions_total: 2, leader_id: 'leader-1', domain_id: 'domain-1', created_by: 'old-admin',
    created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:00Z', event_date: null, completion_month: null, ...fields,
  });
  const lastSeason = [
    shift('01', 'New Year ride marshal', { event_date: '2026-01-01' }),
    shift('02', 'Registration', { event_date: '2026-06-13' }),
    shift('03', 'Course marshal', { event_date: '2026-06-13', domain_id: 'domain-2', leader_id: null }),
    shift('04', 'Takedown', { event_date: '2026-06-14' }),
    shift('05', 'Source hay bales', { completion_month: '2026-05-01', start_time: null, end_time: null }),
  ];
  const alreadyCopied = [shift('10', 'Takedown', { event_date: '2027-06-13' })];
  const inserted = [];
  const copyEndpoint = '/rest/v1/rpc/copy_volunteer_shifts';
  backend.handle('GET', roles, (request, url) => {
    // The latest shift that already happened sets the default season to copy.
    if (url.searchParams.get('limit') === '1') return { body: [{ event_date: '2026-06-14' }] };
    const filter = url.searchParams.get('or') ?? '';
    return { body: filter.includes('2026-01-01') ? lastSeason : [...alreadyCopied, ...inserted] };
  });
  backend.handle('POST', copyEndpoint, (request) => {
    const rows = request.postDataJSON().p_shifts;
    inserted.push(...rows);
    return { body: rows.length };
  });
  // Rolling over first must not change which season is offered for copying.
  backend.reply('GET', '/rest/v1/volunteer_season', [{ active_year: 2027 }]);

  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  await page.goto('/#/admin/volunteers/season');
  await expect(page.getByLabel('Copy shifts from')).toHaveValue('2026');
  await page.getByRole('button', { name: 'Load shifts' }).click();

  const plan = page.getByRole('region', { name: 'Copy 2026 shifts to 2027' });
  const saturday = plan.getByLabel(/New date for Saturday, June 13, 2026 \(2 shifts\)/);
  const sunday = plan.getByLabel(/New date for Sunday, June 14, 2026 \(1 shift\)/);
  await expect(saturday).toHaveValue('2027-06-12');
  await expect(sunday).toHaveValue('2027-06-13');
  // 52 weeks after Jan 1 is still in the same year, so the default moves one more week.
  await expect(plan.getByLabel(/New date for Thursday, January 1, 2026/)).toHaveValue('2027-01-07');
  await expect(plan).toContainText('4 shifts will be created.');
  await expect(plan).toContainText('1 already exists in 2027 and will be skipped.');
  await expect(plan).toContainText('Month-only shifts keep their month in 2027.');

  await saturday.fill('2026-06-20');
  await expect(plan.getByText('Choose a date in 2027.')).toBeVisible();
  await expect(saturday).toHaveAttribute('aria-invalid', 'true');
  await saturday.fill('2027-06-19');
  await expect(plan.getByText('Choose a date in 2027.')).toHaveCount(0);

  const copy = plan.getByRole('button', { name: 'Copy 4 shifts' });
  await expect(copy).toBeDisabled();
  expect(backend.calls('POST', copyEndpoint)).toBe(0);
  await plan.getByLabel('Confirm copying 4 shifts to 2027').check();
  await copy.click();
  await expect(page.getByRole('status')).toContainText('Copied 4 shifts to 2027.');
  expect(backend.calls('POST', copyEndpoint)).toBe(1);

  expect(inserted.map(({ name, event_date, completion_month }) => [name, event_date, completion_month])).toEqual([
    ['New Year ride marshal', '2027-01-07', null],
    ['Registration', '2027-06-19', null],
    ['Course marshal', '2027-06-19', null],
    ['Source hay bales', null, '2027-05-01'],
  ]);
  expect(inserted[1]).toMatchObject({ leader_id: 'leader-1', domain_id: 'domain-1', start_time: '08:00:00', positions_total: 2, location: 'Grizzly Peak' });
  expect(inserted[2]).toMatchObject({ leader_id: null, domain_id: 'domain-2' });
  for (const row of inserted) {
    for (const field of ['id', 'created_at', 'updated_at', 'created_by']) expect(row).not.toHaveProperty(field);
  }

  // Copying again finds every shift already in 2027 and creates nothing.
  await expect(plan).toContainText('0 shifts will be created.');
  await expect(plan).toContainText('5 already exist in 2027 and will be skipped.');
  await expect(plan.getByRole('button', { name: /Copy \d+ shift/ })).toHaveCount(0);
});

test('admin finds past assignments across active and archived volunteers', async ({ page, backend }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T20:00:00Z'));
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.reply('GET', '/rest/v1/volunteer_season', [{ active_year: 2027 }]);

  const pastShift = { ...role, id: '00000000-0000-4000-8000-000000000101', event_date: '2026-04-19' };
  const currentShift = { ...role, event_date: '2027-04-17' };
  const past = { id: 'past-assignment', role_id: pastShift.id, status: 'confirmed', role: pastShift };
  const current = { id: 'current-assignment', role_id: currentShift.id, status: 'confirmed', role: currentShift };
  const people = [
    { ...profile, id: 'archived', first_name: 'Prior', email: 'prior@example.invalid', signups: [past] },
    { ...profile, id: 'returning', first_name: 'Returning', email: 'returning@example.invalid', signups: [past, current] },
    { ...profile, id: 'new', first_name: 'New', email: 'new@example.invalid', signups: [current, { ...past, status: 'cancelled' }] },
  ];
  backend.reply('GET', '/rest/v1/profiles', people);
  backend.handle('GET', '/rest/v1/signups', (_, url) => {
    const id = url.searchParams.get('volunteer_id')?.replace('eq.', '');
    return { body: people.find((person) => person.id === id)?.signups.filter((signup) => signup.status === 'confirmed') ?? [] };
  });

  await page.getByRole('link', { name: 'Users', exact: true }).click();
  const archived = page.getByRole('button', { name: /^Prior Volunteer/ });
  const returning = page.getByRole('button', { name: /^Returning Volunteer/ });
  const newcomer = page.getByRole('button', { name: /^New Volunteer/ });
  const filter = page.getByLabel('Shift', { exact: true });
  await expect(filter.getByRole('option', { name: /Course Marshal.+April 19, 2026/ })).toHaveCount(1);
  await expect(filter.getByRole('option', { name: /Course Marshal.+April 17, 2027/ })).toHaveCount(1);
  await expect(archived).toHaveCount(0);
  await expect(returning).toBeVisible();
  await expect(newcomer).toBeVisible();

  await filter.selectOption(pastShift.id);
  await expect(archived).toBeVisible();
  await expect(returning).toBeVisible();
  await expect(newcomer).toHaveCount(0);

  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Export shift roster' }).click();
  const csv = await readFile(await (await downloaded).path(), 'utf8');
  expect(csv).toContain('prior@example.invalid');
  expect(csv).toContain('returning@example.invalid');
  expect(csv).toContain('2026-04-19');
  expect(csv).not.toContain('2027-04-17');
  expect(csv).not.toContain('new@example.invalid');

  await returning.click();
  await expect(page.getByRole('list', { name: 'Past shifts' }).getByRole('listitem')).toContainText('Sunday, April 19, 2026 · 8:00 AM – 10:00 AM');
  await expect(page.getByRole('list', { name: 'Upcoming shifts' }).getByRole('listitem')).toContainText('Saturday, April 17, 2027');

  await page.getByLabel('Past seasons').check();
  await expect(archived).toBeVisible();
  await expect(returning).toHaveCount(0);
  await page.getByLabel('Past seasons').uncheck();
  await filter.selectOption(currentShift.id);
  await expect(archived).toHaveCount(0);
  await expect(returning).toBeVisible();
  await expect(newcomer).toBeVisible();

  await page.setViewportSize({ width: 390, height: 840 });
  await page.getByRole('button', { name: 'Filter and sort (1 on)' }).click();
  const filterBox = await filter.boundingBox();
  expect(filterBox.x + filterBox.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('admin adds a volunteer to a role from its row, in both themes and at phone width', async ({ page, backend }) => {
  const addVolunteer = '/functions/v1/admin-add-role-volunteer';
  let signups = [];
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.reply('GET', roles, [role]);
  backend.handle('POST', '/rest/v1/rpc/get_confirmed_signup_counts', () => ({ body: [{ role_id: role.id, cnt: signups.length }] }));
  backend.handle('GET', '/rest/v1/signups', () => ({ body: signups }));
  backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'fixture-team', name: 'Fixture Club' }]);
  backend.handle('POST', addVolunteer, (request) => {
    expect(request.postDataJSON()).toMatchObject({ role_id: role.id, email: 'new@example.invalid', team_club_affiliation_id: 'fixture-team' });
    signups = [{ id: 'fixture-signup', signed_up_at: '2026-01-02T18:00:00Z', volunteer: { ...profile, first_name: 'Nora', last_name: 'Quinn' } }];
    return { body: { volunteerId: profile.id, volunteer: { display_name: 'Nora Quinn' } } };
  });
  await page.getByRole('link', { name: 'Shifts', exact: true }).click();
  await page.getByText(role.name, { exact: true }).click();
  await expect(page.getByText('0 of 3 open')).toHaveCount(0);
  await expect(page.getByText('3 of 3 open')).toBeVisible();
  await page.getByRole('button', { name: 'Add volunteer', exact: true }).click();

  const firstName = page.getByLabel(`First name for ${role.name}`);
  const affiliation = page.getByLabel(`Team or club for ${role.name}`);
  const inputs = [firstName, page.getByLabel(`Last name for ${role.name}`), page.getByLabel(`Email for ${role.name}`),
    page.getByLabel(`Phone (optional) for ${role.name}`), affiliation];
  const add = page.getByRole('button', { name: 'Add volunteer', exact: true });
  await expect(firstName).toBeFocused();
  for (const field of inputs) {
    await expect(field).toHaveCSS('min-height', '44px');
    await expect(field).toHaveCSS('background-color', 'rgb(27, 30, 36)');
  }
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  for (const field of inputs) await expect(field).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.setViewportSize({ width: 390, height: 900 });
  await add.scrollIntoViewIfNeeded();
  let bottom = -Infinity;
  for (const field of [...inputs, add]) {
    const box = await field.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y).toBeGreaterThan(bottom);
    bottom = box.y + box.height;
  }

  await firstName.fill('Nora');
  await inputs[1].fill('Quinn');
  await inputs[2].fill('new@example.invalid');
  await affiliation.selectOption('fixture-team');
  await firstName.press('Enter');
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Added Nora Quinn to this shift.');
  await expect(page.getByRole('link', { name: `Email Nora Quinn: ${profile.email}` })).toBeVisible();
  await expect(page.getByText('2 of 3 open')).toBeVisible();
  // The form closes and focus returns to the button that opened it.
  await expect(firstName).toHaveCount(0);
  await expect(add).toBeFocused();
  expect(backend.calls('POST', addVolunteer)).toBe(1);
});

test('admin creates, edits, duplicates, and deletes a role', async ({ page, backend }) => {
  const duplicateId = '00000000-0000-4000-8000-000000000014';
  const records = new Map();
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.handle('GET', roles, (_, url) => ({
    body: url.searchParams.has('id')
      ? records.get(url.searchParams.get('id').slice(3))
      : [...records.values()],
  }));
  backend.handle('POST', roles, (request) => {
    const id = records.size ? duplicateId : role.id;
    const record = { ...role, ...request.postDataJSON(), id };
    records.set(id, record);
    return { body: record };
  });
  backend.handle('PATCH', roles, (request, url) => {
    const id = url.searchParams.get('id').slice(3);
    const record = { ...records.get(id), ...request.postDataJSON() };
    records.set(id, record);
    return { body: record };
  });
  backend.reply('GET', '/rest/v1/signups', []);
  // Admin-only notes live in their own table, so the public shift record never carries them.
  const notes = '/rest/v1/volunteer_role_admin_notes';
  let note = null;
  backend.handle('GET', notes, () => ({ body: note }));
  backend.handle('POST', notes, (request) => {
    note = request.postDataJSON();
    return { body: {} };
  });
  backend.handle('DELETE', notes, (_, url) => {
    expect(url.searchParams.get('role_id')).toBe(`eq.${role.id}`);
    note = null;
    return { body: {} };
  });
  backend.handle('DELETE', roles, (_, url) => {
    records.delete(url.searchParams.get('id').slice(3));
    return { body: {} };
  });

  await page.goto('/#/admin/roles/new');
  await page.getByLabel(/Shift Name/).fill('Fixture New Shift');
  await page.getByLabel(/Number of Positions/).fill('4');
  await page.getByLabel('Event date').fill('2099-04-18');
  await page.getByLabel('Start time').fill('08:00');
  await page.getByLabel('End time').fill('09:30');
  await page.getByLabel('Public title (optional)').fill('Welcome riders');
  await page.getByLabel('Requirements', { exact: true }).fill('Bring a warm layer');
  await page.getByLabel(/I confirm a first-time volunteer/).check();
  await expect(page.getByText(/To recommend this shift/)).toContainText('meeting point');
  await page.getByLabel('Admin note').fill('Worked with the fixture engineer.');
  await page.getByRole('button', { name: /create shift/i }).click();
  await expect(page).toHaveURL(/#\/admin\/roles$/);
  expect(records.get(role.id)).toMatchObject({ name: 'Fixture New Shift', positions_total: 4, public_title: 'Welcome riders', requirements: 'Bring a warm layer', first_time_friendly: true });
  expect(records.get(role.id)).not.toHaveProperty('admin_note');
  expect(note).toMatchObject({ role_id: role.id, note: 'Worked with the fixture engineer.' });

  await page.goto(`/#/admin/roles/${role.id}`);
  await expect(page.getByLabel(/Shift Name/)).toHaveValue('Fixture New Shift');
  await expect(page.getByLabel('Admin note')).toHaveValue('Worked with the fixture engineer.');
  await page.getByLabel(/Shift Name/).fill('Fixture Updated Shift');
  await page.getByLabel('Location/Meeting Point').fill('Remote');
  await page.getByLabel('Estimated hours (optional)').fill('1.5');
  await page.getByLabel('Admin note').fill('');
  await page.getByRole('button', { name: 'Save shift' }).click();
  await expect(page).toHaveURL(/#\/admin\/roles$/);
  expect(records.get(role.id)).toMatchObject({ name: 'Fixture Updated Shift', estimate_duration_hours: 1.5 });
  expect(note).toBeNull();

  await page.goto(`/#/admin/roles/${role.id}`);
  await expect(page.getByLabel('Estimated hours (optional)')).toHaveValue('1.5');
  await page.getByLabel('Estimated hours (optional)').fill('');
  await page.getByRole('button', { name: 'Save shift' }).click();
  await expect(page).toHaveURL(/#\/admin\/roles$/);
  expect(records.get(role.id).estimate_duration_hours).toBeNull();
  await page.goto(`/#/admin/roles/${role.id}`);
  await page.getByRole('button', { name: 'Duplicate shift', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${duplicateId}$`));
  expect(records.get(duplicateId).first_time_friendly).toBeFalsy();
  expect(records.get(duplicateId).name).toBe('Fixture Updated Shift');
  await page.getByRole('button', { name: 'Delete shift', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete this shift?' }).getByRole('button', { name: 'Delete shift' }).click();
  await expect(page).toHaveURL(/#\/admin\/roles$/);
  expect(records.has(duplicateId)).toBe(false);
});

test('a new leader’s invite email escapes the leader and team names', async ({ page, backend }) => {
  const team = { id: '00000000-0000-4000-8000-000000000016', name: 'Course <Crew> & "Co"', leader_id: null, leader: null };
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.reply('GET', roles, [{ ...role, domain_id: team.id }]);
  backend.reply('GET', domains, [team]);
  backend.reply('POST', '/functions/v1/create-leader', { userId: 'fixture-new-leader' });
  const sent = [];
  backend.handle('POST', '/functions/v1/send-email', (request) => {
    sent.push(request.postDataJSON());
    return { body: { success: true } };
  });

  await page.goto('/#/admin/roles');
  await page.getByRole('button', { name: `Assign leader to ${team.name}` }).click();
  const form = page.getByRole('form', { name: `Assign a leader to ${team.name}` });
  await expect(form.getByLabel('First name')).toBeFocused();
  await form.getByLabel('First name').fill('Ann<img src=x>');
  await form.getByLabel('Last name').fill('Lee');
  await form.getByLabel('Email').fill('ann@example.invalid');
  await form.getByRole('button', { name: 'Assign leader' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].to).toBe('ann@example.invalid');
  expect(sent[0].html).toContain('Hi Ann&lt;img src=x&gt;,');
  expect(sent[0].html).toContain('<strong>Course &lt;Crew&gt; &amp; &quot;Co&quot;</strong>');
  expect(sent[0].html).not.toContain('<img');
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('We emailed the invitation to ann@example.invalid.');
  await expect(form).toHaveCount(0);
});

test('old Teams page links open Roles', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  await page.goto('/#/admin/domains?manageDomain=fixture-team');
  await expect(page).toHaveURL(/#\/admin\/roles$/);
  await expect(page.getByRole('heading', { name: 'Shifts', exact: true })).toBeVisible();
});

test('an admin can lead a team and still use the admin dashboard', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  const admin = { ...profile, role: 'admin' };
  const domainId = '00000000-0000-4000-8000-000000000015';
  const domain = { id: domainId, name: 'Fixture Course Operations', leader_id: admin.id, leader: admin };
  backend.handle('GET', '/rest/v1/profiles', (_request, url) => ({
    body: ['eq.' + admin.id, null].includes(url.searchParams.get('id')) &&
      (!url.searchParams.has('role') || url.searchParams.get('role').includes('admin')) ? [admin] : [],
  }));
  backend.handle('GET', domains, (_request, url) => ({
    body: !url.searchParams.has('leader_id') || url.searchParams.get('leader_id') === `eq.${admin.id}` ? [domain] : [],
  }));
  backend.handle('GET', roles, (_request, url) => ({
    body: url.searchParams.get('domain_id') === `in.(${domainId})` ? [{ ...role, domain_id: domainId }] : [],
  }));

  await page.getByRole('link', { name: 'Shifts I lead', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Shifts I lead', level: 1 })).toBeVisible();
  await expect(page.getByText(role.name, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  expect(backend.calls('PATCH', '/rest/v1/profiles')).toBe(0);
});

test('admin can disable daily summaries', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  const recipient = { ...profile, email: 'recipient@example.invalid', signups: [], waivers: [] };
  backend.reply('GET', '/rest/v1/profiles', [recipient]);
  backend.reply('GET', '/rest/v1/email_digest_settings', [{ admin_daily_volunteer_summary_enabled: true }]);
  backend.handle('PATCH', '/rest/v1/email_digest_settings', (request) => {
    expect(request.postDataJSON()).toMatchObject({ admin_daily_volunteer_summary_enabled: false });
    return { body: {} };
  });
  await page.goto('/#/admin/communications');
  const summary = page.getByRole('checkbox', { name: /Daily volunteer summary email/ });
  await expect(summary).toBeChecked();
  await summary.uncheck();
  await expect.poll(() => backend.calls('PATCH', '/rest/v1/email_digest_settings')).toBe(1);
  await expect(summary).not.toBeChecked();
});

test('admin turns shift reminder emails off', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.reply('GET', '/rest/v1/email_digest_settings', [
    { admin_daily_volunteer_summary_enabled: true, shift_reminders_enabled: true },
  ]);
  backend.handle('PATCH', '/rest/v1/email_digest_settings', (request) => {
    expect(request.postDataJSON()).toEqual({ shift_reminders_enabled: false });
    return { body: {} };
  });
  await page.goto('/#/admin/communications');
  const reminders = page.getByRole('checkbox', { name: /Shift reminder emails/ });
  await expect(reminders).toBeChecked();
  await reminders.uncheck();
  await expect.poll(() => backend.calls('PATCH', '/rest/v1/email_digest_settings')).toBe(1);
  await expect(reminders).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Daily volunteer summary email/ })).toBeChecked();
});

test('admin email completes after a successful session refresh', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  const recipient = { ...profile, email: 'recipient@example.invalid', signups: [], waivers: [] };
  backend.reply('GET', '/rest/v1/profiles', [recipient]);
  backend.reply('GET', '/rest/v1/email_digest_settings', [{ admin_daily_volunteer_summary_enabled: true }]);
  const token = '/auth/v1/token';
  backend.reply('POST', token, fixtureSession());
  backend.handle('POST', '/functions/v1/send-email', (request) => {
    expect(request.postDataJSON()).toMatchObject({ to: recipient.email, subject: 'Fixture organizer update' });
    expect(request.postDataJSON().html).toContain('Hi Test Volunteer');
    return { body: { success: true } };
  });
  await page.goto('/#/admin/communications');
  await page.getByLabel('Subject').fill('Fixture organizer update');
  await page.getByLabel('Message', { exact: true }).fill('Hi {volunteer_name}');
  await page.getByRole('button', { name: 'Send Email to 1 Recipient' }).click();
  const check = page.getByRole('dialog', { name: 'Send this email to 1 person?' });
  await expect(check).toContainText('Subject: “Fixture organizer update”');
  await check.getByRole('button', { name: 'Keep editing' }).click();
  await expect(check).toHaveCount(0);
  await expect(page.getByLabel('Subject')).toHaveValue('Fixture organizer update');
  expect(backend.calls('POST', token)).toBe(0);
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(0);
  await page.getByRole('button', { name: 'Send Email to 1 Recipient' }).click();
  await check.getByRole('button', { name: 'Send to 1 person' }).click();
  await expect.poll(() => backend.calls('POST', token)).toBe(1);
  await expect(page.getByText('Email sent to 1 recipient.')).toBeVisible();
  expect(backend.calls('POST', '/functions/v1/send-email')).toBe(1);
});

test('Communications sends a group announcement in BCC batches and safely retries the same draft', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  mockAdminReads(backend);
  const recipients = Array.from({ length: 50 }, (_, index) => ({
    ...profile, id: `fixture-recipient-${index}`, email: `volunteer-${index}@example.invalid`, signups: [], waivers: [],
  }));
  backend.reply('GET', '/rest/v1/profiles', recipients);
  backend.reply('GET', '/rest/v1/email_digest_settings', []);
  backend.reply('POST', '/auth/v1/token', fixtureSession());
  const outgoing = [];
  backend.handle('POST', '/functions/v1/send-email', (request) => {
    const message = request.postDataJSON();
    outgoing.push(message);
    expect(message).not.toHaveProperty('to');
    expect(message).not.toHaveProperty('cc');
    expect(message.subject).toBe('Fixture organizer update');
    expect(message.html).toContain('Check in at registration');
    return outgoing.length === 2
      ? { status: 502, body: { error: 'Fixture delivery failed' } }
      : { body: { success: true } };
  });

  await page.goto('/#/admin/communications');
  await page.getByLabel('Subject').fill('Fixture organizer update');
  await page.getByLabel('Message', { exact: true }).fill('Check in at registration');
  await expect(page.getByText('Recipients are blind-copied.')).toBeVisible();
  const send = page.getByRole('button', { name: 'Send Email to 50 Recipients' });
  await send.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send to 50 people' }).click();
  await expect(page.getByText('Couldn’t send to 1 of 50 recipients.')).toBeVisible();
  expect(outgoing.map(({ bcc }) => bcc.length)).toEqual([49, 1]);
  expect(outgoing.flatMap(({ bcc }) => bcc)).toEqual(recipients.map(({ email }) => email));
  expect(outgoing[0].idempotencyKey).not.toBe(outgoing[1].idempotencyKey);
  await send.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send to 50 people' }).click();
  await expect(page.getByText('Email sent to 50 recipients.')).toBeVisible();
  expect(outgoing.slice(2)).toEqual([outgoing[1]]);
});

test('Communications fills in the chosen shift, refuses codes it can’t fill, and a resend reaches only who missed it', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  mockAdminReads(backend);
  const shift = { ...role, name: 'Corner {marshal}', location: 'Bear Creek Road', signups: [] };
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [shift, { ...role, id: '00000000-0000-4000-8000-0000000000aa', name: 'No place', location: null, signups: [] }] }));
  backend.reply('GET', '/rest/v1/profiles', [['ann', 'Ann $& One'], ['bo', 'Bo Two']].map(([id, first_name]) => ({
    ...profile, id, first_name, last_name: '', email: `${id}@example.invalid`, waivers: [],
    signups: [{ id: `signup-${id}`, status: 'confirmed', role: shift }],
  })));
  backend.reply('GET', '/rest/v1/email_digest_settings', []);
  backend.reply('POST', '/auth/v1/token', fixtureSession());
  const outgoing = [];
  let failing = 'bo@example.invalid';
  backend.handle('POST', '/functions/v1/send-email', (request) => {
    const message = request.postDataJSON();
    outgoing.push(message);
    return message.to && message.to === failing ? { status: 502, body: { error: 'Fixture delivery failed' } } : { body: { success: true } };
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/#/admin/communications');
  const message = page.getByLabel('Message', { exact: true });
  const send = page.getByRole('button', { name: 'Send Email to 2 Recipients' });
  const confirm = page.getByRole('dialog').getByRole('button', { name: /^Send to/ });

  // Shift details need one shift; a code nothing can fill never goes out.
  await expect(page.getByRole('button', { name: 'Location', exact: true })).toBeDisabled();
  await page.getByLabel('Subject').fill('Hi {volunteer_name}');
  await message.fill('See you at {role_name}');
  await send.click();
  await expect(page.getByRole('alert')).toContainText('To use {role_name}, choose “Volunteers for specific shift”');
  await expect(page.getByRole('alert')).toBeInViewport();
  await message.fill('Hello {first_name}');
  await send.click();
  await expect(page.getByRole('alert')).toContainText('{first_name} isn’t a code we can fill in.');
  expect(outgoing).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await page.getByLabel('Volunteers for specific shift').check();
  const shifts = page.locator('.select-input');
  await shifts.selectOption({ index: 1 });
  await message.fill('');
  for (const name of ['Name', 'Shift', 'Date', 'Time', 'Location']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(message).toBeFocused();
    await page.keyboard.type(' / ');
  }
  await send.click();
  await confirm.click();
  await expect(page.getByRole('alert')).toContainText('Couldn’t send to 1 of 2 recipients.');
  await expect(page.getByRole('alert')).toBeInViewport();
  expect(outgoing.map(({ to, subject }) => [to, subject])).toEqual([['ann@example.invalid', 'Hi Ann $& One'], ['bo@example.invalid', 'Hi Bo Two']]);
  expect(outgoing[1].html).toContain('Bo Two / Corner {marshal} / Saturday, April 18, 2099 / 8:00 AM – 10:00 AM / Bear Creek Road / ');

  failing = '';
  await send.click();
  await expect(page.getByRole('dialog')).toContainText('1 already got it and won’t get it again.');
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'Email sent to 1 recipient.' })).toBeInViewport();
  expect(outgoing.map(({ to }) => to)).toEqual(['ann@example.invalid', 'bo@example.invalid', 'bo@example.invalid']);

  // Only shift details: still one blind-copied email, already filled in.
  await page.getByLabel('Volunteers for specific shift').check();
  await shifts.selectOption({ index: 1 });
  await page.getByLabel('Subject').fill('{role_name}');
  await message.fill('Meet at {location}');
  await send.click();
  await confirm.click();
  await expect.poll(() => outgoing.length).toBe(4);
  expect(outgoing[3]).toMatchObject({ subject: 'Corner {marshal}', bcc: ['ann@example.invalid', 'bo@example.invalid'] });
  expect(outgoing[3].html).toContain('Meet at Bear Creek Road');
});

test('admin previews a CSV before importing a role and can export the roster', async ({ page, backend }) => {
  let imported;
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.handle('GET', '/rest/v1/profiles', (_, url) => {
    if (url.searchParams.get('email') !== `eq.${profile.email}`) return { body: [] };
    expect(url.searchParams.get('role')).toBe('in.(volunteer_leader,admin)');
    return { body: { id: profile.id } };
  });
  backend.handle('GET', roles, () => ({ body: imported ? [imported] : [] }));
  backend.handle('POST', roles, (request) => {
    const fields = request.postDataJSON();
    expect(fields).toMatchObject({ name: 'Fixture CSV Shift', event_date: '2099-04-18', positions_total: 3, leader_id: profile.id });
    imported = { ...role, ...fields, location: '=1+1 "Gate"' };
    return { body: imported };
  });
  backend.handle('PATCH', roles, (request) => {
    imported = { ...imported, ...request.postDataJSON() };
    return { body: imported };
  });
  backend.reply('GET', '/rest/v1/signups', []);
  await page.goto('/#/admin/roles');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Bulk upload' }).click();
  const template = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV Template' }).click();
  expect((await template).suggestedFilename()).toMatch(/\.csv$/i);
  const csv = 'name,event_date,positions_total,start_time,end_time,leader_email\nFixture CSV Shift,2099-04-18,3,08:00,10:00,' + profile.email + '\n';
  await page.locator('input[type=file]').setInputFiles({
    name: 'fixture.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
  });
  await expect(page.getByText('Fixture CSV Shift', { exact: true })).toBeVisible();
  expect(backend.calls('POST', roles)).toBe(0);
  await page.getByRole('button', { name: 'Import 1 Shift' }).click();
  await expect(page.getByRole('heading', { name: 'Shifts', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Imported 1 shift.');
  await expect.poll(() => backend.calls('POST', roles)).toBe(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/i);
  // A spreadsheet must show the location as text, quotes included.
  expect(await readFile(await (await download).path(), 'utf8')).toContain(`,"'=1+1 ""Gate""","3",`);
  const importedRole = page.getByRole('button', { name: /Fixture CSV Shift/ });
  await page.getByRole('button', { name: /^No team/ }).click();
  await importedRole.click();
  await page.getByRole('checkbox', { name: 'Show on homepage' }).check();
  await expect(importedRole).toContainText('On homepage');
  const more = page.getByRole('button', { name: 'More critical spots' });
  await more.click();
  await more.click();
  await expect(importedRole).toContainText('2 critical open');
  await expect.poll(() => imported).toMatchObject({ featured: true, critical_positions_required: 2, critical: true });
});

for (const mode of ['bulk', 'individual']) {
  test(`admin sends ${mode} waiver reminders only to selected eligible volunteers`, async ({ page, backend }) => {
    await signInFixture(page, backend, 'admin');
    await expect(page).toHaveURL(/#\/admin$/);
    mockAdminReads(backend);
    const pending = { ...profile, signups: [{ status: 'confirmed', role }], waivers: [] };
    const legacy = {
      ...pending,
      id: '00000000-0000-4000-8000-000000000022',
      email: 'legacy@example.invalid',
      first_name: 'Legacy',
      waivers: [{ waiver_version: 1, declared_minor: null, age_assessment_date: null }],
    };
    backend.reply('GET', '/rest/v1/profiles', [
      pending,
      legacy,
      {
        ...pending,
        id: '00000000-0000-4000-8000-000000000023',
        email: 'signed@example.invalid',
        waivers: [{ waiver_version: 1, declared_minor: false, age_assessment_date: '2020-01-01' }],
      },
      {
        // Signing during signup records the shift's future event date as the assessment date.
        ...pending,
        id: '00000000-0000-4000-8000-000000000026',
        email: 'signed-at-signup@example.invalid',
        waivers: [{ waiver_version: 1, declared_minor: false, age_assessment_date: role.event_date }],
      },
      {
        // A shift that already happened is checked against today, like the waiver page the reminder opens.
        ...pending,
        id: '00000000-0000-4000-8000-000000000027',
        email: 'past-shift@example.invalid',
        signups: [{ status: 'confirmed', role: { ...role, event_date: '2020-01-01' } }, { status: 'confirmed', role }],
        waivers: [{ waiver_version: 1, declared_minor: false, age_assessment_date: '2021-01-01' }],
      },
      {
        ...pending,
        id: '00000000-0000-4000-8000-000000000024',
        email: 'guardian-signed@example.invalid',
        waivers: [{ waiver_version: 1, declared_minor: true, age_assessment_date: '2020-01-01', parent_signed_at: '2020-01-01T12:00:00Z' }],
      },
      {
        ...pending,
        id: '00000000-0000-4000-8000-000000000025',
        email: 'cancelled@example.invalid',
        signups: [{ status: 'cancelled', role }],
      },
    ]);
    backend.reply('GET', '/rest/v1/email_digest_settings', [{ admin_daily_volunteer_summary_enabled: true }]);
    backend.reply('POST', '/auth/v1/token', fixtureSession());

    const linkRecipients = [];
    backend.handle('POST', '/functions/v1/send-magic-link', (request) => {
      const { to, redirectTo, sendEmail } = request.postDataJSON();
      expect(sendEmail).toBe(false);
      expect(new URL(redirectTo).searchParams.get('post_login')).toBe('waiver');
      linkRecipients.push(to);
      return { body: { action_link: 'https://volunteer-test.invalid/auth/verify' } };
    });
    const sentRecipients = [];
    backend.handle('POST', '/functions/v1/send-email', (request) => {
      const { to, html, subject } = request.postDataJSON();
      expect(subject).toMatch(/waiver/i);
      expect(html).toContain('<a href="https://volunteer-test.invalid/auth/verify"');
      sentRecipients.push(to);
      return { body: { success: true } };
    });

    await page.goto('/#/admin/communications');
    await page.getByRole('radio', { name: /haven't signed the current waiver/ }).check();
    const picker = page.getByLabel('Waiver reminder recipients');
    await expect(picker.getByRole('option')).toHaveCount(3);
    if (mode === 'individual') await picker.selectOption(legacy.id);
    await page.getByRole('button', { name: 'Use waiver reminder template' }).click();
    const expected = mode === 'individual' ? [legacy.email] : [pending.email, legacy.email];
    await page.getByRole('button', { name: new RegExp(`Send Email to ${expected.length} Recipient`) }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Send to/ }).click();
    await expect(page.getByText(new RegExp(`Email sent to ${expected.length} recipient`))).toBeVisible();
    expect(linkRecipients).toEqual(expected);
    expect(sentRecipients).toEqual(expected);
  });
}

test('admin grants the volunteer leader role to a selected account', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  const member = { ...profile, email: 'member@example.invalid', role: 'volunteer', signups: [], waivers: [] };
  backend.handle('GET', '/rest/v1/profiles', () => ({ body: [member] }));
  const endpoint = '/rest/v1/rpc/set_volunteer_profile_role';
  backend.handle('POST', endpoint, (request) => {
    expect(request.postDataJSON()).toEqual({ p_profile_id: member.id, p_role: 'volunteer_leader' });
    member.role = 'volunteer_leader';
    return { body: null };
  });
  await page.goto('/#/admin/volunteers');
  const person = page.getByRole('button', { name: /^Test Volunteer/ });
  await person.click();
  const roleMenu = page.getByLabel('Access', { exact: true });
  await expect(roleMenu).toHaveValue('volunteer');

  // Cancelling the confirmation leaves the saved role showing and sends nothing.
  await roleMenu.selectOption('admin');
  const cancelled = page.getByRole('dialog', { name: 'Change Test Volunteer to Admin?' });
  await cancelled.getByRole('button', { name: 'Cancel' }).click();
  await expect(cancelled).toBeHidden();
  await expect(roleMenu).toHaveValue('volunteer');
  expect(backend.calls('POST', endpoint)).toBe(0);

  await roleMenu.selectOption('volunteer_leader');
  await page.getByRole('dialog', { name: 'Change Test Volunteer to Leader?' })
    .getByRole('button', { name: 'Make Leader' }).click();
  await expect.poll(() => backend.calls('POST', endpoint)).toBe(1);
  await expect(roleMenu).toHaveValue('volunteer_leader');
  await expect(person).toContainText('Leader');
});

test('admin assigns an existing volunteer to a role and cancels that assignment', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  const member = { ...profile, email: 'member@example.invalid', signups: [], waivers: [] };
  const signups = '/rest/v1/signups';
  let active = null;
  backend.handle('GET', '/rest/v1/profiles', () => ({ body: [{ ...member, signups: active ? [active] : [] }] }));
  backend.reply('GET', roles, [role]);
  backend.handle('GET', signups, () => ({ body: active ? [active] : [] }));
  backend.handle('POST', signups, (request) => {
    expect(request.postDataJSON()).toMatchObject({ role_id: role.id, volunteer_id: member.id, status: 'confirmed' });
    active = { id: 'fixture-signup', role_id: role.id, role, status: 'confirmed' };
    return { body: [active] };
  });
  backend.handle('PATCH', signups, (request, url) => {
    expect(url.searchParams.get('id')).toBe('eq.fixture-signup');
    expect(request.postDataJSON()).toEqual({ status: 'cancelled' });
    active = null;
    return { body: {} };
  });
  await page.goto('/#/admin/volunteers');
  // The person stays listed after the change, even though they no longer match the filter.
  await page.getByRole('button', { name: 'No shift', exact: true }).click();
  const person = page.getByRole('button', { name: /^Test Volunteer/ });
  await person.click();
  await page.getByRole('button', { name: 'Assign a shift' }).click();
  await page.getByRole('region', { name: 'Shifts' }).getByLabel('Shift').selectOption(role.id);
  await page.getByRole('button', { name: 'Assign shift', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Upcoming shifts' }).getByRole('listitem')).toContainText(role.name);
  await expect(person).toContainText(role.name);
  await expect(person).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Assign a shift' })).toBeFocused();
  await page.getByRole('button', { name: `Remove from ${role.name}` }).click();
  await page.getByRole('dialog', { name: `Remove Test Volunteer from ${role.name}?` }).getByRole('button', { name: 'Remove from shift' }).click();
  await expect(page.getByText('No shift yet.')).toBeVisible();
});

test('admin re-adds a volunteer whose signup for the role was cancelled', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  const member = { ...profile, email: 'member@example.invalid', signups: [], waivers: [] };
  const signups = '/rest/v1/signups';
  let row = { id: 'fixture-signup', role_id: role.id, role, status: 'cancelled' };
  backend.handle('GET', '/rest/v1/profiles', () => ({ body: [{ ...member, signups: [row] }] }));
  backend.reply('GET', roles, [role]);
  backend.handle('GET', signups, (_, url) => ({
    body: url.searchParams.get('status') === 'eq.confirmed' && row.status !== 'confirmed' ? [] : [row],
  }));
  backend.handle('PATCH', signups, (request, url) => {
    expect(url.searchParams.get('id')).toBe('eq.fixture-signup');
    expect(request.postDataJSON()).toMatchObject({ status: 'confirmed' });
    row = { ...row, status: 'confirmed' };
    return { body: {} };
  });
  await page.goto('/#/admin/volunteers');
  await page.getByRole('button', { name: /^Test Volunteer/ }).click();
  await page.getByRole('button', { name: 'Assign a shift' }).click();
  await page.getByRole('region', { name: 'Shifts' }).getByLabel('Shift').selectOption(role.id);
  await page.getByRole('button', { name: 'Assign shift', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Upcoming shifts' }).getByRole('listitem')).toContainText(role.name);
  expect(backend.calls('POST', signups)).toBe(0);
});

test('admin copies the NICA summary and manages team coaches and their digest', async ({ page, backend, context }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  mockAdminReads(backend);
  backend.reply('GET', '/rest/v1/profiles', [{ ...profile, signups: [], waivers: [] }]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'fixture-team', name: 'Albany' }]);
  const coaches = '/rest/v1/nica_coaches';
  const settings = '/rest/v1/email_digest_settings';
  let coach;
  backend.handle('GET', coaches, () => ({ body: coach ? [coach] : [] }));
  backend.handle('POST', coaches, (request) => {
    coach = { ...request.postDataJSON(), id: 'fixture-coach' };
    return { body: {} };
  });
  backend.handle('PATCH', coaches, (request) => {
    coach = { ...coach, ...request.postDataJSON() };
    return { body: {} };
  });
  backend.handle('DELETE', coaches, () => {
    coach = undefined;
    return { body: {} };
  });
  backend.reply('GET', settings, { nica_coach_daily_digest_enabled: true });
  backend.handle('PATCH', settings, (request) => {
    expect(request.postDataJSON()).toMatchObject({ nica_coach_daily_digest_enabled: false });
    return { body: {} };
  });
  await page.goto('/#/admin/volunteers');
  await page.getByRole('link', { name: 'NICA teams' }).click();
  await page.getByRole('button', { name: 'Copy summary' }).click();
  await expect(page.getByText('Summary copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Albany');
  const digest = page.getByRole('checkbox', { name: 'Daily email to coaches' });
  await digest.uncheck();
  await expect.poll(() => backend.calls('PATCH', settings)).toBe(1);
  await expect(digest).not.toBeChecked();

  const albany = page.getByRole('list', { name: 'NICA teams' }).getByRole('listitem').filter({ hasText: 'Albany' });
  await expect(albany).toContainText('No coach yet');
  await expect(albany).toContainText('10 to go');
  await page.getByRole('button', { name: 'Add coach' }).click();
  const add = page.getByRole('dialog', { name: 'Add coach' });
  await add.getByLabel('First name').fill('Fixture');
  await add.getByLabel('Last name').fill('Coach');
  await add.getByLabel('Email', { exact: true }).fill('Coach@example.invalid');
  await add.getByLabel('Team').selectOption('fixture-team');
  await add.getByLabel('Last day of daily emails').fill('2099-04-18');
  await add.getByRole('button', { name: 'Add coach' }).click();
  await expect(albany).toContainText('emails until April 18, 2099');
  expect(coach.email).toBe('coach@example.invalid');

  const edit = albany.getByRole('button', { name: 'Edit coach Fixture Coach' });
  await edit.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit coach' });
  await dialog.getByLabel('Last day of daily emails').fill('2099-04-19');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(albany).toContainText('emails until April 19, 2099');
  await edit.press('Enter');
  await dialog.getByRole('button', { name: 'Remove coach' }).press('Enter');
  await page.getByRole('dialog', { name: 'Remove Fixture Coach?' }).getByRole('button', { name: 'Remove coach' }).press('Enter');
  await expect(albany).toContainText('No coach yet');
});

test('admin role and schedule filters count each confirmed volunteer once', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  const secondRole = { ...role, id: 'fixture-second-shift', name: 'Aid station' };
  const monthlyRole = { ...role, id: 'fixture-monthly-shift', name: 'Planning', event_date: null, completion_month: '2099-05-01' };
  const nestedMonthlyRole = { ...monthlyRole, completion_month: undefined };
  backend.reply('GET', '/rest/v1/profiles', [
    { ...profile, signups: [{ status: 'confirmed', role }, { status: 'confirmed', role: secondRole }], waivers: [] },
    { ...profile, id: 'fixture-second-recipient', email: 'second@example.invalid',
      signups: [{ status: 'confirmed', role: secondRole }, { status: 'confirmed', role: nestedMonthlyRole }], waivers: [] },
    { ...profile, id: 'fixture-cancelled-recipient', email: 'cancelled@example.invalid',
      signups: [{ status: 'cancelled', role }], waivers: [] },
  ]);
  backend.reply('GET', roles, [role, secondRole, monthlyRole].map((shift) => ({ ...shift, signups: [{ count: 1 }] })));
  backend.reply('GET', '/rest/v1/email_digest_settings', [{ admin_daily_volunteer_summary_enabled: true }]);
  await page.goto('/#/admin/communications');
  await expect(page.getByRole('button', { name: 'Send Email to 3 Recipients' })).toBeEnabled();
  await page.getByRole('radio', { name: 'Volunteers for specific shift' }).check();
  await page.locator('select.select-input').selectOption(role.id);
  await expect(page.getByRole('button', { name: 'Send Email to 1 Recipient' })).toBeEnabled();
  await page.getByRole('radio', { name: /Volunteers for schedule/ }).check();
  await page.locator('select.select-input').selectOption(`d:${role.event_date}`);
  await expect(page.getByRole('button', { name: 'Send Email to 2 Recipients' })).toBeEnabled();
  await page.locator('select.select-input').selectOption(`m:${monthlyRole.completion_month}`);
  await expect(page.getByRole('button', { name: 'Send Email to 1 Recipient' })).toBeEnabled();
});

test('admin expands and collapses a role from its name button using the keyboard', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  mockAdminReads(backend);
  backend.reply('GET', roles, [role]);
  backend.reply('GET', '/rest/v1/signups', []);
  await page.getByRole('link', { name: 'Shifts', exact: true }).click();
  const name = page.getByRole('button', { name: new RegExp(role.name) });
  await expect(name).toHaveAttribute('aria-expanded', 'false');
  await name.press('Enter');
  await expect(name).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('No volunteers yet.')).toBeVisible();
  await name.press('Space');
  await expect(name).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText('No volunteers yet.')).toHaveCount(0);
});

for (const [dialogName, openerName] of [
  ['Edit details', 'Edit details'],
  ['Add a volunteer', 'Add volunteer'],
]) {
  test(`admin can keep or discard edits in ${dialogName}`, async ({ page, backend }) => {
    await signInFixture(page, backend, 'admin');
    await expect(page).toHaveURL(/#\/admin$/);
    mockAdminReads(backend);
    backend.reply('GET', '/rest/v1/profiles', [profile]);
    backend.reply('GET', '/rest/v1/signups', []);
    await page.getByRole('link', { name: 'Users', exact: true }).click();
    if (openerName === 'Edit details') await page.getByRole('button', { name: /^Test Volunteer/ }).click();
    const opener = page.getByRole('button', { name: openerName, exact: true });
    const form = page.getByRole('dialog', { name: dialogName });
    const phone = form.getByRole('textbox', { name: /^Phone Number/ });
    const prompt = page.getByRole('dialog', { name: 'Discard changes?' });

    await opener.click();
    await expect(phone).toHaveValue('');
    await page.mouse.click(1, 1);
    await expect(form).toBeHidden();
    await expect(prompt).toBeHidden();

    await opener.click();
    await phone.fill('555-0101');
    await page.mouse.click(1, 1);
    await expect(prompt.getByRole('button', { name: 'Keep editing' })).toBeFocused();
    await prompt.getByRole('button', { name: 'Keep editing' }).press('Enter');
    await expect(prompt).toHaveCount(0);
    await expect(phone).toHaveValue('555-0101');
    await phone.click();
    await page.keyboard.press('Escape');
    await prompt.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await expect(form).toBeHidden();
    await opener.click();
    await expect(phone).toHaveValue('');
  });
}
