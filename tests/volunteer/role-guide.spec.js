import { expect, role, signInFixture, test } from '../helpers/browser.js';
import { rolePages } from '../../src/lib/rolePages.js';

const duty = 'Go to your assigned spot: a junction, a driveway, a park entrance or a pedestrian crossing.';

test('each published job has its own volunteer note', () => {
  const notes = Object.values(rolePages).map((job) => job.whyVolunteer);
  for (const note of notes) expect(note).toBeTruthy();
  expect(new Set(notes).size).toBe(notes.length);
});

function listRoles(pageRoles) {
  return (_request, url) => ({
    body: url.searchParams.has('id') ? pageRoles.find((item) => url.searchParams.get('id') === `eq.${item.id}`) || pageRoles[0] : pageRoles,
  });
}

test('a role page lists duties, time, checks, and its open shift', async ({ page, backend }) => {
  const past = { ...role, id: '00000000-0000-4000-8000-000000000011', name: 'Course marshal past', event_date: '2020-04-18' };
  const full = { ...role, id: '00000000-0000-4000-8000-000000000012', name: 'Course marshal full', positions_total: 1 };
  const rows = [role, past, full];
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles(rows));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: full.id, cnt: 1 }]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);

  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ['dark', 'light']) {
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await page.goto('/#/roles/course-marshal');
    await expect(page.getByRole('heading', { level: 1, name: 'Course marshal' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Duties', exact: true })).toBeVisible();
    await expect(page.getByText(duty)).toBeVisible();
    const volunteerNote = page.getByRole('region', { name: 'Why volunteer?' });
    await expect(volunteerNote).toContainText('Your calls help keep the course clear');
    expect((await page.getByRole('button', { name: /See .*open shift/ }).boundingBox()).y)
      .toBeLessThan((await volunteerNote.boundingBox()).y);
    await expect(page.getByRole('heading', { name: 'Time commitment', exact: true })).toBeVisible();
    await expect(page.getByText('During racing', { exact: true })).toBeVisible();
    await expect(page.getByText('Saturday road race · Sunday criterium', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Required checks', exact: true })).toBeVisible();
    await expect(page.getByText('No cycling experience needed', { exact: true })).toBeVisible();
    await expect(page.getByText('Some shifts suit beginners. Check the individual shift requirements.', { exact: true })).toBeVisible();
    await expect(page.getByText('Everyone signs the liability waiver.', { exact: true })).toBeVisible();
    await expect(page.getByText('A parent or guardian signs for anyone under 18.', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: past.name })).toHaveCount(0);
    await expect(page.getByRole('link', { name: full.name })).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    expect(overflow).toBe(false);
  }

  const shift = page.getByRole('link', { name: new RegExp(role.name) });
  await expect(shift).toHaveAttribute('href', `#/signup/${role.id}`);
  await shift.click();
  await expect(page).toHaveURL(new RegExp(`#/signup/${role.id}$`));
  await expect(page.getByRole('heading', { name: 'Sign Up to Volunteer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Duties, time commitment, and required checks' })).toHaveAttribute('href', '#/roles/course-marshal');
});

test('Course Setup shows the leader and public signup information beside each shift', async ({ page, backend }) => {
  const mapper = { ...role, name: 'Setup Mapper' };
  const truck = { ...role, id: '00000000-0000-4000-8000-000000000041', name: 'BHRR Course Setup / Truck Driver' };
  const crew = { ...role, id: '00000000-0000-4000-8000-000000000042', name: 'BSC Course setup' };
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles([mapper, truck, crew]));
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [
    { role_id: truck.id, cnt: 1 }, { role_id: crew.id, cnt: 2 },
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_public_shift_leaders', [
    { role_id: mapper.id, display_name: 'Robin Cho' },
    { role_id: truck.id, display_name: 'Taylor Kim' },
  ]);
  backend.reply('POST', '/rest/v1/rpc/get_public_shift_names', [{ role_id: truck.id, display_name: 'Jamie R.' }]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/roles/course-setup');
  await expect(page.getByRole('region', { name: 'Why volunteer?' })).toContainText('see the course take shape');
  const shifts = page.getByRole('region', { name: 'Open shifts' });
  const mapperLink = shifts.getByRole('link', { name: /^Setup Mapper/ });
  const truckLink = shifts.getByRole('link', { name: /^BHRR Course Setup/ });
  await expect(mapperLink).toContainText('Leader: Robin Cho');
  await expect(mapperLink).toContainText('Signed up: No volunteers yet');
  await expect(truckLink).toContainText('Leader: Taylor Kim');
  await expect(truckLink).toContainText('Signed up: Jamie R.');
  await expect(shifts.getByRole('link', { name: /^BSC Course setup/ })).toContainText('Signed up: 2 volunteers');
  expect(backend.calls('POST', '/rest/v1/rpc/get_staff_shift_roster')).toBe(0);

  await mapperLink.click();
  const summary = page.locator('.role-summary');
  await expect(summary.locator('.detail', { hasText: 'Leader' })).toContainText('Robin Cho');
  await expect(summary).toContainText('Signed up: No volunteers yet');
});

test('an admin sees confirmed names on a job page', async ({ page, backend }) => {
  const mapper = { ...role, name: 'Setup Mapper' };
  await signInFixture(page, backend, 'admin');
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles([mapper]));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: mapper.id, cnt: 1 }]);
  backend.reply('POST', '/rest/v1/rpc/get_staff_shift_roster', [{ role_id: mapper.id, display_name: 'Jamie Rivera' }]);

  await page.goto('/#/roles/course-setup');
  const shifts = page.getByRole('region', { name: 'Open shifts' });
  await expect(shifts.getByRole('link', { name: /^Setup Mapper/ })).toContainText('Signed up: Jamie Rivera');
});

for (const failure of ['once', 'twice']) {
  test(`Marketing job link recovers when its page file fails ${failure}`, async ({ page, backend }) => {
    const marketing = { ...role, name: 'Marketing' };
    backend.reply('GET', '/rest/v1/volunteer_roles', [marketing]);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    let requests = 0;
    await page.route(/\/(?:RoleGuide\.svelte|RoleGuide-[\w-]+\.js)(?:\?|$)/, async (route) => {
      // Vite also serves the component's styles from this URL in development.
      if (new URL(route.request().url()).searchParams.get('type') === 'style') return route.continue();
      requests += 1;
      if (requests <= (failure === 'once' ? 1 : 2)) {
        await route.fulfill({ status: 404, body: 'Not found' });
      } else {
        await route.continue();
      }
    });
    // Record which page load first shows the unavailable message. A message shown on the
    // page that is about to reload would flash before the retry, so it must not appear there.
    await page.addInitScript(() => {
      const load = Number(sessionStorage.getItem('test:page-loads') || 0) + 1;
      sessionStorage.setItem('test:page-loads', String(load));
      new MutationObserver(() => {
        if (sessionStorage.getItem('test:unavailable-on-load')) return;
        if (/is unavailable$/.test(document.querySelector('h1')?.textContent || '')) {
          sessionStorage.setItem('test:unavailable-on-load', String(load));
        }
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    const unavailableOnLoad = () => page.evaluate(() => sessionStorage.getItem('test:unavailable-on-load'));

    await page.goto('/#/volunteer');
    await page.getByRole('link', { name: /What this job involves: Marketing and club outreach/i }).click();

    if (failure === 'twice') {
      await expect(page.getByRole('heading', { name: 'Marketing and club outreach is unavailable' })).toBeVisible();
      expect(requests).toBe(2);
      // The first failure reloads straight away; only the second page load says it's unavailable.
      expect(await unavailableOnLoad()).toBe('2');
      await expect(page.getByRole('link', { name: 'Browse open shifts' }).last()).toHaveAttribute('href', '#/volunteer');
      await page.getByRole('button', { name: 'Reload page' }).click();
    }

    await expect(page).toHaveURL('/#/roles/marketing');
    await expect(page.getByRole('heading', { name: 'Marketing and club outreach' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Duties' })).toBeVisible();
    expect(requests).toBe(failure === 'once' ? 2 : 3);
    if (failure === 'once') expect(await unavailableOnLoad()).toBeNull();
  });
}

test('an unknown role says it is not listed', async ({ page }) => {
  await page.goto('/#/roles/not-a-job');
  await expect(page.getByText("This job isn't listed.")).toBeVisible();
  await expect(page.getByRole('link', { name: 'All jobs' })).toHaveAttribute('href', '#/roles');
  await expect(page.getByRole('link', { name: 'Browse open shifts' })).toHaveAttribute('href', '#/volunteer');
});

test('the job index shows the race weekend, filters jobs, and counts open shifts', async ({ page, backend }) => {
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [role] }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/roles');
  await expect(page.getByRole('heading', { level: 1, name: 'Volunteer jobs' })).toBeVisible();
  // Published counts: 27 jobs, 20 welcome first-timers, 19 need no cycling experience.
  await expect(page.getByText('jobs on race weekend')).toBeVisible();
  await expect(page.locator('.stats dd')).toHaveText(['27', '20', '19']);
  await expect(page.getByRole('figure', { name: 'Race weekend at a glance' })).toBeVisible();

  const marshal = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: /^Course marshal/ }) });
  await expect(marshal.getByRole('link', { name: /^Course marshal/ })).toHaveAttribute('href', '#/roles/course-marshal');
  await expect(marshal).toContainText('When: During racing.');
  await expect(marshal).toContainText('1 open shift');
  await expect(page.getByRole('link', { name: /^Follow car driver/ })).toHaveAttribute('href', '#/roles/follow-car');

  await page.getByRole('button', { name: 'Sunday criterium' }).click();
  await expect(page.getByRole('button', { name: 'Sunday criterium' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: /^Follow car driver/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Announcer/ })).toBeVisible();
  await page.getByLabel('First-timer friendly only').check();
  await expect(page.getByRole('link', { name: /^Announcer/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Kids race helper/ })).toBeVisible();

  await page.getByRole('button', { name: 'Before or after' }).click();
  await expect(page.getByRole('link', { name: /^Race planning and projects/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Course prep days/ })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test('the job index says when open shift counts fail and loads them on retry', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', { message: 'Fixture roles unavailable' }, 503);
  await page.goto('/#/roles');
  await expect(page.getByRole('alert')).toContainText("Open shift counts didn't load.");
  await expect(page.getByText('No open shifts')).toHaveCount(0);
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [role] }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('1 open shift', { exact: true })).toBeVisible();
});

test('a failed shift list can be tried again', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', { message: 'Fixture roles unavailable' }, 503);
  await page.goto('/#/roles/course-marshal');
  await expect(page.getByRole('heading', { name: 'Duties', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Shifts could not load. Check your connection and try again.');
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles([role]));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('link', { name: new RegExp(role.name) })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the BHRR registration photo loads on the job page and the correct shift', async ({ page, backend }) => {
  const bhrr = { ...role, name: 'BHRR Registration' };
  const bsc = {
    ...role, id: '00000000-0000-4000-8000-000000000048', name: 'BSC Registration',
    domain: { id: '00000000-0000-4000-8000-000000000049', name: 'BSC Registration' },
  };
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles([bhrr, bsc]));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);

  const imagePath = '/images/teams/bhrr-registration.jpg';
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#/roles/registration');
    const photo = page.getByRole('img', { name: 'Riders queue at registration tents at the Berkeley Hills Road Race' });
    await expect(photo).toBeVisible();
    await expect(photo).toHaveAttribute('src', imagePath);
    await expect.poll(() => photo.evaluate((img) => img.naturalWidth)).toBe(665);
    await expect(photo).toHaveCSS('object-position', '50% 67%');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }

  await page.goto('/#/volunteer');
  for (const [shift, path] of [[bhrr, imagePath], [bsc, '/images/volunteers/volunteers-03.jpg']]) {
    const card = page.locator('.role-card.compact').filter({ hasText: shift.name });
    await card.getByRole('button', { name: 'Details', exact: true }).click();
    const details = page.getByRole('dialog', { name: shift.name, exact: true });
    const photo = details.getByRole('img');
    await expect(photo).toHaveAttribute('src', path);
    await expect.poll(() => photo.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(details).toBeHidden();
  }
});

test('the club reimburses gas for the sag and the full-race follow car', async ({ page, backend }) => {
  const sag = { ...role, id: '00000000-0000-4000-8000-000000000091', name: 'Sag vehicle', domain: { id: 'drivers', name: 'Follow car' } };
  const fullRace = { ...role, id: '00000000-0000-4000-8000-000000000092', name: 'Follow car - full race' };
  const leadout = { ...role, id: '00000000-0000-4000-8000-000000000093', name: 'Follow car - leadout' };
  const signage = { ...role, id: '00000000-0000-4000-8000-000000000094', name: 'Signage for follow cars' };
  const sentence = 'The club reimburses gas for this vehicle.';
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles([sag, fullRace, leadout, signage]));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);

  await page.goto('/#/roles/full-race-follow-car');
  await expect(page.getByRole('heading', { level: 1, name: 'Full-race follow car' })).toBeVisible();
  await expect(page.getByText(sentence).first()).toBeVisible();
  await page.goto('/#/roles/follow-car');
  await expect(page.getByRole('heading', { level: 1, name: 'Follow car driver' })).toBeVisible();
  await expect(page.getByText(sentence)).toHaveCount(0);

  await page.goto('/#/volunteer');
  await expect(page.locator('.role-card.compact').filter({ hasText: sag.name }).locator('.job-guide')).not.toHaveAttribute('href', '#/roles/follow-car');
  for (const name of [sag.name, fullRace.name]) {
    await expect(page.locator('.role-card.compact').filter({ hasText: name }).getByText(sentence)).toBeVisible();
  }
  for (const name of [leadout.name, signage.name]) {
    await expect(page.locator('.role-card.compact').filter({ hasText: name }).getByText(sentence)).toHaveCount(0);
  }

  await page.locator('.role-card.compact').filter({ hasText: sag.name }).getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'SAG vehicle · Pick up stranded riders', exact: true }).getByText(sentence)).toBeVisible();

  await page.goto(`/#/signup/${sag.id}`);
  await expect(page.getByRole('heading', { level: 2, name: sag.name })).toBeVisible();
  await expect(page.getByText(sentence)).toBeVisible();
  await page.goto(`/#/signup/${leadout.id}`);
  await expect(page.getByRole('heading', { level: 2, name: leadout.name })).toBeVisible();
  await expect(page.getByText(sentence)).toHaveCount(0);

  await signInFixture(page, backend, 'volunteer', {
    search: '?gas=1',
    signups: [
      { id: '00000000-0000-4000-8000-0000000000a1', role_id: sag.id, status: 'confirmed', role: sag },
      { id: '00000000-0000-4000-8000-0000000000a2', role_id: leadout.id, status: 'confirmed', role: leadout },
    ],
  });
  await expect(page.locator('.signup-card').filter({ hasText: sag.name }).getByText(sentence)).toBeVisible();
  await expect(page.locator('.signup-card').filter({ hasText: leadout.name }).getByText(sentence)).toHaveCount(0);
});

test('the follow car photo loads on both driving job pages and its shift details', async ({ page, backend }) => {
  const follow = { ...role, name: 'BHRR Follow-car driver' };
  const sag = {
    ...role, id: '00000000-0000-4000-8000-000000000051', name: 'BHRR Sag',
    domain: { id: '00000000-0000-4000-8000-000000000052', name: 'BHRR Sag' },
  };
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles([follow, sag]));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);

  const imagePath = '/images/teams/bhrr-follow-car.jpg';
  const alt = 'Riders line up beside a follow car before the Berkeley Hills Road Race';
  for (const [job, width] of [['follow-car', 390], ['full-race-follow-car', 1280]]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/#/roles/${job}`);
    const photo = page.getByRole('img', { name: alt });
    await expect(photo).toBeVisible();
    await expect(photo).toHaveAttribute('src', imagePath);
    await expect.poll(() => photo.evaluate((img) => img.naturalWidth)).toBe(768);
    await expect(photo).toHaveCSS('object-position', '50% 68%');
  }

  await page.goto('/#/volunteer');
  const card = page.locator('.role-card.compact').filter({ hasText: follow.name });
  await card.getByRole('button', { name: 'Details', exact: true }).click();
  const details = page.getByRole('dialog', { name: follow.name, exact: true });
  await expect(details.getByRole('img', { name: alt })).toHaveAttribute('src', imagePath);
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();

  await page.locator('.role-card.compact').filter({ hasText: sag.name }).getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByRole('dialog', { name: sag.name, exact: true }).getByRole('img'))
    .toHaveAttribute('src', '/images/teams/follow-car.jpg');
});

test('driving job pages list the USA Cycling license, MVR and insurance; other jobs do not', async ({ page, backend }) => {
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles([]));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  for (const job of ['follow-car', 'full-race-follow-car']) {
    await page.goto(`/#/roles/${job}`);
    const checks = page.getByRole('region', { name: 'Required checks' });
    await expect(checks.getByRole('link', { name: /USA Cycling Domestic Driver License/ }))
      .toHaveAttribute('href', 'https://usacycling.org/get-involved/support-role/domestic-drive-license');
    await expect(checks).toContainText('Motor Vehicle Report submitted through NCSI every two years');
    await expect(checks).toContainText("USA Cycling's secondary auto insurance covers you while you drive.");
  }
  await page.goto('/#/roles/course-marshal');
  await expect(page.getByRole('region', { name: 'Required checks' })).not.toContainText('Driver License');
});

test('the course marshal photo loads on the job page and on road race marshal teams only', async ({ page, backend }) => {
  const roadMarshal = {
    ...role, id: '00000000-0000-4000-8000-000000000061', name: 'Road marshal',
    domain: { id: '00000000-0000-4000-8000-000000000062', name: 'BHRR Course Marshals' },
  };
  const critMarshal = {
    ...role, id: '00000000-0000-4000-8000-000000000063', name: 'Corner marshal',
    domain: { id: '00000000-0000-4000-8000-000000000064', name: 'BSC Course Marshals' },
  };
  backend.handle('GET', '/rest/v1/volunteer_roles', listRoles([roadMarshal, critMarshal]));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);

  const imagePath = '/images/teams/bhrr-course-marshal.jpg';
  await page.goto('/#/roles/course-marshal');
  const photo = page.getByRole('img', { name: 'A course marshal in a yellow vest guides riders through a turn past orange cones, with a Highway Patrol car alongside' });
  await expect(photo).toHaveAttribute('src', imagePath);
  await expect.poll(() => photo.evaluate((img) => img.naturalWidth)).toBe(907);

  await page.goto('/#/volunteer');
  const rowPhoto = (team) => page.locator('.domain-section', { hasText: team }).locator('.team-photo img');
  await expect(rowPhoto('BHRR Course Marshals')).toHaveAttribute('src', imagePath);
  await expect(rowPhoto('BSC Course Marshals')).toHaveAttribute('src', '/images/teams/criterium-corner.jpg');
});

test('a job page shows its duties as plain text, not as a link', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/roles/registration');
  const duties = page.getByRole('region', { name: 'Duties' });
  await expect(duties).toBeVisible();
  expect(await duties.evaluate((el) => getComputedStyle(el).textDecorationLine)).not.toContain('underline');
});
