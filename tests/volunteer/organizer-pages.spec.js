import { readFileSync } from 'node:fs';
import { expect, test } from '../helpers/browser.js';

const site = 'https://volunteer.berkeleyomnium.com';
const pages = [
  { path: '/for-clubs', heading: 'Run your event’s volunteer sign-up on our hub', title: 'Volunteer Sign-Up for Cycling Club Events | Berkeley Omnium', text: 'It’s free for other clubs.', link: '/bike-race-volunteers' },
  { path: '/bike-race-volunteers', heading: 'How many volunteers does a bike race need?', title: 'How Many Volunteers Does a Bike Race Need? Our 2027 Plan', text: '290 volunteer spots across 89 shifts', link: '/for-clubs' },
  { path: '/bike-race-volunteer-timeline', heading: 'When to line up volunteers for a bike race', title: 'Bike Race Volunteer Timeline: What to Staff and When', text: 'the first volunteer job is on January 20', link: '/bike-race-volunteers' },
  { path: '/volunteer-shift-description', heading: 'How to write a volunteer shift description', title: 'How to Write a Volunteer Shift Description, With Examples', text: 'Answer five questions in about 100 words', link: '/bike-race-volunteers' },
  { path: '/volunteer-reminder-emails', heading: 'What to email volunteers before race day', title: 'Volunteer Reminder Emails: What to Send and When', text: 'Send four emails', link: '/volunteer-shift-description' },
];

for (const { path, heading, title, text, link } of pages) {
  test(`${path} serves its full copy without JavaScript and opens in the app`, async ({ page }) => {
    const html = await (await page.request.get(`${path}.html`)).text();
    expect(html).toContain(`<h1>${heading}</h1>`);
    expect(html).toContain(text);
    expect(html).not.toContain('<!-- content:');
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    expect(schema['@graph'][0].url).toBe(`${site}${path}`);
    expect(await (await page.request.get('/sitemap.xml')).text()).toContain(`<loc>${site}${path}</loc>`);
    const { rewrites } = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
    expect(rewrites.find((rule) => rule.source === path).destination).toBe(`${path}.html`);

    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${path}.html`);
    await expect(page).toHaveURL(new RegExp(`#${path}$`));
    await expect(page.locator('#crawl-summary')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toHaveCount(1);
    await expect(page).toHaveTitle(title);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${site}${path}`);
    await expect(page.locator(`#main-content a[href="${link}"]`)).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'More from the club' }).getByRole('link', { name: 'For event organizers' }))
      .toHaveAttribute('href', '/for-clubs');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
}

for (const path of ['/bike-race-volunteers', '/bike-race-volunteer-timeline']) {
  test(`the table on ${path} adds up to its totals`, async ({ page }) => {
    await page.goto(`/#${path}`);
    await expect(page.locator('#main-content tfoot tr')).toBeVisible();
    const cells = (row) => row.locator('td').allTextContents();
    const rows = await Promise.all((await page.locator('#main-content tbody tr').all()).map(cells));
    const totals = await cells(page.locator('#main-content tfoot tr'));
    expect(totals.map((_, column) => String(rows.reduce((sum, row) => sum + Number(row[column]), 0)))).toEqual(totals);
  });
}
