import { test, expect, profile, role, signInFixture } from '../helpers/browser.js';

const roles = '/rest/v1/volunteer_roles';
const counts = '/rest/v1/rpc/get_confirmed_signup_counts';
const profiles = '/rest/v1/profiles';

// Volunteers and organizers are in California, where a date read as UTC midnight shows the day before.
test.use({ timezoneId: 'America/Los_Angeles' });

const feed = { id: 'fixture-feed', name: 'Feed zone', leader: null };
const course = { id: 'fixture-course', name: 'Course', leader: { id: 'fixture-lead', first_name: 'Avery', last_name: 'Chen' } };

/** A Pacific calendar date the given number of days from today. */
function pacificDate(days) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function longDate(isoDate) {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${isoDate}T12:00:00Z`));
}

const makeRole = (id, name, days, fields = {}) => ({ ...role, id, name, event_date: pacificDate(days), domain: course, ...fields });

function replyRoles(backend, list, filled = {}) {
  backend.reply('GET', roles, list);
  backend.reply('POST', counts, Object.entries(filled).map(([role_id, cnt]) => ({ role_id, cnt })));
}

test('the first load shows what to fill first and the right dates, without listing a role twice', async ({ page, backend }) => {
  replyRoles(backend, [
    makeRole('ended', 'Finished shift', -2, { critical_positions_required: 3 }),
    makeRole('soon-short', 'Soon and short', 3, { positions_total: 4 }),
    makeRole('soon-half', 'Soon and half full', 3, { positions_total: 4 }),
    makeRole('far-short', 'Far and short', 40, { positions_total: 4 }),
    makeRole('far-critical', 'Far but critical', 40, { positions_total: 4, critical_positions_required: 3, domain: feed }),
  ], { 'soon-half': 2, 'soon-short': 1, 'far-critical': 1 });
  await signInFixture(page, backend, 'admin');

  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  // 16 spots with 4 filled; the finished shift doesn't count.
  await expect(page.locator('.summary')).toHaveText('12 spots still open, 2 critical. 4 of 16 filled. The next shift is in 3 days.');

  const urgent = page.getByRole('region', { name: 'Fill these first' });
  await expect(urgent.getByRole('link')).toHaveCount(2);
  await expect(urgent.getByRole('link').nth(0)).toContainText('Far but critical');
  await expect(urgent.getByRole('link').nth(0)).toContainText('2 critical open');
  await expect(urgent.getByRole('link').nth(1)).toContainText('Soon and short');
  await expect(urgent.getByRole('link').nth(1)).toContainText('3 of 4 open');

  const days = page.getByRole('region', { name: 'Day by day' });
  const first = days.getByRole('button', { name: longDate(pacificDate(3)) });
  await expect(days.getByRole('button')).toHaveCount(2);
  await expect(first).toContainText('2 shifts · 3 of 8 filled');
  await expect(first).toContainText('5 open');
  await expect(first).toHaveAttribute('aria-expanded', 'false');
  await first.click();
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  await expect(days.getByRole('link', { name: /Soon and half full/ })).toHaveAttribute('href', '#/admin/roles?roster=soon-half');
});

test('race course marshals are listed before critical spots until they are full', async ({ page, backend }) => {
  replyRoles(backend, [
    makeRole('critical', 'Critical shift', 3, { critical_positions_required: 3 }),
    makeRole('bsc', 'BSC Course Marshal', 41, { positions_total: 4 }),
    makeRole('bhrr', 'BHRR Course Marshal', 40, { positions_total: 4 }),
    makeRole('full', 'BSC Course Marshal - late', 41, { positions_total: 1 }),
  ], { bsc: 3, full: 1 });
  await signInFixture(page, backend, 'admin');
  const names = page.getByRole('region', { name: 'Fill these first' }).locator('.role-name');
  await expect(names).toHaveText(['BHRR Course Marshal', 'BSC Course Marshal', 'Critical shift']);
});

test('long lists stay short until opened', async ({ page, backend }) => {
  replyRoles(backend, Array.from({ length: 8 }, (_, index) => makeRole(`short-${index}`, `Short role ${index}`, index + 1)));
  await signInFixture(page, backend, 'admin');
  const urgent = page.getByRole('region', { name: 'Fill these first' });
  await expect(page.locator('.summary')).toContainText('The next shift is tomorrow.');
  await expect(urgent.getByRole('link')).toHaveCount(5);
  await urgent.getByRole('button', { name: 'Show all 8 shifts' }).click();
  await expect(urgent.getByRole('link')).toHaveCount(8);
  await urgent.getByRole('button', { name: 'Show fewer' }).click();
  await expect(urgent.getByRole('link')).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Show all 8 days' })).toBeVisible();
});

test('a calm roster says nothing is urgent, and an empty one asks for the first role', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  await expect(page.getByRole('heading', { name: 'No shifts yet' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Race-day meeting points' })).toBeVisible();

  replyRoles(backend, [makeRole('full', 'Full role', 3)], { full: 3 });
  await page.goto('/#/my-signups');
  await page.goto('/#/admin');
  await expect(page.getByRole('heading', { name: 'Nothing urgent' })).toBeVisible();
  await expect(page.locator('.summary')).toContainText('Every spot is filled.');
  await expect(page.getByRole('region', { name: 'Day by day' })).toContainText('All filled');
});

test('a team without a leader links to the roles that have none', async ({ page, backend }) => {
  replyRoles(backend, [
    makeRole('feed', 'Feed zone helper', 20, { domain_id: feed.id, domain: feed }),
    makeRole('course', 'Course marshal', 20, { domain_id: course.id }),
  ]);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', [feed, course]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await signInFixture(page, backend, 'admin');
  await expect(page.getByRole('heading', { name: 'Feed zone has no leader' })).toBeVisible();
  await page.getByRole('link', { name: 'Assign leader' }).click();
  await expect(page.getByRole('button', { name: 'No leader', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('main')).toContainText('Feed zone');
  await expect(page.getByText('Avery Chen')).toHaveCount(0);
});

test('the waiver count covers only confirmed volunteers and matches the reminder audience', async ({ page, backend }) => {
  const shift = { status: 'confirmed', role };
  const person = (id, fields) => ({ ...profile, id, email: `${id}@example.invalid`, waivers: [], signups: [shift], ...fields });
  const people = [
    person('unsigned'),
    person('old-waiver', { waivers: [{ waiver_version: 0, declared_minor: false, age_assessment_date: '2020-01-01' }] }),
    person('signed', { waivers: [{ waiver_version: 1, declared_minor: false, age_assessment_date: '2020-01-01' }] }),
    person('no-shift', { signups: [] }),
    person('cancelled', { signups: [{ status: 'cancelled', role }] }),
  ];
  backend.reply('GET', profiles, people);
  backend.reply('GET', '/rest/v1/email_digest_settings', { admin_daily_volunteer_summary_enabled: true });
  await signInFixture(page, backend, 'admin');
  await expect(page.getByRole('heading', { name: '2 volunteers haven’t signed the waiver' })).toBeVisible();
  await page.getByRole('link', { name: 'Send reminder' }).click();
  await expect(page.getByRole('button', { name: 'Send Email to 2 Recipients' })).toBeVisible();
});

test('a failed waiver check can be retried and leaves the rest of the dashboard working', async ({ page, backend }) => {
  replyRoles(backend, [makeRole('soon', 'Soon role', 3)]);
  backend.reply('GET', profiles, { message: 'fixture failure' }, 400);
  await signInFixture(page, backend, 'admin');
  await expect(page.getByText('We couldn’t check who has signed.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Fill these first' }).getByRole('link', { name: /Soon role/ })).toBeVisible();
  backend.reply('GET', profiles, [{ ...profile, waivers: [], signups: [{ status: 'confirmed', role }] }]);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: '1 volunteer hasn’t signed the waiver' })).toBeVisible();
  await expect(page.getByText('We couldn’t check who has signed.')).toHaveCount(0);
});

test('once every shift is finished, the dashboard links to setting up next year', async ({ page, backend }) => {
  replyRoles(backend, [{ ...makeRole('done', 'Done role', 3), event_date: '2020-04-18' }]);
  await signInFixture(page, backend, 'admin');
  await expect(page.getByText('All shifts are finished.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Set up next year' })).toHaveAttribute('href', '#/admin/volunteers/season');
});

test('a failed role load says so instead of showing an empty roster', async ({ page, backend }) => {
  backend.reply('GET', roles, { message: 'Roles are unavailable' }, 400);
  await signInFixture(page, backend, 'admin');
  await expect(page.getByRole('alert')).toContainText('Roles are unavailable');
  await expect(page.getByRole('heading', { name: 'No shifts yet' })).toHaveCount(0);
});

test('fits a 320px phone', async ({ page, backend }) => {
  replyRoles(backend, [makeRole('long', 'Neighborhood traffic control and barricade delivery', 3, { positions_total: 20, critical_positions_required: 5, domain: feed })]);
  await signInFixture(page, backend, 'admin');
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(page.getByRole('region', { name: 'Fill these first' }).getByRole('link')).toBeVisible();
  await page.getByRole('region', { name: 'Day by day' }).getByRole('button').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('the admin can request dated totals and see the denominator for returning volunteers', async ({page,backend}) => {
  replyRoles(backend, [role]);
  backend.reply('POST','/rest/v1/rpc/volunteer_outcomes', {
    spots: 50, confirmed: 38, critical: 3, required: 10, people: 30, returning: 12,
    cancelled: 2, live: 1, clubs: 4, inquiries: 7
  });
  await signInFixture(page,backend,'admin');
  await page.getByText('Volunteer and organizer outcomes').click();
  await page.getByRole('button',{name:'Show outcomes'}).click();
  await expect(page.getByText(/12 of 30 confirmed volunteers.*40%/)).toBeVisible();
  await expect(page.getByText(/7 setup emails.*1 of 4/)).toBeVisible();
});
