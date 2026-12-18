import { deepEqual, equal, match } from 'node:assert/strict';
import { handler, setClient } from './stubs.ts';

Deno.env.set('SUPABASE_URL', 'https://fixture.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-key');
Deno.env.set('RESEND_API_KEY', 'synthetic-mail-key');
Deno.env.set('ALERT_EMAIL', 'ops-one@example.invalid, ops-two@example.invalid');
const { buildAlertEmail } = await import('../../supabase/functions/send-delivery-alerts/index.ts');
const check = handler();

const missedSummary = { alert_key: 'daily-summary', summary: 'The daily admin summary for December 7 has not been sent.' };

function invoke(body: object = {}, token = 'synthetic-service-key') {
  return check(new Request('https://fixture.invalid/send-delivery-alerts', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }));
}

function client(problems: object[]) {
  const calls: Array<{ name: string; args?: Record<string, unknown> }> = [];
  setClient(() => ({
    rpc: (name: string, args?: Record<string, unknown>) => {
      calls.push({ name, args });
      return Promise.resolve({ data: name === 'release_delivery_alerts' ? null : problems, error: null });
    },
  }));
  return calls;
}

async function withProvider(status: number, run: (sent: Array<Record<string, unknown>>) => Promise<void>) {
  const original = globalThis.fetch;
  const sent: Array<Record<string, unknown>> = [];
  globalThis.fetch = (_url, init) => {
    sent.push(JSON.parse(String(init?.body)));
    return Promise.resolve(new Response('{}', { status }));
  };
  try { await run(sent); } finally { globalThis.fetch = original; }
}

Deno.test('delivery alerts refuse a caller without the service credential', async () => {
  const calls = client([missedSummary]);
  const response = await invoke({}, 'wrong-key');
  equal(response.status, 401);
  equal(calls.length, 0);
});

Deno.test('new problems are claimed and emailed once to every alert recipient', async () => {
  const calls = client([missedSummary]);
  await withProvider(200, async (sent) => {
    const response = await invoke();
    equal(response.status, 200);
    deepEqual(await response.json(), { sent: 1, test: false });
    deepEqual(calls.map((call) => call.name), ['claim_delivery_alerts']);
    equal(sent.length, 1);
    deepEqual(sent[0].to, ['ops-one@example.invalid', 'ops-two@example.invalid']);
    equal(sent[0].subject, 'Volunteer hub alert: 1 delivery problem');
    match(String(sent[0].html), /December 7 has not been sent/);
  });
});

Deno.test('a run with nothing new sends no email', async () => {
  client([]);
  await withProvider(200, async (sent) => {
    deepEqual(await (await invoke()).json(), { sent: 0 });
    equal(sent.length, 0);
  });
});

Deno.test('a rejected alert email releases its claims so the next run retries', async () => {
  const calls = client([missedSummary]);
  await withProvider(500, async () => {
    const response = await invoke();
    equal(response.status, 502);
    deepEqual(calls.map((call) => call.name), ['claim_delivery_alerts', 'release_delivery_alerts']);
    deepEqual(calls[1].args, { p_keys: ['daily-summary'] });
  });
});

Deno.test('a test run reports open problems without claiming them', async () => {
  const calls = client([]);
  await withProvider(200, async (sent) => {
    const response = await invoke({ test: true });
    deepEqual(await response.json(), { sent: 0, test: true });
    deepEqual(calls.map((call) => call.name), ['delivery_health_problems']);
    equal(sent[0].subject, 'Volunteer hub alert test');
    match(String(sent[0].html), /No delivery problems are open right now/);
  });
});

Deno.test('alert text is escaped', () => {
  const { html } = buildAlertEmail([{ alert_key: 'x', summary: '<b>2</b> & more' }]);
  match(html, /&lt;b&gt;2&lt;\/b&gt; &amp; more/);
});
