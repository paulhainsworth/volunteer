<script>
  import { staffingEstimate } from '../../../supabase/functions/_shared/staffingEstimate.ts';
  import { push, querystring } from 'svelte-spa-router';
  import { tick } from 'svelte';
  import StaffingMeter from './StaffingMeter.svelte';
  import { describeStaffing } from '../utils/staffing';
  import { trackPublicAction } from '../analytics';
  import { supabase } from '../supabaseClient';

  const shifts = [
    { name: 'Registration', positions_total: 8, positions_filled: 8, minimum: 8,
      time: '6:30–8 AM', note: 'Meet at the check-in tent at 6:30 AM. Bring a warm layer.' },
    { name: 'Course marshals', positions_total: 40, positions_filled: 32, minimum: 36,
      time: '7 AM–2 PM', note: 'Meet the lead at registration at 7 AM for your post assignment.' },
    { name: 'Feed zone', positions_total: 10, positions_filled: 8, minimum: 8,
      time: '8–11 AM', note: 'Meet at the water station at 8 AM to set up the bottles.' }
  ];
  let gapsOnly = false;
  let crew = shifts[1];
  $: if (gapsOnly && crew.positions_total === crew.positions_filled) crew = shifts[1];
  $: needed = Math.max(0, crew.minimum - crew.positions_filled);
  $: openings = crew.positions_total - crew.positions_filled;
  $: csv = ['Shift,Volunteer,Status', crew.name + ',Alex Example,Confirmed', crew.name + ',Sam Sample,Confirmed'].join('\n');
  const filled = shifts.reduce((total, shift) => total + shift.positions_filled, 0);
  const capacity = shifts.reduce((total, shift) => total + shift.positions_total, 0);
  let preview = false;
  $: opened = $querystring === 'setup=1';
  $: if (opened && !sentRequest) focusRequest();
  let busy = false;
  let error = '';
  let nameField;
  // The draft belongs to this page instance only, including Back and Forward.
  let draft = {};
  function discardDraft() {
    draft = {};
    previous = null;
    requestId = undefined;
    error = '';
  }
  let requestId;
  let previous;

  export let sentRequest = false;
  export function start() {
    if (opened) return focusRequest();
    trackPublicAction('inquiry_started');
    return push('/for-clubs?setup=1');
  }

  async function focusRequest() {
    await tick();
    nameField?.focus({ preventScroll: true });
    nameField?.form.scrollIntoView({ block: 'start' });
  }

  async function submit(event) {
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (values.reminders) values.reminders = true;
    values.spots = staffingEstimate(values.spots);
    if (values.spots === null) {
      error = 'Enter a number or range with the smaller number first, for example 20-40.';
      event.currentTarget.elements.namedItem('spots').focus();
      return;
    }
    const snapshot = JSON.stringify(values);
    if (snapshot !== previous) requestId = crypto.randomUUID();
    previous = snapshot;
    busy = true;
    error = '';
    try {
      const { data, error: failure } = await supabase.functions.invoke('request-event-setup', {
        body: { ...values, requestId }, signal: AbortSignal.timeout(15000)
      });
      if (failure || !data?.accepted) throw new Error();
      sentRequest = true;
      discardDraft();
      trackPublicAction('inquiry_sent');
    } catch {
      error = 'delivery';
    } finally {
      busy = false;
    }
  }
</script>

<div class="actions">
  {#if !sentRequest}<button class="btn btn-primary" on:click={start}>Request a free event setup</button>{/if}
  <button class="btn btn-secondary" aria-expanded={preview} on:click={() => {
    preview = !preview;
    if (preview) trackPublicAction('preview_opened');
  }}>{preview ? 'Hide dashboard preview' : 'Preview the organizer dashboard'}</button>
</div>

{#if preview}
  <section aria-label="Sample organizer dashboard">
    <strong>Saturday staffing · Sample data</strong>
    <p>{filled} of {capacity} spots filled in this example. Each spot represents one volunteer assignment. Two crews still need help.</p>
    <p>Choose a crew to see its roster and messages.</p>
    <label class="check"><input type="checkbox" bind:checked={gapsOnly} /> Only crews with open spots</label>
    {#each shifts.filter(s => !gapsOnly || s.positions_total > s.positions_filled) as shift}
      <div class="crew">
        <button type="button" class="btn-secondary" aria-pressed={crew === shift} on:click={() => crew = shift}>{shift.name}</button>
        <StaffingMeter staffing={describeStaffing(shift)} />
      </div>
    {/each}
    <p aria-live="polite"><strong>{crew.name}</strong> · {crew.positions_filled} confirmed, {openings} spots open.
      {#if needed}{needed} more volunteers needed to meet the minimum of {crew.minimum}.{:else}Minimum staffing met.{/if}
    </p>
    {#if openings}
      <details>
        <summary>Preview a recruitment message</summary>
        <p>Share this example with your club to reach new volunteers.</p>
        <p>“Can you help with {crew.name.toLowerCase()} on Saturday from {crew.time}? We have {openings} spots open. Choose this shift on our volunteer page.”</p>
      </details>
    {/if}
    <details>
      <summary>Preview a crew leader’s roster</summary>
      <p>{crew.name} · Saturday, {crew.time} · Two sample entries</p>
      <ul><li>Alex Example · Confirmed</li><li>Sam Sample · Confirmed</li></ul>
      <p>Leaders can see their crew’s contact details. Organizers can download a CSV of the full roster.</p>
    </details>
    <details>
      <summary>Preview waivers, email and exports</summary>
      <p>{crew.name} · {crew.positions_filled} confirmed spots. Each volunteer signed the event waiver before confirmation.</p>
      <p>Sample email to confirmed volunteers only · “{crew.note}”</p>
      <a download="sample-roster.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(csv)}>Download two sample roster rows (CSV)</a>
    </details>
    {#if !sentRequest && !opened}
      <button class="btn btn-primary" on:click={start}>{Object.values(draft).some(Boolean) ? 'Continue your request' : 'Request free setup for my event'}</button>
    {/if}
  </section>
{/if}

{#if sentRequest}
  <p role="status">Your request is on its way to Berkeley Bicycle Club. We’ll review the event and reply by email.</p>
{:else if opened}
  <form on:submit|preventDefault={submit}>
    <p>Berkeley Bicycle Club reviews your request and replies by email. If accepted, you’ll get an invitation to edit a private draft. To publish, you’ll need your own waiver and a web address your club controls.</p>
    <p>You can apply before you know the date or crew size. Reply times vary. If you have a deadline or need help with your web address, <a href="mailto:berkeleyomnium@gmail.com?subject=Event%20setup%20question">ask the club before applying</a>.</p>
    <label>Your name<input name="name" bind:value={draft.name} autocomplete="name" required maxlength="80" pattern=".*\S.*" bind:this={nameField} /></label>
    <label>Email address<input type="email" pattern={'[^\\s@]+@[^\\s@]+\\.[^\\s@]+'} title="Enter an address like name@example.org" name="email" bind:value={draft.email} autocomplete="email" required maxlength="254" /></label>
    <label>Club or event name<input name="event" bind:value={draft.event} required maxlength="120" pattern=".*\S.*" /></label>
    <p>Still planning? Leave the date or estimate blank. A shift that needs four people counts as four spots.</p>
    <label>Event date (optional)<input type="date" name="date" bind:value={draft.date} /></label>
    <label>Estimated volunteer spots (optional)<input type="text" name="spots" bind:value={draft.spots} placeholder="30 or 20–40" maxlength="32" aria-describedby="estimate-help" /></label>
    <small id="estimate-help">Enter a number or range up to 99,999, or leave blank.</small>
    <label class="reminder-request">
      <input type="checkbox" name="reminders" bind:checked={draft.reminders} />
      Please help me set up volunteer reminders seven days and one day before each dated shift.
    </label>
    <label class="honeypot" aria-hidden="true">Leave blank<input name="website" tabindex="-1" autocomplete="off" /></label>
    <p>We’ll email your details to Berkeley Bicycle Club. <a href="/privacy" target="_blank" rel="noopener">Privacy notice</a></p>
    {#if error === 'delivery'}
      <p role="alert">We couldn’t confirm delivery. Try again or <a href="mailto:berkeleyomnium@gmail.com?subject=Volunteer%20hub%20setup%20request">email Berkeley Bicycle Club</a>.</p>
    {:else if error}
      <p role="alert">{error}</p>
    {/if}
    <button class="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send setup request'}</button>
    {#if Object.values(draft).some(Boolean)}
      <small>Back keeps your draft on this page. Reloading or leaving the page clears it.</small>
      <button type="button" class="btn btn-secondary" disabled={busy} on:click={() => {
        if (confirm('Discard the details you entered for this request?')) {
          discardDraft();
          nameField.focus();
        }
      }}>Discard draft</button>
    {/if}
    <a href="mailto:berkeleyomnium@gmail.com">Email us directly</a>
  </form>
{/if}

<style>
  .actions, .crew { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }
  section, form { margin: 1.25rem 0; background: var(--bg-secondary); border: 1px solid var(--border-color); padding: 1rem; border-radius: var(--radius-md); }
  .crew { justify-content: space-between; padding: .85rem 0; border-bottom: 1px solid var(--border-color); }
  form { scroll-margin-top: 1rem; display: grid; gap: 1rem; grid-template-columns: minmax(0,1fr); }
  form .honeypot { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  form label { display: grid; gap: .25rem; font-weight: 600; }
  form .reminder-request { grid-template-columns: auto 1fr; align-items: start; gap: .6rem; cursor: pointer; }
  input:not([type=checkbox]) { min-width: 0; width: 100%; box-sizing: border-box; font: inherit; padding: .65rem; border: 1px solid var(--input-border); background: var(--bg-primary); color: inherit; border-radius: .4rem; }
  summary, .check { cursor: pointer; padding: .65rem 0; }
  button {
    min-height: 46px;
    padding: .7rem 1rem;
    border: 1px solid var(--primary-button-bg);
    border-radius: var(--radius-md);
    font: inherit;
    font-weight: 600;
    line-height: 1.3;
    white-space: normal;
    cursor: pointer;
    text-wrap: balance;
  }
  .crew button[aria-pressed="true"] { background: var(--primary-button-bg); color: white; }
  .btn-primary { background: var(--primary-button-bg); color: #fff; }
  .btn-primary:disabled { cursor: wait; opacity: .75; }
  .btn-secondary { color: var(--primary-color); background: var(--bg-primary); border-color: currentColor; }
  button:hover:not(:disabled) { box-shadow: var(--shadow-md); }
  @media (max-width: 700px) { .actions button { width: 100%; } }
</style>
