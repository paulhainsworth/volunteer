<script>
  /** Moves roles onto and off one team. Each choice is saved right away. */
  import { tick } from 'svelte';
  import { modalDialog } from '../../../lib/actions/modalDialog';
  import { formatRoleScheduleDate, formatTimeRange } from '../../../lib/utils/timeDisplay';
  import './roles-ui.css';

  export let team;
  export let teamRoles = [];
  /** Roles that can be added, or null while they load. */
  export let availableRoles = null;
  export let loadError = '';
  /** Saves one move and refreshes both lists; rejects with a message to show. */
  export let onMove;
  export let onClose;

  const SEARCH_FROM = 8;
  let query = '';
  let movingId = null;
  let status = '';
  let error = '';

  $: matches = (availableRoles ?? []).filter((role) => role.name.toLowerCase().includes(query.trim().toLowerCase()));

  const buttonId = (role) => `move-role-${role.id}`;
  const describeSchedule = (role) => [formatRoleScheduleDate(role, 'short'), formatTimeRange(role)].filter(Boolean).join(' · ');

  async function move(role, onTeam) {
    if (movingId) return;
    const list = onTeam ? matches : teamRoles;
    const position = list.indexOf(role);
    const neighbour = list[position + 1] ?? list[position - 1];
    movingId = role.id;
    status = '';
    error = '';
    try {
      await onMove(role, onTeam);
      status = onTeam ? `Added ${role.name}.` : `Removed ${role.name}.`;
    } catch (err) {
      console.error('Move role error:', err);
      error = err.message || 'Failed to move the shift.';
    } finally {
      movingId = null;
    }
    // The button that was pressed moved to the other list, so stay in this one for the next choice.
    await tick();
    const next = error ? role : neighbour;
    (document.getElementById(next ? buttonId(next) : '') ?? document.getElementById('team-roles-title'))?.focus();
  }
</script>

<dialog class="roles-ui" aria-labelledby="team-roles-title" use:modalDialog={{ onClose }}>
  <h2 id="team-roles-title" tabindex="-1">Shifts on {team.name}</h2>
  <div class="lists">
    <section aria-labelledby="on-team-title">
      <h3 id="on-team-title">On this team ({teamRoles.length})</h3>
      {#if teamRoles.length === 0}
        <p class="note">No shifts yet.</p>
      {:else}
        <ul>
          {#each teamRoles as role (role.id)}
            <li>
              <span class="role"><span class="name">{role.name}</span><span class="schedule">{describeSchedule(role)}</span></span>
              <button type="button" class="btn" id={buttonId(role)} aria-label={`Remove ${role.name}`} aria-disabled={movingId !== null} on:click={() => move(role, false)}>
                {movingId === role.id ? 'Removing…' : 'Remove'}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
    <section aria-labelledby="without-team-title">
      <h3 id="without-team-title">Without a team{availableRoles ? ` (${availableRoles.length})` : ''}</h3>
      {#if loadError}
        <p class="alert alert-error" role="alert">{loadError}</p>
      {:else if !availableRoles}
        <p class="note">Loading shifts…</p>
      {:else if availableRoles.length === 0}
        <p class="note">No shifts left to add.</p>
      {:else}
        {#if availableRoles.length >= SEARCH_FROM || query}
          <div class="field"><input type="search" aria-label="Search shifts without a team" placeholder="Search shifts" bind:value={query} /></div>
        {/if}
        {#if matches.length === 0}<p class="note">No shifts match.</p>{/if}
        <ul>
          {#each matches as role (role.id)}
            <li>
              <span class="role"><span class="name">{role.name}</span><span class="schedule">{describeSchedule(role)}</span></span>
              <button type="button" class="btn" id={buttonId(role)} aria-label={`Add ${role.name}`} aria-disabled={movingId !== null} on:click={() => move(role, true)}>
                {movingId === role.id ? 'Adding…' : 'Add'}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
  <div class="footer">
    <p class="note" role="status">{status}</p>
    <button type="button" class="btn btn-primary" on:click={onClose}>Done</button>
  </div>
</dialog>

<style>
  dialog {
    width: calc(100% - 2rem);
    max-width: 800px;
    max-height: calc(100dvh - 2rem);
    padding: var(--spacing-lg);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    background: var(--bg-primary);
    color: var(--text-primary);
    box-shadow: var(--shadow-lg);
  }
  dialog[open] { display: flex; flex-direction: column; }
  h2 { font-size: 1.375rem; overflow-wrap: anywhere; }
  h2:focus { outline: none; }
  h3 { font-size: 1rem; }

  .lists { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--spacing-xl); min-height: 0; margin-top: var(--spacing-md); overflow-y: auto; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.75rem 0; border-bottom: 1px solid var(--border-color); }
  li:last-child { border-bottom: 0; }
  .role { min-width: 0; line-height: 1.4; }
  .name { display: block; font-weight: 600; overflow-wrap: anywhere; }
  .schedule,
  .note { color: var(--text-secondary); font-size: 0.9375rem; }
  .field { margin: var(--spacing-sm) 0; padding: 3px; }
  .lists .note { padding: 0.75rem 0; }
  .btn[aria-disabled='true'] { opacity: 0.6; cursor: default; }
  /* Focus rings would be cut off at the scrolling edge. */
  li .btn { margin-right: 4px; }

  .footer { display: flex; align-items: center; justify-content: space-between; gap: var(--spacing-md); padding-top: var(--spacing-md); }

  @media (max-width: 640px) {
    dialog { padding: var(--spacing-md); }
    .lists { grid-template-columns: minmax(0, 1fr); gap: var(--spacing-lg); }
  }
</style>
