<script>
  import {
    BHRR_REGISTRATION_MAP,
    formatStationAddress,
    isBhrrRegistration,
    loadOrindaStation,
    loadStations,
    loadTrip,
    longDate,
    minutesOfDay,
    pacificToday,
    weekdayName,
  } from '../bhrrPlace';
  import { EAST_LOT_LABEL } from '../courseMarshalPlace.js';

  /** The shift. Omit this on the Saturday registration job page. */
  export let role = null;
  /** The registration job page covers Sunday too, so the place is labeled Saturday. */
  export let saturday = false;
  /** Address line for a shift card. The trip stays on the shift page and its details. */
  export let compact = false;

  $: show = saturday || isBhrrRegistration(role);
  $: fieldId = `bart-from-${role?.id || 'saturday'}`;

  let address = '';
  let addressState = 'idle';
  let stations = [];
  let stationState = 'idle';
  let origin = '';
  let tripState = 'idle';
  let tripNote = '';
  let trips = [];
  let stationNames = new Map();
  let tripToken = 0;

  function stationName(abbr) {
    return stationNames.get(abbr) || abbr;
  }

  async function loadAddress() {
    addressState = 'loading';
    try {
      const station = await loadOrindaStation();
      address = formatStationAddress(station);
      addressState = address ? 'ready' : 'error';
    } catch {
      address = '';
      addressState = 'error';
    }
  }

  async function ensureStations() {
    if (stationState === 'ready' || stationState === 'loading') return;
    stationState = 'loading';
    try {
      stations = await loadStations();
      stationNames = new Map(stations.map((station) => [station.abbr, station.name]));
      const orinda = await loadOrindaStation().catch(() => null);
      if (orinda?.abbr && orinda.name) stationNames.set(orinda.abbr, orinda.name);
      stationState = 'ready';
    } catch {
      stationState = 'error';
    }
  }

  function onDisclose(event) {
    if (event.currentTarget.open) ensureStations();
  }

  async function showTrip(event) {
    event.preventDefault();
    const token = ++tripToken;
    if (!origin) {
      tripState = 'invalid';
      tripNote = 'Choose the station you are leaving from.';
      document.getElementById(fieldId)?.focus();
      return;
    }
    tripState = 'loading';
    tripNote = '';
    trips = [];
    try {
      const result = await loadTrip({
        origin,
        eventDate: role?.event_date,
        startTime: role?.start_time || '06:30:00',
        today: pacificToday(),
        preferWeekday: role ? null : 6,
      });
      if (token !== tripToken) return;
      trips = result.trips;
      if (trips.length === 0) {
        tripState = 'error';
        tripNote = 'BART did not return a trip. The East Lot address above still stands.';
        return;
      }
      tripState = 'ready';
      tripNote = result.typical
        ? (result.event
          ? `BART publishes schedules about eight weeks ahead. This is a ${weekdayName(result.date)} trip for ${longDate(result.event)}, using the ${longDate(result.date)} timetable.`
          : `BART publishes schedules about eight weeks ahead. This uses the ${longDate(result.date)} timetable.`)
        : '';
    } catch {
      if (token !== tripToken) return;
      tripState = 'error';
      tripNote = 'BART did not return a trip. The East Lot address above still stands.';
    }
  }

  function late(trip) {
    const start = minutesOfDay(role?.start_time || '06:30:00');
    const arrival = minutesOfDay(trip.arrive);
    return start != null && arrival != null && arrival > start;
  }

  $: if (show && addressState === 'idle') loadAddress();
</script>

{#if show}
  <section class="place" class:compact aria-label="Where to go">
    {#if compact}
      <p class="meeting">{EAST_LOT_LABEL}{#if address}, {address}{/if}</p>
    {:else}
      <p class="meeting">
        Saturday’s road race registration meets at the Orinda BART East Lot, on the northeast side of the parking lot by the registration table.
      </p>
    {/if}
    {#if !compact}
      {#if addressState === 'ready'}
        <p class="address">Station address: {address}</p>
      {:else if addressState === 'error'}
        <p class="address" role="status">The station address did not load.</p>
      {:else}
        <p class="address" role="status">Loading the station address…</p>
      {/if}
    {/if}
    {#if !compact}
      <p class="map"><a href={BHRR_REGISTRATION_MAP} target="_blank" rel="noopener">Map of the East Lot</a></p>
      {#if !role}
        <p class="note">This sample arrives around 6:30 a.m. The shift page uses that shift’s start.</p>
      {/if}
      <details on:toggle={onDisclose}>
        <summary>Taking BART?</summary>
        <div class="trip">
          <form method="get" action="#bart-trip" novalidate on:submit={showTrip}>
            <label for={fieldId}>From</label>
            {#if stationState === 'error'}
              <p class="note" role="status">The station list did not load.</p>
              <button type="button" class="action" on:click={() => { stationState = 'idle'; ensureStations(); }}>Try again</button>
            {:else}
              <select id={fieldId} name="orig" bind:value={origin} required aria-invalid={tripState === 'invalid'}>
                <option value="">Choose a station</option>
                {#each stations as station (station.abbr)}
                  <option value={station.abbr}>{station.name}</option>
                {/each}
              </select>
              <button type="submit" class="action">Show the trip</button>
            {/if}
          </form>
          {#if tripState === 'loading'}
            <p class="note" role="status">Looking up the trip…</p>
          {/if}
          {#if tripNote}
            <p class="note" role="status">{tripNote}</p>
          {/if}
          {#if trips.length}
            <ol>
              {#each trips as trip, index (`${trip.depart}-${index}`)}
                <li>
                  {#each trip.legs as leg, legIndex (`${leg.origin}-${legIndex}`)}
                    <span>{leg.depart} from {stationName(leg.origin)} toward {leg.head}. Arrive {stationName(leg.destination)} {leg.arrive}.</span>
                  {/each}
                  {#if trip.minutes}<span> {trip.minutes} min.</span>{/if}
                  {#if late(trip)}<span> Arrives after the shift starts.</span>{/if}
                </li>
              {/each}
            </ol>
          {/if}
        </div>
      </details>
    {/if}
  </section>
{/if}

<style>
  .place {
    display: grid;
    gap: 0.35rem;
    margin-top: 0.75rem;
    min-width: 0;
  }

  .place.compact {
    margin-top: 0.35rem;
  }

  .meeting,
  .address,
  .note {
    margin: 0;
    line-height: 1.45;
    text-wrap: pretty;
    overflow-wrap: anywhere;
  }

  .address,
  .note,
  .map {
    color: var(--text-secondary);
  }

  .map {
    margin: 0;
  }

  .map a {
    color: var(--primary-color);
    font-weight: 600;
  }

  .map a:focus-visible,
  summary:focus-visible,
  select:focus-visible,
  .action:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  details::details-content {
    padding-top: 0.75rem;
  }

  .trip {
    display: grid;
    gap: 0.75rem;
    padding-top: 0.75rem;
  }

  @supports selector(details::details-content) {
    .trip { padding-top: 0; }
  }

  form {
    display: grid;
    gap: 0.35rem;
    max-width: 22rem;
  }

  label {
    font-weight: 600;
    color: var(--text-primary);
  }

  select,
  .action {
    min-height: 44px;
    padding: 0.4rem 0.7rem;
    border: 1px solid var(--input-border, var(--border-color));
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font: inherit;
  }

  .action {
    justify-self: start;
    font-weight: 600;
    cursor: pointer;
  }

  ol {
    margin: 0;
    padding-left: 1.25rem;
    display: grid;
    gap: 0.5rem;
  }

  li {
    line-height: 1.45;
    text-wrap: pretty;
  }

  @media (max-width: 320px) {
    form { max-width: 100%; }
  }
</style>
