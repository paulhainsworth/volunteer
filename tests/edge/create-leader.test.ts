import { deepEqual, equal } from 'node:assert/strict';
import { handler, setClient } from './stubs.ts';

Deno.env.set('SUPABASE_URL', 'https://fixture.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-key');
await import('../../supabase/functions/create-leader/index.ts');
const assignLeader = handler();

for (const role of ['admin', 'volunteer']) {
  Deno.test(`assigns a team to an existing ${role} with the correct account role`, async () => {
    const profile = { id: 'fixture-leader', role };
    let leaderId;
    const profileWrites: object[] = [];
    setClient(() => ({
      from(table: string) {
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: (column: string) => column === 'id'
                ? { single: () => ({ data: { role: 'admin' } }) }
                : { maybeSingle: () => ({ data: profile }) },
            }),
            update: (fields: Record<string, string>) => ({
              eq: (_column: string, id: string) => {
                equal(id, profile.id);
                return {
                  neq(column: string, value: string) {
                    equal(column, 'role');
                    equal(value, 'admin');
                    profileWrites.push(fields);
                    return { select: () => ({ maybeSingle: () => ({ data: profile }) }) };
                  },
                };
              },
            }),
          };
        }

        equal(table, 'volunteer_leader_domains');
        return {
          update: (fields: { leader_id: string }) => ({
            eq(column: string, id: string) {
              equal(column, 'id');
              equal(id, 'fixture-domain');
              leaderId = fields.leader_id;
              return { select: () => ({ maybeSingle: () => ({ data: fields }) }) };
            },
          }),
        };
      },
    }));

    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (url) => {
        equal(url, 'https://fixture.invalid/auth/v1/user');
        return Promise.resolve(Response.json({ id: 'fixture-admin' }));
      };
      const response = await assignLeader(new Request('https://fixture.invalid/create-leader', {
        method: 'POST',
        headers: { Authorization: 'Bearer synthetic-admin-session' },
        body: JSON.stringify({
          domainId: 'fixture-domain',
          first_name: 'Fixture',
          last_name: 'Leader',
          email: 'leader@example.invalid',
        }),
      }));
      equal(response.status, 200);
      equal(leaderId, profile.id);
      if (role === 'admin') deepEqual(profileWrites, []);
      else {
        equal(profileWrites.length, 1);
        const { updated_at, ...fields } = profileWrites[0] as Record<string, unknown>;
        equal(typeof updated_at, 'string');
        deepEqual(fields, { role: 'volunteer_leader', first_name: 'Fixture', last_name: 'Leader', phone: null });
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}
