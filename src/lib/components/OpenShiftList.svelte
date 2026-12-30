<script>
  import { publicTitle, scheduleSummary, firstTimeJob, flexibleRemote, remoteTimeEstimate } from '../shiftReadiness';

  /** Shifts grouped by day: [{ key, label, shifts }] */
  export let groups = [];
  export let loaded = false;
  export let title = 'Other open shifts';

  function shiftMeta(shift) {
    const open = Math.max(0, (Number(shift.positions_total) || 0) - (Number(shift.positions_filled) || 0));
    return [
      shift.location?.trim().toLowerCase() === 'remote' && 'Remote',
      scheduleSummary(shift),
      firstTimeJob(shift) && 'Beginner friendly',
      flexibleRemote(shift) && remoteTimeEstimate(shift),
      `${open} spot${open === 1 ? '' : 's'} open`
    ].filter(Boolean).join(' · ');
  }
</script>

<section class="other-shifts" id="other-shifts" aria-labelledby="other-shifts-title">
  <div class="other-shifts-head">
    <h2 id="other-shifts-title" tabindex="-1">{title}</h2>
    <a class="other-shifts-all" href="#/volunteer">Browse all shifts</a>
  </div>
  {#if loaded && groups.length === 0}
    <p class="other-shifts-empty">No other shifts are open right now. The full list shows every day and team.</p>
  {:else}
    {#each groups as group (group.shifts[0].id)}
      <h3 class="other-shift-day">{group.label}</h3>
      <ul class="other-shift-list">
        {#each group.shifts as shift (shift.id)}
          <li>
            <a href="#/signup/{shift.id}">
              <span class="other-shift-name">{publicTitle(shift)}</span>
              <span class="other-shift-meta">{shiftMeta(shift)}</span>
            </a>
          </li>
        {/each}
      </ul>
    {/each}
  {/if}
</section>

<style>
  .other-shifts {
    margin: 0 0 2rem;
    text-align: left;
  }

  .other-shifts-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.75rem 1rem;
    flex-wrap: wrap;
  }

  .other-shifts-head h2 {
    margin: 0;
    color: var(--text-primary);
    font-size: 1.15rem;
  }

  .other-shifts-all {
    color: var(--primary-color);
    font-weight: 600;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }

  .other-shifts-all:focus-visible,
  .other-shift-list a:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .other-shifts-empty {
    margin: 0.75rem 0 0;
    color: var(--text-secondary);
    text-wrap: pretty;
  }

  .other-shift-day {
    margin: 1rem 0 0.4rem;
    color: var(--text-secondary);
    font-size: 0.95rem;
    font-weight: 600;
  }

  .other-shift-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }

  .other-shift-list a {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.75rem;
    min-height: 44px;
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--bg-primary);
    color: var(--text-primary);
    text-decoration: none;
  }

  @media (hover: hover) and (pointer: fine) {
    .other-shift-list a:hover {
      border-color: var(--primary-color);
    }
  }

  .other-shift-name {
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .other-shift-meta {
    color: var(--text-secondary);
    text-align: right;
    overflow-wrap: anywhere;
  }

  @media (max-width: 768px) {
    .other-shift-list a {
      flex-direction: column;
      align-items: flex-start;
    }

    .other-shift-meta {
      text-align: left;
    }
  }
</style>
