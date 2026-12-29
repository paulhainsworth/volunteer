<script>
  import ShiftSuitability from '../../lib/components/ShiftSuitability.svelte';
  import { createEventDispatcher, tick } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';
  import { confirmDiscard } from '../../lib/stores/notifications';
  import { focusAfterUpdate, neighborOf } from '../../lib/focus';
  import { addDays, confirmedSignups } from '../../lib/eventSetup';
  import { formatRoleScheduleDate, formatTimeRange } from '../../lib/utils/timeDisplay';

  /** The event these shifts belong to, its shifts and its teams, as loaded by the event page. */
  export let eventId;
  export let shifts = [];
  export let teams = [];

  const dispatch = createEventDispatcher();

  let form = emptyForm();
  let saving = false;
  let formError = '';
  let message = '';
  let messageFailed = false;
  /** Where the message shows: a shift’s ID, 'form' for the add form, or '' above the list. */
  let messageAt = '';
  // What was typed in the add form, kept while a shift is edited in its row.
  let addDraft = null;
  // The row's values when its form opened, to tell whether closing it would lose changes.
  let original = '';
  // The row to focus again if reloading the list moves it.
  let returnFocusTo = null;
  let adding = false;
  let search = '';
  let confirmingDelete = null;

  $: words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // A row being edited, or showing its saved message, stays in view whatever the search says.
  $: shown = shifts.filter((shift) => shift.id === form.id || (message && shift.id === messageAt)
    || words.every((word) => [shift.name, shift.location, teamNames[shift.domain_id]].join(' ').toLowerCase().includes(word)));
  $: groups = groupByDay(shown);
  $: teamNames = Object.fromEntries(teams.map((team) => [team.id, team.name]));
  // A team deleted while its shift is open in the form leaves the shift without a team.
  $: if (form.domain_id && !teamNames[form.domain_id]) form.domain_id = '';

  // The shift being edited was deleted somewhere else, so its row and form are gone.
  $: if (form.id && !shifts.some((shift) => shift.id === form.id)) closeEdit();
  $: restoreFocus(shifts);

  function emptyForm() {
    return { id: null, public_title: '', requirements: '', first_time_friendly: false, name: '', event_date: '', start_time: '', end_time: '', location: '', positions_total: 1, domain_id: '', description: '' };
  }

  /** Moves the dates in the open form and the kept draft after the race day moved every saved shift. */
  export function moveOpenForms(days) {
    const move = (values) => (/^\d{4}-/.test(values?.event_date ?? '') ? { ...values, event_date: addDays(values.event_date, days) } : values);
    form = move(form);
    addDraft = move(addDraft);
    if (form.id) original = JSON.stringify(move(JSON.parse(original)));
  }

  // The page loads shifts in date order, so the days come out in order too.
  function groupByDay(list) {
    const days = new Map();
    for (const shift of list) {
      const key = shift.event_date ?? shift.completion_month ?? '';
      if (!days.has(key)) days.set(key, { key, label: key ? formatRoleScheduleDate(shift) : 'No date yet', shifts: [] });
      days.get(key).shifts.push(shift);
    }
    return [...days.values()];
  }

  async function openAdd() {
    if (form.id) {
      if (saving || (JSON.stringify(form) !== original && !(await confirmDiscard()))) return;
      closeEdit();
    }
    message = '';
    messageFailed = false;
    adding = true;
    await tick();
    document.getElementById('shift-name')?.focus();
  }

  async function cancelAdd() {
    adding = false;
    form = emptyForm();
    formError = '';
    await tick();
    document.getElementById('add-shift')?.focus();
  }

  // Every signup counts, cancelled ones too, because deleting a shift deletes them all.
  const signupCount = (shift) => shift.signups?.length ?? 0;

  async function edit(shift) {
    if (saving) return;
    if (form.id && JSON.stringify(form) !== original && !(await confirmDiscard())) return;
    if (!form.id) addDraft = form;
    returnFocusTo = null;
    form = {
      id: shift.id,
      name: shift.name,
      public_title: shift.public_title || '',
      requirements: shift.requirements || '',
      first_time_friendly: shift.first_time_friendly === true,
      leader: shift.leader,
      event_date: shift.event_date ?? '',
      start_time: shift.start_time?.slice(0, 5) ?? '',
      end_time: shift.end_time?.slice(0, 5) ?? '',
      location: shift.location ?? '',
      positions_total: shift.positions_total ?? 1,
      domain_id: shift.domain_id ?? '',
      description: shift.description ?? '',
    };
    formError = '';
    message = '';
    messageFailed = false;
    original = JSON.stringify(form);
    await tick();
    document.getElementById('shift-name')?.focus();
  }

  function closeEdit() {
    form = addDraft ?? emptyForm();
    addDraft = null;
    formError = '';
  }

  async function cancelEdit() {
    const id = form.id;
    closeEdit();
    await focusEditButton(id);
  }

  async function focusEditButton(id) {
    await tick();
    document.getElementById(`edit-shift-${id}`)?.focus();
  }

  async function restoreFocus() {
    const id = returnFocusTo;
    returnFocusTo = null;
    if (!id) return;
    await tick();
    if (document.activeElement === document.body) focusEditButton(id);
  }

  async function save() {
    if (saving) return;
    formError = '';
    message = '';
    messageFailed = false;
    const name = form.name.trim();
    const spots = Number(form.positions_total);
    if (!name) {
      formError = 'Enter a shift name.';
      return;
    }
    if (!Number.isInteger(spots) || spots < 1) {
      formError = 'Enter at least 1 person.';
      return;
    }
    if (form.start_time && form.end_time && form.end_time <= form.start_time) {
      formError = 'The end time must be after the start time.';
      return;
    }
    const values = {
      name,
      event_date: form.event_date || null,
      start_time: form.start_time || null,
      end_time: form.end_time || null,
      location: form.location.trim() || null,
      positions_total: spots,
      domain_id: form.domain_id || null,
      description: form.description.trim() || null,
    };
    const initial = form.id ? JSON.parse(original) : {};
    for (const key of ['public_title', 'requirements', 'first_time_friendly']) {
      if (form[key] || initial[key]) values[key] = form[key];
    }
    // An unchanged date isn't sent, because the race day may have moved the shift since the form opened.
    if (form.id && form.event_date === JSON.parse(original).event_date) delete values.event_date;
    saving = true;
    const { error } = form.id
      ? await supabase.from('volunteer_roles').update(values).eq('id', form.id).eq('event_id', eventId)
      : await supabase.from('volunteer_roles').insert({ ...values, event_id: eventId });
    saving = false;
    if (error) {
      formError = 'Could not save the shift. Try again.';
      await tick();
      document.getElementById('shift-name')?.focus();
      return;
    }
    if (form.id) {
      message = `${name} was updated.`;
      messageAt = form.id;
      const id = form.id;
      closeEdit();
      await focusEditButton(id);
      returnFocusTo = id;
    } else {
      message = `${name} was added.`;
      messageAt = 'form';
      cancelAdd();
    }
    dispatch('change');
  }

  function askRemove(shift) {
    confirmingDelete = shift.id;
    return focusAfterUpdate(`keep-shift-${shift.id}`);
  }

  function keep(shift) {
    confirmingDelete = null;
    return focusAfterUpdate(`delete-shift-${shift.id}`);
  }

  async function remove(shift) {
    message = '';
    messageFailed = false;
    const next = neighborOf(groups.flatMap((day) => day.shifts), shift);
    confirmingDelete = null;
    // Deleting a shift deletes its signups, so a shift with signups stays.
    if (signupCount(shift) > 0) {
      messageAt = shift.id;
      messageFailed = true;
      message = `${shift.name} has signups, so it can’t be deleted.`;
      await focusAfterUpdate(`delete-shift-${shift.id}`, `edit-shift-${shift.id}`);
      return;
    }
    const { error } = await supabase.from('volunteer_roles').delete().eq('id', shift.id).eq('event_id', eventId);
    if (error) {
      messageAt = shift.id;
      messageFailed = true;
      message = `Could not delete ${shift.name}. Try again.`;
      await focusAfterUpdate(`delete-shift-${shift.id}`);
      return;
    }
    messageAt = '';
    message = `${shift.name} was deleted.`;
    dispatch('change');
    await focusAfterUpdate(next && `edit-shift-${next.id}`, 'shifts-message');
  }
</script>

<!-- One form at a time: in the row being edited, or above the list to add. -->
{#snippet shiftForm()}
  <form on:submit|preventDefault={save}>
    <fieldset disabled={saving}>
      <legend>{form.id ? `Edit ${shifts.find((shift) => shift.id === form.id)?.name}` : 'Add a shift'}</legend>
      <label for="shift-name">Shift name</label>
      <input id="shift-name" type="text" maxlength="200" bind:value={form.name} />
      <div class="fields">
        <div>
          <label for="shift-date">Date (optional)</label>
          <input id="shift-date" type="date" bind:value={form.event_date} />
        </div>
        <div>
          <label for="shift-start">Start time</label>
          <input id="shift-start" type="time" bind:value={form.start_time} />
        </div>
        <div>
          <label for="shift-end">End time</label>
          <input id="shift-end" type="time" bind:value={form.end_time} />
        </div>
        <div>
          <label for="shift-spots">People needed</label>
          <input id="shift-spots" type="number" min="1" step="1" bind:value={form.positions_total} />
        </div>
      </div>
      <label for="shift-location">Location (optional)</label>
      <input id="shift-location" type="text" maxlength="300" bind:value={form.location} />
      <label for="shift-team">Team</label>
      <select id="shift-team" bind:value={form.domain_id}>
        <option value="">No team</option>
        {#each teams as team (team.id)}<option value={team.id}>{team.name}</option>{/each}
      </select>
      <ShiftSuitability bind:form {teams} disabled={saving} />
      <label for="shift-description">Description (optional)</label>
      <textarea id="shift-description" rows="4" maxlength="5000" bind:value={form.description}></textarea>
      <button class="btn" type="submit">{saving ? 'Saving…' : form.id ? 'Save shift' : 'Add shift'}</button>
      <button type="button" class="btn-link" on:click={form.id ? cancelEdit : cancelAdd}>Cancel</button>
    </fieldset>
    {#if formError}<p class="error" role="alert">{formError}</p>{/if}
  </form>
{/snippet}

<section aria-labelledby="shifts-heading">
  <h2 id="shifts-heading">Shifts</h2>
  <p class="muted">
    {shifts.length
      ? `${shifts.length} ${shifts.length === 1 ? 'shift' : 'shifts'} in ${teams.length} ${teams.length === 1 ? 'team' : 'teams'}.`
      : 'No shifts yet. Add the first one you need people for.'}
  </p>
  <div class="tools">
    {#if shifts.length > 7}<input type="search" aria-label="Find a shift" placeholder="Find a shift" bind:value={search} />{/if}
    <button type="button" class="btn" id="add-shift" on:click={openAdd}>Add a shift</button>
    <button type="button" class="btn-secondary" id="edit-teams" on:click={() => dispatch('teams')}>Edit teams</button>
  </div>
  {#if message && (!messageAt || messageAt === 'form')}<p class="success" id="shifts-message" role="status" tabindex="-1">{message}</p>{/if}
  {#if adding && !form.id}<div class="add">{@render shiftForm()}</div>{/if}

  {#each groups as day (day.key)}
    <h3>{day.label}</h3>
    <ul class="rows">
      {#each day.shifts as shift (shift.id)}
        <li>
          {#if form.id === shift.id}
            {@render shiftForm()}
          {:else}
            <div>
              <strong>{shift.name}</strong>
              <span class="muted">
                {formatTimeRange(shift)}{#if shift.domain_id && teamNames[shift.domain_id]}{' · '}{teamNames[shift.domain_id]}{/if}{' · '}{shift.positions_total} {shift.positions_total === 1 ? 'person' : 'people'} needed{#if confirmedSignups(shift).length}{' · '}{confirmedSignups(shift).length} signed up{:else if signupCount(shift) > 0}{' · '}has past signups, so it can’t be deleted{/if}
              </span>
            </div>
            <div class="actions">
              {#if confirmingDelete === shift.id}
                <button type="button" class="btn-danger" on:click={() => remove(shift)}>Confirm delete<span class="visually-hidden"> {shift.name}</span></button>
                <button type="button" class="btn-link" id="keep-shift-{shift.id}" on:click={() => keep(shift)}>Keep<span class="visually-hidden"> {shift.name}</span></button>
              {:else}
                <button type="button" id="edit-shift-{shift.id}" class="btn-link" on:click={() => edit(shift)}>Edit<span class="visually-hidden"> {shift.name}</span></button>
                {#if signupCount(shift) === 0}
                  <button type="button" class="btn-link danger" id="delete-shift-{shift.id}" on:click={() => askRemove(shift)}>Delete<span class="visually-hidden"> {shift.name}</span></button>
                {/if}
              {/if}
            </div>
            {#if message && messageAt === shift.id}<p class={messageFailed ? 'error' : 'success'} role={messageFailed ? 'alert' : 'status'}>{message}</p>{/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/each}
  {#if words.length && !shown.length}<p class="muted">No shift matches “{search.trim()}”.</p>{/if}
</section>

<style>
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  .tools input[type='search'] {
    flex: 1 1 14rem;
    max-width: 20rem;
    margin: 0;
  }

  .add {
    margin-top: 1rem;
    padding: 1.25rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
  }

  h3 {
    margin: 1.5rem 0 0.75rem;
    font-size: 1.25rem;
    line-height: 1.2;
  }

  @media (max-width: 640px) {
    .tools input[type='search'] {
      flex-basis: 100%;
      max-width: none;
    }

    .tools button {
      flex: 1;
    }
  }
</style>
