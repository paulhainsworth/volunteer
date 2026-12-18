import { deepEqual, equal, match } from 'node:assert/strict';
import { handler, setClient } from './stubs.ts';

Deno.env.set('SUPABASE_URL', 'https://fixture.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-key');
Deno.env.set('RESEND_API_KEY', 'synthetic-mail-key');
await import('../../supabase/functions/send-nica-coach-digest/index.ts');
const sendDigest = handler();

const coach = {
  id: 'fixture-coach',
  email: 'coach@example.invalid',
  first_name: 'Fixture',
  last_name: 'Coach',
  team_club_affiliation_id: 'fixture-team',
  email_end_date: '2026-12-07',
};

function invoke(force = false) {
  return sendDigest(new Request('https://fixture.invalid/nica', {
    method: 'POST',
    headers: { authorization: 'Bearer synthetic-service-key' },
    body: JSON.stringify({ force }),
  })).then((response) => response.json());
}

Deno.test('scheduled NICA digests share a retry key and preserve manual resends', async () => {
  const originalFetch = globalThis.fetch;
  const originalDate = globalThis.Date;
  let recorded = false;
  let lookupFailed = false;
  let providerAvailable = false;
  const requests: { key: string | null; body: string }[] = [];
  const accepted = new Map<string, string>();
  let deliveries = 0;

  globalThis.Date = class extends originalDate {
    constructor(value?: string | number) {
      super(value ?? '2026-12-06T16:15:00Z');
    }
  } as DateConstructor;
  globalThis.fetch = (_url, options) => {
    const key = new Headers(options?.headers).get('Idempotency-Key');
    const body = String(options?.body);
    requests.push({ key, body });
    if (!providerAvailable) {
      return Promise.resolve(new Response('provider details for coach@example.invalid', { status: 503 }));
    }
    if (key && accepted.has(key)) {
      return Promise.resolve(new Response(null, { status: accepted.get(key) === body ? 200 : 409 }));
    }
    if (key) accepted.set(key, body);
    deliveries += 1;
    return Promise.resolve(new Response(null, { status: 200 }));
  };
  setClient(() => ({
    from(table: string) {
      switch (table) {
        case 'email_digest_settings':
          return { select: () => ({ eq: () => ({ maybeSingle: () => ({ data: null, error: null }) }) }) };
        case 'team_club_affiliations':
          return { select: () => ({ data: [{ id: 'fixture-team', name: 'Berkeley' }], error: null }) };
        case 'nica_coaches':
          return { select: () => ({ gte: () => ({ data: [coach], error: null }) }) };
        case 'profiles':
          return { select: () => ({ in: () => ({ data: [], error: null }) }) };
        case 'nica_coach_digest_runs': {
          const row = {
            eq: () => row,
            maybeSingle: () => ({
              data: recorded ? { coach_id: coach.id } : null,
              error: lookupFailed ? new Error('private lookup details') : null,
            }),
          };
          return {
            select: () => row,
            insert: () => {
              if (recorded) return { error: { code: '23505' } };
              recorded = true;
              return { error: null };
            },
          };
        }
        default:
          throw new Error(`Unexpected table ${table}`);
      }
    },
  }));

  try {
    lookupFailed = true;
    const unavailable = await invoke();
    deepEqual(unavailable.errors, ['Could not process a coach digest.']);
    equal(requests.length, 0);
    lookupFailed = false;

    const rejected = await invoke();
    deepEqual(rejected.errors, ['Digest mail provider returned HTTP 503.']);
    equal(recorded, false);

    providerAvailable = true;
    const results = await Promise.all([invoke(), invoke()]);
    equal(results.every((result) => result.errors === undefined), true);
    equal(results.reduce((sum, result) => sum + result.sent, 0), 1);
    equal(deliveries, 1);
    equal(requests.length, 3);
    deepEqual(requests[0], requests[1]);
    deepEqual(requests[1], requests[2]);
    equal(requests[1].key, 'nica-coach-digest/fixture.invalid/2026-12-06/fixture-coach');
    match(atob(JSON.parse(requests[1].body).attachments[0].content), /^%PDF-/);

    equal((await invoke()).sent, 0);
    equal(requests.length, 3);
    equal((await invoke(true)).sent, 1);
    equal(requests[3].key, null);
    equal(deliveries, 2);

    // If an accepted send could not be recorded and the roster changed, surface the conflict.
    recorded = false;
    coach.first_name = 'Updated';
    const conflict = await invoke();
    equal(conflict.sent, 0);
    deepEqual(conflict.errors, ['Digest mail provider returned HTTP 409.']);
    equal(requests[4].key, requests[1].key);
    equal(deliveries, 2);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.Date = originalDate;
  }
});
