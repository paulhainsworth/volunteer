import { test, expect, role, signInFixture, user } from '../helpers/browser.js';
import { courseMarshalPlace } from '../../src/lib/courseMarshalPlace.js';

const bhrr = {
  ...role,
  id: '00000000-0000-4000-8000-0000000000a1',
  name: 'Course Marshal',
  event_date: '2027-04-17',
  location: 'Bear Creek Road',
};
const namedBhrr = { ...bhrr, id: '00000000-0000-4000-8000-0000000000a5', name: 'BHRR Course Marshal', event_date: '2027-04-18' };
const bsc = { ...role, id: '00000000-0000-4000-8000-0000000000a2', name: 'BSC Course Marshal', event_date: '2027-04-18' };
const namedBsc = { ...bsc, id: '00000000-0000-4000-8000-0000000000a6', name: 'Criterium Course Marshal', event_date: '2027-04-17' };
const other = { ...role, name: 'Course Marshal', event_date: '2099-04-18' };
const registration = { ...role, id: '00000000-0000-4000-8000-0000000000a4', name: 'BHRR Registration', event_date: '2027-04-17' };

const eastLot = '11 Camino Pablo, Orinda, CA 94563';
const hearst = 'McGee Avenue at Hearst Avenue, Berkeley, CA 94703';
const roadMap = 'https://www.strava.com/routes/2927070857541963972';
const critMap = 'https://www.strava.com/routes/3190869617122366078';

test('a course marshal shift uses that race’s registration place', () => {
  expect(courseMarshalPlace(bhrr).address).toBe(eastLot);
  expect(courseMarshalPlace(namedBhrr).id).toBe('bhrr');
  expect(courseMarshalPlace(bsc).address).toBe(hearst);
  expect(courseMarshalPlace(namedBsc).id).toBe('bsc');
  expect(courseMarshalPlace(other)).toBeNull();
  expect(courseMarshalPlace(registration)).toBeNull();
  expect(courseMarshalPlace({ ...role, name: 'Course setup', event_date: '2027-04-17' })).toBeNull();
});

function stubShifts(backend, rows) {
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    const id = url.searchParams.get('id');
    const match = rows.find((item) => id === `eq.${item.id}`);
    return { body: match || rows };
  });
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
}

test('signup and the shift list show the meetup and the course map', async ({ page, backend }) => {
  stubShifts(backend, [bhrr, bsc, registration]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/signup/${bhrr.id}`);
  const summary = page.locator('.role-summary');
  await expect(summary.getByRole('heading', { name: 'Where to meet' })).toBeVisible();
  await expect(summary).toContainText('Bear Creek Road');
  await expect(summary).toContainText(eastLot);
  await expect(summary).toContainText('Orinda BART East Lot');
  await expect(summary.getByRole('link', { name: 'Map of the road race course, opens in a new tab' })).toHaveAttribute('href', roadMap);
  await expect(summary.getByRole('link', { name: 'Map of the East Lot, opens in a new tab' })).toHaveAttribute('href', 'https://maps.app.goo.gl/oexoVpaesLaGpGRn6');
  await expect(summary).not.toContainText('Hearst');

  await page.goto(`/#/signup/${bsc.id}`);
  await expect(page.locator('.role-summary')).toContainText(hearst);
  await expect(page.locator('.role-summary').getByRole('link', { name: 'Map of the criterium course, opens in a new tab' })).toHaveAttribute('href', critMap);
  await expect(page.locator('.role-summary')).not.toContainText('Orinda');

  await page.goto(`/#/signup/${registration.id}`);
  await expect(page.locator('.role-summary')).not.toContainText('Where to meet');
  // Registration shows its own East Lot block (bhrr-registration-place.spec.js), not the marshal course map.
  await expect(page.locator('.role-summary')).not.toContainText('Map of the road race course');

  await page.goto('/#/volunteer');
  const card = page.locator('.role-card.compact').filter({ hasText: 'BSC Course Marshal' });
  await expect(card).toContainText(hearst);
  await expect(card).toContainText('Meet at: Registration, Ohlone Park at McGee');
  await expect(card.getByRole('link', { name: 'Map of the criterium course, opens in a new tab' })).toHaveAttribute('href', critMap);
  await card.getByRole('button', { name: 'Details' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(hearst);
  await expect(dialog.getByRole('link', { name: 'Map of criterium registration, opens in a new tab' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(overflow).toBe(false);
});

test('road race marshal and registration cards name the same lot and address', async ({ page, backend }) => {
  stubShifts(backend, [bhrr, bsc, registration]);
  await page.goto('/#/volunteer');
  const card = (name) => page.locator('.role-card', { has: page.getByRole('heading', { name, exact: true }) });
  const line = `Orinda BART East Lot, ${eastLot}`;
  await expect(card('Course Marshal').getByText(line, { exact: true })).toBeVisible();
  await expect(card('BHRR Registration').getByText(line, { exact: true })).toBeVisible();
  await expect(card('Course Marshal').getByRole('link', { name: 'Map of the road race course, opens in a new tab' })).toHaveAttribute('href', roadMap);
  await expect(card('BSC Course Marshal').getByText(hearst, { exact: true })).toBeVisible();
  await expect(card('BSC Course Marshal')).not.toContainText('Orinda');
});

test('a meeting point moved by the organizers keeps the East Lot name off the marshal card', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/race_meeting_points', [{ race: 'bhrr', place: 'Community center', address: '2 Fixture Way' }]);
  stubShifts(backend, [bhrr]);
  await page.goto('/#/volunteer');
  const card = page.locator('.role-card', { has: page.getByRole('heading', { name: 'Course Marshal', exact: true }) });
  await expect(card).toContainText('Meet at: Community center');
  await expect(card).toContainText('2 Fixture Way');
  await expect(card).not.toContainText('East Lot');
  await expect(card.getByRole('link', { name: 'Map of the road race course, opens in a new tab' })).toHaveAttribute('href', roadMap);
});

test('the course marshal job page shows both race days', async ({ page, backend }) => {
  stubShifts(backend, []);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/roles/course-marshal');
  const where = page.getByRole('region', { name: 'Where to meet' });
  await expect(where.getByRole('heading', { name: 'Berkeley Hills Road Race' })).toBeVisible();
  await expect(where.getByRole('heading', { name: 'Berkeley Streets Criterium' })).toBeVisible();
  await expect(where).toContainText(eastLot);
  await expect(where).toContainText(hearst);
  await expect(where.getByRole('link', { name: 'Map of the road race course, opens in a new tab' })).toHaveAttribute('href', roadMap);
  await expect(where.getByRole('link', { name: 'Map of the criterium course, opens in a new tab' })).toHaveAttribute('href', critMap);
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(overflow).toBe(false);
});

test('an upcoming course marshal signup shows the meetup', async ({ page, backend }) => {
  stubShifts(backend, [bhrr]);
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'signup-bhrr', volunteer_id: user.id, role_id: bhrr.id, status: 'confirmed', role: bhrr }],
  });
  const card = page.locator('.signup-card');
  await expect(card).toContainText(eastLot);
  await expect(card.getByRole('link', { name: 'Map of the road race course, opens in a new tab' })).toHaveAttribute('href', roadMap);
  await expect(card).not.toContainText('Hearst');
});
