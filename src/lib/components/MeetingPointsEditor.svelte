<script>
  import { loadMeetingPoints, meetingPoints, saveMeetingPoint } from '../meetingPoints';

  /** Start closed behind an Edit button, for pages where this is a side task. */
  export let collapsible = false;
  let open = !collapsible;

  const races = [
    { id: 'bhrr', label: 'Saturday · Road race (BHRR)' },
    { id: 'bsc', label: 'Sunday · Criterium (BSC)' }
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

<section class="meeting-points" aria-labelledby="meeting-points-title">
  <div class="heading">
    <h2 id="meeting-points-title">Race-day meeting points</h2>
    {#if collapsible}
      <button type="button" class="toggle" aria-expanded={open} aria-label="{open ? 'Close' : 'Edit'} race-day meeting points" on:click={() => (open = !open)}>{open ? 'Close' : 'Edit'}</button>
    {/if}
  </div>
  {#if open}
    <p class="intro">Every race-day shift shows where to check in. The address links to a map on shift pages and appears in calendar files and emails.</p>

    {#if loaded}
      <div class="races">
        {#each races as race (race.id)}
          <form class="race" on:submit|preventDefault={() => save(race.id)} aria-labelledby="mp-{race.id}-title">
            <h3 id="mp-{race.id}-title">{race.label}</h3>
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

  h2 {
    margin: 0 0 0.25rem;
    font-size: 1.25rem;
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

  h3 {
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
