<script>
  import { onMount } from 'svelte';
  import { replace } from 'svelte-spa-router';
  import { auth } from '../../lib/stores/auth';
  import { supabase } from '../../lib/supabaseClient';
  import { BERKELEY_OMNIUM_EVENT_ID } from '../../lib/events';
  import EventTeams from './EventTeams.svelte';
  import EventShifts from './EventShifts.svelte';
  import EventRoster from './EventRoster.svelte';
  import EventDomain from './EventDomain.svelte';
  import EventReplyTo from './EventReplyTo.svelte';
  import EventPublish from './EventPublish.svelte';
  import EventEmail from './EventEmail.svelte';
  import EventLeaders from './EventLeaders.svelte';

  export let params = {};

  let event = null;
  let loading = true;
  let loadError = '';
  let unavailable = false;

  let waiver = null;
  let waiverDraft = '';
  let saving = false;
  let saveMessage = '';
  let saveError = '';

  let teams = [];
  let shifts = [];
  let setupError = '';

  $: isOmnium = event?.id === BERKELEY_OMNIUM_EVENT_ID;
  $: waiverChanged = waiverDraft.trim() !== (waiver?.waiver_text ?? '');

  onMount(async () => {
    const session = await auth.ensureAdminRouteReady();
    if (!session.user) {
      replace('/auth/login');
      return;
    }
    await loadEvent();
  });

  async function loadEvent() {
    loading = true;
    loadError = '';
    unavailable = false;
    // The database decides who manages an event: administrators and that event's owners.
    const allowed = await supabase.rpc('can_manage_event', { p_event: params.id });
    if (allowed.error) {
      loadError = 'Could not load this event. Try again.';
      loading = false;
      return;
    }
    if (allowed.data !== true) {
      unavailable = true;
      loading = false;
      return;
    }
    const [eventResult, waiverResult] = await Promise.all([
      supabase
        .from('events')
        .select('id, name, status, domain, domain_status, domain_dns, volunteer_roles(count), volunteer_leader_domains(count)')
        .eq('id', params.id)
        .maybeSingle(),
      supabase.from('waiver_settings').select('waiver_text, version, updated_at').eq('event_id', params.id).maybeSingle(),
    ]);
    if (eventResult.error || waiverResult.error) {
      loadError = 'Could not load this event. Try again.';
    } else if (!eventResult.data) {
      unavailable = true;
    } else {
      event = eventResult.data;
      waiver = waiverResult.data;
      waiverDraft = waiver?.waiver_text ?? '';
      if (event.id !== BERKELEY_OMNIUM_EVENT_ID) await loadSetup();
    }
    loading = false;
  }

  // The event's own teams and shifts. Berkeley Omnium keeps its Roles and Domains screens.
  async function loadSetup() {
    setupError = '';
    const [teamResult, shiftResult] = await Promise.all([
      supabase.from('volunteer_leader_domains').select('id, name, description, leader:profiles!leader_id(id, first_name, last_name, email)').eq('event_id', params.id).order('name'),
      supabase
        .from('volunteer_roles')
        .select('id, name, description, event_date, completion_month, start_time, end_time, location, positions_total, domain_id, leader:profiles!leader_id(id, first_name, last_name, email), signups(id, status, volunteer:profiles!volunteer_id(id, first_name, last_name, email, phone))')
        .eq('event_id', params.id)
        .order('event_date', { ascending: true, nullsFirst: false })
        .order('start_time', { ascending: true, nullsFirst: false })
        .order('name'),
    ]);
    if (teamResult.error || shiftResult.error) {
      setupError = 'Could not load this event’s shifts and teams. Try again.';
      return;
    }
    teams = teamResult.data;
    shifts = shiftResult.data;
    event = { ...event, volunteer_roles: [{ count: shifts.length }], volunteer_leader_domains: [{ count: teams.length }] };
  }

  async function saveWaiver() {
    if (saving) return;
    saveMessage = '';
    saveError = '';
    if (!waiverDraft.trim()) {
      saveError = 'Enter the waiver text volunteers will sign.';
      return;
    }
    saving = true;
    const { data: version, error } = await supabase.rpc('save_event_waiver', { p_event_id: event.id, p_waiver_text: waiverDraft });
    saving = false;
    if (error) {
      saveError = 'Could not save the waiver. Try again.';
      return;
    }
    waiver = { ...waiver, waiver_text: waiverDraft.trim(), version };
    waiverDraft = waiver.waiver_text;
    saveMessage = `Waiver saved as version ${version}.`;
  }

  const countOf = (rows) => rows?.[0]?.count ?? 0;
</script>

<div class="manage-event">
  {#if loading}
    <p role="status">Loading the event…</p>
  {:else if loadError}
    <p class="error" role="alert">{loadError}</p>
    <button type="button" class="btn" on:click={loadEvent}>Retry</button>
  {:else if unavailable}
    <h1>Event not available</h1>
    <p>This event doesn’t exist or you don’t manage it. <a href="#/events">See your events</a>.</p>
  {:else}
    <p class="back"><a href="#/events">My events</a></p>
    <div class="event-heading">
      <h1>{event.name}</h1>
      <span class="status" class:live={event.status === 'live'}>{event.status === 'live' ? 'Live' : 'Draft'}</span>
    </div>
    <p class="muted">{countOf(event.volunteer_roles)} shifts · {countOf(event.volunteer_leader_domains)} teams</p>
    {#if !isOmnium}
      <EventPublish {event} hasWaiver={!!waiver?.waiver_text} on:change={(change) => (event = { ...event, ...change.detail })} />
      <EventDomain {event} on:change={(change) => (event = { ...event, ...change.detail })} />
      <EventReplyTo eventId={event.id} />
    {/if}

    <section aria-labelledby="waiver-heading">
      <h2 id="waiver-heading">Volunteer waiver</h2>
      {#if isOmnium}
        <p>Berkeley Omnium’s waiver is managed separately and isn’t changed here.</p>
      {:else}
        <p class="muted" id="waiver-hint">
          Volunteers sign this text before their shift. Saving a change creates a new version, and volunteers who signed an earlier version sign again.
        </p>
        <p class="muted">{waiver ? `Current version: ${waiver.version}` : 'No waiver saved yet.'}</p>
        <form on:submit|preventDefault={saveWaiver}>
          <label for="waiver-text">Waiver text</label>
          <textarea id="waiver-text" rows="14" maxlength="50000" aria-describedby="waiver-hint" bind:value={waiverDraft} disabled={saving}></textarea>
          <button class="btn" type="submit" disabled={saving || !waiverChanged}>{saving ? 'Saving…' : 'Save waiver'}</button>
        </form>
        {#if saveMessage}<p class="success" role="status">{saveMessage}</p>{/if}
        {#if saveError}<p class="error" role="alert">{saveError}</p>{/if}
      {/if}
    </section>

    {#if isOmnium}
      <section aria-labelledby="setup-heading">
        <h2 id="setup-heading">Shifts and teams</h2>
        <p>Edit Berkeley Omnium’s shifts and teams under <a href="#/admin/roles">Roles</a>.</p>
      </section>
    {:else if setupError}
      <p class="error" role="alert">{setupError}</p>
      <button type="button" class="btn" on:click={loadSetup}>Retry</button>
    {:else}
      <EventShifts eventId={event.id} {shifts} {teams} on:change={loadSetup} />
      <EventTeams eventId={event.id} {teams} on:change={loadSetup} />
      <EventLeaders eventId={event.id} {shifts} {teams} on:change={loadSetup} />
      <EventRoster eventName={event.name} {shifts} on:change={loadSetup} />
      <EventEmail eventId={event.id} {shifts} />
    {/if}
  {/if}
</div>

<style>
  .manage-event {
    max-width: 52rem;
    margin: 0 auto;
  }

  .back {
    margin: 0 0 0.5rem;
  }

  .event-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    overflow-wrap: anywhere;
  }

  .manage-event :global(.muted) {
    color: var(--text-muted);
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

  .manage-event :global(section) {
    margin-top: 1.5rem;
    padding: clamp(1rem, 4vw, 1.5rem);
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 12px;
  }

  .manage-event :global(h2) {
    margin: 0 0 0.5rem;
    font-size: 1.25rem;
  }

  .manage-event :global(label),
  .manage-event :global(legend) {
    display: block;
    font-weight: 600;
  }

  .manage-event :global(fieldset) {
    border: 0;
    padding: 0;
    margin: 1rem 0 0;
    min-width: 0;
  }

  .manage-event :global(legend) {
    margin-bottom: 0.5rem;
    font-size: 1.0625rem;
  }

  .manage-event :global(input),
  .manage-event :global(select) {
    display: block;
    width: 100%;
    box-sizing: border-box;
    min-height: 44px;
    margin: 0.375rem 0 1rem;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font: inherit;
  }

  .manage-event :global(.fields) {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0 0.75rem;
  }

  .manage-event :global(.rows) {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  .manage-event :global(.rows li) {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border-color);
    overflow-wrap: anywhere;
  }

  .manage-event :global(.rows li > form),
  .manage-event :global(.rows li > p) {
    flex-basis: 100%;
    min-width: 0;
    margin: 0;
  }

  .manage-event :global(.rows li > div:first-child) {
    display: grid;
    gap: 0.125rem;
    min-width: 0;
  }

  .manage-event :global(.actions) {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .manage-event :global(.btn-link) {
    background: none;
    border: 0;
    min-height: 44px;
    padding: 0 0.5rem;
    color: var(--primary-color);
    text-decoration: underline;
    font-size: 1rem;
  }

  .manage-event :global(.btn-link.danger) {
    color: var(--danger-text);
  }

  .manage-event :global(.btn-danger) {
    background: var(--danger-text);
    color: #fff;
    border: 0;
    border-radius: 6px;
    min-height: 44px;
    padding: 0.5rem 1rem;
    font-size: 1rem;
    font-weight: 600;
  }

  .manage-event :global(.visually-hidden) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  textarea,
  .manage-event :global(textarea) {
    display: block;
    width: 100%;
    box-sizing: border-box;
    margin: 0.375rem 0 1rem;
    padding: 0.65rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font: inherit;
    line-height: 1.5;
  }

  .manage-event :global(.btn) {
    background: #0056b3;
    color: #fff;
    border: 0;
    border-radius: 6px;
    min-height: 44px;
    padding: 0.5rem 1rem;
    font-size: 1rem;
    font-weight: 600;
  }

  .manage-event :global(.btn:disabled) {
    opacity: 0.65;
  }

  .manage-event :global(.error) {
    color: var(--danger-text);
  }

  .manage-event :global(.success) {
    color: var(--success-text);
  }
</style>
