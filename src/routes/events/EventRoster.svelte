<script>
  import { createEventDispatcher } from 'svelte';
  import { csvCell } from '../../lib/utils/csvExport';
  import { formatRoleScheduleDate, formatTimeRange } from '../../lib/utils/timeDisplay';
  import { removeVolunteerFromShift } from '../../lib/rosterWrites';
  import { focusAfterUpdate, neighborOf } from '../../lib/focus';
  import { fetchEmergencyContacts } from '../../lib/profileAccess';

  /** The event's id and name and its shifts, each with its signups and volunteers, as loaded by the event page. */
  export let eventId;
  export let eventName;
  export let shifts = [];

  const dispatch = createEventDispatcher();

  let confirming = '';
  let removing = '';
  let message = '';
  let error = '';

  $: rosters = shifts.map((shift) => ({
    shift,
    volunteers: (shift.signups ?? [])
      .filter((signup) => signup.status === 'confirmed')
      .map((signup) => ({ ...(signup.volunteer ?? {}), signupId: signup.id })),
  }));
  // Emergency contacts of confirmed volunteers, for reaching someone on the day. They stay on the
  // page and out of the CSV download.
  let contacts = {};
  let contactsError = '';
  let contactsKey = '';
  let contactsLoaded = false;
  let contactsRead = 0;
  $: loadContacts([...new Set(rosters.flatMap((roster) => roster.volunteers.map((person) => person.id)).filter(Boolean))].sort());

  async function loadContacts(ids) {
    const key = ids.join(',');
    if (key === contactsKey) return;
    contactsKey = key;
    contactsLoaded = false;
    const read = ++contactsRead;
    try {
      const rows = await fetchEmergencyContacts(ids);
      if (read !== contactsRead) return;
      contacts = Object.fromEntries((rows ?? []).map((row) => [row.profile_id, row]));
      contactsError = '';
      contactsLoaded = true;
    } catch {
      if (read !== contactsRead) return;
      contactsKey = '';
      contactsError = 'Emergency contacts couldn’t be loaded. Reload the page to try again.';
    }
  }

  $: staffed = rosters.filter((roster) => roster.volunteers.length > 0);
  $: empty = rosters.filter((roster) => roster.volunteers.length === 0);
  $: confirmedTotal = rosters.reduce((sum, roster) => sum + roster.volunteers.length, 0);
  $: spotsTotal = shifts.reduce((sum, shift) => sum + (shift.positions_total ?? 0), 0);

  const fullName = (person) => [person.first_name, person.last_name].filter(Boolean).join(' ') || 'Name not available';

  // The signup is kept as cancelled, so the spot opens and the shift's history stays.
  async function remove(person, shift) {
    if (removing) return;
    const next = neighborOf(staffed.flatMap((roster) => roster.volunteers), person);
    let focusIds = [`remove-${person.signupId}`];
    removing = person.signupId;
    message = '';
    error = '';
    try {
      await removeVolunteerFromShift(person.signupId);
      message = `${fullName(person)} was removed from ${shift.name}.`;
      focusIds = [next && `remove-${next.signupId}`, 'roster-message'];
      dispatch('change');
    } catch {
      error = `Could not remove ${fullName(person)}. Try again.`;
    } finally {
      removing = '';
      confirming = '';
      await focusAfterUpdate(...focusIds);
    }
  }

  function askRemove(signupId) {
    confirming = signupId;
    return focusAfterUpdate(`keep-${signupId}`);
  }

  function keep(signupId) {
    confirming = '';
    return focusAfterUpdate(`remove-${signupId}`);
  }

  function downloadRoster() {
    const header = ['Shift', 'Date', 'Time', 'First name', 'Last name', 'Email', 'Phone'];
    const rows = rosters.flatMap(({ shift, volunteers }) => volunteers.map((person) => [
      shift.name, formatRoleScheduleDate(shift), formatTimeRange(shift),
      person.first_name, person.last_name, person.email, person.phone,
    ]));
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `${eventName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event'}-volunteers.csv`;
    link.click();
    // Revoking on the next tick lets every browser start the download first.
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
  }
</script>

<section aria-labelledby="roster-heading">
  <h2 id="roster-heading">Volunteers</h2>
  {#if confirmedTotal > 0}
    <p class="muted">{confirmedTotal} of {spotsTotal} spots filled.</p>
  {:else}
    <p class="muted">No one yet. People appear here once they sign up.</p>
  {/if}
  {#if message}<p class="success" id="roster-message" role="status" tabindex="-1">{message}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if contactsError}<p class="error" role="alert">{contactsError}</p>{/if}
  {#if confirmedTotal > 0}
    <button type="button" class="btn-secondary" on:click={downloadRoster}>Download volunteer list (CSV)</button>
    {#if shifts.some((shift) => shift.event_date)}<p><a href="#/race-day?event={eventId}">Race-day list and check-in</a></p>{/if}
  {/if}

  {#each staffed as { shift, volunteers } (shift.id)}
    <h3>{shift.name} <span class="muted">· {formatRoleScheduleDate(shift)} · {volunteers.length} of {shift.positions_total}</span></h3>
    <ul class="rows">
      {#each volunteers as person, index (person.signupId ?? index)}
        <li>
          <div>
            <strong>{fullName(person)}</strong>
            <span class="muted">
              {#if person.email}<a href={`mailto:${person.email}`}>{person.email}</a>{/if}{#if person.email && person.phone}{' · '}{/if}{#if person.phone}<a href={`tel:${person.phone}`}>{person.phone}</a>{/if}
            </span>
            {#if contacts[person.id]?.emergency_contact_name}
              <span class="muted">
                Emergency contact: {contacts[person.id].emergency_contact_name}{#if contacts[person.id].emergency_contact_relationship}{' '}({contacts[person.id].emergency_contact_relationship}){/if}{#if contacts[person.id].emergency_contact_phone}{' · '}<a href={`tel:${contacts[person.id].emergency_contact_phone}`}>{contacts[person.id].emergency_contact_phone}</a>{/if}
              </span>
            {:else if contactsLoaded}
              <span class="muted">No emergency contact given</span>
            {/if}
          </div>
          <div class="actions">
            {#if confirming === person.signupId}
              <button type="button" class="btn-danger" disabled={!!removing} on:click={() => remove(person, shift)}>
                {removing === person.signupId ? 'Removing…' : `Confirm remove ${fullName(person)}`}
              </button>
              <button type="button" class="btn-link" id="keep-{person.signupId}" disabled={!!removing} on:click={() => keep(person.signupId)}>Keep</button>
            {:else}
              <button type="button" class="btn-link danger" id="remove-{person.signupId}" disabled={!!removing} aria-label={`Remove ${fullName(person)} from ${shift.name}`} on:click={() => askRemove(person.signupId)}>Remove</button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/each}

  {#if empty.length && confirmedTotal > 0}
    <details>
      <summary>{empty.length} {empty.length === 1 ? 'shift has' : 'shifts have'} no one yet</summary>
      <ul>
        {#each empty as { shift } (shift.id)}
          <li>{shift.name} <span class="muted">· {formatRoleScheduleDate(shift)} · {shift.positions_total} {shift.positions_total === 1 ? 'spot' : 'spots'}</span></li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

<style>
  h3 {
    margin: 1.25rem 0 0.5rem;
    font-size: 1rem;
    overflow-wrap: anywhere;
  }

  details {
    margin-top: 1.5rem;
  }

  summary {
    display: list-item;
    min-height: 44px;
    padding: 0.625rem 0;
    font-weight: 600;
    cursor: pointer;
  }

  .rows a {
    text-decoration: underline;
  }
</style>
