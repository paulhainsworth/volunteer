import { test, expect, role, signInFixture } from '../helpers/browser.js';

const confirmation = '/rest/v1/rpc/confirm_volunteer_signup';
const shift = (id, name, fields) => ({ ...role, id: `00000000-0000-4000-8000-0000000000${id}`, name, ...fields });
// 11:00 AM Pacific on January 20, 2027, the day of the first 2027 shift.
const now = new Date('2027-01-20T19:00:00Z');
const yesterday = shift('a1', 'Yesterday sweep', { event_date: '2027-01-19' });
const thisMorning = shift('a2', 'Morning setup', { event_date: '2027-01-20', start_time: '08:00:00', end_time: '10:00:00' });
const underWay = shift('a3', 'Midday marshal', { event_date: '2027-01-20', start_time: '10:00:00', end_time: '12:00:00' });
const overnight = shift('a4', 'Overnight watch', { event_date: '2027-01-20', start_time: '22:00:00', end_time: '02:00:00' });

test('Find a shift leaves out finished shifts and keeps one still under way', async ({ page, backend }) => {
  await page.clock.setFixedTime(now);
  backend.reply('GET', '/rest/v1/volunteer_roles', [yesterday, thisMorning, underWay, overnight]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');
  await expect(page.getByRole('heading', { name: underWay.name })).toBeVisible();
  await expect(page.getByRole('heading', { name: overnight.name })).toBeVisible();
  await expect(page.getByText('10:00 PM – 2:00 AM (~4 hours)')).toBeVisible();
  await expect(page.getByText('6 total open spots')).toBeVisible();
  for (const over of [yesterday, thisMorning]) await expect(page.getByText(over.name)).toHaveCount(0);

  // An old link to a finished shift explains instead of opening a form.
  backend.handle('GET', '/rest/v1/volunteer_roles', (request, url) => ({
    body: url.searchParams.get('id') ? yesterday : [yesterday, underWay],
  }));
  await page.goto('/#/auth/login');
  await page.goto(`/#/volunteer?signup=${yesterday.id}`);
  await expect(page).toHaveURL(new RegExp(`#/signup/${yesterday.id}$`));
  await expect(page.getByText('This shift is over, so signup is closed.')).toBeVisible();
  await expect(page.getByLabel('First Name *')).toHaveCount(0);
  await expect(page.getByRole('link', { name: new RegExp(underWay.name) })).toBeVisible();
});

test('a signed-in volunteer can’t confirm a finished shift, and one who worked it is thanked', async ({ page, backend }) => {
  await page.clock.setFixedTime(now);
  await signInFixture(page, backend);
  backend.handle('GET', '/rest/v1/volunteer_roles', (request, url) => ({
    body: url.searchParams.get('id') ? yesterday : [yesterday, underWay],
  }));
  await page.goto(`/#/signup/${yesterday.id}`);
  await expect(page.getByText('This shift is over, so signup is closed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm Signup' })).toHaveCount(0);
  expect(backend.calls('POST', confirmation)).toBe(0);

  backend.reply('GET', '/rest/v1/signups', [{ id: 'fixture-signup', role_id: yesterday.id, status: 'confirmed', role: yesterday }]);
  await page.reload();
  await expect(page.getByText('This shift is over. Thank you for volunteering!')).toBeVisible();
  await expect(page.getByText('We\'ll send you a reminder', { exact: false })).toHaveCount(0);
});

test('visitors can reveal full shifts or browse only openings', async ({ page, backend }) => {
  await page.clock.setFixedTime(now);
  backend.reply('GET', '/rest/v1/volunteer_roles', [underWay, overnight]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: overnight.id, cnt: overnight.positions_total }]);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto('/#/volunteer');
  await expect(page.getByText('1 available shift', { exact: true })).toBeVisible();
  await expect(page.getByText(overnight.name)).toHaveCount(0);
  await page.getByRole('button', { name: 'Show 1 full shift' }).click();
  await expect(page.getByRole('heading', { name: overnight.name })).toBeVisible();
  await page.getByRole('button', { name: 'Hide 1 full shift' }).click();
  await page.goto('/#/volunteer/friends');
  await expect(page.getByRole('heading', { name: /Find a friend/ })).toBeVisible();
  await page.goto('/#/volunteer?open=1');
  await expect(page.getByRole('heading', { name: underWay.name })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show 1 full shift' })).toHaveCount(0);
});
