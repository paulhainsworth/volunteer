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
    rosterProfile = { ...profile, first_name: 'Updated' };
    return { body: [{ id: profile.id }] };
  });

  await page.getByRole('link', { name: 'Users', exact: true }).click();
  const opener = page.getByRole('button', { name: 'View signups', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Edit User Information' });
  await expect(dialog.getByLabel('Select a role to assign')).toContainText(role.name);
  await dialog.getByLabel('First Name').fill('Updated');
  await dialog.getByRole('button', { name: 'Save Changes' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('cell', { name: /^Updated/ })).toBeVisible();
  await expect(opener).toBeFocused();
  expect(backend.calls('PATCH', '/rest/v1/profiles')).toBe(1);
});

test('an admin can dismiss and reopen the domain email dialog with a fresh draft', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/signups', [{ volunteer: profile }]);

  await page.goto('/#/admin/roles');
  const opener = page.getByRole('button', { name: "Email this domain's volunteers" });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: "Send Email to This Domain's Volunteers" });
  await expect(dialog.getByText(/send an email to 1 volunteer/)).toBeVisible();
  await dialog.getByLabel('Subject').fill('Fixture subject');
  await dialog.getByLabel('Message').fill('Fixture message');
  await expect(dialog.getByRole('button', { name: 'Send Email to 1 Volunteer' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await expect(dialog.getByLabel('Subject')).toHaveValue('');
  await expect(dialog.getByLabel('Message')).toHaveValue('');
  await expect(dialog.getByRole('button', { name: 'Send Email to 1 Volunteer' })).toBeDisabled();
});

test('an admin can switch from assigning a domain leader to adding one', async ({ page, backend }) => {
  const domain = { id: 'fixture-domain', name: 'Fixture Course Domain' };
  await signInFixture(page, backend, 'admin');
  backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, domain_id: domain.id, domain }]);
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', [domain]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/profiles', [profile]);

  await page.goto('/#/admin/roles');
  await page.getByRole('button', { name: 'Add leader', exact: true }).click();
  const assign = page.getByRole('dialog', { name: 'Assign Domain Leader' });
  const leader = assign.getByLabel('Select a leader');
  await leader.selectOption(profile.id);
  await expect(assign.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  await leader.focus();
  await leader.selectOption('__add_new__');

  const add = page.getByRole('dialog', { name: 'Add Volunteer Leader' });
  await expect(add.getByRole('heading', { name: domain.name })).toBeVisible();
  await add.getByRole('button', { name: 'Cancel' }).click();
  await expect(add).toHaveCount(0);
  await expect(leader).toBeFocused();
  await expect(leader).toHaveValue('');
});
