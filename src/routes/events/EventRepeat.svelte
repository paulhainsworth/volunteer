<script>
  import { onMount } from 'svelte';
  import { push } from 'svelte-spa-router';
  import { supabase } from '../../lib/supabaseClient';
  import { nextRaceDay, nextEventName } from '../../lib/eventSetup';
  import { formatEventDateInPacific, getTodayDateInPacific } from '../../lib/utils/timeDisplay';

  /** A club event that is over, with its race day. Never Berkeley Omnium, which starts a new season instead. */
  export let event;

  const today = getTodayDateInPacific();
  let raceDay = nextRaceDay(event.race_day, today);
  let name = nextEventName(event.name, raceDay);
  let next = null;
  let loading = true;
  let saving = false;
  let error = '';

  onMount(findNext);

  // The database allows one repeat, so a failed check here only means the form shows once more than needed.
  async function findNext() {
    const { data } = await supabase.from('events').select('id, name').eq('repeat_of', event.id).maybeSingle();
    next = data;
    loading = false;
  }

  async function create() {
    if (saving) return;
    error = '';
    if (!name.trim()) error = 'Enter a name.';
    else if (!raceDay || raceDay <= today) error = 'Enter a race day that is still to come.';
    if (error) return;
    saving = true;
    const { data, error: saveError } = await supabase.rpc('repeat_event', {
      p_event_id: event.id, p_name: name.trim(), p_race_day: raceDay,
    });
    saving = false;
    if (saveError?.hint === 'already_repeated') {
      await findNext();
      if (next) return;
    }
    if (saveError) {
      error = 'Could not create the event. Nothing was copied. Try again.';
      return;
    }
    push(`/events/${data}`);
  }
</script>

{#if !loading}
  {#if next}
    <p>The next one is already set up: <a href="#/events/{next.id}">{next.name}</a>.</p>
  {:else}
    <form class="repeat" aria-labelledby="repeat-title" on:submit|preventDefault={create}>
      <h3 id="repeat-title">Run it again</h3>
      <p class="muted">
        This copies your teams, shifts, waiver and owners into a new event and moves every date to match your new race day.
        Choose your leaders again. This event and its volunteers stay as they are.
      </p>
      <div class="fields">
        <label>Name<input type="text" maxlength="120" bind:value={name} disabled={saving} /></label>
        <label>First race day<input type="date" min={today} bind:value={raceDay} disabled={saving} /></label>
      </div>
      {#if raceDay >= '2000'}<p class="muted">{formatEventDateInPacific(raceDay, 'long')}</p>{/if}
      <button type="submit" class="btn" disabled={saving}>{saving ? 'Creating…' : 'Create the new event'}</button>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </form>
  {/if}
{/if}

<style>
  .repeat {
    margin: 1rem 0;
    padding: 1.25rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    background: var(--bg-primary);
  }

  h3 {
    margin: 0 0 0.5rem;
    font-size: 1.125rem;
  }
</style>
