<script>
  import { onMount } from 'svelte';
  import { replace } from 'svelte-spa-router';
  import { auth } from '../../lib/stores/auth';
  import { supabase } from '../../lib/supabaseClient';
  import { getEdgeInvokeErrorMessage } from '../../lib/edgeFunctionError';
  import { focusAfterUpdate } from '../../lib/focus';
  import { BERKELEY_OMNIUM_EVENT_ID, eventSlug, ownerInviteEmail } from '../../lib/events';

  let events = [];
  let loading = true;
  let loadError = '';

  let newEvent = { name: '', slug: '', copyTemplate: true };
  let slugEdited = false;
  let creating = false;
  let createError = '';

  // One add-owner form per event, keyed by event id.
  let ownerForms = {};
  let notice = '';
  let noticeFailed = false;
  let copyingEventId = null;

  // The draft being deleted: asked about first, then removed.
  let confirmingDeleteId = null;
  let deleting = false;
  let deleteError = '';

  onMount(async () => {
    const session = await auth.ensureAdminRouteReady();
    if (!session.isAdmin) {
      replace('/volunteer');
      return;
    }
    await loadEvents();
  });

  async function loadEvents() {
    loading = true;
    loadError = '';
    const { data, error } = await supabase
      .from('events')
      .select('id, slug, name, status, domain, domain_status, event_owners(profile_id, profiles(first_name, last_name, email)), volunteer_roles(count), volunteer_leader_domains(count)')
      .order('created_at', { ascending: true });
    if (error) {
      loadError = 'Could not load events. Try again.';
    } else {
      events = data;
      for (const event of data) ownerForms[event.id] ??= emptyOwnerForm();
    }
    loading = false;
  }

  function emptyOwnerForm() {
    return { first_name: '', last_name: '', email: '', sendInvite: false, saving: false, error: '' };
  }

  $: if (!slugEdited) newEvent.slug = eventSlug(newEvent.name);

  function showNotice(text, failed = false) {
    notice = text;
    noticeFailed = failed;
  }

  async function createEvent() {
    if (creating) return;
    createError = '';
    const name = newEvent.name.trim();
    const slug = newEvent.slug.trim();
    if (!name || !slug || slug !== eventSlug(slug)) {
      createError = 'Enter a name and a short name of lowercase letters, numbers and dashes.';
      return;
    }
    creating = true;
    const { data: created, error } = await supabase.from('events').insert({ name, slug }).select('id').single();
    if (error) {
      creating = false;
      createError = error.code === '23505' ? 'That short name is already used by another event.' : 'Could not create the event. Try again.';
      return;
    }
    showNotice(`${name} was created as a draft.`);
    if (newEvent.copyTemplate) notice += ' ' + (await copyTemplate(created.id, 'it')).text;
    creating = false;
    newEvent = { name: '', slug: '', copyTemplate: true };
    slugEdited = false;
    await loadEvents();
  }

  // Copies Berkeley Omnium's teams and current-season shifts into an empty draft event.
  async function copyTemplate(eventId, target) {
    const { data, error } = await supabase.rpc('copy_event_template', { p_event_id: eventId });
    if (error) return { failed: true, text: `Berkeley Omnium’s shifts and teams could not be copied into ${target}; use the copy button on the event to try again.` };
    return { failed: false, text: `Berkeley Omnium’s ${data.shifts} shifts and ${data.teams} teams were copied into ${target}, with no leaders yet.` };
  }

  async function copyIntoEvent(event) {
    if (copyingEventId) return;
    copyingEventId = event.id;
    showNotice('');
    const copied = await copyTemplate(event.id, event.name);
    showNotice(copied.text, copied.failed);
    copyingEventId = null;
    await loadEvents();
  }

  const countOf = (rows) => rows?.[0]?.count ?? 0;
  const counted = (rows, word) => `${countOf(rows)} ${word}${countOf(rows) === 1 ? '' : 's'}`;
  const canCopyInto = (event) =>
    event.id !== BERKELEY_OMNIUM_EVENT_ID && event.status === 'draft'
    && countOf(event.volunteer_roles) === 0 && countOf(event.volunteer_leader_domains) === 0;

  const DELETE_REFUSED = {
    not_draft: 'Signups are open for this event. Close them before you delete it.',
    has_domain: 'Disconnect this event’s web address before you delete it.',
    has_volunteers: 'Volunteers have signed up for this event, so it can’t be deleted.',
  };

  function askDelete(event) {
    deleteError = '';
    confirmingDeleteId = event.id;
    return focusAfterUpdate(`delete-keep-${event.id}`);
  }

  function keepEvent(event) {
    confirmingDeleteId = null;
    return focusAfterUpdate(`delete-ask-${event.id}`);
  }

  async function deleteEvent(event) {
    if (deleting) return;
    deleting = true;
    deleteError = '';
    const { error } = await supabase.rpc('delete_draft_event', { p_event_id: event.id });
    deleting = false;
    if (error) {
      deleteError = DELETE_REFUSED[error.hint] ?? 'Could not delete the event. Try again.';
      await focusAfterUpdate(`delete-confirm-${event.id}`);
      return;
    }
    confirmingDeleteId = null;
    showNotice(`${event.name} was deleted.`);
    await loadEvents();
    await focusAfterUpdate('events-notice');
  }

  async function addOwner(event) {
    const form = ownerForms[event.id];
    if (form.saving) return;
    form.error = '';
    if (!form.first_name.trim() || !form.last_name.trim() || !form.email.trim()) {
      form.error = 'Enter a first name, last name and email address.';
      ownerForms = ownerForms;
      return;
    }
    form.saving = true;
    ownerForms = ownerForms;
    const { data, error } = await supabase.functions.invoke('add-event-owner', {
      body: { eventId: event.id, first_name: form.first_name.trim(), last_name: form.last_name.trim(), email: form.email.trim() },
    });
    if (error || data?.error) {
      form.error = await getEdgeInvokeErrorMessage(data, error, 'Could not add the owner. Try again.');
      form.saving = false;
      ownerForms = ownerForms;
      return;
    }
    const ownerName = `${form.first_name.trim()} ${form.last_name.trim()}`;
    showNotice(data.alreadyOwner ? `${ownerName} already owns ${event.name}.` : `${ownerName} now owns ${event.name}.`);
    if (form.sendInvite && !data.alreadyOwner) {
      const mail = ownerInviteEmail({ eventName: event.name, firstName: form.first_name.trim(), loginUrl: `${window.location.origin}/#/auth/login` });
      const sent = await supabase.functions.invoke('send-email', { body: { to: form.email.trim(), ...mail } });
      notice += sent.error || sent.data?.error ? ' The invitation email could not be sent; try again later.' : ' An invitation email is on its way.';
    }
    ownerForms[event.id] = emptyOwnerForm();
    await loadEvents();
  }

  async function removeOwner(event, owner) {
    showNotice('');
    const { error } = await supabase
      .from('event_owners')
      .delete()
      .eq('event_id', event.id)
      .eq('profile_id', owner.profile_id);
    if (error) {
      showNotice('Could not remove the owner. Try again.', true);
      return;
    }
    showNotice(`${ownerLabel(owner)} no longer owns ${event.name}.`);
    await loadEvents();
  }

  function ownerLabel(owner) {
    const name = [owner.profiles?.first_name, owner.profiles?.last_name].filter(Boolean).join(' ');
    return name || owner.profiles?.email || 'This person';
  }
</script>

<div class="admin-events">
  <h1>Events</h1>
  <p class="intro">Each event has owners who will run it. Only administrators can create events and choose their owners.</p>

  {#if notice}<p class={noticeFailed ? 'error' : 'success'} id="events-notice" role={noticeFailed ? 'alert' : 'status'} tabindex="-1">{notice}</p>{/if}

  {#if loading}
    <p role="status">Loading events…</p>
  {:else if loadError}
    <p class="error" role="alert">{loadError}</p>
    <button type="button" class="btn" on:click={loadEvents}>Retry</button>
  {:else}
    <ul class="event-list">
      {#each events as event (event.id)}
        <li class="event-card">
          <div class="event-heading">
            <h2>{event.name}</h2>
            <span class="status" class:live={event.status === 'live'}>{event.status === 'live' ? 'Live' : 'Draft'}</span>
          </div>
          <p class="slug">Short name: <code>{event.slug}</code> · <a href={`#/events/${event.id}`}>Manage<span class="visually-hidden"> {event.name}</span></a></p>
          <p class="muted">{counted(event.volunteer_roles, 'shift')} · {counted(event.volunteer_leader_domains, 'team')}{#if event.domain}{' · '}{event.domain} ({event.domain_status === 'connected' ? 'connected' : 'waiting for DNS'}){/if}</p>
          {#if canCopyInto(event)}
            <button type="button" class="btn" disabled={copyingEventId === event.id} on:click={() => copyIntoEvent(event)}>
              {copyingEventId === event.id ? 'Copying…' : 'Copy Berkeley Omnium’s shifts and teams'}
            </button>
          {/if}

          <h3>Owners</h3>
          {#if event.event_owners.length === 0}
            <p class="muted">No owners yet.</p>
          {:else}
            <ul class="owners">
              {#each event.event_owners as owner (owner.profile_id)}
                <li>
                  <span>{ownerLabel(owner)}{#if owner.profiles?.email}<span class="muted">{' · '}{owner.profiles.email}</span>{/if}</span>
                  <button type="button" class="btn-link" on:click={() => removeOwner(event, owner)}>Remove<span class="visually-hidden"> {ownerLabel(owner)}</span></button>
                </li>
              {/each}
            </ul>
          {/if}

          {#if ownerForms[event.id]}
            <form class="owner-form" on:submit|preventDefault={() => addOwner(event)}>
              <fieldset disabled={ownerForms[event.id].saving}>
                <legend>Add an owner to {event.name}</legend>
                <div class="fields">
                  <label>First name<input type="text" autocomplete="off" bind:value={ownerForms[event.id].first_name} /></label>
                  <label>Last name<input type="text" autocomplete="off" bind:value={ownerForms[event.id].last_name} /></label>
                  <label>Email<input type="email" autocomplete="off" bind:value={ownerForms[event.id].email} /></label>
                </div>
                <label class="check"><input type="checkbox" bind:checked={ownerForms[event.id].sendInvite} /> Email them an invitation now</label>
                <button class="btn" type="submit">{ownerForms[event.id].saving ? 'Adding…' : 'Add owner'}</button>
              </fieldset>
              {#if ownerForms[event.id].error}<p class="error" role="alert">{ownerForms[event.id].error}</p>{/if}
            </form>
          {/if}

          {#if event.status === 'draft' && event.id !== BERKELEY_OMNIUM_EVENT_ID}
            <div class="delete">
              {#if confirmingDeleteId === event.id}
                <p id="delete-{event.id}">Delete {event.name}? Its shifts, teams and waiver are deleted too. You can’t undo this.</p>
                <button type="button" class="btn danger" id="delete-confirm-{event.id}" aria-describedby="delete-{event.id}" disabled={deleting} on:click={() => deleteEvent(event)}>
                  {deleting ? 'Deleting…' : 'Yes, delete it'}
                </button>
                <button type="button" class="btn-link keep" id="delete-keep-{event.id}" aria-describedby="delete-{event.id}" disabled={deleting} on:click={() => keepEvent(event)}>Keep it</button>
                {#if deleteError}<p class="error" role="alert">{deleteError}</p>{/if}
              {:else}
                <button type="button" class="btn-link flush" id="delete-ask-{event.id}" on:click={() => askDelete(event)}>Delete this draft<span class="visually-hidden">: {event.name}</span></button>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>

    <form class="create-form" on:submit|preventDefault={createEvent}>
      <fieldset disabled={creating}>
        <legend>Create an event</legend>
        <label for="event-name">Event name</label>
        <input id="event-name" type="text" maxlength="120" bind:value={newEvent.name} />
        <label for="event-slug">Short name</label>
        <p class="hint" id="event-slug-hint">Lowercase letters, numbers and dashes. Used in links.</p>
        <input id="event-slug" type="text" maxlength="63" aria-describedby="event-slug-hint" bind:value={newEvent.slug} on:input={() => (slugEdited = true)} />
        <label class="check"><input type="checkbox" bind:checked={newEvent.copyTemplate} /> Start with a copy of Berkeley Omnium’s shifts and teams</label>
        <button class="btn" type="submit">{creating ? 'Creating…' : 'Create draft event'}</button>
      </fieldset>
      {#if createError}<p class="error" role="alert">{createError}</p>{/if}
    </form>
  {/if}
</div>

<style>
  .admin-events {
    max-width: 52rem;
    margin: 0 auto;
  }

  .intro,
  .muted,
  .hint,
  .slug {
    color: var(--text-muted);
  }

  .slug a {
    text-decoration: underline;
  }

  .slug,
  .event-card > .muted {
    margin: 0.25rem 0;
  }

  .intro {
    margin: 0.5rem 0 1.5rem;
  }

  .event-list {
    list-style: none;
    padding: 0;
    margin: 0 0 2rem;
    display: grid;
    gap: 1rem;
  }

  .event-card,
  .create-form {
    padding: clamp(1rem, 4vw, 1.5rem);
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 12px;
  }

  .event-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  h2 {
    margin: 0;
    font-size: 1.25rem;
  }

  h3 {
    margin: 1rem 0 0.5rem;
    font-size: 1rem;
  }

  .status {
    padding: 0.125rem 0.625rem;
    border-radius: 999px;
    font-size: 0.875rem;
    font-weight: 600;
    background: var(--bg-secondary);
    color: var(--text-secondary);
  }

  .status.live {
    color: var(--success-text);
  }

  .owners {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  .owners li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border-color);
    overflow-wrap: anywhere;
  }

  .owner-form {
    margin-top: 1rem;
  }

  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
  }

  legend {
    font-weight: 600;
    margin-bottom: 0.5rem;
  }

  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0 0.75rem;
  }

  label {
    display: block;
    font-weight: 600;
  }

  input[type='text'],
  input[type='email'] {
    display: block;
    width: 100%;
    min-height: 44px;
    padding: 0.65rem;
    margin: 0.375rem 0 1rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 1rem;
  }

  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-weight: 400;
    margin-bottom: 1rem;
    min-height: 44px;
  }

  .btn {
    background: #0056b3;
    color: #fff;
    border: 0;
    border-radius: 6px;
    min-height: 44px;
    padding: 0.5rem 1rem;
    font-size: 1rem;
    font-weight: 600;
  }

  .btn:disabled {
    opacity: 0.65;
    cursor: wait;
  }

  .btn-link {
    background: none;
    border: 0;
    min-height: 44px;
    padding: 0 0.5rem;
    color: var(--danger-text);
    text-decoration: underline;
    font-size: 1rem;
  }

  .btn.danger {
    background: #b42318;
  }

  .btn-link.keep {
    color: var(--primary-color);
  }

  .btn-link.flush {
    padding-left: 0;
  }

  .delete {
    margin-top: 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--border-color);
  }

  .delete p {
    margin: 0 0 0.75rem;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  .error {
    color: var(--danger-text);
    margin-top: 0.75rem;
  }

  .success {
    color: var(--success-text);
    margin-bottom: 1rem;
  }
</style>
