<script>
  import { createEventDispatcher, tick } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';
  import { confirmDiscard } from '../../lib/stores/notifications';
  import { focusAfterUpdate, neighborOf } from '../../lib/focus';

  /** The event these teams belong to, and its teams as loaded by the event page. */
  export let eventId;
  export let teams = [];

  const dispatch = createEventDispatcher();

  let form = emptyForm();
  let saving = false;
  let formError = '';
  let message = '';
  let messageFailed = false;
  /** Where the message shows: a team’s ID, 'form' for the add form, or '' above the list. */
  let messageAt = '';
  // What was typed in the add form, kept while a team is edited in its row.
  let addDraft = null;
  // The row's values when its form opened, to tell whether closing it would lose changes.
  let original = '';
  // The row to focus again if reloading the list moves it.
  let returnFocusTo = null;
  let confirmingDelete = null;

  // The team being edited was deleted somewhere else, so its row and form are gone.
  $: if (form.id && !teams.some((team) => team.id === form.id)) closeEdit();
  $: restoreFocus(teams);

  function emptyForm() {
    return { id: null, name: '', description: '' };
  }

  async function edit(team) {
    if (saving) return;
    if (form.id && JSON.stringify(form) !== original && !(await confirmDiscard())) return;
    if (!form.id) addDraft = form;
    returnFocusTo = null;
    form = { id: team.id, name: team.name, description: team.description ?? '' };
    formError = '';
    message = '';
    messageFailed = false;
    original = JSON.stringify(form);
    await tick();
    document.getElementById('team-name')?.focus();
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
    document.getElementById(`edit-team-${id}`)?.focus();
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
      await tick();
      document.getElementById('team-name')?.focus();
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
      form = emptyForm();
    }
    dispatch('change');
  }

  function askRemove(team) {
    confirmingDelete = team.id;
    return focusAfterUpdate(`keep-team-${team.id}`);
  }

  function keep(team) {
    confirmingDelete = null;
    return focusAfterUpdate(`delete-team-${team.id}`);
  }

  async function remove(team) {
    message = '';
    messageFailed = false;
    const next = neighborOf(teams, team);
    const { error } = await supabase.from('volunteer_leader_domains').delete().eq('id', team.id).eq('event_id', eventId);
    confirmingDelete = null;
    if (error) {
      messageAt = team.id;
      messageFailed = true;
      message = `Could not delete ${team.name}. Try again.`;
      await focusAfterUpdate(`delete-team-${team.id}`);
      return;
    }
    messageAt = '';
    message = `${team.name} was deleted. Its shifts no longer have a team.`;
    dispatch('change');
    await focusAfterUpdate(next && `edit-team-${next.id}`, 'teams-message');
  }
</script>

<!-- One form at a time: in the row being edited, or under the list to add. -->
{#snippet teamForm()}
  <form on:submit|preventDefault={save}>
    <fieldset disabled={saving}>
      <legend>{form.id ? `Edit ${teams.find((team) => team.id === form.id)?.name}` : 'Add a team'}</legend>
      <label for="team-name">Team name</label>
      <input id="team-name" type="text" maxlength="120" bind:value={form.name} />
      <label for="team-description">Description (optional)</label>
      <input id="team-description" type="text" maxlength="500" bind:value={form.description} />
      <button class="btn" type="submit">{saving ? 'Saving…' : form.id ? 'Save team' : 'Add team'}</button>
      {#if form.id}<button type="button" class="btn-link" on:click={cancelEdit}>Cancel</button>{/if}
    </fieldset>
    {#if formError}<p class="error" role="alert">{formError}</p>{/if}
  </form>
{/snippet}

<section aria-labelledby="teams-heading">
  <button type="button" class="btn-link flush" id="teams-back" on:click={() => dispatch('close')}>Back to shifts</button>
  <h2 id="teams-heading">Teams</h2>
  <p class="muted">Teams group your shifts. Each one can have its own leader.</p>
  {#if message && !messageAt}<p class="success" id="teams-message" role="status" tabindex="-1">{message}</p>{/if}

  {#if teams.length === 0}
    <p class="muted">No teams yet.</p>
  {:else}
    <ul class="rows">
      {#each teams as team (team.id)}
        <li>
          {#if form.id === team.id}
            {@render teamForm()}
          {:else}
            <div>
              <strong>{team.name}</strong>
              {#if team.description}<span class="muted">{team.description}</span>{/if}
            </div>
            <div class="actions">
              {#if confirmingDelete === team.id}
                <button type="button" class="btn-danger" on:click={() => remove(team)}>Confirm delete<span class="visually-hidden"> {team.name}</span></button>
                <button type="button" class="btn-link" id="keep-team-{team.id}" on:click={() => keep(team)}>Keep<span class="visually-hidden"> {team.name}</span></button>
              {:else}
                <button type="button" id="edit-team-{team.id}" class="btn-link" on:click={() => edit(team)}>Edit<span class="visually-hidden"> {team.name}</span></button>
                <button type="button" class="btn-link danger" id="delete-team-{team.id}" on:click={() => askRemove(team)}>Delete<span class="visually-hidden"> {team.name}</span></button>
              {/if}
            </div>
            {#if message && messageAt === team.id}<p class={messageFailed ? 'error' : 'success'} role={messageFailed ? 'alert' : 'status'}>{message}</p>{/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if !form.id}
    {@render teamForm()}
    {#if message && messageAt === 'form'}<p class="success" role="status">{message}</p>{/if}
  {/if}
</section>
