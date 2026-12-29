<script>
  import { onMount, tick } from 'svelte';
  import { querystring, replace } from 'svelte-spa-router';
  import { auth } from '../../lib/stores/auth';
  import { supabase } from '../../lib/supabaseClient';
  import { BERKELEY_OMNIUM_EVENT_ID } from '../../lib/events';
  import { eventIsOver } from '../../lib/eventSetup';
  import { getTodayDateInPacific } from '../../lib/utils/timeDisplay';
  import EventSetup from './EventSetup.svelte';
  import EventTeams from './EventTeams.svelte';
  import EventShifts from './EventShifts.svelte';
  import EventRoster from './EventRoster.svelte';
  import EventEmail from './EventEmail.svelte';

  export let params = {};

  let event = null;
  let loading = true;
  let loadError = '';
  let unavailable = false;

  let waiver = null;

  const tabs = [
    { id: 'setup', label: 'Setup' },
    { id: 'shifts', label: 'Shifts' },
    { id: 'volunteers', label: 'Volunteers' },
    { id: 'email', label: 'Email' },
  ];
  const requestedTab = new URLSearchParams($querystring).get('tab');
  let tab = tabs.some(({ id }) => id === requestedTab) ? requestedTab : 'setup';
  let editingTeams = false;

  let teams = [];
  let shifts = [];
  let setupError = '';
  let shiftsTab;

  $: isOmnium = event?.id === BERKELEY_OMNIUM_EVENT_ID;
  $: over = !!event && !isOmnium && eventIsOver(event, shifts, getTodayDateInPacific());

  // Running an event again opens the new event in this same page, which the router doesn't rebuild.
  let loadedId = null;
  $: if (loadedId && params.id !== loadedId) {
    tab = 'setup';
    editingTeams = false;
    loadEvent();
  }

  onMount(async () => {
    const session = await auth.ensureAdminRouteReady();
    if (!session.user) {
      replace('/auth/login');
      return;
    }
    await loadEvent();
  });

  async function loadEvent() {
    const id = params.id;
    loadedId = id;
    loading = true;
    loadError = '';
    unavailable = false;
    // The database decides who manages an event: administrators and that event's owners.
    const allowed = await supabase.rpc('can_manage_event', { p_event: id });
    if (id !== params.id) return;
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
        .select('id, name, status, race_day, shifts_checked_at, repeat_of, domain, domain_status, domain_dns, volunteer_roles(count), volunteer_leader_domains(count)')
        .eq('id', id)
        .maybeSingle(),
      supabase.from('waiver_settings').select('waiver_text, version, updated_at').eq('event_id', id).maybeSingle(),
    ]);
    // Last year's event is a second request: the API can't follow a table's link to itself by column name.
    const previous = eventResult.data?.repeat_of
      ? await supabase.from('events').select('name, domain, domain_status').eq('id', eventResult.data.repeat_of).maybeSingle()
      : { data: null };
    if (id !== params.id) return;
    if (eventResult.error || waiverResult.error || previous.error) {
      loadError = 'Could not load this event. Try again.';
    } else if (!eventResult.data) {
      unavailable = true;
    } else {
      event = { ...eventResult.data, previous: previous.data };
      waiver = waiverResult.data;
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
        .select('id, name, public_title, requirements, first_time_friendly, description, event_date, completion_month, start_time, end_time, location, positions_total, domain_id, leader:profiles!leader_id(id, first_name, last_name, email), signups(id, status, volunteer:profiles!volunteer_id(id, first_name, last_name, email, phone))')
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

  // The open tab is kept in the address, so a reload or a shared link comes back to it. This doesn't
  // go through the router, which would treat it as a new page.
  function showTab(id) {
    tab = id;
    history.replaceState(history.state, '', `#/events/${params.id}${id === 'setup' ? '' : `?tab=${id}`}`);
  }

  async function focusOn(id) {
    await tick();
    document.getElementById(id)?.focus();
  }

  function goToTab(id) {
    showTab(id);
    focusOn(`tab-${id}`);
  }

  function handleTabKey(event) {
    const index = tabs.findIndex(({ id }) => id === tab);
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    goToTab(tabs[(next + tabs.length) % tabs.length].id);
  }

  function changeEvent({ detail }) {
    // Opening signups on a repeated event brings last year's web address with it.
    const address = detail.status === 'live' && !event.domain && event.previous?.domain_status === 'connected'
      ? { domain: event.previous.domain, domain_status: 'connected', previous: { ...event.previous, domain: null, domain_status: 'none' } }
      : {};
    event = { ...event, ...detail, ...address };
  }

  // The shifts moved with the race day, so a shift form still open moves with them.
  async function handleMoved({ detail: days }) {
    await loadSetup();
    shiftsTab?.moveOpenForms(days);
  }

  const countOf = (rows) => rows?.[0]?.count ?? 0;
  const counted = (rows, word) => `${countOf(rows)} ${word}${countOf(rows) === 1 ? '' : 's'}`;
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
      <span class="status" class:live={event.status === 'live' && !over}>{over ? 'Finished' : event.status === 'live' ? 'Signups open' : 'Not open yet'}</span>
    </div>
    {#if isOmnium}
      <p class="muted">{counted(event.volunteer_roles, 'shift')} · {counted(event.volunteer_leader_domains, 'team')}</p>
      <section class="card" aria-labelledby="waiver-heading">
        <h2 id="waiver-heading">Volunteer waiver</h2>
        <p>Berkeley Omnium’s waiver is managed separately and isn’t changed here.</p>
      </section>
      <section class="card" aria-labelledby="setup-heading">
        <h2 id="setup-heading">Shifts and teams</h2>
        <p>Edit Berkeley Omnium’s shifts and teams under <a href="#/admin/roles">Shifts</a>.</p>
      </section>
    {:else if setupError}
      <p class="error" role="alert">{setupError}</p>
      <button type="button" class="btn" on:click={loadSetup}>Retry</button>
    {:else}
      <div class="tabs" role="tablist" aria-label="Event page" tabindex="-1" on:keydown={handleTabKey}>
        {#each tabs as { id, label } (id)}
          <button type="button" role="tab" id="tab-{id}" aria-controls="panel-{id}" aria-selected={tab === id} tabindex={tab === id ? 0 : -1} on:click={() => showTab(id)}>{label}</button>
        {/each}
      </div>
      <!-- Every tab stays loaded, so an unfinished form is still there after looking at another tab. -->
      <div role="tabpanel" id="panel-setup" aria-labelledby="tab-setup" hidden={tab !== 'setup'}>
        <EventSetup {event} {over} {waiver} {shifts} {teams} on:change={changeEvent} on:moved={handleMoved} on:waiver={({ detail }) => (waiver = { ...waiver, ...detail })}
          on:reload={loadSetup} on:tab={({ detail }) => goToTab(detail)} />
      </div>
      <div role="tabpanel" id="panel-shifts" aria-labelledby="tab-shifts" hidden={tab !== 'shifts'}>
        <div hidden={editingTeams}>
          <EventShifts bind:this={shiftsTab} eventId={event.id} {shifts} {teams} on:change={loadSetup} on:teams={() => { editingTeams = true; focusOn('teams-back'); }} />
        </div>
        <div hidden={!editingTeams}>
          <EventTeams eventId={event.id} {teams} on:change={loadSetup} on:close={() => { editingTeams = false; focusOn('edit-teams'); }} />
        </div>
      </div>
      <div role="tabpanel" id="panel-volunteers" aria-labelledby="tab-volunteers" hidden={tab !== 'volunteers'}>
        <EventRoster eventId={event.id} eventName={event.name} {shifts} on:change={loadSetup} />
      </div>
      <div role="tabpanel" id="panel-email" aria-labelledby="tab-email" hidden={tab !== 'email'}>
        <EventEmail eventId={event.id} {shifts} />
      </div>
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

  .tabs {
    display: flex;
    gap: 0.25rem;
    margin-top: 1.25rem;
    border-bottom: 1px solid var(--border-color);
  }

  .tabs button {
    min-height: 48px;
    padding: 0 1rem;
    border: 0;
    border-bottom: 3px solid transparent;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    cursor: pointer;
  }

  .tabs button[aria-selected='true'] {
    border-bottom-color: var(--primary-color);
    color: var(--text-primary);
    font-weight: 600;
  }

  .tabs button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }

  [role='tabpanel'] {
    padding-top: 1.5rem;
  }

  [role='tabpanel'] :global(p) {
    margin: 0 0 0.75rem;
  }

  [role='tabpanel'] :global(form + p) {
    margin-top: 0.75rem;
  }

  @media (max-width: 640px) {
    .tabs {
      gap: 0;
    }

    .tabs button {
      flex: 1;
      padding: 0 0.25rem;
      font-size: 0.9375rem;
    }
  }

  .event-heading {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem 0.75rem;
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

  .card {
    margin-top: 1.5rem;
    padding: clamp(1rem, 4vw, 1.5rem);
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 12px;
  }

  .manage-event :global(h2) {
    margin: 0 0 0.5rem;
    font-size: 1.375rem;
    line-height: 1.25;
  }

  .manage-event :global(h2.setup-title) {
    margin-top: 2rem;
    font-size: 1.0625rem;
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
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    background: var(--bg-primary);
  }

  .manage-event :global(.rows li) {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0.75rem 1.25rem;
    border-bottom: 1px solid var(--border-color);
    overflow-wrap: anywhere;
  }

  .manage-event :global(.rows li:last-child) {
    border-bottom: 0;
  }

  .manage-event :global(.rows li > form),
  .manage-event :global(.rows li > p) {
    flex-basis: 100%;
    min-width: 0;
    margin: 0;
  }

  .manage-event :global(.rows li > div:first-child) {
    flex: 1 1 10rem;
    display: grid;
    gap: 0.125rem;
    min-width: 0;
  }

  .manage-event :global(.actions) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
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

  .manage-event :global(.btn-link.flush) {
    padding: 0;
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

  .manage-event :global(.btn-secondary) {
    min-height: 44px;
    padding: 0.5rem 1rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 1rem;
    font-weight: 600;
  }

  .manage-event :global(.btn-secondary:disabled),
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
