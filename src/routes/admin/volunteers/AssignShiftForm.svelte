<script>
  /** Picks an open shift for a volunteer. Shown inside their row. */
  import { onMount } from 'svelte';
  import { assignVolunteerToShift } from '../../../lib/rosterWrites';
  import { roles } from '../../../lib/stores/roles';
  import { activeRosterYear } from '../../../lib/stores/volunteers';
  import { isArchivedShift } from '../../../lib/volunteerSeason';
  import { describeStaffing } from '../../../lib/utils/staffing';
  import { formatRoleScheduleDate, isRoleScheduleInPast } from '../../../lib/utils/timeDisplay';

  export let volunteer;
  /** Called with the shift once it's assigned. */
  export let onAssigned;
  export let onCancel;

  let loading = true;
  let saving = false;
  let error = '';
  let roleId = '';
  let select;

  $: taken = new Set(volunteer.confirmedSignups.map((signup) => signup.role?.id));
  $: choices = $roles.filter((role) =>
    !taken.has(role.id) && !isRoleScheduleInPast(role) && !isArchivedShift(role, $activeRosterYear)
  );

  onMount(loadShifts);

  async function loadShifts() {
    loading = true;
    error = '';
    try {
      await roles.fetchRoles();
    } catch (err) {
      error = `Could not load the shifts: ${err.message}`;
    } finally {
      loading = false;
    }
    setTimeout(() => select?.focus());
  }

  async function assign() {
    const role = choices.find(({ id }) => id === roleId);
    if (!role || saving) return;
    saving = true;
    error = '';
    try {
      await assignVolunteerToShift({ volunteerId: volunteer.id, roleId, phone: volunteer.phone });
      await onAssigned(role);
    } catch (err) {
      error = `Could not assign the shift: ${err.message}`;
      saving = false;
    }
  }
</script>

<form class="assign" on:submit|preventDefault={assign}>
  {#if loading}
    <p class="note" role="status">Loading shifts…</p>
  {:else if choices.length > 0}
    <div class="field">
      <label for="assign-shift-{volunteer.id}">Shift</label>
      <select id="assign-shift-{volunteer.id}" bind:this={select} bind:value={roleId} required disabled={saving}>
        <option value="">Choose a shift</option>
        {#each choices as role (role.id)}
          {@const staffing = describeStaffing(role)}
          <option value={role.id} disabled={staffing.full}>{role.name}, {formatRoleScheduleDate(role, 'short')} · {staffing.label}</option>
        {/each}
      </select>
    </div>
  {:else if !error}
    <p class="note">No other upcoming shifts to assign.</p>
  {/if}
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
  <div class="actions">
    {#if !loading && error && choices.length === 0}
      <button type="button" class="btn" on:click={loadShifts}>Try again</button>
    {:else if choices.length > 0}
      <button type="submit" class="btn btn-primary" disabled={loading || saving || !roleId}>{saving ? 'Assigning…' : 'Assign shift'}</button>
    {/if}
    <button type="button" class="btn" disabled={saving} on:click={onCancel}>Cancel</button>
  </div>
</form>

<style>
  .assign { margin-top: 0.75rem; }
  .assign .actions { padding-top: 0.75rem; }
  .note { margin: 0; color: var(--text-secondary); font-size: 0.9375rem; }
</style>
