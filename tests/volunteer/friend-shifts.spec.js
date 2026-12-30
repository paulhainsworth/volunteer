import { expect, role, signInFixture, test } from '../helpers/browser.js';

const publicNames = '/rest/v1/rpc/get_public_shift_names';
const friendPage = '/#/volunteer/friends';

test('the public friend link finds the matching person, time, and signup on a phone', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const afternoon = {
    ...role,
    id: '00000000-0000-4000-8000-000000000027',
    start_time: '13:00:00',
    end_time: '15:00:00',
  };
  const privateShift = { ...role, id: '00000000-0000-4000-8000-000000000028', name: 'Private shift fixture' };
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => ({
    body: url.searchParams.has('id') ? role : [role, afternoon, privateShift],
  }));
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [
    { role_id: role.id, cnt: 1 }, { role_id: afternoon.id, cnt: role.positions_total }, { role_id: privateShift.id, cnt: 1 },
  ]);
  backend.reply('POST', publicNames, [
    { role_id: role.id, display_name: 'Jamie R.' },
    { role_id: afternoon.id, display_name: 'Alex T.' },
  ]);

  await page.goto('/');
  await page.getByRole('link', { name: 'Find a friend’s shift' }).click();
  await expect(page).toHaveURL(friendPage);
  await expect(page.getByRole('heading', { name: 'Find a friend’s shift' })).toBeVisible();
  await expect(page.getByText('Private shift fixture')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /View shift details for Course Marshal.*1:00 PM/ })).toHaveAttribute('href', `#/signup/${afternoon.id}`);

  const search = page.getByRole('searchbox', { name: 'Search by volunteer name' });
  await search.fill('Nobody');
  await expect(page.getByText('No shared names match your search.')).toBeVisible();
  await expect(page.getByText(/ask them for their shift link/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse open shifts' })).toHaveAttribute('href', '#/volunteer?open=1');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await search.fill(' jamie r ');
  await expect(page.getByText('Signed up: Jamie R.')).toBeVisible();
  await expect(page.getByText(/8:00 AM – 10:00 AM/)).toBeVisible();
  await expect(page.getByText('Alex T.', { exact: false })).toHaveCount(0);
  await page.getByRole('link', { name: /Sign up for Course Marshal.*8:00 AM/ }).click();
  await expect(page).toHaveURL(`/#/signup/${role.id}`);
  expect(backend.calls('POST', '/rest/v1/rpc/get_staff_shift_roster')).toBe(0);
});

test('the direct link offers a retry and a way for existing volunteers to share', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: role.id, cnt: 1 }]);
  backend.reply('POST', publicNames, { message: 'Fixture unavailable' }, 503);
  await page.goto(friendPage);
  await expect(page.getByRole('alert')).toContainText('Shared shifts couldn’t load');
  backend.reply('POST', publicNames, []);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('status')).toHaveText('No volunteers have shared their names yet.');
  const share = page.getByRole('link', { name: 'Share your name in My shifts' });
  await expect(share).toHaveAttribute('href', '#/auth/login?intent=share-shift-name');
  await share.click();
  await expect(page.getByText('Sign in to manage your shifts and choose whether to show your name.')).toBeVisible();
  await page.goBack();

  await page.getByRole('link', { name: 'Browse all volunteer shifts' }).click();
  await expect(page.getByRole('link', { name: 'Find a friend’s shift' })).toHaveAttribute('href', '#/volunteer/friends');
});

test('a signed-in volunteer goes straight to My shifts to share their name', async ({ page, backend }) => {
  await signInFixture(page, backend);
  await page.goto(friendPage);
  const share = page.getByRole('link', { name: 'Share your name in My shifts' });
  await expect(share).toHaveAttribute('href', '#/my-signups');
  await share.click();
  await expect(page.getByRole('heading', { name: 'My Omnium shifts' })).toBeVisible();
});
