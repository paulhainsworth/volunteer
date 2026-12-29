// @covers src/App.svelte
// @covers src/lib/siteEvent.js
// @covers src/lib/stores/waiver.js
// @covers src/lib/utils/downloadRoleCalendar.js
// @covers src/routes/volunteer/MySignups.svelte
// @covers src/routes/volunteer/SignWaiver.svelte
// @covers src/routes/events/EventShiftList.svelte
// @covers src/routes/volunteer/Signup.svelte
// @covers src/routes/Privacy.svelte
// @covers src/lib/components/Layout.svelte
// @covers src/routes/events/Leading.svelte
import { readFile } from 'node:fs/promises';
import { test, expect, serveEventSite, role, user, profile, ownProfile, emergencyContacts, omniumEventId, signInFixture, replyEventWaiverCurrent } from '../helpers/browser.js';

const clubHost = 'volunteer.club.example';
const club = { id: '00000000-0000-4000-8000-0000000000c6', name: 'Club Crit 2027', status: 'live' };
const shifts = [
  { id: '00000000-0000-4000-8000-0000000000a1', name: 'Start marshal', description: 'Hold the start line.', event_date: '2027-06-05', completion_month: null, start_time: '08:00:00', end_time: '10:00:00', location: 'Start line', positions_total: 3 },
  { id: '00000000-0000-4000-8000-0000000000a2', name: 'Finish judge', description: null, event_date: '2027-06-05', completion_month: null, start_time: '10:00:00', end_time: '12:00:00', location: null, positions_total: 1 },
];

async function openAs(page, host, path = '/') {
  const origin = await serveEventSite(page, host);
  await page.goto(origin + path);
  expect(new URL(page.url()).hostname).toBe(host);
  return origin;
}

function handleClubEvent(backend, status) {
  const seen = { domain: 0, id: 0 };
  backend.handle('GET', '/rest/v1/events', (_request, url) => {
    if (url.searchParams.has('domain')) {
      expect(url.searchParams.get('domain')).toBe(`eq.${clubHost}`);
      expect(url.searchParams.get('select')).toContain('status');
      seen.domain += 1;
      return { body: [{ ...club, status }] };
    }
    expect(seen.domain, 'a status lookup follows the domain lookup').toBeGreaterThan(0);
    expect(url.searchParams.get('id')).toBe(`eq.${club.id}`);
    expect(url.searchParams.get('select')).toContain('status');
    seen.id += 1;
    return { body: [{ ...club, status }] };
  });
  return {
    expectLookups() {
      expect(seen.domain, 'the page resolves the event by its domain').toBeGreaterThan(0);
      expect(seen.id, 'the page reads the event status by id').toBeGreaterThan(0);
    },
  };
}

test('an event’s own domain shows its name, its shifts with open spots, and no Berkeley Omnium pages', async ({ page, backend }) => {
  const clubEvent = handleClubEvent(backend, 'live');
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
    return { body: [{ ...shifts[0], first_time_friendly: true, requirements: 'Training provided', domain: { leader_id: user.id } }, shifts[1]] };
  });
  backend.handle('POST', '/rest/v1/rpc/get_confirmed_signup_counts', (request) => {
    expect(request.postDataJSON()).toEqual({ role_ids: shifts.map((shift) => shift.id) });
    return { body: [{ role_id: shifts[0].id, cnt: 1 }, { role_id: shifts[1].id, cnt: 1 }] };
  });

  const origin = await openAs(page, clubHost);
  await expect(page.getByRole('heading', { name: 'Volunteer at Club Crit 2027', level: 1 })).toBeVisible();
  await expect(page).toHaveTitle('Club Crit 2027 Volunteers');
  await expect(page.getByRole('link', { name: 'Club Crit 2027 Volunteers' })).toBeVisible();

  const start = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Start marshal' }) });
  await expect(start.getByText('2 of 3 spots open')).toBeVisible();
  await expect(start.getByText('Hold the start line.')).toBeVisible();
  await expect(start.getByText('First-time volunteers welcome')).toBeVisible();
  await expect(start.getByText(/Training provided/)).toBeVisible();
  await expect(start.getByRole('link', { name: 'Sign up for Start marshal' })).toHaveAttribute('href', `#/signup/${shifts[0].id}`);
  clubEvent.expectLookups();
  const finish = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Finish judge' }) });
  await expect(finish.getByText('Full')).toBeVisible();
  await expect(finish.getByRole('link', { name: /Sign up/ })).toHaveCount(0);

  await expect(page.getByRole('img', { name: 'Berkeley Bicycle Club' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Board of Directors' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign In' })).toBeVisible();

  // Berkeley Omnium's pages aren't served here: the job guides and admin fall back to the shift list.
  for (const path of ['/#/roles', '/#/admin', '/#/kids']) {
    await page.goto(origin + path);
    await expect(page.getByRole('heading', { name: 'Volunteer at Club Crit 2027', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Club Crit 2027 Volunteers' })).toBeVisible();
  }
});

test('an event’s own domain links to a privacy notice naming its organizers and the club, with no analytics', async ({ page, backend }) => {
  handleClubEvent(backend, 'live');
  backend.reply('GET', '/rest/v1/volunteer_roles', shifts);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);

  await openAs(page, clubHost);
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'Privacy', exact: true })).toHaveAttribute('href', '/privacy');
  await footer.getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect(page).toHaveURL(/#\/privacy$/);

  const notice = page.getByRole('article');
  await expect(notice.getByRole('heading', { name: 'Privacy notice', level: 1 })).toBeVisible();
  await expect(notice.getByText('Club Crit 2027’s organizers use the Berkeley Bicycle Club’s volunteer hub to staff their event.')).toBeVisible();
  await expect(notice.getByRole('heading', { name: 'The event’s organizers and the club’s hub staff see your details' })).toBeVisible();
  await expect(notice.getByText('Once you’re confirmed for a shift, they also see your emergency contact', { exact: false })).toBeVisible();
  await expect(notice.getByText('A leader of one of the event’s shifts or teams sees the same details', { exact: false })).toBeVisible();
  await expect(notice.getByRole('heading', { name: 'This site doesn’t use analytics or advertising cookies' })).toBeVisible();
  await expect(notice.getByRole('link', { name: 'contact the Berkeley Bicycle Club' })).toHaveAttribute('href', /berkeleybikeclub\.org/);
  // Berkeley Omnium's notice, with its analytics and kids' clinic sections, isn't shown here.
  await expect(notice.getByText('Google Analytics is optional', { exact: false })).toHaveCount(0);
  await expect(notice.getByText('Kids’ clinic', { exact: false })).toHaveCount(0);
  await expect(notice.getByText('volunteer.berkeleyomnium.com', { exact: false })).toHaveCount(0);
});

test('a draft event lists its shifts without a signup link', async ({ page, backend }) => {
  const clubEvent = handleClubEvent(backend, 'draft');
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
    return { body: shifts };
  });
  backend.handle('POST', '/rest/v1/rpc/get_confirmed_signup_counts', () => ({
    body: [{ role_id: shifts[0].id, cnt: 1 }, { role_id: shifts[1].id, cnt: 1 }],
  }));

  await openAs(page, clubHost);
  await expect(page.getByRole('heading', { name: 'Volunteer at Club Crit 2027', level: 1 })).toBeVisible();
  const start = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Start marshal' }) });
  await expect(start.getByText('2 of 3 spots open')).toBeVisible();
  await expect(page.getByRole('link', { name: /Sign up/ })).toHaveCount(0);
  clubEvent.expectLookups();
});

test('coming back to the shift list follows a status change', async ({ page, backend }) => {
  let published = 'live';
  let resolvedDomain = false;
  backend.handle('GET', '/rest/v1/events', (_request, url) => {
    if (url.searchParams.has('domain')) {
      expect(url.searchParams.get('domain')).toBe(`eq.${clubHost}`);
      resolvedDomain = true;
      return { body: [{ ...club, status: published }] };
    }
    expect(resolvedDomain, 'a status lookup follows the domain lookup').toBe(true);
    expect(url.searchParams.get('id')).toBe(`eq.${club.id}`);
    expect(url.searchParams.get('select')).toContain('status');
    return { body: [{ ...club, status: published }] };
  });
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: shifts }));
  backend.handle('POST', '/rest/v1/rpc/get_confirmed_signup_counts', () => ({
    body: [{ role_id: shifts[0].id, cnt: 1 }, { role_id: shifts[1].id, cnt: 1 }],
  }));

  await openAs(page, clubHost);
  await expect(page.getByRole('link', { name: 'Sign up for Start marshal' })).toBeVisible();

  published = 'draft';
  await page.getByRole('link', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Sign In', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('2 of 3 spots open')).toBeVisible();
  await expect(page.getByRole('link', { name: /Sign up/ })).toHaveCount(0);

  published = 'live';
  await page.getByRole('link', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Sign In', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Sign up for Start marshal' })).toBeVisible();
});

test('a failed status refresh hides signup', async ({ page, backend }) => {
  let statusFails = false;
  let resolvedDomain = false;
  backend.handle('GET', '/rest/v1/events', (_request, url) => {
    if (url.searchParams.has('domain')) {
      expect(url.searchParams.get('domain')).toBe(`eq.${clubHost}`);
      resolvedDomain = true;
      return { body: [{ ...club, status: 'live' }] };
    }
    expect(resolvedDomain, 'a status lookup follows the domain lookup').toBe(true);
    expect(url.searchParams.get('id')).toBe(`eq.${club.id}`);
    expect(url.searchParams.get('select')).toContain('status');
    if (statusFails) return { status: 500, body: { message: 'The status read failed.' } };
    return { body: [{ ...club, status: 'live' }] };
  });
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: shifts }));
  backend.handle('POST', '/rest/v1/rpc/get_confirmed_signup_counts', () => ({
    body: [{ role_id: shifts[0].id, cnt: 1 }, { role_id: shifts[1].id, cnt: 1 }],
  }));

  await openAs(page, clubHost);
  await expect(page.getByRole('link', { name: 'Sign up for Start marshal' })).toBeVisible();

  statusFails = true;
  await page.getByRole('link', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Sign In', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('2 of 3 spots open')).toBeVisible();
  await expect(page.getByRole('link', { name: /Sign up/ })).toHaveCount(0);

  statusFails = false;
  await page.getByRole('link', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Sign In', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Sign up for Start marshal' })).toBeVisible();
});

test('an older status read does not cover a newer one', async ({ page, backend }) => {
  let published = 'live';
  let resolvedDomain = false;
  let idReads = 0;
  let heldStatus = null;
  let releaseOlderRead = () => {};
  const olderRead = new Promise((resolve) => { releaseOlderRead = resolve; });
  backend.handle('GET', '/rest/v1/events', async (_request, url) => {
    if (url.searchParams.has('domain')) {
      expect(url.searchParams.get('domain')).toBe(`eq.${clubHost}`);
      resolvedDomain = true;
      return { body: [{ ...club, status: 'live' }] };
    }
    expect(resolvedDomain, 'a status lookup follows the domain lookup').toBe(true);
    expect(url.searchParams.get('id')).toBe(`eq.${club.id}`);
    expect(url.searchParams.get('select')).toContain('status');
    idReads += 1;
    // The first return's status read stays in flight. A later read can finish first.
    if (idReads === 2) {
      const mine = published;
      await olderRead;
      heldStatus = mine;
      return { body: [{ ...club, status: mine }] };
    }
    return { body: [{ ...club, status: published }] };
  });
  backend.handle('GET', '/rest/v1/volunteer_roles', () => ({ body: shifts }));
  backend.handle('POST', '/rest/v1/rpc/get_confirmed_signup_counts', () => ({
    body: [{ role_id: shifts[0].id, cnt: 1 }, { role_id: shifts[1].id, cnt: 1 }],
  }));

  await openAs(page, clubHost);
  await expect(page.getByRole('link', { name: 'Sign up for Start marshal' })).toBeVisible();

  await page.getByRole('link', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Sign In', level: 1 })).toBeVisible();
  await page.goBack({ waitUntil: 'commit' });
  await expect.poll(() => idReads).toBe(2);
  published = 'draft';

  await page.getByRole('link', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Sign In', level: 1 })).toBeVisible();
  await page.goBack({ waitUntil: 'commit' });
  await expect(page.getByText('2 of 3 spots open')).toBeVisible();
  await expect(page.getByRole('link', { name: /Sign up/ })).toHaveCount(0);

  const staleResponse = page.waitForResponse((response) => (
    response.url().includes('/rest/v1/events') && response.request().method() === 'GET'
  ));
  releaseOlderRead();
  await staleResponse;
  expect(heldStatus).toBe('live');
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
  await expect(page.getByRole('link', { name: /Sign up/ })).toHaveCount(0);
});

test('an address with no live event says so and loads no shifts', async ({ page, backend }) => {
  backend.reply('GET', '/rest/v1/events', []);
  backend.reply('GET', '/rest/v1/volunteer_roles', shifts);
  await openAs(page, 'volunteer.unknown.example');
  await expect(page.getByRole('heading', { name: 'This event isn’t open yet' })).toBeVisible();
  expect(backend.calls('GET', '/rest/v1/volunteer_roles')).toBe(0);
});

// A copied Berkeley Omnium race-day shift: the date is a published Omnium race day, so
// Berkeley Omnium's site would add its check-in, BART place and the other race day.
const copiedMarshal = {
  ...role,
  event_id: club.id,
  id: '00000000-0000-4000-8000-0000000000b1',
  name: 'Course marshal',
  description: 'Stand at the corner.',
  event_date: '2027-04-17',
  location: 'Corner 3',
};
const copiedRegistration = {
  ...role,
  event_id: club.id,
  id: '00000000-0000-4000-8000-0000000000b2',
  name: 'Registration',
  description: 'Hand out packets.',
  event_date: '2027-04-17',
  location: 'Packet pickup',
};

function copiedShifts(backend) {
  const shifts = [copiedMarshal, copiedRegistration];
  backend.handle('GET', '/rest/v1/events', () => ({ body: [club] }));
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => ({
    body: url.searchParams.has('id')
      ? shifts.find((shift) => url.searchParams.get('id') === `eq.${shift.id}`)
      : shifts,
  }));
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  backend.reply('GET', '/rest/v1/team_club_affiliations', []);
  backend.reply('GET', '/rest/v1/waiver_settings', { id: 'fixture-waiver', version: 1, waiver_text: 'Synthetic waiver terms' });
}

test('an event’s signup page and My shifts leave out Berkeley Omnium race days, BART and meeting points @smoke', async ({ page, backend }) => {
  // The copied shift is a 2027 race day. Freeze before that day so My shifts keeps it upcoming.
  await page.clock.setFixedTime(new Date('2027-04-01T15:00:00Z'));
  copiedShifts(backend);
  const origin = await openAs(page, clubHost, `/#/signup/${copiedMarshal.id}`);
  await expect(page.getByRole('heading', { name: 'Course marshal', level: 2 })).toBeVisible();
  await expect(page.getByText('Corner 3')).toBeVisible();
  await expect(page.getByText('Stand at the corner.')).toBeVisible();
  await expect(page.getByText(/Orinda|BART|Three Bears|Check in|Where to meet|Berkeley Streets/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Duties, time commitment, and required checks' })).toHaveCount(0);
  expect(backend.calls('GET', '/rest/v1/race_meeting_points')).toBe(0);

  await page.goto(origin + `/#/signup/${copiedRegistration.id}`);
  await expect(page.getByRole('heading', { name: 'Registration', level: 2 })).toBeVisible();
  await expect(page.getByText('Packet pickup')).toBeVisible();
  await expect(page.getByText(/Orinda|BART|East Lot/)).toHaveCount(0);

  // A stored session: this clock is frozen in 2027, which would expire a magic-link token
  // built outside the page. The magic-link return is covered below. Set the session before
  // a reload so the app reads it on startup. A hash-only goto would not.
  backend.reply('GET', '/auth/v1/user', user);
  backend.reply('POST', ownProfile, profile);
  backend.reply('POST', emergencyContacts, []);
  backend.reply('POST', '/rest/v1/rpc/volunteer_waiver_is_current', true);
  replyEventWaiverCurrent(backend, club.id);
  backend.reply('GET', '/rest/v1/signups', [
    { id: 'copied-signup', role_id: copiedMarshal.id, status: 'confirmed', role: copiedMarshal },
    // The same volunteer also holds a Berkeley Omnium shift. This event's site leaves it out.
    { id: 'omnium-signup', role_id: role.id, status: 'confirmed', role: { ...role, name: 'Omnium flagger' } },
  ]);
  backend.handleDefault('GET', '/rest/v1/shift_handoffs', () => ({ body: [] }));
  // The menu asks whether this volunteer leads one of the club's teams.
  backend.reply('GET', '/rest/v1/volunteer_leader_domains', []);
  await page.evaluate((person) => {
    // Build the expiry from the frozen page clock, or the session looks expired and a refresh starts.
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    const claims = btoa(JSON.stringify({ sub: person.id, exp: expiry }))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '');
    localStorage.setItem('sb-volunteer-test-auth-token', JSON.stringify({
      access_token: `eyJhbGciOiJIUzI1NiJ9.${claims}.c3ludGhldGlj`,
      refresh_token: 'fixture-refresh-token',
      expires_at: expiry,
      expires_in: 3600,
      token_type: 'bearer',
      user: person,
    }));
  }, user);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible();
  await page.goto(origin + '/#/my-signups');
  await expect(page.getByRole('heading', { name: 'My shifts', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'My shifts' })).toBeVisible();
  await expect(page.getByText('Omnium flagger')).toHaveCount(0);
  // Teammates are Berkeley Omnium team affiliations, so this site never asks for them.
  expect(backend.calls('POST', '/rest/v1/rpc/get_my_teammate_shifts')).toBe(0);
  const card = page.locator('.signup-card', { has: page.getByRole('heading', { name: 'Course marshal' }) });
  await expect(card.getByText('Stand at the corner.')).toBeVisible();
  await expect(card.getByRole('link', { name: /What this job involves/ })).toHaveCount(0);
  await expect(card.getByText(/Orinda|BART|Meet at|Where to meet|Berkeley/)).toHaveCount(0);

  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Add to Calendar' }).click();
  const ics = await readFile(await (await download).path(), 'utf8');
  expect(ics).toContain('LOCATION:Corner 3');
  expect(ics).not.toContain('Meet at');
  expect(ics).not.toMatch(/Orinda|BART/);

  await page.goto(origin + `/#/signup/${copiedMarshal.id}`);
  await expect(page.getByRole('heading', { name: "You're signed up!" })).toBeVisible();
  await expect(page.getByRole('link', { name: /Berkeley Streets Criterium|other race day/ })).toHaveCount(0);
  await expect(page.getByText(/Orinda|BART|Check in/)).toHaveCount(0);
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

test('a volunteer on an event domain signs that event’s waiver', async ({ page, backend }) => {
  const signEventWaiver = '/rest/v1/rpc/sign_event_waiver';
  backend.handle('GET', '/rest/v1/events', () => ({ body: [club] }));
  const origin = await serveEventSite(page, clubHost);
  await signInFixture(page, backend, 'volunteer', { eventId: club.id, origin });

  replyEventWaiverCurrent(backend, club.id, false);
  backend.handle('GET', '/rest/v1/waiver_settings', (_request, url) => {
    expect(url.searchParams.get('event_id')).toBe(`eq.${club.id}`);
    expect(url.searchParams.has('id')).toBe(false);
    return { body: { waiver_text: 'Club Crit waiver for marshals.', version: 4 } };
  });
  backend.handle('POST', signEventWaiver, (request) => {
    expect(request.postDataJSON()).toEqual({
      p_event_id: club.id,
      p_consent: { version: 4, is_minor: false, signature_name: 'Test Volunteer' },
    });
    replyEventWaiverCurrent(backend, club.id, true);
    return { body: '00000000-0000-4000-8000-0000000000e1' };
  });

  await page.goto(origin + '/#/volunteer/waiver?return=%2Fmy-signups');
  await expect(page.getByRole('heading', { name: 'Sign the volunteer waiver' })).toBeVisible();
  await expect(page.getByText('You need to sign the Club Crit 2027 waiver before taking a shift.')).toBeVisible();
  await expect(page.getByText('Club Crit waiver for marshals.')).toBeVisible();
  await expect(page.getByText('Synthetic waiver terms')).toHaveCount(0);
  await page.getByLabel('I am 18 or older today').check();
  await page.getByRole('checkbox', { name: /I have read/i }).check();
  await page.getByRole('button', { name: 'Sign waiver', exact: true }).click();
  await expect(page).toHaveURL(/#\/my-signups$/);
  expect(backend.calls('POST', signEventWaiver)).toBe(1);
  expect(backend.calls('POST', '/rest/v1/rpc/sign_volunteer_waiver')).toBe(0);
});

test('a magic-link sign-in on an event domain opens My shifts', async ({ page, backend }) => {
  backend.handle('GET', '/rest/v1/events', () => ({ body: [club] }));
  const origin = await serveEventSite(page, clubHost);
  await signInFixture(page, backend, 'volunteer', { eventId: club.id, origin });
  await expect(page.getByRole('heading', { name: 'My shifts', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Volunteer at Club Crit 2027' })).toHaveCount(0);
});

test('a magic-link sign-in for a shift on an event domain opens that shift', async ({ page, backend }) => {
  const shift = shifts[0];
  backend.handle('GET', '/rest/v1/events', () => ({ body: [club] }));
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => ({
    body: url.searchParams.has('id') ? shift : [shift],
  }));
  const origin = await serveEventSite(page, clubHost);
  await signInFixture(page, backend, 'volunteer', { search: `?signup_role=${shift.id}`, eventId: club.id, origin });
  await expect(page).toHaveURL(new RegExp(`#/signup/${shift.id}$`));
  await expect(page.getByRole('heading', { name: shift.name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Volunteer at Club Crit 2027' })).toHaveCount(0);
});

test('a club event’s leader sees the volunteers confirmed on what they lead, with emergency contacts', async ({ page, backend }) => {
  const team = { id: '00000000-0000-4000-8000-0000000000b1' };
  const person = (id, first, extra = {}) => ({ id, first_name: first, last_name: 'Rider', email: `${first.toLowerCase()}@example.invalid`, phone: '510-555-0101', ...extra });
  const led = [
    { ...shifts[0], leader_id: user.id, event: club, team: null, signups: [
      { id: 's1', status: 'confirmed', volunteer: person('00000000-0000-4000-8000-0000000000d1', 'Ana') },
      { id: 's2', status: 'cancelled', volunteer: person('00000000-0000-4000-8000-0000000000d2', 'Ben') },
    ] },
    { ...shifts[1], leader_id: null, event: club, team: { name: 'Finish' }, signups: [] },
  ];
  backend.handle('GET', '/rest/v1/events', () => ({ body: [club] }));
  const origin = await serveEventSite(page, clubHost);
  await signInFixture(page, backend, 'volunteer', { eventId: club.id, origin });

  backend.handle('GET', '/rest/v1/volunteer_leader_domains', (_request, url) => {
    expect(url.searchParams.get('leader_id')).toBe(`eq.${user.id}`);
    expect(url.searchParams.getAll('event_id')).toEqual([`neq.${omniumEventId}`, `eq.${club.id}`]);
    return { body: [team] };
  });
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    if (url.searchParams.get('limit') === '1') return { body: [] };
    // The home page's shift list can still be asking when the test reaches the reload.
    if (!url.searchParams.has('or')) {
      expect(url.searchParams.getAll('event_id')).toEqual([`eq.${club.id}`]);
      return { body: [] };
    }
    expect(url.searchParams.getAll('event_id')).toEqual([`neq.${omniumEventId}`, `eq.${club.id}`]);
    expect(url.searchParams.get('or')).toBe(`(leader_id.eq.${user.id},domain_id.in.(${team.id}))`);
    return { body: led };
  });
  backend.handle('POST', emergencyContacts, (request) => {
    expect(request.postDataJSON()).toEqual({ p_profile_ids: ['00000000-0000-4000-8000-0000000000d1'] });
    return { body: [{ profile_id: '00000000-0000-4000-8000-0000000000d1', emergency_contact_name: 'Cam Rider', emergency_contact_phone: '510-555-0199', emergency_contact_relationship: 'Parent' }] };
  });

  await page.reload();
  await expect(page.getByRole('link', { name: 'Shifts I lead' })).toBeVisible();
  await page.getByRole('link', { name: 'Shifts I lead' }).click();
  await expect(page.getByRole('heading', { name: 'Shifts I lead', level: 1 })).toBeVisible();

  const start = page.getByRole('region', { name: 'Start marshal' });
  await expect(start.getByText('1 of 3 spots filled')).toBeVisible();
  await expect(start.getByText('Ana Rider')).toBeVisible();
  await expect(start.getByRole('link', { name: 'ana@example.invalid' })).toHaveAttribute('href', 'mailto:ana@example.invalid');
  await expect(start.getByText('Emergency contact: Cam Rider (Parent)')).toBeVisible();
  await expect(start.getByRole('link', { name: '510-555-0199' })).toHaveAttribute('href', 'tel:510-555-0199');
  await expect(start.getByText('Ben Rider')).toHaveCount(0);
  await expect(start.getByText(club.name)).toHaveCount(0);

  const finish = page.getByRole('region', { name: 'Finish judge' });
  await expect(finish.getByText('Finish team')).toBeVisible();
  await expect(finish.getByText('No one is confirmed yet.')).toBeVisible();
});

test('someone who leads nothing sees no Shifts I lead link, and the page says so', async ({ page, backend }) => {
  backend.handle('GET', '/rest/v1/events', () => ({ body: [club] }));
  const origin = await serveEventSite(page, clubHost);
  await signInFixture(page, backend, 'volunteer', { eventId: club.id, origin });
  await expect(page.getByRole('link', { name: 'My shifts' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Shifts I lead|Club shifts I lead/ })).toHaveCount(0);

  await page.goto(origin + '/#/leading');
  await expect(page.getByText('You don’t lead any shifts or teams yet. An event’s organizers choose its leaders.')).toBeVisible();
  expect(backend.calls('POST', emergencyContacts)).toBe(0);
});

test('on Berkeley Omnium’s site, Club shifts I lead lists every club event’s shifts the person leads and names the event', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer');
  backend.handle('GET', '/rest/v1/volunteer_roles', (_request, url) => {
    expect(url.searchParams.getAll('event_id')).toEqual([`neq.${omniumEventId}`]);
    return { body: [{ ...shifts[0], leader_id: user.id, event: club, team: null, signups: [] }] };
  });
  await page.goto('/#/leading');
  await page.reload();
  await expect(page.getByRole('link', { name: 'Club shifts I lead' })).toBeVisible();
  const start = page.getByRole('region', { name: 'Start marshal' });
  await expect(start.getByText(`${club.name} ·`)).toBeVisible();
  await expect(start.getByText('No one is confirmed yet.')).toBeVisible();
  expect(backend.calls('POST', emergencyContacts)).toBe(0);
});

test('Berkeley Omnium’s My shifts also lists a club event’s shift, by event name and without Omnium details', async ({ page, backend }) => {
  await page.clock.setFixedTime(new Date('2027-04-01T15:00:00Z'));
  const clubSignup = { id: 'club-signup', role_id: copiedMarshal.id, status: 'confirmed', role: { ...copiedMarshal, name: 'SAG course marshal', event: { name: club.name } } };
  await signInFixture(page, backend, 'volunteer', { signups: [clubSignup] });
  // They signed only the club's waiver, so Berkeley Omnium's must not stand in the way.
  backend.reply('POST', '/rest/v1/rpc/volunteer_waiver_is_current', false);
  await page.goto('/#/my-signups');
  await page.reload();
  const card = page.locator('.signup-card');
  await expect(card.getByRole('heading', { name: 'SAG course marshal' })).toBeVisible();
  await expect(page).toHaveURL(/#\/my-signups$/);
  await expect(page.getByRole('heading', { name: 'My shifts', level: 1 })).toBeVisible();
  await expect(card.getByText(club.name, { exact: true })).toBeVisible();
  await expect(card.getByRole('link', { name: /Shift details/ })).toHaveAttribute('href', `#/signup/${copiedMarshal.id}`);
  await expect(card.getByRole('button', { name: 'Hand off shift' })).toBeVisible();
  await expect(card.getByText(/Orinda|BART|Three Bears|Meet at|reimburses/)).toHaveCount(0);

  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Add to Calendar' }).click();
  expect(await readFile(await (await download).path(), 'utf8')).not.toMatch(/Orinda|BART/);

  await page.evaluate(() => { navigator.share = async (data) => { window.sharedShift = data; }; });
  await card.getByRole('button', { name: /Invite a friend/ }).click();
  await expect.poll(() => page.evaluate(() => window.sharedShift?.text)).toContain(`Volunteer with me at ${club.name} for SAG course marshal`);

  // With a Berkeley Omnium shift as well, its waiver is required again.
  backend.reply('GET', '/rest/v1/signups', [clubSignup, { id: 'omnium-signup', role_id: role.id, status: 'confirmed', role }]);
  await page.reload();
  await expect(page).toHaveURL(/#\/volunteer\/waiver\?return=/);
});

test('a waiver check from the shift list doesn’t pull someone off the page they moved on to', async ({ page, backend }) => {
  await signInFixture(page, backend, 'volunteer', {
    signups: [{ id: 'club-signup', role_id: copiedMarshal.id, status: 'confirmed', role: { ...copiedMarshal, event_date: '2099-04-17', event: { name: club.name } } }],
  });
  await expect(page.getByText(club.name, { exact: true })).toBeVisible();
  let answer;
  const held = new Promise((resolve) => { answer = resolve; });
  await page.route('**/rest/v1/rpc/volunteer_waiver_is_current', async (route) => {
    await held;
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: 'false' });
  });
  const asked = page.waitForRequest('**/rest/v1/rpc/volunteer_waiver_is_current');
  await page.goto('/#/volunteer');
  await asked;
  await page.goto('/#/my-signups');
  await expect(page.getByText(club.name, { exact: true })).toBeVisible();
  const answered = page.waitForResponse('**/rest/v1/rpc/volunteer_waiver_is_current');
  answer();
  await (await answered).finished();
  await page.waitForTimeout(300); // Give a late redirect the chance to happen.
  await expect(page).toHaveURL(/#\/my-signups$/);
});

test('an event’s own shift list drops shifts as they end, and says when all are over', async ({ page, backend }) => {
  handleClubEvent(backend, 'live');
  backend.reply('GET', '/rest/v1/volunteer_roles', shifts);
  backend.reply('POST', '/rest/v1/rpc/get_confirmed_signup_counts', []);
  // 11:00 AM Pacific on race day: the first shift ended at 10:00.
  await page.clock.setFixedTime(new Date('2027-06-05T18:00:00Z'));
  await openAs(page, clubHost);
  await expect(page.getByRole('heading', { name: 'Finish judge' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start marshal' })).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2027-06-06T18:00:00Z'));
  await page.reload();
  await expect(page.getByText('All the shifts are over.')).toBeVisible();
});
