<script>
  import './roles/roles-ui.css';
  import { onMount } from 'svelte';
  import { push, querystring } from 'svelte-spa-router';
  import ActionsMenu from '../../lib/components/ActionsMenu.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import { affiliations } from '../../lib/stores/affiliations';
  import { auth } from '../../lib/stores/auth';
  import { activeRosterYear, archivedVolunteers, volunteers } from '../../lib/stores/volunteers';
  import { notify } from '../../lib/stores/notifications';
  import { waiver } from '../../lib/stores/waiver';
  import { downloadFile, shiftRosterCsv, volunteerListCsv } from '../../lib/volunteerExports';
  import { hasCurrentWaiver, volunteersNeedingWaiver } from '../../lib/waiverReminders';
  import { formatRoleScheduleDate, formatTimeRange, getRoleScheduleSortTime, getTodayDateInPacific } from '../../lib/utils/timeDisplay';
  import NicaTeams from './volunteers/NicaTeams.svelte';
  import VolunteerManagementDialogs from './volunteers/VolunteerManagementDialogs.svelte';
  import VolunteerRow from './volunteers/VolunteerRow.svelte';

  const quickFilters = [
    { id: 'all', label: 'All' },
    { id: 'waiver', label: 'Waiver needed' },
    { id: 'no-shift', label: 'No shift' },
    { id: 'staff', label: 'Leaders and admins' }
  ];
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const byLastName = (a, b) =>
    collator.compare(a.last_name || '', b.last_name || '') || collator.compare(a.first_name || '', b.first_name || '');
  const sortOrders = {
    last: { label: 'Sort by last name', compare: byLastName },
    first: { label: 'Sort by first name', compare: (a, b) => collator.compare(a.first_name || '', b.first_name || '') || byLastName(a, b) },
    hours: { label: 'Sort by most hours', compare: (a, b) => b.totalHours - a.totalHours || byLastName(a, b) }
  };

  let dialogs;
  let loading = true;
  let error = '';
  let waiverVersion = null;
  let waiverError = false;

  let query = '';
  let quickFilter = 'all';
  let shiftId = '';
  let affiliationId = '';
  let sortBy = 'last';
  let showPast = false;
  /** On phones the menus stay behind a button. */
  let showMenus = false;
  let openPeople = new Set();
  /** People changed while the current filters are on. They stay listed even if they no longer match. */
  let changedPeople = new Set();

  onMount(async () => {
    const session = await auth.ensureAdminRouteReady();
    if (!session.isAdmin) {
      push('/volunteer');
      return;
    }

    affiliations.fetchAffiliations().catch(() => {});
    try {
      await Promise.all([reload(), loadWaiverVersion()]);
    } catch (err) {
      error = err.message;
    } finally {
      loading = false;
    }
  });

  const reload = () => volunteers.fetchVolunteers({ includeEmergencyContacts: true });

  async function loadWaiverVersion() {
    waiverError = false;
    try {
      waiverVersion = (await waiver.fetchCurrentWaiver())?.version ?? 1;
    } catch (err) {
      console.error('Failed to load the current waiver:', err);
      waiverError = true;
    }
  }

  const count = (number, noun) => `${number} ${noun}${number === 1 ? '' : 's'}`;

  function summarize(withShift, unsigned, version) {
    const have = `${withShift} ${withShift === 1 ? 'has' : 'have'} a shift`;
    if (withShift === 0) return 'No one has a shift yet.';
    if (version === null) return `${have}.`;
    if (unsigned === 0) return `${have}, and everyone with a shift has signed the waiver.`;
    return `${have}, and ${unsigned} of them still ${unsigned === 1 ? 'needs' : 'need'} to sign the waiver.`;
  }

  function collectShifts(people) {
    const shifts = new Map();
    for (const { confirmedSignups } of people) {
      for (const { role } of confirmedSignups) if (role) shifts.set(role.id, role);
    }
    return [...shifts.values()].sort((a, b) =>
      a.name.localeCompare(b.name) || getRoleScheduleSortTime(a) - getRoleScheduleSortTime(b)
    );
  }

  function matches(person, { query, quickFilter, shiftId, affiliationId, needsWaiver }) {
    if (shiftId && !person.confirmedSignups.some((signup) => signup.role?.id === shiftId)) return false;
    if (affiliationId && person.team_club_affiliation_id !== affiliationId) return false;
    if (quickFilter === 'waiver' && !needsWaiver.has(person.id)) return false;
    if (quickFilter === 'no-shift' && person.totalSignups > 0) return false;
    if (quickFilter === 'staff' && person.role === 'volunteer') return false;
    return `${person.first_name || ''} ${person.last_name || ''} ${person.email}`.toLowerCase().includes(query.trim().toLowerCase());
  }

  function waiverStatus(person, version, needsWaiver) {
    if (version === null) return null;
    if (needsWaiver.has(person.id)) return 'needed';
    return hasCurrentWaiver(person, version) ? 'signed' : 'unsigned';
  }

  function togglePerson(id) {
    const next = new Set(openPeople);
    if (!next.delete(id)) next.add(id);
    openPeople = next;
  }

  async function reloadAfterChange(id) {
    changedPeople = new Set([...changedPeople, id]);
    try {
      await reload();
    } catch (err) {
      // The change itself was saved, so this must not read as a failed save.
      console.error('Failed to refresh the volunteers:', err);
      notify('Saved, but the list couldn’t refresh. Reload the page to see the change.', { tone: 'error' });
    }
  }

  function exportList() {
    const describeWaiver = (person) => {
      const status = waiverStatus(person, waiverVersion, needsWaiver);
      if (status === null) return '';
      return status === 'signed' ? 'Yes' : 'No';
    };
    downloadFile(volunteerListCsv(exported, describeWaiver), `volunteers-${getTodayDateInPacific()}.csv`, 'text/csv');
  }

  function exportRoster() {
    downloadFile(shiftRosterCsv(exported, shiftId), `volunteer-roster-${getTodayDateInPacific()}.csv`, 'text/csv');
  }

  $: view = new URLSearchParams($querystring).get('view') === 'nica' ? 'nica' : 'people';
  $: everyone = [...$volunteers, ...$archivedVolunteers];
  // A shift from last season can have people from both lists.
  $: listed = showPast ? $archivedVolunteers : shiftId ? everyone : $volunteers;
  $: shifts = collectShifts(everyone);
  $: needsWaiver = new Set(waiverVersion === null ? [] : volunteersNeedingWaiver($volunteers, waiverVersion).map(({ id }) => id));
  $: teamNames = new Map($affiliations.map(({ id, name }) => [id, name]));
  $: filters = { query, quickFilter, shiftId, affiliationId, needsWaiver };
  $: resetChanged(query, quickFilter, shiftId, affiliationId, showPast);
  $: shown = listed
    .filter((person) => changedPeople.has(person.id) || matches(person, filters))
    .toSorted(sortOrders[sortBy].compare);
  $: exported = shiftId ? shown : listed;
  $: menusInUse = [shiftId, affiliationId, showPast, sortBy !== 'last'].filter(Boolean).length;

  function resetChanged() {
    changedPeople = new Set();
  }
</script>

<div class="users roles-ui">
  <div class="header">
    <div>
      <h1>Users</h1>
      {#if !loading && $volunteers.length > 0}
        <p class="summary">
          <strong>{count($volunteers.length, 'volunteer')}{$activeRosterYear ? ` in the ${$activeRosterYear} season` : ''}.</strong>
          {summarize($volunteers.filter((person) => person.totalSignups > 0).length, needsWaiver.size, waiverVersion)}
        </p>
      {/if}
    </div>
    <div class="header-actions">
      <button type="button" class="btn btn-primary" on:click={() => dialogs.openAddVolunteerModal()}><Icon name="plus" />Add volunteer</button>
      <ActionsMenu
        text="More"
        items={[
          { label: 'Export list', onSelect: exportList },
          { label: 'Export shift roster', onSelect: exportRoster },
          { label: 'Start a new season', href: '#/admin/volunteers/season' }
        ]}
      />
    </div>
  </div>

  <nav class="views" aria-label="Users views">
    <a href="#/admin/volunteers" aria-current={view === 'people' ? 'page' : undefined}>Volunteers</a>
    <a href="#/admin/volunteers?view=nica" aria-current={view === 'nica' ? 'page' : undefined}>NICA teams</a>
  </nav>

  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

  {#if loading}
    <div class="loading">Loading volunteers...</div>
  {:else if error}
    <!-- The message above says why there is no list. -->
  {:else if view === 'nica'}
    <NicaTeams />
  {:else if everyone.length === 0}
    <div class="empty">
      <h2>No volunteers yet</h2>
      <p>People appear here once they sign up, or you can add them.</p>
    </div>
  {:else}
    {#if waiverError}
      <div class="alert alert-error waiver-error" role="alert">
        <span>We couldn’t check who has signed the waiver.</span>
        <button type="button" class="btn" on:click={loadWaiverVersion}>Try again</button>
      </div>
    {/if}
    <div class="tools">
      <input type="search" placeholder="Search by name or email" aria-label="Search by name or email" bind:value={query} />
      <div class="filters" role="group" aria-label="Show volunteers">
        {#each quickFilters as filter (filter.id)}
          <button type="button" aria-pressed={quickFilter === filter.id} on:click={() => (quickFilter = filter.id)}>{filter.label}</button>
        {/each}
      </div>
      <button type="button" class="btn menus-toggle" aria-expanded={showMenus} aria-controls="user-menus" on:click={() => (showMenus = !showMenus)}>
        {showMenus ? 'Hide filters' : 'Filter and sort'}{menusInUse > 0 ? ` (${menusInUse} on)` : ''}
      </button>
      <div class="menus" class:open={showMenus} id="user-menus">
        <select aria-label="Shift" bind:value={shiftId}>
          <option value="">Any shift</option>
          {#each shifts as shift (shift.id)}
            <option value={shift.id}>{shift.name} · {formatRoleScheduleDate(shift, 'long')} · {formatTimeRange(shift)}</option>
          {/each}
        </select>
        <select aria-label="Team or club" bind:value={affiliationId}>
          <option value="">Any team or club</option>
          {#each $affiliations as affiliation (affiliation.id)}<option value={affiliation.id}>{affiliation.name}</option>{/each}
        </select>
        <select aria-label="Sort" bind:value={sortBy}>
          {#each Object.entries(sortOrders) as [id, { label }] (id)}<option value={id}>{label}</option>{/each}
        </select>
        {#if $activeRosterYear}
          <label class="past"><input type="checkbox" bind:checked={showPast} />Past seasons</label>
        {/if}
      </div>
    </div>

    <p class="count" role="status">
      {shown.length === listed.length ? count(listed.length, 'volunteer') : `${shown.length} of ${count(listed.length, 'volunteer')}`}{showPast ? ' from past seasons' : ''}{shiftId && !showPast && $archivedVolunteers.length > 0 ? ', including past seasons' : ''}
    </p>

    {#if shown.length > 0}
      <div class="people">
        {#each shown as volunteer (volunteer.id)}
          <VolunteerRow
            {volunteer}
            teamName={teamNames.get(volunteer.team_club_affiliation_id)}
            waiverStatus={waiverStatus(volunteer, waiverVersion, needsWaiver)}
            isOpen={openPeople.has(volunteer.id)}
            onToggle={() => togglePerson(volunteer.id)}
            onEdit={() => dialogs.openEditModal(volunteer)}
            onReload={() => reloadAfterChange(volunteer.id)}
          />
        {/each}
      </div>
    {:else}
      <p class="no-match">{listed.length === 0 ? 'No one is listed here yet.' : 'No one matches. Try another name or filter.'}</p>
    {/if}
  {/if}
</div>

<VolunteerManagementDialogs bind:this={dialogs} />

<style>
  .users { max-width: 1040px; margin: 0 auto; padding-bottom: 4rem; }
  .header { display: flex; justify-content: space-between; align-items: center; gap: var(--spacing-lg); }
  .header h1 { margin: 0; }
  .header-actions { display: flex; align-items: center; gap: var(--spacing-sm); }
  .summary { margin: var(--spacing-sm) 0 0; color: var(--text-secondary); font-size: 1.125rem; }
  .summary strong { color: var(--text-primary); font-weight: 600; }

  .views { display: flex; gap: var(--spacing-lg); margin-top: var(--spacing-lg); border-bottom: 1px solid var(--border-color); }
  .views a {
    display: flex;
    align-items: center;
    min-height: 44px;
    margin-bottom: -1px;
    border-bottom: 2px solid transparent;
    color: var(--text-secondary);
    font-weight: 600;
    text-decoration: none;
  }
  .views a[aria-current] { border-color: var(--primary-color); color: var(--text-primary); }

  .loading { padding: 3rem var(--spacing-md); color: var(--text-secondary); text-align: center; }
  .empty { padding: var(--spacing-xl) 0; color: var(--text-secondary); }
  .empty h2 { color: var(--text-primary); font-size: 1.375rem; }
  .waiver-error { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; }

  .tools { display: flex; flex-wrap: wrap; gap: var(--spacing-sm); margin-top: var(--spacing-lg); }
  .tools :is(input[type='search'], select) {
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 1rem;
  }
  .tools input[type='search'] { width: 19rem; }
  .tools input::placeholder { color: var(--text-secondary); opacity: 1; }
  .filters { display: flex; gap: var(--spacing-xs); }
  .filters button {
    min-height: 44px;
    padding: 0 0.875rem;
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--text-secondary);
    font-size: 0.9375rem;
    white-space: nowrap;
  }
  .filters button[aria-pressed='true'] { background: var(--bg-tertiary); color: var(--text-primary); font-weight: 600; }
  .menus-toggle { display: none; }
  .menus { display: flex; flex-wrap: wrap; gap: var(--spacing-sm); width: 100%; }
  .menus select { max-width: 20rem; }
  .past { display: flex; align-items: center; gap: var(--spacing-sm); min-height: 44px; padding: 0 var(--spacing-xs); color: var(--text-secondary); font-size: 0.9375rem; }
  .past input { width: 18px; height: 18px; margin: 0; accent-color: var(--primary-button-bg); }

  .count { margin: 1.25rem 0 var(--spacing-sm); color: var(--text-secondary); font-size: 0.9375rem; }
  .people { border: 1px solid var(--border-color); border-radius: var(--radius-lg); background: var(--bg-primary); }
  .no-match { padding: var(--spacing-lg) 0; color: var(--text-secondary); }

  @media (hover: hover) and (pointer: fine) {
    .views a:hover, .filters button:hover { color: var(--text-primary); }
  }
  @media (max-width: 640px) {
    .header { display: block; }
    .header-actions { margin-top: var(--spacing-md); }
    .header-actions .btn { flex: 1; }
    .summary { font-size: 1rem; }
    .views, .tools { margin-top: var(--spacing-md); }
    .tools input[type='search'] { width: 100%; }
    .filters { display: grid; grid-template-columns: 1fr 1fr; width: 100%; }
    .filters button { padding: 0 var(--spacing-sm); }
    .menus-toggle { display: flex; width: 100%; }
    .menus { display: none; }
    .menus.open { display: grid; grid-template-columns: minmax(0, 1fr); }
    .menus select { width: 100%; max-width: none; }
  }
</style>
