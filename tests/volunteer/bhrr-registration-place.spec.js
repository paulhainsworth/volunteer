import { test, expect, role } from '../helpers/browser.js';
import { bartClock, formatStationAddress, isBhrrRegistration, scheduleFor } from '../../src/lib/bhrrPlace.js';

const bhrr = {
  ...role,
  name: 'BHRR Registration',
  event_date: '2027-04-17',
  start_time: '06:30:00',
  end_time: '09:30:00',
  location: 'Registration tent',
};

test('the schedule uses race day only while BART has published it', () => {
  expect(bartClock('06:30:00')).toBe('6:30+am');
  expect(bartClock('18:05:00')).toBe('6:05+pm');
  expect(formatStationAddress({
    address: '11 Camino Pablo', city: 'Orinda', state: 'CA', zipcode: '94563',
  })).toBe('11 Camino Pablo, Orinda, CA 94563');
  const far = scheduleFor('2027-04-17', '2026-12-08');
  expect(far).toMatchObject({ date: '2026-12-12', typical: true, event: '2027-04-17' });
  expect(scheduleFor('2026-12-12', '2026-12-08')).toMatchObject({ date: '2026-12-12', typical: false });
  expect(isBhrrRegistration(bhrr)).toBe(true);
  expect(isBhrrRegistration({ name: 'Registration', event_date: '2027-04-17' })).toBe(true);
  expect(isBhrrRegistration({ name: 'BSC Registration', event_date: '2027-04-18' })).toBe(false);
  expect(isBhrrRegistration({ name: 'Registration', event_date: '2027-04-18' })).toBe(false);
  expect(isBhrrRegistration({ name: 'Course Marshal', event_date: '2027-04-17' })).toBe(false);
});

async function openShift(page, backend, shift) {
  backend.reply('GET', '/rest/v1/volunteer_roles', shift);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/waiver_settings', { id: 'fixture-waiver', version: 1, waiver_text: 'Synthetic waiver terms' });
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  await page.goto(`/#/signup/${shift.id}`);
}

test('a road-race registration shift shows the East Lot and a BART trip', async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openShift(page, backend, bhrr);
  const place = page.getByRole('region', { name: 'Where to go' });
  await expect(place).toContainText('Orinda BART East Lot');
  await expect(place).toContainText('northeast side of the parking lot');
  await expect(place.getByText('Station address: 11 Camino Pablo, Orinda, CA 94563')).toBeVisible();
  await expect(place.getByRole('link', { name: 'Map of the East Lot' })).toHaveAttribute('href', /maps\.app\.goo\.gl/);

  await place.getByText('Taking BART?').click();
  const from = place.getByLabel('From');
  await expect(from.locator('option[value="MCAR"]')).toBeAttached();
  await place.getByRole('button', { name: 'Show the trip' }).click();
  await expect(place.getByText('Choose the station you are leaving from.')).toBeVisible();
  await expect(from).toBeFocused();
  await from.selectOption('MCAR');
  const tripRequest = page.waitForRequest((request) => request.url().includes('sched.aspx'));
  await place.getByRole('button', { name: 'Show the trip' }).click();
  const url = new URL((await tripRequest).url());
  expect(url.searchParams.get('cmd')).toBe('arrive');
  expect(url.searchParams.get('orig')).toBe('MCAR');
  expect(url.searchParams.get('dest')).toBe('ORIN');
  expect(url.searchParams.get('time')).toBe('6:30+am');
  await expect(place.getByText(/eight weeks ahead/)).toBeVisible();
  await expect(place.getByText(/6:18 AM from MacArthur toward Antioch/)).toBeVisible();
  await expect(place.getByText(/Arrive Orinda 6:26 AM/)).toBeVisible();
  await expect(place.getByText('Arrives after the shift starts.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a failed trip leaves the address in place', async ({ page, backend }) => {
  await page.route('**/sched.aspx**', (route) => route.fulfill({ status: 500, body: '' }));
  await openShift(page, backend, bhrr);
  const place = page.getByRole('region', { name: 'Where to go' });
  await expect(place.getByText(/11 Camino Pablo/)).toBeVisible();
  await place.getByText('Taking BART?').click();
  await place.getByLabel('From').selectOption('MCAR');
  await place.getByRole('button', { name: 'Show the trip' }).click();
  await expect(place.getByText('BART did not return a trip. The East Lot address above still stands.')).toBeVisible();
  await expect(place.getByText(/11 Camino Pablo/)).toBeVisible();
});

test('criterium registration and other shifts omit the East Lot', async ({ page, backend }) => {
  const bsc = { ...role, name: 'BSC Registration', event_date: '2027-04-18' };
  await openShift(page, backend, bsc);
  await expect(page.getByRole('heading', { name: 'BSC Registration', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Where to go' })).toHaveCount(0);

  const marshal = { ...role, id: '00000000-0000-4000-8000-000000000002' };
  backend.reply('GET', '/rest/v1/volunteer_roles', marshal);
  await page.goto(`/#/signup/${marshal.id}`);
  await expect(page.getByRole('heading', { name: 'Course Marshal', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Where to go' })).toHaveCount(0);
});

test('the registration job page labels the Saturday meeting place', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', []);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  await page.goto('/#/roles/registration');
  const place = page.getByRole('region', { name: 'Where to go' });
  await expect(place).toContainText('Saturday’s road race registration');
  await expect(place.getByText(/11 Camino Pablo/)).toBeVisible();
  await expect(place.getByText('This sample arrives around 6:30 a.m.')).toBeVisible();
});
