import { deepEqual, equal, match } from 'node:assert/strict';
import { handler, setClient } from './stubs.ts';

Deno.env.set('SUPABASE_URL', 'https://fixture.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-key');
Deno.env.set('RESEND_API_KEY', 'synthetic-mail-key');
await import('../../supabase/functions/send-shift-reminders/index.ts');
const remind = handler();

const notice = {
  signupId: '00000000-0000-4000-8000-0000000000a1',
  daysBefore: 1,
  recipients: ['reminder@example.invalid'],
  volunteerName: 'Rita Reminder',
  firstName: 'Rita',
  guardianName: null,
  roleId: '00000000-0000-4000-8000-000000000094',
  roleName: 'Course <Marshal>',
  roleDate: '2099-04-18',
  roleMonth: null,
  roleStart: '08:00:00',
  roleEnd: '10:00:00',
  roleLocation: 'Start line',
  leaderName: 'Lee Leader',
  leaderEmail: 'leader@example.invalid',
  leaderPhone: '5550199',
};

function invoke(body: object, token = 'synthetic-service-key') {
  return remind(new Request('https://fixture.invalid/send-shift-reminders', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }));
}

// Each claim call returns the next batch; later calls return nothing.
function client({ enabled = true, batches = [[notice]], settingsError = null as null | { code: string } } = {}) {
  const rpcCalls: Array<{ name: string; fields: Record<string, unknown> }> = [];
  const pending = [...batches];
  setClient(() => ({
    from(table: string) {
      equal(table, 'email_digest_settings');
      return { select: () => ({ eq: () => ({
        maybeSingle: () => ({ data: settingsError ? null : { shift_reminders_enabled: enabled }, error: settingsError }),
      }) }) };
    },
    rpc(name: string, fields: Record<string, unknown>) {
      rpcCalls.push({ name, fields });
      return { data: name === 'claim_shift_reminders' ? pending.shift() ?? [] : null, error: null };
    },
  }));
  return rpcCalls;
}

// Collects outgoing mail and restores fetch afterwards.
async function withMail(status: number, run: (sent: Array<{ to: string[]; subject: string; html: string }>) => Promise<void>) {
  const sent: Array<{ to: string[]; subject: string; html: string }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (_url, init) => {
    sent.push(JSON.parse(String(init?.body)));
    return Promise.resolve(status === 200 ? Response.json({ id: 'fixture-mail' }) : new Response('rejected', { status }));
  };
  try {
    await run(sent);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// Replace the clock so the Pacific send-hour gate is deterministic.
async function at(iso: string, run: () => Promise<void>) {
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
      super(...((args.length ? args : [iso]) as []));
    }
  } as DateConstructor;
  try {
    await run();
  } finally {
    globalThis.Date = RealDate;
  }
}

Deno.test('shift reminders refuse callers without the service role', async () => {
  client();
  const response = await invoke({ force: true }, 'volunteer-session-token');
  equal(response.status, 401);
});

Deno.test('shift reminders skip when an admin turned them off', async () => {
  const rpcCalls = client({ enabled: false });
  const body = await (await invoke({ force: true })).json();
  equal(body.skipped, true);
  match(body.reason, /turned off/);
  equal(rpcCalls.length, 0);
});

Deno.test('shift reminders stop when the setting cannot be read', async () => {
  const rpcCalls = client({ settingsError: { code: 'PGRST000' } });
  const response = await invoke({ force: true });
  equal(response.status, 500);
  equal(rpcCalls.length, 0);
});

Deno.test('shift reminders wait until 9am Pacific and claim by the Pacific date', async () => {
  // 15:30 UTC is 7:30am PST.
  await at('2026-12-01T15:30:00.000Z', async () => {
    const rpcCalls = client();
    const body = await (await invoke({})).json();
    equal(body.skipped, true);
    equal(rpcCalls.length, 0);
  });
  // 18:00 UTC is 10am PST, so a later run still sends.
  await at('2026-12-01T18:00:00.000Z', async () => {
    const rpcCalls = client();
    await withMail(200, async () => {
      const body = await (await invoke({})).json();
      equal(body.sent, 1);
    });
    deepEqual(rpcCalls[0], { name: 'claim_shift_reminders', fields: { p_today: '2026-12-01', p_limit: 25 } });
  });
});

Deno.test('shift reminders send one escaped email per claimed notice', async () => {
  client();
  await withMail(200, async (sent) => {
    const response = await invoke({ force: true });
    equal(response.status, 200);
    const body = await response.json();
    equal(body.sent, 1);
    equal(body.retrying, 0);
    equal(body.rejected, 0);
    equal(sent.length, 1);
    deepEqual(sent[0].to, ['reminder@example.invalid']);
    equal(sent[0].subject, 'Tomorrow: Course <Marshal> – Berkeley Omnium');
    match(sent[0].html, /Course &lt;Marshal&gt;/);
    match(sent[0].html, /Lee Leader \(leader@example\.invalid · 5550199\)/);
    match(sent[0].html, /#\/my-signups/);
    match(sent[0].html, /<a href="https:\/\/volunteer\.berkeleyomnium\.com\/#\/signup\/00000000-0000-4000-8000-000000000094">shift description<\/a>/);
    match(sent[0].html, /You're already signed up/);
  });
});

Deno.test('shift reminders keep claiming full batches until the queue is empty', async () => {
  const fullBatch = Array.from({ length: 25 }, (_, index) => ({ ...notice, signupId: `signup-${index}` }));
  const rpcCalls = client({ batches: [fullBatch, [notice]] });
  await withMail(200, async (sent) => {
    const body = await (await invoke({ force: true })).json();
    equal(body.sent, 26);
    equal(sent.length, 26);
  });
  equal(rpcCalls.filter(({ name }) => name === 'claim_shift_reminders').length, 2);
});

Deno.test('a provider outage releases the claim after the run for a later retry', async () => {
  const rpcCalls = client();
  await withMail(503, async () => {
    const response = await invoke({ force: true });
    equal(response.status, 502);
    equal((await response.json()).retrying, 1);
  });
  deepEqual(rpcCalls.at(-1), {
    name: 'release_shift_reminder',
    fields: { p_signup: notice.signupId, p_days_before: 1, p_event_date: '2099-04-18' },
  });
});

Deno.test('a rejected address keeps its claim so it is not retried all day', async () => {
  const rpcCalls = client();
  await withMail(422, async () => {
    const response = await invoke({ force: true });
    equal(response.status, 502);
    equal((await response.json()).rejected, 1);
  });
  equal(rpcCalls.some(({ name }) => name === 'release_shift_reminder'), false);
});
