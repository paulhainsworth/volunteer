import { test, expect, signInFixture } from '../helpers/browser.js';

const omniumId = 'b0000000-0000-4000-8000-000000000001';
const club = {
  id: '00000000-0000-4000-8000-0000000000f1',
  name: 'Club Crit 2027',
  status: 'draft',
  volunteer_roles: [{ count: 89 }],
  volunteer_leader_domains: [{ count: 24 }],
};

test('an event owner opens their event from My Events and saves its waiver as a new version', async ({ page, backend }) => {
  let savedVersion = 0;
  backend.reply('GET', '/rest/v1/event_owners', [{ event_id: club.id }]);
  await signInFixture(page, backend, 'volunteer');
  backend.handle('GET', '/rest/v1/events', (_request, url) => {
    if (url.searchParams.get('id') === `eq.${club.id}`) return { body: [club] };
    expect(url.searchParams.get('event_owners.profile_id')).toMatch(/^eq\./);
    return { body: [{ id: club.id, name: club.name, status: club.status }] };
  });
  backend.handle('POST', '/rest/v1/rpc/can_manage_event', (request) => {
    expect(request.postDataJSON()).toEqual({ p_event: club.id });
    return { body: true };
  });
  backend.handle('GET', '/rest/v1/waiver_settings', (_request, url) => {
    expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
    return { body: [] };
  });
  backend.handle('POST', '/rest/v1/rpc/save_event_waiver', (request) => {
    savedVersion += 1;
    if (savedVersion === 1) return { body: { code: 'XX000', message: 'boom' }, status: 500 };
    expect(request.postDataJSON()).toEqual({ p_event_id: club.id, p_waiver_text: 'I accept the risks of marshalling.' });
    return { body: 1 };
  });

  await page.getByRole('link', { name: 'My Events' }).click();
  await expect(page).toHaveTitle(/^My events ·/);
  await page.getByRole('link', { name: 'Club Crit 2027' }).click();

  await expect(page.getByRole('heading', { name: 'Club Crit 2027', level: 1 })).toBeVisible();
  await expect(page.getByText('89 shifts · 24 teams')).toBeVisible();
  await expect(page.getByText('Draft events are not shown to volunteers yet.')).toBeVisible();
  await expect(page.getByText('No waiver saved yet.')).toBeVisible();

  const save = page.getByRole('button', { name: 'Save waiver' });
  await expect(save).toBeDisabled();
  await page.getByLabel('Waiver text').fill('I accept the risks of marshalling.');
  await save.click();
  await expect(page.getByRole('alert')).toHaveText('Could not save the waiver. Try again.');
  await save.click();
  await expect(page.getByRole('status')).toHaveText('Waiver saved as version 1.');
  await expect(page.getByText('Current version: 1')).toBeVisible();
  await expect(save).toBeDisabled();
});

test('someone who does not manage an event sees no event data and no My Events link', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer');
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', false);
  backend.reply('GET', '/rest/v1/events', [club]);
  backend.reply('GET', '/rest/v1/waiver_settings', []);

  await expect(page.getByRole('link', { name: 'My Signups' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'My Events' })).toHaveCount(0);
  await page.goto(`/#/events/${club.id}`);
  await expect(page.getByRole('heading', { name: 'Event not available' })).toBeVisible();
  expect(backend.calls('GET', '/rest/v1/events')).toBe(0);
  expect(backend.calls('GET', '/rest/v1/waiver_settings')).toBe(0);
});

test('Berkeley Omnium’s waiver is read-only on its event page', async ({ page, backend }) => {
  await signInFixture(page, backend, 'admin');
  backend.reply('POST', '/rest/v1/rpc/can_manage_event', true);
  backend.reply('GET', '/rest/v1/events', [{ ...club, id: omniumId, name: 'Berkeley Omnium', status: 'live' }]);
  backend.reply('GET', '/rest/v1/waiver_settings', [{ waiver_text: 'Omnium waiver', version: 3 }]);

  await page.goto(`/#/events/${omniumId}`);
  await expect(page.getByRole('heading', { name: 'Berkeley Omnium', level: 1 })).toBeVisible();
  await expect(page.getByText('Berkeley Omnium’s waiver is managed separately and isn’t changed here.')).toBeVisible();
  await expect(page.getByLabel('Waiver text')).toHaveCount(0);
});
