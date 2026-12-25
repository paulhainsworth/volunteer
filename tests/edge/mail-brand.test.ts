import { equal, match, doesNotMatch } from 'node:assert/strict';
import { handler, setClient } from './stubs.ts';
import { brandForRedirect, brandForRole, brandForWaiver, eventBrand, fromHeader, omniumBrand, senderFields } from '../../supabase/functions/_shared/mail-brand.ts';
import { buildVolunteerMail } from '../../supabase/functions/send-email/volunteer-templates.ts';

const OMNIUM = 'b0000000-0000-4000-8000-000000000001';
const CLUB = '00000000-0000-4000-8000-0000000000c7';
const host = 'volunteer.club.example';
const replyTo = 'volunteers@club.example';
// Mail functions read an event's reply address through this RPC; other RPCs answer true.
const rpc = (fn: string) => Promise.resolve(fn === 'event_reply_to' ? { data: replyTo, error: null } : { data: true, error: null });
const clubName = 'Club "Crit" <2027>';

// One table of rows; a query returns the row matching every filter it was given.
function client(rows: Record<string, Record<string, unknown>[]>) {
  return {
    from(table: string) {
      const filters: Record<string, string> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: string) => { filters[column] = value; return query; },
        maybeSingle: () => Promise.resolve({
          data: (rows[table] ?? []).find((row) => Object.entries(filters).every(([key, value]) => row[key] === value)) ?? null,
          error: null,
        }),
      };
      return query;
    },
  };
}

const rows = (domainStatus = 'connected') => ({
  website_messages: [{ id: 1, event_year: 2027 }],
  events: [{ id: CLUB, name: clubName, domain: host, status: 'live', domain_status: domainStatus }],
  volunteer_roles: [{ id: 'role-club', event_id: CLUB }, { id: 'role-omnium', event_id: OMNIUM }],
  waivers: [{ id: 'waiver-club', event_id: CLUB }],
});

const notice = {
  recipients: ['volunteer@example.invalid'], volunteerName: 'Riley', firstName: 'Riley', guardianName: null,
  roleId: 'role-club', roleName: 'Start marshal', roleDate: '2027-06-05', roleMonth: null, roleStart: '08:00:00', roleEnd: '10:00:00',
  roleLocation: null, daysBefore: 1, handoffId: 'handoff-1', fromName: 'Sam',
};

Deno.test('Berkeley Omnium keeps its sender, subject name and site; another event gets its own', () => {
  const omnium = omniumBrand('2027 Berkeley Omnium');
  equal(fromHeader(omnium), 'Volunteer Manager <notifications@berkeleyomnium.com>');
  equal(omnium.subjectName, 'Berkeley Omnium');
  equal(omnium.footer, 'Sent by 2027 Berkeley Omnium Volunteer Hub, Berkeley CA');
  const club = eventBrand('Club Crit 2027', host);
  equal(fromHeader(club), '"Club Crit 2027 Volunteers" <notifications@berkeleyomnium.com>');
  equal(club.siteOrigin, `https://${host}`);
  equal(eventBrand('Club Crit 2027', null).siteOrigin, 'https://volunteer.berkeleyomnium.com');
});

Deno.test('an event name cannot break out of the From header', () => {
  equal(fromHeader(eventBrand('Evil" <a@b.c>\r\nBcc: x@y.z', null)), '"Evil a@b.cBcc: x@y.z Volunteers" <notifications@berkeleyomnium.com>');
});

Deno.test('a shift or waiver names its own event, and an unreadable event never says Berkeley Omnium', async () => {
  const connected = client(rows());
  equal((await brandForRole(connected, 'role-club')).eventName, clubName);
  equal((await brandForRole(connected, 'role-club')).siteOrigin, `https://${host}`);
  equal((await brandForWaiver(connected, 'waiver-club')).senderName, `${clubName} Volunteers`);
  equal((await brandForRole(connected, 'role-omnium')).eventName, '2027 Berkeley Omnium');
  equal((await brandForRole(client(rows('pending')), 'role-club')).siteOrigin, 'https://volunteer.berkeleyomnium.com');
  const missing = await brandForRole(client({ volunteer_roles: [{ id: 'role-lost', event_id: CLUB }] }), 'role-lost');
  equal(missing.eventName, 'Volunteer Hub');
  equal(missing.isOmnium, false);
});

Deno.test('replies go to the event’s chosen address; Berkeley Omnium mail keeps no Reply-To', async () => {
  equal(JSON.stringify(senderFields(omniumBrand())), '{"from":"Volunteer Manager <notifications@berkeleyomnium.com>"}');
  equal((await brandForRole({ ...client(rows()), rpc }, 'role-club')).replyTo, replyTo);
  equal((await brandForRole({ ...client(rows()), rpc }, 'role-omnium')).replyTo, null);
  equal(senderFields(eventBrand('Club Crit 2027', host, replyTo)).reply_to, replyTo);
  // An event without an owner or whose address can't be read sends no Reply-To.
  const failing = { ...client(rows()), rpc: () => Promise.resolve({ data: null, error: { message: 'denied' } }) };
  equal((await brandForRole(failing, 'role-club')).replyTo, null);
  equal('reply_to' in senderFields(await brandForRole(failing, 'role-club')), false);
});

Deno.test('a sign-in link names the event whose site it returns to', async () => {
  const db = client(rows());
  equal((await brandForRedirect(db, `https://${host}/?signup_role=x`)).eventName, clubName);
  equal((await brandForRedirect(db, 'https://volunteer.berkeleyomnium.com/')).isOmnium, true);
  equal((await brandForRedirect(db, 'http://127.0.0.1:4179/')).isOmnium, true);
  equal((await brandForRedirect(db, 'https://unknown.example/')).isOmnium, true);
});

Deno.test('another event’s volunteer mail uses its name and site, escapes it, and leaves out Berkeley Omnium meeting points', () => {
  const brand = eventBrand(clubName, host);
  const meetingPoints = { BHRR: { place: 'Orinda BART', address: 'x' }, BSC: { place: 'Ohlone Park', address: 'y' } } as never;
  const confirmation = buildVolunteerMail('confirmation', notice, meetingPoints, brand);
  equal(confirmation.subject, `You're signed up: Start marshal – ${clubName}`);
  match(confirmation.html, new RegExp(`href="https://${host.replaceAll('.', '\\.')}/#/signup/role-club"`));
  doesNotMatch(confirmation.html, /Berkeley|Omnium|Meet at|Orinda|Ohlone/);
  const handoff = buildVolunteerMail('handoff_invite', notice, meetingPoints, brand);
  match(handoff.html, /can't make this Club &quot;Crit&quot; &lt;2027&gt; shift/);
  match(handoff.html, new RegExp(`https://${host.replaceAll('.', '\\.')}/#/handoff/handoff-1`));
  const reminder = buildVolunteerMail('shift_reminder', notice, meetingPoints, brand);
  equal(reminder.subject, `Tomorrow: Start marshal – ${clubName}`);
  match(reminder.html, new RegExp(`https://${host.replaceAll('.', '\\.')}/#/my-signups`));
  match(reminder.html, new RegExp(`href="https://${host.replaceAll('.', '\\.')}/#/signup/role-club"`));
});

Deno.test('a sign-in email sent for an event’s site carries that event’s name and sender', async () => {
  Deno.env.set('SUPABASE_URL', 'https://fixture.invalid');
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-key');
  Deno.env.set('RESEND_API_KEY', 'synthetic-mail-key');
  Deno.env.set('VERCEL_TOKEN', 'synthetic-vercel');
  Deno.env.set('VERCEL_PROJECT_ID', 'prj_fixture');
  await import('../../supabase/functions/send-magic-link/index.ts');
  const sendLogin = handler();
  setClient(() => ({
    ...client(rows()),
    rpc,
    auth: { admin: { generateLink: () => ({ data: { properties: { action_link: 'https://fixture.invalid/link' } }, error: null }) } },
  }));
  let mail: { from: string; reply_to?: string; subject: string; html: string } | null = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    if (url.startsWith('https://api.vercel.com/v9/projects/')) return Promise.resolve(Response.json({ verified: true }));
    if (url.startsWith('https://api.vercel.com/v6/domains/')) return Promise.resolve(Response.json({ misconfigured: false }));
    mail = JSON.parse(String(init?.body));
    return Promise.resolve(Response.json({ id: 'fixture-email' }));
  };
  try {
    const response = await sendLogin(new Request('https://fixture.invalid/fn', {
      method: 'POST', body: JSON.stringify({ to: 'volunteer@example.invalid', redirectTo: `https://${host}/` }),
    }));
    equal(response.status, 200);
    equal(mail!.from, `"Club Crit 2027 Volunteers" <notifications@berkeleyomnium.com>`);
    equal(mail!.reply_to, replyTo);
    equal(mail!.subject, `Log in to ${clubName} Volunteer Hub`);
    match(mail!.html, /Club &quot;Crit&quot; &lt;2027&gt;/);
    match(mail!.html, /Sent by Club &quot;Crit&quot; &lt;2027&gt; Volunteer Hub\s/);
    doesNotMatch(mail!.html, /Berkeley|Omnium/);
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete('VERCEL_TOKEN');
    Deno.env.delete('VERCEL_PROJECT_ID');
  }
});

Deno.test('a welcome email for an event’s site thanks volunteers for that event, without Berkeley Omnium’s story', async () => {
  Deno.env.set('VERCEL_TOKEN', 'synthetic-vercel');
  Deno.env.set('VERCEL_PROJECT_ID', 'prj_fixture');
  await import('../../supabase/functions/send-welcome-with-magic-link/index.ts');
  const sendWelcome = handler();
  setClient(() => ({
    ...client(rows()),
    rpc,
    auth: {
      getUser: () => ({ data: { user: { id: 'fixture-volunteer', email: 'volunteer@example.invalid' } }, error: null }),
      admin: { generateLink: () => ({ data: { properties: { action_link: 'https://fixture.invalid/link' } }, error: null }) },
    },
  }));
  let mail: { from: string; reply_to?: string; subject: string; html: string } | null = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    if (url.startsWith('https://api.vercel.com/v9/projects/')) return Promise.resolve(Response.json({ verified: true }));
    if (url.startsWith('https://api.vercel.com/v6/domains/')) return Promise.resolve(Response.json({ misconfigured: false }));
    if (url.endsWith('/auth/v1/user')) return Promise.resolve(Response.json({ id: 'fixture-volunteer', email: 'volunteer@example.invalid' }));
    mail = JSON.parse(String(init?.body));
    return Promise.resolve(Response.json({ id: 'fixture-email' }));
  };
  try {
    const response = await sendWelcome(new Request('https://fixture.invalid/fn', {
      method: 'POST',
      headers: { Authorization: 'Bearer synthetic-volunteer-session' },
      body: JSON.stringify({ to: 'volunteer@example.invalid', redirectTo: `https://${host}/` }),
    }));
    equal(response.status, 200);
    equal(mail!.from, `"Club Crit 2027 Volunteers" <notifications@berkeleyomnium.com>`);
    equal(mail!.reply_to, replyTo);
    equal(mail!.subject, `Welcome to ${clubName}`);
    match(mail!.html, /Thanks for signing up to help at Club &quot;Crit&quot; &lt;2027&gt;\. Your support as a volunteer is what makes the event possible/);
    doesNotMatch(mail!.html, /Berkeley|Omnium|mountain bike|berkeleyomnium\.com\//);
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete('VERCEL_TOKEN');
    Deno.env.delete('VERCEL_PROJECT_ID');
  }
});
