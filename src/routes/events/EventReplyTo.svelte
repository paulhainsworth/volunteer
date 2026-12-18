<script>
  import { onMount } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';

  /** The event whose volunteer email replies this sets. Never Berkeley Omnium. */
  export let eventId;

  let saved = '';
  let draft = '';
  let loading = true;
  let saving = false;
  let message = '';
  let error = '';

  $: changed = draft.trim() !== saved;

  onMount(load);

  async function load() {
    loading = true;
    error = '';
    const { data, error: readError } = await supabase
      .from('event_mail_settings')
      .select('reply_to_email')
      .eq('event_id', eventId)
      .maybeSingle();
    loading = false;
    if (readError) {
      error = 'Could not load where replies go. Try again.';
      return;
    }
    saved = data?.reply_to_email ?? '';
    draft = saved;
  }

  async function save() {
    if (saving || !changed) return;
    saving = true;
    message = '';
    error = '';
    const { data, error: saveError } = await supabase.rpc('save_event_reply_to', { p_event_id: eventId, p_email: draft });
    saving = false;
    if (saveError) {
      error = saveError.code === '22023' ? 'Enter one email address, such as volunteers@yourclub.org.' : 'Could not save the reply address. Try again.';
      return;
    }
    saved = data ?? '';
    draft = saved;
    message = saved ? `Replies now go to ${saved}.` : 'Replies now go to the event owner.';
  }
</script>

<section aria-labelledby="reply-heading">
  <h2 id="reply-heading">Replies to volunteer email</h2>
  <p class="muted" id="reply-hint">
    Volunteer email for this event comes from notifications@berkeleyomnium.com. When a volunteer replies, it goes to this address. Leave it blank to send replies to the event owner.
  </p>
  {#if loading}
    <p role="status">Loading…</p>
  {:else}
    <form on:submit|preventDefault={save}>
      <label for="reply-to">Reply address</label>
      <input id="reply-to" type="email" autocomplete="email" spellcheck="false" maxlength="254" placeholder="Event owner" aria-describedby="reply-hint" bind:value={draft} disabled={saving} />
      <button class="btn" type="submit" disabled={saving || !changed}>{saving ? 'Saving…' : 'Save reply address'}</button>
    </form>
  {/if}
  {#if message}<p class="success" role="status">{message}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>
