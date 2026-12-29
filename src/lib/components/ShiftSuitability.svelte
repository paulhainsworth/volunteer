<script>
  import { missingDetails } from '../shiftReadiness';
  export let form;
  export let teams;
  export let disabled = false;
  $: missing = missingDetails({ ...form, domain: teams.find(team => team.id === form.domain_id) });
</script>

<fieldset {disabled}>
  <legend>Help volunteers choose</legend>
  <label>Public title (optional)
    <input maxlength="120" placeholder="Use the shift name" bind:value={form.public_title} />
  </label>
  <label>Requirements
    <textarea rows="3" maxlength="500" bind:value={form.requirements} placeholder="Include age, lifting, training, driving, equipment and leadership duties. Write None if none apply."></textarea>
  </label>
  <label><input type="checkbox" bind:checked={form.first_time_friendly} /> I confirm a first-time volunteer can do this shift with the support provided.</label>
  {#if missing.length}
    <p>To recommend this shift, add {missing.join(', ')}.</p>
  {:else if form.first_time_friendly}
    <p>Ready to recommend while spots are open.</p>
  {/if}
</fieldset>

<style>
  fieldset { min-width: 0; padding: 1rem; border: 1px solid var(--border-color); border-radius: .5rem; }
  legend { font-weight: 600; }
  label { display: block; margin: .6rem 0; }
  input:not([type=checkbox]), textarea { display: block; width: 100%; box-sizing: border-box; font: inherit; color: inherit; background: var(--bg-primary); border: 1px solid var(--input-border); border-radius: .35rem; padding: .6rem; }
</style>
