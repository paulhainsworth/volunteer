import { expect, role, signInFixture, test } from '../helpers/browser.js';

const signupId = '00000000-0000-4000-8000-000000000025';
const publicNames = '/rest/v1/rpc/get_public_shift_names';
const preference = '/rest/v1/rpc/get_my_shift_name_sharing';
const updatePreference = '/rest/v1/rpc/set_my_shift_name_sharing';

test('visitors find a friend’s exact shift using their public name', async ({ page, backend }) => {
  const other = { ...role, id: '00000000-0000-4000-8000-000000000026', name: 'Water Station' };
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    return { body: url.searchParams.has('id') ? role : [role, other] };
  });
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 1 }, { role_id: other.id, cnt: 2 }]);
  backend.handle('POST', publicNames, (request) => {
    expect(request.postDataJSON().p_role_ids).toContain(role.id);
    return { body: [{ role_id: role.id, display_name: 'Jamie R.' }] };
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/volunteer');
  await page.getByRole('button', { name: /General Opportunities/ }).click();
  const marshal = page.locator('.role-card.compact').filter({ hasText: role.name });
  const water = page.locator('.role-card.compact').filter({ hasText: other.name });
  await expect(marshal).toContainText('Jamie R.');
  await expect(water).toBeVisible();
  await expect(water).toContainText('Signed up: 2 volunteers');
  await expect(water).not.toContainText('Jamie R.');
  await page.getByRole('searchbox', { name: 'Search shifts' }).fill(' jamie r ');
  await expect(marshal).toBeVisible();
  await expect(water).toHaveCount(0);
  await marshal.getByRole('button', { name: 'Details' }).click();
  const details = page.getByRole('dialog', { name: role.name });
  await expect(details).toContainText('Jamie R.');
  await expect(details).toContainText('8:00 AM – 10:00 AM');
  expect(backend.calls('POST', '/rest/v1/rpc/get_staff_shift_roster')).toBe(0);

  await page.goto(`/#/signup/${role.id}`);
  await expect(page.locator('.role-summary')).toContainText('Jamie R.');
});

test('an adult can opt in and remove their public name in My Signups', async ({ page, backend }) => {
  let shared = false;
  let reject = true;
  backend.handle('POST', preference, () => ({
    body: [{ signup_id: signupId, display_name: 'Test V.', shared }],
  }));
  backend.handle('POST', updatePreference, (request) => {
    const { p_signup_id, p_share } = request.postDataJSON();
    expect(p_signup_id).toBe(signupId);
    if (reject) return { body: { message: 'Synthetic rejection' }, status: 403 };
    shared = p_share;
    return { body: null };
  });
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: signupId, role_id: role.id, role, status: 'confirmed' }],
  });
  await expect(page).toHaveURL(/#\/my-signups$/);
  const show = page.getByRole('button', { name: 'Show my name' });
  await expect(show).toBeVisible();
  expect(backend.calls('POST', updatePreference)).toBe(0);
  await show.click();
  await expect(page.getByRole('alert')).toContainText('Could not update name sharing');

  reject = false;
  await show.click();
  await expect(page.getByRole('button', { name: 'Remove my name' })).toBeVisible();
  await page.reload();
  const remove = page.getByRole('button', { name: 'Remove my name' });
  await expect(remove).toBeVisible();
  await remove.click();
  await expect(show).toBeVisible();
  expect(shared).toBe(false);
});
