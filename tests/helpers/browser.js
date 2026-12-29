import { test as base, expect } from '@playwright/test';

// Berkeley Omnium's event, which the hub's own pages are scoped to.
export const omniumEventId = 'b0000000-0000-4000-8000-000000000001';

export const role = {
  id: '00000000-0000-4000-8000-000000000001',
  event_id: omniumEventId,
  name: 'Course Marshal',
  description: 'Help riders find the course.',
  event_date: '2099-04-18',
  start_time: '08:00:00',
  end_time: '10:00:00',
  positions_total: 3,
  signups: [],
};

export const user = {
  id: '00000000-0000-4000-8000-000000000002',
  aud: 'authenticated',
  email: 'volunteer@example.invalid',
};

export const profile = {
  ...user,
  role: 'volunteer',
  first_name: 'Test',
  last_name: 'Volunteer',
  emergency_contact_name: 'Test Contact',
  emergency_contact_phone: '5550100',
};

export const ownProfile = '/rest/v1/rpc/get_own_volunteer_profile';
export const emergencyContacts = '/rest/v1/rpc/get_volunteer_emergency_contacts';

export const waiver = { id: 'fixture-waiver', version: 1, waiver_text: 'Synthetic waiver terms' };

function bartFixture(url) {
  const cmd = url.searchParams.get('cmd');
  if (cmd === 'stninfo') {
    return {
      root: {
        stations: {
          station: {
            name: 'Orinda', abbr: 'ORIN', address: '11 Camino Pablo', city: 'Orinda', state: 'CA', zipcode: '94563',
          },
        },
      },
    };
  }
  if (cmd === 'stns') {
    return {
      root: {
        stations: {
          station: [
            { abbr: 'DBRK', name: 'Downtown Berkeley' },
            { abbr: 'MCAR', name: 'MacArthur' },
            { abbr: 'ORIN', name: 'Orinda' },
          ],
        },
      },
    };
  }
  return {
    root: {
      schedule: {
        request: {
          trip: [
            {
              '@origTimeMin': '6:18 AM',
              '@destTimeMin': '6:26 AM',
              '@tripTime': '8',
              leg: {
                '@origin': 'MCAR', '@destination': 'ORIN', '@origTimeMin': '6:18 AM', '@destTimeMin': '6:26 AM',
                '@trainHeadStation': 'Antioch', '@bikeflag': '1',
              },
            },
            {
              '@origTimeMin': '6:38 AM',
              '@destTimeMin': '6:46 AM',
              '@tripTime': '8',
              leg: {
                '@origin': 'MCAR', '@destination': 'ORIN', '@origTimeMin': '6:38 AM', '@destTimeMin': '6:46 AM',
                '@trainHeadStation': 'Antioch', '@bikeflag': '1',
              },
            },
          ],
        },
      },
    },
  };
}

export const test = base.extend({
  backend: async ({ context, baseURL }, use) => {
    const handlers = new Map([
      ['GET /rest/v1/website_messages', () => ({ body: null })],
      ['POST /rest/v1/rpc/get_public_shift_names', () => ({ body: [] })],
      ['POST /rest/v1/rpc/get_public_shift_leaders', () => ({ body: [] })],
      ['POST /rest/v1/rpc/get_staff_shift_roster', () => ({ body: [] })],
      ['POST /rest/v1/rpc/get_my_shift_name_sharing', () => ({ body: [] })],
      ['POST /rest/v1/rpc/get_my_teammate_shifts', () => ({ body: [] })],
      ['GET /rest/v1/volunteer_season', () => ({ body: [{ active_year: null }] })],
      // The navigation shows My events to people who own an event.
      ['GET /rest/v1/event_owners', () => ({ body: [] })],
      // It shows Leading to people who lead a club event's team (its shift check reads volunteer_roles).
      ['GET /rest/v1/volunteer_leader_domains', () => ({ body: [] })],
      // An empty table means the site shows its default race-day meeting points.
      ['GET /rest/v1/race_meeting_points', () => ({ body: [] })],
    ]);
    // A test's own defaults (handleDefault) may replace these shared ones.
    const sharedDefaults = new Set(handlers.keys());
    const requests = [];
    const unexpected = [];
    const browserOrigin = new URL(baseURL).origin;
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === browserOrigin) return route.continue();
      if (url.hostname === 'api.bart.gov') return route.fulfill({ json: bartFixture(url) });
      const key = `${request.method()} ${url.pathname}`;
      if (url.hostname === 'volunteer-test.invalid' && handlers.has(key)) {
        requests.push(key);
        const handler = handlers.get(key);
        const result = await handler(request, url);
        return route.fulfill({ status: result.status ?? 200, json: result.body });
      }
      unexpected.push(`${request.method()} ${url.origin}${url.pathname}`);
      await route.abort();
    });
    await use({
      reply(method, path, body, status = 200) {
        sharedDefaults.delete(`${method} ${path}`);
        handlers.set(`${method} ${path}`, () => ({ body, status }));
      },
      handle(method, path, handler) {
        sharedDefaults.delete(`${method} ${path}`);
        handlers.set(`${method} ${path}`, handler);
      },
      handleDefault(method, path, handler) {
        const key = `${method} ${path}`;
        if (handlers.has(key) && !sharedDefaults.has(key)) return;
        sharedDefaults.delete(key);
        handlers.set(key, handler);
      },
      calls(method, path) {
        return requests.filter((key) => key === `${method} ${path}`).length;
      },
    });
    expect(unexpected, 'Every outbound browser request needs an explicit fixture').toEqual([]);
  },
});

export { expect };

// Serve the same local bundle under a real browser origin. Production builds
// ignore the development-only hostname override. Keep all requests offline.
export async function serveEventSite(page, host = 'volunteer.club.example') {
  const origin = 'https://' + host;
  const local = test.info().project.use.baseURL;
  await page.routeWebSocket(/.*/, socket => socket.close());
  await page.route(origin + '/**', async route => {
    const url = new URL(route.request().url());
    const response = await page.request.get(local + url.pathname + url.search);
    await route.fulfill({ response });
  });
  return origin;
}

export function fixtureSession() {
  const expiry = Math.floor(Date.now() / 1000) + 3600;
  const claims = Buffer.from(JSON.stringify({ sub: user.id, exp: expiry })).toString('base64url');
  return {
    access_token: `eyJhbGciOiJIUzI1NiJ9.${claims}.c3ludGhldGlj`,
    refresh_token: 'fixture-refresh-token',
    expires_at: expiry,
    expires_in: 3600,
    token_type: 'bearer',
    user,
  };
}

// Where a magic-link sign-in lands: staff open their dashboard, volunteers their signups.
export const signInLanding = {
  volunteer: /#\/my-signups$/,
  volunteer_leader: /#\/leader$/,
  admin: /#\/admin$/,
};

// My shifts on an event site asks whether that event's waiver is current.
export function replyEventWaiverCurrent(backend, eventId, current = true) {
  const path = '/rest/v1/rpc/event_waiver_is_current';
  if (eventId == null) {
    backend.reply('POST', path, current);
    return;
  }
  backend.handle('POST', path, (request) => {
    expect(request.postDataJSON()).toEqual({ p_event_id: eventId });
    return { body: current };
  });
}

export async function signInFixture(page, backend, role = 'volunteer', { signups = [], profileFields = {}, search = '', eventId = null, origin = '' } = {}) {
  // The home route may render before the magic-link callback reaches My shifts.
  backend.handleDefault('GET', '/rest/v1/volunteer_roles', () => ({ body: [] }));
  backend.handleDefault('POST', '/rest/v1/rpc/get_confirmed_signup_counts', () => ({ body: [] }));
  // My shifts loads the volunteer's pending shift hand-offs.
  backend.handleDefault('GET', '/rest/v1/shift_handoffs', () => ({ body: [] }));
  // The shift list shows how many volunteers from your team have signed up.
  backend.handleDefault('POST', '/rest/v1/rpc/get_my_team_volunteer_count', () => ({ body: [] }));
  if (role === 'volunteer_leader') {
    backend.handleDefault('GET', '/rest/v1/team_club_affiliations', () => ({ body: [] }));
  }
  // Administrators land on the dashboard, which counts volunteers without a current waiver.
  if (role === 'admin') {
    backend.handleDefault('GET', '/rest/v1/profiles', () => ({ body: [] }));
  }
  // The menu asks whether a non-admin leads another club's team (and Shifts I lead lists a leader's teams).
  if (role !== 'admin') {
    backend.handleDefault('GET', '/rest/v1/volunteer_leader_domains', (_, url) => {
      expect(url.searchParams.get('leader_id')).toBe(`eq.${user.id}`);
      return { body: [] };
    });
  }
  backend.reply('GET', '/auth/v1/user', user);
  backend.reply('GET', '/rest/v1/waiver_settings', waiver);
  backend.reply('POST', '/rest/v1/rpc/volunteer_waiver_is_current', true);
  replyEventWaiverCurrent(backend, eventId);
  backend.reply('POST', ownProfile, { ...profile, ...profileFields, role });
  backend.reply('POST', emergencyContacts, []);
  backend.reply('GET', '/rest/v1/signups', signups);
  const session = fixtureSession();
  const params = new URLSearchParams({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: '3600',
    token_type: 'bearer',
    type: 'magiclink',
  });
  await page.goto(`${origin}/${search}#${params}`);
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible();
  // Sign Out can appear while the home route is still showing, before the app sends the
  // person to their landing page. Wait for that page, so the home route's requests and the
  // redirect can't land on a test's own fixtures or undo its first navigation.
  await page.waitForFunction(() => /^#\/[^?&=]+/.test(window.location.hash) && !window.location.hash.includes('access_token'));
}
