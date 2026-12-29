<script>
  import Outcomes from '../../lib/components/Outcomes.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import MeetingPointsEditor from '../../lib/components/MeetingPointsEditor.svelte';
  import StaffingMeter from '../../lib/components/StaffingMeter.svelte';
  import './roles/roles-ui.css';
  import { onMount } from 'svelte';
  import { push } from 'svelte-spa-router';
  import { auth } from '../../lib/stores/auth';
  import { roles } from '../../lib/stores/roles';
  import { volunteers } from '../../lib/stores/volunteers';
  import { waiver } from '../../lib/stores/waiver';
  import { volunteersNeedingWaiver } from '../../lib/waiverReminders';
  import { compareMarshalNeed, needsMarshals } from '../../lib/courseMarshalPlace';
  import { getCriticalOpenSpots } from '../../lib/utils/criticalSpots';
  import { describeStaffing } from '../../lib/utils/staffing';
  import {
    formatRoleScheduleDate,
    formatTimeRange,
    getApproxDaysUntilScheduleEnd,
    getRoleScheduleGroupKey,
    getRoleScheduleSortTime,
    getTodayDateInPacific,
    parseEventDate
  } from '../../lib/utils/timeDisplay';

  /** A role this close and less than half full is listed under "Fill these first". */
  const SOON_DAYS = 14;
  /** A list longer than MOST_ROWS shows only its first FIRST_ROWS until it's opened. */
  const MOST_ROWS = 7;
  const FIRST_ROWS = 5;

  let loading = true;
  let error = '';
  let openDays = new Set();
  let showAllUrgent = false;
  let showAllDays = false;
  /** Volunteers with a confirmed shift and no current waiver, or null until that's known. */
  let unsignedCount = null;
  let waiverError = false;

  onMount(async () => {
    const session = await auth.ensureAdminRouteReady();
    if (!session.isAdmin) {
      push('/volunteer');
      return;
    }

    checkWaivers();
    try {
      await roles.fetchRoles();
    } catch (err) {
      error = err.message;
    } finally {
      loading = false;
    }
  });

  async function checkWaivers() {
    waiverError = false;
    try {
      const [people, current] = await Promise.all([volunteers.fetchVolunteers(), waiver.fetchCurrentWaiver()]);
      unsignedCount = volunteersNeedingWaiver(people, current?.version ?? 1).length;
    } catch (err) {
      console.error('Failed to count unsigned waivers:', err);
      waiverError = true;
    }
  }

  const count = (number, noun) => `${number} ${noun}${number === 1 ? '' : 's'}`;
  const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);

  /** Roles that can still be filled, with their staffing. */
  function describeRemaining(roleList) {
    return roleList
      .map((role) => ({ role, staffing: describeStaffing(role), critical: getCriticalOpenSpots(role) }))
      .filter(({ staffing }) => !staffing.ended);
  }

  function countSpots(list) {
    const limited = list.filter(({ staffing }) => staffing.total !== null);
    const total = sum(limited, ({ staffing }) => staffing.total);
    const open = sum(limited, ({ staffing }) => staffing.open);
    return { total, open, filled: total - open };
  }

  function isUrgent({ role, staffing, critical }) {
    if (critical > 0 || needsMarshals(role)) return true;
    return staffing.needsPeople && staffing.filled / staffing.total < 0.5 && getApproxDaysUntilScheduleEnd(role) <= SOON_DAYS;
  }

  /** Race course marshals first, then critical gaps, then the soonest. */
  function compareUrgency(a, b) {
    return compareMarshalNeed(a.role, b.role) || Number(b.critical > 0) - Number(a.critical > 0) || compareSchedule(a, b);
  }

  function compareSchedule(a, b) {
    const [first, second] = [a, b].map(({ role }) => getRoleScheduleSortTime(role));
    // Two roles without a date are both infinite, so compare before subtracting.
    if (first !== second) return first - second;
    return String(a.role.start_time ?? '').localeCompare(String(b.role.start_time ?? ''));
  }

  function groupByDay(list) {
    const days = new Map();
    for (const item of list.toSorted(compareSchedule)) {
      const key = getRoleScheduleGroupKey(item.role);
      if (!days.has(key)) {
        const label = formatRoleScheduleDate(item.role, 'long');
        days.set(key, { key, label: label === 'Flexible' ? 'Flexible date' : label, items: [] });
      }
      days.get(key).items.push(item);
    }
    return [...days.values()].map((day) => ({ ...day, spots: countSpots(day.items) }));
  }

  function describeNextShift(list) {
    const dates = list.map(({ role }) => role.event_date).filter(Boolean).sort();
    if (dates.length === 0) return '';
    const days = Math.round((parseEventDate(dates[0].slice(0, 10)) - parseEventDate(getTodayDateInPacific())) / 86400000);
    if (days <= 0) return 'The next shift is today.';
    return days === 1 ? 'The next shift is tomorrow.' : `The next shift is in ${days} days.`;
  }

  /** Teams with a role that has no leader of any kind, so its volunteers have no one to contact. */
  function findTeamsWithoutLeader(list) {
    const teams = new Map();
    for (const { role } of list) {
      if (role.domain && !role.domain.leader && !role.direct_leader) teams.set(role.domain.id, role.domain.name);
    }
    return [...teams.values()].sort((a, b) => a.localeCompare(b));
  }

  function toggleDay(key) {
    const next = new Set(openDays);
    if (!next.delete(key)) next.add(key);
    openDays = next;
  }

  const firstRows = (list, showAll) => (showAll || list.length <= MOST_ROWS ? list : list.slice(0, FIRST_ROWS));
  const rosterHref = (role) => `#/admin/roles?roster=${encodeURIComponent(role.id)}`;
  const listNames = (names) => new Intl.ListFormat('en', { type: 'conjunction' }).format(names);

  $: remaining = describeRemaining($roles);
  $: spots = countSpots(remaining);
  $: criticalOpen = sum(remaining, ({ critical }) => critical);
  $: urgent = remaining.filter(isUrgent).toSorted(compareUrgency);
  $: days = groupByDay(remaining);
  $: teamsWithoutLeader = findTeamsWithoutLeader(remaining);
</script>

<div class="admin-dashboard roles-ui">
  <div class="header">
    <div>
      <h1>Dashboard</h1>
      {#if !loading && !error && $roles.length > 0}
        <p class="summary">
          {#if remaining.length === 0}
            <strong>All shifts are finished.</strong> <a href="#/admin/volunteers/season">Set up next year</a>
          {:else}
            {#if spots.total > 0}
              <strong>{spots.open === 0 ? 'Every spot is filled.' : `${count(spots.open, 'spot')} still open${criticalOpen > 0 ? `, ${criticalOpen} critical` : ''}.`}</strong>
              {spots.filled} of {spots.total} filled.
            {/if}
            {describeNextShift(remaining)}
          {/if}
        </p>
      {/if}
    </div>
    <a href="#/admin/roles/new" class="btn btn-primary"><Icon name="plus" />Create shift</a>
  </div>

  {#if loading}
    <div class="loading">Loading dashboard...</div>
  {:else}
    {#if error}
      <p class="alert alert-error" role="alert">{error}</p>
    {:else if $roles.length === 0}
      <div class="panel message">
        <h2>No shifts yet</h2>
        <p>Create the first one, or upload a CSV from <a href="#/admin/roles">the Shifts page</a>.</p>
      </div>
    {:else if remaining.length > 0}
      <section aria-labelledby="urgent-title">
        <div class="section-header">
          <h2 id="urgent-title">Fill these first</h2>
          {#if urgent.length > 0}<p>Course marshals, critical spots, then shifts less than half full in the next two weeks</p>{/if}
        </div>
        {#if urgent.length === 0}
          <div class="panel message">
            <h3 class="calm">Nothing urgent</h3>
            <p>No critical spots are open, and every shift in the next two weeks is at least half full.</p>
          </div>
        {:else}
          <div class="panel">
            <ul>
              {#each firstRows(urgent, showAllUrgent) as { role, staffing, critical } (role.id)}
                <li>
                  <a class="role" href={rosterHref(role)}>
                    <span class="when">{formatRoleScheduleDate(role, 'short')}{" "}<span class="time">{formatTimeRange(role)}</span></span>
                    <span class="what">
                      <span class="role-name">{role.name}</span>
                      <span class="role-notes">
                        {#if critical > 0}<span class="critical"><Icon name="alert" />{critical} critical open</span>{/if}
                        <span>{role.domain?.name ?? 'No team'}</span>
                      </span>
                    </span>
                    <span class="meter"><StaffingMeter {staffing} /></span>
                    <span class="go"><Icon name="chevron" /></span>
                  </a>
                </li>
              {/each}
            </ul>
            {#if urgent.length > MOST_ROWS}
              <button type="button" class="show-all" aria-expanded={showAllUrgent} on:click={() => (showAllUrgent = !showAllUrgent)}>
                {showAllUrgent ? 'Show fewer' : `Show all ${urgent.length} shifts`}
              </button>
            {/if}
          </div>
        {/if}
      </section>
    {/if}

    <div class="columns" class:single={remaining.length === 0}>
      {#if remaining.length > 0}
        <section aria-labelledby="days-title">
          <div class="section-header"><h2 id="days-title">Day by day</h2><p><a href="#/race-day">Race-day list and check-in</a></p></div>
          <div class="panel">
            <ul>
              {#each firstRows(days, showAllDays) as day (day.key)}
                {@const isOpen = openDays.has(day.key)}
                <li>
                  <h3>
                    <button type="button" class="day-toggle" aria-expanded={isOpen} aria-controls={isOpen ? `day-${day.key}` : undefined} on:click={() => toggleDay(day.key)}>
                      <span class="day-title">
                        <span class="day-name">{day.label}</span>
                        <span class="day-count">{count(day.items.length, 'shift')}{#if day.spots.total > 0}{" · "}{day.spots.filled} of {day.spots.total} filled{/if}</span>
                      </span>
                      <span class="status" class:needs-people={day.spots.open > 0} class:full={day.spots.total > 0 && day.spots.open === 0}>
                        {#if day.spots.open > 0}{day.spots.open} open{:else if day.spots.total > 0}All filled{/if}
                      </span>
                      <span class="chevron"><Icon name="chevron" /></span>
                      {#if day.spots.total > 0}
                        <span class="track" class:full={day.spots.open === 0} aria-hidden="true"><span style="width: {(day.spots.filled / day.spots.total) * 100}%"></span></span>
                      {/if}
                    </button>
                  </h3>
                  {#if isOpen}
                    <ul class="day-roles" id="day-{day.key}">
                      {#each day.items as { role, staffing } (role.id)}
                        <li>
                          <a href={rosterHref(role)}>
                            <span class="day-role">{role.name}</span>
                            <span class="status" class:needs-people={staffing.needsPeople} class:full={staffing.full}>{staffing.label}</span>
                          </a>
                        </li>
                      {/each}
                    </ul>
                  {/if}
                </li>
              {/each}
            </ul>
            {#if days.length > MOST_ROWS}
              <button type="button" class="show-all" aria-expanded={showAllDays} on:click={() => (showAllDays = !showAllDays)}>
                {showAllDays ? 'Show fewer' : `Show all ${days.length} days`}
              </button>
            {/if}
          </div>
        </section>
      {/if}

      <section aria-labelledby="tasks-title">
        <div class="section-header"><h2 id="tasks-title">Before race day</h2></div>
        <div class="panel tasks">
          {#if waiverError}
            <div class="task">
              <div><h3>Waivers</h3><p>We couldn’t check who has signed.</p></div>
              <button type="button" class="btn" on:click={checkWaivers}>Try again</button>
            </div>
          {:else if unsignedCount > 0}
            <div class="task">
              <div>
                <h3>{unsignedCount === 1 ? '1 volunteer hasn’t' : `${unsignedCount} volunteers haven’t`} signed the waiver</h3>
                <p>{unsignedCount === 1 ? 'They have' : 'They all have'} a confirmed shift.</p>
              </div>
              <a class="btn" href="#/admin/communications?recipient=waiver_unsigned">Send reminder</a>
            </div>
          {/if}
          {#if teamsWithoutLeader.length > 0}
            <div class="task">
              <div>
                <h3>{teamsWithoutLeader.length === 1 ? `${teamsWithoutLeader[0]} has no leader` : `${teamsWithoutLeader.length} teams have no leader`}</h3>
                <p>{teamsWithoutLeader.length === 1 ? 'Its volunteers have no one to contact.' : `${listNames(teamsWithoutLeader)}.`}</p>
              </div>
              <a class="btn" href="#/admin/roles?show=no-leader">Assign {teamsWithoutLeader.length === 1 ? 'leader' : 'leaders'}</a>
            </div>
          {/if}
          <MeetingPointsEditor compact />
        </div>
      </section>
    </div>
    <Outcomes />
  {/if}
</div>

<style>
  .admin-dashboard { max-width: 1040px; margin: 0 auto; padding-bottom: 4rem; }

  .header { display: flex; justify-content: space-between; align-items: center; gap: var(--spacing-lg); }
  .header h1 { margin: 0; }
  .summary { margin: var(--spacing-sm) 0 0; color: var(--text-secondary); font-size: 1.125rem; }
  .summary strong { color: var(--text-primary); font-weight: 600; }

  .loading { padding: 3rem var(--spacing-md); color: var(--text-secondary); text-align: center; }

  .section-header { display: flex; align-items: baseline; justify-content: space-between; gap: 0.75rem; margin: var(--spacing-xl) 0 0.75rem; }
  .section-header h2 { margin: 0; font-size: 1.375rem; }
  .section-header p { color: var(--text-secondary); font-size: 0.9375rem; }

  ul { margin: 0; padding: 0; list-style: none; }
  h3 { margin: 0; font-size: 1rem; }

  .panel { border: 1px solid var(--border-color); border-radius: var(--radius-lg); background: var(--bg-primary); }
  .panel > ul > li + li { border-top: 1px solid var(--border-color); }
  .message { padding: var(--spacing-lg) 1.25rem; color: var(--text-secondary); }
  .message h2,
  .message h3 { margin: 0; font-size: 1.125rem; font-weight: 600; }
  .message h2 { color: var(--text-primary); }
  .header + .message { margin-top: var(--spacing-xl); }
  .calm { color: var(--success-text); }

  .role {
    display: grid;
    grid-template-columns: 9rem minmax(0, 1fr) auto auto;
    gap: 0.25rem 1.25rem;
    align-items: center;
    padding: var(--spacing-md) 1.25rem;
    border-radius: var(--radius-lg);
    color: var(--text-primary);
    line-height: 1.4;
    text-decoration: none;
  }
  .when { font-weight: 600; }
  .time { display: block; color: var(--text-secondary); font-size: 0.9375rem; font-weight: 400; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .role-name,
  .day-name { display: block; font-size: 1.125rem; font-weight: 600; overflow-wrap: anywhere; }
  .role-notes { display: flex; flex-wrap: wrap; gap: 0 0.875rem; color: var(--text-secondary); font-size: 0.9375rem; }
  .critical { display: inline-flex; align-items: center; gap: 0.375rem; color: var(--warning-text); font-weight: 600; }
  .go { display: flex; color: var(--text-secondary); font-size: 1.125rem; transform: rotate(-90deg); }

  .show-all {
    width: 100%;
    min-height: 48px;
    border: 0;
    border-top: 1px solid var(--border-color);
    border-radius: 0 0 var(--radius-lg) var(--radius-lg);
    background: none;
    color: var(--primary-color);
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .columns { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 0 var(--spacing-lg); align-items: start; }
  .columns.single { grid-template-columns: minmax(0, 1fr); }

  .day-toggle {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    gap: var(--spacing-sm) var(--spacing-md);
    align-items: center;
    width: 100%;
    padding: var(--spacing-md) 1.25rem;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text-primary);
    font-size: 1rem;
    line-height: 1.4;
    text-align: left;
  }
  /* The shared press effect would shift a full-width row. */
  .day-toggle:active,
  .show-all:active { transform: none; }
  .day-count { color: var(--text-secondary); font-size: 0.9375rem; font-weight: 400; }
  .status { color: var(--text-secondary); font-size: 0.9375rem; font-weight: 600; white-space: nowrap; }
  .status.needs-people { color: var(--warning-text); }
  .status.full { color: var(--success-text); }
  .chevron { display: flex; color: var(--text-secondary); font-size: 1.125rem; transition: transform 150ms var(--ease-out); }
  .day-toggle[aria-expanded='true'] .chevron { transform: rotate(180deg); }
  .track { grid-column: 1 / -1; height: 8px; overflow: hidden; border-radius: var(--radius-sm); background: var(--bg-tertiary); }
  .track span { display: block; height: 100%; background: var(--text-secondary); }
  .track.full span { background: var(--success-color); }

  .day-roles { padding: 0 1.25rem 0.75rem; }
  .day-roles a {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    min-height: 44px;
    border-top: 1px solid var(--border-color);
    color: var(--text-primary);
    font-size: 0.9375rem;
    text-decoration: none;
  }
  .day-role { min-width: 0; overflow-wrap: anywhere; }

  .task { display: flex; align-items: center; justify-content: space-between; gap: var(--spacing-md); padding: var(--spacing-md) 1.25rem; border-bottom: 1px solid var(--border-color); }
  .task > div { min-width: 0; }
  .task h3 { line-height: 1.35; overflow-wrap: anywhere; }
  .task p { color: var(--text-secondary); font-size: 0.9375rem; line-height: 1.45; }

  @media (hover: hover) and (pointer: fine) {
    .role:hover .role-name,
    .day-toggle:hover .day-name,
    .day-roles a:hover .day-role { color: var(--primary-color); }
    .show-all:hover { background: var(--bg-tertiary); }
  }

  @media (prefers-reduced-motion: reduce) {
    .chevron { transition: none; }
  }

  @media (max-width: 900px) {
    .columns { grid-template-columns: minmax(0, 1fr); }
  }

  @media (max-width: 640px) {
    .header { display: block; }
    .header .btn { width: 100%; margin-top: var(--spacing-md); }
    .summary { font-size: 1rem; }
    .section-header { display: block; margin-top: var(--spacing-lg); }
    .role { grid-template: 'when go' 'what what' 'meter meter' / minmax(0, 1fr) auto; gap: 0.375rem 0.75rem; padding: var(--spacing-md); }
    .when { grid-area: when; }
    .time { display: inline; margin-left: var(--spacing-xs); }
    .what { grid-area: what; }
    .meter { grid-area: meter; }
    .go { grid-area: go; }
    .day-toggle,
    .task { padding: var(--spacing-md); }
    .day-roles { padding: 0 var(--spacing-md) 0.75rem; }
  }
</style>
