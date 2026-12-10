import { test, expect } from '../helpers/browser.js';

// An event's own domain, simulated with the development-only address override.
const clubHost = 'volunteer.club.example';
const club = { id: '00000000-0000-4000-8000-0000000000c6', name: 'Club Crit 2027' };
const shifts = [
  { id: '00000000-0000-4000-8000-0000000000a1', name: 'Start marshal', description: 'Hold the start line.', event_date: '2027-06-05', completion_month: null, start_time: '08:00:00', end_time: '10:00:00', location: 'Start line', positions_total: 3 },
  { id: '00000000-0000-4000-8000-0000000000a2', name: 'Finish judge', description: null, event_date: '2027-06-05', completion_month: null, start_time: '10:00:00', end_time: '12:00:00', location: null, positions_total: 1 },
];

async function openAs(page, host, path = '/') {
  await page.addInitScript((value) => localStorage.setItem('volunteer:site-host', value), host);
  await page.goto(path);
}

test('an event’s own domain shows its name, its shifts with open spots, and no Berkeley Omnium pages', async ({ page, backend }) => {
  backend.handle('GET', '/rest/v1/events', (_request, url) => {
    expect(url.searchParams.get('domain')).toBe(`eq.${clubHost}`);
    return { body: [club] };
  });
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
    return { body: shifts };
  });
  backend.handle('POST', '/rest/v1/rpc/get_confirmed_signup_counts', (request) => {
    expect(request.postDataJSON()).toEqual({ role_ids: shifts.map((shift) => shift.id) });
    return { body: [{ role_id: shifts[0].id, cnt: 1 }, { role_id: shifts[1].id, cnt: 1 }] };
  });

  await openAs(page, clubHost);
  await expect(page.getByRole('heading', { name: 'Volunteer at Club Crit 2027', level: 1 })).toBeVisible();
  await expect(page).toHaveTitle('Club Crit 2027 Volunteers');
  await expect(page.getByRole('link', { name: 'Club Crit 2027 Volunteers' })).toBeVisible();

  const start = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Start marshal' }) });
  await expect(start.getByText('2 of 3 spots open')).toBeVisible();
  await expect(start.getByText('Hold the start line.')).toBeVisible();
  await expect(start.getByRole('link', { name: 'Sign up for Start marshal' })).toHaveAttribute('href', `#/signup/${shifts[0].id}`);
  const finish = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Finish judge' }) });
  await expect(finish.getByText('Full')).toBeVisible();
  await expect(finish.getByRole('link', { name: /Sign up/ })).toHaveCount(0);

  await expect(page.getByRole('img', { name: 'Berkeley Bicycle Club' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Board of Directors' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign In' })).toBeVisible();

  // Berkeley Omnium's pages aren't served here: the job guides and admin fall back to the shift list.
  for (const path of ['/#/roles', '/#/admin', '/#/kids']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Volunteer at Club Crit 2027', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Club Crit 2027 Volunteers' })).toBeVisible();
  }
});

test('an address with no live event says so and loads no shifts', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/events', []);
  backend.reply('GET', '/rest/v1/volunteer_roles', shifts);
  await openAs(page, 'volunteer.unknown.example');
  await expect(page.getByRole('heading', { name: 'This event isn’t open yet' })).toBeVisible();
  expect(backend.calls('GET', '/rest/v1/volunteer_roles')).toBe(0);
});

test('Berkeley Omnium’s own address never looks up an event by domain', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/events', []);
  backend.handleDefault('GET', '/rest/v1/volunteer_roles', () => ({ body: [] }));
  backend.handleDefault('POST', '/rest/v1/rpc/get_confirmed_signup_counts', () => ({ body: [] }));
  await page.goto('/');
  await expect(page.getByRole('img', { name: 'Berkeley Bicycle Club' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Board of Directors' })).toBeVisible();
  expect(backend.calls('GET', '/rest/v1/events')).toBe(0);
});
