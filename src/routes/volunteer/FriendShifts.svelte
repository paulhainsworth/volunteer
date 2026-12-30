<script>
  import { scheduleSummary } from '../../lib/shiftReadiness';
  import { onMount } from 'svelte';
  import ShiftVolunteerNames from '../../lib/components/ShiftVolunteerNames.svelte';
  import { fetchPublicShiftNames } from '../../lib/shiftNameSharing';
  import { auth } from '../../lib/stores/auth';
  import { roles } from '../../lib/stores/roles';
  import { formatRoleScheduleDate } from '../../lib/utils/timeDisplay';
  import { withSupabaseReadTimeout } from '../../lib/utils/withTimeout';

  let search = '';
  let shifts = [];
  let loading = true;
  let failed = false;

  async function loadShifts() {
    loading = true;
    failed = false;
    try {
      const listed = await roles.fetchRoles();
      const names = await withSupabaseReadTimeout(() => fetchPublicShiftNames(listed), 'friends.fetchPublicShiftNames');
      shifts = listed.filter((shift) => names.has(shift.id))
        .map((shift) => ({ ...shift, names: names.get(shift.id) }));
    } catch (_) {
      failed = true;
    } finally {
      loading = false;
    }
  }

  // My shifts waits for a session that is still loading, so only a known guest goes to sign-in.
  $: shareLink = $auth.user || $auth.loading ? '#/my-signups' : '#/auth/login?intent=share-shift-name';
  $: query = search.trim().toLowerCase();
  $: matches = shifts.filter((shift) => shift.names.some((name) => name.toLowerCase().includes(query)));

  onMount(() => { void loadShifts(); });
</script>

<div class="friend-shifts">
  <a class="back" href="#/volunteer">Browse all volunteer shifts</a>
  <h1>Find a friend’s shift</h1>
  <p class="intro">Search the names volunteers chose to share, then join them on the same shift.</p>
  <p class="share-link">Already signed up? <a href={shareLink}>Share your name in My shifts</a>.</p>

  {#if loading}
    <p role="status">Loading shared shifts…</p>
  {:else if failed}
    <p role="alert">Shared shifts couldn’t load. Try again or browse all volunteer shifts.</p>
    <button type="button" class="retry" on:click={loadShifts}>Try again</button>
  {:else if shifts.length === 0}
    <p role="status">No volunteers have shared their names yet.</p>
  {:else}
    <label for="friend-name">Search by volunteer name</label>
    <input id="friend-name" type="search" placeholder="Example: Jamie R." bind:value={search} />
    {#if matches.length === 0}
      <p role="status">No shared names match your search.</p>
      <p>Try a first name or add the last initial. If your friend hasn’t shared their name, ask them for their shift link.</p>
      <button type="button" class="btn btn-secondary" on:click={() => {
        search = '';
        document.getElementById('friend-name')?.focus();
      }}>Clear search</button>
      <a class="shift-link" href="#/volunteer?open=1">Browse open shifts</a>
    {:else}
      <ul class="shifts">
        {#each matches as shift (shift.id)}
          {@const spots = Math.max(0, shift.positions_total - shift.positions_filled)}
          {@const schedule = `${formatRoleScheduleDate(shift, 'long')} · ${scheduleSummary(shift)}`}
          <li>
            <h2>{shift.name}</h2>
            <p>{schedule}</p>
            <ShiftVolunteerNames names={shift.names} />
            <p class="availability">{spots > 0 ? `${spots} spot${spots === 1 ? '' : 's'} open` : 'Shift full'}</p>
            <a class="shift-link" href={`#/signup/${shift.id}`}
              aria-label={`${spots > 0 ? 'Sign up' : 'View shift details'} for ${shift.name}, ${schedule}`}>
              {spots > 0 ? 'Sign up' : 'View shift details'}
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .friend-shifts {
    max-width: 44rem;
    margin-inline: auto;
    padding-block: 1rem 2rem;
  }

  .back,
  .shift-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }

  h1 {
    margin: 0.5rem 0;
    font-size: clamp(1.875rem, 5vw, 2.75rem);
    line-height: 1.15;
  }

  .intro,
  .share-link,
  li p {
    color: var(--text-secondary);
  }

  .intro {
    margin-bottom: 0.5rem;
  }

  .share-link {
    margin-bottom: 1.25rem;
  }

  label {
    display: block;
    margin-bottom: 0.25rem;
    font-weight: 600;
  }

  input {
    width: 100%;
    max-width: 28rem;
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 0.375rem;
    background: var(--bg-primary);
    color: var(--text-primary);
  }

  .shifts {
    display: grid;
    gap: 0.75rem;
    margin: 1rem 0 0;
    padding: 0;
    list-style: none;
  }

  li {
    padding: 1rem;
    border: 1px solid var(--border-color);
    border-radius: 0.5rem;
    background: var(--bg-primary);
  }

  li h2 {
    margin: 0 0 0.375rem;
    font-size: 1.125rem;
  }

  li p {
    margin: 0;
  }

  .availability {
    margin-top: 0.5rem;
  }

  .retry {
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 0.375rem;
    background: var(--bg-primary);
    color: var(--text-primary);
    cursor: pointer;
  }
</style>
