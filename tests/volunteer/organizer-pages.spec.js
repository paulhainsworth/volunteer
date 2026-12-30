import { readFileSync } from 'node:fs';
import { expect, test } from '../helpers/browser.js';

const site = 'https://volunteer.berkeleyomnium.com';
const pages = [
  { path: '/for-clubs', heading: 'Manage your bike race volunteers in one place', title: 'Volunteer Sign-Up for Cycling Club Events | Berkeley Omnium', text: 'It’s free for other clubs.', link: '/bike-race-volunteers' },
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
    await expect(page.locator(`#main-content a[href="${link}"]`).first()).toBeVisible();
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

test('organizer can check sample gaps and retry a failed setup request', async ({ page, backend }) => {
  const submissions = [];
  backend.handle('POST', '/functions/v1/request-event-setup', request => {
    submissions.push(request.postDataJSON());
    return submissions.length === 1 ? { status: 502, body: { accepted: false } } : { body: { accepted: true } };
  });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/for-clubs.html');
  await page.getByText('Preview the organizer dashboard').click();
  await page.getByLabel('Only crews with open spots').check();
  await expect(page.locator('.crew')).toHaveCount(2);
  await expect(page.getByText(/You can request a free private draft now/)).toContainText('before you publish');
  await page.getByText('Preview waivers, email and exports').click();
  await page.getByRole('button', { name: 'Request free setup for my event' }).click();
  const reminders = page.getByLabel(/Please help me set up volunteer reminders/);
  await expect(reminders).not.toBeChecked();
  await reminders.check();
  await page.getByLabel('Your name').fill('Test Organizer');
  await page.getByLabel('Email address').fill('test@example.invalid');
  await page.getByLabel('Club or event name').fill('Sample Race');
  await page.getByLabel('Event date').fill('2027-04-17');
  await expect(page.getByRole('table').filter({ hasText: 'Berkeley hub staff' })).toContainText('Your crew leader');
  await expect(page.locator('form').filter({ hasText: 'private draft' })).toBeVisible();
  const estimate = page.getByLabel('Estimated volunteer spots');
  await estimate.fill('40 – 20');
  await page.getByText('Send setup request').click();
  await expect(estimate).toBeFocused();
  expect(submissions).toHaveLength(0);
  await estimate.fill('1,000 – 2,000');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const send = page.getByText('Send setup request');
  await send.click();
  const deliveryError = page.getByRole('alert').filter({ hasText: 'couldn’t confirm delivery' });
  await expect(deliveryError.getByRole('link', { name: 'email Berkeley Bicycle Club' }))
    .toHaveAttribute('href', /^mailto:berkeleyomnium@gmail.com/);
  await expect(page.getByLabel('Your name')).toHaveValue('Test Organizer');
  await expect(reminders).toBeChecked();
  await send.click();
  await expect(page.getByText(/request is on its way/)).toBeVisible();
  expect(submissions).toHaveLength(2);
  expect(submissions[0].reminders).toBe(true);
  expect(submissions[0].spots).toBe('1000-2000');
  expect(submissions[0].requestId).toBeTruthy();
  expect(submissions[1]).toEqual(submissions[0]);
});

test('both setup actions share the same unfinished inquiry', async ({page,backend}) => {
  let sent;
  backend.handle('POST','/functions/v1/request-event-setup', req => {
    sent = req.postDataJSON();
    return {body:{accepted:true}};
  });
  await page.goto('/for-clubs.html');
  await page.getByText('Start my free setup request').click();
  await expect(page.getByLabel('Your name')).toBeFocused();
  await page.getByLabel('Your name').fill('Casey');
  await page.getByText('Request a free event setup').click();
  await page.getByLabel('Email address').fill('club@example.invalid');
  await page.getByLabel('Club or event name').fill('Test race');
  await page.getByText('Send setup request').click();
  await expect(page.getByText(/request is on its way/)).toBeVisible();
  expect(sent).toMatchObject({name:'Casey',date:'',spots:''});
});

test('sample dashboard separates recruitment from confirmed crew communication and export', async ({ page }) => {
  await page.setViewportSize({width:320,height:720});
  await page.goto('/for-clubs.html');
  await page.getByText('Preview the organizer dashboard').click();
  const panel = page.getByRole('region',{name:'Sample organizer dashboard'});
  await panel.getByRole('button',{name:'Course marshals'}).click();
  await expect(panel).toContainText('4 more volunteers needed to meet the minimum of 36');
  await panel.getByText('Preview a recruitment message').click();
  await panel.getByText('Preview a crew leader’s roster').click();
  await panel.getByText('Preview waivers, email and exports').click();
  await expect(panel).toContainText('8 spots open');
  await expect(panel).toContainText('confirmed volunteers only');
  const csv=panel.getByRole('link',{name:/Download two sample/});
  await expect(csv).toHaveAttribute('href',/Course%20marshals/);
  await panel.getByRole('button',{name:'Registration'}).click();
  await expect(panel.getByText('Preview a recruitment message')).toHaveCount(0);
  await expect(csv).toHaveAttribute('href',/Registration/);
  await panel.getByLabel('Only crews with open spots').check();
  await expect(panel.getByRole('button',{name:'Course marshals'})).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('setup request link survives reload, Back, Forward and direct entry without exposing form values', async ({ page }) => {
  await page.goto('/for-clubs');
  await page.getByText('Request a free event setup').click();
  const field = page.getByLabel('Your name');
  await expect(field).toBeFocused();
  await field.fill('Private Example');
  await expect(page).toHaveURL('/for-clubs#/for-clubs?setup=1');
  await page.reload();
  await expect(field).toBeVisible();
  await expect(page.getByText('ask the club before applying')).toHaveAttribute('href', /^mailto:berkeleyomnium@gmail.com/);
  await page.goBack();
  await expect(field).toHaveCount(0);
  await page.goForward();
  await expect(field).toBeVisible();
  await page.goto('/for-clubs#/for-clubs?setup=1');
  await expect(field).toBeVisible();
});

test('setup draft survives Back and Forward only within this page and can be discarded', async ({ page }) => {
  await page.goto('/for-clubs');
  await page.getByText('Preview the organizer dashboard').click();
  await expect(page.getByText(/48 of 58 spots filled in this example/)).toBeVisible();
  await expect(page.getByText(/fully staffed 12 of the 95 shifts/)).toContainText('A shift can have several spots');
  await page.getByText('Request a free event setup').click();
  const values = ['Test Organizer', 'draft@example.invalid', 'Fixture Race', '2027-05-22', '10–15'];
  const inputs = page.locator('form input:not([name="website"]):not([type="checkbox"])');
  for (const [i, value] of values.entries()) await inputs.nth(i).fill(value);
  const reminders = page.getByLabel(/Please help me set up volunteer reminders/);
  await reminders.check();
  await page.goBack();
  await expect(inputs).toHaveCount(0);
  await page.goForward();
  for (const [i, value] of values.entries()) await expect(inputs.nth(i)).toHaveValue(value);
  await expect(reminders).toBeChecked();
  const stored = await page.evaluate(() => JSON.stringify([location.href, history.state, localStorage, sessionStorage]));
  for (const value of values) expect(stored).not.toContain(value);
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByText('Discard draft').click();
  await expect(inputs.first()).toHaveValue(values[0]);
  page.once('dialog', dialog => dialog.accept());
  await page.getByText('Discard draft').click();
  for (const input of await inputs.all()) await expect(input).toHaveValue('');
  await expect(reminders).not.toBeChecked();
  await inputs.first().fill('Temporary');
  await page.reload();
  await expect(inputs.first()).toHaveValue('');
});
