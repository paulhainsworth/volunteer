import { expect, profile, role, signInFixture, test } from '../helpers/browser.js';

test('an admin edits a user and focus returns to the roster control', async ({ page, backend }) => {
  let rosterProfile = profile;
  await signInFixture(page, backend, 'admin');
  backend.handle('GET', '/rest/v1/profiles', () => ({ body: [rosterProfile] }));
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('GET', '/rest/v1/signups', []);
  backend.handle('PATCH', '/rest/v1/profiles', (request, url) => {
    expect(url.searchParams.get('id')).toBe(`eq.${profile.id}`);
    expect(request.postDataJSON()).toMatchObject({ first_name: 'Updated' });
    // Access changes only through its own confirmed menu.
    expect(request.postDataJSON()).not.toHaveProperty('role');
    rosterProfile = { ...profile, first_name: 'Updated' };
    return { body: [{ id: profile.id }] };
  });

  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await page.getByRole('button', { name: /^Test Volunteer/ }).click();
  const opener = page.getByRole('button', { name: 'Edit details', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Edit details' });
  await dialog.getByLabel('First Name').fill('Updated');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Updated Volunteer/ })).toBeVisible();
  await expect(opener).toBeFocused();
  expect(backend.calls('PATCH', '/rest/v1/profiles')).toBe(1);
});

test('an admin can dismiss and reopen the team email dialog with a fresh draft', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/signups', [{ volunteer: profile }]);

  await page.goto('/#/admin/roles');
  const menu = page.getByRole('button', { name: 'Open team actions for No team' });
  const emailVolunteers = page.getByRole('button', { name: 'Email volunteers', exact: true });
  await menu.click();
  await emailVolunteers.click();
  const dialog = page.getByRole('dialog', { name: "Send Email to This Team's Volunteers" });
  await expect(dialog.getByText(/send an email to 1 volunteer/)).toBeVisible();
  await dialog.getByLabel('Subject').fill('Fixture subject');
  await dialog.getByLabel('Message').fill('Fixture message');
  await expect(dialog.getByRole('button', { name: 'Send Email to 1 Volunteer' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(menu).toBeFocused();

  await menu.click();
  await emailVolunteers.click();
  await expect(dialog.getByLabel('Subject')).toHaveValue('');
  await expect(dialog.getByLabel('Message')).toHaveValue('');
  await expect(dialog.getByRole('button', { name: 'Send Email to 1 Volunteer' })).toBeDisabled();
});

test('changing a team’s leader makes the new person a leader and emails them', async ({ page, backend }) => {
  const maya = { id: 'fixture-leader', first_name: 'Maya', last_name: 'Chen', email: 'maya@example.invalid' };
  const next = { ...profile, first_name: 'Sam', last_name: 'Okafor', email: 'sam@example.invalid', phone: '510-555-0100', role: 'volunteer' };
  let team = { id: 'fixture-domain', name: 'Fixture Course Team', leader: maya };
  await signInFixture(page, backend, 'admin');
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: [{ ...role, domain_id: team.id, domain: team }] }));
  backend.handle('GET', '/rest/v1/volunteer_leader_domains', () => ({ body: [team] }));
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/volunteer_contacts', []);
  backend.reply('GET', '/rest/v1/profiles', [next]);
  // create-leader gives the account leader access, which a direct change to the team can't do.
  backend.handle('POST', '/functions/v1/create-leader', (request) => {
    expect(request.postDataJSON()).toEqual({
      domainId: team.id, first_name: 'Sam', last_name: 'Okafor', email: next.email, phone: next.phone,
    });
    team = { ...team, leader: next };
    return { body: { success: true, userId: next.id } };
  });
  backend.handle('POST', '/functions/v1/send-email', (request) => {
    expect(request.postDataJSON().to).toBe(next.email);
    return { body: { success: true } };
  });

  await page.goto('/#/admin/roles');
  const menu = page.getByRole('button', { name: `Open team actions for ${team.name}` });
  const teamToggle = page.locator('.team-toggle').filter({ hasText: team.name });
  const form = page.getByRole('form', { name: `Assign a leader to ${team.name}` });
  await menu.click();
  await expect(page.getByRole('link', { name: 'Email Maya Chen' })).toHaveAttribute('href', 'mailto:maya@example.invalid');
  await page.getByRole('button', { name: 'Change leader', exact: true }).click();
  await expect(form).toContainText('This person will replace Maya Chen as the team’s leader.');
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toHaveCount(0);
  await expect(teamToggle).toBeFocused();

  await menu.click();
  await page.getByRole('button', { name: 'Change leader', exact: true }).click();
  await form.getByLabel('First name').fill('Sam');
  await form.getByRole('button', { name: /sam@example\.invalid/ }).click();
  await form.getByRole('button', { name: 'Assign leader' }).click();
  await expect(teamToggle).toContainText('Led by Sam Okafor');
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Sam Okafor now leads Fixture Course Team. We emailed the invitation to sam@example.invalid.');
  expect(backend.calls('PATCH', '/rest/v1/volunteer_leader_domains')).toBe(0);
});
