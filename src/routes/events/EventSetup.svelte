<script>
  import { createEventDispatcher, tick } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';
  import { confirmedSignups } from '../../lib/eventSetup';
  import { formatEventDateInPacific } from '../../lib/utils/timeDisplay';
  import EventDates from './EventDates.svelte';
  import EventDomain from './EventDomain.svelte';
  import EventLeaders from './EventLeaders.svelte';
  import EventPublish from './EventPublish.svelte';
  import EventRepeat from './EventRepeat.svelte';
  import EventReplyTo from './EventReplyTo.svelte';
  import EventStep from './EventStep.svelte';
  import EventWaiver from './EventWaiver.svelte';

  /** A club event with its waiver, shifts and teams, as loaded by the event page. Never Berkeley Omnium. */
  export let event;
  export let waiver = null;
  export let shifts = [];
  export let teams = [];
  /** Whether the event has finished, so the page offers to run it again. */
  export let over = false;

  const dispatch = createEventDispatcher();

  let checking = false;
  let checkError = '';
  let copyMessage = '';

  $: live = event.status === 'live';
  $: connected = !!event.domain && event.domain_status === 'connected';
  // A repeated event takes over last year's address when signups open, unless it gets its own.
  $: movingAddress = !event.domain && event.previous?.domain_status === 'connected' ? event.previous.domain : '';
  $: spots = shifts.reduce((sum, shift) => sum + (shift.positions_total ?? 0), 0);
  $: signups = shifts.flatMap(confirmedSignups);
  $: filled = signups.length;
  $: volunteers = new Set(signups.map((signup) => signup.volunteer?.id ?? signup.id)).size;
  // A shift can hold more people than it asked for, which doesn't fill another shift's spots.
  $: openSpots = shifts.reduce((sum, shift) => sum + Math.max(0, (shift.positions_total ?? 0) - confirmedSignups(shift).length), 0);
  $: led = [...teams, ...shifts].filter((row) => row.leader).length;

  $: steps = [
    {
      id: 'dates', title: 'Set your race day', done: !!event.race_day,
      summary: event.race_day
        ? `First race day: ${formatEventDateInPacific(event.race_day, 'long')}`
        : shifts.length ? 'Every shift moves to match' : 'The first day of racing',
    },
    {
      id: 'shifts', title: 'Check your shifts', done: !!event.shifts_checked_at && shifts.length > 0,
      summary: shifts.length ? `${shifts.length} ${shifts.length === 1 ? 'shift' : 'shifts'}, ${spots} ${spots === 1 ? 'spot' : 'spots'}` : 'No shifts yet',
    },
    { id: 'waiver', title: 'Add your waiver', done: !!waiver?.waiver_text,
      summary: waiver?.waiver_text ? (event.previous && waiver.version === 1 ? `Copied from ${event.previous.name}. Read it through` : 'Saved') : 'Volunteers sign it before their shift' },
    {
      id: 'leaders', title: 'Choose leaders', done: led > 0, optional: true,
      summary: led ? `${led} ${led === 1 ? 'team or shift has' : 'teams and shifts have'} a leader` : 'Optional. You can do this later',
    },
    {
      id: 'address', title: 'Connect your web address', done: connected || !!movingAddress,
      summary: connected ? event.domain : movingAddress ? `${movingAddress} moves here when you open signups` : event.domain ? 'Not finished. Check it again' : 'Volunteers find your shifts there',
    },
    { id: 'open', title: 'Open signups', done: live, summary: live ? 'Open now' : 'Volunteers can’t see your shifts yet' },
  ];
  $: nextId = steps.find((step) => !step.done && !step.optional)?.id;
  // Connecting an address can take hours and doesn't stop signups from opening.
  $: missing = steps.filter((step) => ['dates', 'shifts', 'waiver'].includes(step.id) && !step.done).map((step) => step.title);

  // The next step starts open. After that, only the person opens and closes them.
  let openId;
  $: if (openId === undefined) openId = live || over ? null : (nextId ?? null);

  const toggle = (id) => (openId = openId === id ? null : id);

  async function goTo(id) {
    openId = id;
    await tick();
    document.getElementById(`step-button-${id}`)?.focus();
  }

  async function markChecked() {
    if (checking) return;
    checking = true;
    checkError = '';
    const { data, error } = await supabase.rpc('mark_event_shifts_checked', { p_event_id: event.id });
    checking = false;
    if (error) {
      checkError = 'Could not save that. Try again.';
      return;
    }
    dispatch('change', { shifts_checked_at: data });
    await tick();
    if (nextId) goTo(nextId);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`https://${event.domain}`);
      copyMessage = 'Link copied.';
    } catch {
      copyMessage = 'Couldn’t copy the link. Select it and copy it yourself.';
    }
  }
</script>

{#if over}
  <h2>{event.name} is over</h2>
  <EventRepeat {event} />
{:else if live}
  <h2>Signups are open</h2>
  {#if connected}
    <p>Share this link with your club: <a href="https://{event.domain}">{event.domain}</a></p>
    <button type="button" class="btn-secondary" on:click={copyLink}>Copy link</button>
    {#if copyMessage}<p role="status">{copyMessage}</p>{/if}
  {:else}
    <p>Volunteers can’t find your shifts until your web address is connected.</p>
    <button type="button" class="btn" on:click={() => goTo('address')}>Connect your web address</button>
  {/if}
{:else}
  <h2>Get your event ready</h2>
  <p class="muted">{steps.filter((step) => step.done).length} of {steps.length} done. Do them in any order and come back when you like.</p>
{/if}
{#if live || over}
  <dl class="numbers">
    <div><dt>{volunteers === 1 ? 'volunteer' : 'volunteers'}</dt><dd>{volunteers}</dd></div>
    <div><dt>{filled === 1 ? 'spot filled' : 'spots filled'}</dt><dd>{filled}</dd></div>
    <div><dt>{openSpots === 1 ? 'spot open' : 'spots open'}</dt><dd>{openSpots}</dd></div>
  </dl>
  <h2 class="setup-title">Your setup</h2>
{/if}

<div class="steps">
  {#each steps as step, index (step.id)}
    <EventStep id={step.id} title={step.title} summary={step.summary} number={index + 1} done={step.done} current={step.id === nextId}
      open={openId === step.id} on:click={() => toggle(step.id)}>
      {#if step.id === 'dates'}
        <EventDates {event} {shifts} {teams} on:change on:moved />
      {:else if step.id === 'shifts'}
        <p class="muted">
          {shifts.length
            ? 'Look through the list. Change how many people you need, and delete any shift you won’t run.'
            : 'Add the shifts you need people for.'}
        </p>
        <div class="actions">
          <button type="button" class="btn" on:click={() => dispatch('tab', 'shifts')}>{shifts.length ? 'See the shifts' : 'Add a shift'}</button>
          {#if shifts.length && !step.done}
            <button type="button" class="btn-secondary" disabled={checking} on:click={markChecked}>{checking ? 'Saving…' : 'They look right'}</button>
          {/if}
        </div>
        {#if checkError}<p class="error" role="alert">{checkError}</p>{/if}
      {:else if step.id === 'waiver'}
        <EventWaiver eventId={event.id} {waiver} on:change={(change) => dispatch('waiver', change.detail)} />
      {:else if step.id === 'leaders'}
        <EventLeaders eventId={event.id} {shifts} {teams} on:change={() => dispatch('reload')} />
      {:else if step.id === 'address'}
        {#if movingAddress}
          <p>{movingAddress} still shows {event.previous.name}. It moves here when you open signups, so there’s nothing to do.</p>
          <details>
            <summary>Use a different address</summary>
            <EventDomain {event} on:change />
          </details>
        {:else}
          <EventDomain {event} on:change />
        {/if}
      {:else}
        <EventPublish {event} {missing} {movingAddress} on:change />
      {/if}
      {#if step.done && step.id !== 'open' && nextId}
        <button type="button" class="btn-link flush" on:click={() => goTo(nextId)}>Next: {steps.find(({ id }) => id === nextId).title}</button>
      {/if}
    </EventStep>
  {/each}
</div>

<h2 class="setup-title">More settings</h2>
<div class="steps">
  <EventStep id="replies" title="Replies to your email" summary="Where volunteers’ replies go" open={openId === 'replies'} on:click={() => toggle('replies')}>
    <EventReplyTo eventId={event.id} />
  </EventStep>
</div>

<style>
  .steps {
    margin-top: 1rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    background: var(--bg-primary);
  }

  .numbers {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    margin: 1rem 0 0;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    background: var(--bg-primary);
  }

  .numbers div {
    display: flex;
    flex-direction: column-reverse;
    justify-content: flex-end;
    padding: 0.875rem 1.25rem;
  }

  .numbers div + div {
    border-left: 1px solid var(--border-color);
  }

  summary {
    min-height: 44px;
    align-content: center;
    color: var(--primary-color);
    cursor: pointer;
  }

  summary:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  dt {
    color: var(--text-secondary);
    font-size: 0.9375rem;
    line-height: 1.3;
  }

  dd {
    margin: 0;
    font-size: 1.625rem;
    font-weight: 600;
    line-height: 1.2;
  }

  @media (max-width: 640px) {
    .numbers div {
      padding: 0.75rem;
    }
  }
</style>
