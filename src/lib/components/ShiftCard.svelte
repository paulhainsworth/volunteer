<script>
  import ShiftQuestions from './ShiftQuestions.svelte';
  import TimeQuestion from './TimeQuestion.svelte';
  import { firstTimeJob, publicTitle, flexibleRemote, remoteTimeEstimate, openTimeQuestion } from '../shiftReadiness';
  import Icon from './Icon.svelte';
  import MeetingPointText from './MeetingPointText.svelte';
  import CourseMarshalPlace from './CourseMarshalPlace.svelte';
  import BhrrRegistrationPlace from './BhrrRegistrationPlace.svelte';
  import ShiftVolunteerNames from './ShiftVolunteerNames.svelte';
  import { meetingPointText } from '../meetingPoints';
  import { reimbursesVehicleGas, vehicleGasNote } from '../vehicleGas';

  /** One shift in the browse list. The parent works out the labels; this card lays them out. */
  export let role;
  export let headingLevel = 3;
  /** The race name, or empty when the section heading already names the race. */
  export let raceLabel = '';
  export let dateLabel;
  export let timeLabel;
  export let estimateLabel = '';
  export let meetingPoint = null;
  export let remainingSpots;
  export let criticalOpenSpots = 0;
  export let leaderName = '';
  export let names = [];
  /** { label, class } from the fill level. */
  export let status;
  export let isMine = false;
  export let guide;
  export let onSignup;
  export let onDetails;

  $: isFull = role.positions_filled >= role.positions_total;
  $: timeQuestion = openTimeQuestion(role);
  // Most shifts are open, so only a shift that is filling, full or yours gets a badge.
  $: badge = isMine ? { label: "You're signed up", class: 'mine' } : (status.class === 'available' ? null : status);
  $: showLocation = role.location && !sameText(meetingPointText(meetingPoint), role.location);

  // Skip the location when the meeting point already names it ("Ohlone Park (at McGee)"
  // inside "Registration, Ohlone Park at McGee").
  function sameText(meet, location) {
    const words = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return Boolean(meet) && words(meet).includes(words(location));
  }
</script>

<article class="role-card compact">
  <div class="card-head">
    <svelte:element this={`h${headingLevel}`} class="role-name">{publicTitle(role)}</svelte:element>
    {#if badge}
      <span class="status-badge {badge.class}">{badge.label}</span>
    {/if}
  </div>

  {#if firstTimeJob(role)}<span class="first-time">First-time volunteers welcome</span>{/if}
  {#if /beginner race program leaders?/i.test(role.name) && !firstTimeJob(role)}<strong>Instructor role · Teach riding skills</strong>{/if}
  <ShiftQuestions {role} {leaderName} />
  {#if role.requirements}<p>Requirements · {role.requirements}</p>{/if}
  <div class="role-details-compact">
    {#if raceLabel}
      <div class="detail-inline race-line"><Icon name="race" /><span>{raceLabel}</span></div>
    {/if}
    <div class="detail-inline short"><Icon name="calendar" /><span>{dateLabel}</span></div>
    <div class="detail-inline short"><Icon name="clock" /><span>{timeLabel}</span></div>
    {#if timeQuestion}
      <!-- Kept beside the schedule on phones, where a settled length moves down to the open spots. -->
      <div class="detail-inline"><Icon name="timer" /><span>{timeQuestion.label}</span></div>
      <TimeQuestion question={timeQuestion} />
    {:else if flexibleRemote(role)}
      <div class="detail-inline short after-place"><Icon name="timer" /><span>{remoteTimeEstimate(role)}</span></div>
    {:else if estimateLabel}
      <div class="detail-inline short after-place"><Icon name="timer" /><span>Est. {estimateLabel}</span></div>
    {/if}
    {#if showLocation}
      <div class="detail-inline"><Icon name="pin" /><span>{role.location}</span></div>
    {/if}
    {#if meetingPoint}
      <div class="detail-inline"><Icon name="meet" /><span>Meet at: <MeetingPointText point={meetingPoint} /></span></div>
    {/if}
    {#if reimbursesVehicleGas(role)}
      <div class="detail-inline note"><span>{vehicleGasNote}</span></div>
    {/if}

    <CourseMarshalPlace {role} {meetingPoint} compact />
    <BhrrRegistrationPlace {role} compact />

    <div class="detail-inline short after-place"><Icon name="people" /><span>{remainingSpots} of {role.positions_total} spots open</span></div>
    {#if criticalOpenSpots > 0}
      <div class="detail-inline critical-detail last">
        <Icon name="alert" />
        <span>{criticalOpenSpots} more {criticalOpenSpots === 1 ? 'volunteer' : 'volunteers'} needed to meet the minimum</span>
      </div>
    {/if}
    {#if leaderName}
      <div class="detail-inline last"><Icon name="leader" /><span>Leader: {leaderName}</span></div>
    {/if}
  </div>

  <ShiftVolunteerNames {names} confirmedCount={role.positions_filled} compact />

  <a class="job-guide" href={guide.url}
    target={guide.page ? undefined : '_blank'}
    rel={guide.page ? undefined : 'noopener'}
    aria-label={guide.page ? `What this job involves: ${guide.job}` : (guide.job ? `What this job involves: ${guide.job}, on berkeleyomnium.com, opens in a new tab` : 'See all volunteer jobs on berkeleyomnium.com, opens in a new tab')}>
    {guide.job ? 'What this job involves' : 'See all volunteer jobs'}{#if !guide.page}<span aria-hidden="true"> ↗</span>{/if}
  </a>

  <div class="role-actions-compact">
    {#if isMine}
      <a class="btn btn-secondary" href="#/signup/{role.id}" aria-label={`Your shift: ${publicTitle(role)}`}>Your shift</a>
    {:else}
      <button type="button" class="btn btn-primary" on:click={() => onSignup(role)} disabled={isFull}>
        {isFull ? 'Full' : 'Sign Up'}
      </button>
    {/if}
    <button type="button" class="btn btn-secondary" on:click={() => onDetails(role)}>Details</button>
  </div>
</article>

<style>
  .first-time { color: var(--primary-color); font-size: .875rem; font-weight: 600; }
  .role-actions-compact .btn-secondary { background: transparent; border-color: transparent; }
  .role-actions-compact .btn-primary { flex-grow: 2; }
  .role-card {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 1.25rem;
    background: var(--bg-secondary);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    transition: border-color 150ms ease, box-shadow 150ms ease;
  }

  @media (hover: hover) and (pointer: fine) {
    .role-card:hover {
      border-color: var(--primary-color);
      box-shadow: var(--shadow-md, 0 2px 8px rgba(0, 0, 0, 0.1));
    }
  }

  .card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .role-name {
    flex: 1 1 12rem;
    margin: 0;
    color: var(--text-primary);
    font-size: 1.0625rem;
    font-weight: 600;
    line-height: 1.3;
    text-wrap: balance;
  }

  .status-badge {
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    font-size: 0.8125rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .status-badge.filling {
    background: var(--warning-surface);
    color: var(--warning-text);
  }

  .status-badge.almost-full {
    background: var(--danger-surface);
    color: var(--danger-text);
  }

  .status-badge.full {
    background: var(--bg-tertiary);
    color: var(--text-muted);
  }

  .status-badge.mine {
    background: var(--primary-button-bg);
    color: white;
  }

  .role-details-compact {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .detail-inline {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    font-size: 0.875rem;
    line-height: 1.4;
    color: var(--text-muted);
  }

  .detail-inline :global(.icon) {
    margin-top: 0.15em;
    color: var(--text-secondary);
  }

  /* On phones the date sits beside the time, and the length beside the open spots, so more shifts fit. */
  @media (max-width: 600px) {
    .role-card { padding: .875rem; }
    .detail-inline.short { gap: .25rem; }
    .role-details-compact {
      flex-flow: row wrap;
      column-gap: .5rem;
    }

    .role-details-compact > :global(*) {
      flex: 0 0 100%;
      min-width: 0;
    }

    .role-details-compact > .short {
      flex: 0 1 auto;
    }

    .after-place {
      order: 1;
    }

    .last {
      order: 2;
    }
  }

  .race-line {
    font-weight: 600;
    color: var(--text-primary);
  }

  .note {
    padding-left: 1.5rem;
  }

  /* Critical need is a call for attention, not an error, so it uses the warning color. */
  .detail-inline.critical-detail,
  .detail-inline.critical-detail :global(.icon) {
    color: var(--warning-text);
    font-weight: 600;
  }

  .job-guide {
    align-self: flex-start;
    color: var(--primary-color);
    font-size: 0.9375rem;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.16em;
  }

  .job-guide:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  /* Pinned to the bottom so buttons line up across a row of cards. */
  .role-actions-compact {
    display: flex;
    gap: 0.5rem;
    margin-top: auto;
  }

  .btn {
    flex: 1;
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: none;
    border-radius: 6px;
    font-size: 0.9375rem;
    font-weight: 600;
    text-align: center;
    text-decoration: none;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background-color 150ms ease, transform 160ms var(--ease-out, ease-out);
  }

  .btn:active:not(:disabled) {
    transform: scale(0.97);
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: white;
  }

  .btn-primary:disabled {
    background: #6c757d;
    cursor: not-allowed;
  }

  .btn-secondary {
    background: var(--bg-primary);
    color: var(--primary-color);
    border: 1px solid var(--primary-color);
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-primary:hover:not(:disabled) {
      background: var(--primary-button-hover, #0056b3);
    }

    .btn-secondary:hover {
      background: var(--bg-secondary);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .btn {
      transition: background-color 150ms ease;
    }

    .btn:active:not(:disabled) {
      transform: none;
    }
  }

  @container (max-width: 20rem) {
    .role-card {
      padding: 0.5rem;
    }

    .role-actions-compact {
      flex-direction: column;
    }

    .status-badge {
      white-space: normal;
    }
  }
</style>
