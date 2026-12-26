import AxeBuilder from '@axe-core/playwright';
import { test, expect, profile, role, signInFixture } from '../helpers/browser.js';

const roles = '/rest/v1/volunteer_roles';
const teams = '/rest/v1/volunteer_leader_domains';
const maya = { id: 'maya', first_name: 'Maya', last_name: 'Chen', email: 'maya@example.invalid', phone: '510-555-0100' };
const course = { id: 'team-course', name: 'Course marshals', leader: maya };
const feed = { id: 'team-feed', name: 'Feed zone', leader: null };
const parking = { id: 'team-parking', name: 'Parking', leader: null };

const shift = (id, name, team, fields = {}) => ({ ...role, id, name, domain_id: team?.id ?? null, domain: team ?? null, ...fields });

/** The Roles page over synthetic shifts and teams that keep the changes the page saves. */
async function openRoles(page, backend, { filled = {}, signups = {}, viewport = null } = {}) {
  const state = {
    teams: [course, feed, parking],
    shifts: [
      shift('corner', 'Corner marshal', course, { critical_positions_required: 2 }),
      shift('lead-car', 'Lead car driver', course, { positions_total: 1 }),
      shift('bottles', 'Bottle hand-ups', feed),
      shift('teardown', 'Teardown', null, { positions_total: 20 }),
      shift('last-year', 'Old barrier crew', feed, { event_date: '2020-04-18', critical_positions_required: 3 }),
    ],
    patches: [],
  };
  const withTeam = (record) => ({ ...record, domain: state.teams.find((team) => team.id === record.domain_id) ?? null });
  await signInFixture(page, backend, 'admin');
  await expect(page).toHaveURL(/#\/admin$/);
  if (viewport) await page.setViewportSize(viewport);
  backend.reply('GET', '/rest/v1/profiles', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.handle('GET', teams, () => ({ body: state.teams }));
  backend.handle('GET', roles, (_, url) => {
    const team = url.searchParams.get('domain_id')?.slice(3);
    return { body: state.shifts.filter((record) => !team || record.domain_id === team).map(withTeam) };
  });
  backend.handle('POST', '/rest/v1/rpc/get_confirmed_signup_counts', () => ({
    body: Object.entries(filled).map(([role_id, cnt]) => ({ role_id, cnt })),
  }));
  backend.handle('GET', '/rest/v1/signups', (_, url) => ({ body: signups[url.searchParams.get('role_id').slice(3)] ?? [] }));
  backend.handle('PATCH', roles, (request, url) => {
    const id = url.searchParams.get('id').slice(3);
    state.patches.push({ id, ...request.postDataJSON() });
    state.shifts = state.shifts.map((record) => (record.id === id ? { ...record, ...request.postDataJSON() } : record));
    const { domain: _domain, ...record } = state.shifts.find((candidate) => candidate.id === id);
    return { body: record };
  });
  await page.goto('/#/admin/roles');
  await expect(page.getByRole('heading', { name: 'Shifts', exact: true })).toBeVisible();
  return state;
}

const teamToggle = (page, name) => page.locator('.team-toggle').filter({ hasText: name });
const roleToggle = (page, name) => page.locator('.role-toggle').filter({ hasText: name });

test('the Roles page groups roles by team and opens the teams missing critical people', async ({ page, backend }) => {
  await openRoles(page, backend, { filled: { corner: 1, 'lead-car': 1 } });
  // Last year's role still needs three critical people, but it's over, so it adds nothing here.
  await expect(page.getByText('25 spots still open, 1 critical. 5 shifts in 3 teams.')).toBeVisible();
  await expect(page.locator('.team-name')).toHaveText(['Course marshals', 'Feed zone', 'Parking', 'No team']);
  await expect(teamToggle(page, 'Course marshals')).toHaveAttribute('aria-expanded', 'true');
  await expect(teamToggle(page, 'Course marshals')).toContainText('Led by Maya Chen · 2 shifts');
  await expect(roleToggle(page, 'Corner marshal')).toContainText('1 critical open');
  await expect(roleToggle(page, 'Corner marshal')).toContainText('8:00 – 10:00 AM');
  await expect(roleToggle(page, 'Lead car driver')).toContainText('Full');

  const feedZone = teamToggle(page, 'Feed zone');
  await expect(feedZone).toHaveAttribute('aria-expanded', 'false');
  await feedZone.press('Enter');
  // Finished roles go last and don't ask for people.
  await expect(page.locator('#team-team-feed .role-name')).toHaveText(['Bottle hand-ups', 'Old barrier crew']);
  await expect(roleToggle(page, 'Old barrier crew')).toContainText('Finished');
  await expect(roleToggle(page, 'Old barrier crew')).not.toContainText('critical');

  await teamToggle(page, 'Parking').click();
  await expect(page.getByRole('link', { name: 'Add a shift' })).toHaveAttribute('href', '#/admin/roles/new?domainId=team-parking');
});

test('search and filters open the matching teams, and a changed role stays in view', async ({ page, backend }) => {
  await openRoles(page, backend, { filled: { 'lead-car': 1 } });
  const names = page.locator('.role-name');
  const filter = (name) => page.getByRole('group', { name: 'Show shifts' }).getByRole('button', { name, exact: true });
  const search = page.getByRole('searchbox', { name: 'Search shifts, teams or leaders' });

  await filter('Needs people').click();
  await expect(names).toHaveText(['Corner marshal', 'Bottle hand-ups', 'Teardown']);
  await teamToggle(page, 'Feed zone').click();
  await expect(names).toHaveText(['Corner marshal', 'Teardown']);
  await filter('No leader').click();
  await expect(page.locator('.team-name')).toHaveText(['Feed zone', 'Parking', 'No team']);

  await filter('Critical').click();
  await expect(names).toHaveText(['Corner marshal']);
  await roleToggle(page, 'Corner marshal').click();
  const fewer = page.getByRole('button', { name: 'Fewer critical spots' });
  await fewer.click();
  await fewer.click();
  await expect(roleToggle(page, 'Corner marshal')).not.toContainText('critical');
  await expect(fewer).toBeFocused();
  await expect(names).toHaveText(['Corner marshal']);

  await filter('All').click();
  await search.fill('maya');
  await expect(names).toHaveText(['Corner marshal', 'Lead car driver']);
  await search.fill('zzz');
  await expect(page.getByText('No shifts match. Try another search or filter.')).toBeVisible();
});

test('an admin moves a role to another team and out of every team', async ({ page, backend }) => {
  const state = await openRoles(page, backend);
  await roleToggle(page, 'Corner marshal').click();
  const team = page.getByLabel('Team', { exact: true });
  await expect(team).toHaveValue(course.id);
  await team.selectOption({ label: 'Feed zone' });
  await expect(page.locator('#team-team-feed').getByText('Corner marshal')).toBeVisible();
  await expect(teamToggle(page, 'Course marshals')).toContainText('1 shift');
  await expect(roleToggle(page, 'Corner marshal')).toHaveAttribute('aria-expanded', 'true');
  await expect(team).toBeFocused();
  await team.selectOption({ label: 'No team' });
  await expect(page.locator('#team-no-team').getByText('Corner marshal')).toBeVisible();
  expect(state.patches).toEqual([{ id: 'corner', domain_id: feed.id }, { id: 'corner', domain_id: null }]);
});

test('an admin moves several roles onto and off a team in one place', async ({ page, backend }) => {
  const state = await openRoles(page, backend);
  await page.getByRole('button', { name: 'Open team actions for Course marshals' }).click();
  await page.getByRole('button', { name: 'Move shifts' }).click();
  const dialog = page.getByRole('dialog', { name: 'Shifts on Course marshals' });
  await dialog.getByRole('button', { name: 'Remove Corner marshal' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Removed Corner marshal.');
  // Focus stays in the list being worked through.
  await expect(dialog.getByRole('button', { name: 'Remove Lead car driver' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Add Teardown' }).click();
  await expect(dialog.getByRole('heading', { name: 'On this team (2)' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Without a team (1)' })).toBeVisible();
  expect(state.patches).toEqual([{ id: 'corner', domain_id: null }, { id: 'teardown', domain_id: course.id }]);

  backend.reply('PATCH', roles, { message: 'Fixture save failure' }, 500);
  await dialog.getByRole('button', { name: 'Add Corner marshal' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Fixture save failure');
  await expect(dialog.getByRole('button', { name: 'Add Corner marshal' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open team actions for Course marshals' })).toBeFocused();
});

test('a failed change to a role shows an error and puts the setting back', async ({ page, backend }) => {
  await openRoles(page, backend);
  await roleToggle(page, 'Corner marshal').click();
  backend.reply('PATCH', roles, { message: 'Fixture save failure' }, 500);
  await page.getByRole('checkbox', { name: 'Show on homepage' }).click();
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Fixture save failure');
  await expect(page.getByRole('checkbox', { name: 'Show on homepage' })).not.toBeChecked();
  await page.getByLabel('Team', { exact: true }).selectOption({ label: 'Feed zone' });
  await expect(page.getByLabel('Team', { exact: true })).toHaveValue(course.id);
  await page.getByRole('button', { name: 'More critical spots' }).click();
  await expect(page.getByText('2 of 3', { exact: true })).toBeVisible();
});

test('an admin creates, renames and deletes a team from the Roles page', async ({ page, backend }) => {
  const state = await openRoles(page, backend);
  backend.handle('POST', teams, (request) => {
    const team = { ...request.postDataJSON(), id: 'team-new' };
    state.teams = [...state.teams, team];
    return { body: team };
  });
  backend.handle('PATCH', teams, (request) => {
    state.teams = state.teams.map((team) => (team.id === 'team-new' ? { ...team, ...request.postDataJSON() } : team));
    return { body: state.teams.find((team) => team.id === 'team-new') };
  });
  backend.handle('DELETE', teams, (_, url) => {
    expect(url.searchParams.get('id')).toBe('eq.team-new');
    state.teams = state.teams.filter((team) => team.id !== 'team-new');
    return { body: {} };
  });

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Create team' }).click();
  const create = page.getByRole('dialog', { name: 'Create team' });
  await create.getByRole('button', { name: 'Create team' }).click();
  await expect(create.getByRole('alert')).toHaveText('Enter a team name.');
  await create.getByLabel('Team name').fill('Water');
  await create.getByRole('button', { name: 'Create team' }).click();
  await expect(teamToggle(page, 'Water')).toBeFocused();

  await page.getByRole('button', { name: 'Open team actions for Water' }).click();
  await page.getByRole('button', { name: 'Edit team' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit team' });
  await edit.getByLabel('Team name').fill('Water stations');
  await edit.getByRole('button', { name: 'Save team' }).click();
  await expect(teamToggle(page, 'Water stations')).toBeVisible();

  // A team with roles can't be deleted, so the page says what to do instead of asking.
  await page.getByRole('button', { name: 'Open team actions for Course marshals' }).click();
  await page.getByRole('button', { name: 'Delete team' }).click();
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Move its 2 shifts to another team, then delete it.');
  await page.getByRole('button', { name: 'Open team actions for Water stations' }).click();
  await page.getByRole('button', { name: 'Delete team' }).click();
  await page.getByRole('dialog', { name: 'Delete Water stations?' }).getByRole('button', { name: 'Delete team' }).click();
  await expect(teamToggle(page, 'Water stations')).toHaveCount(0);
  expect(backend.calls('DELETE', teams)).toBe(1);
});

test('an admin removes a volunteer from a role, and a failed roster load can be tried again', async ({ page, backend }) => {
  const filled = { corner: 1 };
  const signups = { corner: [{ id: 'fixture-signup', signed_up_at: '2026-01-02T18:00:00Z', volunteer: { ...profile, first_name: 'Sam', last_name: 'Okafor' } }] };
  await openRoles(page, backend, { filled, signups });
  backend.handle('PATCH', '/rest/v1/signups', (request) => {
    expect(request.postDataJSON()).toEqual({ status: 'cancelled' });
    delete filled.corner;
    signups.corner = [];
    return { body: {} };
  });
  await roleToggle(page, 'Corner marshal').click();
  await expect(page.getByText('Signed up Jan 2', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Open volunteer actions for Sam Okafor' }).click();
  await page.getByRole('button', { name: 'Remove volunteer' }).click();
  await page.getByRole('dialog', { name: 'Remove Sam from Corner marshal?' }).getByRole('button', { name: 'Remove volunteer' }).click();
  await expect(page.getByText('No volunteers yet.')).toBeVisible();
  await expect(roleToggle(page, 'Corner marshal')).toContainText('3 of 3 open');

  backend.reply('GET', '/rest/v1/signups', { message: 'Fixture read failure' }, 400);
  await roleToggle(page, 'Lead car driver').click();
  await expect(page.getByText('Could not load the volunteers.')).toBeVisible();
  backend.reply('GET', '/rest/v1/signups', []);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Could not load the volunteers.')).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
  test(`the Roles page fits a phone in ${theme} mode`, async ({ page, backend }) => {
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await openRoles(page, backend, {
      viewport: { width: 390, height: 844 },
      filled: { corner: 1 },
      signups: { corner: [{ id: 'fixture-signup', signed_up_at: '2026-01-02T18:00:00Z', phone: '510-555-0100',
        volunteer: { ...profile, first_name: 'Alexandria', last_name: 'Montgomery-Whitfield' } }] },
    });
    await roleToggle(page, 'Corner marshal').click();
    await expect(page.getByRole('link', { name: /^Email Alexandria/ })).toBeVisible();
    await page.getByRole('button', { name: 'Assign leader to Feed zone' }).click();
    await page.getByRole('button', { name: 'Open team actions for Course marshals' }).click();
    await expect(page.getByRole('button', { name: 'Delete team' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).include('.roles-list').analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].target}`)).toEqual([]);
  });
}
