<script>
  import { onMount } from 'svelte';
  import { replace } from 'svelte-spa-router';
  import { auth } from '../../lib/stores/auth';
  import { supabase } from '../../lib/supabaseClient';
  import { readVolunteerSeason } from '../../lib/volunteerSeason';
  import { withSupabaseReadTimeout } from '../../lib/utils/withTimeout';
  import { formatEventDateInPacific, getTodayDateInPacific } from '../../lib/utils/timeDisplay';
  import { buildSeasonCopy, seasonEventDays, seasonFilter } from '../../lib/seasonCopy';
  import { BERKELEY_OMNIUM_EVENT_ID } from '../../lib/events';

  let activeYear = null;
  let nextYear;
  let previewYear;
  let preview;
  let confirmed = false;
  let busy = false;
  let ready = false;
  let error = '';
  let success = '';

  let copyFromYear;
  let loadedCopyYear;
  let sourceShifts = [];
  let targetShifts = [];
  let eventDays = [];
  let copyConfirmed = false;
  let copyError = '';
  let copySuccess = '';

  $: copyToYear = loadedCopyYear ? loadedCopyYear + 1 : undefined;
  $: newDates = Object.fromEntries(eventDays.map((day) => [day.date, day.newDate]));
  $: dateProblems = eventDays.filter((day) => !day.newDate || !day.newDate.startsWith(`${copyToYear}-`));
  $: copyPlan = loadedCopyYear ? buildSeasonCopy(sourceShifts, newDates, targetShifts) : { rows: [], skipped: 0 };
  $: monthOnly = sourceShifts.filter((shift) => !shift.event_date).length;
  $: if (copyFromYear !== loadedCopyYear) copyConfirmed = false;
  onMount(async () => {
    const session = await auth.ensureAdminRouteReady();
    if (!session.isAdmin) {
      replace('/volunteer');
      return;
    }
    try {
      const season = await readVolunteerSeason();
      if (!season) throw new Error('Roster season settings are unavailable. Check the database setup.');
      activeYear = season.active_year;
      nextYear = Math.max(new Date().getFullYear(), activeYear ?? 0) + 1;
      copyFromYear = await latestPastSeason();
      ready = true;
    } catch (err) {
      error = err.message || 'Could not load the roster season.';
    }
  });

  /** The year of the most recent shift that has already happened, which is usually the season to copy. */
  async function latestPastSeason() {
    try {
      const { data } = await withSupabaseReadTimeout(
        () => supabase.from('volunteer_roles').select('event_date').eq('event_id', BERKELEY_OMNIUM_EVENT_ID).lt('event_date', getTodayDateInPacific())
          .order('event_date', { ascending: false }).limit(1),
        'volunteerSeason.latestPast'
      );
      if (data?.[0]?.event_date) return Number(data[0].event_date.slice(0, 4));
    } catch {
      // The year field stays editable, so fall back to the current year.
    }
    return new Date().getFullYear();
  }

  $: if (nextYear !== previewYear) confirmed = false;

  async function previewRollover() {
    if (busy) return;
    busy = true;
    error = '';
    success = '';
    preview = null;
    confirmed = false;
    const requestedYear = nextYear;

    try {
      const { data, error: previewError } = await withSupabaseReadTimeout(
        () => supabase.rpc('preview_volunteer_season', { p_active_year: requestedYear }).single(),
        'volunteerSeason.preview'
      );
      if (previewError || !data) throw previewError ?? new Error('Missing rollover preview');
      preview = data;
      previewYear = requestedYear;
    } catch {
      error = 'Could not preview the rollover. Try again.';
    } finally {
      busy = false;
    }
  }

  async function readSeasonShifts(year) {
    const { data, error: readError } = await withSupabaseReadTimeout(
      () => supabase.from('volunteer_roles').select('*').eq('event_id', BERKELEY_OMNIUM_EVENT_ID).or(seasonFilter(year)).order('event_date').order('start_time'),
      'volunteerSeason.copyRead'
    );
    if (readError) throw readError;
    return data ?? [];
  }

  async function loadCopySource() {
    if (busy) return;
    busy = true;
    copyError = '';
    copySuccess = '';
    copyConfirmed = false;
    const year = copyFromYear;
    try {
      const [source, target] = await Promise.all([readSeasonShifts(year), readSeasonShifts(year + 1)]);
      sourceShifts = source;
      targetShifts = target;
      eventDays = seasonEventDays(source);
      loadedCopyYear = year;
    } catch {
      loadedCopyYear = undefined;
      copyError = 'Could not load that season’s shifts. Try again.';
    } finally {
      busy = false;
    }
  }

  async function copyShifts() {
    if (busy || !copyConfirmed || dateProblems.length || !copyPlan.rows.length || copyFromYear !== loadedCopyYear) return;
    busy = true;
    copyError = '';
    try {
      // The server copies in one locked transaction and skips shifts that already exist.
      const { data: count, error: copyRequestError } = await supabase.rpc('copy_volunteer_shifts', { p_shifts: copyPlan.rows });
      if (copyRequestError) throw copyRequestError;
      const alreadyThere = copyPlan.rows.length - count;
      // Track the rows locally so the plan shows them as copied without another read that could fail.
      targetShifts = [...targetShifts, ...copyPlan.rows];
      copySuccess = `Copied ${count} ${count === 1 ? 'shift' : 'shifts'} to ${copyToYear}.`
        + (alreadyThere > 0 ? ` ${alreadyThere} ${alreadyThere === 1 ? 'was' : 'were'} just added by someone else and skipped.` : '')
        + ' Review them under Shifts.';
      copyConfirmed = false;
    } catch {
      copyError = 'Could not copy the shifts. Nothing was created. Try again.';
    } finally {
      busy = false;
    }
  }

  async function applyRollover() {
    if (busy || !confirmed || !preview || previewYear !== nextYear) return;
    busy = true;
    error = '';

    try {
      const update = supabase.from('volunteer_season').update({ active_year: previewYear }).eq('id', 1);
      const guardedUpdate = activeYear == null ? update.is('active_year', null) : update.eq('active_year', activeYear);
      const { data, error: updateError } = await withSupabaseReadTimeout(
        () => guardedUpdate.select('active_year').maybeSingle(),
        'volunteerSeason.apply'
      );
      if (updateError) throw updateError;
      if (!data) {
        error = 'The roster season changed since you opened this page. Reload to check the current season.';
        return;
      }
      activeYear = data.active_year;
      nextYear = activeYear < 2100 ? activeYear + 1 : undefined;
      success = `The active roster now starts in ${activeYear}.`;
      preview = null;
      confirmed = false;
    } catch {
      error = 'Could not start the new season. Reload to verify the current season before trying again.';
    } finally {
      busy = false;
    }
  }
</script>

<div class="rollover">
  <a class="back" href="#/admin/volunteers">Back to Users</a>
  <h1>Season rollover</h1>
  <p class="intro">
    Copy last season’s shifts to new dates, then choose the first year to show on the active roster. Earlier dated shifts move to history.
    Regular volunteers with only earlier confirmed shifts move to the archived list until they
    take a new shift. Accounts, waivers, and leadership assignments are preserved.
  </p>

  {#if ready}
    <form on:submit|preventDefault={loadCopySource}>
      <h2 id="copy-heading">Copy shifts from a past season</h2>
      <p class="hint">Copies each shift with its domain, leader, times, and spots into the next year. Signups are not copied.</p>
      <label for="copy-from-year">Copy shifts from</label>
      <div class="form-row">
        <input id="copy-from-year" type="number" min="2001" max="2099" required bind:value={copyFromYear} disabled={busy} />
        <button type="submit" class="btn" disabled={busy}>Load shifts</button>
      </div>
    </form>

    {#if loadedCopyYear && copyFromYear === loadedCopyYear}
      <section aria-labelledby="copy-plan">
        <h2 id="copy-plan">Copy {loadedCopyYear} shifts to {copyToYear}</h2>
        {#if !sourceShifts.length}
          <p class="hint">No dated or month-only shifts found in {loadedCopyYear}.</p>
        {:else}
          {#if eventDays.length}
            <p class="hint">Each event day moves to the same weekday next year. Change a date if the event moves.</p>
            <ul class="days">
              {#each eventDays as day (day.date)}
                <li>
                  <label for={`new-date-${day.date}`}>New date for {formatEventDateInPacific(day.date, 'long')} ({day.shifts} {day.shifts === 1 ? 'shift' : 'shifts'})</label>
                  <input id={`new-date-${day.date}`} type="date" required bind:value={day.newDate} disabled={busy}
                    aria-invalid={dateProblems.includes(day)} aria-describedby={dateProblems.includes(day) ? `date-error-${day.date}` : undefined} />
                  {#if dateProblems.includes(day)}
                    <p class="error" id={`date-error-${day.date}`}>Choose a date in {copyToYear}.</p>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
          <ul>
            <li>{copyPlan.rows.length} {copyPlan.rows.length === 1 ? 'shift' : 'shifts'} will be created.</li>
            {#if monthOnly}<li>Month-only shifts keep their month in {copyToYear}.</li>{/if}
            {#if copyPlan.skipped}<li>{copyPlan.skipped} already {copyPlan.skipped === 1 ? 'exists' : 'exist'} in {copyToYear} and will be skipped.</li>{/if}
          </ul>
          {#if copyPlan.rows.length}
            <details>
              <summary>Shifts to create</summary>
              <ul class="plan">
                {#each copyPlan.rows as row, index (index)}
                  <li>{row.name} · {row.event_date ? formatEventDateInPacific(row.event_date, 'long') : row.completion_month.slice(0, 7)}</li>
                {/each}
              </ul>
            </details>
            <label class="confirm">
              <input type="checkbox" bind:checked={copyConfirmed} disabled={busy} />
              Confirm copying {copyPlan.rows.length} {copyPlan.rows.length === 1 ? 'shift' : 'shifts'} to {copyToYear}
            </label>
            <button type="button" class="btn" on:click={copyShifts} disabled={busy || !copyConfirmed || dateProblems.length > 0}>
              Copy {copyPlan.rows.length} {copyPlan.rows.length === 1 ? 'shift' : 'shifts'}
            </button>
          {/if}
        {/if}
      </section>
    {/if}
    {#if copySuccess}<p class="success" role="status">{copySuccess}</p>{/if}
    {#if copyError}<p class="error" role="alert">{copyError}</p>{/if}

    {#if activeYear}
      <p class="active-season">The active roster starts in <strong>{activeYear}</strong>.</p>
    {/if}
    <form on:submit|preventDefault={previewRollover}>
      <h2 id="start-heading">Start a new roster year</h2>
      <label for="next-roster-year">New roster year</label>
      <div class="form-row">
        <input id="next-roster-year" type="number" min={activeYear ? activeYear + 1 : 2001} max="2100" required bind:value={nextYear} disabled={busy || activeYear === 2100} />
        <button type="submit" class="btn" disabled={busy || activeYear === 2100}>Preview rollover</button>
      </div>
    </form>
  {:else if !error}
    <p role="status">Loading roster season…</p>
  {/if}

  {#if preview && previewYear === nextYear}
    <section aria-labelledby="rollover-preview">
      <h2 id="rollover-preview">Preview for {previewYear}</h2>
      <ul>
        <li>{preview.archived_shifts} dated {preview.archived_shifts === 1 ? 'shift moves' : 'shifts move'} to history.</li>
        <li>{preview.inactive_volunteers} regular {preview.inactive_volunteers === 1 ? 'volunteer moves' : 'volunteers move'} to the archived list.</li>
        <li>Admin and volunteer leader accounts stay active ({preview.retained_staff}).</li>
      </ul>
      <label class="confirm">
        <input type="checkbox" bind:checked={confirmed} disabled={busy} />
        Confirm the roster rollover to {previewYear}
      </label>
      <button type="button" class="btn" on:click={applyRollover} disabled={busy || !confirmed}>Start {previewYear} roster</button>
    </section>
  {/if}

  {#if success}<p class="success" role="status">{success}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .rollover {
    max-width: 44rem;
    margin: 0 auto;
  }

  .back {
    color: var(--link-hover);
    display: inline-block;
    margin-bottom: 1rem;
    text-decoration: underline;
  }

  .intro,
  .active-season {
    color: var(--text-muted);
    margin: 0.75rem 0 1rem;
  }

  form,
  section {
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    padding: clamp(1rem, 4vw, 1.5rem);
    margin-top: 1rem;
  }

  .form-row,
  .confirm {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-top: 0.5rem;
  }

  label {
    font-weight: 600;
  }

  h2 {
    font-size: 1.15rem;
    margin: 0 0 0.5rem;
  }

  .hint {
    color: var(--text-muted);
    margin: 0 0 0.75rem;
  }

  .days {
    list-style: none;
    margin: 0 0 1rem;
    padding: 0;
    color: inherit;
  }

  .days li {
    display: grid;
    gap: 0.35rem;
    margin-bottom: 0.75rem;
  }

  .days .error {
    margin: 0;
  }

  .plan {
    max-height: 16rem;
    overflow-y: auto;
  }

  details {
    margin-bottom: 1rem;
  }

  input[type="number"],
  input[type="date"] {
    background: var(--bg-primary);
    color: var(--text-primary);
    border: 1px solid var(--input-border);
    border-radius: 6px;
    min-height: 44px;
    padding: 0.5rem;
    font-size: 1rem;
  }

  input[type="number"] {
    width: 8rem;
  }

  input[type="date"] {
    max-width: 14rem;
  }

  ul {
    margin: 0.75rem 0 1rem 1.25rem;
    color: var(--text-muted);
  }

  .btn {
    background: #0056b3;
    color: white;
    border: none;
    border-radius: 6px;
    min-height: 44px;
    padding: 0.5rem 1rem;
    font-size: 1rem;
    font-weight: 600;
  }

  .btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .confirm {
    margin-bottom: 0.75rem;
  }

  .success,
  .error {
    margin-top: 1rem;
  }

  .success {
    color: var(--success-text);
  }

  .error {
    color: var(--danger-text);
  }
</style>
