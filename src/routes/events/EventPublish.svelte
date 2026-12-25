<script>
  import { createEventDispatcher } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';

  /** The event to publish or take back to draft. Never Berkeley Omnium, which is always live. */
  export let event;
  /** Publishing needs a saved waiver, because volunteers sign it before their shift. */
  export let hasWaiver = false;

  const dispatch = createEventDispatcher();

  let confirming = false;
  let saving = false;
  let message = '';
  let error = '';

  $: live = event.status === 'live';
  $: target = live ? 'draft' : 'live';

  function start() {
    message = '';
    error = '';
    confirming = true;
  }

  async function confirm() {
    if (saving) return;
    saving = true;
    const { data, error: saveError } = await supabase.rpc('set_event_status', { p_event_id: event.id, p_status: target });
    saving = false;
    confirming = false;
    if (saveError) {
      error = saveError.hint === 'needs_waiver'
        ? 'Save the volunteer waiver before publishing.'
        : 'Could not change the event. Try again.';
      return;
    }
    message = data === 'live'
      ? `${event.name} is live. Volunteers can see its shifts and sign up.`
      : `${event.name} is back to draft. No one new can sign up.`;
    dispatch('change', { status: data });
  }
</script>

<section aria-labelledby="publish-heading">
  <h2 id="publish-heading">Publish</h2>
  {#if live}
    <p class="muted">This event is live. Volunteers can see its shifts and sign up.</p>
  {:else}
    <p class="muted" id="publish-hint">
      This event is a draft. Volunteers can’t see its shifts yet.
      {#if !hasWaiver}Save the volunteer waiver below before publishing.{/if}
    </p>
  {/if}

  {#if confirming}
    <p id="publish-confirm">
      {live
        ? 'Volunteers who already signed up keep their shifts, but no one new can sign up.'
        : 'Volunteers will see this event’s shifts and can sign up.'}
    </p>
    <div class="actions">
      <button type="button" class="btn" aria-describedby="publish-confirm" disabled={saving} on:click={confirm}>
        {saving ? 'Saving…' : live ? 'Confirm move to draft' : `Confirm publish ${event.name}`}
      </button>
      <button type="button" class="btn-link" disabled={saving} on:click={() => (confirming = false)}>{live ? 'Keep live' : 'Keep as draft'}</button>
    </div>
  {:else}
    <button type="button" class="btn" disabled={!live && !hasWaiver} aria-describedby={live ? undefined : 'publish-hint'} on:click={start}>
      {live ? 'Move back to draft' : 'Publish event'}
    </button>
  {/if}
  {#if message}<p class="success" role="status">{message}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
  }
</style>
