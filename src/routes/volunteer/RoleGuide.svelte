<script>
  import { publicTitle, scheduleSummary, flexibleRemote, remoteTimeEstimate } from '../../lib/shiftReadiness';
  import ShiftVolunteerNames from '../../lib/components/ShiftVolunteerNames.svelte';
  import CourseMarshalPlace from '../../lib/components/CourseMarshalPlace.svelte';
  import { auth } from '../../lib/stores/auth';
  import { fetchPublicShiftNames } from '../../lib/shiftNameSharing';
  import { fetchPublicShiftLeaders, fetchStaffShiftRoster, isShiftStaff } from '../../lib/shiftRoster';
  import { roles } from '../../lib/stores/roles';
  import { jobGuide } from '../../lib/jobGuides';
  import { teamPhoto } from '../../lib/teamPhotos';
  import { roleGroups, rolePages } from '../../lib/rolePages';
  import { vehicleGasNote } from '../../lib/vehicleGas';
  import BhrrRegistrationPlace from '../../lib/components/BhrrRegistrationPlace.svelte';
  import { PHASES, phasesOf, raceOf, raceLabels, experienceLevel, welcomesFirstTimers } from '../../lib/roleTimeline';
  import { formatRoleScheduleDate, getRoleScheduleSortTime, isRoleScheduleInPast } from '../../lib/utils/timeDisplay';

  export let params = {};

  let shifts = [];
  let shiftsError = '';
  let shiftsLoading = false;
  let shiftsLoaded = false;
  let loadToken = 0;
  let loadedFor = null;
  let leaders = new Map();
  let publicNames = new Map();
  let staffNames = new Map();

  // Index filters
  let raceFilter = 'all';
  let firstTimersOnly = false;
  const raceFilters = [
    { value: 'all', label: 'All jobs' },
    { value: 'bhrr', label: 'Saturday road race' },
    { value: 'bsc', label: 'Sunday criterium' },
    { value: 'off', label: 'Before or after' },
  ];

  const experienceShort = { 1: 'None needed', 2: 'Helps to know racing', 3: 'Experience needed' };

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

  async function loadShifts() {
    const token = ++loadToken;
    const jobId = pageId;
    leaders = new Map();
    publicNames = new Map();
    staffNames = new Map();
    shiftsError = '';
    shiftsLoading = true;
    try {
      const rows = await roles.fetchRoles();
      if (token !== loadToken) return;
      shifts = rows || [];
      shiftsLoaded = true;
      if (jobId) {
        const listed = shifts.filter((shift) => isOpenShift(shift) && jobGuide(shift).page === jobId);
        void fetchPublicShiftLeaders(listed).then((names) => {
          if (token === loadToken) leaders = names;
        }).catch(() => {});
        void fetchPublicShiftNames(listed).then((names) => {
          if (token === loadToken) publicNames = names;
        }).catch(() => {});
      }
    } catch (err) {
      if (token !== loadToken) return;
      shifts = [];
      shiftsLoaded = false;
      shiftsError = shiftListErrorMessage(err);
    } finally {
      if (token === loadToken) shiftsLoading = false;
    }
  }

  // The index and every listed job show open shifts; an unknown job does not.
  $: if ((!pageId || page) && loadedFor !== pageId) {
    loadedFor = pageId;
    loadShifts();
  }

  function isOpenShift(shift) {
    return spotsOpen(shift) > 0 && !isRoleScheduleInPast(shift);
  }

  $: openShiftsAll = shifts.filter(isOpenShift);
  $: openByJob = openShiftsAll.reduce((counts, shift) => {
    const id = jobGuide(shift).page;
    if (id) counts[id] = (counts[id] || 0) + 1;
    return counts;
  }, {});

  $: openShifts = openShiftsAll
    .filter((shift) => jobGuide(shift).page === pageId)
    .sort((a, b) => getRoleScheduleSortTime(a) - getRoleScheduleSortTime(b) || (a.name || '').localeCompare(b.name || ''));

  $: {
    const userId = $auth.user?.id;
    staffNames = new Map();
    if (userId && isShiftStaff($auth.profile) && openShifts.length && !shiftsLoading) {
      const token = loadToken;
      void fetchStaffShiftRoster(openShifts).then((names) => {
        if (token === loadToken && userId === $auth.user?.id && isShiftStaff($auth.profile)) staffNames = names;
      }).catch(() => {});
    }
  }

  // Every published job once, ordered by when it starts on the race weekend.
  const allJobs = roleGroups
    .flatMap((group) => group.ids)
    .filter((id, index, ids) => rolePages[id] && ids.indexOf(id) === index)
    .map((id) => {
      const job = rolePages[id];
      const phases = phasesOf(job);
      return {
        id,
        job,
        phases,
        race: raceOf(job),
        level: experienceLevel(job),
        firstTimers: welcomesFirstTimers(job),
        start: PHASES.findIndex((phase) => phase.id === phases[0]),
      };
    })
    .sort((a, b) => a.start - b.start || b.phases.length - a.phases.length || a.job.name.localeCompare(b.job.name));

  const totalJobs = allJobs.length;
  const firstTimerJobs = allJobs.filter((item) => item.firstTimers).length;
  const noExperienceJobs = allJobs.filter((item) => item.level === 1).length;

  function matchesRace(item, filter) {
    if (filter === 'all') return true;
    if (filter === 'off') return item.race === 'off';
    return item.race === filter || item.race === 'both';
  }

  $: visibleJobs = allJobs.filter((item) => matchesRace(item, raceFilter) && (!firstTimersOnly || item.firstTimers));

  function clearFilters() {
    raceFilter = 'all';
    firstTimersOnly = false;
  }

  function joined(item, index, step) {
    const neighbor = PHASES[index + step];
    return Boolean(neighbor) && item.phases.includes(PHASES[index].id) && item.phases.includes(neighbor.id);
  }

  $: pagePhases = page ? phasesOf(page) : [];
  $: pageLevel = page ? experienceLevel(page) : 1;
  $: pageFirstTimers = page ? welcomesFirstTimers(page) : false;
  $: photo = page ? teamPhoto(pageId === 'registration' ? 'BHRR registration' : page.name) : null;

  function scrollToShifts() {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('open-shifts')?.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
</script>

<article class="role-guide">
  {#if !pageId}
    <header class="intro">
      <h1>Volunteer jobs</h1>
      <p class="lede">See when each job happens on race weekend and how much experience it takes, then pick a shift.</p>
      <dl class="stats">
        <div><dt>jobs on race weekend</dt><dd>{totalJobs}</dd></div>
        <div><dt>welcome first-time volunteers</dt><dd>{firstTimerJobs}</dd></div>
        <div><dt>need no cycling experience</dt><dd>{noExperienceJobs}</dd></div>
      </dl>
    </header>

    <figure class="weekend" aria-labelledby="weekend-title">
      <figcaption>
        <h2 id="weekend-title">Race weekend at a glance</h2>
        <p>Most jobs happen on race days and need no cycling experience. Planning and outreach start weeks before.</p>
      </figcaption>

      <div class="controls">
        <div class="race-filter" role="group" aria-label="Show jobs for">
          {#each raceFilters as option (option.value)}
            <button type="button" aria-pressed={raceFilter === option.value} on:click={() => (raceFilter = option.value)}>
              {option.label}
            </button>
          {/each}
        </div>
        <label class="first-timer-toggle">
          <input type="checkbox" bind:checked={firstTimersOnly} />
          First-timer friendly only
        </label>
      </div>

      <p class="result-count" role="status">{plural(visibleJobs.length, 'job')}</p>
      {#if shiftsError}
        <div class="index-alert">
          <p class="shifts-alert" role="alert">Open shift counts didn't load. {shiftsError}</p>
          <button type="button" class="retry" on:click={loadShifts}>Try again</button>
        </div>
      {/if}

      <div class="matrix">
        <div class="matrix-head" aria-hidden="true">
          <span class="head-job">Job</span>
          <span class="tier tier-before">Before</span>
          <span class="tier tier-race">Race day</span>
          <span class="tier tier-after">After</span>
          {#each PHASES as phase, index (phase.id)}
            <span class="head-phase" style:grid-column={index + 2}><span class="long">{phase.label}</span><span class="short">{phase.short}</span></span>
          {/each}
          <span class="head-experience">Experience</span>
          <span class="head-open">Open shifts</span>
        </div>

        {#if visibleJobs.length === 0}
          <p class="empty">No jobs match. <button type="button" class="link-button" on:click={clearFilters}>Show all jobs</button></p>
        {:else}
          <ol class="rows">
            {#each visibleJobs as item (item.id)}
              <li class="row">
                <a class="job" href="#/roles/{item.id}">
                  <span class="job-name">{item.job.name}</span>
                  <span class="job-meta">
                    <span>{raceLabels[item.race]}</span>
                    {#if item.firstTimers}<span class="first-timer"><span aria-hidden="true">✓ </span>First-timer friendly</span>{/if}
                  </span>
                </a>
                <span class="phases">
                  {#each PHASES as phase, index (phase.id)}
                    <span class="cell" class:on={item.phases.includes(phase.id)}
                      class:joined-left={joined(item, index, -1)} class:joined-right={joined(item, index, 1)}></span>
                  {/each}
                  <span class="visually-hidden">When: {item.job.when}.</span>
                </span>
                <span class="experience">
                  <span class="meter" aria-hidden="true">
                    {#each [1, 2, 3] as step}<span class:on={step <= item.level}></span>{/each}
                  </span>
                  <span><span class="visually-hidden">Experience: </span>{experienceShort[item.level]}</span>
                </span>
                <span class="open">
                  {#if shiftsLoaded}
                    {#if openByJob[item.id]}
                      <span class="open-count">{plural(openByJob[item.id], 'open shift')}</span>
                    {:else}
                      <span class="open-none">No open shifts</span>
                    {/if}
                  {/if}
                </span>
              </li>
            {/each}
          </ol>
        {/if}
      </div>
    </figure>

    <p class="next-step">
      <a class="primary-action" href="#/volunteer">Browse open shifts</a>
      <a class="external" href="https://berkeleyomnium.com/volunteer/roles" target="_blank" rel="noopener"
        aria-label="Job descriptions on berkeleyomnium.com, opens in a new tab">Job descriptions on berkeleyomnium.com<span aria-hidden="true"> ↗</span></a>
    </p>
  {:else if !page}
    <h1>Volunteer jobs</h1>
    <p>This job isn't listed.</p>
    <p class="crumbs">
      <a href="#/roles">All jobs</a>
      <a href="#/volunteer">Browse open shifts</a>
    </p>
  {:else}
    <p class="crumbs">
      <a href="#/roles">All jobs</a>
      <a href="#/volunteer">Browse open shifts</a>
    </p>

    <header class="job-hero">
      <div class="hero-text">
        <p class="eyebrow">{raceLabels[raceOf(page)]}</p>
        <h1>{page.name}</h1>
        <p class="summary">{page.summary}</p>
        {#if pageId === 'full-race-follow-car'}
          <p class="summary">{vehicleGasNote}</p>
        {/if}
        <button type="button" class="primary-action" on:click={scrollToShifts}>
          {shiftsLoaded && openShifts.length ? `See ${plural(openShifts.length, 'open shift')}` : 'See open shifts'}
        </button>
        <section class="why-volunteer" aria-labelledby="why-volunteer-title">
          <h2 id="why-volunteer-title">Why volunteer?</h2>
          <p>{page.whyVolunteer}</p>
        </section>
      </div>
      {#if photo}
        <picture class="hero-photo">
          {#if photo.avif !== false}<source srcset={`${photo.src}.avif`} type="image/avif" />{/if}
          <img src={`${photo.src}.jpg`} alt={photo.alt} style:object-position={photo.focus} decoding="async" />
        </picture>
      {/if}
    </header>

    <div class="job-layout">
      <aside class="job-aside">
        <section class="panel time" aria-labelledby="time-title">
          <h2 id="time-title">Time commitment</h2>
          <ol class="timeline">
            {#each PHASES as phase (phase.id)}
              <li class:on={pagePhases.includes(phase.id)}>
                <span class="dot" aria-hidden="true"></span>
                <span>{phase.label}</span>
                {#if pagePhases.includes(phase.id)}<span class="visually-hidden">(this job)</span>{/if}
              </li>
            {/each}
          </ol>
          <p class="days">{page.days.replaceAll(': ', ' ').split(', ').join(' · ')}</p>
          <p class="note">Each shift lists its exact date and hours.</p>
        </section>

        <section class="panel shifts" id="open-shifts" aria-labelledby="shifts-title">
          <h2 id="shifts-title">Open shifts</h2>
          {#if shiftsError}
            <p class="shifts-alert" role="alert">{shiftsError}</p>
            <button type="button" class="retry" on:click={loadShifts}>Try again</button>
          {:else if shiftsLoading && !shiftsLoaded}
            <p class="note">Loading open shifts…</p>
          {:else if openShifts.length === 0}
            <p class="note">No open shifts for this job right now. <a href="#/volunteer">See every open shift</a></p>
          {:else}
            <ul class="shift-list">
              {#each openShifts as shift (shift.id)}
                <li>
                  <a href="#/signup/{shift.id}">
                    <span class="shift-name">{publicTitle(shift)}</span>
                    {#if shift.requirements}<span class="shift-meta">Requirements · {shift.requirements}</span>{/if}
                    <span class="shift-meta">{formatRoleScheduleDate(shift, 'long')} · {scheduleSummary(shift)}{#if flexibleRemote(shift)} · {remoteTimeEstimate(shift)}{/if}</span>
                    <span class="shift-meta"><strong>Leader:</strong> {leaders.get(shift.id)?.[0] ?? 'Not assigned'}</span>
                    <ShiftVolunteerNames
                      names={staffNames.get(shift.id) ?? publicNames.get(shift.id) ?? []}
                      confirmedCount={shift.positions_filled}
                      showEmpty
                    />
                    <span class="shift-spots">{plural(spotsOpen(shift), 'spot')} open · Sign up <span aria-hidden="true">→</span></span>
                  </a>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      </aside>

      {#if pageId === 'course-marshal'}
        <div class="marshal-place">
          <CourseMarshalPlace job />
        </div>
      {/if}

      {#if pageId === 'registration'}
        <div class="registration-place">
          <BhrrRegistrationPlace saturday />
        </div>
      {/if}

      <section class="duties" aria-labelledby="duties-title">
        <h2 id="duties-title">Duties</h2>
        <ol class="duty-list">
          {#each page.duties as duty}
            <li>{duty}</li>
          {/each}
        </ol>
      </section>

      <section class="checks" aria-labelledby="checks-title">
        <h2 id="checks-title">Required checks</h2>
        <ul class="check-list">
          <li>
            <span class="meter" aria-hidden="true">{#each [1, 2, 3] as step}<span class:on={step <= pageLevel}></span>{/each}</span>
            <span>{page.experience}</span>
          </li>
          <li class:good={pageFirstTimers}>
            <span class="mark" aria-hidden="true">{pageFirstTimers ? '✓' : '!'}</span>
            <span>{pageFirstTimers ? 'Some shifts suit beginners. Check the individual shift requirements.' : 'Better with experience.'}</span>
          </li>
          {#if page.driving}
            <li><span class="mark" aria-hidden="true">✎</span><span>A <a href="https://usacycling.org/get-involved/support-role/domestic-drive-license" target="_blank" rel="noopener">USA Cycling Domestic Driver License<span class="visually-hidden"> (opens in a new tab)</span></a> and a Motor Vehicle Report submitted through NCSI every two years. A state-issued report isn't accepted.</span></li>
            <li><span class="mark" aria-hidden="true">✓</span><span>USA Cycling's secondary auto insurance covers you while you drive.</span></li>
          {/if}
          <li><span class="mark" aria-hidden="true">✎</span><span>Everyone signs the liability waiver.</span></li>
          <li><span class="mark" aria-hidden="true">✎</span><span>A parent or guardian signs for anyone under 18.</span></li>
        </ul>
        <p class="external-line">
          <a href="https://berkeleyomnium.com/volunteer/roles#{pageId}" target="_blank" rel="noopener"
            aria-label="Full description on berkeleyomnium.com, opens in a new tab">Full description on berkeleyomnium.com<span aria-hidden="true"> ↗</span></a>
        </p>
      </section>
    </div>
  {/if}
</article>

<style>
  .role-guide {
    max-width: 64rem;
    margin: 0 auto;
    padding: 1.5rem 1rem 3rem;
    color: var(--text-primary);
    overflow-wrap: anywhere;
  }

  h1 {
    margin: 0 0 0.5rem;
    font-size: clamp(1.5rem, 1.2rem + 1.5vw, 2.25rem);
    line-height: 1.15;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  h2 {
    margin: 0 0 0.75rem;
    font-size: 1.15rem;
    line-height: 1.25;
  }

  p {
    line-height: 1.6;
  }

  a {
    color: var(--primary-color);
  }

  a:focus-visible,
  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  /* ---------- Index ---------- */

  .intro .lede {
    margin: 0;
    max-width: 60ch;
    color: var(--text-secondary);
  }

  .stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 2.5rem;
    margin: 1.5rem 0 0;
  }

  .stats div {
    display: flex;
    flex-direction: column-reverse;
  }

  .stats dd {
    margin: 0;
    font-size: 2.25rem;
    font-weight: 700;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .stats dt {
    margin-top: 0.35rem;
    color: var(--text-secondary);
    font-size: 0.9rem;
  }

  .weekend {
    margin: 2.5rem 0 0;
  }

  .weekend figcaption p {
    margin: 0;
    max-width: 60ch;
    color: var(--text-secondary);
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.25rem;
    margin: 1.25rem 0 0;
  }

  .race-filter {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .race-filter button {
    min-height: 44px;
    padding: 0.5rem 0.9rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md, 6px);
    background: var(--bg-primary);
    color: var(--text-primary);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .race-filter button[aria-pressed='true'] {
    border-color: var(--primary-button-bg);
    background: var(--primary-button-bg);
    color: white;
  }

  .first-timer-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
    font-weight: 600;
    cursor: pointer;
  }

  .first-timer-toggle input {
    width: 1.15rem;
    height: 1.15rem;
    accent-color: var(--primary-button-bg);
  }

  .result-count {
    margin: 0.75rem 0 0.5rem;
    color: var(--text-muted);
    font-size: 0.9rem;
  }

  .matrix {
    --cols: minmax(11rem, 2fr) repeat(6, minmax(0, 1fr)) minmax(8.5rem, 1.2fr) minmax(7rem, 1fr);
    --gap: 0.35rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg, 10px);
    background: var(--bg-primary);
  }

  .matrix-head,
  .row {
    display: grid;
    grid-template-columns: var(--cols);
    column-gap: var(--gap);
    align-items: center;
    padding: 0 1rem;
  }

  .matrix-head {
    padding-top: 0.75rem;
    padding-bottom: 0.6rem;
    border-bottom: 1px solid var(--border-color);
    border-radius: var(--radius-lg, 10px) var(--radius-lg, 10px) 0 0;
    background: var(--bg-secondary);
    color: var(--text-secondary);
    font-size: 0.8rem;
    font-weight: 600;
  }

  .head-job { grid-column: 1; grid-row: 2; }
  .head-experience { grid-column: 8; grid-row: 2; }
  .head-open { grid-column: 9; grid-row: 2; }
  .head-phase { grid-row: 2; text-align: center; line-height: 1.2; }
  .head-phase .short { display: none; }

  .tier {
    grid-row: 1;
    margin-bottom: 0.4rem;
    padding-bottom: 0.25rem;
    border-bottom: 2px solid var(--border-color);
    text-align: center;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    font-size: 0.7rem;
  }

  .tier-before { grid-column: 2 / span 2; }
  .tier-race { grid-column: 4 / span 3; border-bottom-color: var(--text-secondary); color: var(--text-primary); }
  .tier-after { grid-column: 7; }

  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .row {
    padding-top: 0.6rem;
    padding-bottom: 0.6rem;
    border-bottom: 1px solid var(--border-color);
  }

  .row:last-child {
    border-bottom: none;
  }

  .job {
    grid-column: 1;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    min-height: 44px;
    justify-content: center;
    color: var(--text-primary);
    text-decoration: none;
  }

  .job-name {
    color: var(--primary-color);
    font-weight: 600;
  }

  @media (hover: hover) and (pointer: fine) {
    .job:hover .job-name {
      text-decoration: underline;
    }
  }

  .job-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.6rem;
    color: var(--text-muted);
    font-size: 0.8rem;
  }

  .first-timer {
    color: var(--success-text);
    font-weight: 600;
  }

  .phases {
    grid-column: 2 / span 6;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    column-gap: var(--gap);
    align-items: center;
  }

  .cell {
    height: 1.1rem;
    border-radius: 4px;
    background: var(--bg-tertiary);
  }

  .cell.on {
    background: var(--text-secondary);
  }

  /* Consecutive phases read as one bar. */
  .cell.on.joined-right {
    margin-right: calc(var(--gap) * -1);
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }

  .cell.on.joined-left {
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
  }

  .experience {
    grid-column: 8;
    padding-left: 0.75rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--text-secondary);
    font-size: 0.85rem;
  }

  .meter {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    flex: none;
  }

  .meter span {
    width: 5px;
    border-radius: 1px;
    background: var(--bg-tertiary);
  }

  .meter span:nth-child(1) { height: 7px; }
  .meter span:nth-child(2) { height: 11px; }
  .meter span:nth-child(3) { height: 15px; }

  .meter span.on {
    background: var(--text-primary);
  }

  .open {
    grid-column: 9;
    font-size: 0.85rem;
  }

  .open-count {
    font-weight: 600;
  }

  .open-none {
    color: var(--text-muted);
  }

  .empty {
    margin: 0;
    padding: 1.5rem 1rem;
    color: var(--text-secondary);
  }

  .link-button {
    padding: 0;
    border: none;
    background: none;
    color: var(--primary-color);
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
  }

  .next-step {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.5rem;
    margin: 2rem 0 0;
  }

  .primary-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0.75rem 1.5rem;
    border: none;
    border-radius: var(--radius-md, 6px);
    background: var(--primary-button-bg);
    color: white;
    font: inherit;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
  }

  @media (hover: hover) and (pointer: fine) {
    .primary-action:hover {
      background: var(--primary-hover);
    }
  }

  .external {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }

  /* ---------- Job page ---------- */

  .crumbs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.25rem;
    margin: 0 0 1rem;
  }

  .crumbs a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }

  .job-hero {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    gap: 1.5rem 2rem;
    align-items: center;
    padding-bottom: 1.75rem;
    border-bottom: 1px solid var(--border-color);
  }

  .eyebrow {
    margin: 0 0 0.35rem;
    color: var(--text-secondary);
    font-size: 0.8rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .summary {
    margin: 0 0 1.25rem;
    max-width: 55ch;
    color: var(--text-secondary);
    font-size: 1.05rem;
  }

  .why-volunteer {
    max-width: 55ch;
    margin-top: 1.25rem;
  }

  .why-volunteer h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
  }

  .why-volunteer p {
    margin: 0;
    color: var(--text-secondary);
  }

  .hero-photo img {
    display: block;
    width: 100%;
    aspect-ratio: 3 / 2;
    object-fit: cover;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg, 10px);
  }

  .job-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 21rem;
    gap: 2rem;
    align-items: start;
    margin-top: 1.75rem;
  }

  .job-aside {
    grid-column: 2;
    grid-row: 1 / span 2;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    position: sticky;
    top: 1rem;
    max-height: calc(100vh - 2rem);
    overflow-y: auto;
  }

  .check-list a {
    color: var(--primary-color);
    text-decoration: underline;
  }

  .duties,
  .checks,
  .registration-place {
    grid-column: 1;
  }

  .marshal-place {
    grid-column: 1 / -1;
    min-width: 0;
  }

  .panel {
    padding: 1.25rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg, 10px);
    background: var(--bg-primary);
  }

  .timeline {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .timeline li {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 2rem;
    color: var(--text-muted);
  }

  /* The line between phase dots */
  .timeline li:not(:last-child)::after {
    content: '';
    position: absolute;
    left: calc(0.4rem - 1px);
    top: calc(50% + 0.45rem);
    height: calc(100% - 0.9rem);
    width: 2px;
    background: var(--border-color);
  }

  .timeline .dot {
    flex: none;
    width: 0.8rem;
    height: 0.8rem;
    border: 2px solid var(--border-color);
    border-radius: 50%;
    background: var(--bg-primary);
    box-sizing: border-box;
  }

  .timeline li.on {
    color: var(--text-primary);
    font-weight: 600;
  }

  .timeline li.on .dot {
    border-color: var(--text-primary);
    background: var(--text-primary);
  }

  .days {
    margin: 0.75rem 0 0;
    font-weight: 600;
  }

  .note {
    margin: 0.25rem 0 0;
    color: var(--text-secondary);
    font-size: 0.9rem;
  }

  .note a {
    text-decoration: underline;
  }

  .duty-list {
    counter-reset: duty;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .duty-list li {
    counter-increment: duty;
    position: relative;
    padding: 0.2rem 0 1rem 2.75rem;
    line-height: 1.6;
  }

  .duty-list li::before {
    content: counter(duty);
    position: absolute;
    left: 0;
    top: 0;
    display: grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
    border: 1px solid var(--border-color);
    border-radius: 50%;
    background: var(--bg-secondary);
    font-weight: 700;
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;
  }

  .checks {
    margin-top: 0.5rem;
  }

  .check-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg, 10px);
    background: var(--bg-primary);
  }

  .check-list li {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 0.8rem 1rem;
    border-bottom: 1px solid var(--border-color);
    line-height: 1.5;
  }

  .check-list li:last-child {
    border-bottom: none;
  }

  .check-list .mark {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 1.5rem;
    color: var(--text-secondary);
  }

  .check-list .meter {
    width: 1.5rem;
    justify-content: center;
  }

  .check-list li.good .mark {
    color: var(--success-text);
    font-weight: 700;
  }

  .external-line {
    margin: 1rem 0 0;
  }

  .shift-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }

  .shift-list a {
    display: grid;
    gap: 0.15rem;
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md, 6px);
    color: var(--text-primary);
    text-decoration: none;
  }

  @media (hover: hover) and (pointer: fine) {
    .shift-list a:hover {
      border-color: var(--primary-color);
    }
  }

  .shift-name {
    font-weight: 600;
  }

  .shift-meta {
    color: var(--text-secondary);
    font-size: 0.9rem;
  }

  .shift-spots {
    color: var(--primary-color);
    font-size: 0.9rem;
    font-weight: 600;
  }

  .shifts-alert {
    margin: 0;
    color: var(--danger-text);
    background: var(--danger-surface);
    border: 1px solid var(--danger-border);
    border-radius: 6px;
    padding: 0.75rem 1rem;
  }

  .index-alert {
    margin: 0 0 0.75rem;
  }

  .retry {
    margin-top: 0.75rem;
    min-height: 44px;
    padding: 0.5rem 1rem;
    border: 2px solid var(--primary-color);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--primary-color);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  /* ---------- Narrow screens ---------- */

  @media (max-width: 860px) {
    .matrix {
      --cols: repeat(6, minmax(0, 1fr));
      --gap: 0.25rem;
    }

    .matrix-head,
    .row {
      padding: 0 0.75rem;
    }

    /* Keep the phase labels in view while scrolling the long list. */
    .matrix-head {
      position: sticky;
      top: 0;
      z-index: 1;
      padding-top: 0.6rem;
      padding-bottom: 0.5rem;
    }

    .head-job,
    .head-experience,
    .head-open {
      display: none;
    }

    .head-phase .long { display: none; }
    .head-phase .short { display: inline; }
    .head-phase { font-size: 0.7rem; white-space: nowrap; }
    .head-phase { grid-column: auto !important; }
    .tier-before { grid-column: 1 / span 2; }
    .tier-race { grid-column: 3 / span 3; }
    .tier-after { grid-column: 6; }

    .row {
      row-gap: 0.45rem;
      padding-top: 0.75rem;
      padding-bottom: 0.75rem;
    }

    .job { grid-column: 1 / -1; min-height: 0; }
    .phases { grid-column: 1 / -1; }
    .experience { grid-column: 1 / span 4; padding-left: 0; }
    .open { grid-column: 5 / span 2; text-align: right; }

    .job-hero,
    .job-layout {
      grid-template-columns: minmax(0, 1fr);
    }

    .hero-photo { order: -1; }

    /* One column: time, duties, checks, then open shifts. */
    .job-aside { display: contents; }
    .time { order: 1; }
    .marshal-place { order: 2; grid-column: 1; }
    .registration-place { order: 2; grid-column: 1; }
    .duties { order: 3; grid-column: 1; }
    .checks { order: 4; grid-column: 1; margin-top: 0; }
    .shifts { order: 5; scroll-margin-top: 1rem; }
  }

  @media (max-width: 480px) {
    .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.75rem; }
    .stats dd { font-size: 1.75rem; }
    .stats dt { font-size: 0.8rem; line-height: 1.3; }
    .race-filter { width: 100%; }
    .race-filter button { flex: 1 1 calc(50% - 0.4rem); }
    .primary-action { width: 100%; }
  }
</style>
