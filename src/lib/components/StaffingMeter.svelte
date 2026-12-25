<script>
  /** How full a shift is: one block per spot (a bar for big shifts) and a short label. */
  /** The result of describeStaffing(role). */
  export let staffing;

  // Above this many spots, one block per spot gets too wide and a bar takes over.
  const MAX_SPOT_BLOCKS = 12;
</script>

<span class="staffing" class:needs-people={staffing.needsPeople} class:full={staffing.full}>
  {#if staffing.total !== null}
    {#if staffing.total <= MAX_SPOT_BLOCKS}
      <span class="spots" aria-hidden="true">
        {#each { length: staffing.total } as _, spot}<span class="spot" class:filled={spot < staffing.filled}></span>{/each}
      </span>
    {:else}
      <span class="fill-bar" aria-hidden="true"><span style="width: {Math.min(100, (staffing.filled / staffing.total) * 100)}%"></span></span>
    {/if}
  {/if}
  <span class="staffing-label">{staffing.label}</span>
</span>

<style>
  .staffing { display: grid; justify-items: end; gap: 0.375rem; color: var(--text-secondary); font-size: 0.9375rem; font-weight: 600; }
  .staffing.needs-people { color: var(--warning-text); }
  .staffing.full { color: var(--success-text); }
  .spots { display: flex; gap: 3px; }
  .spot { width: 14px; height: 8px; border: 1px solid var(--input-border); border-radius: 2px; }
  .spot.filled { border-color: var(--text-secondary); background: var(--text-secondary); }
  .full .spot.filled { border-color: var(--success-color); background: var(--success-color); }
  .fill-bar { width: 8rem; height: 8px; overflow: hidden; border-radius: var(--radius-sm); background: var(--bg-tertiary); }
  .fill-bar span { display: block; height: 100%; background: var(--text-secondary); }
  .full .fill-bar span { background: var(--success-color); }

  @media (max-width: 640px) {
    .staffing { display: flex; align-items: center; gap: 0.625rem; }
  }
</style>
