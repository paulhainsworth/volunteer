<script>
  /** Names a team's leader, or replaces the one it has: pick someone who has volunteered before, or add a new person. */
  import { onDestroy, onMount } from 'svelte';
  import { searchLeaderCandidates } from '../../../lib/leaderSearch';

  export let team;
  /** Name of the leader being replaced, if there is one. */
  export let currentLeader = '';
  /** Saves the leader; rejects with a message to show. */
  export let onAssign;
  export let onCancel;

  let form = { first_name: '', last_name: '', email: '', phone: null };
  let suggestions = [];
  let searching = false;
  let searchTimer;
  let searchRequest = 0;
  let saving = false;
  let error = '';
  let firstNameInput;

  onMount(() => firstNameInput.focus());
  onDestroy(() => clearTimeout(searchTimer));

  function scheduleSearch() {
    clearTimeout(searchTimer);
    const request = ++searchRequest;
    searching = [form.first_name, form.last_name].some((name) => name.trim().length >= 2) || form.email.includes('@');
    if (!searching) {
      suggestions = [];
      return;
    }
    searchTimer = setTimeout(async () => {
      let found = [];
      try {
        found = await searchLeaderCandidates(form);
      } catch (err) {
        console.error('Leader suggestions error:', err);
      }
      if (request !== searchRequest) return;
      suggestions = found;
      searching = false;
    }, 300);
  }

  function pick(person) {
    searchRequest++;
    clearTimeout(searchTimer);
    searching = false;
    suggestions = [];
    form = {
      first_name: person.first_name || '',
      last_name: person.last_name || '',
      email: person.email || '',
      phone: person.phone || null,
    };
  }

  async function submit() {
    if (saving) return;
    const details = {
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      email: form.email.trim(),
      phone: form.phone?.trim() || null,
    };
    if (!details.first_name || !details.last_name || !details.email) {
      error = 'First name, last name, and email are required.';
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)) {
      error = 'Please enter a valid email address.';
      return;
    }
    saving = true;
    error = '';
    try {
      await onAssign(details);
    } catch (err) {
      console.error('Assign leader error:', err);
      error = err.message || 'Failed to assign the leader.';
    } finally {
      saving = false;
    }
  }
</script>

<form class="assign-leader" novalidate aria-label={`Assign a leader to ${team.name}`} on:submit|preventDefault={submit}>
  <p>{#if currentLeader}This person will replace {currentLeader} as the team’s leader. {/if}Start typing to find someone who has volunteered before, or add a new person. We’ll email them an invitation.</p>
  <div class="fields">
    <div class="field">
      <label for="leader-first-{team.id}">First name</label>
      <input id="leader-first-{team.id}" type="text" autocomplete="off" bind:this={firstNameInput} bind:value={form.first_name} on:input={scheduleSearch} disabled={saving} />
    </div>
    <div class="field">
      <label for="leader-last-{team.id}">Last name</label>
      <input id="leader-last-{team.id}" type="text" autocomplete="off" bind:value={form.last_name} on:input={scheduleSearch} disabled={saving} />
    </div>
    <div class="field">
      <label for="leader-email-{team.id}">Email</label>
      <input id="leader-email-{team.id}" type="email" autocomplete="off" bind:value={form.email} on:input={scheduleSearch} disabled={saving} />
    </div>
  </div>
  {#if searching}
    <p class="note">Searching…</p>
  {:else if suggestions.length}
    <div class="suggestions">
      {#each suggestions as person (person.id)}
        <button type="button" class="suggestion" on:click={() => pick(person)}>
          <span class="suggestion-name">{person.first_name || ''} {person.last_name || ''}</span>
          <span>{person.email}</span>
          {#if person.source === 'contact'}<span>Past volunteer</span>{/if}
        </button>
      {/each}
    </div>
  {/if}
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
  <div class="actions">
    <button type="submit" class="btn btn-primary" disabled={saving}>{saving ? 'Assigning…' : 'Assign leader'}</button>
    <button type="button" class="btn" on:click={onCancel} disabled={saving}>Cancel</button>
  </div>
</form>

<style>
  .assign-leader { padding: var(--spacing-md) 1.25rem 1.25rem; border-top: 1px solid var(--border-color); }
  .assign-leader > p:first-child,
  .note { color: var(--text-secondary); font-size: 0.9375rem; }
  .note { margin-top: 0.75rem; }
  .assign-leader .fields { grid-template-columns: 1fr 1fr 1.4fr; margin-top: 0.75rem; }
  @media (max-width: 640px) {
    .assign-leader { padding: var(--spacing-md); }
    .assign-leader .fields { grid-template-columns: minmax(0, 1fr); }
  }
</style>
