<script>
  /** Where race-day volunteers check in, with a form behind an Edit button. */
  import { loadMeetingPoints, meetingPoints, saveMeetingPoint } from '../meetingPoints';

  /** Shown as one row of a list instead of a panel of its own. */
  export let compact = false;
  let open = false;

  const races = [
    { id: 'bhrr', day: 'Sat', label: 'Saturday · Road race (BHRR)' },
    { id: 'bsc', day: 'Sun', label: 'Sunday · Criterium (BSC)' }
  ];

  let drafts = {};
  let status = {};
  let loaded = false;

  loadMeetingPoints({ force: true }).then(() => {
    drafts = Object.fromEntries(races.map(({ id }) => [id, { ...$meetingPoints[id] }]));
    loaded = true;
  });

  async function save(race) {
    status = { ...status, [race]: { saving: true } };
    try {
      await saveMeetingPoint(race, drafts[race]);
      status = { ...status, [race]: { message: 'Saved. Shift pages and emails now use this.' } };
    } catch (err) {
      status = { ...status, [race]: { error: err.message || 'The meeting point could not be saved.' } };
    }
  }
</script>

<section class="meeting-points" class:compact aria-labelledby="meeting-points-title">
  <div class="heading">
    <div>
      <svelte:element this={compact ? 'h3' : 'h2'} id="meeting-points-title" class="title">Race-day meeting points</svelte:element>
      {#if compact && !open}
        {#each races as race (race.id)}<p class="place">{race.day}: {$meetingPoints[race.id].place}</p>{/each}
      {/if}
    </div>
    <button type="button" class="toggle" aria-expanded={open} aria-label="{open ? 'Close' : 'Edit'} race-day meeting points" on:click={() => (open = !open)}>{open ? 'Close' : 'Edit'}</button>
  </div>
  {#if open}
    <p class="intro">Every race-day shift shows where to check in. The address links to a map on shift pages and appears in calendar files and emails.</p>

    {#if loaded}
      <div class="races">
        {#each races as race (race.id)}
          <form class="race" on:submit|preventDefault={() => save(race.id)} aria-labelledby="mp-{race.id}-title">
            <svelte:element this={compact ? 'h4' : 'h3'} id="mp-{race.id}-title" class="race-title">{race.label}</svelte:element>
            <label for="mp-{race.id}-place">Meeting place</label>
            <input id="mp-{race.id}-place" bind:value={drafts[race.id].place} required maxlength="120" />
            <label for="mp-{race.id}-address">Street address</label>
            <input id="mp-{race.id}-address" bind:value={drafts[race.id].address} maxlength="160" autocomplete="off" />
            <button type="submit" disabled={status[race.id]?.saving}>
              {status[race.id]?.saving ? 'Saving…' : 'Save meeting point'}
            </button>
            {#if status[race.id]?.message}<p class="note" role="status">{status[race.id].message}</p>{/if}
            {#if status[race.id]?.error}<p class="error" role="alert">{status[race.id].error}</p>{/if}
          </form>
        {/each}
      </div>
    {:else}
      <p class="intro">Loading meeting points…</p>
    {/if}
  {/if}
</section>

<style>
  .meeting-points {
    margin: 2rem 0;
    padding: 1.5rem;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--bg-primary);
  }

  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .title {
    margin: 0 0 0.25rem;
    font-size: 1.25rem;
  }

  .compact {
    margin: 0;
    padding: 1rem 1.25rem;
    border: 0;
    border-radius: var(--radius-lg);
  }

  .compact .title {
    margin: 0;
    font-size: 1rem;
  }

  .compact .toggle {
    font-size: 1rem;
  }

  @media (max-width: 640px) {
    .compact {
      padding: 1rem;
    }
  }

  .place {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.9375rem;
    line-height: 1.45;
  }

  .intro {
    margin: 0 0 1rem;
    color: var(--text-secondary);
  }

  .races {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
    gap: 1.25rem;
  }

  .race {
    display: grid;
    gap: 0.4rem;
  }

  .race-title {
    margin: 0 0 0.25rem;
    font-size: 1rem;
  }

  label {
    font-weight: 600;
    font-size: 0.9rem;
  }

  input {
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--bg-secondary);
    color: var(--text-primary);
    font: inherit;
  }

  button {
    justify-self: start;
    min-height: 44px;
    margin-top: 0.4rem;
    padding: 0.5rem 1.25rem;
    border: none;
    border-radius: 6px;
    background: var(--primary-button-bg);
    color: white;
    font-weight: 600;
    cursor: pointer;
  }

  .toggle {
    margin: 0;
    border: 1px solid var(--input-border);
    background: var(--bg-primary);
    color: var(--text-primary);
  }

  button:disabled {
    opacity: 0.7;
    cursor: default;
  }

  .note {
    margin: 0;
    color: var(--text-secondary);
  }

  .error {
    margin: 0;
    color: var(--danger-color);
  }
</style>
