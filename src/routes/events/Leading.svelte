<script>
  import { onMount } from 'svelte';
  import { replace } from 'svelte-spa-router';
  import { supabase } from '../../lib/supabaseClient';
  import { auth } from '../../lib/stores/auth';
  import { siteEvent, resolveSiteEvent } from '../../lib/siteEvent';
  import { BERKELEY_OMNIUM_EVENT_ID } from '../../lib/events';
  import { fetchEmergencyContacts } from '../../lib/profileAccess';
  import { formatRoleScheduleDate, formatTimeRange } from '../../lib/utils/timeDisplay';

  // The club event shifts a person leads (their own, and every shift in a team they lead), with the
  // volunteers confirmed on them. Berkeley Omnium's leaders use Shifts I lead instead. On a club's own
  // site only that event's shifts are listed.
  let loading = true;
  let loadError = '';
  let shifts = [];
  let contacts = {};

  const fullName = (person) => [person?.first_name, person?.last_name].filter(Boolean).join(' ') || 'Name not available';

  // Each event with a dated shift gets its own race-day list.
  $: datedEvents = [...new Map(shifts.filter((shift) => shift.event_date && shift.event).map((shift) => [shift.event.id, shift.event])).values()];

  async function load(userId) {
    loading = true;
    loadError = '';
    try {
      const site = await resolveSiteEvent();
      if (!site.isOmnium && !site.id) throw new Error('No event for this site');
      let teamQuery = supabase.from('volunteer_leader_domains').select('id').eq('leader_id', userId).neq('event_id', BERKELEY_OMNIUM_EVENT_ID);
      if (!site.isOmnium) teamQuery = teamQuery.eq('event_id', site.id);
      const teams = await teamQuery;
      if (teams.error) throw teams.error;
      const teamIds = (teams.data ?? []).map((team) => team.id);

      let shiftQuery = supabase
        .from('volunteer_roles')
        .select('id, name, event_date, completion_month, start_time, end_time, location, positions_total, leader_id, event:events(id, name), team:volunteer_leader_domains!domain_id(name), signups(id, status, volunteer:profiles!volunteer_id(id, first_name, last_name, email, phone))')
        .neq('event_id', BERKELEY_OMNIUM_EVENT_ID)
        .or(teamIds.length ? `leader_id.eq.${userId},domain_id.in.(${teamIds.join(',')})` : `leader_id.eq.${userId}`)
        .order('event_date', { ascending: true, nullsFirst: false })
        .order('start_time', { ascending: true, nullsFirst: false })
        .order('name');
      if (!site.isOmnium) shiftQuery = shiftQuery.eq('event_id', site.id);
      const result = await shiftQuery;
      if (result.error) throw result.error;

      shifts = (result.data ?? []).map((shift) => ({
        ...shift,
        volunteers: (shift.signups ?? []).filter((signup) => signup.status === 'confirmed' && signup.volunteer).map((signup) => signup.volunteer),
      }));
      const ids = [...new Set(shifts.flatMap((shift) => shift.volunteers.map((person) => person.id)))];
      contacts = Object.fromEntries((await fetchEmergencyContacts(ids)).map((row) => [row.profile_id, row]));
    } catch {
      loadError = 'Could not load the shifts you lead. Try again.';
    } finally {
      loading = false;
    }
  }

  onMount(async () => {
    const session = await auth.ensureAdminRouteReady();
    if (!session.user) {
      replace('/auth/login');
      return;
    }
    await load(session.user.id);
  });
</script>

<div class="leading">
  <h1>{$siteEvent.isOmnium ? 'Club shifts I lead' : 'Shifts I lead'}</h1>
  <p class="muted">The volunteers confirmed on the shifts you lead, so you can reach them on the day. Use these details only for the event.</p>

  {#if loading}
    <p role="status">Loading…</p>
  {:else if loadError}
    <p class="error" role="alert">{loadError}</p>
    <button type="button" class="btn" on:click={() => load($auth.user.id)}>Try again</button>
  {:else if !shifts.length}
    <p>You don’t lead any shifts or teams yet. An event’s organizers choose its leaders.</p>
  {:else}
    {#each datedEvents as event (event.id)}
      <p><a href="#/race-day?event={event.id}">Race-day list and check-in{#if $siteEvent.isOmnium}{' '}for {event.name}{/if}</a></p>
    {/each}
    {#each shifts as shift (shift.id)}
      <section class="shift" aria-labelledby={`shift-${shift.id}`}>
        <h2 id={`shift-${shift.id}`}>{shift.name}</h2>
        <p class="muted">
          {#if $siteEvent.isOmnium && shift.event?.name}{shift.event.name}{' · '}{/if}{formatRoleScheduleDate(shift)} · {formatTimeRange(shift)}{#if shift.location}{' · '}{shift.location}{/if}{#if shift.team?.name && shift.leader_id !== $auth.user?.id}{' · '}{shift.team.name} team{/if}
        </p>
        <p>{shift.volunteers.length} of {shift.positions_total} {shift.positions_total === 1 ? 'spot' : 'spots'} filled</p>
        {#if shift.volunteers.length}
          <ul class="people">
            {#each shift.volunteers as person (person.id)}
              <li>
                <strong>{fullName(person)}</strong>
                <span>
                  {#if person.email}<a href={`mailto:${person.email}`}>{person.email}</a>{/if}{#if person.phone}{' · '}<a href={`tel:${person.phone}`}>{person.phone}</a>{/if}
                </span>
                {#if contacts[person.id]?.emergency_contact_name}
                  <span class="muted">
                    Emergency contact: {contacts[person.id].emergency_contact_name}{#if contacts[person.id].emergency_contact_relationship}{' '}({contacts[person.id].emergency_contact_relationship}){/if}{#if contacts[person.id].emergency_contact_phone}{' · '}<a href={`tel:${contacts[person.id].emergency_contact_phone}`}>{contacts[person.id].emergency_contact_phone}</a>{/if}
                  </span>
                {:else}
                  <span class="muted">No emergency contact given</span>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="muted">No one is confirmed yet.</p>
        {/if}
      </section>
    {/each}
  {/if}
</div>

<style>
  .leading {
    max-width: 52rem;
    margin: 0 auto;
  }

  .muted {
    color: var(--text-secondary);
  }

  .shift {
    margin-top: 1.5rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border-color);
  }

  .shift h2 {
    margin: 0 0 0.25rem;
    font-size: 1.25rem;
  }

  .people {
    list-style: none;
    padding: 0;
    margin: 0.5rem 0 0;
  }

  .people li {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border-color);
    overflow-wrap: anywhere;
  }

  .people a {
    display: inline-block;
    min-height: 24px;
  }

  .btn {
    background: #0056b3;
    color: #fff;
    border: 0;
    border-radius: 6px;
    min-height: 44px;
    padding: 0.5rem 1rem;
    font-size: 1rem;
    font-weight: 600;
  }

  .error {
    color: var(--danger-text);
  }
</style>
