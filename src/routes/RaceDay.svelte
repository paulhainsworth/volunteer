<script>
  import { flushSync, onDestroy, onMount } from 'svelte';
  import { querystring, replace } from 'svelte-spa-router';
  import { auth } from '../lib/stores/auth';
  import { resolveSiteEvent } from '../lib/siteEvent';
  import { fetchEmergencyContacts } from '../lib/profileAccess';
  import { defaultDay, fullName, readCheckIns, readDay, readDays, readEventName, runnableShifts, setCheckIn } from '../lib/raceDay';
  import { formatEventDateInPacific, formatTimeRange, getTodayDateInPacific } from '../lib/utils/timeDisplay';

  // One day's volunteers for whoever is running it: tick people off on a phone, or print the same
  // list. The database decides whose shifts, details and check-ins this person may see.

  const REFRESH_MS = 60000;
  /** Blank lines printed under a shift for people who turn up without signing up. */
  const MOST_BLANK_LINES = 3;

  let loading = true;
  let loadError = '';
  let eventId = null;
  let eventName = '';
  let narrow = null;
  let days = [];
  let day = '';
  let shifts = [];
  let dayLoading = false;
  let dayRead = 0;

  let checkIns = {};
  let checkInsError = false;
  let rosterError = false;
  /** Signup ids being saved. A refresh waits for them, so it can't undo a tick on its way. */
  const saving = new Set();
  /** The latest tap for each signup: here or not. */
  const wanted = {};
  /** Counts ticks, so an answer read before one doesn't overwrite it. */
  let changes = 0;
  let saveError = '';

  let search = '';
  let onlyMissing = false;
  let showContacts = false;
  /** Emergency contacts by profile id (null for someone who gave none), or null until they arrive. */
  let contacts = null;
  let contactsError = '';

  /** Read again on each refresh, so a page left open overnight opens check-in for the new day. */
  let today = getTodayDateInPacific();
  $: open = day !== '' && day <= today;
  $: people = shifts.flatMap((shift) => shift.people);
  $: hereCount = people.filter((person) => checkIns[person.signupId]).length;
  // Paper always gets the whole day, whatever is being searched for on screen.
  let printing = false;
  $: needle = printing ? '' : search.trim().toLowerCase();
  $: missingOnly = onlyMissing && !printing;
  // While hiding people who are here, one just ticked stays until the next refresh, so a slip can be undone.
  let hidden = new Set();
  $: shown = shifts
    .map((shift) => ({
      ...shift,
      matches: shift.people.filter((person) => !(missingOnly && hidden.has(person.signupId))
        && (!needle || shift.name.toLowerCase().includes(needle) || person.name.toLowerCase().includes(needle))),
    }))
    .filter((shift) => shift.matches.length || (!missingOnly && (!needle || shift.name.toLowerCase().includes(needle))));

  const dayLabel = (value) => formatEventDateInPacific(value, 'long');
  const timeOf = (stamp) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' }).format(new Date(stamp));

  async function load() {
    loading = true;
    loadError = '';
    try {
      const params = new URLSearchParams($querystring);
      const site = await resolveSiteEvent();
      eventId = params.get('event') || site.id;
      if (!eventId) throw new Error('No event for this site');
      if (eventId === site.id) eventName = site.name;
      else void readEventName(eventId).then((name) => (eventName = name), () => {});
      narrow = await runnableShifts(eventId, $auth.user.id);
      days = await readDays(narrow);
      day = days.includes(params.get('day')) ? params.get('day') : defaultDay(days, getTodayDateInPacific());
      if (day) await loadDay();
    } catch {
      loadError = 'Could not load the shifts. Try again.';
    } finally {
      loading = false;
    }
  }

  async function loadDay() {
    const read = ++dayRead;
    dayLoading = true;
    loadError = '';
    saveError = '';
    try {
      const result = await readDay(narrow, day);
      if (read !== dayRead) return;
      shifts = result;
      checkIns = {};
      rosterError = false;
      contacts = null;
      await Promise.all([refreshCheckIns(), showContacts ? loadContacts() : null]);
    } catch {
      if (read === dayRead) {
        shifts = [];
        loadError = 'Could not load the shifts. Try again.';
      }
    } finally {
      if (read === dayRead) dayLoading = false;
    }
  }

  function changeDay() {
    const params = new URLSearchParams($querystring);
    params.set('day', day);
    replace(`/race-day?${params}`);
    loadDay();
  }

  /** Picks up people who signed up or cancelled since, and who else has been ticked off. */
  async function refresh() {
    today = getTodayDateInPacific();
    if (!day || dayLoading || loadError) return;
    const read = dayRead;
    try {
      const latest = await readDay(narrow, day);
      if (read !== dayRead) return;
      shifts = latest;
      rosterError = false;
      if (showContacts && contacts && profileIds().some((id) => !(id in contacts))) loadContacts();
    } catch {
      if (read === dayRead) rosterError = true;
    }
    if (read === dayRead) await refreshCheckIns();
  }

  async function refreshCheckIns() {
    if (!day || day > today) return;
    const read = dayRead;
    const changesBefore = changes;
    try {
      const latest = await readCheckIns(eventId, day);
      if (read !== dayRead || saving.size || changes !== changesBefore) return;
      checkIns = latest;
      hidden = new Set(Object.keys(latest));
      checkInsError = false;
    } catch {
      if (read === dayRead) checkInsError = true;
    }
  }

  async function toggle(person, event) {
    const id = person.signupId;
    const here = event.currentTarget.checked;
    const before = checkIns[id] ?? null;
    saveError = '';
    changes += 1;
    wanted[id] = here;
    checkIns = { ...checkIns, [id]: here ? new Date().toISOString() : null };
    // A second tap while the first is being saved is picked up by the loop below.
    if (saving.has(id)) return;
    saving.add(id);
    let after = before;
    try {
      let sent;
      do {
        sent = wanted[id];
        after = await setCheckIn(id, sent);
      } while (wanted[id] !== sent);
    } catch (error) {
      saveError = error.hint === 'not_confirmed'
        ? `${person.name} is no longer on this shift. Reload the page to see the latest list.`
        : `${person.name} wasn’t saved. Check your signal and tap again.`;
    }
    checkIns = { ...checkIns, [id]: after };
    saving.delete(id);
  }

  const profileIds = () => [...new Set(shifts.flatMap((shift) => shift.people.map((person) => person.profileId)).filter(Boolean))];

  async function loadContacts() {
    contactsError = '';
    const read = dayRead;
    try {
      const ids = profileIds();
      const rows = await fetchEmergencyContacts(ids);
      if (read === dayRead) contacts = Object.fromEntries([...ids.map((id) => [id, null]), ...(rows ?? []).map((row) => [row.profile_id, row])]);
    } catch {
      if (read === dayRead) contactsError = 'Emergency contacts couldn’t be loaded. Untick the box and tick it again to retry.';
    }
  }

  function onContactsChange(event) {
    showContacts = event.currentTarget.checked;
    contacts = null;
    if (showContacts) loadContacts();
    else contactsError = '';
  }

  const blankLines = (shift) => Array.from({ length: Math.min(MOST_BLANK_LINES, Math.max(0, (shift.positions_total ?? 0) - shift.people.length)) });

  // Other leaders tick people off too, so pick up their changes while the page is in view.
  const refreshIfVisible = () => { if (!document.hidden) refresh(); };
  let timer;
  let active = true;
  onMount(async () => {
    const session = await auth.ensureAdminRouteReady();
    if (!active) return;
    if (!session.user) {
      replace('/auth/login');
      return;
    }
    await load();
    if (active) timer = setInterval(refreshIfVisible, REFRESH_MS);
  });
  onDestroy(() => {
    active = false;
    clearInterval(timer);
  });
</script>

<svelte:document on:visibilitychange={refreshIfVisible} />
<!-- The page must be redrawn before the browser takes its copy. -->
<svelte:window on:beforeprint={() => flushSync(() => { printing = true; })} on:afterprint={() => (printing = false)} />

<div class="race-day">
  <h1>Race day</h1>
  {#if eventName}<p class="event-name">{eventName}</p>{/if}
  <p class="intro screen-only">Tick people off as they arrive, or print the list to take with you.</p>

  {#if loading}
    <p role="status">Loading…</p>
  {:else if !days.length && !loadError}
    <p>You don’t run any shifts with a date yet.</p>
  {:else}
    {#if days.length}
      <div class="controls screen-only">
        <div class="field">
          <label for="race-day-day">Day</label>
          <select id="race-day-day" bind:value={day} on:change={changeDay}>
            {#each days as value (value)}<option {value}>{dayLabel(value)}{value === today ? ' (today)' : ''}</option>{/each}
          </select>
        </div>
        <div class="field">
          <label for="race-day-search">Find a person or shift</label>
          <input id="race-day-search" type="search" autocomplete="off" bind:value={search} />
        </div>
        <button type="button" class="btn" disabled={dayLoading || !shifts.length} on:click={() => window.print()}>Print the day’s list</button>
      </div>
      <div class="options screen-only">
        {#if open}<label class="option"><input type="checkbox" bind:checked={onlyMissing} on:change={() => (hidden = new Set(Object.keys(checkIns).filter((id) => checkIns[id])))} /> Only people not here yet</label>{/if}
        <label class="option"><input type="checkbox" checked={showContacts} on:change={onContactsChange} /> Show emergency contacts</label>
      </div>
    {/if}

    {#if loadError}
      <p class="error" role="alert">{loadError}</p>
      <button type="button" class="btn" on:click={() => (narrow && day ? loadDay() : load())}>Try again</button>
    {:else if dayLoading}
      <p role="status">Loading…</p>
    {:else}
      <p class="day-heading"><strong>{dayLabel(day)}</strong>
        <span class="screen-only">{' · '}{open ? `${hereCount} of ${people.length} here` : `${people.length} ${people.length === 1 ? 'person' : 'people'} confirmed`}</span>
      </p>
      {#if !open}<p class="muted screen-only">You can tick people off on the day. Until then, this list changes as people sign up or cancel.</p>{/if}
      {#if checkInsError}<p class="error screen-only" role="alert">We couldn’t load who is here. We’ll keep trying while this page is open.</p>{/if}
      {#if rosterError}<p class="error screen-only" role="alert">We couldn’t check for new signups. We’ll keep trying while this page is open.</p>{/if}
      {#if contactsError}<p class="error" role="alert">{contactsError}</p>{/if}

      {#each shown as shift (shift.id)}
        <section class="shift" aria-labelledby="shift-{shift.id}">
          <div class="shift-heading">
            <h2 id="shift-{shift.id}">{shift.name}</h2>
            <span class="count">
              {#if open}<span class="screen-only">{shift.people.filter((person) => checkIns[person.signupId]).length} of {shift.people.length} here</span>{/if}
              <span class:print-only={open}>{shift.people.length} of {shift.positions_total} filled</span>
            </span>
          </div>
          <p class="muted">
            {formatTimeRange(shift)}{#if shift.team?.name}{' · '}{shift.team.name}{/if}{#if shift.location}{' · '}{shift.location}{/if}{#if fullName(shift.leader)}{' · '}Leader: {fullName(shift.leader)}{#if shift.leader.phone}{', '}{shift.leader.phone}{/if}{/if}
          </p>
          {#if shift.matches.length}
            <ul class="people">
              {#each shift.matches as person (person.signupId)}
                {@const contact = showContacts ? contacts?.[person.profileId] : undefined}
                <li class:here={checkIns[person.signupId]}>
                  <label>
                    <input type="checkbox" checked={!!checkIns[person.signupId]} disabled={!open || checkInsError} on:change={(event) => toggle(person, event)} />
                    <span class="tick-box print-only" aria-hidden="true"></span>
                    <span class="name">{person.name}{#if checkIns[person.signupId]}<span class="when screen-only">Here since {timeOf(checkIns[person.signupId])}</span>{/if}</span>
                  </label>
                  {#if person.phone}<a class="phone" href="tel:{person.phone}" aria-label="Call {person.name}: {person.phone}">{person.phone}</a>{/if}
                  {#if contact?.emergency_contact_name}
                    <span class="contact">Emergency: {contact.emergency_contact_name}{contact.emergency_contact_relationship ? ` (${contact.emergency_contact_relationship})` : ''}{#if contact.emergency_contact_phone}{', '}<a href="tel:{contact.emergency_contact_phone}">{contact.emergency_contact_phone}</a>{/if}</span>
                  {:else if contact === null}
                    <span class="contact">No emergency contact given</span>
                  {/if}
                </li>
              {/each}
            </ul>
          {:else}
            <p class="muted none">No one is confirmed yet.</p>
          {/if}
          {#if !needle && !missingOnly}
            {#each blankLines(shift) as _line}<div class="blank print-only" aria-hidden="true"><span class="tick-box"></span><span class="line"></span><span class="line"></span></div>{/each}
          {/if}
        </section>
      {:else}
        <p>{!shifts.length ? 'You don’t run any shifts on this day.' : missingOnly && !needle ? 'Everyone is here.' : 'No person or shift matches.'}</p>
      {/each}
      <p class="paper-note print-only">This list has personal details. Use it only to run the day, and shred it afterwards.</p>
    {/if}
  {/if}
</div>

<!-- Fixed to the bottom of the window, so it is seen wherever the person was tapping. -->
{#if saveError}<p class="save-error" role="alert">{saveError}</p>{/if}

<style>
  .race-day {
    max-width: 52rem;
    margin: 0 auto;
    padding-bottom: 4rem;
  }

  .intro,
  .muted,
  .count,
  .contact {
    color: var(--text-muted);
  }

  .intro {
    margin: 0.5rem 0 1.25rem;
  }

  .event-name {
    margin: 0.25rem 0 0;
    font-weight: 600;
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.75rem;
  }

  .field {
    flex: 1 1 14rem;
    min-width: 0;
  }

  .field label {
    display: block;
    font-weight: 600;
    margin-bottom: 0.375rem;
  }

  select,
  input[type='search'] {
    width: 100%;
    min-height: 44px;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 1rem;
  }

  .options {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1.5rem;
    margin: 0.5rem 0 1rem;
  }

  .option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
  }

  .btn {
    min-height: 44px;
    padding: 0.5rem 1rem;
    border: 0;
    border-radius: 6px;
    background: var(--primary-button-bg);
    color: #fff;
    font-size: 1rem;
    font-weight: 600;
  }

  .btn:disabled {
    opacity: 0.65;
  }

  .day-heading {
    font-size: 1.125rem;
    margin: 0.5rem 0;
  }

  .shift {
    margin-top: 1rem;
    padding: 1rem 1rem 0.5rem;
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    overflow-wrap: anywhere;
  }

  .shift-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }

  h2 {
    margin: 0;
    font-size: 1.125rem;
  }

  .count {
    flex: none;
    font-size: 0.9375rem;
  }

  .shift > .muted {
    margin: 0.125rem 0 0.5rem;
    font-size: 0.9375rem;
  }

  .people {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .people li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 1rem;
    border-top: 1px solid var(--border-color);
  }

  .people label {
    flex: 1 1 12rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 52px;
    min-width: 0;
  }

  .people input {
    flex: none;
    width: 1.5rem;
    height: 1.5rem;
    accent-color: #1f7a3d;
  }

  .name {
    font-weight: 600;
  }

  .when {
    display: block;
    font-size: 0.875rem;
    font-weight: 400;
    color: var(--success-text);
  }

  .phone {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }

  .contact {
    flex-basis: 100%;
    padding: 0 0 0.75rem 2.25rem;
    font-size: 0.9375rem;
  }

  .contact a {
    white-space: nowrap;
    text-decoration: underline;
  }

  .print-only {
    display: none;
  }

  .error {
    color: var(--danger-text);
  }

  .save-error {
    position: fixed;
    inset: auto 1rem 1rem;
    z-index: 20;
    max-width: 32rem;
    margin: 0 auto;
    padding: 0.75rem 1rem;
    border: 1px solid var(--danger-border);
    border-radius: 6px;
    background: var(--danger-surface);
    color: var(--danger-text);
  }

  @media print {
    /* Only this page's list goes on the paper, in black on white whatever the theme. */
    :global(body:has(.race-day)),
    :global(body:has(.race-day) .page),
    :global(body:has(.race-day) .app-layout) {
      background: #fff !important;
      padding: 0 !important;
      margin: 0 !important;
    }

    :global(body:has(.race-day) :is(.navbar, .sidebar, .admin-bar, .footer, .skip-link)),
    .screen-only,
    .save-error,
    .people input {
      display: none !important;
    }

    .race-day {
      max-width: none;
      padding: 0;
      font-size: 11pt;
    }

    /* Theme colours fade in over a moment, which would leave the paper grey. */
    :global(body:has(.race-day)),
    :global(body:has(.race-day) *) {
      transition: none !important;
    }

    .race-day,
    .race-day :is(h1, h2, p, a, span, strong) {
      color: #000;
    }

    h1 {
      margin: 0;
      font-size: 16pt;
    }

    h2 {
      font-size: 12pt;
    }

    .shift {
      margin-top: 0.75rem;
      padding: 0.5rem 0 0;
      border: 0;
      border-top: 2px solid #000;
      border-radius: 0;
      background: none;
    }

    .shift-heading,
    .shift > .muted {
      break-after: avoid;
    }

    .people li,
    .blank {
      break-inside: avoid;
      border-top: 1px solid #999;
    }

    .people label {
      min-height: 0;
      padding: 0.35rem 0;
    }

    .phone {
      min-height: 0;
      text-decoration: none;
    }

    .contact {
      padding: 0 0 0.35rem 1.75rem;
    }

    .contact a {
      text-decoration: none;
    }

    span.print-only {
      display: inline;
    }

    .tick-box,
    span.tick-box.print-only {
      display: inline-block;
      flex: none;
      width: 0.95rem;
      height: 0.95rem;
      border: 1.5px solid #000;
    }

    .here .tick-box {
      background: linear-gradient(45deg, transparent 45%, #000 45% 55%, transparent 55%), linear-gradient(-45deg, transparent 45%, #000 45% 55%, transparent 55%);
      print-color-adjust: exact;
    }

    .blank {
      display: flex;
      align-items: end;
      gap: 0.75rem;
      padding: 0.35rem 0;
    }

    .line {
      flex: 1;
      height: 1.1rem;
      border-bottom: 1px dotted #000;
    }

    .paper-note {
      display: block;
      margin-top: 1rem;
      font-size: 9pt;
    }
  }
</style>
