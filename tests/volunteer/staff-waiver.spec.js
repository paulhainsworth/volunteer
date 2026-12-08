import { test, expect, role, signInFixture, signInLanding, waiver } from '../helpers/browser.js';

const waiverStatus = '/rest/v1/rpc/volunteer_waiver_is_current';
const signWaiver = '/rest/v1/rpc/sign_volunteer_waiver';

for (const [account, label] of [['volunteer_leader', 'a volunteer leader'], ['admin', 'an admin']]) {
  test(`${label} can sign the standalone waiver`, async ({ page, backend }) => {
    await signInFixture(page, backend, account);
    await expect(page).toHaveURL(signInLanding[account]);
    backend.reply('POST', waiverStatus, false);
    backend.handle('POST', signWaiver, (request) => {
      expect(request.postDataJSON().p_consent).toMatchObject({
        version: waiver.version, is_minor: false, signature_name: 'Test Volunteer',
      });
      backend.reply('POST', waiverStatus, true);
      return { body: '00000000-0000-4000-8000-0000000000e1' };
    });
    await page.goto('/#/volunteer/waiver?return=%2Fmy-signups');
    await expect(page.getByRole('heading', { name: 'Sign the volunteer waiver' })).toBeVisible();
    await page.getByLabel('I am 18 or older today').check();
    await page.getByRole('checkbox', { name: /I have read/i }).check();
    await page.getByRole('button', { name: 'Sign waiver', exact: true }).click();
    await expect(page).toHaveURL(/#\/my-signups$/);
    expect(backend.calls('POST', signWaiver)).toBe(1);
  });
}

test('a leader with an upcoming shift is prompted to sign until the waiver is current', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer_leader', {
    signups: [{ id: 'fixture-signup', role_id: role.id, status: 'confirmed', role }],
  });
  backend.reply('POST', waiverStatus, false);
  // Leaders land on their dashboard; the prompt is on My Signups.
  await page.goto('/#/my-signups');
  const notice = page.getByRole('status').filter({ hasText: 'Sign the current volunteer waiver before your upcoming shift.' });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole('link', { name: 'Sign the waiver' }))
    .toHaveAttribute('href', `#/volunteer/waiver?return=${encodeURIComponent('/my-signups')}`);
  await expect(page.getByRole('heading', { name: role.name, exact: true })).toBeVisible();

  backend.reply('POST', waiverStatus, true);
  await page.reload();
  await expect(page.getByRole('heading', { name: role.name, exact: true })).toBeVisible();
  await expect(notice).toHaveCount(0);
});
