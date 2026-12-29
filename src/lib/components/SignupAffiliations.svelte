<script>
  import { affiliations } from '../stores/affiliations';

  $: independent = $affiliations.find(option => option.name === 'N/A');
</script>

<option value="">{independent ? 'Choose independent or a team' : 'Select a team or club'}</option>
{#if independent}
  <option value={independent.id}>I’m volunteering independently</option>
{/if}
{#each $affiliations.filter(option => option !== independent) as option (option.id)}
  <option value={option.id}>{option.name}</option>
{/each}
