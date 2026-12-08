import { equal } from 'node:assert/strict';
import { eventNameFor, readEventName } from '../../supabase/functions/_shared/event-name.ts';

function client(result: () => unknown) {
  return {
    from: (table: string) => {
      equal(table, 'website_messages');
      return { select: () => ({ eq: () => ({ maybeSingle: async () => result() }) }) };
    },
  };
}

Deno.test('mail names the event with the year set on Website messages', async () => {
  equal(await readEventName(client(() => ({ data: { event_year: 2027 } }))), '2027 Berkeley Omnium');
});

Deno.test('mail drops the year when none is set or it cannot be read', async () => {
  equal(await readEventName(client(() => ({ data: { event_year: null } }))), 'Berkeley Omnium');
  equal(await readEventName(client(() => { throw new Error('Fixture read failed'); })), 'Berkeley Omnium');
  equal(eventNameFor('2027'), 'Berkeley Omnium');
});
