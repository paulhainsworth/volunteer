<script>
  import { createEventDispatcher } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';
  import { focusAfterUpdate } from '../../lib/focus';

  /** The event whose signups this opens or closes. Never Berkeley Omnium, which is always open. */
  export let event;
  /** Titles of the steps to finish first. The database itself insists only on the waiver. */
  export let missing = [];
  /** Last year's address, which moves to this event when signups open. */
  export let movingAddress = '';

  const dispatch = createEventDispatcher();

  let confirming = false;
  let saving = false;
  let message = '';
  let error = '';

  $: live = event.status === 'live';
  $: target = live ? 'draft' : 'live';
  $: findable = event.domain && event.domain_status === 'connected';

  function start() {
    message = '';
    error = '';
    confirming = true;
    return focusAfterUpdate('publish-keep');
  }

  function keep() {
    confirming = false;
    return focusAfterUpdate('publish-start');
  }

  async function confirm() {
    if (saving) return;
    saving = true;
    const { data, error: saveError } = await supabase.rpc('set_event_status', { p_event_id: event.id, p_status: target });
    saving = false;
    confirming = false;
    if (saveError) {
      error = saveError.hint === 'needs_waiver'
        ? 'Save your waiver before opening signups.'
        : `Could not ${live ? 'close' : 'open'} signups. Try again.`;
      await focusAfterUpdate('publish-start');
      return;
    }
    message = data === 'live' ? 'Signups are open.' : 'Signups are closed.';
    dispatch('change', { status: data });
    await focusAfterUpdate('publish-message');
  }
</script>

<p class="muted" id="publish-hint">
  {#if live}
    Volunteers can see your shifts and sign up.
  {:else if missing.length}
    Finish {missing.length === 1 ? 'this step' : 'these steps'} first: {missing.join(', ')}.
  {:else}
    Volunteers will see your shifts and can sign up. You can still change anything afterward.
    {#if movingAddress}{movingAddress} will show this event from then on.{:else if !findable}Your web address isn’t connected yet, so they can’t find your shifts until you add it.{/if}
  {/if}
</p>
{#if confirming}
  <p id="publish-confirm">
    {live
      ? 'Close signups? People who already signed up keep their shifts, but no one new can sign up.'
      : `Open signups for ${event.name}?`}
  </p>
  <div class="actions">
    <button type="button" class="btn" aria-describedby="publish-confirm" disabled={saving} on:click={confirm}>
      {saving ? 'Saving…' : live ? 'Yes, close signups' : 'Yes, open signups'}
    </button>
    <button type="button" class="btn-link" id="publish-keep" aria-describedby="publish-confirm" disabled={saving} on:click={keep}>{live ? 'Keep signups open' : 'Not yet'}</button>
  </div>
{:else}
  <button type="button" id="publish-start" class={live ? 'btn-secondary' : 'btn'} disabled={!live && missing.length > 0} aria-describedby="publish-hint" on:click={start}>
    {live ? 'Close signups' : 'Open signups'}
  </button>
{/if}
{#if message}<p class="success" id="publish-message" role="status" tabindex="-1">{message}</p>{/if}
{#if error}<p class="error" role="alert">{error}</p>{/if}
