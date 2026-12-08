<script>
  import { roles } from '../../lib/stores/roles';
  import { jobGuide } from '../../lib/jobGuides';
  import { roleGroups, rolePages } from '../../lib/rolePages';
  import { formatRoleScheduleDate, formatTimeRange, getRoleScheduleSortTime, isRoleScheduleInPast } from '../../lib/utils/timeDisplay';

  export let params = {};

  let shifts = [];
  let shiftsError = '';
  let shiftsLoading = false;
  let loadToken = 0;
  let loadedFor = '';

  $: pageId = params?.id || '';
  $: page = pageId ? rolePages[pageId] : null;

  function spotsOpen(shift) {
    return Math.max((shift.positions_total || 0) - (shift.positions_filled || 0), 0);
  }

  function shiftListErrorMessage(err) {
    const message = err?.message || '';
    if (err?.name === 'TimeoutError' || /timed out/i.test(message)) {
      return 'Request timed out. Check your connection or try again.';
    }
    return 'Shifts could not load. Check your connection and try again.';
  }

  function firstTimeLine(value) {
    if (value === 'Yes') return 'First-time volunteers can do this job.';
    if (value === 'Better with experience') return 'Better with experience.';
    return value;
  }

  async function loadShifts() {
    const token = ++loadToken;
    shiftsError = '';
    shiftsLoading = true;
    try {
      const rows = await roles.fetchRoles();
      if (token !== loadToken) return;
      shifts = rows || [];
    } catch (err) {
      if (token !== loadToken) return;
      shifts = [];
      shiftsError = shiftListErrorMessage(err);
    } finally {
      if (token === loadToken) shiftsLoading = false;
    }
  }

  $: if (page && loadedFor !== pageId) {
    loadedFor = pageId;
    loadShifts();
  }

  $: openShifts = (shifts || [])
    .filter((shift) => jobGuide(shift).page === pageId && spotsOpen(shift) > 0 && !isRoleScheduleInPast(shift))
    .sort((a, b) => getRoleScheduleSortTime(a) - getRoleScheduleSortTime(b) || (a.name || '').localeCompare(b.name || ''));
</script>

<article class="role-guide">
  {#if !pageId}
    <h1>Volunteer roles</h1>
    <p class="lede">Each role lists its duties, time commitment, and required checks. Open shifts for that role show the date and hours.</p>
    {#each roleGroups as group (group.name)}
      <h2>{group.name}</h2>
      <ul class="role-index">
        {#each group.ids as id (id)}
          <li><a href="#/roles/{id}">{rolePages[id].name}</a></li>
        {/each}
      </ul>
    {/each}
    <p class="nav-links"><a href="#/volunteer">Browse open shifts</a></p>
  {:else if !page}
    <h1>Volunteer roles</h1>
    <p>This role isn't listed.</p>
    <p class="nav-links">
      <a href="#/roles">All roles</a>
      <a href="#/volunteer">Browse open shifts</a>
    </p>
  {:else}
    <p class="nav-links">
      <a href="#/roles">All roles</a>
      <a href="#/volunteer">Browse open shifts</a>
    </p>
    <h1>{page.name}</h1>
    <p class="summary">{page.summary}</p>

    <h2>Duties</h2>
    <ul>
      {#each page.duties as duty}
        <li>{duty}</li>
      {/each}
    </ul>

    <h2>Time commitment</h2>
    <ul>
      <li>{page.when}</li>
      <li>{page.days}</li>
      <li>A shift of this role lists the exact date and hours.</li>
    </ul>

    <h2>Required checks</h2>
    <ul>
      <li>{page.experience}</li>
      <li>{firstTimeLine(page.firstTime)}</li>
      <li>Everyone signs the liability waiver.</li>
      <li>A parent or guardian signs for anyone under 18.</li>
    </ul>

    <p>
      <a
        href="https://berkeleyomnium.com/volunteer/roles#{pageId}"
        target="_blank"
        rel="noopener"
        aria-label="Full description on berkeleyomnium.com, opens in a new tab"
      >Full description on berkeleyomnium.com<span aria-hidden="true"> ↗</span></a>
    </p>

    <h2>Open shifts</h2>
    {#if shiftsError}
      <p class="shifts-alert" role="alert">{shiftsError}</p>
      <button type="button" class="retry" on:click={loadShifts}>Try again</button>
    {:else if shiftsLoading}
      <p class="shifts-note">Loading open shifts…</p>
    {:else if openShifts.length === 0}
      <p class="shifts-note">No open shifts for this role right now.</p>
    {:else}
      <ul class="shift-list">
        {#each openShifts as shift (shift.id)}
          <li>
            <a href="#/signup/{shift.id}">
              <span class="shift-name">{shift.name}</span>
              <span class="shift-meta">{formatRoleScheduleDate(shift, 'long')} · {formatTimeRange(shift)} · {spotsOpen(shift)} spot{spotsOpen(shift) === 1 ? '' : 's'} open</span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</article>

<style>
  .role-guide {
    max-width: 40rem;
    margin: 0 auto;
    padding: 1.5rem 1rem 3rem;
    color: var(--text-primary);
    overflow-wrap: anywhere;
  }

  h1 {
    margin: 0 0 0.75rem;
    font-size: 1.375rem;
    line-height: 1.2;
  }

  h2 {
    margin: 1.75rem 0 0.5rem;
    font-size: 1.125rem;
  }

  .lede,
  .summary,
  .shifts-note {
    margin: 0;
    line-height: 1.6;
  }

  .summary {
    margin-bottom: 0.25rem;
  }

  ul {
    margin: 0.5rem 0 0;
    padding-left: 1.25rem;
    line-height: 1.6;
  }

  li + li {
    margin-top: 0.35rem;
  }

  .role-index {
    list-style: none;
    padding: 0;
  }

  .role-index a,
  .nav-links a,
  .shift-list a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    min-width: 44px;
  }

  .nav-links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.25rem;
    margin: 0 0 1rem;
  }

  a:focus-visible,
  .retry:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .shifts-alert {
    margin: 0.75rem 0 0;
    color: var(--danger-text);
    background: var(--danger-surface);
    border: 1px solid var(--danger-border);
    border-radius: 6px;
    padding: 0.75rem 1rem;
  }

  .retry {
    margin-top: 0.75rem;
    min-height: 44px;
    padding: 0.75rem 1.25rem;
    border: 0;
    border-radius: 6px;
    background: var(--primary-button-bg);
    color: #fff;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .retry:hover {
    background: var(--primary-hover);
  }

  .shift-list {
    list-style: none;
    padding: 0;
  }

  .shift-list a {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0.15rem;
    padding: 0.35rem 0;
    text-decoration: underline;
    text-underline-offset: 0.16em;
  }

  .shift-name {
    font-weight: 600;
  }

  .shift-meta {
    color: var(--text-secondary);
    font-size: 0.9375rem;
    text-decoration: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .retry {
      transition: none;
    }
  }
</style>
