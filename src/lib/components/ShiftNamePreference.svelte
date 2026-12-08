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
  <p id={`shift-name-${preference.signup_id}`} aria-live="polite">
    {#if shared}
      Anyone can see <strong>{preference.display_name}</strong> on this shift. You can remove it here.
    {:else}
      Show <strong>{preference.display_name}</strong> on this public shift so friends can join you. By choosing Show my name, you confirm you’re 18 or older.
    {/if}
  </p>
  <button
    type="button"
    class="btn btn-secondary btn-sm"
    aria-describedby={`shift-name-${preference.signup_id}`}
    disabled={saving}
    on:click={toggleSharing}
  >{shared ? 'Remove my name' : 'Show my name'}</button>
  {#if error}<p role="alert">{error}</p>{/if}
</div>

<style>
  .name-preference {
    margin: 1rem 0;
  }

  p {
    margin: 0 0 0.5rem;
    color: var(--text-secondary);
  }

  button {
    min-height: 44px;
  }
</style>
