import { readFileSync } from 'node:fs';
import { test, expect, role, signInFixture, signInLanding } from '../helpers/browser.js';

test('loads fill counts, filters roles, and opens signup', async ({ page, backend }) => {
  let finish;
  const results = new Promise((resolve) => { finish = resolve; });
  backend.handle('GET', '/rest/v1/volunteer_roles', () => results);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 1 }]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');
  await expect(page.getByText('Loading shifts…')).toBeVisible();
  for (const name of ['Sort by', 'Event day', 'Duration']) {
    await expect(page.getByRole('combobox', { name, exact: true })).toBeVisible();
  }
  finish({ body: [role, { ...role, id: 'other-role', name: 'Registration Desk' }] });
  await expect(page.getByText(role.name, { exact: true })).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Search shifts' });
  await search.fill('Marshal');
  await expect(page.getByText('Registration Desk', { exact: true })).toHaveCount(0);
  await expect(page.getByText('2 of 3 spots open')).toBeVisible();
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
  await expect(page.getByRole('heading', { name: `Sign up for ${role.name}` })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('list', { name: 'Steps to sign up' }).locator('[aria-current="step"]')).toContainText('Have your email and an emergency contact’s name and phone ready');
  await expect(page.getByRole('button', { name: 'Email me my signup link' })).toBeVisible();
  await page.getByRole('dialog').getByRole('link', { name: 'Sign in to use your saved details' }).click();
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to shift signup' })).toHaveAttribute('href', `#/signup/${role.id}`);

});

test('both shift listings thank volunteers and link to five club stories', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  const news = 'https://berkeleybikeclub.org/news';
  const slugs = [
    'berkeley-omnium-volunteer-appreciation-night',
    'the-backbone-of-berkeley-omnium-thank-you-volunteers',
    'thank-you-for-showing-up-berkeley-hills-road-race',
    'thank-you-for-showing-up-berkeley-streets-race',
    'looking-ahead-to-berkeley-omnium-2027',
  ];

  for (const route of ['/', '/#/volunteer']) {
    await page.goto(route);
    const stories = page.getByRole('region', { name: 'Thank you to our volunteers' });
    await expect(stories).toHaveCount(1);
    const links = stories.getByRole('link');
    await expect(links).toHaveCount(slugs.length);
    expect(await links.evaluateAll((elements) => elements.map((link) => link.href)))
      .toEqual(slugs.map((slug) => news + '/' + slug));

    const jobs = page.getByRole('link', { name: 'Duties, time commitment, and required checks' });
    await jobs.focus();
    await page.keyboard.press('Tab');
    if (route === '/') {
      await expect(page.getByRole('button', { name: 'Browse volunteer shifts' })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: 'Where the proceeds go' })).toBeFocused();
      await page.keyboard.press('Tab');
    }
    await expect(links.first()).toBeFocused();
    expect(await stories.evaluate((section) => section.scrollWidth <= section.clientWidth)).toBe(true);
  }
});

for (const { width, height, theme, motion } of [
  { width: 390, height: 844, theme: 'dark', motion: 'reduce' },
  { width: 1280, height: 900, theme: 'light', motion: 'no-preference' },
]) {
  test(`homepage impact traces a shift to youth cycling in ${theme} mode`, async ({ page, backend }) => {
    backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: motion });
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await page.goto('/#/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const shifts = page.getByRole('heading', { level: 2, name: 'Volunteer shifts' });
    const impact = page.getByRole('region', { name: 'What your shift makes possible' });
    const stories = page.getByRole('region', { name: 'Thank you to our volunteers' });
    const steps = impact.getByRole('list');
    await expect(steps.getByRole('heading')).toHaveText(['Take a shift', 'Help run race weekend', 'Support local riders']);
    expect((await shifts.boundingBox()).y).toBeLessThan((await impact.boundingBox()).y);
    expect((await impact.boundingBox()).y).toBeLessThan((await stories.boundingBox()).y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await expect(steps).not.toHaveClass(/in-view/);
    await steps.scrollIntoViewIfNeeded();
    await expect(steps).toHaveClass(/in-view/);
    const first = steps.getByRole('listitem').first();
    const last = steps.getByRole('listitem').last();
    const firstBox = await first.boundingBox();
    const lastBox = await last.boundingBox();
    if (width < 640) expect(lastBox.y).toBeGreaterThan(firstBox.y);
    else expect(lastBox.x).toBeGreaterThan(firstBox.x);
    expect(await first.evaluate((step) => getComputedStyle(step, '::before').animationName))
      .toEqual(motion === 'reduce' ? 'none' : expect.stringContaining('trace-step'));
    const photos = impact.getByRole('img');
    await expect(photos).toHaveCount(3);
    for (const photo of await photos.all()) {
      await expect.poll(() => photo.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
    }

    await impact.getByRole('button', { name: 'Browse volunteer shifts' }).press('Enter');
    await expect(shifts).toBeFocused();
    await expect(shifts).toBeInViewport();
    await expect(page).toHaveURL('/#/');

    await page.goto('/#/volunteer');
    await expect(page.getByRole('heading', { level: 1, name: 'Volunteer shifts' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'What your shift makes possible' })).toHaveCount(0);
  });
}

test('the homepage previews a few shifts per race and links to every shift', async ({ page, backend }) => {
  const shift = (n) => ({
    ...role, id: `00000000-0000-4000-8000-0000000008${String(n).padStart(2, '0')}`, name: `Road race job ${n}`,
    event_date: '2027-04-17', critical_positions_required: 1,
  });
  const quiet = { ...role, id: '00000000-0000-4000-8000-000000000899', name: 'Quiet team job', event_date: '2027-04-17' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [1, 2, 3, 4, 5, 6].map(shift).concat(quiet));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/');

  const roadRace = page.getByRole('region', { name: 'BHRR · Hills Road Race' });
  await expect(roadRace.locator('.role-card')).toHaveCount(4);
  const all = page.locator('.opportunities-summary').getByRole('link', { name: 'Browse all shifts' });
  await expect(all).toHaveAttribute('href', '#/volunteer');
  expect((await all.boundingBox()).y).toBeLessThan((await roadRace.boundingBox()).y);
  await expect(page.getByRole('link', { name: 'Browse every shift by team' })).toHaveAttribute('href', '#/volunteer');
  await expect(page.getByRole('heading', { name: 'Browse by volunteer job' })).toHaveCount(0);

  // A search shows everything it matches, including shifts outside the preview.
  await page.getByRole('searchbox', { name: 'Search shifts' }).fill('Quiet');
  await expect(page.getByRole('heading', { name: 'Browse by volunteer job' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Quiet team job' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search shifts' }).fill('');

  await roadRace.getByRole('button', { name: 'Show all 6 BHRR · Hills Road Race priority shifts' }).click();
  await expect(roadRace.locator('.role-card')).toHaveCount(6);
  await expect(roadRace.getByRole('button', { name: /Show all/ })).toHaveCount(0);

  // The team link opens the full list, including shifts outside the preview.
  await page.getByRole('link', { name: 'Browse every shift by team' }).click();
  await expect(page).toHaveURL('/#/volunteer');
  await expect(page.getByRole('heading', { name: quiet.name })).toBeVisible();
  await expect(page.getByRole('region', { name: 'BHRR · Hills Road Race' }).locator('.role-card')).toHaveCount(6);
  await expect(page.getByRole('heading', { name: 'Browse by volunteer job' })).toBeVisible();
});

test('phone filters keep search and the availability picks visible and retain selections', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, location: 'Finish line' }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');

  await expect(page.getByRole('searchbox', { name: 'Search shifts' })).toBeVisible();
  const quick = page.getByRole('group', { name: 'Quick filters' });
  await expect(quick.getByRole('button', { name: 'Open spots' })).toBeVisible();
  await expect(quick.getByRole('button', { name: 'Most needed' })).toBeVisible();
  // The picks replace the Availability menu, so there is only one control for it.
  await expect(page.getByRole('combobox', { name: 'Availability' })).toHaveCount(0);
  const filters = page.getByRole('button', { name: /^Filters/ });
  const duration = page.getByRole('combobox', { name: 'Duration', exact: true });
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await expect(duration).toBeHidden();
  // The quick filter row sits above the list, so the opened shift can start just below the fold.
  await expect(page.getByText(role.name, { exact: true })).toBeVisible();
  await expect(page.getByText('Finish line', { exact: true })).toBeVisible();
  await expect(page.getByText('3 of 3 spots open', { exact: true })).toBeVisible();

  await filters.press('Enter');
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
  await duration.selectOption('1-or-less');
  await expect(page.getByText('No shifts match these filters.')).toBeVisible();
  await filters.press('Enter');
  await expect(filters).toHaveAccessibleName('Filters (1)');
  await expect(duration).toBeHidden();
  await filters.press('Enter');
  await expect(duration).toHaveValue('1-or-less');
  await duration.selectOption('all');
  await expect(page.getByRole('button', { name: /Other shifts/ })).toBeVisible();
});

test('the signup dialog affiliation select matches the full-width form fields in both themes', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'fixture-team', name: 'Fixture Cycling' }]);
  await page.goto('/#/volunteer');
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
  const affiliation = page.getByRole('combobox', { name: /Team \/ Club Affiliation/ });
  const email = page.getByLabel(/Email Address/);
  await expect(affiliation).toBeVisible();
  expect(await affiliation.boundingBox()).toMatchObject({ width: (await email.boundingBox()).width });
  await expect(affiliation).toHaveCSS('min-height', '44px');
  await expect(affiliation).toHaveCSS('background-color', 'rgb(27, 30, 36)');
  await expect(affiliation).toHaveCSS('color', 'rgb(226, 232, 240)');
  await affiliation.selectOption('fixture-team');
  await expect(affiliation).toHaveValue('fixture-team');

  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  const menu = page.getByRole('button', { name: 'Toggle menu' });
  await menu.click();
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await menu.press('Escape');
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
  await expect(affiliation).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('splits shifts that need people into Hills Road Race and Streets Criterium', async ({ page, backend }) => {
  await page.clock.setFixedTime(new Date('2026-03-01T20:00:00Z'));
  const bhrr = {
    ...role,
    id: '00000000-0000-4000-8000-000000000011',
    name: 'BHRR Course Marshal',
    event_date: '2026-04-18',
    start_time: '07:00:00',
    critical_positions_required: 2,
  };
  const bsc = {
    ...role,
    id: '00000000-0000-4000-8000-000000000012',
    name: 'BSC Course Marshal',
    event_date: '2026-04-19',
    start_time: '09:00:00',
    critical_positions_required: 1,
  };
  const earlier = {
    ...role,
    id: '00000000-0000-4000-8000-000000000013',
    name: 'Packet Pickup',
    event_date: '2026-04-17',
    critical_positions_required: 1,
  };
  backend.reply('GET', '/rest/v1/volunteer_roles', [bsc, earlier, bhrr]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');

  const spotlight = page.getByRole('region', { name: 'Shifts that need people' });
  const hills = spotlight.getByRole('region', { name: /Hills Road Race/ });
  const streets = spotlight.getByRole('region', { name: /Streets Criterium/ });
  await expect(hills.getByRole('heading', { name: 'BHRR Course Marshal' })).toBeVisible();
  await expect(streets.getByRole('heading', { name: 'BSC Course Marshal' })).toBeVisible();
  await expect(spotlight.getByRole('region', { name: 'Other days' }).getByRole('heading', { name: 'Packet Pickup' })).toBeVisible();
  expect((await hills.boundingBox()).y).toBeLessThan((await streets.boundingBox()).y);

  await page.getByRole('combobox', { name: 'Event day', exact: true }).selectOption('bsc');
  await expect(streets.getByRole('heading', { name: 'BSC Course Marshal' })).toBeVisible();
  await expect(spotlight.getByRole('region', { name: /Hills Road Race/ })).toHaveCount(0);
  await expect(spotlight.getByRole('heading', { name: 'Packet Pickup' })).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Event day', exact: true }).selectOption('all');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(hills.getByRole('heading', { name: 'BHRR Course Marshal' })).toBeVisible();
  await expect(streets.getByRole('heading', { name: 'BSC Course Marshal' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('race buttons switch between BHRR and BSC and stay pinned while scrolling', async ({ page, backend }) => {
  const shift = (i, name, eventDate, team) => ({
    ...role, id: `00000000-0000-4000-8000-0000000007${String(i).padStart(2, '0')}`, name, event_date: eventDate,
    critical_positions_required: 1, positions_filled: 0, domain_id: `t${i}`, domain: { id: `t${i}`, name: team },
  });
  const roles = [];
  for (let i = 0; i < 10; i += 1) {
    roles.push(i % 2
      ? shift(i, `Corner marshal ${i}`, '2027-04-18', 'BSC Course Marshals')
      : shift(i, `Registration desk ${i}`, '2027-04-17', 'BHRR Registration'));
  }
  backend.reply('GET', '/rest/v1/volunteer_roles', roles);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/#/volunteer');

  const races = page.getByRole('group', { name: 'Show shifts for' });
  const all = races.getByRole('button', { name: /All shifts/ });
  const bhrr = races.getByRole('button', { name: /BHRR/ });
  const bsc = races.getByRole('button', { name: /BSC/ });
  await expect(all).toHaveAttribute('aria-pressed', 'true');

  await bhrr.click();
  await expect(bhrr).toHaveAttribute('aria-pressed', 'true');
  await expect(all).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('heading', { name: 'Registration desk 0' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Corner marshal 1' })).toHaveCount(0);
  await expect(page.getByLabel('Event day')).toHaveValue('bhrr');

  // Pinned to the top while the list scrolls, so switching never needs a scroll back up.
  await page.mouse.wheel(0, 900);
  await expect.poll(() => races.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await bsc.click();
  await expect(bsc).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Corner marshal 1' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Registration desk 0' })).toHaveCount(0);

  // The menu still offers pre- and post-race; then no race button is pressed.
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Event day').selectOption('pre-race');
  for (const button of [all, bhrr, bsc]) await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('cards name their race, and a season with no published dates uses its shifts', async ({ page, backend }) => {
  // 2031 has no published race weekend, so the dates come from shifts that name their race.
  const shift = (id, name, eventDate, team) => ({
    ...role, id: `00000000-0000-4000-8000-0000000005${id}`, name, event_date: eventDate,
    critical_positions_required: 1, positions_filled: 0,
    ...(team ? { domain_id: `team-${id}`, domain: { id: `team-${id}`, name: team } } : {}),
  });
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    shift('01', 'Course marshal', '2031-04-12', 'BHRR Course Marshals'),
    shift('02', 'Registration Table', '2031-04-12'),
    shift('03', 'Course setup', '2031-04-13', 'BSC Course Setup'),
    shift('04', 'Hay bales', '2031-04-05'),
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');

  const card = (name) => page.locator('.role-card', { has: page.getByRole('heading', { name }) });
  // Named only by its date: Saturday of race weekend is the road race. The race section's heading
  // names the race, so its cards skip the race line; "Other days" cards still need it.
  await expect(page.getByRole('region', { name: 'BSC · Streets Criterium' }).getByRole('heading', { name: 'Course setup' })).toBeVisible();
  await expect(card('Registration Table').locator('.race-line')).toHaveCount(0);
  await expect(card('Hay bales').locator('.race-line')).toContainText('Before race weekend');
  await expect(card('Registration Table').getByText('BHRR · ', { exact: false })).toHaveCount(0);

  await expect(page.getByRole('region', { name: 'BHRR · Hills Road Race' }).getByRole('heading', { name: 'Registration Table' })).toBeVisible();
  await page.getByLabel('Event day').selectOption('bhrr');
  await expect(card('Registration Table')).toBeVisible();
  await expect(card('Course setup')).toHaveCount(0);
});

test('signed-in volunteers can switch races on a phone after a season rollover', async ({ page, backend }) => {
  await signInFixture(page, backend);
  await expect(page).toHaveURL(/#\/my-signups$/);
  const hills = { ...role, name: 'Road crossing', domain: { id: 'hills', name: 'BHRR Course' }, domain_id: 'hills' };
  const streets = { ...role, id: '00000000-0000-4000-8000-000000000029', name: 'BSC Corner Marshal' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [hills, streets]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/volunteer');

  const race = page.getByRole('combobox', { name: 'Event day' });
  const filters = page.getByRole('button', { name: 'Filters', exact: true });
  // The race switch covers both races, so phones keep the full Event day menu behind Filters.
  await expect(race).toBeHidden();
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await filters.click();
  await expect(race).toBeVisible();
  await race.selectOption('bhrr');
  await expect(page.getByText('BSC Corner Marshal', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Road crossing', { exact: true })).toBeVisible();
  await expect(page.locator('.race-line').last()).toContainText('Berkeley Hills Road Race');

  await race.selectOption('bsc');
  await expect(page.getByRole('button', { name: /BHRR Course/ })).toHaveCount(0);
  await expect(page.getByText('BSC Corner Marshal', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('homepage event day filters use the published 2027 race weekend', async ({ page, backend }) => {
  const shifts = [
    ['pre-race', 'Packet pickup', '2027-04-16'],
    ['bhrr', 'Course marshal', '2027-04-17'],
    ['bsc', 'Corner marshal', '2027-04-18'],
    ['post-race', 'Equipment return', '2027-04-19'],
    ['all', 'Supply inventory', null],
  ];
  backend.reply('GET', '/rest/v1/volunteer_roles', shifts.map(([, name, event_date], index) => ({
    ...role,
    id: `00000000-0000-4000-8000-00000000009${index}`,
    name,
    event_date,
    critical_positions_required: 1,
  })));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/');

  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  const eventDay = page.getByRole('combobox', { name: 'Event day', exact: true });
  const spotlight = page.getByRole('region', { name: 'Shifts that need people' });
  await expect(eventDay).toHaveValue('all');
  await expect(spotlight.getByRole('region', { name: 'Other days' })).toBeVisible();
  await expect(spotlight.getByRole('heading', { name: 'Supply inventory', exact: true })).toBeVisible();

  const groupTitle = {
    'pre-race': 'Pre-race',
    bhrr: 'BHRR · Hills Road Race',
    bsc: 'BSC · Streets Criterium',
    'post-race': 'Post-race',
  };
  for (const [filter, name] of shifts.slice(0, -1)) {
    await eventDay.selectOption(filter);
    await expect(spotlight.getByRole('region', { name: groupTitle[filter] }).getByRole('heading', { name, exact: true })).toBeVisible();
    for (const [, otherName] of shifts.filter(([, candidate]) => candidate !== name)) {
      await expect(spotlight.getByRole('heading', { name: otherName, exact: true })).toHaveCount(0);
    }
  }
});

test('the phone homepage reaches the first shift sooner and explains signing up', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, event_date: '2099-04-17', critical_positions_required: 1 }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/');

  const signUp = page.getByRole('button', { name: 'Sign Up', exact: true });
  await expect(signUp).toBeVisible();
  // It sat 1,924px down the page before the phone layout was shortened.
  const bottom = await signUp.evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
  expect(bottom).toBeLessThan(1450);

  // Date and time share a line, and search shares one with Filters.
  const line = (text) => page.locator('.detail-inline', { hasText: text });
  expect((await line('Apr 17').boundingBox()).y).toBe((await line(/AM|PM/).boundingBox()).y);
  const search = await page.getByRole('searchbox', { name: 'Search shifts' }).boundingBox();
  const filters = page.getByRole('button', { name: 'Filters', exact: true });
  expect((await filters.boundingBox()).y).toBe(search.y);

  // Pre-race has no race switch button, so the closed Filters button counts it.
  await filters.click();
  await page.getByRole('combobox', { name: 'Event day', exact: true }).selectOption('pre-race');
  await expect(page.getByRole('button', { name: 'Filters (1)', exact: true })).toBeVisible();

  const guardian = page.getByText(/If you’re under 18, a parent or guardian signs it/);
  await expect(guardian).toBeHidden();
  await page.getByText('How signing up works', { exact: true }).click();
  await expect(guardian).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('homepage leads to volunteer shifts and shows open spots', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 2 }]);
  await page.goto('/#/');
  await expect(page.getByRole('heading', { name: 'Volunteer at the Berkeley Omnium' })).toBeVisible();
  await expect(page.getByText(/help six East Bay high school mountain bike teams/)).toBeVisible();
  // The full shift list is on the homepage, so no extra click to another page is needed.
  await expect(page.getByRole('heading', { level: 2, name: 'Volunteer shifts' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByLabel('Search shifts')).toBeVisible();
  await expect(page.getByText(role.name, { exact: true })).toBeVisible();
  await expect(page.getByText('1 of 3 spots open')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse volunteer shifts' })).toHaveCount(0);
  await expect(page).toHaveURL(/#\/$/);
});

test('each shift links to its job page, falling back to the job list', async ({ page, backend }) => {
  const haybales = { ...role, id: '00000000-0000-4000-8000-000000000041', name: 'Hay bales' };
  const sag = { ...role, id: '00000000-0000-4000-8000-000000000042', name: 'Sag vehicle' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [role, haybales, sag]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');

  const marshal = page.getByRole('link', { name: 'What this job involves: Course marshal', exact: true });
  await expect(marshal).toHaveAttribute('href', '#/roles/course-marshal');
  await expect(marshal).not.toHaveAttribute('target', '_blank');
  const directory = 'https://berkeleyomnium.com/volunteer/roles';
  const fallbacks = page.getByRole('link', { name: 'See all volunteer jobs on berkeleyomnium.com, opens in a new tab' });
  await expect(fallbacks).toHaveCount(2);
  for (const link of await fallbacks.all()) {
    await expect(link).toHaveAttribute('href', directory);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener');
  }

  await page.getByRole('button', { name: 'Details', exact: true }).first().click();
  const details = page.getByRole('dialog', { name: role.name, exact: true });
  await expect(details.getByRole('link', { name: 'What this job involves: Course marshal', exact: true }))
    .toHaveAttribute('href', '#/roles/course-marshal');
});

test('signed-in volunteers see the link to the jobs at each race', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer');
  await expect(page).toHaveURL(/#\/my-signups$/);
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');
  await expect(page.getByRole('link', { name: 'See the jobs at each race on berkeleyomnium.com' }))
    .toHaveAttribute('href', 'https://berkeleyomnium.com/volunteer');
});

test('signed-in volunteers see a greeting, their shift count, their team count, and their shifts marked', async ({ page, backend }) => {
  const other = { ...role, id: '00000000-0000-4000-8000-000000000031', name: 'Feed zone' };
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role }],
  });
  await expect(page).toHaveURL(/#\/my-signups$/);
  backend.reply('GET', '/rest/v1/volunteer_roles', [role, other]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('POST', '/rest/v1/rpc/get_my_team_volunteer_count', [{ team_name: 'Fixture Club', volunteer_count: 4 }]);
  await page.goto('/#/volunteer');
  const welcome = page.getByRole('region', { name: 'Your volunteering' });
  await expect(welcome).toContainText('Hi Test!');
  await expect(welcome).toContainText('You have 1 upcoming shift.');
  await expect(welcome).toContainText('4 volunteers from Fixture Club have signed up this season.');
  const mine = page.locator('.role-card').filter({ hasText: role.name });
  await expect(mine.getByText("You're signed up")).toBeVisible();
  await expect(mine.getByRole('link', { name: `Your shift: ${role.name}` })).toHaveAttribute('href', `#/signup/${role.id}`);
  const open = page.locator('.role-card').filter({ hasText: 'Feed zone' });
  await expect(open.getByRole('button', { name: 'Sign Up' })).toBeVisible();

  // After a reload, sign-in finishes after the page mounts; the summary still loads.
  await page.reload();
  await expect(welcome).toContainText('You have 1 upcoming shift.');
  await expect(mine.getByText("You're signed up")).toBeVisible();
});

test('a signed-in volunteer without shifts is invited to pick one and be first from their team', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer');
  await expect(page).toHaveURL(/#\/my-signups$/);
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('POST', '/rest/v1/rpc/get_my_team_volunteer_count', [{ team_name: 'Fixture Club', volunteer_count: 0 }]);
  await page.goto('/#/volunteer');
  const welcome = page.getByRole('region', { name: 'Your volunteering' });
  await expect(welcome).toContainText("You haven't picked a shift yet. Choose one below. Shifts with critical spots need people most.");
  await expect(welcome).toContainText('No one from Fixture Club has signed up yet this season. Be the first.');
});

test('homepage shows captioned volunteer photos, one on phones', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/');
  const photos = page.getByRole('list', { name: 'Volunteers at past races' }).getByRole('img');
  await expect(photos).toHaveCount(3);
  const leadPhoto = photos.nth(0);
  expect((await leadPhoto.boundingBox()).width).toBeGreaterThan((await photos.nth(1).boundingBox()).width);
  for (const caption of ['Hand up bottles at the feed zone', 'Check riders in at registration', 'Help run the race on course']) {
    await expect(page.getByText(caption, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole('img', { name: 'A smiling volunteer handing up water bottles at a feed zone' })).toBeVisible();
  for (const img of await photos.all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Hand up bottles at the feed zone', { exact: true })).toBeVisible();
  await expect(page.getByText('Check riders in at registration', { exact: true })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Volunteer at the Berkeley Omnium' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('homepage states how proceeds are used and serves a favicon', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  await page.goto('/#/');
  await expect(page.getByRole('heading', { level: 2, name: 'Volunteer shifts' })).toBeVisible();
  const support = page.getByText('Proceeds go to East Bay high school teams in NICA, the National Interscholastic Cycling Association.');
  await expect(support).toBeVisible();
  await expect(page.getByRole('link', { name: 'Where the proceeds go' })).toHaveAttribute('href', 'https://berkeleyomnium.com/impact');
  await expect(page.getByRole('link', { name: 'See the jobs at each race on berkeleyomnium.com' }))
    .toHaveAttribute('href', 'https://berkeleyomnium.com/volunteer');
  await expect(page.getByText('$28,610')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await expect(page.locator('.nav-brand-link')).toHaveAttribute('href', '#/');
  await expect(page).toHaveTitle('Berkeley Omnium Volunteer Hub');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', 'Find a volunteer shift at the Berkeley Omnium and help raise funds for East Bay youth cycling.');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/apple-touch-icon.png');
  const favicon = await page.request.get('/favicon.svg');
  expect(favicon.ok()).toBe(true);
  expect(favicon.headers()['content-type']).toContain('image/svg+xml');
  const touchIcon = await page.request.get('/apple-touch-icon.png');
  expect(touchIcon.ok()).toBe(true);
  expect(touchIcon.headers()['content-type']).toContain('image/png');

  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://volunteer.berkeleyomnium.com/');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://volunteer.berkeleyomnium.com/og-image.jpg');
  const shareImage = await page.request.get('/og-image.jpg');
  expect(shareImage.ok()).toBe(true);
  expect(shareImage.headers()['content-type']).toContain('image/jpeg');
  const { '@graph': graph } = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  const byType = (type) => graph.filter((entity) => entity['@type'] === type);
  const [pageSchema] = byType('WebPage');
  expect(pageSchema.url).toBe('https://volunteer.berkeleyomnium.com/');
  const [club] = byType('SportsOrganization');
  expect(club.name).toBe('Berkeley Bicycle Club');
  expect(pageSchema.publisher['@id']).toBe(club['@id']);
  expect(club.sameAs).toContain('https://www.instagram.com/berkeleybike/');
  // Both race days are described as events and match the dates in the crawler text.
  expect(byType('SportsEvent').map((event) => event.startDate)).toEqual(['2027-04-17', '2027-04-18']);
  expect(pageSchema.about.map((event) => event['@id'])).toEqual(byType('SportsEvent').map((event) => event['@id']));
  await expect(page.locator('#crawl-summary')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Volunteer at the Berkeley Omnium' })).toHaveCount(1);

  const robots = await page.request.get('/robots.txt');
  expect(robots.ok()).toBe(true);
  expect(robots.headers()['content-type']).toContain('text/plain');
  const robotsText = await robots.text();
  expect(robotsText).toContain('Sitemap: https://volunteer.berkeleyomnium.com/sitemap.xml');
  expect(robotsText).not.toContain('<html');

  const sitemap = await page.request.get('/sitemap.xml');
  expect(sitemap.ok()).toBe(true);
  expect(sitemap.headers()['content-type']).toContain('xml');
  const sitemapText = await sitemap.text();
  expect(sitemapText).toContain('<loc>https://volunteer.berkeleyomnium.com/</loc>');
  expect(sitemapText).toContain('<loc>https://volunteer.berkeleyomnium.com/kids</loc>');
  expect(sitemapText).toContain('<loc>https://volunteer.berkeleyomnium.com/board</loc>');
  expect(sitemapText).not.toContain('<html');

  const rewrites = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')).rewrites;
  const sources = rewrites.map((rule) => rule.source);
  expect(sources).toEqual([
    '/volunteer',
    '/volunteer/',
    '/volunteer/:path*',
    '/kids',
    '/kids/',
    '/board',
    '/board/',
    '/for-clubs',
    '/for-clubs/',
    '/bike-race-volunteers',
    '/bike-race-volunteers/',
    '/bike-race-volunteer-timeline',
    '/bike-race-volunteer-timeline/',
    '/volunteer-shift-description',
    '/volunteer-shift-description/',
    '/volunteer-reminder-emails',
    '/volunteer-reminder-emails/',
    '/privacy',
    '/privacy/',
    '/contacts',
    '/contacts/',
  ]);
  expect(sources).not.toContain('/(.*)');
  for (const source of ['/volunteer', '/volunteer/', '/volunteer/:path*']) {
    expect(rewrites.find((rule) => rule.source === source).destination).toBe('/');
  }
  for (const source of ['/contacts', '/contacts/']) {
    expect(rewrites.find((rule) => rule.source === source).destination).toBe('/index.html');
  }
  expect(rewrites.find((rule) => rule.source === '/kids').destination).toBe('/kids.html');
  expect(rewrites.find((rule) => rule.source === '/board').destination).toBe('/board.html');
});

test('crawlers get current text, each page gets its own title, and the footer links the club pages', async ({ page, backend }) => {
  // What a crawler that runs no JavaScript reads.
  const html = await (await page.request.get('/')).text();
  expect(html).toContain('<h1>Volunteer at the Berkeley Omnium</h1>');
  expect(html).toContain('Saturday, April 17');
  expect(html).toContain('You add an emergency contact when you take your first shift.');
  expect(html).not.toContain('Your first visit asks for an emergency contact');
  const kids = await (await page.request.get('/kids.html')).text();
  expect(kids).toContain('Sunday April 18, 2027');
  expect(kids).not.toContain('2026');
  const kidsSchema = JSON.parse(kids.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const clinic = kidsSchema['@graph'].find((entity) => entity['@type'] === 'SportsEvent');
  expect(clinic.startDate).toBe('2027-04-18T11:00:00-07:00');
  expect(clinic.location.name).toBe('Ohlone Park');
  expect(clinic.isAccessibleForFree).toBe(true);

  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  await expect(page).toHaveTitle('Volunteer shifts · Berkeley Omnium Volunteer Hub');
  await page.goto('/#/roles');
  await expect(page).toHaveTitle('Volunteer jobs · Berkeley Omnium Volunteer Hub');
  await page.goto('/#/roles/course-marshal');
  await expect(page).toHaveTitle('Course marshal · Volunteer jobs · Berkeley Omnium Volunteer Hub');
  await page.goto('/#/');
  await expect(page).toHaveTitle('Berkeley Omnium Volunteer Hub');

  const footer = page.getByRole('navigation', { name: 'More from the club' });
  await expect(footer.getByRole('link', { name: 'Kids skills clinic and race' })).toHaveAttribute('href', '/kids');
  await expect(footer.getByRole('link', { name: 'Board of Directors' })).toHaveAttribute('href', '/board');
  await expect(footer.getByRole('link', { name: 'Privacy', exact: true })).toHaveAttribute('href', '/privacy');
});

test('the privacy notice opens from its own address and names who sees volunteer details', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page).toHaveURL(/#\/privacy$/);
  await expect(page).toHaveTitle('Privacy notice · Berkeley Omnium Volunteer Hub');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy notice' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Only the people running the event see your details' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Google Analytics is optional and off until you allow it' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'contact the Berkeley Bicycle Club' }))
    .toHaveAttribute('href', 'https://berkeleybikeclub.org/contact');
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('the kids page, which has no navigation bar, loads without a script error', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/#/kids');
  await expect(page.getByRole('heading', { name: 'Free Kids Skills Clinic and Race' })).toBeVisible();
  await expect(page.locator('.nav-container')).toHaveCount(0);
  // The bar appears on the next page and still hides its title when the links leave no room.
  await page.evaluate(() => { window.location.hash = '/volunteer'; });
  const title = page.locator('.nav-title');
  await expect(title).toBeVisible();
  await expect(title).not.toHaveClass(/visually-hidden/);
  await page.locator('.nav-menu').evaluate((menu) => { menu.style.minWidth = '1100px'; });
  await page.setViewportSize({ width: 1190, height: 800 });
  await expect(title).toHaveClass(/visually-hidden/);
  expect(errors).toEqual([]);
});

test('kids and board pages keep their own canonical URL', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  await page.goto('/kids.html');
  await expect(page).toHaveURL(/\/kids\.html#\/kids$/);
  await expect(page.locator('#crawl-summary')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Free Kids Skills Clinic and Race' })).toHaveCount(1);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://volunteer.berkeleyomnium.com/kids');

  await page.route('https://images.squarespace-cdn.com/**', (request) => request.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"/>',
  }));
  await page.goto('/board.html');
  await expect(page).toHaveURL(/\/board\.html#\/board$/);
  await expect(page.locator('#crawl-summary')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Board of Directors' })).toHaveCount(1);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://volunteer.berkeleyomnium.com/board');
  await expect(page.locator('.nav-brand-link')).toHaveAttribute('href', '/#/');
  await expect(page.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', '/#/auth/login');
  await page.locator('.nav-brand-link').click();
  await expect(page).toHaveURL(/\/#\/$/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://volunteer.berkeleyomnium.com/');
  await expect(page.getByRole('heading', { name: 'Volunteer at the Berkeley Omnium' })).toBeVisible();
});

for (const [status, response, message, raw] of [
  [200, [], 'No shifts are open right now.', null],
  [503, { message: 'Fixture roles unavailable' }, 'Shifts could not load. Check your connection and try again.', 'Fixture roles unavailable'],
]) {
  test(`distinguishes a roles response with status ${status}`, async ({ page, backend }) => {
    backend.reply('GET', '/rest/v1/volunteer_roles', response, status);
    await page.goto('/#/volunteer');
    await expect(page.getByText(message)).toBeVisible();
    if (raw) {
      await expect(page.getByText(raw)).toHaveCount(0);
      await expect(page.getByText('TypeError')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    }
  });
}

test('a failed shift list loads when tried again', async ({ page, backend }) => {
  const open = { ...role, critical_positions_required: 1, positions_filled: 0 };
  backend.reply('GET', '/rest/v1/volunteer_roles', { message: 'Fixture roles unavailable' }, 503);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/volunteer');
  await expect(page.getByRole('alert')).toContainText('Shifts could not load');
  backend.reply('GET', '/rest/v1/volunteer_roles', [open]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: open.name })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('search ignores spaces around the words', async ({ page, backend }) => {
  const sag = {
    ...role,
    id: '00000000-0000-4000-8000-000000000061',
    name: 'Sag vehicle',
    description: 'Drive the van.',
    critical_positions_required: 1,
    positions_filled: 0,
  };
  const other = {
    ...role,
    id: '00000000-0000-4000-8000-000000000062',
    name: 'Registration Table',
    description: 'Check people in.',
    critical_positions_required: 1,
    positions_filled: 0,
  };
  backend.reply('GET', '/rest/v1/volunteer_roles', [sag, other]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/volunteer');
  await page.getByLabel('Search shifts').fill(' sag');
  await expect(page.getByRole('heading', { name: 'Sag vehicle' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Registration Table' })).toHaveCount(0);
  await page.getByLabel('Search shifts').fill('sag vehicle');
  await expect(page.getByRole('heading', { name: 'Sag vehicle' })).toBeVisible();
});

test('a shift card shows one length', async ({ page, backend }) => {
  const estimated = {
    ...role,
    id: '00000000-0000-4000-8000-000000000071',
    name: 'Course marshal - early morning',
    start_time: '07:00:00',
    end_time: '10:45:00',
    estimate_duration_hours: 3.5,
    critical_positions_required: 1,
    positions_filled: 0,
  };
  const clockOnly = {
    ...role,
    id: '00000000-0000-4000-8000-000000000072',
    name: 'Course setup',
    estimate_duration_hours: null,
    critical_positions_required: 1,
    positions_filled: 0,
  };
  backend.reply('GET', '/rest/v1/volunteer_roles', [estimated, clockOnly]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/volunteer');

  const card = (name) => page.locator('.role-card', { has: page.getByRole('heading', { name }) });
  await expect(card('Course marshal - early morning')).toContainText('Est. 3 hours 30 min');
  await expect(card('Course marshal - early morning')).not.toContainText('(~3 hours 45 min)');
  await expect(card('Course setup')).toContainText('(~2 hours)');
  await expect(card('Course setup')).not.toContainText('Est.');

  await card('Course marshal - early morning').getByRole('button', { name: 'Details' }).click();
  const details = page.getByRole('dialog', { name: 'Course marshal - early morning' });
  await expect(details.getByText('Est. duration')).toBeVisible();
  await expect(details.getByText('3 hours 30 min')).toBeVisible();
  await expect(details.getByText('(3 hours 45 min)')).toHaveCount(0);
  await details.getByRole('button', { name: 'Close' }).click();

  await card('Course setup').getByRole('button', { name: 'Details' }).click();
  const setup = page.getByRole('dialog', { name: 'Course setup' });
  await expect(setup.getByText('(2 hours)')).toBeVisible();
  await expect(setup.getByText('Est. duration')).toHaveCount(0);
});


test('each team shows a photo of its job, and shift info describes it', async ({ page, backend }) => {
  const feedZone = { ...role, name: 'Feed zone helper', domain_id: 'fixture-feed', domain: { id: 'fixture-feed', name: 'BHRR Feed Zone' } };
  const lunch = { ...role, id: '00000000-0000-4000-8000-000000000031', name: 'Lunch', domain_id: 'fixture-lunch',
    domain: { id: 'fixture-lunch', name: 'BHRR Lunch' } };
  const committee = { ...role, id: '00000000-0000-4000-8000-000000000032', name: 'Chief ref main POC', domain_id: 'fixture-committee',
    domain: { id: 'fixture-committee', name: 'BHRR Committee' } };
  backend.reply('GET', '/rest/v1/volunteer_roles', [feedZone, lunch, committee]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');

  const rowPhoto = (team) => page.locator('.domain-section', { hasText: team }).locator('.team-photo img');
  // Row photos are decorative because the team name already labels the row.
  await expect(rowPhoto('BHRR Feed Zone')).toHaveAttribute('alt', '');
  await expect(rowPhoto('BHRR Feed Zone')).toHaveAttribute('src', '/images/volunteers/volunteers-01.jpg');
  // A team with no photo of its own job gets its race's photo.
  await expect(rowPhoto('BHRR Lunch')).toHaveAttribute('src', '/images/teams/road-race-pack.jpg');
  // The race committee, formerly the promoter team, keeps the race official photo.
  await expect(rowPhoto('BHRR Committee')).toHaveAttribute('src', '/images/teams/promoter.jpg');
  for (const team of ['BHRR Feed Zone', 'BHRR Lunch']) {
    await expect.poll(() => rowPhoto(team).evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  }

  const feedCard = page.locator('.role-card', { has: page.getByRole('heading', { name: feedZone.name, exact: true }) });
  await feedCard.getByRole('button', { name: 'Details' }).click();
  const details = page.getByRole('dialog', { name: feedZone.name, exact: true });
  const infoPhoto = details.getByRole('img', { name: 'A smiling volunteer handing up water bottles at a feed zone' });
  await expect(infoPhoto).toBeVisible();
  await expect.poll(() => infoPhoto.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
});

test.describe('phone dialog dismissal', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('outside taps close shift details and preserve guest signup edits until discarded', async ({ page, backend }) => {
    backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    backend.reply('GET', '/rest/v1/team_club_affiliations', []);
    await page.goto('/#/');
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    const details = page.getByRole('dialog', { name: role.name, exact: true });
    await expect(details).toBeVisible();
    await page.touchscreen.tap(1, 1);
    await expect(details).toBeHidden();

    const opener = page.getByRole('button', { name: 'Sign Up', exact: true });
    const form = page.getByRole('dialog', { name: `Sign up for ${role.name}` });
    const email = form.getByLabel(/Email Address/);
    const prompt = page.getByRole('dialog', { name: 'Discard changes?' });
    await opener.click();
    await email.fill('draft@example.invalid');
    await page.touchscreen.tap(1, 1);
    await prompt.getByRole('button', { name: 'Keep editing' }).click();
    await expect(prompt).toHaveCount(0);
    await expect(email).toHaveValue('draft@example.invalid');
    await page.touchscreen.tap(1, 1);
    await prompt.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await expect(form).toBeHidden();
    await opener.click();
    await expect(email).toHaveValue('');
    await page.touchscreen.tap(1, 1);
    await expect(form).toBeHidden();
    await expect(prompt).toBeHidden();
  });
});

for (const staffRole of ['admin', 'volunteer_leader']) {
  test(`${staffRole} can browse shifts from the homepage and start a signup`, async ({ page, backend }) => {
    await signInFixture(page, backend, staffRole);
    await expect(page).toHaveURL(signInLanding[staffRole]);
    backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    await page.getByRole('link', { name: 'Berkeley Bicycle Club Omnium Volunteer Hub' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Volunteer shifts' })).toBeVisible();
    await page.getByRole('button', { name: 'Sign Up', exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`#/signup/${role.id}$`));
    await page.getByRole('link', { name: 'Find a shift', exact: true }).click();
    await expect(page).toHaveURL(/#\/volunteer$/);
  });
}

test('quick filters narrow the list in one tap and stay in sync with the Duration menu', async ({ page, backend }) => {
  const short = { ...role, id: '00000000-0000-4000-8000-000000000081', name: 'Water table', start_time: '08:00:00', end_time: '08:45:00', critical_positions_required: 1, positions_filled: 0 };
  const long = { ...role, id: '00000000-0000-4000-8000-000000000082', name: 'Course setup', start_time: '06:00:00', end_time: '12:00:00', critical_positions_required: 1, positions_filled: 0 };
  backend.reply('GET', '/rest/v1/volunteer_roles', [short, long]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/volunteer');
  const quick = page.getByRole('group', { name: 'Quick filters' });
  const shortPick = quick.getByRole('button', { name: '1 hr or less' });
  await expect(page.getByRole('heading', { name: 'Course setup' })).toBeVisible();

  await shortPick.click();
  await expect(shortPick).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Water table' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Course setup' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filters (1)' })).toBeVisible();
  await shortPick.click();
  await expect(shortPick).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('heading', { name: 'Course setup' })).toBeVisible();

  // Open spots and Most needed are one choice, so picking one releases the other.
  const openPick = quick.getByRole('button', { name: 'Open spots' });
  const neededPick = quick.getByRole('button', { name: 'Most needed' });
  await openPick.click();
  await expect(openPick).toHaveAttribute('aria-pressed', 'true');
  await neededPick.click();
  await expect(openPick).toHaveAttribute('aria-pressed', 'false');
  await expect(neededPick).toHaveAttribute('aria-pressed', 'true');
  await neededPick.click();
  await expect(neededPick).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('combobox', { name: 'Duration', exact: true }).selectOption('1-or-less');
  await expect(shortPick).toHaveAttribute('aria-pressed', 'true');
});

test('most needed is course marshal, follow car, and follow leadout car', async ({ page, backend }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T20:00:00Z'));
  const shift = (id, name, extra = {}) => ({
    ...role,
    id,
    name,
    event_date: '2099-04-18',
    critical_positions_required: 1,
    positions_total: 3,
    ...extra,
  });
  const course = shift('00000000-0000-4000-8000-000000000091', 'Course Marshal');
  const cornerPost = shift('00000000-0000-4000-8000-000000000092', 'Course Marshal - Corner 1');
  const follow = shift('00000000-0000-4000-8000-000000000093', 'Follow car - full race');
  const leadout = shift('00000000-0000-4000-8000-000000000094', 'Follow car - leadout');
  const full = shift('00000000-0000-4000-8000-000000000095', 'BSC Course Marshal', { positions_total: 2 });
  const signage = shift('00000000-0000-4000-8000-000000000096', 'Signage for follow cars');
  const sag = shift('00000000-0000-4000-8000-000000000097', 'Sag vehicle', { event_date: '2026-12-10' });
  const corner = shift('00000000-0000-4000-8000-000000000098', 'Corner marshal', { event_date: '2026-12-10' });
  const water = shift('00000000-0000-4000-8000-000000000099', 'Water table', { event_date: '2026-12-10' });
  backend.reply('GET', '/rest/v1/volunteer_roles', [course, cornerPost, follow, leadout, full, signage, sag, corner, water]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: full.id, cnt: 2 }]);
  await page.goto('/#/volunteer');
  await expect(page.getByRole('heading', { name: 'Water table' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'BSC Course Marshal' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show 1 full shift' }).click();
  await expect(page.getByRole('heading', { name: 'BSC Course Marshal' })).toBeVisible();

  await page.getByRole('button', { name: 'Most needed' }).click();
  for (const name of ['Course Marshal', 'Course Marshal - Corner 1', 'Follow car - full race · Stay with the field', 'Follow car - leadout']) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  for (const name of ['BSC Course Marshal', 'Signage for follow cars', 'SAG vehicle · Pick up stranded riders', 'Corner marshal', 'Water table']) {
    await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0);
  }
});

function marshalShifts(backend) {
  const shift = (n, name, day, start, extra = {}) => ({
    ...role, id: `00000000-0000-4000-8000-0000000009${n}`, name, event_date: `2099-04-${day}`, start_time: `${start}:00`,
    end_time: '16:00:00', location: 'Start line', description: 'Help out.', positions_total: 4, critical_positions_required: 1,
    domain_id: `team-${n}`, domain: { id: `team-${n}`, name: `Team ${n}` }, ...extra,
  });
  const early = (day, first) => [0, 1, 2, 3].map((i) => shift(first + i, `Setup ${day}-${i}`, day, '05:00'));
  const hills = shift(30, 'BHRR Course Marshal', 17, '07:00', { positions_total: 38, critical_positions_required: 25 });
  // One signup already covers the only critical spot; most spots are still open.
  const streets = shift(31, 'Course marshal - early morning', 18, '07:15', { positions_total: 11, domain: { id: 'team-31', name: 'BSC Course Marshals' } });
  const full = shift(32, 'Course marshal - late afternoon', 18, '14:15', { domain: { id: 'team-32', name: 'BSC Course Marshals' } });
  const list = [shift(33, 'Post flyers', 10, '09:00'), shift(34, 'Follow car - leadout', 17, '06:00'), ...early(17, 10), ...early(18, 20), hills, streets, full];
  backend.reply('GET', '/rest/v1/volunteer_roles', list);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: streets.id, cnt: 1 }, { role_id: full.id, cnt: 4 }]);
}

test('race course marshals lead the homepage until they are full', async ({ page, backend }) => {
  marshalShifts(backend);
  await page.goto('/');

  const firstIn = (race) => page.getByRole('region', { name: race }).getByRole('heading', { level: 4 }).first();
  await expect(firstIn('BHRR · Hills Road Race')).toHaveText('BHRR Course Marshal');
  await expect(firstIn('BSC · Streets Criterium')).toHaveText('Course marshal - early morning');
  await expect(page.locator('.opening')).toContainText('BHRR Course Marshal');
  await expect(page.getByRole('heading', { name: 'Course marshal - late afternoon' })).toHaveCount(0);
});

test('road race marshals take the homepage suggestion before approved criterium marshals', async ({ page, backend }) => {
  const marshal = (n, name, day, extra = {}) => ({
    ...role, id: `00000000-0000-4000-8000-0000000008${n}`, name, event_date: `2099-04-${day}`, location: 'Start line',
    description: 'Watch a corner.', requirements: 'None', leader_id: 'leader', positions_total: 4, ...extra,
  });
  const hills = marshal(10, 'BHRR Course Marshal', 17);
  const streets = marshal(11, 'BSC Course Marshal', 18, { first_time_friendly: true, critical_positions_required: 4 });
  backend.reply('GET', '/rest/v1/volunteer_roles', [streets, hills]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/');
  const suggestion = page.getByRole('region', { name: 'Suggested shifts' });
  await expect(suggestion.locator('strong')).toHaveText(['BHRR Course Marshal']);
  await expect(suggestion).toContainText('Open shift');
  await expect(suggestion).not.toContainText('First-time volunteers welcome');

  await page.getByRole('button', { name: 'First time', exact: true }).click();
  await expect(suggestion.locator('strong')).toHaveText(['BSC Course Marshal']);
  await page.getByRole('button', { name: 'First time', exact: true }).click();
  await page.getByRole('button', { name: 'Help me choose a shift' }).click();
  await expect(suggestion.locator('strong')).toHaveText(['BHRR Course Marshal', 'BSC Course Marshal']);

  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: hills.id, cnt: 4 }]);
  await page.reload();
  await expect(suggestion.locator('strong')).toHaveText(['BSC Course Marshal']);
});

test('most needed lists race course marshals first when signed in', async ({ page, backend }) => {
  marshalShifts(backend);
  await signInFixture(page, backend);
  await page.goto('/#/volunteer');
  await page.getByRole('button', { name: 'Most needed' }).click();
  await expect(page.locator('.role-card').getByRole('heading', { level: 3 }))
    .toHaveText(['BHRR Course Marshal', 'Course marshal - early morning', 'Follow car - leadout']);
});

test('the shift leader and roster stay on the card for a visitor', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('POST', '/rest/v1/rpc/get_public_shift_leaders', [{ role_id: role.id, display_name: 'Robin Cho' }]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');
  await expect(page.locator('.role-card').getByText('Leader: Robin Cho')).toBeVisible();
  await expect(page.getByText('Signed up:')).toHaveCount(0);
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  const details = page.getByRole('dialog', { name: role.name, exact: true });
  await expect(details.getByText('Leader: Robin Cho')).toBeVisible();
  await expect(details.getByText('Signed up:')).toHaveCount(0);
});

test('the shift leader and roster include confirmed names for an admin', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(signInLanding.admin);
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 1 }]);
  backend.reply('POST', '/rest/v1/rpc/get_public_shift_leaders', [{ role_id: role.id, display_name: 'Robin Cho' }]);
  backend.reply('POST', '/rest/v1/rpc/get_staff_shift_roster', [{ role_id: role.id, display_name: 'Ada Lovelace' }]);
  await page.goto('/#/volunteer');
  await expect(page.locator('.role-card').getByText('Leader: Robin Cho')).toBeVisible();
  await expect(page.getByText('Signed up: Ada Lovelace').first()).toBeVisible();
});

test('shift cards show only what tells shifts apart and line up their buttons', async ({ page, backend }) => {
  const shift = (id, extra) => ({
    ...role, id: `00000000-0000-4000-8000-0000000006${id}`, event_date: '2027-04-17',
    critical_positions_required: 1, ...extra,
  });
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    // The meeting point already names this place, so the card shows it once.
    shift('01', { name: 'Registration Table', location: 'Orinda BART parking lot' }),
    shift('02', { name: 'Course marshal at the far corner of the descent', location: 'Corner 3',
      positions_total: 4, critical_positions_required: 3, description: 'A longer card.' }),
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: '00000000-0000-4000-8000-000000000602', cnt: 2 }]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/volunteer');

  const card = (name) => page.locator('.role-card', { has: page.getByRole('heading', { name }) });
  const registration = card('Registration Table');
  const marshal = card('Course marshal at the far corner of the descent');
  await expect(registration).toContainText('Meet at: Registration, Orinda BART parking lot');
  await expect(registration.getByText('Orinda BART parking lot', { exact: true })).toHaveCount(0);
  await expect(marshal.getByText('Corner 3', { exact: true })).toBeVisible();

  // An open shift needs no badge; one filling up keeps it. No leader means no leader line.
  await expect(registration.locator('.status-badge')).toHaveCount(0);
  await expect(marshal.locator('.status-badge')).toHaveText('Filling Up');
  await expect(registration).not.toContainText('Leader:');
  await expect(registration.locator('svg.icon').first()).toBeVisible();
  await expect(registration).not.toContainText(/[📅🕐📍🚩👥⏱🏁]/u);

  const buttonTop = async (c) => (await c.getByRole('button', { name: 'Details' }).boundingBox()).y;
  expect(Math.abs(await buttonTop(registration) - await buttonTop(marshal))).toBeLessThan(2);
});

test('teams start open and remember keyboard collapse across filtering', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  const team = page.getByRole('button', { name: /Other shifts/ });
  const title = page.getByRole('heading', { name: role.name });
  await expect(title).toBeVisible();
  await expect(page.locator('.role-card svg[aria-hidden="true"]').first()).toBeVisible();
  await expect(page.locator('.role-card')).not.toContainText('Est.');
  await expect(page.locator('.toggle-icon')).toHaveCSS('transition-property', 'transform');
  await team.press('Space');
  await expect(title).toBeHidden();
  const search = page.getByRole('searchbox');
  await search.fill('No matches');
  await expect(team).toBeHidden();
  await search.clear();
  await expect(team).toHaveAttribute('aria-expanded', 'false');
  await team.press('Enter');
  await expect(title).toBeVisible();
  await expect(team).toBeFocused();
});

test('enlarged phone text keeps filters separate and shift actions on screen', async ({ page, backend }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, location: 'Registration tent' }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  await page.addStyleTag({ content: 'html { font-size: 32px !important }' });
  await expect(page.getByRole('button', { name: 'Sign Up', exact: true })).toBeVisible();
  const filters = page.getByRole('button', { name: 'Filters' });
  const search = await page.getByRole('searchbox', { name: 'Search shifts' }).boundingBox();
  expect((await filters.boundingBox()).y).toBeGreaterThanOrEqual(search.y + search.height);
  await filters.press('Enter');
  await expect(page.locator('.toggle-icon')).toHaveCSS('transition-duration', '0s');
  const brand = await page.locator('.nav-title').boundingBox();
  const menu = await page.getByRole('button', { name: 'Toggle menu' }).boundingBox();
  expect(brand.x + brand.width).toBeLessThanOrEqual(menu.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('Back closes the signup and details dialogs instead of leaving the shift list', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/auth/login');
  await page.goto('/#/volunteer');
  const dialog = page.getByRole('dialog', { name: `Sign up for ${role.name}` });
  const signUp = page.getByRole('button', { name: 'Sign Up', exact: true });

  await signUp.click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#\/volunteer$/);

  // Typed details get the same question as closing the dialog any other way.
  await signUp.click();
  await dialog.getByLabel('First Name').fill('Test');
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Keep editing' })).toBeVisible();
  // Pressing Back again while it asks doesn't leave the page and lose the form.
  await page.goBack();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog.getByLabel('First Name')).toHaveValue('Test');
  await page.goBack();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Back from the signup form opened over the details returns to the details.
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await page.getByRole('button', { name: 'Sign up for this shift' }).click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: role.name })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/volunteer$/);
  // Closing a dialog leaves nothing extra in the history.
  await page.goBack();
  await expect(page).toHaveURL(/#\/auth\/login$/);
});

test('a new volunteer can jump to beginner shifts and choose independent signup', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    { ...role, name: 'Registration table', first_time_friendly: true, requirements: 'None', location: 'Tent', leader_id: 'staff' },
    { ...role, id: 'driver', name: 'Setup truck driver' },
    { ...role, id: 'lead', name: 'Kids race', location: 'Start', requirements: 'Lead the race', leader_id: 'staff' },
    { ...role, id: 'incomplete', name: 'Sign pickup', first_time_friendly: true }
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'solo', name: 'N/A' }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const find = page.getByRole('button', { name: 'Find a volunteer shift' });
  await expect(find).toBeInViewport();
  await expect(page.locator('#homepage-volunteer-shifts')).toBeVisible();
  await find.click();
  await expect(page.locator('#homepage-volunteer-shifts')).toBeFocused();
  await expect(page.locator('.starter button')).toBeInViewport();
  await expect(page.locator('.starter')).toContainText('Tent');
  await page.getByRole('button', { name: 'First time', exact: true }).click();
  await expect(page.locator('.role-card')).toHaveCount(1);
  await expect(page.locator('.starter button')).toContainText('Registration table');
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click();
  await page.locator('#pii-affiliation').selectOption({ label: 'I’m volunteering independently' });
  await expect(page.locator('#pii-affiliation')).toHaveValue('solo');
});

for (const [width, height] of [[320,720], [390,844], [1440,900]]) {
  test(`signup errors stay beside the first missing field at ${width}px`, async ({ page, backend }) => {
    backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    backend.reply('GET', '/rest/v1/team_club_affiliations', []);
    await page.setViewportSize({width, height});
    await page.goto('/#/volunteer');
    await page.getByRole('button', {name: 'Sign Up', exact: true}).click();
    const submit = page.getByRole('button', { name: 'Email me my signup link' });
    await submit.click();
    await expect(page.locator('#pii-first')).toBeFocused();
    await expect(page.locator('#pii-issue')).toBeInViewport({ratio: 1});
    await page.locator('#pii-first').fill('Alex');
    await page.locator('#pii-last').fill('Example');
    await page.locator('#pii-email').fill('alex@example.invalid');
    await submit.click();
    await expect(page.locator('#pii-emergency-name')).toBeFocused();
    await expect(page.locator('#pii-issue')).toBeInViewport({ratio: 1});
    await expect(page.locator('#pii-first')).toHaveValue('Alex');
  });
}

test('the finder ranks three complete shifts and respects interests and time', async ({ page, backend }) => {
  const shifts = [1,2,3,4].map(i => ({ ...role, id: String(i), leader_id: 'leader', requirements: 'None',
    name: 'Internal ' + i, public_title: 'Registration ' + i, location: 'Tent', critical_positions_required: i === 4 ? 2 : 0,
    estimate_duration_hours: .25 }));
  backend.reply('GET', '/rest/v1/volunteer_roles', shifts);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  await page.getByText('Help me choose a shift').click();
  await expect(page.locator('.starter button')).toHaveCount(3);
  await expect(page.locator('.starter button').first()).toContainText('Registration 4');
  await expect(page.locator('.role-card').first()).toContainText('15 min');
  await page.getByLabel('Interest', {exact:true}).fill('Registration 2');
  await expect(page.locator('.starter button')).toHaveCount(1);
  await page.getByRole('combobox', {name:'Start time', exact:true}).selectOption('evening');
  await expect(page.getByText(/No reviewed shifts/)).toBeVisible();
});

test('flexible remote helpers match any start period without admitting incomplete shifts', async ({ page, backend }) => {
  const helper = { ...role, name: 'Course map assistant', location: 'Remote', start_time: '00:00:00',
    end_time: '00:00:00', first_time_friendly: true, requirements: 'Send notes to the lead', leader_id: 'staff' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    helper,
    { ...helper, id: 'blank', start_time: null, end_time: null },
    { ...helper, id: 'onsite', location: 'Park' },
    { ...helper, id: 'partial', end_time: null },
    { ...helper, id: 'unapproved', first_time_friendly: false }
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Find a volunteer shift' }).click();
  await page.getByRole('button', { name: 'First time', exact: true }).click();
  await expect(page.locator('.role-card')).toHaveCount(1);
  await page.getByText('Help me choose a shift').click();
  await page.getByLabel('Interest', { exact: true }).fill('remote');
  for (const period of ['morning', 'afternoon', 'evening']) {
    await page.getByRole('combobox', { name: 'Start time', exact: true }).selectOption(period);
    await expect(page.locator('.starter button')).toContainText(helper.name);
    await expect(page.locator('.starter')).toContainText('Flexible');
    await expect(page.locator('.starter')).not.toContainText('Meet at Remote');
  }
  await page.getByRole('combobox', { name: 'Time available', exact: true }).selectOption('1-or-less');
  await expect(page.locator('.starter button')).toHaveCount(0);
});

test('interest, time and search results share one count and prioritize photo titles', async ({ page, backend }) => {
  const job = { ...role, requirements: 'Check in', leader_id: 'staff', location: 'Park', positions_total: 1 };
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    { ...job, name: 'Podium photographer' },
    { ...job, id: 'support', name: 'Awards', description: 'Help with photos', start_time: '15:00', end_time: '16:00' },
    { ...job, id: 'map', name: 'Course map', location: 'Remote', start_time: '00:00', end_time: '00:00', positions_total: 2 },
    { ...job, id: 'delivery', name: 'Delivery', start_time: null, end_time: null, location: null }
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', [{ id: 'solo', name: 'N/A' }]);
  await page.goto('/');
  await page.getByText('Help me choose a shift').click();
  const interest = page.getByLabel('Interest', { exact: true });
  await interest.fill('photography');
  await expect(page.locator('.starter button').first()).toContainText('Podium photographer');
  await expect(page.locator('.role-card')).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Start time', exact: true }).selectOption('afternoon');
  await expect(page.locator('.role-card')).toHaveCount(1);
  await expect(page.locator('.role-card')).toContainText('Awards');
  await interest.fill('remote');
  await expect(page.locator('.opportunities-summary')).toContainText('2 remote openings');
  await expect(page.locator('.role-card')).toHaveCount(1);
  await page.locator('.starter button').click();
  await expect(page.getByText(/Even for remote work/)).toBeVisible();
  await expect(page.getByText(/No club membership needed/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('.role-card')).toHaveCount(4);
  await expect(page.getByRole('link', { name: 'Ask the organizer' })).toHaveAttribute('href', /Delivery.*meeting%20point.*hours/);
  await page.getByLabel('Search shifts').fill('photography');
  await expect(page.locator('.role-card').first()).toContainText('Podium photographer');
});

for (const width of [320, 390]) {
  test(`marshal duties and short option precede signup at ${width}px`, async ({ page, backend }) => {
    backend.reply('GET', '/rest/v1/volunteer_roles', [
      { ...role, name: 'BHRR Course Marshal', leader_id: 'lead', location: 'Orinda BART', first_time_friendly: true,
        requirements: 'Signal drivers and report incidents on WhatsApp.', start_time: '07:00', end_time: '14:00' }
    ]);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    backend.reply('GET', '/rest/v1/team_club_affiliations', []);
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Find a volunteer shift' }).click();
    const short = page.getByRole('button', { name: 'Shifts of 1 hour or less' });
    await expect(short).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.starter p:has-text("WhatsApp") ~ button')).toBeVisible();
    await page.locator('.starter button').click();
    await expect(page.locator('.pii-modal')).toContainText('WhatsApp');
    await page.keyboard.press('Escape');
    await short.click();
    await expect(page.locator('.role-card')).toHaveCount(0);
  });
}

test('the finder keeps time on collapse and separates interest shortcuts from instructor listings', async ({ page, backend }) => {
  const complete = { ...role, location: 'Tent', leader_id: 'staff', requirements: 'Meet the lead',
    first_time_friendly: true, positions_total: 1, event_date: '2099-04-19', end_time: '09:00' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    { ...complete, name: 'BSC Beginner race check-in helper' },
    { ...complete, id: 'coach', name: 'Beginner Race Program Leaders', first_time_friendly: false },
    { ...complete, id: 'inspection', name: 'BHRR Course inspection', event_date: '2099-04-18',
      description: 'Checking cones', start_time: '17:00', end_time: '19:00' },
    { ...complete, id: 'food', name: 'Breakfast', requirements: 'Pick up food the night before.' },
    { ...complete, id: 'unscheduled', name: 'Delivery', start_time: null, end_time: null }
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/');
  await page.getByText('Help me choose a shift').click();
  const query = page.getByLabel('Interest', { exact: true });
  const cards = page.locator('.role-card');
  for (const spelling of ['check in', 'checkin', 'check-in']) {
    await query.fill(spelling);
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('check-in helper');
  }
  await query.fill('beginner');
  await expect(cards.filter({hasText:'Program Leaders'})).toHaveCount(0);
  await expect(cards.filter({hasText:'Course inspection'})).toHaveCount(1);
  await query.fill('Beginner Race Program');
  await expect(cards).toContainText('Instructor role');
  await query.fill('Sunday');
  await expect(cards).toHaveCount(4);
  await expect(cards.filter({hasText:'Breakfast'})).toContainText('Includes work the day before');
  await query.fill('1 hour');
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({hasText:'Breakfast'})).toHaveCount(0);
  await query.fill('');
  await page.getByLabel('Confirmed details only').check();
  await expect(cards).toHaveCount(3);
  await page.getByRole('combobox', {name:'Start time',exact:true}).selectOption('evening');
  await page.getByText('Close shift finder').click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Course inspection');
  await page.getByRole('button',{name:/Remove start time filter/}).click();
  await expect(cards).toHaveCount(3);
  await page.getByRole('button',{name:'Clear filters'}).click();
  await page.getByText('Help me choose a shift').click();
  await expect(cards).toHaveCount(5);
});

test('remote recovery removes only the duration filter', async ({ page, backend }) => {
  const job = { ...role, name: 'Map assistant', location: 'Remote', leader_id: 'staff',
    requirements: 'Review the map', first_time_friendly: true, start_time: '00:00', end_time: '00:00' };
  backend.reply('GET','/rest/v1/volunteer_roles',[job,{ ...job,id:'permit',name:'Permit assistant' },
    { ...job,id:'specialist',first_time_friendly:false }]);
  backend.reply('POST','/rest/v1/rpc/get_confirmed_signup_counts',[]);
  await page.goto('/#/volunteer');
  await page.getByText('Help me choose a shift').click();
  await page.getByLabel('First-time shifts only').check();
  await page.getByLabel('Interest',{exact:true}).fill('remote');
  await page.getByRole('combobox',{name:'Start time',exact:true}).selectOption('evening');
  await page.getByRole('combobox',{name:'Time available',exact:true}).selectOption('1-or-less');
  await expect(page.getByText('2 remote shifts have no time estimate.')).toBeVisible();
  await expect(page.getByText(/No reviewed shifts|Try a shorter/)).toHaveCount(0);
  await page.getByRole('button',{name:'Show remote shifts without a time limit'}).click();
  await expect(page.getByLabel('Interest',{exact:true})).toHaveValue('remote');
  await expect(page.getByRole('combobox',{name:'Start time',exact:true})).toHaveValue('evening');
  await expect(page.locator('.role-card')).toHaveCount(2);
  await expect(page.locator('.role-card').getByText('Time estimate pending')).toHaveCount(2);
});

test('mobile marshal signup keeps the first field above actions and explains minimum staffing', async ({page,backend}) => {
  backend.reply('GET','/rest/v1/volunteer_roles',[{ ...role, name:'BHRR Course Marshal', location:'Orinda BART parking lot',
    positions_total:38, critical_positions_required:25, leader_id:'staff', first_time_friendly:true,
    requirements:'Signal drivers to slow or stop at a road intersection and direct racers through the turn. Use WhatsApp to report incidents. Confirm your post and traffic instructions with the lead. Prepare for seven hours outdoors.' }]);
  backend.reply('POST','/rest/v1/rpc/get_confirmed_signup_counts',[{role_id:role.id,cnt:1}]);
  backend.reply('GET','/rest/v1/team_club_affiliations',[]);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.locator('.role-card')).toContainText('24 more volunteers needed to meet the minimum');
  await expect(page.locator('.role-card')).toContainText('37 of 38 spots open');
  await page.locator('.starter button').click();
  await expect(page.locator('#pii-first')).toBeVisible();
  for(const width of [390,320]){
    await page.setViewportSize({width,height:width===320?720:844});
    if(width===320)await page.locator('#pii-first').focus();
    await expect.poll(async()=>page.locator('#pii-first').evaluate(el =>
      el.getBoundingClientRect().bottom <= document.querySelector('.pii-modal .modal-actions').getBoundingClientRect().top)).toBe(true);
  }
});

test('day phrases and beginner and short searches match the same eligibility filters', async ({ page, backend }) => {
  const shift = { ...role, first_time_friendly: true, requirements: 'Check cones with staff', leader_id: 'lead',
    location: 'Tent', name: 'BHRR Cone crew', end_time: '09:00' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [shift,
    { ...shift, id: 'radio', name: 'BSC Radio team', event_date: '2099-04-19', start_time: '13:00', end_time: '16:00', first_time_friendly: false }
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/');
  await page.getByText('Help me choose a shift').click();
  const query = page.getByLabel('Interest', { exact: true });
  const cards = page.locator('.role-card');
  for (const term of ['Saturday morning', 'no experience', 'beginner', 'short', '1 hour']) {
    await query.fill(term);
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Cone crew');
  }
  await query.fill('Sunday afternoon');
  await expect(cards).toContainText('Radio team');
  await expect(query).toHaveValue('Sunday afternoon');
  await expect(page.getByRole('button', { name: 'Remove Sunday' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Preferred day' })).toHaveValue('bsc');
  await expect(page.getByRole('combobox', { name: 'Start time' })).toHaveValue('afternoon');
  await page.getByRole('combobox', { name: 'Preferred day' }).selectOption('bhrr');
  await expect(query).toHaveValue('afternoon');
  await page.getByRole('button', { name: 'Remove Noon to 5 PM' }).click();
  await expect(query).toHaveValue('');
  await expect(cards).toContainText('Cone crew');
});

test('job matches stay separate from shifts that just meet in the parking lot', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    { ...role, name: 'Parking assistant', location: 'Main gate' },
    { ...role, id: 'other', name: 'Registration', location: 'Parking lot', description: 'Meet in the parking lot at 7 AM.', critical_positions_required: 2 }
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/');
  await page.getByLabel('Search shifts').fill('parking');
  const cards = page.locator('.role-card');
  await expect(cards).toContainText('Parking assistant');
  await page.getByText(/Show meeting location matches/).click();
  await expect(page.getByText(/Matches meeting location/)).toBeVisible();
  await expect(cards).toContainText('Registration');
  await page.getByText(/Show job and volunteer matches/).click();
  await expect(cards).toContainText('Parking assistant');
});

test('Back from My shifts restores the search, controls and position without storing typed text in history', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, name: 'Tent setup' }, { ...role, id: 'second', name: 'Delivery' }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await page.getByText('Help me choose a shift').click();
  await page.getByRole('combobox', { name: 'Start time' }).selectOption('morning');
  await page.getByLabel('Interest', { exact: true }).fill('Tent');
  await expect(page.locator('.role-card')).toHaveCount(1);
  await page.evaluate(() => window.scrollTo({top: 290, behavior: 'instant'}));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(290);
  expect(await page.evaluate(() => JSON.stringify(history.state) + location.href)).not.toContain('Tent');
  await page.getByRole('link', { name: 'My shifts (sign in)' }).click();
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Interest', { exact: true })).toHaveValue('Tent');
  await expect(page.getByRole('combobox', { name: 'Start time' })).toHaveValue('morning');
  await expect(page.locator('.role-card')).toContainText('Tent setup');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(290);
});

test('time limits exclude long, unknown, and multi-day shifts even with optimistic estimates', async ({ page, backend }) => {
  const shift = { ...role, name: 'Registration', leader_id: 'lead', location: 'Tent', requirements: 'Meet the lead' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    shift,
    { ...shift, id: 'long', end_time: '12:00', estimate_duration_hours: 2, description: '2 hours per rotation' },
    { ...shift, id: 'pickup', requirements: 'Pick up supplies the day before.' },
    { ...shift, id: 'unknown', start_time: null, end_time: null },
    { ...shift, id: 'longer', estimate_duration_hours: 3 },
    { ...shift, id: 'short', name: 'Cleanup', end_time: '09:30' },
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/');
  await page.getByText('Help me choose a shift').click();
  const query = page.getByLabel('Interest', { exact: true });
  const cards = page.locator('.role-card');
  await query.fill('2 hours');
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.starter button')).toHaveCount(2);
  await expect(page.getByRole('combobox', { name: 'Time available' })).toHaveValue('max-120');
  await expect(page.getByRole('button', { name: 'Remove Up to 2 hours' })).toBeVisible();
  for (const term of ['up to 90 minutes', '1.5 hrs']) {
    await query.fill(term);
    await expect(cards).toContainText('Cleanup');
  }
  await query.fill('registration 2 hours');
  await expect(cards).toContainText('Registration');
  await page.getByRole('button', { name: 'Remove Up to 2 hours' }).click();
  await expect(query).toHaveValue('registration');
  await expect(cards).toHaveCount(5);
});

test('combined searches synchronize the controls and keep related duties separate', async ({ page, backend }) => {
  const shift = { ...role, location: 'Tent', requirements: 'Check in', leader_id: 'lead', event_date: '2099-04-19' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [
    { ...shift, name: 'BSC Course Marshal', description: 'Signal drivers to slow down' },
    { ...shift, name: 'BHRR Course Marshal', id: 'sat', event_date: '2099-04-18' },
    { ...shift, name: 'Runner', id: 'runner', description: 'Bring water to course marshals' },
    { ...shift, name: 'Follow car - full race', id: 'follow', description: 'Contact SAG for pickups' },
    { ...shift, name: 'Sag vehicle', id: 'sag' },
    { ...shift, name: 'Signage for follow cars', id: 'signs', description: 'Prepare driver labels', event_date: '2099-04-16' }
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 320, height: 667 });
  await page.goto('/');
  await page.getByText('Help me choose a shift').click();
  const query = page.getByLabel('Interest', { exact: true });
  const cards = page.locator('.role-card');
  await query.fill('Sunday morning marshal');
  await expect(cards).toContainText('BSC Course Marshal');
  await expect(page.getByRole('combobox', { name: 'Start time' })).toHaveValue('morning');
  const remove = page.getByRole('button', { name: 'Remove Sunday' });
  expect((await remove.boundingBox()).y - (await query.boundingBox()).y).toBeLessThan(120);
  await page.getByRole('button', { name: 'Saturday Road race (BHRR)' }).click();
  await expect(query).toHaveValue('morning marshal');
  await expect(cards).toContainText('BHRR Course Marshal');
  await page.getByText('Clear filters').click();
  await query.fill('before race weekend');
  await expect(cards).toContainText('Signage for follow cars');
  await query.fill('driver');
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.starter')).toContainText('Stay with the field');
  await expect(page.locator('.starter')).toContainText('Pick up stranded riders');
  await query.fill('SAG');
  await expect(cards).toContainText('Pick up stranded riders');
  await page.getByRole('button', { name: 'Related duties (1)' }).click();
  await expect(cards).toContainText('Stay with the field');
  await expect(page.locator('.starter')).toHaveCount(0);
  await page.getByText(/Show job and volunteer matches/).click();
  await expect(cards).toContainText('Pick up stranded riders');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('forward navigation starts at the full schedule heading and Back restores the homepage', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, critical_positions_required: 2 }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const link = page.getByRole('link', { name: 'Browse all shifts', exact: true });
  await link.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const start = await page.evaluate(() => window.scrollY);
  expect(start).toBeGreaterThan(300);
  await link.click();
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.locator('h1')).toBeInViewport();
  await expect(page.getByLabel('Search shifts')).toBeInViewport();
  await page.goBack();
  await expect(link).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(start);
});

test('a full-only search offers openings on the same team within the original time limit', async ({ page, backend }) => {
  const team = { id: 'registration', name: 'Race office' };
  const full = { ...role, name: 'BikeReg coordinator', domain: team };
  const short = { ...role, id: 'check-in', name: 'Volunteer check-in', domain: team };
  const long = { ...role, id: 'packet-pickup', name: 'Packet pickup', domain: team, end_time: '12:00:00' };
  const other = { ...role, id: 'water', name: 'Water station' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [full, short, long, other]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: full.id, cnt: full.positions_total }]);
  await page.goto('/#/volunteer');
  await page.getByRole('searchbox', { name: 'Search shifts' }).fill('morning 2 hours BikeReg coordinator');
  await page.getByRole('button', { name: 'See similar open shifts' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Showing open shifts from the same team' })).toBeVisible();
  await expect(page.locator('.role-card')).toHaveCount(1);
  await expect(page.locator('.role-card')).toContainText('Volunteer check-in');
  await page.getByRole('button', { name: 'Show all open shifts with these filters' }).click();
  await expect(page.locator('.role-card')).toHaveCount(2);
  await expect(page.locator('.role-card').filter({ hasText: 'Packet pickup' })).toHaveCount(0);
});

test('a suggested job spelling preserves search filters', async ({ page, backend }) => {
  const registration = { ...role, name: 'Registration' };
  backend.reply('GET', '/rest/v1/volunteer_roles', [registration,
    { ...registration, id: 'long-registration', name: 'Registration setup', end_time: '13:00:00' }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  const search = page.getByRole('searchbox', { name: 'Search shifts' });
  await search.fill('morning 2 hours registraton');
  await page.getByRole('button', { name: 'Search for registration' }).click();
  await expect(search).toHaveValue('morning 2 hours registration');
  await expect(page.locator('.role-card')).toHaveCount(1);
});

test('a confirmed remote estimate counts toward the time limit while unknown estimates stay out', async ({ page, backend }) => {
  const known = { ...role, name: 'Course map assistant', location: 'Remote', start_time: '00:00', end_time: '00:00',
    estimate_duration_hours: 1.5 };
  backend.reply('GET', '/rest/v1/volunteer_roles', [known, { ...known, id: 'permit', name: 'Sound permit assistant', estimate_duration_hours: null }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  const search = page.getByRole('searchbox', { name: 'Search shifts' });
  await search.fill('remote 2 hours');
  await expect(page.locator('.role-card')).toHaveCount(1);
  await expect(page.locator('.role-card')).toContainText('About 1 hour 30 min');
  await expect(page.getByText('1 more remote shift has no time estimate.')).toBeVisible();
  await page.getByRole('button', { name: 'Show remote shifts without a time limit' }).click();
  await expect(search).toHaveValue('remote');
  await expect(page.locator('.role-card')).toHaveCount(2);
  const pending = page.locator('.role-card').filter({ hasText: 'Sound permit assistant' });
  await expect(pending).toContainText('Time estimate pending');
  await expect(pending).toContainText('The schedule is flexible. The organizer still needs to confirm how long the work takes.');
  const ask = pending.getByRole('link', { name: 'Ask how long this shift takes' });
  await expect(ask).toHaveCount(1);
  expect(decodeURIComponent(await ask.getAttribute('href')))
    .toBe('mailto:berkeleyomnium@gmail.com?subject=Time estimate for Sound permit assistant');
  await expect(page.locator('.role-card').filter({ hasText: 'Course map assistant' })
    .getByRole('link', { name: 'Ask how long this shift takes' })).toHaveCount(0);
});

const sundayShift = { ...role, event_date: '2027-04-18', location: 'Ohlone Park', leader_id: 'lead', requirements: 'Check in first' };
const sundayMarshals = [
  { ...sundayShift, id: 'early', name: 'Course marshal - early morning', start_time: '07:15:00', end_time: '11:00:00', estimate_duration_hours: 3.5 },
  { ...sundayShift, id: 'middle', name: 'Course marshal - midday', start_time: '10:45:00', end_time: '14:30:00', estimate_duration_hours: 4 },
  { ...sundayShift, id: 'late', name: 'Course marshal - late afternoon', start_time: '14:15:00', end_time: '18:15:00', estimate_duration_hours: 4.5 },
];
const matchingMarshal = { ...sundayShift, id: 'matching', name: 'Course marshal - relief', start_time: '08:00:00', end_time: '12:00:00', estimate_duration_hours: 4 };
const registrationSetup = { ...sundayShift, id: 'setup', name: 'Registration setup', start_time: '08:00:00', end_time: '11:00:00', estimate_duration_hours: 2.5 };

test('Sunday marshal shifts label the scheduled hours and the unconfirmed estimate', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [...sundayMarshals, matchingMarshal, registrationSetup]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/volunteer');
  const card = (name) => page.locator('.role-card', { has: page.getByRole('heading', { name }) });

  for (const [name, hours, span, estimate] of [
    ['Course marshal - early morning', '7:15 AM – 11:00 AM', '3 hours 45 min', '3 hours 30 min'],
    ['Course marshal - midday', '10:45 AM – 2:30 PM', '3 hours 45 min', '4 hours'],
    ['Course marshal - late afternoon', '2:15 PM – 6:15 PM', '4 hours', '4 hours 30 min'],
  ]) {
    await expect(card(name)).toContainText(`Scheduled ${hours} (~${span})`);
    await expect(card(name)).toContainText(`Estimate of ${estimate} is unconfirmed`);
    await expect(card(name)).not.toContainText('Est. ');
    const ask = card(name).getByRole('link', { name: 'Ask about the total time' });
    await expect(ask).toHaveCount(1);
    expect(decodeURIComponent(await ask.getAttribute('href'))).toBe(
      `mailto:berkeleyomnium@gmail.com?subject=Total time for ${name} 2027-04-18 (scheduled ${hours}, listed estimate ${estimate})`);
  }

  // A matching estimate, or a mismatch on another job, keeps the ordinary label.
  await expect(card('Course marshal - relief')).toContainText('Est. 4 hours');
  await expect(card('Registration setup')).toContainText('Est. 2 hours 30 min');
  for (const name of ['Course marshal - relief', 'Registration setup']) {
    await expect(card(name)).not.toContainText('Scheduled');
    await expect(card(name)).not.toContainText('unconfirmed');
    await expect(card(name).getByRole('link', { name: 'Ask about the total time' })).toHaveCount(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await card('Course marshal - early morning').getByRole('button', { name: 'Details' }).click();
  const details = page.getByRole('dialog', { name: 'Course marshal - early morning' });
  await expect(details.getByText('Scheduled 7:15 AM – 11:00 AM (3 hours 45 min)', { exact: true })).toBeVisible();
  await expect(details.getByText('Estimate of 3 hours 30 min is unconfirmed', { exact: true })).toBeVisible();
  await expect(details.getByText('Est. duration')).toHaveCount(0);
  await expect(details.getByRole('link', { name: 'Ask about the total time' })).toHaveCount(1);
  await details.getByRole('button', { name: 'Close' }).click();

  await card('Course marshal - early morning').getByRole('button', { name: 'Sign Up', exact: true }).click();
  const signup = page.getByRole('dialog', { name: 'Sign up for Course marshal - early morning' });
  await expect(signup).toContainText('Scheduled 7:15 AM – 11:00 AM (~3 hours 45 min) · Estimate of 3 hours 30 min is unconfirmed');
  await expect(signup.getByRole('link', { name: 'Ask about the total time' })).toHaveCount(1);
});

test('time filters count the longer value for a marshal shift with an unconfirmed estimate', async ({ page, backend }) => {
  // Scheduled for four hours with a shorter estimate that nobody has confirmed.
  const shortEstimate = { ...matchingMarshal, id: 'short-estimate', name: 'Course marshal - spare', estimate_duration_hours: 2.5 };
  backend.reply('GET', '/rest/v1/volunteer_roles', [...sundayMarshals, matchingMarshal, registrationSetup, shortEstimate]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/volunteer');
  const cards = page.locator('.role-card');
  const heading = (name) => cards.getByRole('heading', { name });
  await expect(cards).toHaveCount(6);
  await page.getByRole('button', { name: 'Help me choose a shift' }).click();

  const available = page.getByRole('combobox', { name: 'Time available' });
  await available.selectOption('2-3');
  await expect(cards).toHaveCount(1);
  await expect(heading('Registration setup')).toBeVisible();
  await available.selectOption('all');

  const confirmed = page.getByRole('checkbox', { name: 'Confirmed details only' });
  await confirmed.check();
  await expect(cards).toHaveCount(2);
  await expect(heading('Course marshal - relief')).toBeVisible();
  await expect(heading('Registration setup')).toBeVisible();
  await confirmed.uncheck();

  await page.getByLabel('Interest', { exact: true }).fill('Sunday 4 hours marshal');
  await expect(cards).toHaveCount(4);
  await expect(heading('Course marshal - early morning')).toBeVisible();
  await expect(heading('Course marshal - midday')).toBeVisible();
  await expect(heading('Course marshal - late afternoon')).toHaveCount(0);
});
