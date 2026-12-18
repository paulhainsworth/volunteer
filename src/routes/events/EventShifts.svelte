<script>
  import { createEventDispatcher } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';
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
  let confirmingDelete = null;

  $: teamNames = Object.fromEntries(teams.map((team) => [team.id, team.name]));
  // A team deleted while its shift is open in the form leaves the shift without a team.
  $: if (form.domain_id && !teamNames[form.domain_id]) form.domain_id = '';

  function emptyForm() {
    return { id: null, name: '', event_date: '', start_time: '', end_time: '', location: '', positions_total: 1, domain_id: '', description: '' };
  }

  // Every signup counts, cancelled ones too, because deleting a shift deletes them all.
  const signupCount = (shift) => shift.signups?.length ?? 0;

  function edit(shift) {
    form = {
      id: shift.id,
      name: shift.name,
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
  }

  async function save() {
    if (saving) return;
    formError = '';
    message = '';
    const name = form.name.trim();
    const spots = Number(form.positions_total);
    if (!name) {
      formError = 'Enter a shift name.';
      return;
    }
    if (!Number.isInteger(spots) || spots < 1) {
      formError = 'Enter at least 1 spot.';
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
    saving = true;
    const { error } = form.id
      ? await supabase.from('volunteer_roles').update(values).eq('id', form.id).eq('event_id', eventId)
      : await supabase.from('volunteer_roles').insert({ ...values, event_id: eventId });
    saving = false;
    if (error) {
      formError = 'Could not save the shift. Try again.';
      return;
    }
    message = form.id ? `${name} was updated.` : `${name} was added.`;
    form = emptyForm();
    dispatch('change');
  }

  async function remove(shift) {
    confirmingDelete = null;
    // Deleting a shift deletes its signups, so a shift with signups stays.
    if (signupCount(shift) > 0) {
      message = `${shift.name} has signups, so it can’t be deleted.`;
      return;
    }
    const { error } = await supabase.from('volunteer_roles').delete().eq('id', shift.id).eq('event_id', eventId);
    if (error) {
      message = `Could not delete ${shift.name}. Try again.`;
      return;
    }
    if (form.id === shift.id) form = emptyForm();
    message = `${shift.name} was deleted.`;
    dispatch('change');
  }
</script>

<section aria-labelledby="shifts-heading">
  <h2 id="shifts-heading">Shifts</h2>
  {#if message}<p class="success" role="status">{message}</p>{/if}

  {#if shifts.length === 0}
    <p class="muted">No shifts yet.</p>
  {:else}
    <ul class="rows">
      {#each shifts as shift (shift.id)}
        <li>
          <div>
            <strong>{shift.name}</strong>
            <span class="muted">
              {formatRoleScheduleDate(shift)} · {formatTimeRange(shift)} · {shift.positions_total} {shift.positions_total === 1 ? 'spot' : 'spots'}{#if shift.domain_id && teamNames[shift.domain_id]}{' · '}{teamNames[shift.domain_id]}{/if}{#if signupCount(shift) > 0}{' · '}{signupCount(shift)} {signupCount(shift) === 1 ? 'signup' : 'signups'}{/if}
            </span>
          </div>
          <div class="actions">
            {#if confirmingDelete === shift.id}
              <button type="button" class="btn-danger" on:click={() => remove(shift)}>Confirm delete<span class="visually-hidden"> {shift.name}</span></button>
              <button type="button" class="btn-link" on:click={() => (confirmingDelete = null)}>Keep<span class="visually-hidden"> {shift.name}</span></button>
            {:else}
              <button type="button" class="btn-link" on:click={() => edit(shift)}>Edit<span class="visually-hidden"> {shift.name}</span></button>
              {#if signupCount(shift) === 0}
                <button type="button" class="btn-link danger" on:click={() => (confirmingDelete = shift.id)}>Delete<span class="visually-hidden"> {shift.name}</span></button>
              {/if}
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <form on:submit|preventDefault={save}>
    <fieldset disabled={saving}>
      <legend>{form.id ? 'Edit shift' : 'Add a shift'}</legend>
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
          <label for="shift-spots">Spots</label>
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
      <label for="shift-description">Description (optional)</label>
      <textarea id="shift-description" rows="4" maxlength="5000" bind:value={form.description}></textarea>
      <button class="btn" type="submit">{saving ? 'Saving…' : form.id ? 'Save shift' : 'Add shift'}</button>
      {#if form.id}<button type="button" class="btn-link" on:click={() => (form = emptyForm())}>Cancel</button>{/if}
    </fieldset>
    {#if formError}<p class="error" role="alert">{formError}</p>{/if}
  </form>
</section>
