import { AxeBuilder } from '@axe-core/playwright';
import { test, expect, fixtureSession, role, signInFixture, user } from '../helpers/browser.js';

const signupId = '00000000-0000-4000-8000-000000000012';
const volunteer = {
  id: '00000000-0000-4000-8000-000000000013',
  first_name: 'Roster', last_name: 'Fixture', email: 'roster@example.invalid', phone: '5550102',
};
const signup = { id: signupId, status: 'confirmed', volunteer };

async function openRoster(page, backend, signups) {
  await signInFixture(page, backend, 'volunteer_leader');
  await expect(page).toHaveURL(/#\/leader$/);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [{ ...role, signups: signups() }] }));
  await page.getByRole('link', { name: 'My Roles', exact: true }).click();
  await expect(page.getByRole('heading', { name: role.name })).toBeVisible();
}

test('leader keeps the same team and sees its active-season shift', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer_leader');
  await expect(page).toHaveURL(/#\/leader$/);
  const team = { id: 'fixture-team', name: 'Course Team', leader_id: user.id };
  const currentRole = { ...role, name: '2027 Course Marshal', event_date: '2027-04-17', domain: team };
  backend.reply('GET', '/rest/v1/volunteer_season', [{ active_year: 2027 }]);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', [team]);
  backend.handle('GET', '/rest/v1/volunteer_roles', (_, url) => {
    expect(url.searchParams.get('or')).toContain('event_date.gte.2027-01-01');
    return { body: url.searchParams.has('domain_id') ? [currentRole] : [] };
  });
  await page.getByRole('link', { name: 'My Roles', exact: true }).click();
  await expect(page.getByRole('heading', { name: currentRole.name })).toBeVisible();
  await expect(page.getByText(team.name, { exact: true })).toBeVisible();
});

test('leader shares an invite link for the assigned role', async ({ page, backend }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (value) => { window.fixtureInvite = value; } },
    });
  });
  await openRoster(page, backend, () => [signup]);
  await page.getByRole('button', { name: 'Share invite link' }).click();
  await expect(page.getByText('Invite link copied to clipboard.')).toBeVisible();
  expect(await page.evaluate(() => window.fixtureInvite)).toMatch(new RegExp(`#/signup/${role.id}$`));
});

test('leader edits only the shift phone number of a roster entry and removes it after confirmation', async ({ page, backend }) => {
  let entry = { ...signup, volunteer: { ...volunteer } };
  const signups = '/rest/v1/signups';
  await openRoster(page, backend, () => entry ? [entry] : []);
  backend.handle('PATCH', signups, (request, url) => {
    expect(url.searchParams.get('id')).toBe(`eq.${signupId}`);
    // Removing keeps the signup as cancelled; editing only changes the phone.
    if (request.postDataJSON().status === 'cancelled') entry = null;
    else {
      expect(request.postDataJSON()).toEqual({ phone: '5550199' });
      entry = { ...entry, phone: '5550199' };
    }
    return { body: {} };
  });

  await page.getByRole('button', { name: 'Open volunteer actions' }).press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'View emergency contact' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Edit phone number', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel(/^Edit (first name|last name|email) for/)).toHaveCount(0);
  await page.getByLabel(`Edit phone for this shift for ${volunteer.email}`).fill('5550199');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Phone number updated.')).toBeVisible();
  await expect(page.getByText('5550199', { exact: true })).toBeVisible();
  expect(backend.calls('PATCH', '/rest/v1/profiles')).toBe(0);
  await page.getByRole('button', { name: 'Open volunteer actions' }).press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Remove volunteer', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: /^Remove Roster/ }).getByRole('button', { name: 'Remove volunteer' }).click();
  await expect(page.getByText('Volunteer removed.')).toBeVisible();
  await expect(page.getByText('Roster Fixture', { exact: true })).toHaveCount(0);
  expect(backend.calls('DELETE', signups)).toBe(0);
});

test('an administrator who leads a shift can still edit the volunteer’s name', async ({ page, backend }) => {
  let entry = signup;
  await signInFixture(page, backend, 'admin');
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [{ ...role, signups: [entry] }] }));
  backend.handle('PATCH', '/rest/v1/profiles', (request, url) => {
    expect(url.searchParams.get('id')).toBe(`eq.${volunteer.id}`);
    entry = { ...entry, volunteer: { ...volunteer, ...request.postDataJSON() } };
    return { body: {} };
  });
  backend.reply('PATCH', '/rest/v1/signups', {});
  await page.goto('/#/leader');
  await page.getByRole('button', { name: 'Open volunteer actions' }).click();
  await page.getByRole('button', { name: 'Edit volunteer', exact: true }).click();
  await page.getByLabel(`Edit first name for ${volunteer.email}`).fill('Updated');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Volunteer updated.')).toBeVisible();
  await expect(page.getByText('Updated Fixture', { exact: true })).toBeVisible();
});

test('leader sends a message to a volunteer on the assigned roster', async ({ page, backend }) => {
  const mail = '/functions/v1/send-email';
  await openRoster(page, backend, () => [signup]);
  backend.handle('POST', mail, (request) => {
    expect(request.postDataJSON()).toMatchObject({ to: volunteer.email, subject: 'Fixture shift reminder' });
    expect(request.postDataJSON().html).toContain('Bring a water bottle.');
    return { body: { success: true } };
  });
  await page.getByRole('button', { name: 'Email My Volunteers' }).click();
  await page.getByLabel('Subject').fill('Fixture shift reminder');
  await page.getByLabel('Message').fill('Bring a water bottle.');
  await page.getByRole('button', { name: /send email/i }).click();
  await expect.poll(() => backend.calls('POST', mail)).toBe(1);
});


test('leader assigns and removes roles in their own team', async ({ page, backend }) => {
  const domainId = '00000000-0000-4000-8000-000000000016';
  const domain = { id: domainId, name: 'Fixture Leader Team', leader_id: user.id };
  let assigned = null;
  await signInFixture(page, backend, 'volunteer_leader');
  await expect(page).toHaveURL(/#\/leader$/);
  backend.handle('GET', '/rest/v1/volunteer_leader_domains', (_, url) => {
    expect(url.searchParams.get('leader_id')).toBe(`eq.${user.id}`);
    return { body: [domain] };
  });
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({
    body: [{ ...role, domain_id: assigned }],
  }));
  backend.handle('PATCH', '/rest/v1/volunteer_roles', (request) => {
    assigned = request.postDataJSON().domain_id;
    return { body: {} };
  });
  await page.goto(`/#/admin/domains?manageDomain=${domainId}`);
  await expect(page.getByRole('heading', { name: `Assign Roles to ${domain.name}` })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Create Team' })).toHaveCount(0);
  await page.getByTitle('Add to team').click();
  await expect(page.getByRole('heading', { name: 'Assigned Roles (1)', exact: true })).toBeVisible();
  expect(assigned).toBe(domainId);
  await page.getByTitle('Remove from team').click();
  await expect(page.getByRole('heading', { name: 'Assigned Roles (0)', exact: true })).toBeVisible();
  expect(assigned).toBeNull();
});

test('leader sees how many spots are filled, without counting pending signups', async ({ page, backend }) => {
  const pending = { ...signup, id: '00000000-0000-4000-8000-000000000014', status: 'pending' };
  await openRoster(page, backend, () => [signup, pending]);
  await expect(page.getByText('2 spots still open.')).toBeVisible();
  await expect(page.getByText('1 of 3 filled across 1 shift.')).toBeVisible();
  await expect(page.getByText('2 of 3 open', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /8:00 AM to 10:00 AM Course Marshal/ })).toBeVisible();
});

const raceDayShifts = [
  { name: 'Friday setup', event_date: '2027-04-16', start_time: '12:00:00', end_time: '15:00:00', positions_total: 2 },
  { name: 'Early marshal', event_date: '2027-04-17', start_time: '06:00:00', end_time: '09:00:00', positions_total: 2 },
  { name: 'Midday marshal', event_date: '2027-04-17', start_time: '09:00:00', end_time: '13:00:00', positions_total: 20 },
  { name: 'Late marshal', event_date: '2027-04-17', start_time: '13:00:00', end_time: '16:00:00', positions_total: 1 },
  { name: 'Any time job', event_date: null, start_time: null, end_time: null, positions_total: 1 },
].map((shift, index) => ({
  ...role, ...shift, id: `00000000-0000-4000-8000-0000000005${index}0`,
  signups: shift.name === 'Late marshal' || shift.name === 'Midday marshal' ? [{ ...signup, id: `fixture-signup-${index}` }] : [],
}));

async function openRaceDay(page, backend, now) {
  await signInFixture(page, backend, 'volunteer_leader');
  await expect(page).toHaveURL(/#\/leader$/);
  // The signed-in session would be expired on race day, so the app refreshes it.
  backend.reply('POST', '/auth/v1/token', { ...fixtureSession(), expires_at: Math.floor(now / 1000) + 3600 });
  await page.clock.setFixedTime(now);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/volunteer_roles', raceDayShifts);
  await page.getByRole('link', { name: 'My Roles', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Early marshal/ })).toBeVisible();
}

for (const [when, now, open] of [
  ['before race weekend', '2027-04-10T12:00:00-07:00', 'Friday setup'],
  ['on race morning', '2027-04-17T05:30:00-07:00', 'Early marshal'],
  ['when one shift ends as the next starts', '2027-04-17T09:00:00-07:00', 'Midday marshal'],
  ['after race weekend', '2027-04-20T12:00:00-07:00', 'Any time job'],
]) {
  test(`My Roles opens the next shift ${when}`, async ({ page, backend }) => {
    await openRaceDay(page, backend, new Date(now));
    const expanded = page.getByRole('main').getByRole('heading', { level: 3 }).getByRole('button', { expanded: true });
    await expect(expanded).toHaveCount(1);
    await expect(expanded).toContainText(open);
    await expanded.click();
    await expect(expanded).toHaveCount(0);
  });
}

test('My Roles filters shifts and leaves finished ones out of the open count', async ({ page, backend }) => {
  await openRaceDay(page, backend, new Date('2027-04-17T09:30:00-07:00'));
  // Midday 19 of 20 open, Late full, Any time 1 open. Friday and Early are over.
  await expect(page.getByText('20 spots still open.')).toBeVisible();
  await expect(page.getByText('2 of 22 filled across 3 remaining shifts.')).toBeVisible();
  const days = page.getByRole('main').getByRole('heading', { level: 2 });
  await expect(days).toHaveText([/Saturday, April 17/, 'Flexible date', /Friday, April 16.*Finished/, 'Race-day meeting points']);

  const shifts = page.getByRole('main').getByRole('heading', { level: 3 });
  await page.getByRole('button', { name: 'Needs people' }).click();
  await expect(shifts).toHaveText([/Midday marshal/, /Any time job/]);
  await page.getByRole('button', { name: 'Full', exact: true }).click();
  await expect(shifts).toHaveText([/Late marshal/]);
  await page.getByRole('button', { name: 'All shifts' }).click();
  await expect(shifts).toHaveCount(5);
});

for (const theme of ['light', 'dark']) {
  test(`My Roles fits a phone and keeps contact actions one tap away in ${theme} mode`, async ({ page, backend }) => {
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    const longName = { ...volunteer, first_name: 'Alexandria', last_name: 'Montgomery-Whitfield', email: 'alexandria.montgomery-whitfield@a-long-club-name.example.invalid' };
    await openRoster(page, backend, () => [{ ...signup, volunteer: longName }]);
    await page.setViewportSize({ width: 390, height: 844 });
    const email = page.getByRole('link', { name: `Email Alexandria Montgomery-Whitfield: ${longName.email}` });
    const call = page.getByRole('link', { name: `Call Alexandria Montgomery-Whitfield: ${volunteer.phone}` });
    await expect(email).toHaveAttribute('href', `mailto:${longName.email}`);
    await expect(call).toHaveAttribute('href', `tel:${volunteer.phone}`);
    const menu = page.getByRole('button', { name: 'Open volunteer actions' });
    for (const control of [email, call, menu]) {
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = await control.boundingBox();
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    await menu.click();
    await expect(page.getByRole('button', { name: 'Remove volunteer' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Remove volunteer' })).toHaveCount(0);
    await expect(menu).toBeFocused();
    await page.getByRole('button', { name: 'Add volunteer', exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).include('.leader-dashboard').analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].target}`)).toEqual([]);
  });
}
