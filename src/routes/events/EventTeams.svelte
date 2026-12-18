<script>
  import { createEventDispatcher } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';

  /** The event these teams belong to, and its teams as loaded by the event page. */
  export let eventId;
  export let teams = [];

  const dispatch = createEventDispatcher();

  let form = emptyForm();
  let saving = false;
  let formError = '';
  let message = '';
  let confirmingDelete = null;

  function emptyForm() {
    return { id: null, name: '', description: '' };
  }

  function edit(team) {
    form = { id: team.id, name: team.name, description: team.description ?? '' };
    formError = '';
    message = '';
  }

  async function save() {
    if (saving) return;
    formError = '';
    message = '';
    const name = form.name.trim();
    if (!name) {
      formError = 'Enter a team name.';
      return;
    }
    const values = { name, description: form.description.trim() || null };
    saving = true;
    const { error } = form.id
      ? await supabase.from('volunteer_leader_domains').update(values).eq('id', form.id).eq('event_id', eventId)
      : await supabase.from('volunteer_leader_domains').insert({ ...values, event_id: eventId });
    saving = false;
    if (error) {
      formError = error.code === '23505' ? 'Another team in this event already has that name.' : 'Could not save the team. Try again.';
      return;
    }
    message = form.id ? `${name} was updated.` : `${name} was added.`;
    form = emptyForm();
    dispatch('change');
  }

  async function remove(team) {
    const { error } = await supabase.from('volunteer_leader_domains').delete().eq('id', team.id).eq('event_id', eventId);
    confirmingDelete = null;
    if (error) {
      message = `Could not delete ${team.name}. Try again.`;
      return;
    }
    if (form.id === team.id) form = emptyForm();
    message = `${team.name} was deleted. Its shifts no longer have a team.`;
    dispatch('change');
  }
</script>

<section aria-labelledby="teams-heading">
  <h2 id="teams-heading">Teams</h2>
  {#if message}<p class="success" role="status">{message}</p>{/if}

  {#if teams.length === 0}
    <p class="muted">No teams yet.</p>
  {:else}
    <ul class="rows">
      {#each teams as team (team.id)}
        <li>
          <div>
            <strong>{team.name}</strong>
            {#if team.description}<span class="muted">{team.description}</span>{/if}
          </div>
          <div class="actions">
            {#if confirmingDelete === team.id}
              <button type="button" class="btn-danger" on:click={() => remove(team)}>Confirm delete<span class="visually-hidden"> {team.name}</span></button>
              <button type="button" class="btn-link" on:click={() => (confirmingDelete = null)}>Keep<span class="visually-hidden"> {team.name}</span></button>
            {:else}
              <button type="button" class="btn-link" on:click={() => edit(team)}>Edit<span class="visually-hidden"> {team.name}</span></button>
              <button type="button" class="btn-link danger" on:click={() => (confirmingDelete = team.id)}>Delete<span class="visually-hidden"> {team.name}</span></button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <form on:submit|preventDefault={save}>
    <fieldset disabled={saving}>
      <legend>{form.id ? 'Edit team' : 'Add a team'}</legend>
      <label for="team-name">Team name</label>
      <input id="team-name" type="text" maxlength="120" bind:value={form.name} />
      <label for="team-description">Description (optional)</label>
      <input id="team-description" type="text" maxlength="500" bind:value={form.description} />
      <button class="btn" type="submit">{saving ? 'Saving…' : form.id ? 'Save team' : 'Add team'}</button>
      {#if form.id}<button type="button" class="btn-link" on:click={() => (form = emptyForm())}>Cancel</button>{/if}
    </fieldset>
    {#if formError}<p class="error" role="alert">{formError}</p>{/if}
  </form>
</section>
