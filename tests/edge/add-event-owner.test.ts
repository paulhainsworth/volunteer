import { deepEqual, equal } from 'node:assert/strict';
import { handler, setClient } from './stubs.ts';

Deno.env.set('SUPABASE_URL', 'https://fixture.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-key');
await import('../../supabase/functions/add-event-owner/index.ts');
const addOwner = handler();

const eventId = '00000000-0000-4000-8000-0000000000e1';
const body = { eventId, first_name: 'Olive', last_name: 'Owner', email: ' Owner@Example.invalid ' };

type Fixture = { callerRole?: string; event?: object | null; existing?: object | null; added?: object[] };

function stubDatabase({ callerRole = 'admin', event = { id: eventId }, existing = null, added = [{ profile_id: 'x' }] }: Fixture) {
  const writes: { lookups: string[]; upserts: object[] } = { lookups: [], upserts: [] };
  setClient(() => ({
    from(table: string) {
      return {
        select: () => ({
          eq(column: string, value: string) {
            if (table === 'profiles' && column === 'email') writes.lookups.push(value);
            const row = table === 'events' ? event
              : column === 'email' ? existing
              : column === 'id' && value === 'fixture-admin' ? { role: callerRole }
              : { id: value };
            return { single: () => ({ data: row }), maybeSingle: () => ({ data: row }) };
          },
        }),
        upsert(row: object, options: object) {
          equal(table, 'event_owners');
          deepEqual(options, { onConflict: 'event_id,profile_id', ignoreDuplicates: true });
          writes.upserts.push(row);
          return { select: () => ({ data: added, error: null }) };
        },
      };
    },
  }));
  return writes;
}

async function call(payload: object, created: object[] = []) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    if (url === 'https://fixture.invalid/auth/v1/user') return Promise.resolve(Response.json({ id: 'fixture-admin' }));
    equal(url, 'https://fixture.invalid/auth/v1/admin/users');
    created.push(JSON.parse(String(init?.body)));
    return Promise.resolve(Response.json({ id: 'fixture-new-owner' }));
  };
  try {
    const response = await addOwner(new Request('https://fixture.invalid/add-event-owner', {
      method: 'POST',
      headers: { Authorization: 'Bearer synthetic-session' },
      body: JSON.stringify(payload),
    }));
    return { status: response.status, json: await response.json() };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

Deno.test('only administrators can add an event owner', async () => {
  const writes = stubDatabase({ callerRole: 'volunteer' });
  const { status } = await call(body);
  equal(status, 403);
  deepEqual(writes.upserts, []);
});

Deno.test('a missing name, bad email or bad event id is refused before any write', async () => {
  for (const payload of [{ ...body, first_name: ' ' }, { ...body, email: 'not-an-email' }, { ...body, eventId: 'x' }]) {
    const writes = stubDatabase({});
    const { status } = await call(payload);
    equal(status, 400);
    deepEqual(writes.upserts, []);
  }
});

Deno.test('an unknown event is not found', async () => {
  const writes = stubDatabase({ event: null });
  const { status } = await call(body);
  equal(status, 404);
  deepEqual(writes.upserts, []);
});

Deno.test('an existing account becomes an owner without a new account', async () => {
  const writes = stubDatabase({ existing: { id: 'fixture-existing' } });
  const created: object[] = [];
  const { status, json } = await call(body, created);
  equal(status, 200);
  deepEqual(writes.lookups, ['owner@example.invalid']);
  deepEqual(created, []);
  deepEqual(writes.upserts, [{ event_id: eventId, profile_id: 'fixture-existing' }]);
  deepEqual(json, { success: true, userId: 'fixture-existing', created: false, alreadyOwner: false });
});

Deno.test('a new email gets a confirmed account and becomes an owner', async () => {
  const writes = stubDatabase({});
  const created: Record<string, unknown>[] = [];
  const { status, json } = await call(body, created);
  equal(status, 200);
  equal(created.length, 1);
  equal(created[0].email, 'owner@example.invalid');
  equal(created[0].email_confirm, true);
  deepEqual(created[0].user_metadata, { first_name: 'Olive', last_name: 'Owner' });
  deepEqual(writes.upserts, [{ event_id: eventId, profile_id: 'fixture-new-owner' }]);
  deepEqual(json, { success: true, userId: 'fixture-new-owner', created: true, alreadyOwner: false });
});

Deno.test('adding the same owner twice reports it instead of failing', async () => {
  stubDatabase({ existing: { id: 'fixture-existing' }, added: [] });
  const { status, json } = await call(body);
  equal(status, 200);
  equal(json.alreadyOwner, true);
});
