<script>
  /** Creates a team, or edits one's name and description. */
  import { modalDialog } from '../../../lib/actions/modalDialog';

  /** The team to edit, or null to create one. */
  export let team = null;
  /** Saves the team; rejects with a message to show. */
  export let onSave;
  export let onClose;

  let name = team?.name ?? '';
  let description = team?.description ?? '';
  let saving = false;
  let error = '';

  async function submit() {
    if (saving) return;
    if (!name.trim()) {
      error = 'Enter a team name.';
      return;
    }
    saving = true;
    error = '';
    try {
      await onSave({ name: name.trim(), description: description.trim() || null });
    } catch (err) {
      console.error('Save team error:', err);
      error = err.message || 'Failed to save the team.';
      saving = false;
    }
  }
</script>

<dialog class="roles-ui" aria-labelledby="team-dialog-title" use:modalDialog={{ onClose, lightDismiss: false }}>
  <form novalidate on:submit|preventDefault={submit}>
    <h2 id="team-dialog-title">{team ? 'Edit team' : 'Create team'}</h2>
    <div class="field">
      <label for="team-name">Team name</label>
      <input id="team-name" type="text" placeholder="e.g., Course Marshals" bind:value={name} disabled={saving} />
    </div>
    <div class="field">
      <label for="team-description">Description (optional)</label>
      <textarea id="team-description" rows="3" bind:value={description} disabled={saving}></textarea>
    </div>
    {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="submit" class="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : team ? 'Save team' : 'Create team'}</button>
      <button type="button" class="btn" on:click={onClose} disabled={saving}>Cancel</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: calc(100% - 2rem);
    max-width: 480px;
    padding: var(--spacing-lg);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    background: var(--bg-primary);
    color: var(--text-primary);
    box-shadow: var(--shadow-lg);
  }
  h2 { font-size: 1.375rem; }
  .field { margin-top: var(--spacing-md); }
</style>
