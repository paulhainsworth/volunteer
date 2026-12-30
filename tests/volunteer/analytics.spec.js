import { AxeBuilder } from '@axe-core/playwright';
import { expect, fixtureSession, profile, role, test } from '../helpers/browser.js';

const origin = 'https://volunteer.berkeleyomnium.com';
const tag = 'https://www.googletagmanager.com/gtag/js?id=G-ZYDWGPB1SB';
const preference = 'volunteer-analytics';
const disableKey = 'ga-disable-G-ZYDWGPB1SB';

const analyticsTest = test.extend({
  analytics: async ({ page, baseURL, backend }, use) => {
    backend.reply('GET', '/rest/v1/volunteer_roles', [role]);
    backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
    backend.reply('POST', '/rest/v1/rpc/get_own_volunteer_profile', profile);
    const scriptRequests = [];
    await page.route(tag, async (route) => {
      scriptRequests.push(route.request().url());
      expect(route.request().headers().referer).toBeUndefined();
      await route.fulfill({ contentType: 'application/javascript', body: '/* stubbed Google tag */' });
    });
    await page.routeWebSocket(/.*/, (socket) => socket.close());
    await page.route(`${origin}/**`, async (route) => {
      const url = new URL(route.request().url());
      const pathname = ['/kids', '/for-clubs'].includes(url.pathname) ? url.pathname + '.html' : url.pathname;
      await route.fulfill({
        response: await route.fetch({ url: `${baseURL}${pathname}${url.search}` }),
      });
    });

    const queue = () => page.evaluate(() => (window.dataLayer ?? []).map((command) => Array.from(command)));
    await use({ scriptRequests, queue });
    // Stop the app from requesting more assets before removing the interceptors.
    await page.goto('about:blank');
    await page.unrouteAll({ behavior: 'wait' });
  },
});

analyticsTest('asks before loading GA4 and remembers a refusal', async ({ page, analytics }) => {
  await page.goto(origin);
  const reject = page.getByRole('button', { name: 'Keep analytics off' });
  await expect(reject).toBeVisible();
  expect(await analytics.queue()).toEqual([]);
  expect(analytics.scriptRequests).toEqual([]);
  expect((await page.context().cookies()).filter(({ name }) => name.startsWith('_ga'))).toEqual([]);

  await reject.click();
  await page.reload();
  const settings = page.getByRole('button', { name: 'Analytics settings' });
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await settings.click();
  await expect(page.getByText('Analytics is off in this browser.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', '/privacy');
  await expect(reject).toBeFocused();
  expect(await analytics.queue()).toEqual([]);
  expect(analytics.scriptRequests).toEqual([]);
});

analyticsTest('sends only allowlisted page views and stops on withdrawal', async ({ page, analytics }) => {
  await page.goto(origin);
  await page.getByRole('button', { name: 'Allow analytics' }).click();
  await expect.poll(() => analytics.scriptRequests).toEqual([tag]);
  await page.evaluate(() => { window.location.hash = '/volunteer'; });
  const events = async () => (await analytics.queue()).filter(([command]) => command === 'event');
  const payload = (path, title) => ({
    send_to: 'G-ZYDWGPB1SB',
    page_location: `${origin}${path}`,
    page_title: title,
    page_referrer: '',
  });
  const expected = [
    ['event', 'page_view', payload('/', 'Volunteer Hub')],
    ['event', 'page_view', payload('/#/volunteer', 'Volunteer Shifts')],
  ];
  await expect.poll(events).toEqual(expected);
  const commands = await analytics.queue();
  expect(commands[0]).toEqual(['consent', 'default', {
    analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
  }]);
  expect(commands[1]).toEqual(['consent', 'update', { analytics_storage: 'granted' }]);
  expect(commands[3]).toEqual(['config', 'G-ZYDWGPB1SB', expect.objectContaining({
    send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
    page_location: `${origin}/`, page_referrer: '',
  })]);

  await page.getByRole('link', { name: 'Sign In', exact: true }).click();
  await expect.poll(() => page.evaluate((key) => window[key], disableKey)).toBe(true);
  expect(await events()).toEqual(expected);

  await page.context().addCookies([
    { name: '_ga', value: 'synthetic', url: origin },
    { name: '_ga_ZYDWGPB1SB', value: 'synthetic', url: origin },
    // The real Google tag can set its cookies on the parent domain.
    { name: '_ga', value: 'synthetic', domain: '.berkeleyomnium.com', path: '/' },
    { name: '_ga_ZYDWGPB1SB', value: 'synthetic', domain: '.berkeleyomnium.com', path: '/' },
  ]);
  await page.getByRole('button', { name: 'Analytics settings' }).click();
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Keep analytics off' }).click();
  // Withdrawing reloads the page so the loaded Google tag stops running.
  await reloaded;
  expect((await page.context().cookies()).filter(({ name }) => name.startsWith('_ga'))).toEqual([]);
  await page.goto(origin);
  await expect(page.getByRole('button', { name: 'Analytics settings' })).toHaveAttribute('aria-expanded', 'false');
  expect(analytics.scriptRequests).toEqual([tag]);
  expect(await analytics.queue()).toEqual([]);
});

analyticsTest('keeps the tag off on sensitive URLs with consent already saved', async ({ page, analytics }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'granted'), preference);
  for (const path of ['/kids', '/#/auth/login', '/#/roles/course-marshal', '/?email=fixture@example.invalid', '/#/volunteer?code=fixture']) {
    await page.goto(`${origin}${path}`);
    await expect(page.getByRole('main')).toBeVisible();
    expect(await analytics.queue()).toEqual([]);
  }
  expect(analytics.scriptRequests).toEqual([]);
});

analyticsTest('honors Global Privacy Control and excludes development hosts', async ({ page, analytics }) => {
  await page.addInitScript((key) => {
    localStorage.setItem(key, 'granted');
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true });
  }, preference);
  await page.goto(origin);
  await page.getByRole('button', { name: 'Analytics settings' }).click();
  await expect(page.getByText(/Global Privacy Control keeps analytics off/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Allow analytics' })).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Analytics settings' })).toHaveCount(0);
  expect(analytics.scriptRequests).toEqual([]);
  expect(await analytics.queue()).toEqual([]);
});

analyticsTest('keeps the tag off on the home page of a signed-in volunteer', async ({ page, analytics, backend }) => {
  // A returning volunteer lands on the shift list before the analytics assertions.
  backend.reply('POST', '/rest/v1/rpc/volunteer_waiver_is_current', true);
  backend.reply('GET', '/rest/v1/signups', []);
  backend.reply('POST', '/rest/v1/rpc/get_my_team_volunteer_count', []);
  await page.addInitScript(({ key, session }) => {
    localStorage.setItem(key, 'granted');
    localStorage.setItem('sb-volunteer-test-auth-token', JSON.stringify(session));
  }, { key: preference, session: fixtureSession() });
  await page.goto(origin);
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Volunteer shifts', exact: true })).toBeVisible();
  expect(await analytics.queue()).toEqual([]);
  expect(analytics.scriptRequests).toEqual([]);
});

for (const theme of ['light', 'dark']) {
  analyticsTest(`analytics choices pass axe on a narrow screen in ${theme} mode`, async ({ page, analytics }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.addInitScript((mode) => localStorage.setItem('theme', mode), theme);
    await page.goto(origin);
    await expect(page.getByRole('button', { name: 'Allow analytics' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const { violations } = await new AxeBuilder({ page }).include('#analytics-settings').analyze();
    expect(violations).toEqual([]);
    expect(analytics.scriptRequests).toEqual([]);
  });
}

analyticsTest('public actions require consent and exclude volunteer and shift data', async ({ page, analytics }) => {
  await page.goto(origin);
  const find = page.getByRole('button', { name: 'Find a volunteer shift' });
  await expect(page.locator('#homepage-volunteer-shifts')).toBeVisible();
  await find.click();
  expect(await analytics.queue()).toEqual([]);
  await page.getByText('Allow analytics', { exact: true }).click();
  await find.click();
  const actions = (await analytics.queue()).filter(command => command[1] === 'find_shifts');
  expect(actions).toHaveLength(1);
  expect(actions[0][2]).toEqual({ page_location: origin + '/', page_title: 'Volunteer Hub', page_referrer: '', send_to: 'G-ZYDWGPB1SB' });
});

analyticsTest('organizer analytics send only fixed actions after consent', async ({ page, analytics }) => {
  await page.goto(origin + '/for-clubs');
  await page.getByText('Preview the organizer dashboard').click();
  expect(await analytics.queue()).toEqual([]);
  await page.getByText('Allow analytics', { exact: true }).click();
  await page.getByText('Request a free event setup').click();
  await page.getByLabel('Your name').fill('Synthetic Visitor');
  const events = (await analytics.queue()).filter(([type]) => type === 'event');
  expect(events.map(([, name]) => name)).toEqual(['page_view', 'inquiry_started']);
  for (const [, , data] of events) {
    expect(data).toEqual({ page_location: origin + '/for-clubs', page_title: 'For organizers', page_referrer: '', send_to: 'G-ZYDWGPB1SB' });
  }
});

analyticsTest('a pending analytics choice leaves setup and preview reachable', async ({ page, analytics }) => {
  await page.goto(origin + '/for-clubs');
  await expect(page.locator('#analytics-settings')).toBeVisible();
  for (const [width, height] of [[320,720],[360,800],[375,667],[390,844]]) {
    await page.setViewportSize({width, height});
    for (const label of ['Request a free event setup', 'Preview the organizer dashboard']) {
      await page.getByText(label).click({ trial: true, timeout: 3000 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  expect(analytics.scriptRequests).toEqual([]);
});
