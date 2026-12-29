<script>
  import { firstTimeJob, publicTitle } from '../../lib/shiftReadiness';
  import { onMount } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';
  import { supabasePublic } from '../../lib/supabasePublic';
  import { refreshSiteEventStatus, siteEvent } from '../../lib/siteEvent';
  import { formatRoleScheduleDate, formatTimeRange, hasShiftEnded } from '../../lib/utils/timeDisplay';

  // The home page of an event's own domain: the event's shifts and how many spots are open.
  // Berkeley Omnium keeps its own home page and shift list.

  let shifts = [];
  let allOver = false;
  let loading = true;
  let loadError = '';

  // An owner can open a draft here. Signup stays closed until the event is live.
  $: acceptingSignups = $siteEvent.eventStatus === 'live';

  onMount(loadShifts);

  async function loadShifts() {
    loading = true;
    loadError = '';
    await refreshSiteEventStatus();
    const { data, error } = await supabase
      .from('volunteer_roles')
      .select('id, name, public_title, requirements, first_time_friendly, description, event_date, completion_month, start_time, end_time, location, positions_total, leader_id, domain:volunteer_leader_domains!domain_id(leader_id)')
      .eq('event_id', $siteEvent.id)
      .order('event_date', { ascending: true, nullsFirst: false })
      .order('start_time', { ascending: true, nullsFirst: false })
      .order('name');
    if (error) {
      loadError = 'Could not load the shifts. Try again.';
      loading = false;
      return;
    }
    // Signups are private, so the open spots come from the public count.
    const { data: counts } = await supabasePublic.rpc('get_confirmed_signup_counts', { role_ids: data.map((shift) => shift.id) });
    const filled = Object.fromEntries((counts ?? []).map((row) => [row.role_id, Number(row.cnt) || 0]));
    shifts = data
      .filter((shift) => !hasShiftEnded(shift))
      .map((shift) => ({ ...shift, open: Math.max(0, (shift.positions_total ?? 0) - (filled[shift.id] ?? 0)) }));
    allOver = data.length > 0 && !shifts.length;
    loading = false;
  }
</script>

<div class="event-shifts">
  <h1>Volunteer at {$siteEvent.name}</h1>

  {#if loading}
    <p role="status">Loading shifts…</p>
  {:else if loadError}
    <p class="error" role="alert">{loadError}</p>
    <button type="button" class="btn" on:click={loadShifts}>Retry</button>
  {:else if shifts.length === 0}
    <p>{allOver ? 'All the shifts are over.' : 'No shifts are open yet. Check back soon.'}</p>
  {:else}
    <ul class="shift-list">
      {#each shifts as shift (shift.id)}
        <li class="shift-card">
          <h2>{publicTitle(shift)}</h2>
          {#if shift.open > 0 && firstTimeJob(shift)}<p>First-time volunteers welcome</p>{/if}
          {#if shift.requirements}<p>Requirements · {shift.requirements}</p>{/if}
          <p class="when">{formatRoleScheduleDate(shift)} · {formatTimeRange(shift)}</p>
          {#if shift.location}<p class="muted">{shift.location}</p>{/if}
          {#if shift.description}<p class="description">{shift.description}</p>{/if}
          <div class="footer-row">
            <span class:full={shift.open === 0}>{shift.open === 0 ? 'Full' : `${shift.open} of ${shift.positions_total} ${shift.positions_total === 1 ? 'spot' : 'spots'} open`}</span>
            {#if shift.open > 0 && acceptingSignups}
              <a class="btn" href={`#/signup/${shift.id}`}>Sign up<span class="visually-hidden"> for {publicTitle(shift)}</span></a>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .event-shifts {
    max-width: 52rem;
    margin: 0 auto;
  }

  h1 {
    overflow-wrap: anywhere;
  }

  .shift-list {
    list-style: none;
    padding: 0;
    margin: 1.5rem 0 0;
    display: grid;
    gap: 1rem;
  }

  .shift-card {
    padding: clamp(1rem, 4vw, 1.5rem);
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    overflow-wrap: anywhere;
  }

  h2 {
    margin: 0 0 0.25rem;
    font-size: 1.2rem;
  }

  .when {
    margin: 0;
    font-weight: 600;
  }

  .muted {
    margin: 0.25rem 0 0;
    color: var(--text-muted);
  }

  .description {
    margin: 0.75rem 0 0;
    white-space: pre-line;
  }

  .footer-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-top: 1rem;
  }

  .full {
    color: var(--text-muted);
    font-weight: 600;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0.5rem 1rem;
    border: 0;
    border-radius: 6px;
    background: #0056b3;
    color: #fff;
    font-size: 1rem;
    font-weight: 600;
    text-decoration: none;
  }

  .error {
    color: var(--danger-text);
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
</style>
