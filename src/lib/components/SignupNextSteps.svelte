<script>
  import { notify } from '../stores/notifications';
  import { downloadRoleCalendar } from '../utils/downloadRoleCalendar';
  import { raceCardLabels } from '../raceDays';
  import { fetchMyShiftNameSharing } from '../shiftNameSharing';
  import { formatRoleScheduleDate, formatTimeRange } from '../utils/timeDisplay';
  import ShiftNamePreference from './ShiftNamePreference.svelte';

  export let role;
  /** The shift's event day from raceEventDay: 'bhrr', 'bsc', 'pre-race', 'post-race' or 'other'. */
  export let eventDay = 'other';
  /** The volunteer's signup id, so the calendar event matches the one My Signups exports. */
  export let signupId = null;

  $: otherRace = eventDay === 'bhrr' ? 'bsc' : eventDay === 'bsc' ? 'bhrr' : null;

  async function share() {
    const url = `${window.location.origin}/#/signup/${role.id}`;
    try {
      if (navigator.share) {
        const schedule = [formatRoleScheduleDate(role, 'long'), formatTimeRange(role)]
          .filter((part) => part !== 'Flexible')
          .join(' · ');
        const details = schedule ? ` (${schedule})` : '';
        await navigator.share({ title: role.name, text: `Volunteer with me at the Berkeley Omnium for ${role.name}${details}.`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      notify('Link copied. Send it to a friend.');
    } catch (err) {
      // Closing the share sheet is not an error.
      if (err?.name !== 'AbortError') notify(`Copy this link to share: ${url}`, { tone: 'error' });
    }
  }
</script>

<section class="next-steps" aria-labelledby="next-steps-title">
  {#if signupId}
    {#key signupId}
      {#await fetchMyShiftNameSharing().catch(() => new Map()) then preferences}
        {#if preferences.has(signupId)}
          <ShiftNamePreference preference={preferences.get(signupId)} />
        {/if}
      {/await}
    {/key}
  {/if}
  <h2 id="next-steps-title">What's next</h2>
  <div class="next-actions">
    {#if role.event_date}
      <button type="button" class="action primary" on:click={() => downloadRoleCalendar(role, signupId)}>Add to Calendar</button>
    {/if}
    <button type="button" class="action" on:click={share}>Invite a friend</button>
    <a href="#/my-signups" class="action">View My Signups</a>
  </div>
  {#if otherRace}
    <a class="other-race" href={`#/volunteer?race=${otherRace}`}>
      <strong>Help at the {raceCardLabels[otherRace]} too</strong>
      <span>See open shifts on the other race day</span>
    </a>
  {/if}
</section>

<style>
  .next-steps {
    margin: 1.5rem 0 2rem;
    text-align: left;
  }

  .next-steps h2 {
    margin: 0 0 0.75rem;
    color: var(--text-primary);
    font-size: 1.15rem;
  }

  .next-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0.6rem 1.1rem;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font: inherit;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
  }

  .action:hover {
    border-color: var(--primary-color);
  }

  .action.primary {
    border-color: transparent;
    background: var(--primary-button-bg);
    color: white;
  }

  .action.primary:hover {
    background: #0056b3;
  }

  .action:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .other-race {
    display: grid;
    gap: 0.15rem;
    margin-top: 1rem;
    padding: 0.9rem 1rem;
    border: 1px solid var(--primary-color);
    border-radius: 8px;
    color: var(--text-primary);
    text-decoration: none;
  }

  .other-race span {
    color: var(--text-secondary);
  }

  .other-race:hover strong {
    text-decoration: underline;
  }

  .other-race:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  @media (max-width: 480px) {
    .action {
      flex: 1 1 100%;
    }
  }
</style>
