<script>
  import { publicTitle, scheduleSummary } from '../shiftReadiness';
  import { formatRoleScheduleDate } from '../utils/timeDisplay';

  /** @type {{ role: object, returning: boolean, openSpots: number }[]} */
  export let suggestions = [];
  export let heading = 'Shifts that need you';
</script>

{#if suggestions.length}
  <section class="suggestions" aria-labelledby="shift-suggestions-title">
    <h2 id="shift-suggestions-title">{heading}</h2>
    <ul>
      {#each suggestions as { role, returning, openSpots } (role.id)}
        <li>
          <div class="text">
            <h3>{publicTitle(role)}</h3>
            <p>{formatRoleScheduleDate(role, 'short')} · {scheduleSummary(role)}</p>
            <p class="meta">
              {#if returning}<span class="tag">You worked this last time</span>{/if}
              {openSpots} {openSpots === 1 ? 'spot' : 'spots'} open
            </p>
          </div>
          <a class="signup" href={`#/signup/${role.id}`} aria-label={`Sign up for ${publicTitle(role)}`}>Sign up</a>
        </li>
      {/each}
    </ul>
    <a class="all" href="#/volunteer">See all shifts</a>
  </section>
{/if}

<style>
  .suggestions {
    margin: 0 0 2rem;
    text-align: left;
  }

  h2 {
    font-size: 1.25rem;
    margin: 0 0 0.75rem;
    color: var(--text-primary);
  }

  ul {
    list-style: none;
    margin: 0 0 0.75rem;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--bg-primary);
  }

  .text {
    min-width: 0;
  }

  h3 {
    margin: 0 0 0.25rem;
    font-size: 1.05rem;
    color: var(--text-primary);
    overflow-wrap: anywhere;
  }

  p {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.95rem;
  }

  .meta {
    margin-top: 0.25rem;
  }

  .tag {
    display: inline-block;
    margin-right: 0.5rem;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    background: var(--bg-tertiary);
    color: var(--text-primary);
    font-size: 0.85rem;
  }

  .signup {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0.5rem 1rem;
    border-radius: 6px;
    background: var(--primary-button-bg);
    color: white;
    font-weight: 600;
    text-decoration: none;
  }

  .all {
    font-weight: 600;
    color: var(--primary-color);
  }
</style>
