<script>
  import { supabase } from '../../lib/supabaseClient';
  import { formatRoleScheduleDate } from '../../lib/utils/timeDisplay';
  import { focusAfterUpdate } from '../../lib/focus';
  import { getEdgeInvokeErrorMessage } from '../../lib/edgeFunctionError';

  /** The event whose confirmed volunteers this emails, and its shifts with their signups. Never Berkeley Omnium. */
  export let eventId;
  export let shifts = [];

  const MAX_SUBJECT = 200;
  const MAX_MESSAGE = 10000;

  let audience = '';
  let subject = '';
  let message = '';
  let confirming = false;
  let sending = false;
  let sent = '';
  let error = '';
  // One id per composed message, kept across retries so nobody gets it twice. Any edit starts a new one.
  let draftId = null;

  const confirmedIn = (list) => new Set(list.flatMap((shift) => (shift.signups ?? [])
    .filter((signup) => signup.status === 'confirmed' && signup.volunteer?.email?.trim())
    .map((signup) => signup.volunteer.id)));
  const people = (count) => `${count} ${count === 1 ? 'volunteer' : 'volunteers'}`;
  $: volunteerCount = confirmedIn(shifts).size;
  $: chosen = audience ? shifts.filter((shift) => shift.id === audience) : shifts;
  $: recipientCount = confirmedIn(chosen).size;
  $: audienceName = audience ? (chosen[0]?.name ?? 'this shift') : 'everyone with a shift';
  $: ready = recipientCount > 0 && subject.trim() && message.trim();

  function edited() {
    draftId = null;
    confirming = false;
    sent = '';
    error = '';
  }

  function start() {
    if (!ready) return;
    sent = '';
    error = '';
    confirming = true;
    return focusAfterUpdate('email-keep');
  }

  function keepEditing() {
    confirming = false;
    return focusAfterUpdate('email-send');
  }

  async function send() {
    if (sending) return;
    sending = true;
    error = '';
    draftId ??= crypto.randomUUID();
    const { data, error: invokeError } = await supabase.functions.invoke('send-event-email', {
      body: { eventId, roleId: audience || null, draftId, subject: subject.trim(), message },
    });
    sending = false;
    confirming = false;
    if (invokeError || !data?.success) {
      error = await getEdgeInvokeErrorMessage(data, invokeError, 'Could not send the message. Try again.');
      await focusAfterUpdate('email-send');
      return;
    }
    sent = `Sent to ${people(data.recipients)}.`;
    subject = '';
    message = '';
    draftId = null;
    await focusAfterUpdate('email-sent');
  }
</script>

<section aria-labelledby="email-heading">
  <h2 id="email-heading">Email your volunteers</h2>
  {#if !volunteerCount}
    <p class="muted">No one to email yet. Once people sign up, you can email them here.</p>
  {:else}
    <p class="muted" id="email-hint">Each person gets their own copy and can’t see the other addresses. You can send 10 messages a day.</p>
    <form on:submit|preventDefault={start}>
      <label for="email-audience">Send to</label>
      <select id="email-audience" bind:value={audience} on:change={edited} disabled={sending}>
        <option value="">Everyone with a shift</option>
        {#each shifts as shift (shift.id)}
          <option value={shift.id}>{shift.name} · {formatRoleScheduleDate(shift)}</option>
        {/each}
      </select>
      <p class="muted" aria-live="polite">
        {recipientCount === 0 ? 'No one has this shift yet.' : `${people(recipientCount)} will get this.`}
      </p>
      <label for="email-subject">Subject</label>
      <input id="email-subject" type="text" maxlength={MAX_SUBJECT} bind:value={subject} on:input={edited} disabled={sending} />
      <label for="email-message">Message</label>
      <textarea id="email-message" rows="8" maxlength={MAX_MESSAGE} aria-describedby="email-hint" bind:value={message} on:input={edited} disabled={sending}></textarea>
      {#if confirming}
        <p id="email-confirm">Send “{subject.trim()}” to {people(recipientCount)} ({audienceName})?</p>
        <div class="actions">
          <button type="button" class="btn" aria-describedby="email-confirm" disabled={sending} on:click={send}>
            {sending ? 'Sending…' : 'Confirm send'}
          </button>
          <button type="button" class="btn-link" id="email-keep" aria-describedby="email-confirm" disabled={sending} on:click={keepEditing}>Keep editing</button>
        </div>
      {:else}
        <button class="btn" id="email-send" type="submit" disabled={!ready}>Send email</button>
      {/if}
    </form>
  {/if}
  {#if sent}<p class="success" id="email-sent" role="status" tabindex="-1">{sent}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>
