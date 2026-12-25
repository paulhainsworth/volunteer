<script>
  import { createEventDispatcher } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';

  /** The club event's id and its saved waiver, or null. Never Berkeley Omnium. */
  export let eventId;
  export let waiver = null;

  const dispatch = createEventDispatcher();

  let draft = waiver?.waiver_text ?? '';
  let saving = false;
  let message = '';
  let error = '';

  $: changed = draft.trim() !== (waiver?.waiver_text ?? '');

  async function save() {
    if (saving) return;
    message = '';
    error = '';
    if (!draft.trim()) {
      error = 'Enter the waiver text volunteers will sign.';
      return;
    }
    saving = true;
    const { data: version, error: saveError } = await supabase.rpc('save_event_waiver', { p_event_id: eventId, p_waiver_text: draft });
    saving = false;
    if (saveError) {
      error = 'Could not save the waiver. Try again.';
      return;
    }
    draft = draft.trim();
    message = 'Waiver saved.';
    dispatch('change', { waiver_text: draft, version });
  }
</script>

<p class="muted" id="waiver-hint">
  {waiver
    ? 'Volunteers sign this before their shift. If you change it, everyone who already signed has to sign again.'
    : 'Paste the text your club or insurer gave you. Volunteers sign it before their shift.'}
</p>
<form on:submit|preventDefault={save}>
  <label for="waiver-text">Waiver text</label>
  <textarea id="waiver-text" rows="10" maxlength="50000" aria-describedby="waiver-hint" bind:value={draft} disabled={saving}></textarea>
  <button class="btn" type="submit" disabled={saving || !changed}>{saving ? 'Saving…' : 'Save waiver'}</button>
</form>
{#if message}<p class="success" role="status">{message}</p>{/if}
{#if error}<p class="error" role="alert">{error}</p>{/if}
