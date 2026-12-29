<script>
  import { formatEstimateDuration } from '../../lib/utils/timeDisplay';
  import { publicTitle } from '../../lib/shiftReadiness';
  import ShiftNamePreference from '../../lib/components/ShiftNamePreference.svelte';
  import ShiftSuggestions from '../../lib/components/ShiftSuggestions.svelte';
  import TeammateShifts from '../../lib/components/TeammateShifts.svelte';
  import { suggestShifts } from '../../lib/shiftSuggestions';
  import { roles as rolesStore } from '../../lib/stores/roles';
  import { fetchMyShiftNameSharing } from '../../lib/shiftNameSharing';
  import { onDestroy, onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { CLUB_CONTACT_URL } from '../../lib/contactsAvailability';
  import { isOmniumShift } from '../../lib/events';
  import { siteEvent } from '../../lib/siteEvent';
  import { signups as signupsStore } from '../../lib/stores/signups';
  import { sendVolunteerNotification } from '../../lib/volunteerSignup';
  import { auth } from '../../lib/stores/auth';
  import { supabase } from '../../lib/supabaseClient';
  import { push } from 'svelte-spa-router';
  import { waiver as waiverStore } from '../../lib/stores/waiver';
  import ContactLeader from '../../lib/components/ContactLeader.svelte';
  import CourseMarshalPlace from '../../lib/components/CourseMarshalPlace.svelte';
  import BhrrRegistrationPlace from '../../lib/components/BhrrRegistrationPlace.svelte';
  import { modalDialog } from '../../lib/actions/modalDialog';
  import { confirmAction, notify } from '../../lib/stores/notifications';
  import { cancelHandoff, createHandoff, fetchPendingHandoffs } from '../../lib/handoffs';
  import { downloadRoleCalendar } from '../../lib/utils/downloadRoleCalendar';
  import { shareShift } from '../../lib/shareShift';
  import { loadMeetingPoints, meetingPointFor, meetingPointLabel, meetingPoints } from '../../lib/meetingPoints';
  import { jobGuide } from '../../lib/jobGuides';
  import { rolePages } from '../../lib/rolePages';
  import { descriptionSummary } from '../../lib/descriptionText';
  import MeetingPointText from '../../lib/components/MeetingPointText.svelte';
  import { reimbursesVehicleGas, vehicleGasNote } from '../../lib/vehicleGas';
  import Icon from '../../lib/components/Icon.svelte';
  import {
    formatTimeRange,
    calculateDuration,
    formatRoleScheduleDate,
    isRoleScheduleInPast
  } from '../../lib/utils/timeDisplay';

  // Race-day meeting points belong to Berkeley Omnium. Another event's site leaves them out.
  if (get(siteEvent).isOmnium) loadMeetingPoints();

  let loading = true;
  let error = '';
  let cancellingId = null;
  let cancelError = '';
  let mySignups = [];
  let namePreferences = new Map();
  let showCancelModal = false;
  let cancellingSignup = null;
  let showContactLeaderModal = false;
  let contactLeaderSignup = null;
  let restoreFocusEl = null;
  /** Pending hand-off offers keyed by signup id. */
  let pendingHandoffs = new Map();
  /** A leader or admin with an upcoming shift who still needs the current waiver. */
  let staffNeedsWaiver = false;
  let handoffSignup = null;
  let handoffEmail = '';
  let handoffError = '';
  let sendingHandoff = false;
  /** Open shifts offered when the volunteer has nothing upcoming. */
  let suggestions = [];

  function captureFocus() {
    if (showCancelModal || showContactLeaderModal) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) restoreFocusEl = active;
  }

  function restoreFocus() {
    const el = restoreFocusEl;
    restoreFocusEl = null;
    el?.focus();
  }


  let active = true;
  onDestroy(() => { active = false; });

  onMount(async () => {
    const { user, profile } = await auth.waitForReady();
    if (!active) return;

    if (!user) {
      push('/auth/login');
      return;
    }

    // Redirect to onboarding if no emergency contact
    if (!profile?.emergency_contact_name) {
      push('/onboarding');
      return;
    }

    await loadShifts(user, profile);
  });

  async function loadShifts(user, profile) {
    loading = true;
    error = '';
    try {
      // Fetch signups with domain and leader info
      const { data, error: fetchError } = await supabase
        .from('signups')
        .select(`
          *,
          role:volunteer_roles!role_id(
            *,
            event:events(name),
            domain:volunteer_leader_domains!domain_id(
              id,
              name,
              leader:profiles!leader_id(
                id,
                first_name,
                last_name,
                email,
                phone
              )
            ),
            direct_leader:profiles!leader_id(
              id,
              first_name,
              last_name,
              email,
              phone
            )
          )
        `)
        .eq('volunteer_id', user.id)
        .eq('status', 'confirmed')
        .order('role(event_date)', { ascending: true });

      if (fetchError) throw fetchError;

      // A volunteer can have shifts at several events. An event's own site lists only its own;
      // Berkeley Omnium's lists them all, since a club event may have no site of its own.
      const { id: eventId, isOmnium } = get(siteEvent);
      const signups = (data || []).filter((signup) => signup.role && (isOmnium || signup.role.event_id === eventId));
      const siteSignups = signups.filter((signup) => signup.role.event_id === eventId);

      // Send a volunteer who hasn't signed this site's waiver to sign it (e.g. added by an admin),
      // unless every shift they hold is at another event, whose waiver they signed to take it.
      if (profile.role === 'volunteer' && (siteSignups.length || !signups.length)) {
        // If the check fails, still show their shifts.
        const needsToSign = await waiverStore.checkWaiverStatus().then((status) => status.needsToSign, () => false);
        if (!active) return;
        if (needsToSign) {
          push('/volunteer/waiver?return=' + encodeURIComponent('/my-signups'));
          return;
        }
      }

      mySignups = signups;
      if (mySignups.length) {
        void fetchMyShiftNameSharing().then((preferences) => {
          if (active) namePreferences = preferences;
        }).catch(() => {});
      }
      await refreshPendingHandoffs();
      // Suggestions come from Berkeley Omnium's shifts, so another event's site leaves them out.
      if (isOmnium && !mySignups.some((s) => !isRoleScheduleInPast(s.role))) {
        // Suggestions are optional: a failed load leaves the page as it was.
        void rolesStore.fetchRoles().then((roles) => {
          if (active) suggestions = suggestShifts(roles || [], siteSignups);
        }).catch(() => {});
      }
      // Volunteers are redirected above; staff are only prompted when they have a shift to work.
      if (profile.role !== 'volunteer' && siteSignups.some((s) => !isRoleScheduleInPast(s.role))) {
        staffNeedsWaiver = await waiverStore.checkWaiverStatus().then((status) => status.needsToSign, () => false);
      }
    } catch (err) {
      console.error('My shifts did not load:', err);
      error = 'Your shifts couldn’t be loaded. Check your connection and try again.';
    } finally {
      loading = false;
    }
  }

  async function refreshPendingHandoffs() {
    try {
      pendingHandoffs = await fetchPendingHandoffs();
    } catch (_) {
      // Signups still show; pending offers appear on the next load.
    }
  }

  function openHandoffDialog(signup) {
    handoffSignup = signup;
    handoffEmail = '';
    handoffError = '';
  }

  function closeHandoffDialog() {
    if (sendingHandoff) return;
    handoffSignup = null;
  }

  async function submitHandoff() {
    const email = handoffEmail.trim();
    if (!email) {
      handoffError = 'Enter the email address of the person taking your shift.';
      return;
    }
    sendingHandoff = true;
    handoffError = '';
    try {
      const { emailSent } = await createHandoff(handoffSignup.id, email);
      await refreshPendingHandoffs();
      sendingHandoff = false;
      handoffSignup = null;
      if (emailSent) {
        notify(`We emailed ${email}. Your shift stays yours until they accept.`);
      } else {
        notify(`Your offer to ${email} is saved, but the email did not send. Try again or contact your leader.`, { tone: 'error' });
      }
    } catch (err) {
      handoffError = err.message || 'Could not offer this shift.';
      sendingHandoff = false;
    }
  }

  async function withdrawHandoff(handoff) {
    const confirmed = await confirmAction({
      title: 'Cancel this hand-off?',
      message: `${handoff.recipient_email} will no longer be able to accept your shift.`,
      confirmLabel: 'Cancel hand-off',
      cancelLabel: 'Keep offer'
    });
    if (!confirmed) return;
    try {
      await cancelHandoff(handoff.id);
      notify('Hand-off cancelled. The shift is still yours.');
    } catch (err) {
      notify(err.message || 'Could not cancel the hand-off.', { tone: 'error' });
    }
    await refreshPendingHandoffs();
  }

  function showCancelConfirmation(signup) {
    captureFocus();
    cancelError = '';
    cancellingSignup = signup;
    showCancelModal = true;
  }

  function closeCancelModal() {
    showCancelModal = false;
    cancellingSignup = null;
    if (!showContactLeaderModal) restoreFocus();
  }

  function handleContactLeaderFirst() {
    contactLeaderSignup = cancellingSignup;
    showCancelModal = false;
    cancellingSignup = null;
    showContactLeaderModal = true;
  }

  function closeContactLeaderModal() {
    showContactLeaderModal = false;
    contactLeaderSignup = null;
    if (!showCancelModal) restoreFocus();
  }

  function stillWantToCancel() {
    const signup = contactLeaderSignup;
    showContactLeaderModal = false;
    contactLeaderSignup = null;
    cancelError = '';
    cancellingSignup = signup;
    showCancelModal = true;
  }

  async function confirmCancel() {
    // The dialog can be closed while this is under way, so keep hold of the signup.
    const signup = cancellingSignup;
    if (!signup) return;

    cancellingId = signup.id;
    cancelError = '';

    try {
      await signupsStore.cancelSignup(signup.id);
      
      // Send email notifications to leader and admins
      await sendVolunteerNotification('cancellation', signup.id).catch(() => {
        console.error('Cancellation notification did not complete');
      });
      
      // Remove from local array
      mySignups = mySignups.filter(s => s.id !== signup.id);

      if (cancellingSignup === signup) closeCancelModal();
    } catch (err) {
      console.error('Cancellation failed:', err);
      const message = `You’re still signed up for ${publicTitle(signup.role)}. The cancellation didn’t go through. Check your connection and try again.`;
      if (cancellingSignup === signup) cancelError = message;
      else notify(message, { tone: 'error' });
    } finally {
      cancellingId = null;
    }
  }

  function getEffectiveLeader(role) {
    // Domain leader takes precedence over direct leader
    if (role.domain?.leader) {
      return role.domain.leader;
    }
    if (role.direct_leader) {
      return role.direct_leader;
    }
    return null;
  }

  /** Race-day places, job guides and gas repayment are Berkeley Omnium's, so other events' shifts leave them out. */
  function usesOmniumDetails(role) {
    return $siteEvent.isOmnium && isOmniumShift(role);
  }

  /** The event to name on a shift that isn't this site's own; a volunteer can't read a draft event's name. */
  function otherEventName(role) {
    return $siteEvent.isOmnium && !isOmniumShift(role) ? role.event?.name || 'Another club’s event' : '';
  }

  /** What the volunteer signed up for: the published job's summary, or the shift's own description. */
  function shiftAbout(role) {
    const guide = jobGuide(role);
    const page = usesOmniumDetails(role) && guide.page ? rolePages[guide.page] : null;
    return {
      summary: page?.summary || descriptionSummary(role.description),
      href: page ? guide.url : `#/signup/${role.id}`,
      linkText: page ? 'What this job involves' : 'Shift details'
    };
  }

  /** A flexible shift's schedule in one line, so "Flexible" isn't shown twice; null for a timed shift. */
  function flexibleWhen(role) {
    const timed = formatTimeRange(role) !== 'Flexible';
    if (role.event_date) return timed ? null : `${formatRoleScheduleDate(role, 'long')}, time to be set with your leader`;
    if (role.completion_month) {
      const month = formatRoleScheduleDate(role, 'long');
      return isRoleScheduleInPast(role) ? month : `Any time in ${month}. Your leader will help you pick a time.`;
    }
    return 'Flexible. Your leader will set a time with you.';
  }

  $: upcomingSignups = mySignups.filter((s) => !isRoleScheduleInPast(s.role));
  $: pastSignups = mySignups.filter((s) => isRoleScheduleInPast(s.role));
  $: onlyOmnium = $siteEvent.isOmnium && mySignups.every((s) => isOmniumShift(s.role));
</script>



<div class="my-signups">
  <header class="schedule-header">
    <div class="schedule-heading">
      <h1>{onlyOmnium ? 'My Omnium shifts' : 'My shifts'}</h1>
      {#if mySignups.length}
        <a class="browse-shifts" href="#/volunteer">Browse open shifts <span aria-hidden="true">→</span></a>
      {/if}
    </div>
    <picture class="schedule-photo" aria-hidden="true">
      <source srcset="/images/volunteers/volunteers-01.avif" type="image/avif" />
      <img src="/images/volunteers/volunteers-01.jpg" width="1000" height="667" alt="" decoding="async" />
    </picture>
  </header>

  {#if staffNeedsWaiver}
    <div class="waiver-notice" role="status">
      <p>Sign the current volunteer waiver before your upcoming shift.</p>
      <a class="btn btn-sm btn-primary" href={`#/volunteer/waiver?return=${encodeURIComponent('/my-signups')}`}>Sign the waiver</a>
    </div>
  {/if}

  <div class="schedule-columns" class:with-teammates={!loading && !error && Boolean($auth.user)}>
    <div class="personal-schedule">
      {#if loading}
        <div class="loading">Loading your signups...</div>
      {:else if error}
        <div class="error" role="alert">
          <p>{error}</p>
          <button type="button" class="btn btn-secondary" on:click={() => loadShifts($auth.user, $auth.profile)}>Try again</button>
        </div>
      {:else if mySignups.length === 0}
        <div class="empty">
          <h2>No signups yet</h2>
          <p>You haven't signed up for a shift yet.</p>
          {#if !suggestions.length}
            <a href="#/volunteer" class="btn btn-primary">Find a shift</a>
          {/if}
        </div>
        <ShiftSuggestions {suggestions} />
      {:else}
        {#if upcomingSignups.length > 0}
          <section class="signups-section" aria-labelledby="upcoming-shifts-title">
            <h2 id="upcoming-shifts-title">Upcoming ({upcomingSignups.length})</h2>

            <div class="signups-list">
              {#each upcomingSignups as signup (signup.id)}
                {@const role = signup.role}
                {@const duration = calculateDuration(role.start_time, role.end_time)}
                {@const leader = getEffectiveLeader(role)}
                {@const about = shiftAbout(role)}
                {@const omniumDetails = usesOmniumDetails(role)}
                {@const eventName = otherEventName(role)}
                {@const meet = omniumDetails ? meetingPointFor(role, $meetingPoints) : null}
                {@const when = flexibleWhen(role)}

                <div class="signup-card">
                  <div class="signup-header">
                    <h3>{publicTitle(role)}</h3>
                    {#if eventName}<p class="event-name">{eventName}</p>{/if}
                    {#if role.domain}<p>{role.domain.name}</p>{/if}
                  </div>

                  <div class="shift-about">
                    <h4>What you'll do</h4>
                    {#if about.summary}<p>{about.summary}</p>{/if}
                    <a href={about.href} aria-label={`${about.linkText}: ${publicTitle(role)}`}>{about.linkText}<span aria-hidden="true">&nbsp;→</span></a>
                  </div>

                  <div class="shift-schedule">
                    {#if when}
                      <span>{when}</span>
                    {:else}
                      <span>{formatRoleScheduleDate(role, 'long')}</span>
                      <span>{formatTimeRange(role)}{#if duration != null}<span class="shift-duration">&nbsp;({formatEstimateDuration(duration)})</span>{/if}</span>
                    {/if}
                  </div>

                  <div class="signup-details">
                    {#if role.location}
                      <p><strong>Where:</strong> {role.location}</p>
                    {:else if !meet}
                      <p><strong>Where:</strong> Your leader will tell you where to go.</p>
                    {/if}

                    {#if meet}
                      <p><strong>Meet at:</strong> <MeetingPointText point={meet} label={meetingPointLabel(meet, role.location)} /></p>
                    {/if}
                    {#if omniumDetails && reimbursesVehicleGas(role)}
                      <p>{vehicleGasNote}</p>
                    {/if}

                    {#if omniumDetails}
                      <CourseMarshalPlace {role} />
                      <BhrrRegistrationPlace {role} />
                    {/if}

                    {#if signup.phone}
                      <p>{signup.phone}</p>
                    {/if}
                  </div>

                  {#if leader}
                    <ContactLeader {leader} />
                  {/if}

                  {#if pendingHandoffs.get(signup.id)}
                    {@const offer = pendingHandoffs.get(signup.id)}
                    <p class="handoff-pending">
                      Offered to <strong>{offer.recipient_email}</strong>. The shift stays yours until they accept.
                      <button type="button" class="link-button" on:click={() => withdrawHandoff(offer)}>Cancel hand-off</button>
                    </p>
                  {/if}

                  {#if namePreferences.has(signup.id)}
                    <ShiftNamePreference preference={namePreferences.get(signup.id)} />
                  {/if}

                  <div class="signup-actions">
                    {#if role.event_date}
                      <button
                        type="button"
                        class="btn btn-sm btn-primary"
                        on:click={() => downloadRoleCalendar(role, signup.id)}
                      >
                        Add to Calendar
                      </button>
                    {/if}

                    <button
                      type="button"
                      class="btn btn-sm btn-secondary"
                      on:click={() => shareShift(role)}
                      aria-label={`Invite a friend to ${publicTitle(role)}`}
                    >
                      Invite a friend
                    </button>

                    <button
                      class="btn btn-sm btn-secondary"
                      on:click={() => openHandoffDialog(signup)}
                    >
                      {pendingHandoffs.get(signup.id) ? 'Offer to someone else' : 'Hand off shift'}
                    </button>

                    <button
                      class="btn btn-sm btn-danger"
                      on:click={() => showCancelConfirmation(signup)}
                      disabled={cancellingId === signup.id}
                    >
                      {cancellingId === signup.id ? 'Cancelling...' : 'Cancel Signup'}
                    </button>
                  </div>
                </div>
              {/each}
            </div>
          </section>
        {/if}

        {#if upcomingSignups.length === 0}
          <ShiftSuggestions {suggestions} heading="Back for another year?" />
        {/if}
      {/if}
    </div>

    <!-- Teammates are grouped by Berkeley Omnium team affiliation, so only its site shows them. -->
    {#if !loading && !error && $auth.user && $siteEvent.isOmnium}
      {#key $auth.user.id}
        <TeammateShifts />
      {/key}
    {/if}
  </div>

  {#if !loading && !error && pastSignups.length > 0}
    <section class="signups-section shift-history" aria-labelledby="past-shifts-title">
      <h2 id="past-shifts-title">Past ({pastSignups.length})</h2>

      <div class="signups-list">
        {#each pastSignups as signup (signup.id)}
          {@const role = signup.role}
          {@const duration = calculateDuration(role.start_time, role.end_time)}
          {@const about = shiftAbout(role)}
          {@const eventName = otherEventName(role)}

          <div class="history-row">
            <div class="history-about">
              <h3>{publicTitle(role)}</h3>
              {#if eventName}<p class="event-name">{eventName}</p>{/if}
              {#if about.summary}<p>{about.summary}</p>{/if}
              <a href={about.href} aria-label={`${about.linkText}: ${publicTitle(role)}`}>{about.linkText}<span aria-hidden="true">&nbsp;→</span></a>
            </div>
            <div class="history-schedule">
              <span>{formatRoleScheduleDate(role, 'long')}</span>
              <div class="history-time">
                <span>{formatTimeRange(role)}</span>
                {#if duration != null}<span>({formatEstimateDuration(duration)})</span>{/if}
              </div>
            </div>
          </div>
        {/each}
      </div>
    </section>
  {/if}
</div>

{#if handoffSignup}
  <dialog
    class="modal-content"
    aria-labelledby="handoff-title"
    use:modalDialog={{ onClose: closeHandoffDialog, lightDismiss: false }}
    on:cancel={(event) => sendingHandoff && event.preventDefault()}
  >
    <button class="modal-close" on:click={closeHandoffDialog} aria-label="Close" disabled={sendingHandoff}>×</button>
    <div class="modal-header">
      <h2 id="handoff-title">Hand off {publicTitle(handoffSignup.role)}</h2>
    </div>
    <form class="modal-body handoff-form" on:submit|preventDefault={submitHandoff}>
      <p class="info-text-primary">
        Enter the email address of someone who can take this shift. We'll email them a link. When they accept, the
        shift moves to them and your leader is told. Until then, it stays yours.
      </p>
      <label for="handoff-email">Their email address</label>
      <input
        id="handoff-email"
        type="email"
        autocomplete="email"
        bind:value={handoffEmail}
        disabled={sendingHandoff}
        aria-describedby={handoffError ? 'handoff-error' : undefined}
        aria-invalid={handoffError ? 'true' : undefined}
      />
      {#if handoffError}
        <p id="handoff-error" class="handoff-error" role="alert">{handoffError}</p>
      {/if}
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" on:click={closeHandoffDialog} disabled={sendingHandoff}>
          Keep my shift
        </button>
        <button type="submit" class="btn btn-primary" disabled={sendingHandoff}>
          {sendingHandoff ? 'Sending…' : 'Send hand-off'}
        </button>
      </div>
    </form>
  </dialog>
{/if}

{#if showCancelModal && cancellingSignup}
  <dialog
    class="modal-content"
    aria-labelledby="cancel-signup-title"
    use:modalDialog={{ onClose: closeCancelModal }}
  >
      <button class="modal-close" on:click={closeCancelModal} aria-label="Close">×</button>

      <div class="modal-header">
        <h2 id="cancel-signup-title">Cancel Signup Confirmation</h2>
      </div>

      <div class="modal-body">
        <p class="warning-text">
          Are you sure you want to cancel your signup for <strong>{publicTitle(cancellingSignup.role)}</strong>?
        </p>
        
        <div class="role-info-box">
          <div class="detail">
            <Icon name="calendar" />
            <span>{formatRoleScheduleDate(cancellingSignup.role, 'long')}</span>
          </div>
          <div class="detail">
            <Icon name="clock" />
            <span>{formatTimeRange(cancellingSignup.role)}</span>
          </div>
          {#if cancellingSignup.role.location}
            <div class="detail">
              <span>{cancellingSignup.role.location}</span>
            </div>
          {/if}
        </div>

        <p class="info-text">
          If you cancel, your volunteer leader and event coordinators will be notified automatically.
        </p>
        {#if cancelError}<p class="handoff-error" role="alert">{cancelError}</p>{/if}
      </div>

      <div class="modal-actions">
        <button
          class="btn btn-contact"
          on:click={handleContactLeaderFirst}
        >
          📧 Contact My Leader First
        </button>
        
        <button
          class="btn btn-secondary"
          on:click={closeCancelModal}
        >
          No, Keep Signup
        </button>
        
        <button
          class="btn btn-danger"
          on:click={confirmCancel}
          disabled={cancellingId}
        >
          {cancellingId ? 'Cancelling...' : 'Yes, Cancel Signup'}
        </button>
      </div>
  </dialog>
{/if}

{#if showContactLeaderModal && contactLeaderSignup}
  {@const leader = getEffectiveLeader(contactLeaderSignup.role)}
  
  <dialog
    class="modal-content contact-leader-modal"
    aria-labelledby="contact-leader-title"
    use:modalDialog={{ onClose: closeContactLeaderModal }}
  >
      <button class="modal-close" on:click={closeContactLeaderModal} aria-label="Close">×</button>

      <div class="modal-header">
        <h2 id="contact-leader-title">Contact Your Volunteer Leader</h2>
      </div>

      <div class="modal-body">
        <p class="info-text-primary">
          Before canceling, you might want to discuss with your volunteer leader about:
        </p>
        <ul class="suggestions-list">
          <li>Handing your shift to another volunteer with <strong>Hand off shift</strong> on My shifts</li>
          <li>Finding a replacement volunteer</li>
          <li>Understanding the impact of your cancellation</li>
          <li>Exploring alternative ways to help</li>
        </ul>

        <div class="role-context">
          <h3>Your Signup:</h3>
          <p><strong>{publicTitle(contactLeaderSignup.role)}</strong></p>
          <p>{formatRoleScheduleDate(contactLeaderSignup.role, 'long')} • {formatTimeRange(contactLeaderSignup.role)}</p>
        </div>

        {#if leader}
          <div class="leader-contact-section">
            <ContactLeader {leader} />
          </div>
        {:else}
          <div class="no-leader-notice">
            <p>No volunteer leader has been assigned to this shift yet.</p>
            {#if usesOmniumDetails(contactLeaderSignup.role)}
              <p><a href={CLUB_CONTACT_URL}>Contact the Berkeley Bicycle Club</a> to reach the event organizers.</p>
            {:else}
              <p>To reach the organizers, reply to any email you got about {contactLeaderSignup.role.event?.name || 'the event'}.</p>
            {/if}
          </div>
        {/if}
      </div>

      <div class="modal-actions">
        <button
          class="btn btn-secondary"
          on:click={closeContactLeaderModal}
        >
          Close
        </button>
        
        <button
          class="btn btn-danger-outline"
          on:click={stillWantToCancel}
        >
          Still Want to Cancel
        </button>
      </div>
  </dialog>
{/if}

<style>
  .my-signups {
    max-width: 1000px;
    margin: 0 auto;
  }

  .schedule-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(5.25rem, 32%);
    overflow: hidden;
    margin-bottom: clamp(1.5rem, 4vw, 2.5rem);
    border: 1px solid var(--info-border);
    border-radius: var(--radius-lg);
    background: var(--info-surface);
  }

  .schedule-heading {
    align-self: center;
    padding: clamp(1rem, 4vw, 2.5rem);
  }

  .schedule-heading h1 {
    margin: 0;
    font-size: clamp(1.65rem, 4.65vw, 3rem);
    line-height: 1.08;
    letter-spacing: -0.035em;
    text-wrap: balance;
  }

  .schedule-photo {
    position: relative;
    min-height: clamp(6rem, 16vw, 12rem);
    background: var(--bg-tertiary);
  }

  .schedule-photo img {
    position: absolute;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 44% 37%;
  }

  .browse-shifts {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    margin-top: 0.5rem;
    min-height: 44px;
    color: var(--info-text);
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.18em;
  }

  .browse-shifts:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .schedule-columns {
    display: grid;
    gap: clamp(1.25rem, 3vw, 2rem);
    align-items: start;
  }

  .personal-schedule {
    min-width: 0;
  }

  .loading,
  .error,
  .empty {
    padding: clamp(1rem, 3vw, 1.75rem);
    color: var(--text-secondary);
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
  }

  .empty {
    margin-bottom: 1.5rem;
  }

  .empty h2 {
    margin: 0 0 0.5rem;
    font-size: 1.25rem;
  }

  .empty p {
    max-width: 55ch;
    margin: 0 0 1rem;
  }

  @media (min-width: 820px) {
    .schedule-columns.with-teammates {
      grid-template-columns: minmax(0, 2fr) minmax(16rem, 1fr);
    }
  }

  .error {
    color: var(--danger-color);
  }

  .waiver-notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 1.5rem;
    padding: 0.85rem 1rem;
    border-radius: 8px;
    background: var(--warning-surface);
    color: var(--warning-text);
    border: 1px solid var(--warning-border);
  }

  .waiver-notice p {
    margin: 0;
  }

  .signups-section {
    margin-bottom: 1.5rem;
  }

  .signups-section h2 {
    margin: 0 0 0.75rem;
    font-size: 1.25rem;
  }

  .signups-list {
    display: grid;
    gap: 1rem;
  }

  .signup-card {
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    padding: clamp(1rem, 2.5vw, 1.5rem);
    overflow-wrap: anywhere;
  }

  .signup-header {
    margin-bottom: 0.875rem;
  }

  .signup-header h3 {
    margin: 0;
    font-size: clamp(1.15rem, 2vw, 1.45rem);
    letter-spacing: -0.015em;
  }

  .signup-header p {
    margin: 0.25rem 0 0;
    color: var(--text-secondary);
    line-height: 1.45;
  }

  .signup-header .event-name,
  .history-about .event-name {
    color: var(--text-primary);
    font-weight: 600;
  }

  .shift-schedule {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.25rem 1rem;
    margin-bottom: 0.875rem;
    padding: 0.625rem 0.875rem;
    border-radius: var(--radius-md);
    background: var(--bg-tertiary);
    color: var(--text-primary);
    font-size: 0.9375rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .shift-duration {
    color: var(--text-secondary);
    font-weight: 400;
  }

  .signup-details {
    display: grid;
    gap: 0.375rem;
    color: var(--text-muted);
  }

  .signup-details > p {
    margin: 0;
  }

  .shift-history {
    margin-top: 1.5rem;
  }

  .shift-history .signups-list {
    gap: 0;
    border-top: 1px solid var(--border-color);
  }

  .history-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.25rem 1rem;
    padding: 0.875rem 0;
    border-bottom: 1px solid var(--border-color);
    overflow-wrap: anywhere;
  }

  .history-schedule,
  .history-time {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
  }

  .history-time {
    column-gap: 0.5rem;
  }

  .history-row h3 {
    margin: 0;
    font-size: 1rem;
  }

  .description {
    color: var(--text-secondary);
    line-height: 1.5;
    margin: 1rem 0;
    font-size: 0.95rem;
  }

  .signup-actions {
    display: flex;
    gap: 0.75rem;
    margin-top: 1rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border-color);
    flex-wrap: wrap;
  }

  .signup-actions .btn-danger {
    background: transparent;
    border-color: transparent;
    color: var(--danger-text);
  }

  @media (hover: hover) and (pointer: fine) {
    .signup-actions .btn-danger:hover:not(:disabled) {
      background: var(--danger-surface);
      color: var(--danger-text);
    }
  }

  .handoff-pending {
    margin-top: 1rem;
    padding: 0.75rem 1rem;
    border-radius: 8px;
    background: var(--info-surface);
    color: var(--info-text);
    border: 1px solid var(--info-border);
  }

  .link-button {
    margin-left: 0.5rem;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    min-height: 24px;
  }

  .handoff-form label {
    display: block;
    margin: 1rem 0 0.35rem;
    font-weight: 600;
  }

  .handoff-form input {
    width: 100%;
    padding: 0.7rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    background: var(--bg-primary);
    color: var(--text-primary);
  }

  .handoff-error {
    margin-top: 0.5rem;
    color: var(--danger-text);
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-height: 44px;
    padding: 0.75rem 1.5rem;
    border: none;
    border-radius: 6px;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
    transition: background 0.2s, border-color 0.2s;
  }

  .btn:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .btn-sm {
    padding: 0.5rem 1rem;
    font-size: 0.9rem;
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-primary:hover {
      background: #0056b3;
    }
  }

  .btn-primary:active {
    background: #00458e;
  }

  .btn-secondary {
    background: var(--bg-primary);
    color: var(--text-secondary);
    border: 1px solid #6c757d;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-secondary:hover {
      background: var(--bg-secondary);
    }
  }

  .btn-secondary:active {
    background: var(--bg-page);
  }

  .btn-danger {
    background: var(--bg-primary);
    color: var(--danger-color);
    border: 1px solid #dc3545;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-danger:hover:not(:disabled) {
      background: #dc3545;
      color: white;
    }
  }

  .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* Modal Styles */
  .modal-content {
    background: var(--bg-primary);
    border-radius: 16px;
    max-width: 550px;
    width: calc(100% - 2rem);
    max-height: 90vh;
    overflow-y: auto;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }

  .modal-close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    background: var(--bg-secondary);
    border: none;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    font-size: 1.5rem;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-secondary);
    transition: background 0.2s, color 0.2s;
    z-index: 1;
  }

  @media (hover: hover) and (pointer: fine) {
    .modal-close:hover {
      background: var(--bg-tertiary);
      color: var(--text-primary);
    }
  }

  .modal-close:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .modal-header {
    padding: 2rem 2rem 1rem 2rem;
    border-bottom: 1px solid var(--border-color);
    padding-right: 4.75rem;
  }

  .modal-header h2 {
    margin: 0;
    color: var(--text-primary);
    font-size: 1.5rem;
  }

  .modal-body {
    padding: 2rem;
  }

  .warning-text {
    font-size: 1.1rem;
    color: var(--text-muted);
    margin: 0 0 1.5rem 0;
    line-height: 1.5;
  }

  .warning-text strong {
    color: var(--text-primary);
  }

  .role-info-box {
    background: var(--warning-surface);
    border: 1px solid #ffc107;
    border-radius: 8px;
    padding: 1.5rem;
    margin-bottom: 1.5rem;
  }

  .role-info-box .detail {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    margin-bottom: 0.75rem;
    color: var(--text-muted);
  }

  .role-info-box .detail:last-child {
    margin-bottom: 0;
  }

  .info-text {
    font-size: 0.95rem;
    color: var(--text-secondary);
    margin: 0;
    padding: 1rem;
    background: var(--info-surface);
    border-radius: 6px;
    border-left: 4px solid var(--primary-color);
  }

  .modal-actions {
    padding: 1.5rem 2rem 2rem 2rem;
    border-top: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .btn-contact {
    background: #17a2b8;
    color: white;
    padding: 1rem;
    font-size: 1rem;
    font-weight: 600;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-contact:hover {
      background: #138496;
    }
  }

  .btn-contact:active {
    background: #117a8b;
  }

  .btn-danger {
    background: #dc3545;
    color: white;
    padding: 1rem;
    font-size: 1rem;
    font-weight: 600;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-danger:hover:not(:disabled) {
      background: #c82333;
    }
  }

  .btn-danger:active:not(:disabled) {
    background: #a71d2a;
  }

  .btn-danger:disabled {
    background: #6c757d;
    cursor: not-allowed;
  }

  .btn-danger-outline {
    background: var(--bg-primary);
    color: var(--danger-color);
    border: 2px solid #dc3545;
    padding: 1rem;
    font-size: 1rem;
    font-weight: 600;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-danger-outline:hover {
      background: #dc3545;
      color: white;
    }
  }

  .btn-danger-outline:active {
    background: #a71d2a;
    border-color: #a71d2a;
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-danger-outline:hover:active {
      background: #a71d2a;
      border-color: #a71d2a;
      color: white;
    }
  }

  /* Contact Leader Modal Specific Styles */
  .contact-leader-modal {
    max-width: 650px;
  }

  .info-text-primary {
    font-size: 1rem;
    color: var(--text-muted);
    margin: 0 0 1rem 0;
    line-height: 1.6;
  }

  .suggestions-list {
    background: var(--bg-secondary);
    border-left: 4px solid #17a2b8;
    border-radius: 6px;
    padding: 1.5rem 1.5rem 1.5rem 2.5rem;
    margin: 0 0 1.5rem 0;
  }

  .suggestions-list li {
    color: var(--text-muted);
    margin-bottom: 0.75rem;
    line-height: 1.5;
  }

  .suggestions-list li:last-child {
    margin-bottom: 0;
  }

  .role-context {
    background: var(--warning-surface);
    border: 1px solid #ffc107;
    border-radius: 8px;
    padding: 1.25rem;
    margin-bottom: 1.5rem;
  }

  .role-context h3 {
    margin: 0 0 0.5rem 0;
    font-size: 0.9rem;
    color: var(--warning-text);
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .role-context p {
    margin: 0.25rem 0;
    color: var(--text-muted);
  }

  .role-context strong {
    color: var(--text-primary);
    font-size: 1.1rem;
  }

  .leader-contact-section {
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 0;
    overflow: hidden;
  }

  .no-leader-notice {
    background: var(--info-surface);
    border: 1px solid var(--info-border);
    border-radius: 8px;
    padding: 1.5rem;
    text-align: center;
  }

  .no-leader-notice p {
    margin: 0.5rem 0;
    color: var(--text-muted);
  }

  .no-leader-notice a {
    color: var(--primary-color);
    text-decoration: none;
    font-weight: 600;
  }

  @media (hover: hover) and (pointer: fine) {
    .no-leader-notice a:hover {
      text-decoration: underline;
    }
  }

  @media (max-width: 768px) {
    .modal-content {
      max-height: 95vh;
      margin: 0.5rem;
    }

    .modal-header {
      padding: 1.5rem 1.5rem 1rem 1.5rem;
      padding-right: 4.75rem;
    }

    .modal-header h2 {
      font-size: 1.25rem;
    }

    .modal-body {
      padding: 1.5rem;
    }

    .modal-actions {
      padding: 1rem 1.5rem 1.5rem 1.5rem;
    }
  }

  .shift-about {
    margin: 0 0 0.875rem;
  }

  .shift-about h4 {
    margin: 0 0 0.25rem;
    font-size: 0.9375rem;
  }

  .shift-about p,
  .history-about p {
    margin: 0 0 0.375rem;
    max-width: 65ch;
    color: var(--text-muted);
    line-height: 1.5;
  }

  .shift-about a,
  .history-about a {
    color: var(--primary-color);
    font-weight: 600;
  }

  .history-about {
    flex: 1 1 18rem;
    min-width: 0;
  }

  .signup-details strong {
    color: var(--text-secondary);
    font-weight: 600;
  }
</style>

