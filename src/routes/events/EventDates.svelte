<script>
  import { createEventDispatcher } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';
  import { confirmedSignups, guessRaceDay, previewMove, shiftDays } from '../../lib/eventSetup';
  import { confirmAction } from '../../lib/stores/notifications';
  import { formatEventDateInPacific, getTodayDateInPacific } from '../../lib/utils/timeDisplay';

  /** The event with its race day, its shifts and its teams, as loaded by the event page. */
  export let event;
  export let shifts = [];
  export let teams = [];

  const dispatch = createEventDispatcher();
  const longDate = (date) => formatEventDateInPacific(date, 'long');
  const shiftCount = (count) => `${count} ${count === 1 ? 'shift' : 'shifts'}`;
  const range = ([first, last]) => (first === last ? longDate(first) : `${longDate(first)} to ${longDate(last)}`);
  const weekday = (date) => longDate(date).split(',')[0];

  let chosenFrom = '';
  let raceDay = event.race_day ?? '';
  let saving = false;
  let message = '';
  let error = '';

  $: days = shiftDays(shifts);
  // Once set, the event's own race day is the starting point.
  $: from = event.race_day ?? (days.some(({ date }) => date === chosenFrom) ? chosenFrom : guessRaceDay(shifts, teams));
  // A year is typed one digit at a time, so early values aren't real dates yet.
  $: preview = from && raceDay >= '2000' ? previewMove(shifts, from, raceDay) : null;
  $: volunteers = new Set(shifts.flatMap(confirmedSignups).map((signup) => signup.volunteer?.id ?? signup.id)).size;

  async function save() {
    if (saving) return;
    message = '';
    error = '';
    if (!raceDay) {
      error = 'Enter your first race day.';
      return;
    }
    if (raceDay < getTodayDateInPacific()) {
      error = 'That day has passed. Enter your next race day.';
      return;
    }
    const moving = preview?.moving ?? 0;
    if (moving && volunteers && !(await confirmAction({
      title: `Move ${shiftCount(moving)}?`,
      message: `${volunteers} ${volunteers === 1 ? 'volunteer has' : 'volunteers have'} already signed up. They aren’t told about the new dates, so email them afterward.`,
      confirmLabel: `Move ${shiftCount(moving)}`,
      destructive: false,
    }))) return;

    const days = preview?.days ?? 0;
    saving = true;
    const { data, error: moveError } = await supabase.rpc('move_event_shifts', {
      p_event_id: event.id, p_from: from || raceDay, p_to: raceDay,
    });
    saving = false;
    if (moveError) {
      error = moveError.hint === 'race_day_changed'
        ? 'The race day was already changed. Reload the page to see it.'
        : 'Could not save your race day, so no shifts moved. Try again.';
      return;
    }
    message = data > 0
      ? `${shiftCount(data)} moved. Your first race day is ${longDate(raceDay)}.`
      : `Your first race day is ${longDate(raceDay)}.`;
    dispatch('change', { race_day: raceDay });
    dispatch('moved', data > 0 ? days : 0);
  }
</script>

<form on:submit|preventDefault={save}>
  <p class="muted">
    {#if days.length}Enter your first race day and every shift moves with it, setup days and other race days included. The times stay the same.
    {:else}Enter your first race day.{/if}
  </p>
  <fieldset disabled={saving}>
    <legend class="visually-hidden">Race day</legend>
    <div class="race-days">
      {#if days.length && !event.race_day}
        <div>
          <label for="race-day-from">First race day in the shifts now</label>
          <select id="race-day-from" value={from} on:change={(change) => (chosenFrom = change.currentTarget.value)}>
            {#each days as { date, count } (date)}<option value={date}>{longDate(date)} ({shiftCount(count)})</option>{/each}
          </select>
        </div>
      {/if}
      <div>
        <label for="race-day">Your first race day</label>
        <input id="race-day" type="date" max="2100-12-31" bind:value={raceDay} on:input={() => { message = ''; error = ''; }} />
      </div>
    </div>
    {#if preview?.moving}
      <div class="preview" aria-live="polite">
        <p class="line"><strong>{shiftCount(preview.moving)} will move</strong></p>
        {#if preview.before}
          <p class="line">Now: {range(preview.before)}</p>
          <p class="line">New: {range(preview.after)}</p>
        {/if}
        {#if preview.days % 7 !== 0}<p class="line">{weekday(from)} shifts will be on a {weekday(raceDay)}.</p>{/if}
        {#if preview.undated}<p class="line">{shiftCount(preview.undated)} without a date {preview.undated === 1 ? 'stays' : 'stay'} that way.</p>{/if}
      </div>
    {/if}
    {#if raceDay !== event.race_day || !raceDay}
      <button class="btn" type="submit">
        {saving ? 'Saving…' : preview?.moving ? `Move ${shiftCount(preview.moving)}` : 'Save race day'}
      </button>
    {/if}
  </fieldset>
</form>
{#if message}<p class="success" role="status">{message}</p>{/if}
{#if error}<p class="error" role="alert">{error}</p>{/if}

<style>
  .preview {
    margin: 0 0 1rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-secondary);
  }

  .preview .line {
    margin: 0;
  }

  .race-days {
    display: grid;
    gap: 0.75rem 1rem;
    align-items: end;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
  }
</style>
