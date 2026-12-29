<script>
  import { missingDetails } from '../../../lib/shiftReadiness';
  /**
   * One role in its team's list. Opens in place to its settings, its volunteers and the form to
   * add one. Dispatches `toggle`, `reload` (its volunteers) and `changed` (counts and volunteers).
   */
  import { createEventDispatcher, tick } from 'svelte';
  import AdminRoleInlineAdd from '../../../lib/components/AdminRoleInlineAdd.svelte';
  import Icon from '../../../lib/components/Icon.svelte';
  import ShiftRoster from '../../../lib/components/ShiftRoster.svelte';
  import StaffingMeter from '../../../lib/components/StaffingMeter.svelte';
  import { notify } from '../../../lib/stores/notifications';
  import { getCriticalOpenSpots, getCriticalPositionsRequired, normalizeCriticalPositionsInput } from '../../../lib/utils/criticalSpots';
  import { describeStaffing } from '../../../lib/utils/staffing';
  import { formatRoleScheduleDate, formatTimeRange } from '../../../lib/utils/timeDisplay';

  export let role;
  export let teams = [];
  export let affiliations = [];
  export let isOpen = false;
  /** Confirmed signups. Undefined while loading, null when loading failed. */
  export let volunteers = undefined;
  /** Save handlers. Each rejects when the save fails. */
  export let onSaveCritical;
  export let onSaveFeatured;
  export let onMove;

  const dispatch = createEventDispatcher();

  let adding = false;
  /** The number on screen while a change to the critical spots is being saved. */
  let criticalDraft = null;
  let savingCritical = false;

  $: staffing = describeStaffing(role);
  $: criticalOpen = staffing.ended ? 0 : getCriticalOpenSpots(role);
  $: critical = criticalDraft ?? getCriticalPositionsRequired(role);
  $: [date, time] = describeSchedule(role);
  $: if (!isOpen) adding = false;

  /** "Sat, Apr 17" and "6:00 – 10:00 AM". */
  function describeSchedule(shift) {
    const day = formatRoleScheduleDate(shift, 'short');
    const range = formatTimeRange(shift);
    if (day === 'Flexible') return ['Flexible date', range === 'Flexible' ? '' : range];
    if (range === 'Flexible') return [day, 'Flexible time'];
    return [day, range.replace(/ ([AP]M)(?= – .* \1$)/, '')];
  }

  async function stepCritical(step) {
    criticalDraft = normalizeCriticalPositionsInput(critical + step, role.positions_total);
    // Quick clicks while a save is running are sent together once it finishes.
    if (savingCritical) return;
    savingCritical = true;
    try {
      let saved;
      do {
        saved = criticalDraft;
        await onSaveCritical(role, saved);
      } while (criticalDraft !== saved);
    } catch (err) {
      notify(err.message || 'Could not save the critical spots.', { tone: 'error' });
    } finally {
      criticalDraft = null;
      savingCritical = false;
    }
  }

  async function saveFeatured(event) {
    const checkbox = event.currentTarget;
    try {
      await onSaveFeatured(role, checkbox.checked);
    } catch (err) {
      checkbox.checked = !!role.featured;
      notify(err.message || 'Could not update the homepage.', { tone: 'error' });
    }
  }

  async function moveToTeam(event) {
    const select = event.currentTarget;
    try {
      await onMove(role, select.value || null);
    } catch (err) {
      select.value = role.domain?.id ?? '';
      notify(err.message || 'Could not move the shift.', { tone: 'error' });
    }
  }

  async function closeAddForm() {
    adding = false;
    await tick();
    (document.getElementById(`add-volunteer-${role.id}`) ?? document.getElementById(`role-roster-toggle-${role.id}`))?.focus();
  }

  function handleAdded(event) {
    notify(event.detail.message);
    closeAddForm();
    dispatch('changed');
  }
</script>

<article class="role">
  <h3>
    <button
      type="button"
      id="role-roster-toggle-{role.id}"
      class="role-toggle"
      aria-expanded={isOpen}
      aria-controls={isOpen ? `role-${role.id}` : undefined}
      on:click={() => dispatch('toggle')}
    >
      <span class="role-time">{date}{#if time}{" "}<span class="role-hours">{time}</span>{/if}</span>
      <span class="role-title">
        <span class="role-name">{role.name}</span>
        <span class="role-tags">
          {#if missingDetails(role).length}<span>Missing {missingDetails(role).join(', ')}</span>{:else if role.first_time_friendly}<span>Beginner ready</span>{/if}
          {#if criticalOpen > 0}<span class="critical-open"><Icon name="alert" />{criticalOpen} critical open</span>{/if}
          {#if role.featured}<span><Icon name="home" />On homepage</span>{/if}
          {#if role.direct_leader}<span>Led by {role.direct_leader.first_name} {role.direct_leader.last_name}</span>{/if}
          {#if staffing.ended}<span>Finished</span>{/if}
        </span>
      </span>
      <span class="role-staffing"><StaffingMeter {staffing} /></span>
      <span class="chevron"><Icon name="chevron" /></span>
    </button>
  </h3>

  {#if isOpen}
    <div class="role-body" id="role-{role.id}">
      {#if role.description}<p class="description">{role.description}</p>{/if}
      <div class="settings">
        <div role="group" aria-labelledby="critical-label-{role.id}">
          <span class="setting-label" id="critical-label-{role.id}">Critical spots</span>
          <div class="stepper">
            <button type="button" aria-label="Fewer critical spots" aria-disabled={critical <= 0} on:click={() => critical > 0 && stepCritical(-1)}>−</button>
            <output>{critical} of {role.positions_total ?? 0}</output>
            <button type="button" aria-label="More critical spots" aria-disabled={critical >= role.positions_total} on:click={() => critical < role.positions_total && stepCritical(1)}>+</button>
          </div>
        </div>
        <label class="homepage"><input type="checkbox" checked={role.featured} on:change={saveFeatured} />Show on homepage</label>
        <div class="field">
          <label for="role-team-{role.id}">Team</label>
          <select id="role-team-{role.id}" value={role.domain?.id ?? ''} on:change={moveToTeam}>
            {#each teams as team (team.id)}<option value={team.id}>{team.name}</option>{/each}
            <option value="">No team</option>
          </select>
        </div>
      </div>

      {#if volunteers === undefined}
        <p class="no-volunteers">Loading volunteers…</p>
      {:else if volunteers === null}
        <p class="no-volunteers">Could not load the volunteers. <button type="button" class="link-button" on:click={() => dispatch('reload')}>Try again</button></p>
      {:else if volunteers.length === 0}
        <p class="no-volunteers">No volunteers yet.</p>
      {:else}
        <ShiftRoster {role} signups={volunteers} showSignupDate on:changed={() => dispatch('changed')} />
      {/if}

      {#if adding}
        <AdminRoleInlineAdd {role} {affiliations} existingVolunteers={volunteers ?? []} on:added={handleAdded} on:cancel={closeAddForm} />
      {:else}
        <div class="actions">
          {#if !staffing.full}
            <button type="button" id="add-volunteer-{role.id}" class="btn" on:click={() => (adding = true)}><Icon name="plus" />Add volunteer</button>
          {/if}
          <a class="btn" href="#/admin/roles/{role.id}">Edit shift</a>
        </div>
      {/if}
    </div>
  {/if}
</article>

<style>
  .role { border-top: 1px solid var(--border-color); }
  .role h3 { font-size: 1rem; }
  .role-toggle {
    display: grid;
    grid-template-columns: 9rem minmax(0, 1fr) auto auto;
    gap: 1.25rem;
    align-items: center;
    width: 100%;
    padding: 1.125rem 1.25rem;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text-primary);
    font-size: 1rem;
    line-height: 1.4;
    text-align: left;
  }
  /* The shared press effect would shift a full-width row. */
  .role-toggle:active { transform: none; }
  .role-time { font-weight: 600; font-variant-numeric: tabular-nums; }
  .role-hours { display: block; color: var(--text-secondary); font-size: 0.9375rem; font-weight: 400; white-space: nowrap; }
  .role-name { display: block; font-size: 1.125rem; font-weight: 600; overflow-wrap: anywhere; }
  .role-tags { display: flex; flex-wrap: wrap; gap: 0 0.875rem; color: var(--text-secondary); font-size: 0.875rem; font-weight: 400; }
  .role-tags span { display: inline-flex; align-items: center; gap: 0.3125rem; }
  .role-tags .critical-open { color: var(--warning-text); font-weight: 600; }
  .chevron { display: flex; color: var(--text-secondary); font-size: 1.125rem; transition: transform 150ms var(--ease-out); }
  .role-toggle[aria-expanded='true'] .chevron { transform: rotate(180deg); }

  /* Lines up with the role name: row padding, the time column and its gap. */
  .role-body { padding: 0 1.25rem 1.25rem 11.5rem; }
  .description { margin-bottom: var(--spacing-md); max-width: 70ch; color: var(--text-secondary); white-space: pre-line; overflow-wrap: anywhere; }
  .settings { display: grid; grid-template-columns: auto auto minmax(0, 15rem); justify-content: start; gap: 0.75rem 1.75rem; align-items: end; padding: var(--spacing-md) 0; border-top: 1px solid var(--border-color); }
  .setting-label { font-size: 0.9375rem; font-weight: 600; }
  .stepper { display: flex; align-items: center; width: max-content; margin-top: var(--spacing-xs); border: 1px solid var(--input-border); border-radius: var(--radius-md); background: var(--bg-primary); }
  .stepper button { width: 44px; height: 44px; border: 0; border-radius: var(--radius-md); background: none; color: var(--text-primary); font-size: 1.25rem; }
  .stepper button[aria-disabled='true'] { opacity: 0.6; cursor: default; }
  .stepper output { min-width: 3.5rem; text-align: center; font-variant-numeric: tabular-nums; }
  .homepage { display: flex; align-items: center; gap: 0.625rem; min-height: 44px; font-size: 0.9375rem; font-weight: 600; cursor: pointer; }
  .homepage input { width: 20px; height: 20px; accent-color: var(--primary-button-bg); }
  .no-volunteers { padding: var(--spacing-md) 0; border-block: 1px solid var(--border-color); color: var(--text-secondary); }
  .link-button { min-height: 44px; padding: 0 var(--spacing-xs); border: 0; background: none; color: var(--primary-color); font-size: inherit; text-decoration: underline; }

  @media (hover: hover) and (pointer: fine) {
    .role-toggle:hover .role-name { color: var(--primary-color); }
    .stepper button:hover { background: var(--bg-tertiary); }
  }
  @media (prefers-reduced-motion: reduce) {
    .chevron { transition: none; }
  }
  @media (max-width: 900px) {
    .role-body { padding-left: 1.25rem; }
  }
  @media (max-width: 640px) {
    .role-toggle { grid-template: 'time chevron' 'title title' 'staffing staffing' / minmax(0, 1fr) auto; gap: 0.375rem 0.75rem; padding: var(--spacing-md); }
    .role-time { grid-area: time; }
    .role-hours { display: inline; margin-left: var(--spacing-xs); }
    .role-title { grid-area: title; }
    .role-staffing { grid-area: staffing; }
    .chevron { grid-area: chevron; }
    .role-body { padding: 0 var(--spacing-md) var(--spacing-md); }
    .settings { grid-template-columns: minmax(0, 1fr); justify-content: stretch; }
  }
</style>
