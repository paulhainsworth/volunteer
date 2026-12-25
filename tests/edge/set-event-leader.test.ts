import { deepEqual, equal } from 'node:assert/strict';
import { handler, setClient } from './stubs.ts';

Deno.env.set('SUPABASE_URL', 'https://fixtureref.supabase.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-key');
await import('../../supabase/functions/set-event-leader/index.ts');
const setLeader = handler();

const eventId = '00000000-0000-4000-8000-0000000000e1';
const shiftId = '00000000-0000-4000-8000-0000000000e2';
const teamId = '00000000-0000-4000-8000-0000000000e3';
const omnium = 'b0000000-0000-4000-8000-000000000001';
const existingLeader = { id: '00000000-0000-4000-8000-0000000000e4', first_name: 'Lee', last_name: 'Leader', email: 'lee@example.invalid' };
const createdId = '00000000-0000-4000-8000-0000000000e5';

type Fixture = { role?: string; owner?: boolean; rowEvent?: string | null; existing?: boolean };

function stubDatabase({ role = 'volunteer', owner = true, rowEvent = eventId, existing = true }: Fixture = {}) {
  const writes: { table: string; values: Record<string, unknown>; filters: Record<string, string> }[] = [];
  setClient(() => ({
    from(table: string) {
      const filters: Record<string, string> = {};
      let columns = '';
      const query = {
        select(selected: string) {
          columns = selected;
          return query;
        },
        eq(column: string, value: string) {
          filters[column] = value;
          return query;
        },
        maybeSingle() {
          if (table === 'profiles' && columns === 'role') return { data: { role } };
          if (table === 'event_owners') return { data: owner ? { event_id: eventId } : null };
          if (table === 'profiles' && filters.email) return { data: existing && filters.email === existingLeader.email ? { id: existingLeader.id } : null, error: null };
          if (table === 'profiles' && filters.id === existingLeader.id) return { data: columns === 'id' ? { id: existingLeader.id } : existingLeader };
          if (table === 'profiles' && filters.id === createdId) return { data: columns === 'id' ? { id: createdId } : { id: createdId, first_name: null, last_name: null, email: 'new@example.invalid' } };
          return { data: rowEvent ? { id: filters.id, event_id: rowEvent } : null, error: null };
        },
        update(values: Record<string, unknown>) {
          const updateFilters: Record<string, string> = {};
          const chain = {
            eq(column: string, value: string) {
              updateFilters[column] = value;
              if (Object.keys(updateFilters).length === 2) {
                writes.push({ table, values, filters: updateFilters });
                return { error: null };
              }
              return chain;
            },
          };
          return chain;
        },
      };
      return query;
    },
  }));
  return writes;
}

async function call(payload: object, authorization = 'Bearer synthetic-session') {
  const requests: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'fixture-caller' });
    requests.push(`${method} ${url.pathname} ${init?.body ?? ''}`);
    if (method === 'POST' && url.pathname === '/auth/v1/admin/users') return Response.json({ id: createdId });
    throw new Error(`Unexpected request ${method} ${url}`);
  };
  try {
    const response = await setLeader(new Request('https://fixture.invalid/set-event-leader', {
      method: 'POST',
      headers: authorization ? { Authorization: authorization } : {},
      body: JSON.stringify(payload),
    }));
    return { status: response.status, json: await response.json(), requests };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const shift = (email: string) => ({ eventId, kind: 'shift', id: shiftId, email });

Deno.test('choosing a leader needs a session and a manager of the event', async () => {
  stubDatabase();
  equal((await call(shift(existingLeader.email), '')).status, 401);
  const writes = stubDatabase({ owner: false });
  equal((await call(shift(existingLeader.email))).status, 403);
  deepEqual(writes, []);
});

Deno.test('bad input, Berkeley Omnium and another event’s shift are refused before any write', async () => {
  const writes = stubDatabase();
  for (const payload of [
    { ...shift('lee@example.invalid'), kind: 'role' },
    { ...shift('lee@example.invalid'), id: 'nope' },
    shift('two@example.invalid, three@example.invalid'),
    shift('not-an-email'),
  ]) equal((await call(payload)).status, 400);
  equal((await call({ ...shift(existingLeader.email), eventId: omnium })).status, 400);
  stubDatabase({ rowEvent: '00000000-0000-4000-8000-0000000000ff' });
  equal((await call(shift(existingLeader.email))).status, 404);
  stubDatabase({ rowEvent: null });
  equal((await call(shift(existingLeader.email))).status, 404);
  deepEqual(writes, []);
});

Deno.test('an owner names an existing account as a shift’s leader and sees who it is', async () => {
  const writes = stubDatabase();
  const result = await call(shift(' Lee@Example.invalid '));
  equal(result.status, 200);
  deepEqual(result.json.leader, existingLeader);
  deepEqual(result.requests, []);
  deepEqual(writes, [{ table: 'volunteer_roles', values: { leader_id: existingLeader.id }, filters: { id: shiftId, event_id: eventId } }]);
});

Deno.test('a new email gets an account, and the reply looks the same as for an existing one', async () => {
  const writes = stubDatabase({ existing: false });
  const result = await call({ eventId, kind: 'team', id: teamId, email: 'new@example.invalid' });
  equal(result.status, 200);
  deepEqual(Object.keys(result.json).sort(), ['leader', 'success']);
  equal(result.json.leader.id, createdId);
  equal(result.requests.length, 1);
  const created = JSON.parse(result.requests[0].split(' ').slice(2).join(' '));
  equal(created.email, 'new@example.invalid');
  equal(created.email_confirm, true);
  equal(created.user_metadata, undefined);
  equal(created.app_metadata, undefined);
  deepEqual(writes, [{ table: 'volunteer_leader_domains', values: { leader_id: createdId }, filters: { id: teamId, event_id: eventId } }]);
});

Deno.test('a blank email removes the leader, and an administrator can choose one without owning the event', async () => {
  let writes = stubDatabase();
  const cleared = await call(shift(''));
  equal(cleared.status, 200);
  equal(cleared.json.leader, null);
  deepEqual(writes, [{ table: 'volunteer_roles', values: { leader_id: null }, filters: { id: shiftId, event_id: eventId } }]);

  writes = stubDatabase({ role: 'admin', owner: false });
  equal((await call(shift(existingLeader.email))).status, 200);
  equal(writes.length, 1);
});

Deno.test('the function never writes anyone’s site role', async () => {
  const writes = stubDatabase({ existing: false });
  await call(shift('new@example.invalid'));
  for (const { table, values } of writes) {
    equal(table === 'profiles', false);
    deepEqual(Object.keys(values), ['leader_id']);
  }
});
