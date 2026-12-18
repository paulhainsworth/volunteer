<script>
  import { setMyShiftNameSharing } from '../shiftNameSharing';

  export let preference;

  let shared;
  let saving = false;
  let error = '';
  $: shared = preference.shared;

  async function toggleSharing() {
    const next = !shared;
    saving = true;
    error = '';
    try {
      await setMyShiftNameSharing(preference.signup_id, next);
      shared = next;
    } catch (_) {
      error = 'Could not update name sharing. Try again.';
    } finally {
      saving = false;
    }
  }
</script>

<div class="name-preference">
  <p class="preference-title"><strong>Let friends find your shift</strong></p>
  <p id={`shift-name-${preference.signup_id}`} aria-live="polite">
    {#if shared}
      Anyone can see <strong>{preference.display_name}</strong> on this shift. You can remove it here.
    {:else}
      Show <strong>{preference.display_name}</strong> on this shift so friends can find the same time. Anyone can see the name you share. Choose Show my name only if you’re 18 or older.
    {/if}
  </p>
  <button
    type="button"
    class:share-name={!shared}
    aria-describedby={`shift-name-${preference.signup_id}`}
    disabled={saving}
    on:click={toggleSharing}
  >{shared ? 'Remove my name' : 'Show my name'}</button>
  {#if error}<p role="alert">{error}</p>{/if}
</div>

<style>
  .name-preference {
    margin: 1rem 0;
    padding: 1rem;
    border: 1px solid var(--border-color);
    border-radius: 0.5rem;
    background: var(--bg-secondary);
  }

  .preference-title {
    color: var(--text-primary);
  }

  p {
    margin: 0 0 0.5rem;
    color: var(--text-secondary);
  }

  button {
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    font: inherit;
    font-weight: 600;
    border: 1px solid var(--border-color);
    border-radius: 0.375rem;
    color: var(--text-primary);
    background: var(--bg-primary);
    cursor: pointer;
  }

  .share-name {
    background: var(--primary-button-bg);
    color: #fff;
    border-color: transparent;
  }
</style>
