<script>
  export let names = [];
  export let compact = false;
  $: visibleCount = compact ? 4 : names.length;
</script>

{#if names.length}
  <p class="volunteer-names">
    <strong>Volunteering:</strong> {names.slice(0, visibleCount).join(', ')}{#if names.length > visibleCount}
      <span> and {names.length - visibleCount} more</span>
    {/if}
  </p>
{/if}

<style>
  .volunteer-names {
    margin: 0.5rem 0 0;
    font-size: 0.875rem;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
</style>
