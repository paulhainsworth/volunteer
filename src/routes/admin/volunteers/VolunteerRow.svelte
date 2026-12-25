<script>
  /**
   * One person on the Users page. Opens in place to their shifts, contact details and access.
   * The page reloads the roster through `onReload` after each change.
   */
  import { tick } from 'svelte';
  import Icon from '../../../lib/components/Icon.svelte';
  import { removeVolunteerFromShift } from '../../../lib/rosterWrites';
  import { confirmAction, notify } from '../../../lib/stores/notifications';
  import { activeRosterYear } from '../../../lib/stores/volunteers';
  import { supabase } from '../../../lib/supabaseClient';
  import { isArchivedShift } from '../../../lib/volunteerSeason';
  import { formatRoleScheduleDate, formatTimeRange, getRoleScheduleSortTime, hasShiftEnded } from '../../../lib/utils/timeDisplay';
  import AssignShiftForm from './AssignShiftForm.svelte';

  export let volunteer;
  export let teamName = '';
  export let isOpen = false;
  /** 'needed', 'signed', 'unsigned', or null when it couldn't be checked. */
  export let waiverStatus = null;
  export let onToggle;
  export let onEdit;
  export let onReload;

  const access = {
    volunteer: { label: 'Volunteer', question: 'They will lose access to the leader and admin pages.' },
    volunteer_leader: { label: 'Leader', question: 'They can manage the shifts they lead.' },
    admin: { label: 'Admin', question: 'They will have full access to every shift, volunteer and setting.' }
  };

  let assigning = false;
  let assignButton;

  $: name = `${volunteer.first_name || ''} ${volunteer.last_name || ''}`.trim() || volunteer.email;
  $: shifts = volunteer.confirmedSignups
    .filter((signup) => signup.role)
    .toSorted((a, b) => getRoleScheduleSortTime(a.role) - getRoleScheduleSortTime(b.role));
  $: isPast = (signup) => isArchivedShift(signup.role, $activeRosterYear) || hasShiftEnded(signup.role);
  $: upcoming = shifts.filter((signup) => !isPast(signup));
  $: past = shifts.filter(isPast).reverse();
  $: signedDate = describeSignedDate(volunteer.waivers);
  $: if (!isOpen) assigning = false;

  function describeSignedDate(waivers) {
    const latest = (waivers ?? []).map((waiver) => waiver.agreed_at).filter(Boolean).sort().at(-1);
    return latest
      ? new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'America/Los_Angeles' }).format(new Date(latest))
      : '';
  }

  function describeWaiver(status, date) {
    if (status === null) return 'Couldn’t be checked';
    if (status === 'signed') return date ? `Signed ${date}` : 'Signed';
    return volunteer.waivers?.length ? 'Needs to sign again' : 'Not signed';
  }

  async function removeShift({ id, role }) {
    const confirmed = await confirmAction({
      title: `Remove ${name} from ${role.name}?`,
      message: `${formatRoleScheduleDate(role, 'long')}. This opens their spot again.`,
      confirmLabel: 'Remove from shift',
      destructive: true
    });
    if (!confirmed) return;
    try {
      await removeVolunteerFromShift(id);
      notify(`${name} is no longer on ${role.name}.`);
      await onReload();
      focusAssign();
    } catch (err) {
      notify(`Could not remove the shift: ${err.message}`, { tone: 'error' });
    }
  }

  async function focusAssign() {
    await tick();
    (assignButton ?? document.getElementById(`person-toggle-${volunteer.id}`))?.focus();
  }

  async function handleAssigned(role) {
    await onReload();
    assigning = false;
    notify(`${name} is on ${role.name}.`);
    focusAssign();
  }

  function cancelAssign() {
    assigning = false;
    focusAssign();
  }

  // The menu keeps showing the saved access until the change is confirmed and saved.
  async function changeAccess(event) {
    const select = event.currentTarget;
    const next = select.value;
    select.value = volunteer.role;
    if (next === volunteer.role) return;
    const { label, question } = access[next];
    const confirmed = await confirmAction({
      title: `Change ${name} to ${label}?`,
      message: question,
      confirmLabel: `Make ${label}`,
      destructive: next === 'admin'
    });
    if (!confirmed) return;
    try {
      const { error } = await supabase.rpc('set_volunteer_profile_role', { p_profile_id: volunteer.id, p_role: next });
      if (error) throw error;
      notify(`${name} is now ${label}. It takes effect the next time they sign in.`);
      await onReload();
    } catch (err) {
      notify(`Could not change access: ${err.message}`, { tone: 'error' });
    }
  }
</script>

<article class="person">
  <h2>
    <button
      type="button"
      id="person-toggle-{volunteer.id}"
      class="toggle"
      aria-expanded={isOpen}
      aria-controls={isOpen ? `person-${volunteer.id}` : undefined}
      on:click={onToggle}
    >
      <span class="who">
        <span class="name">{name}</span>
        {#if volunteer.role !== 'volunteer'}{" "}<span class="access">{access[volunteer.role]?.label ?? volunteer.role}</span>{/if}
        <span class="secondary">{teamName || 'No team or club'}</span>
      </span>
      {#if upcoming.length > 0}
        <span class="shift">
          {upcoming[0].role.name}
          <span class="secondary">{formatRoleScheduleDate(upcoming[0].role, 'short')}{upcoming.length > 1 ? ` · ${upcoming.length - 1} more` : ''}</span>
        </span>
      {:else if past.length > 0}
        <span class="shift">
          {past[0].role.name}
          <span class="secondary">Finished {formatRoleScheduleDate(past[0].role, 'long')}</span>
        </span>
      {:else}
        <span class="shift none">No shift yet</span>
      {/if}
      <span class="waiver">{#if waiverStatus === 'needed'}Waiver needed{/if}</span>
      <span class="chevron"><Icon name="chevron" /></span>
    </button>
  </h2>

  {#if isOpen}
    <div class="body" id="person-{volunteer.id}">
      <section aria-label="Shifts">
        <h3>Shifts{#if volunteer.totalHours > 0}{" · "}{volunteer.totalHours} {volunteer.totalHours === 1 ? 'hour' : 'hours'}{/if}</h3>
        {#if shifts.length === 0}<p class="note">No shift yet.</p>{/if}
        {#each [{ label: '', signups: upcoming }, { label: 'Past shifts', signups: past }] as group (group.label)}
          {#if group.signups.length > 0}
            {#if group.label}<h4>{group.label}</h4>{/if}
            <ul aria-label={group.label || 'Upcoming shifts'}>
              {#each group.signups as signup (signup.id)}
                <li>
                  <span>
                    {signup.role.name}
                    <span class="secondary">{formatRoleScheduleDate(signup.role, 'long')} · {formatTimeRange(signup.role)}</span>
                  </span>
                  <button type="button" class="remove" aria-label="Remove from {signup.role.name}" on:click={() => removeShift(signup)}>Remove</button>
                </li>
              {/each}
            </ul>
          {/if}
        {/each}
        {#if assigning}
          <AssignShiftForm {volunteer} onAssigned={handleAssigned} onCancel={cancelAssign} />
        {:else}
          <button type="button" class="btn assign" bind:this={assignButton} on:click={() => (assigning = true)}><Icon name="plus" />Assign a shift</button>
        {/if}
      </section>

      <section aria-label="Contact">
        <h3>Contact</h3>
        <dl>
          <dt>Email</dt>
          <dd><a href="mailto:{volunteer.email}">{volunteer.email}</a></dd>
          <dt>Phone</dt>
          <dd>{#if volunteer.phone}<a href="tel:{volunteer.phone}">{volunteer.phone}</a>{:else}None on file{/if}</dd>
          <dt>Emergency</dt>
          <dd>
            {#if volunteer.emergency_contact_name || volunteer.emergency_contact_phone}
              {volunteer.emergency_contact_name || 'No name'}{volunteer.emergency_contact_relationship ? ` (${volunteer.emergency_contact_relationship})` : ''}
              {#if volunteer.emergency_contact_phone}<a class="own-line" href="tel:{volunteer.emergency_contact_phone}">{volunteer.emergency_contact_phone}</a>{/if}
            {:else}None on file{/if}
          </dd>
          <dt>Waiver</dt>
          <dd>{describeWaiver(waiverStatus, signedDate)}</dd>
        </dl>
        <div class="field">
          <label for="access-{volunteer.id}">Access</label>
          <select id="access-{volunteer.id}" value={volunteer.role} on:change={changeAccess}>
            {#each Object.entries(access) as [id, { label }] (id)}<option value={id}>{label}</option>{/each}
          </select>
        </div>
      </section>

      <div class="actions">
        <button type="button" class="btn" on:click={onEdit}>Edit details</button>
        {#if waiverStatus === 'needed'}
          <a class="btn" href="#/admin/communications?recipient=waiver_unsigned&volunteer={encodeURIComponent(volunteer.id)}">Send waiver reminder</a>
        {/if}
      </div>
    </div>
  {/if}
</article>

<style>
  .person + :global(.person) { border-top: 1px solid var(--border-color); }
  h2, h3, h4 { margin: 0; font-size: 1rem; }
  .toggle {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.3fr) 7.5rem auto;
    gap: 0.25rem 1.25rem;
    align-items: center;
    width: 100%;
    padding: 0.875rem 1.25rem;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text-primary);
    font-size: 0.9375rem;
    font-weight: 400;
    line-height: 1.4;
    text-align: left;
  }
  /* The shared press effect would shift a full-width row. */
  .toggle:active { transform: none; }
  .who, .shift { min-width: 0; overflow-wrap: anywhere; }
  .name { font-size: 1.125rem; font-weight: 600; }
  .access { display: inline-block; margin-left: 0.25rem; padding: 0 0.5rem; border-radius: var(--radius-sm); background: var(--bg-tertiary); font-size: 0.875rem; font-weight: 600; }
  .secondary { display: block; color: var(--text-secondary); font-size: 0.9375rem; font-weight: 400; }
  .none { color: var(--text-secondary); }
  .waiver { color: var(--warning-text); font-weight: 600; text-align: right; white-space: nowrap; }
  .chevron { display: flex; color: var(--text-secondary); font-size: 1.125rem; transition: transform 150ms var(--ease-out); }
  .toggle[aria-expanded='true'] .chevron { transform: rotate(180deg); }

  .body { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 0 2rem; padding: 0 1.25rem 1.25rem; font-size: 0.9375rem; }
  section { border-top: 1px solid var(--border-color); }
  h3, h4 { padding: var(--spacing-md) 0 var(--spacing-sm); font-size: 0.9375rem; font-weight: 600; }
  .note { margin: 0; color: var(--text-secondary); font-size: 0.9375rem; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.375rem 0; border-top: 1px solid var(--border-color); line-height: 1.4; }
  li > span { min-width: 0; overflow-wrap: anywhere; }
  .remove { min-height: 44px; padding: 0 var(--spacing-xs); border: 0; background: none; color: var(--danger-text); font-size: 0.9375rem; font-weight: 600; }
  .assign { margin-top: 0.75rem; }

  dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--spacing-xs) var(--spacing-md); margin: 0 0 var(--spacing-md); }
  dt { color: var(--text-secondary); }
  dd { margin: 0; overflow-wrap: anywhere; }
  dd .own-line { display: block; }
  .actions { grid-column: 1 / -1; margin-top: var(--spacing-md); border-top: 1px solid var(--border-color); }

  @media (hover: hover) and (pointer: fine) {
    .toggle:hover .name { color: var(--primary-color); }
    .remove:hover { text-decoration: underline; }
  }
  @media (prefers-reduced-motion: reduce) {
    .chevron { transition: none; }
  }
  @media (max-width: 640px) {
    .toggle { grid-template-columns: minmax(0, 1fr) auto; padding: 0.875rem var(--spacing-md); }
    .shift { grid-row: 2; grid-column: 1 / -1; }
    .waiver { grid-row: 3; text-align: left; }
    .waiver:empty { display: none; }
    .body { grid-template-columns: minmax(0, 1fr); padding: 0 var(--spacing-md) var(--spacing-md); }
    section + section { margin-top: 1.25rem; }
  }
</style>
