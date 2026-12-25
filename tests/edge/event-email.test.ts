import { deepEqual, equal, ok } from 'node:assert/strict';
import { handler, setClient } from './stubs.ts';
import { buildEventMail, messageHtml } from '../../supabase/functions/send-event-email/message.ts';
import { eventBrand } from '../../supabase/functions/_shared/mail-brand.ts';

await import('../../supabase/functions/send-event-email/index.ts');
const send = handler();

const eventId = '00000000-0000-4000-8000-000000000a81';
const draftId = '00000000-0000-4000-8000-00000000b001';

function compose(fields: Record<string, unknown> = {}, authorization = 'Bearer synthetic-owner-session') {
  return new Request('https://fixture.invalid/send-event-email', {
    method: 'POST',
    headers: authorization ? { authorization } : {},
    body: JSON.stringify({ eventId, roleId: null, draftId, subject: 'Course walk', message: 'Hi all', ...fields }),
  });
}

type Claim = { data?: unknown; error?: unknown };

function asSender(claim: Claim, calls: { rpc: unknown[]; marked: unknown[] } = { rpc: [], marked: [] }) {
  setClient(() => ({
    auth: { getUser: () => ({ data: { user: { id: 'fixture-owner' } } }) },
    rpc: (fn: string, args: Record<string, unknown>) => {
      if (fn === 'event_reply_to') return Promise.resolve({ data: 'owner@example.invalid', error: null });
      calls.rpc.push([fn, args]);
      return Promise.resolve({ data: claim.data ?? null, error: claim.error ?? null });
    },
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { name: 'Club Crit 2027', domain: null, domain_status: null }, error: null }) }) }),
      update: (row: unknown) => ({ eq: (_column: string, id: string) => { calls.marked.push([table, row, id]); return Promise.resolve({ error: null }); } }),
    }),
  }));
  return calls;
}

async function withFetch(stub: typeof fetch, run: () => Promise<void>) {
  const before = globalThis.fetch;
  globalThis.fetch = stub;
  try { await run(); } finally { globalThis.fetch = before; }
}

const noMail = (() => { throw new Error('Unexpected mail'); }) as typeof fetch;

Deno.test('event mail requires a session', async () => {
  equal((await send(compose({}, ''))).status, 401);
});

Deno.test('event mail refuses a bad draft before claiming anything', async () => {
  const calls = asSender({ data: null });
  for (const fields of [{ subject: ' ' }, { message: '' }, { subject: 'x'.repeat(201) }, { message: 'x'.repeat(10001) },
    { draftId: 'nope' }, { roleId: 'nope' }, { eventId: 7 }]) {
    equal((await send(compose(fields))).status, 400);
  }
  equal(calls.rpc.length, 0);
});

Deno.test('the database decides who may send and maps its refusals', async () => {
  await withFetch(noMail, async () => {
    asSender({ error: { code: '42501' } });
    equal((await send(compose())).status, 403);
    asSender({ error: { code: 'P0001', hint: 'daily_limit' } });
    const limited = await send(compose());
    equal(limited.status, 429);
    equal((await limited.json()).code, 'daily_limit');
    asSender({ error: { code: '22023', hint: 'no_recipients' } });
    equal((await send(compose())).status, 400);
    asSender({ error: { code: '22023' } });
    equal((await send(compose())).status, 400);
  });
});

Deno.test('owners send in blind-copied batches of 49 from the event, with retry keys, then mark it delivered', async () => {
  const recipients = Array.from({ length: 50 }, (_, i) => `vol${i}@example.invalid`);
  const calls = asSender({ data: { id: 'send-1', repeat: false, recipients: [...recipients, 'VOL0@example.invalid '] } });
  const sent: { body: Record<string, unknown>; key: string | null }[] = [];
  await withFetch((_url, init) => {
    sent.push({ body: JSON.parse(init?.body as string), key: new Headers(init?.headers).get('idempotency-key') });
    return Promise.resolve(Response.json({ id: 'fixture-message' }));
  }, async () => {
    const response = await send(compose({ roleId: '00000000-0000-4000-8000-000000000a91', subject: ' Course walk ' }));
    equal(response.status, 200);
    equal((await response.json()).recipients, 50);
  });
  deepEqual(calls.rpc, [['claim_event_mail', {
    p_sender: 'fixture-owner', p_event: eventId, p_role: '00000000-0000-4000-8000-000000000a91', p_draft: draftId, p_subject: 'Course walk',
  }]]);
  equal(sent.length, 2);
  deepEqual(sent.map((s) => (s.body.bcc as string[]).length), [49, 1]);
  deepEqual(sent.map((s) => s.key), [`event-mail/${draftId}/0`, `event-mail/${draftId}/1`]);
  for (const { body } of sent) {
    deepEqual(body.to, ['notifications@berkeleyomnium.com']);
    equal(body.from, '"Club Crit 2027 Volunteers" <notifications@berkeleyomnium.com>');
    equal(body.reply_to, 'owner@example.invalid');
    equal(body.cc, undefined);
  }
  equal(calls.marked.length, 1);
  equal((calls.marked[0] as unknown[])[2], 'send-1');
});

Deno.test('a send that reached no one is reported and marked failed, so it doesn’t count', async () => {
  const calls = asSender({ data: { id: 'send-2', repeat: false, recipients: ['vol@example.invalid'] } });
  await withFetch(() => Promise.resolve(new Response('', { status: 500 })), async () => {
    equal((await send(compose())).status, 502);
  });
  equal(calls.marked.length, 1);
  const [table, row, id] = calls.marked[0] as [string, Record<string, unknown>, string];
  equal(table, 'event_mail_sends');
  equal(id, 'send-2');
  deepEqual(Object.keys(row), ['failed_at']);
  ok(typeof row.failed_at === 'string');

  const unreachable = asSender({ data: { id: 'send-4', repeat: false, recipients: ['vol@example.invalid'] } });
  await withFetch(() => Promise.reject(new Error('offline')), async () => {
    equal((await send(compose())).status, 502);
  });
  ok(typeof (unreachable.marked[0] as [string, Record<string, unknown>])[1].failed_at === 'string');
});

Deno.test('a send that fails after reaching someone still counts and stays undelivered', async () => {
  const recipients = Array.from({ length: 50 }, (_, i) => `vol${i}@example.invalid`);
  const calls = asSender({ data: { id: 'send-5', repeat: true, delivered: false, recipients } });
  let batches = 0;
  await withFetch(() => Promise.resolve(batches++ === 0 ? Response.json({ id: 'ok' }) : new Response('', { status: 500 })), async () => {
    equal((await send(compose())).status, 502);
  });
  deepEqual(calls.marked, [['event_mail_sends', { failed_at: null }, 'send-5']]);
});

Deno.test('a delivered draft is not sent again', async () => {
  asSender({ data: { id: 'send-3', repeat: true, delivered: true, recipients: ['vol@example.invalid'] } });
  await withFetch(noMail, async () => {
    const response = await send(compose());
    equal(response.status, 200);
    equal((await response.json()).repeat, true);
  });
});

Deno.test('owner text is escaped and laid out as paragraphs', () => {
  equal(messageHtml('Hi <b>all</b>\nline two\n\n& thanks'), '<p>Hi &lt;b&gt;all&lt;/b&gt;<br>line two</p>\n<p>&amp; thanks</p>');
  const mail = buildEventMail(eventBrand('Club <Crit>', null), 'Line\r\nbreak', 'Hello');
  equal(mail.subject, 'Line break');
  ok(mail.html.includes('volunteer at Club &lt;Crit&gt;'));
  ok(!mail.html.includes('<Crit>'));
});
