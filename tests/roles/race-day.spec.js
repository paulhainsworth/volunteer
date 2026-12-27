import { emergencyContacts, expect, omniumEventId, signInFixture, test, user } from '../helpers/browser.js';

// @covers src/routes/RaceDay.svelte
// @covers src/lib/raceDay.js

const checkIns = '/rest/v1/rpc/get_shift_check_ins';
const setCheckIn = '/rest/v1/rpc/set_shift_check_in';
const raceDay = '2027-04-17';
const clubEventId = '00000000-0000-4000-8000-0000000000e1';
const person = (id, first_name, last_name, phone) => ({ id: `vol-${id}`, first_name, last_name, email: `${id}@example.invalid`, phone });
const marshals = {
  id: 'shift-marshal', name: 'Course marshal', event_date: raceDay, start_time: '08:00:00', end_time: '12:00:00', location: 'Bear Creek Road', positions_total: 6,
  leader: { first_name: 'Lee', last_name: 'Lead', phone: '510-555-0101' }, team: { name: 'Course' },
  signups: [
    { id: 's-riley', status: 'confirmed', phone: '510-555-0199', volunteer: person('riley', 'Riley', 'Rider', '510-555-0100') },
    { id: 's-ana', status: 'confirmed', phone: null, volunteer: person('ana', 'Ana', 'Ortiz', '510-555-0102') },
    { id: 's-gone', status: 'cancelled', phone: null, volunteer: person('gone', 'Gone', 'Away', null) },
  ],
};
const registration = {
  id: 'shift-reg', name: 'Registration', event_date: raceDay, start_time: '06:00:00', end_time: '10:00:00', location: null, positions_total: 1,
  leader: null, team: null, signups: [{ id: 's-sam', status: 'confirmed', phone: null, volunteer: person('sam', 'Sam', 'Desk', null) }],
};
const flexible = { id: 'shift-flex', name: 'Drop off signs', event_date: raceDay, start_time: '00:00:00', end_time: '00:00:00', location: null, positions_total: 2, leader: null, team: null, signups: [] };

/** Serves the list of days and one day's shifts, and keeps check-ins like the database does. */
function serveRaceDay(backend, { manages = true, filter } = {}) {
  const marks = {};
  const calls = [];
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', manages);
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    const params = url.searchParams;
    if (!params.get('select')?.includes('event_date')) return { body: [] };
    if (params.get('select') === 'event_date') {
      filter?.(params);
      return { body: [{ event_date: '2027-04-18' }, { event_date: raceDay }, { event_date: '2027-04-03' }, { event_date: raceDay }] };
    }
    if (!params.has('event_date')) return { body: [] };
    filter?.(params);
    const day = params.getAll('event_date').find((value) => value.startsWith('eq.'));
    return { body: day === `eq.${raceDay}` ? [flexible, marshals, registration] : [{ ...registration, id: 'shift-next', name: 'Sunday registration', event_date: '2027-04-18' }] };
  });
  backend.handle('POST', checkIns, (request) => {
    expect(request.postDataJSON()).toEqual({ p_event: omniumEventId, p_date: raceDay });
    return { body: Object.entries(marks).map(([signup_id, checked_in_at]) => ({ signup_id, checked_in_at })) };
  });
  backend.handle('POST', setCheckIn, (request) => {
    const { p_signup, p_here } = request.postDataJSON();
    calls.push([p_signup, p_here]);
    if (p_here) marks[p_signup] = '2027-04-17T14:42:00Z';
    else delete marks[p_signup];
    return { body: marks[p_signup] ?? null };
  });
  return { marks, calls };
}

test('an administrator ticks people off on the day, and a slip or a failure is put right', async ({ page, backend }) => {
  await page.clock.setFixedTime(new Date('2027-04-17T14:42:00Z'));
  await signInFixture(page, backend, 'admin');
  backend.reply('GET', '/rest/v1/volunteer_season', [{ active_year: 2027 }]);
  const { calls, marks } = serveRaceDay(backend, { filter: (params) => {
    expect(params.get('event_id')).toBe(`eq.${omniumEventId}`);
    expect(params.getAll('event_date')).toContain('gte.2027-01-01');
    expect(params.has('or')).toBe(false);
  } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/race-day');

  await expect(page).toHaveTitle(/^Race day ·/);
  await expect(page.getByLabel('Day', { exact: true })).toHaveValue(raceDay);
  await expect(page.getByText('0 of 3 here')).toBeVisible();
  // Earliest shift first, flexible last.
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Registration', 'Course marshal', 'Drop off signs']);
  const course = page.getByRole('region', { name: 'Course marshal' });
  await expect(course.getByText('8:00 AM – 12:00 PM · Course · Bear Creek Road · Leader: Lee Lead, 510-555-0101')).toBeVisible();
  await expect(course.getByRole('listitem')).toHaveCount(2);
  await expect(course.getByRole('listitem').first()).toContainText('Ana Ortiz');
  await expect(course.getByText('Gone Away')).toHaveCount(0);
  // The phone given for this shift wins over the profile's.
  await expect(course.getByRole('link', { name: 'Call Riley Rider: 510-555-0199' })).toHaveAttribute('href', 'tel:510-555-0199');

  const riley = course.getByRole('checkbox', { name: /Riley Rider/ });
  await riley.focus();
  await page.keyboard.press('Space');
  await expect(course.getByText('Here since 7:42 AM')).toBeVisible();
  await expect(page.getByText('1 of 3 here')).toBeVisible();
  await expect(riley).toBeFocused();
  await riley.click();
  await expect(riley).not.toBeChecked();
  await expect(page.getByText('0 of 3 here')).toBeVisible();
  await expect.poll(() => calls).toEqual([['s-riley', true], ['s-riley', false]]);

  // With weak signal, an undo tapped while the tick is still being saved is saved after it.
  const sent = [];
  let finishFirst;
  backend.handle('POST', setCheckIn, async (request) => {
    const { p_here } = request.postDataJSON();
    sent.push(p_here);
    if (sent.length === 1) await new Promise((done) => { finishFirst = done; });
    return { body: p_here ? '2027-04-17T14:42:00Z' : null };
  });
  await riley.click();
  await expect.poll(() => sent).toEqual([true]);
  await riley.click();
  await expect(riley).not.toBeChecked();
  finishFirst();
  await expect.poll(() => sent).toEqual([true, false]);
  await expect(riley).not.toBeChecked();

  backend.reply('POST', setCheckIn, { code: 'XX000', message: 'boom' }, 500);
  await riley.click();
  await expect(page.getByRole('alert')).toHaveText('Riley Rider wasn’t saved. Check your signal and tap again.');
  await expect(page.getByRole('alert')).toBeInViewport();
  await expect(riley).not.toBeChecked();
  backend.reply('POST', setCheckIn, { code: '22023', hint: 'not_confirmed', message: 'x' }, 400);
  await riley.click();
  await expect(page.getByRole('alert')).toContainText('Riley Rider is no longer on this shift.');

  // Another leader's tick arrives when the page comes back into view.
  marks['s-ana'] = '2027-04-17T14:30:00Z';
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(course.getByText('Here since 7:30 AM')).toBeVisible();
  await page.getByLabel('Only people not here yet').check();
  await expect(page.getByText('Ana Ortiz')).toHaveCount(0);
  await expect(course.getByText('Riley Rider')).toBeVisible();
  await page.getByLabel('Only people not here yet').uncheck();

  await page.getByLabel('Find a person or shift').fill('sam');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Registration']);
  await page.getByLabel('Find a person or shift').fill('nobody');
  await expect(page.getByText('No person or shift matches.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('the printed list has tick boxes, phones and lines for walk-ons, and nothing else from the page', async ({ page, backend }) => {
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    window.print = () => { window.printed = (window.printed ?? 0) + 1; };
  });
  await page.clock.setFixedTime(new Date('2027-04-10T17:00:00Z'));
  await signInFixture(page, backend, 'admin');
  serveRaceDay(backend);
  backend.handle('POST', emergencyContacts, (request) => {
    expect(request.postDataJSON().p_profile_ids.sort()).toEqual(['vol-ana', 'vol-riley', 'vol-sam']);
    return { body: [{ profile_id: 'vol-riley', emergency_contact_name: 'Cam Rider', emergency_contact_phone: '510-555-0177', emergency_contact_relationship: 'Parent' }] };
  });
  await page.goto('/#/race-day');

  // A week ahead the next race day opens, and nobody can be ticked off yet.
  await expect(page.getByLabel('Day', { exact: true })).toHaveValue(raceDay);
  await expect(page.getByText('You can tick people off on the day.', { exact: false })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Riley Rider' })).toBeDisabled();
  expect(backend.calls('POST', checkIns)).toBe(0);
  // Emergency contacts are only read, and only printed, when asked for.
  expect(backend.calls('POST', emergencyContacts)).toBe(0);
  await expect(page.getByText('Emergency:', { exact: false })).toHaveCount(0);
  await page.getByLabel('Show emergency contacts').check();
  await expect(page.getByText('Emergency: Cam Rider (Parent), 510-555-0177')).toBeVisible();
  await page.getByRole('button', { name: 'Print the day’s list' }).click();
  expect(await page.evaluate(() => window.printed)).toBe(1);

  await page.emulateMedia({ media: 'print' });
  const course = page.getByRole('region', { name: 'Course marshal' });
  await expect(course.getByText('Riley Rider')).toBeVisible();
  await expect(course.getByText('510-555-0199')).toBeVisible();
  await expect(course.getByText('2 of 6 filled')).toBeVisible();
  await expect(course.locator('.blank')).toHaveCount(3);
  await expect(course.locator('.blank').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Registration' }).locator('.blank')).toHaveCount(0);
  await expect(page.getByText('shred it afterwards', { exact: false })).toBeVisible();
  for (const hidden of [page.locator('.sidebar'), page.locator('.footer'), page.getByLabel('Day', { exact: true }), page.getByRole('button', { name: 'Print the day’s list' })]) await expect(hidden).toBeHidden();
  expect(await course.getByText('Riley Rider').evaluate((node) => getComputedStyle(node).color)).toBe('rgb(0, 0, 0)');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');

  // Another day reads that day's people, and says nothing about contacts until they arrive.
  await page.emulateMedia({ media: 'screen' });
  let answer;
  const asked = new Promise((resolve) => backend.handle('POST', emergencyContacts, async (request) => {
    resolve(request.postDataJSON().p_profile_ids);
    await new Promise((done) => { answer = done; });
    return { body: [] };
  }));
  await page.getByLabel('Day', { exact: true }).selectOption('2027-04-18');
  expect(await asked).toEqual(['vol-sam']);
  await expect(page.getByText('No emergency contact given')).toHaveCount(0);
  answer();
  await expect(page.getByText('No emergency contact given')).toHaveCount(1);
});

test('a leader sees only what they lead, and can change the day', async ({ page, backend }) => {
  await page.clock.setFixedTime(new Date('2027-04-17T14:42:00Z'));
  await signInFixture(page, backend, 'volunteer_leader');
  serveRaceDay(backend, { manages: false, filter: (params) => {
    expect(params.get('or')).toBe(`(leader_id.eq.${user.id},domain_id.in.(team-course))`);
    expect(params.get('event_id')).toBe(`eq.${omniumEventId}`);
  } });
  backend.handle('GET', '/rest/v1/volunteer_leader_domains', (_request, url) => {
    expect(url.searchParams.get('leader_id')).toBe(`eq.${user.id}`);
    return { body: url.searchParams.get('event_id') === `eq.${omniumEventId}` ? [{ id: 'team-course' }] : [] };
  });
  await page.goto('/#/race-day');
  await expect(page.getByText('0 of 3 here')).toBeVisible();
  await page.getByLabel('Day', { exact: true }).selectOption('2027-04-18');
  await expect(page.getByRole('heading', { name: 'Sunday registration' })).toBeVisible();
  await expect(page).toHaveURL(/#\/race-day\?day=2027-04-18$/);
  await page.reload();
  await expect(page.getByLabel('Day', { exact: true })).toHaveValue('2027-04-18');
  await expect(page.getByRole('checkbox', { name: 'Sam Desk' })).toBeDisabled();
});

test('a page left open overnight picks up new signups, opens check-in and prints the whole day', async ({ page, backend }) => {
  // 11:58 PM on Saturday in Pacific.
  await page.clock.setFixedTime(new Date('2027-04-18T06:58:00Z'));
  await signInFixture(page, backend, 'admin');
  let sunday = { ...registration, event_date: '2027-04-18', positions_total: 3, leader: { first_name: 'Shift', last_name: 'Lead', phone: null }, team: { name: 'Desk', leader: { first_name: 'Tia', last_name: 'Team', phone: '510-555-0111' } } };
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', { name: 'Club Crit' });
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [sunday] }));
  backend.reply('POST', checkIns, []);
  const asked = [];
  backend.handle('POST', emergencyContacts, (request) => {
    asked.push(request.postDataJSON().p_profile_ids);
    return { body: [] };
  });
  await page.goto(`/#/race-day?event=${clubEventId}`);
  await expect(page.getByText('Club Crit')).toBeVisible();
  // Shifts usually have no leader of their own; the team's leader is the one to call.
  await expect(page.getByText('Desk · Leader: Tia Team, 510-555-0111')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Sam Desk' })).toBeDisabled();
  await page.getByLabel('Show emergency contacts').check();
  await expect(page.getByText('No emergency contact given')).toHaveCount(1);

  await page.clock.setFixedTime(new Date('2027-04-18T07:05:00Z'));
  sunday = { ...sunday, signups: [...sunday.signups, { id: 's-late', status: 'confirmed', phone: null, volunteer: person('late', 'Lou', 'Late', null) }] };
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await comeBack();
  await expect(page.getByRole('checkbox', { name: 'Lou Late' })).toBeEnabled();
  await expect(page.getByText('0 of 2 here').first()).toBeVisible();
  await expect(page.getByText('No emergency contact given')).toHaveCount(2);
  expect(asked).toEqual([['vol-sam'], ['vol-late', 'vol-sam']]);

  // A failed refresh keeps the list and says so.
  backend.reply('GET', '/rest/v1/volunteer_roles', { message: 'boom' }, 500);
  await comeBack();
  await expect(page.getByRole('alert')).toContainText('We couldn’t check for new signups.');
  await expect(page.getByText('Lou Late')).toBeVisible();

  await page.getByLabel('Find a person or shift').fill('lou');
  await expect(page.getByText('Sam Desk')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await expect(page.getByText('Sam Desk')).toHaveCount(1);
  await expect(page.locator('.blank')).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.getByText('Sam Desk')).toHaveCount(0);
});

test('the page says when there is nothing to run or it can’t load', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer');
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', { message: 'boom' }, 500);
  await page.goto('/#/race-day');
  await expect(page.getByRole('alert')).toHaveText('Could not load the shifts. Try again.');
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('You don’t run any shifts with a date yet.')).toBeVisible();
});
