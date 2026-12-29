import { test, expect, role, signInFixture } from '../helpers/browser.js';

const shift = (n, fields) => ({
  ...role, id: `00000000-0000-4000-8000-0000000002${n}`, name: `Fixture shift ${n}`, ...fields,
});
const lastYear = shift('01', { name: 'Course Marshal', event_date: '2020-04-18' });
const marshalAgain = shift('02', { name: 'Course Marshal', positions_total: 6 });
const critical = shift('03', { name: 'Finish Line', critical: true, positions_total: 2 });
const quiet = shift('04', { name: 'Water Station', positions_total: 4 });
const full = shift('05', { name: 'Full Shift', positions_total: 1 });
const ended = shift('06', { name: 'Ended Shift', event_date: '2020-04-19' });

function openShifts(backend) {
  backend.reply('GET', '/rest/v1/volunteer_roles', [lastYear, marshalAgain, critical, quiet, full, ended]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [
    { role_id: marshalAgain.id, cnt: 5 }, { role_id: quiet.id, cnt: 1 }, { role_id: full.id, cnt: 1 },
  ]);
}

test('a new volunteer sees the most-needed open shifts on My shifts', async ({ page, backend }) => {
  openShifts(backend);
  await signInFixture(page, backend);
  await expect(page.getByRole('heading', { name: 'No signups yet' })).toBeVisible();
  const list = page.getByRole('region', { name: 'Shifts that need you' });
  await expect(list.getByRole('heading', { level: 3 })).toHaveText(['Finish Line', 'Water Station', 'Course Marshal']);
  await expect(list.getByText('You worked this last time')).toHaveCount(0);
  await expect(list.getByText('2 spots open')).toBeVisible();
  await list.getByRole('link', { name: 'Sign up for Finish Line' }).click();
  await expect(page).toHaveURL(new RegExp(`#/signup/${critical.id}$`));
});

test('a returning volunteer sees last year\'s shift first', async ({ page, backend }) => {
  openShifts(backend);
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-past', role_id: lastYear.id, status: 'confirmed', role: lastYear }],
  });
  const list = page.getByRole('region', { name: 'Back for another year?' });
  await expect(list.getByRole('heading', { level: 3 }).first()).toHaveText('Course Marshal');
  await expect(list.getByText('You worked this last time')).toHaveCount(1);
  await expect(list.getByText('1 spot open')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Past (1)' })).toBeVisible();
});

test('a volunteer with an upcoming shift gets no suggestions', async ({ page, backend }) => {
  openShifts(backend);
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'fixture-upcoming', role_id: quiet.id, status: 'confirmed', role: quiet }],
  });
  await expect(page.getByRole('heading', { name: 'Upcoming (1)' })).toBeVisible();
  await expect(page.getByRole('region', { name: /Shifts that need you|Back for another year/ })).toHaveCount(0);
});

test('race course marshals are suggested before other critical shifts', async ({ page, backend }) => {
  const marshal = shift('07', { name: 'BHRR Course Marshal', positions_total: 6 });
  const streets = shift('08', { name: 'BSC Course Marshal', positions_total: 6, critical: true });
  backend.reply('GET', '/rest/v1/volunteer_roles', [critical, quiet, streets, marshal]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', [{ role_id: marshal.id, cnt: 5 }]);
  await signInFixture(page, backend);
  await expect(page.getByRole('region', { name: 'Shifts that need you' }).getByRole('heading', { level: 3 }))
    .toHaveText(['BHRR Course Marshal', 'BSC Course Marshal', 'Finish Line']);
});
