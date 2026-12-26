<script>
  import { onMount } from 'svelte';
  import { replace } from 'svelte-spa-router';
  import { auth } from '../../lib/stores/auth';
  import { supabase } from '../../lib/supabaseClient';
  import { eventIsOver } from '../../lib/eventSetup';
  import { getTodayDateInPacific } from '../../lib/utils/timeDisplay';

  const today = getTodayDateInPacific();

  let events = [];
  let loading = true;
  let loadError = '';

  onMount(async () => {
    const session = await auth.ensureAdminRouteReady();
    if (!session.user) {
      replace('/auth/login');
      return;
    }
    await loadEvents(session);
  });

  // Administrators manage every event; everyone else sees only the events they own.
  async function loadEvents(session) {
    loading = true;
    loadError = '';
    let query = session.isAdmin
      ? supabase.from('events').select('id, name, status, race_day, volunteer_roles(event_date)')
      : supabase.from('events').select('id, name, status, race_day, volunteer_roles(event_date), event_owners!inner(profile_id)').eq('event_owners.profile_id', session.user.id);
    const { data, error } = await query
      // One shift dated today or later is enough to know an event isn't over.
      .gte('volunteer_roles.event_date', today)
      .limit(1, { referencedTable: 'volunteer_roles' })
      .order('name', { ascending: true });
    if (error) loadError = 'Could not load your events. Try again.';
    else events = data;
    loading = false;
  }
</script>

<div class="my-events">
  <h1>My events</h1>

  {#if loading}
    <p role="status">Loading your events…</p>
  {:else if loadError}
    <p class="error" role="alert">{loadError}</p>
    <button type="button" class="btn" on:click={() => loadEvents($auth)}>Retry</button>
  {:else if events.length === 0}
    <p>You don’t manage any events. An administrator can add you as an event’s owner.</p>
  {:else}
    <ul class="event-list">
      {#each events as event (event.id)}
        {@const over = eventIsOver(event, event.volunteer_roles ?? [], today)}
        <li>
          <a href={`#/events/${event.id}`}>{event.name}</a>
          <span class="status" class:live={event.status === 'live' && !over}>{over ? 'Finished' : event.status === 'live' ? 'Signups open' : 'Not open yet'}</span>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .my-events {
    max-width: 52rem;
    margin: 0 auto;
  }

  .event-list {
    list-style: none;
    padding: 0;
    margin: 1rem 0 0;
  }

  .event-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    min-height: 44px;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border-color);
    overflow-wrap: anywhere;
  }

  .event-list a {
    font-weight: 600;
    font-size: 1.125rem;
  }

  .status {
    flex-shrink: 0;
    padding: 0.125rem 0.625rem;
    border-radius: 999px;
    font-size: 0.875rem;
    font-weight: 600;
    background: var(--bg-secondary);
    color: var(--text-secondary);
  }

  .status.live {
    color: var(--success-text);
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
