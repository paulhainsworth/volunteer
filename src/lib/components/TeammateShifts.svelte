<script>
  import { publicTitle } from '../shiftReadiness';
  import { onMount } from 'svelte';
  import { supabase } from '../supabaseClient';
  import { formatRoleScheduleDate, formatTimeRange } from '../utils/timeDisplay';
  import { withSupabaseReadTimeout } from '../utils/withTimeout';
  import ShiftVolunteerNames from './ShiftVolunteerNames.svelte';

  let team = null;
  let loading = true;
  let failed = false;

  async function load() {
    loading = true;
    failed = false;
    try {
      const { data, error } = await withSupabaseReadTimeout(
        () => supabase.rpc('get_my_teammate_shifts'),
        'mySignups.getMyTeammateShifts'
      );
      if (error) throw error;
      team = data?.[0] ?? null;
    } catch {
      failed = true;
    } finally {
      loading = false;
    }
  }

  onMount(() => { void load(); });
</script>

<section aria-labelledby="teammate-shifts-title">
  <h2 id="teammate-shifts-title">Teammate shifts</h2>
  {#if loading}
    <p role="status">Loading teammate shifts…</p>
  {:else if failed}
    <p role="alert">Teammate shifts couldn’t load.</p>
    <button type="button" on:click={load}>Try again</button>
  {:else if !team}
    <p><a href="#/profile">Add a team or club to your profile</a> to see shared shifts.</p>
  {:else if !team.shifts.length}
    <p>No one from {team.team_name} has shared an upcoming shift yet.</p>
  {:else}
    <p>Upcoming shifts shared by volunteers from {team.team_name}.</p>
    <ul role="list">
      {#each team.shifts as shift (shift.id)}
        {@const time = formatTimeRange(shift)}
        <li>
          <h3><a href={`#/signup/${shift.id}`}>{publicTitle(shift)}</a></h3>
          <p>{formatRoleScheduleDate(shift, 'long')}{#if time !== 'Flexible'}&nbsp;· {time}{/if}</p>
          <ShiftVolunteerNames names={shift.names} />
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  section {
    padding: clamp(1rem, 2.5vw, 1.25rem);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    background: var(--bg-secondary);
    overflow-wrap: anywhere;
  }

  h2 {
    font-size: 1.25rem;
    margin: 0 0 0.5rem;
  }

  h3 {
    font-size: 1rem;
    margin: 0;
  }

  h3 a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }

  p {
    color: var(--text-secondary);
    margin: 0;
  }

  ul {
    list-style: none;
    display: grid;
    margin: 0.875rem 0 0;
    border-top: 1px solid var(--border-color);
    padding: 0;
  }

  li {
    padding-block: 0.125rem 0.8rem;
    border-bottom: 1px solid var(--border-color);
  }

  li:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  a:focus-visible,
  button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  button {
    min-height: 44px;
    margin-top: 0.5rem;
    padding: 0.25rem 0.75rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-secondary);
    color: var(--text-primary);
  }
</style>
