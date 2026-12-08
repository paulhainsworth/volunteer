<script>
  export let names = [];
  export let compact = false;
  export let confirmedCount = 0;
  export let showEmpty = false;
  $: visibleCount = compact ? 4 : names.length;
</script>

{#if names.length}
  <p class="volunteer-names">
    <strong>Signed up:</strong> {names.slice(0, visibleCount).join(', ')}{#if names.length > visibleCount}
      <span> and {names.length - visibleCount} more</span>
    {/if}
  </p>
{:else if confirmedCount > 0}
  <p class="volunteer-names">
    <strong>Signed up:</strong> {confirmedCount} {confirmedCount === 1 ? 'volunteer' : 'volunteers'}
  </p>
{:else if showEmpty}
  <p class="volunteer-names"><strong>Signed up:</strong> No volunteers yet</p>
{/if}

<style>
  .volunteer-names {
    margin: 0.5rem 0 0;
    font-size: 0.875rem;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
</style>
