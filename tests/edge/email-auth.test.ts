import { deepStrictEqual, equal } from 'node:assert/strict';
import { handler, request, setClient as setStubClient } from './stubs.ts';

Deno.env.set('SUPABASE_URL', 'https://fixture.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-key');
Deno.env.set('RESEND_API_KEY', 'synthetic-mail-key');
Deno.env.set('AUTH_MAIL_ALLOWED_ORIGINS', 'http://127.0.0.1:4179');
await import('../../supabase/functions/send-magic-link/index.ts');
const sendLogin = handler();

function setClient(factory: () => Record<string, unknown>) {
  setStubClient(() => ({ rpc: () => ({ data: true, error: null }), ...factory() }));
}

Deno.test('a valid public login request sends a single configured confirmation', async () => {
  const email = 'volunteer@example.invalid';
  const redirectTo = 'http://127.0.0.1:4179/?signup_role=00000000-0000-4000-8000-000000000001';
  let delivery = 0;
  setClient(() => ({
    auth: { admin: { generateLink: (options: { email: string; options: { redirectTo: string } }) => {
      equal(options.email, email);
      equal(options.options.redirectTo, redirectTo);
      return { data: { properties: { action_link: 'https://fixture.invalid/link' } }, error: null };
    } } },
  }));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (_input, init) => {
    delivery += 1;
    equal(JSON.parse(init?.body as string).to[0], email);
    return Promise.resolve(Response.json({ id: 'fixture-email' }));
  };
  try {
    const response = await sendLogin(request({ to: email, redirectTo }));
    equal(response.status, 200);
    deepStrictEqual(await response.json(), { success: true });
    equal(delivery, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('a malformed login request is rejected before using providers', async () => {
  setClient(() => { throw new Error('Auth provider must not be used'); });
  equal((await sendLogin(request({}))).status, 400);
});

Deno.test('volunteer accounts cannot use the organizer-only link preparation action', async () => {
  setClient(() => ({
    auth: {
      getUser: () => ({ data: { user: { id: 'fixture-user' } }, error: null }),
      admin: { generateLink() { throw new Error('Auth link must not be generated'); } },
    },
    from: () => ({ select: () => ({ eq: () => ({ single: () => ({ data: { role: 'volunteer' } }) }) }) }),
  }));
  const result = await sendLogin(new Request('https://fixture.invalid/function', {
    method: 'POST',
    headers: { authorization: 'Bearer synthetic-volunteer-session' },
    body: JSON.stringify({ to: 'volunteer@example.invalid', redirectTo: 'http://127.0.0.1:4179/', sendEmail: false }),
  }));
  equal(result.status, 403);
});

Deno.test('public login gives the same acknowledgement when no account exists', async () => {
  setClient(() => ({
    auth: { admin: { generateLink: () => ({
      data: null,
      error: { message: 'User not found', status: 400 },
    }) } },
  }));
  const response = await sendLogin(request({
    to: 'volunteer@example.invalid',
    redirectTo: 'http://127.0.0.1:4179/',
  }));
  equal(response.status, 200);
  deepStrictEqual(await response.json(), { success: true });
});

Deno.test('provider failure is actionable without exposing the upstream response', async () => {
  setClient(() => ({
    auth: { admin: { generateLink: () => ({
      data: { properties: { action_link: 'https://fixture.invalid/link' } },
      error: null,
    }) } },
  }));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(Response.json({ detail: 'internal provider fixture' }, { status: 503 }));
  try {
    const response = await sendLogin(request({
      to: 'volunteer@example.invalid',
      redirectTo: 'http://127.0.0.1:4179/',
    }));
    equal(response.status, 503);
    deepStrictEqual(await response.json(), { error: 'Failed to send sign-in email. Please try again.' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await import('../../supabase/functions/send-welcome-with-magic-link/index.ts');
const sendWelcome = handler();

Deno.test('welcome email reports a delivery failure without returning provider details', async () => {
  setClient(() => ({
    auth: { getUser: () => ({ data: { user: { id: 'fixture-volunteer', email: 'volunteer@example.invalid' } }, error: null }), admin: { generateLink: () => ({
      data: { properties: { action_link: 'https://fixture.invalid/link' } },
      error: null,
    }) } },
  }));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(Response.json({ detail: 'internal provider fixture' }, { status: 503 }));
  try {
    const response = await sendWelcome(new Request('https://fixture.invalid/welcome', {
      method: 'POST',
      headers: { Authorization: 'Bearer synthetic-volunteer-session' },
      body: JSON.stringify({ to: 'volunteer@example.invalid', redirectTo: 'http://127.0.0.1:4179/' }),
    }));
    equal(response.status, 503);
    deepStrictEqual(await response.json(), { error: 'Failed to send welcome email' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});


Deno.test('login rejects an unconfigured redirect before contacting Auth', async () => {
  setClient(() => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
          }),
        }),
      }),
    }),
    auth: { admin: { generateLink() { throw new Error('Auth link must not be generated'); } } },
  }));
  const response = await sendLogin(request({
    to: 'volunteer@example.invalid',
    redirectTo: 'https://other.example.invalid/',
  }));
  equal(response.status, 400);
});

Deno.test('a live connected event domain is accepted as the sign-in return address', async () => {
  const host = 'volunteer.club.example';
  const rows = [
    { domain: host, status: 'live', domain_status: 'connected' },
    { domain: 'pending.club.example', status: 'live', domain_status: 'pending' },
    { domain: 'draft.club.example', status: 'draft', domain_status: 'connected' },
  ];
  const links: string[] = [];
  let claimed = false;
  let allowMail = true;
  let hosted = true;
  let verified = true;
  let vercelCalls = 0;
  Deno.env.set('VERCEL_TOKEN', 'synthetic-vercel');
  Deno.env.set('VERCEL_PROJECT_ID', 'prj_fixture');
  setClient(() => ({
    rpc: () => {
      claimed = true;
      return { data: allowMail, error: null };
    },
    from: (table: string) => {
      if (table !== 'events') throw new Error(`unexpected table ${table}`);
      const filters: Record<string, string> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: string) => {
          filters[column] = value;
          return query;
        },
        maybeSingle: () => {
          const match = rows.find((row) =>
            row.domain === filters.domain
            && row.status === filters.status
            && row.domain_status === filters.domain_status
          );
          return { data: match ? { domain: match.domain } : null, error: null };
        },
      };
      return query;
    },
    auth: { admin: { generateLink: (options: { options: { redirectTo: string } }) => {
      links.push(options.options.redirectTo);
      return { data: { properties: { action_link: 'https://fixture.invalid/link' } }, error: null };
    } } },
  }));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input) => {
    const url = String(input);
    if (url.startsWith('https://api.vercel.com/v9/projects/')) {
      vercelCalls += 1;
      return Promise.resolve(Response.json({ verified }));
    }
    if (url.startsWith('https://api.vercel.com/v6/domains/')) {
      vercelCalls += 1;
      return Promise.resolve(Response.json({ misconfigured: !hosted }));
    }
    return Promise.resolve(Response.json({ id: 'fixture-email' }));
  };
  try {
    const role = '00000000-0000-4000-8000-000000000001';
    const accepted = await sendLogin(request({
      to: 'volunteer@example.invalid',
      redirectTo: `https://${host}/?signup_role=${role}`,
    }));
    equal(accepted.status, 200);
    deepStrictEqual(links, [`https://${host}/?signup_role=${role}`]);
    equal(claimed, true);

    claimed = false;
    for (const redirectTo of [
      `http://${host}/`,
      `https://${host}/shift`,
      `https://${host}/#/my-signups`,
      `https://${host}:444/`,
      `https://${host}/?post_login=waiver`,
    ]) {
      const response = await sendLogin(request({ to: 'volunteer@example.invalid', redirectTo }));
      equal(response.status, 400, redirectTo);
    }
    deepStrictEqual(links, [`https://${host}/?signup_role=${role}`]);
    equal(claimed, false);

    for (const redirectTo of [
      'https://pending.club.example/',
      'https://draft.club.example/',
      'https://unknown.club.example/',
    ]) {
      const response = await sendLogin(request({ to: 'volunteer@example.invalid', redirectTo }));
      equal(response.status, 400, redirectTo);
    }
    deepStrictEqual(links, [`https://${host}/?signup_role=${role}`]);
    equal(claimed, true);

    hosted = false;
    const moved = await sendLogin(request({
      to: 'volunteer@example.invalid',
      redirectTo: `https://${host}/`,
    }));
    equal(moved.status, 400);
    deepStrictEqual(links, [`https://${host}/?signup_role=${role}`]);

    hosted = true;
    verified = false;
    const unverified = await sendLogin(request({
      to: 'volunteer@example.invalid',
      redirectTo: `https://${host}/`,
    }));
    equal(unverified.status, 400);
    deepStrictEqual(links, [`https://${host}/?signup_role=${role}`]);

    verified = true;
    Deno.env.delete('VERCEL_TOKEN');
    const unchecked = await sendLogin(request({
      to: 'volunteer@example.invalid',
      redirectTo: `https://${host}/`,
    }));
    equal(unchecked.status, 400);
    Deno.env.set('VERCEL_TOKEN', 'synthetic-vercel');
    Deno.env.delete('VERCEL_PROJECT_ID');
    const unconfigured = await sendLogin(request({
      to: 'volunteer@example.invalid',
      redirectTo: `https://${host}/`,
    }));
    equal(unconfigured.status, 400);
    deepStrictEqual(links, [`https://${host}/?signup_role=${role}`]);

    allowMail = false;
    const callsBeforeLimit = vercelCalls;
    const limited = await sendLogin(request({
      to: 'volunteer@example.invalid',
      redirectTo: `https://${host}/`,
    }));
    equal(limited.status, 200);
    deepStrictEqual(await limited.json(), { success: true });
    equal(vercelCalls, callsBeforeLimit);
    deepStrictEqual(links, [`https://${host}/?signup_role=${role}`]);
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.set('VERCEL_TOKEN', 'synthetic-vercel');
    Deno.env.set('VERCEL_PROJECT_ID', 'prj_fixture');
  }
});

Deno.test('public login rejects malformed or mixed signup redirects before contacting Auth', async () => {
  setClient(() => { throw new Error('Auth provider must not be used'); });
  for (const search of [
    '?signup_role=invalid',
    '?signup_role=00000000-0000-4000-8000-000000000001&post_login=waiver',
  ]) {
    const response = await sendLogin(request({
      to: 'volunteer@example.invalid',
      redirectTo: `http://127.0.0.1:4179/${search}`,
    }));
    equal(response.status, 400);
  }
});

Deno.test('welcome email can return to a live connected event domain', async () => {
  const host = 'volunteer.club.example';
  let redirect = '';
  let generated = 0;
  let vercelCalls = 0;
  let hosted = true;
  Deno.env.set('VERCEL_TOKEN', 'synthetic-vercel');
  Deno.env.set('VERCEL_PROJECT_ID', 'prj_fixture');
  setClient(() => ({
    from: (table: string) => {
      const filters: Record<string, string> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: string) => {
          filters[column] = value;
          return query;
        },
        maybeSingle: () => ({
          data: table === 'events'
            && filters.domain === host
            && filters.status === 'live'
            && filters.domain_status === 'connected'
            ? { domain: host }
            : null,
          error: null,
        }),
      };
      return query;
    },
    auth: {
      getUser: () => ({ data: { user: { id: 'fixture-volunteer', email: 'volunteer@example.invalid' } }, error: null }),
      admin: { generateLink: (options: { options: { redirectTo: string } }) => {
        generated += 1;
        redirect = options.options.redirectTo;
        return { data: { properties: { action_link: 'https://fixture.invalid/link' } }, error: null };
      } },
    },
  }));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input) => {
    const url = String(input);
    if (url.startsWith('https://api.vercel.com/v9/projects/')) {
      vercelCalls += 1;
      return Promise.resolve(Response.json({ verified: true }));
    }
    if (url.startsWith('https://api.vercel.com/v6/domains/')) {
      vercelCalls += 1;
      return Promise.resolve(Response.json({ misconfigured: !hosted }));
    }
    return Promise.resolve(Response.json({ id: 'fixture-email' }));
  };
  const welcome = (redirectTo: string) => new Request('https://fixture.invalid/welcome', {
    method: 'POST',
    headers: { Authorization: 'Bearer synthetic-volunteer-session' },
    body: JSON.stringify({ to: 'volunteer@example.invalid', redirectTo }),
  });
  try {
    const response = await sendWelcome(welcome(`https://${host}/`));
    equal(response.status, 200);
    equal(redirect, `https://${host}/`);
    equal(generated, 1);
    for (const redirectTo of [
      `https://${host}/?post_login=waiver`,
      'https://pending.club.example/',
      `http://${host}/`,
    ]) {
      equal((await sendWelcome(welcome(redirectTo))).status, 400, redirectTo);
    }
    equal(redirect, `https://${host}/`);
    equal(generated, 1);
    hosted = false;
    equal((await sendWelcome(welcome(`https://${host}/`))).status, 400);
    equal(generated, 1);
    const callsBeforeUnsigned = vercelCalls;
    const unsigned = await sendWelcome(new Request('https://fixture.invalid/welcome', {
      method: 'POST',
      body: JSON.stringify({ to: 'volunteer@example.invalid', redirectTo: `https://${host}/` }),
    }));
    equal(unsigned.status, 401);
    equal(generated, 1);
    equal(vercelCalls, callsBeforeUnsigned);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('welcome invitations require an authenticated sender', async () => {
  setClient(() => ({}));
  const response = await sendWelcome(request({
    to: 'volunteer@example.invalid',
    redirectTo: 'http://127.0.0.1:4179/',
  }));
  equal(response.status, 401);
});


Deno.test('public login returns a uniform acknowledgment when the mail limit is reached', async () => {
  setClient(() => ({
    rpc: () => ({ data: false, error: null }),
    auth: { admin: { generateLink() { throw new Error('No sign-in link should be generated'); } } },
  }));
  const response = await sendLogin(request({
    to: 'volunteer@example.invalid', redirectTo: 'http://127.0.0.1:4179/',
  }));
  equal(response.status, 200);
  deepStrictEqual(await response.json(), { success: true });
});
