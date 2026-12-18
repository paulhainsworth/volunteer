<script>
  import { createEventDispatcher } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';
  import { getEdgeInvokeErrorMessage } from '../../lib/edgeFunctionError';

  /** The event, with its domain columns, as loaded by the event page. */
  export let event;

  const dispatch = createEventDispatcher();

  let domainInput = '';
  let working = '';
  let message = '';
  let error = '';
  let confirmingDisconnect = false;

  $: records = Array.isArray(event.domain_dns) ? event.domain_dns : [];

  async function run(action, extra = {}) {
    if (working) return;
    working = action;
    message = '';
    error = '';
    const { data, error: invokeError } = await supabase.functions.invoke('manage-event-domain', {
      body: { eventId: event.id, action, ...extra },
    });
    working = '';
    confirmingDisconnect = false;
    if (invokeError || data?.error) {
      error = await getEdgeInvokeErrorMessage(data, invokeError, 'Could not reach the domain service. Try again.');
      if (!data?.status) return;
    }
    if (action === 'disconnect') message = 'The domain was disconnected.';
    else if (data.status === 'connected') message = `${data.domain} is connected.`;
    else message = `${data.domain} isn’t pointing at the site yet. Set the records below, then check again.`;
    domainInput = '';
    dispatch('change', { domain: data.domain, domain_status: data.status, domain_dns: data.records ?? [] });
  }
</script>

<section aria-labelledby="domain-heading">
  <h2 id="domain-heading">Domain</h2>
  {#if message}<p class="success" role="status">{message}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if !event.domain}
    <p class="muted" id="domain-hint">The web address volunteers will use for this event, such as volunteer.yourclub.org. You’ll need access to that domain’s DNS settings.</p>
    <form on:submit|preventDefault={() => run('connect', { domain: domainInput })}>
      <label for="event-domain">Your domain</label>
      <input id="event-domain" type="text" inputmode="url" autocomplete="off" spellcheck="false" maxlength="253" aria-describedby="domain-hint" bind:value={domainInput} disabled={!!working} />
      <button class="btn" type="submit" disabled={!!working || !domainInput.trim()}>{working === 'connect' ? 'Connecting…' : 'Connect domain'}</button>
    </form>
  {:else}
    <p>
      <strong>{event.domain}</strong>
      <span class="status" class:live={event.domain_status === 'connected'}>{event.domain_status === 'connected' ? 'Connected' : 'Waiting for DNS'}</span>
    </p>
    {#if event.domain_status === 'connected'}
      <p class="muted">The domain points at the site and sign-in links can return to it.</p>
    {:else}
      <p class="muted">At the company that manages {event.domain}’s DNS, add these records, then check again. DNS changes can take up to a few hours.</p>
      {#if records.length}
        <div class="table-wrap">
          <table>
            <thead><tr><th scope="col">Type</th><th scope="col">Name</th><th scope="col">Value</th></tr></thead>
            <tbody>
              {#each records as record}
                <tr><td>{record.type}</td><td><code>{record.name}</code></td><td><code>{record.value}</code></td></tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    {/if}
    <div class="actions">
      <button type="button" class="btn" disabled={!!working} on:click={() => run('check')}>{working === 'check' ? 'Checking…' : 'Check again'}</button>
      {#if confirmingDisconnect}
        <button type="button" class="btn-danger" disabled={!!working} on:click={() => run('disconnect')}>{working === 'disconnect' ? 'Disconnecting…' : `Confirm disconnect ${event.domain}`}</button>
        <button type="button" class="btn-link" on:click={() => (confirmingDisconnect = false)}>Keep domain</button>
      {:else}
        <button type="button" class="btn-link danger" disabled={!!working} on:click={() => (confirmingDisconnect = true)}>Disconnect</button>
      {/if}
    </div>
  {/if}
</section>

<style>
  .status {
    margin-left: 0.5rem;
    padding: 0.125rem 0.625rem;
    border-radius: 999px;
    font-size: 0.875rem;
    font-weight: 600;
    background: var(--bg-secondary);
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .status.live {
    color: var(--success-text);
  }

  strong {
    overflow-wrap: anywhere;
  }

  .table-wrap {
    overflow-x: auto;
    margin: 0.5rem 0 1rem;
  }

  table {
    border-collapse: collapse;
    width: 100%;
  }

  th,
  td {
    text-align: left;
    padding: 0.5rem;
    border-bottom: 1px solid var(--border-color);
    vertical-align: top;
  }

  td code {
    overflow-wrap: anywhere;
    word-break: break-all;
  }
</style>
