import { deepEqual, equal } from 'node:assert/strict';
import { hasSchedulerCredential } from '../../supabase/functions/_shared/scheduled-mail-auth.ts';
import { handler, setClient } from './stubs.ts';

Deno.env.set('SUPABASE_URL', 'https://fixture.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-scheduler-key');
Deno.env.set('RESEND_API_KEY', 'synthetic-provider-key');

await import('../../supabase/functions/send-nica-coach-digest/index.ts');
const sendDigest = handler();
await import('../../supabase/functions/send-daily-admin-summary/index.ts');
const sendSummary = handler();
await import('../../supabase/functions/send-shift-reminders/index.ts');
const sendReminders = handler();

Deno.test('scheduled mail denies nonmatching credentials before any external work', async () => {
  const originalFetch = globalThis.fetch;
  let databaseCalls = 0;
  let providerCalls = 0;
  setClient(() => {
    databaseCalls += 1;
    throw new Error('Unexpected database call');
  });
  globalThis.fetch = () => {
    providerCalls += 1;
    return Promise.reject(new Error('Unexpected provider call'));
  };

  try {
    for (const send of [sendDigest, sendSummary, sendReminders]) {
      for (const authorization of [undefined, 'Bearer wrong-scheduler-key', 'synthetic-scheduler-key']) {
        const response = await send(new Request('https://fixture.invalid/scheduled-mail', {
          method: 'POST',
          headers: authorization === undefined ? {} : { authorization },
          body: '{}',
        }));
        equal(response.status, 401);
        deepEqual(await response.json(), { error: 'Unauthorized' });
      }
    }
    equal(databaseCalls, 0);
    equal(providerCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('scheduled mail authorization fails closed when the configured key is absent', () => {
  const headers = new Headers({ authorization: 'Bearer synthetic-scheduler-key' });
  equal(hasSchedulerCredential(headers, undefined), false);
  equal(hasSchedulerCredential(headers, ''), false);
  equal(hasSchedulerCredential(headers, 'synthetic-scheduler-key'), true);
});
