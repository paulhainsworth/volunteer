import { test, expect, role } from '../helpers/browser.js';

test('the production preview loads its scripts and styles and renders a volunteer shift', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/volunteer_roles', [{ ...role, critical_positions_required: 1, positions_filled: 0 }]);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);

  const errors = [];
  const assets = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('requestfailed', (request) => {
    const path = new URL(request.url()).pathname;
    if (['script', 'stylesheet'].includes(request.resourceType()) && path.startsWith('/assets/')) {
      errors.push(path);
    }
  });
  page.on('response', (response) => {
    const type = response.request().resourceType();
    if (!['script', 'stylesheet'].includes(type)) return;
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/assets/')) assets.push({ type, path, response });
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: role.name, exact: true })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search shifts' })).toBeVisible();
  expect(errors).toEqual([]);
  expect(assets.map(({ type }) => type)).toEqual(expect.arrayContaining(['script', 'stylesheet']));
  for (const { type, path, response } of assets) {
    expect(response.ok(), `${path} returned ${response.status()}`).toBe(true);
    expect(response.headers()['content-type'], path).toMatch(
      type === 'script' ? /^(application|text)\/javascript\b/i : /^text\/css\b/i
    );
  }
});
