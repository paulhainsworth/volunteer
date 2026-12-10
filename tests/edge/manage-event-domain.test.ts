import { deepEqual, equal } from 'node:assert/strict';
import { handler, setClient } from './stubs.ts';
import { dnsRecordsFor, editAllowList, isReservedDomain, normalizeDomain } from '../../supabase/functions/_shared/event-domains.ts';

Deno.env.set('SUPABASE_URL', 'https://fixtureref.supabase.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-key');
await import('../../supabase/functions/manage-event-domain/index.ts');
const manageDomain = handler();

const eventId = '00000000-0000-4000-8000-0000000000d5';
const secrets = { VERCEL_TOKEN: 'synthetic-vercel', VERCEL_PROJECT_ID: 'prj_fixture', VERCEL_TEAM_ID: 'team_fixture', SUPABASE_MANAGEMENT_TOKEN: 'synthetic-management' };
const setSecrets = (on: boolean) => Object.entries(secrets).forEach(([key, value]) => (on ? Deno.env.set(key, value) : Deno.env.delete(key)));

type Fixture = { role?: string; owner?: boolean; event?: Record<string, unknown> | null; taken?: boolean };

function stubDatabase({ role = 'volunteer', owner = true, event = { id: eventId, domain: null, domain_status: 'none' }, taken = false }: Fixture) {
  const saves: Record<string, unknown>[] = [];
  setClient(() => ({
    from(table: string) {
      const filters: Record<string, string> = {};
      const query = {
        select: () => query,
        eq(column: string, value: string) {
          filters[column] = value;
          return query;
        },
        maybeSingle() {
          if (table === 'profiles') return { data: { role } };
          if (table === 'event_owners') return { data: owner ? { event_id: eventId } : null };
          if (filters.domain) return { data: taken ? { id: 'other-event' } : null };
          return { data: event, error: null };
        },
        update(values: Record<string, unknown>) {
          equal(table, 'events');
          return { eq: (column: string, value: string) => { equal(column, 'id'); equal(value, eventId); saves.push(values); return { error: null }; } };
        },
      };
      return query;
    },
  }));
  return saves;
}

type Remote = { verified?: boolean; misconfigured?: boolean; addStatus?: number; allowList?: string };

async function call(payload: object, remote: Remote = {}) {
  const { verified = true, misconfigured = false, addStatus = 200 } = remote;
  let allowList = remote.allowList ?? 'https://volunteer.berkeleyomnium.com/**';
  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'fixture-caller' });
    calls.push(`${method} ${url.host}${url.pathname}`);
    if (url.host === 'api.vercel.com') {
      equal(url.searchParams.get('teamId'), 'team_fixture');
      equal(new Headers(init?.headers).get('Authorization'), 'Bearer synthetic-vercel');
      if (method === 'POST' && url.pathname === '/v10/projects/prj_fixture/domains') {
        return Response.json(addStatus === 200 ? { name: JSON.parse(String(init?.body)).name } : { error: { code: 'x' } }, { status: addStatus });
      }
      if (url.pathname.endsWith('/verify')) return Response.json({ verified: false }, { status: 400 });
      if (url.pathname.startsWith('/v9/projects/prj_fixture/domains/')) {
        if (method === 'DELETE') return Response.json({});
        return Response.json({ apexName: 'club.example', verified, verification: verified ? [] : [{ type: 'TXT', domain: '_vercel.club.example', value: 'vc-domain-verify=abc' }] });
      }
      if (url.pathname.startsWith('/v6/domains/')) {
        return Response.json({ misconfigured, recommendedCNAME: [{ rank: 2, value: 'old.vercel-dns.com.' }, { rank: 1, value: 'abc.vercel-dns-017.com.' }], recommendedIPv4: [{ rank: 1, value: ['216.150.1.1'] }] });
      }
    }
    if (url.host === 'api.supabase.com') {
      equal(url.pathname, '/v1/projects/fixtureref/config/auth');
      equal(new Headers(init?.headers).get('Authorization'), 'Bearer synthetic-management');
      if (method === 'PATCH') allowList = JSON.parse(String(init?.body)).uri_allow_list;
      return Response.json({ uri_allow_list: allowList });
    }
    throw new Error(`Unexpected request ${method} ${url}`);
  };
  try {
    const response = await manageDomain(new Request('https://fixture.invalid/manage-event-domain', {
      method: 'POST',
      headers: { Authorization: 'Bearer synthetic-session' },
      body: JSON.stringify(payload),
    }));
    return { status: response.status, json: await response.json(), calls, allowList };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

Deno.test('domain helpers normalise input, refuse our own domains and describe DNS records', () => {
  equal(normalizeDomain(' HTTPS://Volunteer.Club.Example/ '), 'volunteer.club.example');
  equal(normalizeDomain('club.example.'), 'club.example');
  for (const bad of ['', 'club', 'club..example', 'https://club.example/path', 'club.example:8080', '-club.example', 42]) equal(normalizeDomain(bad), null);
  equal(isReservedDomain('berkeleyomnium.com'), true);
  equal(isReservedDomain('volunteer.berkeleyomnium.com'), true);
  equal(isReservedDomain('my.vercel.app'), true);
  equal(isReservedDomain('notberkeleyomnium.com'), false);
  deepEqual(dnsRecordsFor('club.example', 'club.example', { recommendedIPv4: [{ rank: 1, value: ['216.150.1.1'] }] }),
    [{ type: 'A', name: '@', value: '216.150.1.1' }]);
  deepEqual(dnsRecordsFor('volunteer.club.example', 'club.example', {}, [{ type: 'TXT', domain: '_vercel.club.example', value: 'v=1' }]), [
    { type: 'CNAME', name: 'volunteer', value: 'cname.vercel-dns.com' },
    { type: 'TXT', name: '_vercel', value: 'v=1' },
  ]);
  equal(editAllowList('a/**, b/**', 'c/**', true), 'a/**,b/**,c/**');
  equal(editAllowList('a/**,c/**,b/**', 'c/**', false), 'a/**,b/**');
  equal(editAllowList(null, 'c/**', true), 'c/**');
});

Deno.test('someone who neither administers nor owns the event changes nothing', async () => {
  setSecrets(true);
  const saves = stubDatabase({ owner: false });
  const result = await call({ eventId, action: 'connect', domain: 'volunteer.club.example' });
  equal(result.status, 403);
  deepEqual(result.calls, []);
  deepEqual(saves, []);
});

Deno.test('without the account tokens the function says domain connection is not set up', async () => {
  setSecrets(false);
  const saves = stubDatabase({});
  const result = await call({ eventId, action: 'connect', domain: 'volunteer.club.example' });
  equal(result.status, 503);
  deepEqual(result.calls, []);
  deepEqual(saves, []);
  setSecrets(true);
});

Deno.test('our own domains, bad input and a domain another event uses are refused before Vercel', async () => {
  setSecrets(true);
  for (const [domain, taken, status] of [['volunteer.berkeleyomnium.com', false, 400], ['not a domain', false, 400], ['volunteer.club.example', true, 409]] as const) {
    const saves = stubDatabase({ taken });
    const result = await call({ eventId, action: 'connect', domain });
    equal(result.status, status);
    deepEqual(result.calls, []);
    deepEqual(saves, []);
  }
});

Deno.test('a verified, correctly pointed domain is connected and allowed for sign-in links', async () => {
  setSecrets(true);
  const saves = stubDatabase({});
  const result = await call({ eventId, action: 'connect', domain: 'Volunteer.Club.Example' });
  equal(result.status, 200);
  equal(result.json.status, 'connected');
  deepEqual(result.json.records, [{ type: 'CNAME', name: 'volunteer', value: 'abc.vercel-dns-017.com' }]);
  equal(result.allowList, 'https://volunteer.berkeleyomnium.com/**,https://volunteer.club.example/**');
  deepEqual(result.calls, [
    'POST api.vercel.com/v10/projects/prj_fixture/domains',
    'GET api.vercel.com/v9/projects/prj_fixture/domains/volunteer.club.example',
    'GET api.vercel.com/v6/domains/volunteer.club.example/config',
    'GET api.supabase.com/v1/projects/fixtureref/config/auth',
    'PATCH api.supabase.com/v1/projects/fixtureref/config/auth',
  ]);
  deepEqual(saves.map(({ domain, domain_status }) => ({ domain, domain_status })), [
    { domain: 'volunteer.club.example', domain_status: 'pending' },
    { domain: undefined, domain_status: 'connected' },
  ]);
});

Deno.test('an unverified or unpointed domain stays pending with the records to set and no sign-in change', async () => {
  setSecrets(true);
  const saves = stubDatabase({ event: { id: eventId, domain: 'volunteer.club.example', domain_status: 'pending' } });
  const result = await call({ eventId, action: 'check' }, { verified: false, misconfigured: true });
  equal(result.status, 200);
  equal(result.json.status, 'pending');
  deepEqual(result.json.records, [
    { type: 'CNAME', name: 'volunteer', value: 'abc.vercel-dns-017.com' },
    { type: 'TXT', name: '_vercel', value: 'vc-domain-verify=abc' },
  ]);
  equal(result.calls.some((entry) => entry.includes('api.supabase.com')), false);
  equal(saves.at(-1)?.domain_status, 'pending');
});

Deno.test('Vercel refusing a domain saves nothing', async () => {
  setSecrets(true);
  const saves = stubDatabase({});
  const result = await call({ eventId, action: 'connect', domain: 'volunteer.club.example' }, { addStatus: 409 });
  equal(result.status, 409);
  deepEqual(saves, []);
});

Deno.test('disconnecting removes only this domain from sign-in links and Vercel, then clears it', async () => {
  setSecrets(true);
  const saves = stubDatabase({ event: { id: eventId, domain: 'volunteer.club.example', domain_status: 'connected' } });
  const result = await call({ eventId, action: 'disconnect' }, { allowList: 'https://volunteer.berkeleyomnium.com/**,https://volunteer.club.example/**' });
  equal(result.status, 200);
  equal(result.allowList, 'https://volunteer.berkeleyomnium.com/**');
  deepEqual(result.calls, [
    'GET api.supabase.com/v1/projects/fixtureref/config/auth',
    'PATCH api.supabase.com/v1/projects/fixtureref/config/auth',
    'DELETE api.vercel.com/v9/projects/prj_fixture/domains/volunteer.club.example',
  ]);
  deepEqual(saves, [{ domain: null, domain_status: 'none', domain_dns: [], domain_checked_at: null }]);
});

Deno.test('checking a connected domain restores its sign-in entry if it went missing, and adds nothing twice', async () => {
  setSecrets(true);
  stubDatabase({ event: { id: eventId, domain: 'volunteer.club.example', domain_status: 'connected' } });
  const restored = await call({ eventId, action: 'check' }, { allowList: 'https://volunteer.berkeleyomnium.com/**' });
  equal(restored.json.status, 'connected');
  equal(restored.allowList, 'https://volunteer.berkeleyomnium.com/**,https://volunteer.club.example/**');
  const unchanged = await call({ eventId, action: 'check' }, { allowList: restored.allowList });
  equal(unchanged.allowList, restored.allowList);
  equal(unchanged.calls.includes('PATCH api.supabase.com/v1/projects/fixtureref/config/auth'), false);
});
