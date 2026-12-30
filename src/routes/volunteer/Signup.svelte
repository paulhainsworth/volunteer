<script>
  import ShiftQuestions from '../../lib/components/ShiftQuestions.svelte';
  import TimeQuestion from '../../lib/components/TimeQuestion.svelte';
  import EmergencyContactNotice from '../../lib/components/EmergencyContactNotice.svelte';
  import SignupAffiliations from '../../lib/components/SignupAffiliations.svelte';
  import SignupRecovery from '../../lib/components/SignupRecovery.svelte';
  import SignupSteps from '../../lib/components/SignupSteps.svelte';
  import ShiftVolunteerNames from '../../lib/components/ShiftVolunteerNames.svelte';
  import { fetchPublicShiftNames } from '../../lib/shiftNameSharing';
  import { fetchPublicShiftLeaders, fetchStaffShiftRoster, isShiftStaff } from '../../lib/shiftRoster';
  import { tick } from 'svelte';
  import { get } from 'svelte/store';
  import { siteEvent } from '../../lib/siteEvent';
  import { roles } from '../../lib/stores/roles';
  import { signups } from '../../lib/stores/signups';
  import { waiver as waiverStore } from '../../lib/stores/waiver';
  import ReturningVolunteerLink from '../../lib/components/ReturningVolunteerLink.svelte';
  import OpenShiftList from '../../lib/components/OpenShiftList.svelte';
  import SignupNextSteps from '../../lib/components/SignupNextSteps.svelte';
  import { deriveRaceDatesByYear, raceEventDay } from '../../lib/raceDays';
  import { loadMeetingPoints, meetingPointFor, meetingPointLabel, meetingPoints } from '../../lib/meetingPoints';
  import MeetingPointText from '../../lib/components/MeetingPointText.svelte';
  import { descriptionParagraphs } from '../../lib/descriptionText';
  import { reimbursesVehicleGas, vehicleGasNote } from '../../lib/vehicleGas';
  import { auth } from '../../lib/stores/auth';
  import { push } from 'svelte-spa-router';
  import { publicTitle, flexibleRemote, remoteTimeEstimate, firstTimeJob, conflictingArrival, shiftHours, extraCommitment, estimateConflict, openTimeQuestion } from '../../lib/shiftReadiness';
  import { formatEstimateDuration, formatTimeRange, calculateDuration, formatRoleScheduleDate, getRoleScheduleSortTime, hasShiftEnded } from '../../lib/utils/timeDisplay';
  import { createVolunteerAccount, sendGuestWelcomeEmail, sendVolunteerNotification } from '../../lib/volunteerSignup';
  import { affiliations } from '../../lib/stores/affiliations';
  import { notify } from '../../lib/stores/notifications';
  import { supabasePublic } from '../../lib/supabasePublic';
  import { supabase } from '../../lib/supabaseClient';
  import { jobGuide } from '../../lib/jobGuides';
  import BhrrRegistrationPlace from '../../lib/components/BhrrRegistrationPlace.svelte';
  import CourseMarshalPlace from '../../lib/components/CourseMarshalPlace.svelte';

  // Race-day meeting points belong to Berkeley Omnium. Another event's site leaves them out.
  if (get(siteEvent).isOmnium) loadMeetingPoints();

  export let params = {};

  let loading = true;
  let error = '';
  /** Why the last try to confirm failed, shown beside the button. */
  let submitError = '';
  let submitErrorEl;
  let role = null;
  let publicNames = [];
  let leaderName = '';
  let staffNames = [];
  let staffKey = '';
  let phone = '';
  let waiverText = '';
  let waiverVersion = null;
  let waiverAgreed = false;
  let signatureName = '';
  let minorAssent = '';
  let submitting = false;
  let confirmedSignupId = null;
  let needsWaiver = false;
  let isAuthenticated = false;
  let hasLoadedUserData = false;
  let loadingUserData = false;
  let alreadySignedUp = false;
  let existingSignupId = null;
  let otherShifts = [];
  let otherShiftsLoaded = false;
  // Every shift in the list, used to work out race dates for a season without published ones.
  let allShifts = [];
  // Shifts the signed-in volunteer already holds stay out of the open shift list.
  let heldRoleIds = new Set();
  let shiftLoad = 0;
  const OTHER_SHIFT_LIMIT = 8;

  // Guest signup (same flow as Volunteer Hub “Sign Up” → PII modal)
  let guestForm = {
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    team_club_affiliation_id: ''
  };
  let guestSubmitting = false;
  let guestError = '';
  let guestInvalidField = '';
  let awaitingVerification = false;
  import { firstGuestIssue, focusIssue } from '../../lib/utils/guestSignup';

  // Emergency contact for a signed-in volunteer whose profile has none yet.
  let emergencyName = '';
  let emergencyPhone = '';
  let emergencyRelationship = '';
  // A profile that hasn't loaded is not treated as missing a contact, so a saved one is never overwritten.
  // Matches the server rule: a self-signup needs both a contact name and phone.
  $: needsEmergencyContact = isAuthenticated && !!$auth.profile &&
    !($auth.profile.emergency_contact_name?.trim() && $auth.profile.emergency_contact_phone?.trim());

  // Consent for the signed-in confirmation step
  let isMinor = false;
  let parentGuardianName = '';
  let parentGuardianEmail = '';
  let parentGuardianPhone = '';
  let parentSignatureName = '';
  $: showWaiverForDemo = typeof window !== 'undefined' && new URLSearchParams(window.location.hash.split('?')[1] || '').get('demoWaiver') === '1';

  // Extract UUID from params.id; share dialogs sometimes append text like " Sign up to volunteer: Role Name"
  // to the URL when copying, which breaks role lookup
  const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  $: roleId = (() => {
    const raw = params.id || '';
    const match = raw.match(UUID_RE);
    return match ? match[0] : raw;
  })();

  function clearShiftConsent() {
    waiverAgreed = false;
    isMinor = false;
    parentGuardianName = '';
    parentGuardianEmail = '';
    parentGuardianPhone = '';
    parentSignatureName = '';
    minorAssent = '';
    signatureName = '';
    waiverText = '';
    waiverVersion = null;
    needsWaiver = false;
  }

  async function loadAuthenticatedData() {
    const token = shiftLoad;
    loadingUserData = true;

    try {
      const status = await waiverStore.checkWaiverStatus(roleId);
      if (token !== shiftLoad) return;
      needsWaiver = status.needsToSign;

      if (needsWaiver) {
        const currentWaiver = await waiverStore.fetchCurrentWaiver(role?.event_id);
        if (token !== shiftLoad) return;
        waiverText = currentWaiver.waiver_text;
        waiverVersion = currentWaiver.version;
      } else {
        waiverText = '';
        waiverVersion = null;
      }

      phone = $auth.profile?.phone || '';
      if ($auth.profile?.first_name && $auth.profile?.last_name) {
        signatureName = `${$auth.profile.first_name} ${$auth.profile.last_name}`;
      }

      hasLoadedUserData = true;
    } catch (err) {
      if (token !== shiftLoad) return;
      error = err.message || 'Unable to prepare signup form.';
      hasLoadedUserData = false;
    } finally {
      if (token === shiftLoad) loadingUserData = false;
    }
  }

  // The signup route reuses this component when the shift id changes, so reload on roleId.
  async function loadShiftPage(id) {
    const token = ++shiftLoad;
    loading = true;
    error = '';
    submitError = '';
    confirmedSignupId = null;
    publicNames = [];
    leaderName = '';
    staffNames = [];
    staffKey = '';
    awaitingVerification = false;
    alreadySignedUp = false;
    existingSignupId = null;
    submitting = false;
    hasLoadedUserData = false;
    clearShiftConsent();

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      role = null;
      error = "That link isn't a shift.";
      loading = false;
      return;
    }

    try {
      const next = await roles.fetchRole(id);
      if (token !== shiftLoad) return;
      role = next;
      void fetchPublicShiftNames([next]).then((names) => {
        if (token === shiftLoad) publicNames = names.get(id) ?? [];
      }).catch(() => {});
      void fetchPublicShiftLeaders([next]).then((names) => {
        if (token === shiftLoad) leaderName = names.get(id)?.[0] || '';
      }).catch(() => {});

      if (!$auth.user) {
        affiliations.fetchAffiliations().catch(() => {});
      }

      if ($auth.user) {
        await loadAuthenticatedData();
        if (token !== shiftLoad) return;
        const mySignups = (await signups.fetchMySignups($auth.user.id)) ?? [];
        heldRoleIds = new Set(mySignups.map((s) => s.role_id));
        existingSignupId = mySignups.find((s) => s.role_id === id || s.role?.id === id)?.id ?? null;
        alreadySignedUp = !!existingSignupId;
      }
      loadOtherShifts(next, token);
    } catch (err) {
      if (token !== shiftLoad) return;
      role = null;
      const missing = err?.code === 'PGRST116' || /invalid input syntax for type uuid/i.test(err?.message || '');
      error = missing ? "That link isn't a shift." : 'Could not load this shift.';
    } finally {
      if (token !== shiftLoad) return;
      loading = false;
      if (typeof window !== 'undefined') window.scrollTo(0, 0);
      // If URL had extra text appended (e.g. from share dialog), clean it so future shares work
      if (role && params.id !== id) {
        const cleanHash = `#/signup/${id}`;
        if (window.location.hash !== cleanHash) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search + cleanHash);
        }
      }
    }
  }

  $: if (roleId) loadShiftPage(roleId);

  async function loadStaffNames(shift, userId) {
    try {
      const names = await fetchStaffShiftRoster([shift]);
      if (userId === $auth.user?.id && shift.id === role?.id) staffNames = names.get(shift.id) ?? [];
    } catch {
      if (userId === $auth.user?.id && shift.id === role?.id) staffNames = [];
    }
  }

  // Auth can finish after the shift, so ask once the viewer is allowed to see the roster.
  $: {
    const userId = $auth.user?.id;
    const key = role && isShiftStaff($auth.profile) ? `${userId}:${role.id}:${role.positions_filled}` : '';
    if (key && key !== staffKey) {
      staffKey = key;
      void loadStaffNames(role, userId);
    } else if (!key && staffKey) {
      staffKey = '';
      staffNames = [];
    }
  }

  $: shownNames = staffNames.length ? staffNames : publicNames;

  $: isAuthenticated = !!$auth.user;

  // A shift load already fetches this. Skip the overlap so a slow response cannot replace the waiver on screen.
  $: if (isAuthenticated && role && !hasLoadedUserData && !loadingUserData && !loading && $auth.user) {
    (async () => {
      await loadAuthenticatedData();
      const mySignups = (await signups.fetchMySignups($auth.user.id)) ?? [];
      heldRoleIds = new Set(mySignups.map((s) => s.role_id));
      existingSignupId = mySignups.find((s) => s.role_id === roleId || s.role?.id === roleId)?.id ?? null;
      alreadySignedUp = !!existingSignupId;
    })();
  }

  $: if (!isAuthenticated) {
    hasLoadedUserData = false;
    needsWaiver = false;
    waiverText = '';
    waiverAgreed = false;
    signatureName = '';
    phone = '';
    minorAssent = '';
  }

  function spotsOpen(shift) {
    return Math.max(0, (Number(shift.positions_total) || 0) - (Number(shift.positions_filled) || 0));
  }

  function compareOtherShifts(current) {
    const currentDay = current.event_date?.slice(0, 10);
    const remote = current.location?.trim().toLowerCase() === 'remote';
    function priority(shift) {
      const isRemote = shift.location?.trim().toLowerCase() === 'remote';
      const scheduled = shift.event_date && shift.start_time && shift.end_time && !conflictingArrival(shift);
      return (scheduled ? 8 : 0) + (remote === isRemote ? 4 : 0)
        + (firstTimeJob(shift) ? 2 : 0) + (remote && flexibleRemote(shift) ? 1 : 0);
    }
    return (a, b) => {
      const difference = priority(b) - priority(a);
      if (difference) return difference;
      const aSame = currentDay && String(a.event_date || '').slice(0, 10) === currentDay ? 0 : 1;
      const bSame = currentDay && String(b.event_date || '').slice(0, 10) === currentDay ? 0 : 1;
      if (aSame !== bSame) return aSame - bSame;
      const timeCompare = getRoleScheduleSortTime(a) - getRoleScheduleSortTime(b);
      if (timeCompare !== 0) return timeCompare;
      const startCompare = (a.start_time || '').localeCompare(b.start_time || '');
      if (startCompare !== 0) return startCompare;
      return (a.name || '').localeCompare(b.name || '');
    };
  }

  function groupOtherShifts(shifts) {
    const groups = [];
    for (const shift of shifts) {
      const key = shift.event_date
        ? String(shift.event_date).slice(0, 10)
        : (shift.completion_month ? `month:${shift.completion_month}` : 'flexible');
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.shifts.push(shift);
      else groups.push({ key, label: formatRoleScheduleDate(shift, 'long'), shifts: [shift] });
    }
    return groups;
  }

  async function loadOtherShifts(current, token) {
    otherShiftsLoaded = false;
    try {
      const { data, error: listError } = await supabasePublic
        .from('volunteer_roles')
        .select('id, event_id, name, public_title, requirements, location, description, estimate_duration_hours, first_time_friendly, leader_id, event_date, completion_month, start_time, end_time, positions_total, domain:volunteer_leader_domains!domain_id(name, leader_id)')
        .eq('event_id', get(siteEvent).id)
        .order('event_date', { ascending: true, nullsFirst: false })
        .order('start_time', { ascending: true, nullsFirst: false });
      if (token !== shiftLoad) return;
      if (listError || !Array.isArray(data)) {
        otherShifts = [];
        return;
      }
      allShifts = data;
      const others = data.filter((shift) => shift.id !== current.id);
      const counts = {};
      if (others.length > 0) {
        const { data: countRows } = await supabasePublic.rpc('get_confirmed_signup_counts', {
          role_ids: others.map((shift) => shift.id)
        });
        if (token !== shiftLoad) return;
        for (const row of countRows || []) counts[row.role_id] = Number(row.cnt) || 0;
      }
      otherShifts = others
        .map((shift) => ({ ...shift, positions_filled: counts[shift.id] ?? 0 }))
        .filter((shift) => spotsOpen(shift) > 0 && !hasShiftEnded(shift))
        .toSorted(compareOtherShifts(current));
    } catch {
      if (token !== shiftLoad) return;
      otherShifts = [];
    } finally {
      if (token === shiftLoad) otherShiftsLoaded = true;
    }
  }

  function goToSignup() {
    const first = document.getElementById('guest-first');
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: 'center' });
  }

  function scrollToOtherShifts() {
    document.getElementById('other-shifts-title')?.focus({ preventScroll: true });
    document.getElementById('other-shifts')?.scrollIntoView({ block: 'start' });
  }

  $: otherShiftGroups = groupOtherShifts(otherShifts.filter((shift) => !heldRoleIds.has(shift.id)).slice(0, OTHER_SHIFT_LIMIT));
  $: eventDay = role && $siteEvent.isOmnium ? raceEventDay(role, deriveRaceDatesByYear(allShifts)) : 'other';
  $: meetAt = role && $siteEvent.isOmnium ? meetingPointFor(role, $meetingPoints, deriveRaceDatesByYear(allShifts)) : null;
  // When the shift is at the registration spot, "Check in" only needs to say registration.
  $: checkIn = meetingPointLabel(meetAt, role?.location);
  $: isOver = !!role && hasShiftEnded(role);
  $: openSpots = Math.max((role?.positions_total || 0) - (role?.positions_filled || 0), 0);

  async function submitGuestSignup() {
    const issue = firstGuestIssue(guestForm);
    if (issue) {
      guestInvalidField = 'guest-' + issue[0];
      guestError = issue[1];
      await tick();
      focusIssue(guestInvalidField);
      return;
    }
    if (!role) {
      guestInvalidField = '';
      guestError = 'Could not load this shift.';
      return;
    }
    guestSubmitting = true;
    guestInvalidField = '';
    guestError = '';
    const f = guestForm;

    try {
      const result = await createVolunteerAccount(
        {
          first_name: f.first_name.trim(),
          last_name: f.last_name.trim(),
          email: f.email.trim(),
          phone: f.phone?.trim() || null,
          emergency_contact_name: f.emergency_contact_name?.trim() || null,
          emergency_contact_phone: f.emergency_contact_phone?.trim() || null,
          team_club_affiliation_id: f.team_club_affiliation_id.trim()
        },
        roleId
      );

      if (result.pendingVerification) {
        awaitingVerification = true;
        return;
      }
    } catch (err) {
      guestError = err.message || 'Signup failed. Please try again.';
    } finally {
      guestSubmitting = false;
    }
  }

  async function handleSubmit() {
    submitError = '';
    await submitSignup();
    if (submitError) {
      await tick();
      submitErrorEl?.scrollIntoView({ block: 'nearest' });
    }
  }

  async function submitSignup() {
    const { user, profile } = $auth;

    if (!isAuthenticated || !user) {
      submitError = 'Please sign in to sign up for this shift.';
      return;
    }

    if (!profile) {
      submitError = "Your profile didn't load. Refresh the page and try again.";
      return;
    }

    if (needsEmergencyContact && (!emergencyName.trim() || !emergencyPhone.trim())) {
      submitError = 'Enter an emergency contact name and phone';
      return;
    }

    if ((needsWaiver || showWaiverForDemo) && !waiverAgreed) {
      submitError = 'You must agree to the waiver to continue';
      return;
    }

    if ((needsWaiver || showWaiverForDemo) && !isMinor && !signatureName.trim()) {
      submitError = 'Please enter your full name as your digital signature';
      return;
    }

    if ((needsWaiver || showWaiverForDemo) && isMinor) {
      if (!parentGuardianName.trim()) {
        submitError = 'Parent/guardian full name is required for volunteers under 18';
        return;
      }
      if (!parentGuardianEmail.trim()) {
        submitError = 'Parent/guardian email is required for volunteers under 18';
        return;
      }
      if (!parentSignatureName.trim()) {
        submitError = 'Parent/guardian must sign (enter their full name) for volunteers under 18';
        return;
      }
    }

    if (showWaiverForDemo) {
      notify('Prototype: waiver/signup form shown for demo only. Backend not called. Remove ?demoWaiver=1 from the URL to use the real flow.');
      return;
    }

    submitting = true;
    const submittedRoleId = roleId;
    const submittedShift = shiftLoad;

    try {
      if (needsEmergencyContact) {
        const { error: contactError } = await supabase
          .from('profiles')
          .update({
            emergency_contact_name: emergencyName.trim(),
            emergency_contact_phone: emergencyPhone.trim(),
            emergency_contact_relationship: emergencyRelationship || null
          })
          .eq('id', user.id)
          .select('id')
          .single();
        // .single() fails when no row was updated, so a seat is never confirmed without a saved contact.
        if (contactError) throw new Error('Your emergency contact could not be saved. Try again.');
        await auth.hydrateFromSession();
      }

      const consent = needsWaiver ? {
        version: waiverVersion,
        signature_name: isMinor ? minorAssent.trim() || null : signatureName,
        is_minor: isMinor,
        parent_guardian_name: isMinor ? parentGuardianName : null,
        parent_guardian_email: isMinor ? parentGuardianEmail : null,
        parent_guardian_phone: isMinor ? parentGuardianPhone : null,
        parent_signature_name: isMinor ? parentSignatureName : null
      } : null;
      const { signup, created } = await signups.confirmSignup(submittedRoleId, phone, consent);
      if (created) {
        sendGuestWelcomeEmail(user.id, submittedRoleId, user.email, profile?.first_name)
          .catch((err) => console.error('Welcome email failed:', err));
        sendVolunteerNotification('confirmation', submittedRoleId).catch((err) => console.error('Confirmation email failed:', err));
        if (isMinor && parentGuardianEmail.trim()) {
          sendVolunteerNotification('guardian_signup', submittedRoleId).catch((err) => console.error('Parent/guardian confirmation email failed:', err));
        }
      }

      if (submittedShift === shiftLoad) {
        confirmedSignupId = signup.id;
        window.scrollTo(0, 0);
      }
    } catch (err) {
      if (submittedShift !== shiftLoad) return;
      submitError = err.message;
      submitting = false;
    }
  }
</script>

<div class="signup-page">
  {#if loading}
    <div class="loading">Loading...</div>
  {:else if error && !role}
    <div class="error-card">
      <h2>Error</h2>
      <p>{error}</p>
      <a href="#/volunteer" class="btn btn-primary">Back to shifts</a>
    </div>
  {:else if awaitingVerification}
    <div class="success-card" role="status">
      <h2>Check your email to finish signing up</h2>
      <SignupSteps current={2} />
      <p>{publicTitle(role)} · {formatRoleScheduleDate(role, 'long')} {$siteEvent.isOmnium ? shiftHours(role) : formatTimeRange(role)}</p>
      <p>Follow the link to return to this shift and complete the waiver. If you are under 18, ask your parent or guardian to sign then. A spot has not been reserved.</p>
      <SignupRecovery email={guestForm.email} roleId={role.id} edit={() => { awaitingVerification = false; guestError = ''; }} />
    </div>
  {:else if confirmedSignupId}
    <div class="success-card" role="status">
      <div class="success-icon">✓</div>
      <h2>You're all set!</h2>
      <p>You're signed up for {publicTitle(role)}. We'll email you a reminder before your shift.</p>
    </div>
    <SignupNextSteps {role} {eventDay} signupId={confirmedSignupId} />
    <OpenShiftList groups={otherShiftGroups} loaded={otherShiftsLoaded} title="Shifts that still need people" />
  {:else if role}
    {@const extra = $siteEvent.isOmnium && extraCommitment(role)}
    {@const timeQuestion = $siteEvent.isOmnium ? openTimeQuestion(role) : null}
    {@const estimated = role.estimate_duration_hours > 0 && !($siteEvent.isOmnium && estimateConflict(role))}
    {@const duration = extra ? null : estimated ? role.estimate_duration_hours : calculateDuration(role.start_time, role.end_time)}
    {@const isFull = role.positions_filled >= role.positions_total}
    {@const timeDisplay = flexibleRemote(role) ? 'Flexible' : ($siteEvent.isOmnium ? shiftHours(role) : formatTimeRange(role)) + (duration != null ? ` (${estimated ? 'Est. ' : ''}${formatEstimateDuration(duration)})` : '')}
    {@const guide = jobGuide(role)}

    <div class="signup-container">
      <h1>Sign Up to Volunteer</h1>

      {#if error}
        <div class="alert alert-error" role="alert">
          {error}
        </div>
      {/if}

      {#if isOver}
        <div class="alert alert-warning">
          This shift is over{alreadySignedUp ? '. Thank you for volunteering!' : ', so signup is closed. Pick another open shift below.'}
        </div>
      {:else if isFull && !alreadySignedUp}
        <div class="alert alert-warning">
          This shift is full. Pick another open shift below, or try this one if a spot opens.
        </div>
      {/if}

      <div class="role-summary">
        <div class="role-title-row">
          <h2>{publicTitle(role)}</h2>
          {#if !isOver && !isFull && !isAuthenticated}
            <button type="button" class="see-other-shifts" on:click={goToSignup}>Go to signup form</button>
          {/if}
          <button type="button" class="see-other-shifts" on:click={scrollToOtherShifts}>See other shifts</button>
        </div>

        {#if extra}<p><strong>{extra}</strong></p>{/if}
        <dl class="summary-details">
          <div class="detail"><dt>Date</dt><dd>{formatRoleScheduleDate(role, 'long')}</dd></div>
          <div class="detail"><dt>Time</dt><dd>{timeDisplay}</dd></div>
          {#if timeQuestion || flexibleRemote(role)}
            <div class="detail">
              <dt>Time needed</dt>
              <dd>{timeQuestion?.label ?? remoteTimeEstimate(role)}<TimeQuestion question={timeQuestion} /></dd>
            </div>
          {/if}
          {#if role.location}
            <div class="detail"><dt>Where</dt><dd>{role.location}</dd></div>
          {/if}
          {#if meetAt}
            <div class="detail"><dt>Check in</dt><dd><MeetingPointText point={meetAt} label={checkIn} /></dd></div>
          {/if}
          {#if reimbursesVehicleGas(role)}
            <div class="detail"><dt>Gas</dt><dd>{vehicleGasNote}</dd></div>
          {/if}
          <div class="detail">
            <dt>Spots</dt>
            <dd>{isOver ? 'Signup closed' : `${openSpots} of ${role.positions_total} open`}</dd>
          </div>
          <div class="detail"><dt>Leader</dt><dd>{leaderName || 'Not assigned'}</dd></div>
        </dl>

        {#if $siteEvent.isOmnium}
          <CourseMarshalPlace {role} />
          <BhrrRegistrationPlace {role} />
        {/if}

        <ShiftVolunteerNames names={shownNames} confirmedCount={role.positions_filled} showEmpty />

        {#if $siteEvent.isOmnium}<ShiftQuestions {role} {leaderName} />{/if}
        {#if role.requirements}<p>Requirements · {role.requirements}</p>{/if}
        {#if role.description}
          <section class="description" aria-labelledby="shift-about-title">
            <h3 id="shift-about-title">About this shift</h3>
            <details open={!role.requirements || role.description.length < 400 || !!extra}>
              <summary>Full shift description</summary>
              {#each descriptionParagraphs(role.description) as paragraph}
                <p>{#each paragraph as piece}{#if piece.href}<a href={piece.href} target="_blank" rel="noopener">{piece.label}<span class="visually-hidden"> (opens in a new tab)</span></a>{:else}{piece.text}{/if}{/each}</p>
              {/each}
            </details>
          </section>
        {/if}

        {#if $siteEvent.isOmnium && guide.page}
          <p class="role-page-link"><a href="#/roles/{guide.page}">Duties, time commitment, and required checks</a></p>
        {/if}
      </div>

      {#if isOver}
        <!-- The notice above says why there is no form. -->
      {:else if !isAuthenticated}
        <div class="guest-signup">
          <h3 class="guest-signup-title">Sign up<span class="shift-repeat"> for {publicTitle(role)}</span></h3>
          <SignupSteps remote={flexibleRemote(role)} />
          <p>No password needed.</p>
          <ReturningVolunteerLink {roleId} hasEdits={Object.values(guestForm).some(Boolean)} submitting={guestSubmitting} />

          {#if guestError && !guestInvalidField}
            <div class="alert alert-error" role="alert">{guestError}</div>
          {/if}

          <div class="form-row">
            <div class="form-group">
              <label for="guest-first">First Name *</label>
              <input id="guest-first" type="text" bind:value={guestForm.first_name} placeholder="First name" disabled={guestSubmitting} required aria-invalid={guestInvalidField === 'guest-first'} aria-describedby={guestInvalidField === 'guest-first' ? 'guest-first-error' : null} />
              {#if guestInvalidField === 'guest-first'}
                <p id="guest-first-error" class="field-error" role="alert">{guestError}</p>
              {/if}
            </div>
            <div class="form-group">
              <label for="guest-last">Last Name *</label>
              <input id="guest-last" type="text" bind:value={guestForm.last_name} placeholder="Last name" disabled={guestSubmitting} required aria-invalid={guestInvalidField === 'guest-last'} aria-describedby={guestInvalidField === 'guest-last' ? 'guest-last-error' : null} />
              {#if guestInvalidField === 'guest-last'}
                <p id="guest-last-error" class="field-error" role="alert">{guestError}</p>
              {/if}
            </div>
          </div>
          <div class="form-group">
            <label for="guest-email">Email Address *</label>
            <input id="guest-email" type="email" bind:value={guestForm.email} placeholder="you@example.com" disabled={guestSubmitting} required aria-invalid={guestInvalidField === 'guest-email'} aria-describedby={guestInvalidField === 'guest-email' ? 'guest-email-error' : null} />
            {#if guestInvalidField === 'guest-email'}
              <p id="guest-email-error" class="field-error" role="alert">{guestError}</p>
            {/if}
          </div>
          <div class="form-group">
            <label for="guest-phone">Phone Number (optional)</label>
            <input id="guest-phone" type="tel" bind:value={guestForm.phone} placeholder="(555) 123-4567" disabled={guestSubmitting} />
          </div>
          <EmergencyContactNotice />
          <div class="form-row">
            <div class="form-group">
              <label for="guest-emergency-name">Emergency Contact Name *</label>
              <input id="guest-emergency-name" type="text" bind:value={guestForm.emergency_contact_name} placeholder="Full name" disabled={guestSubmitting} required aria-invalid={guestInvalidField === 'guest-emergency-name'} aria-describedby={guestInvalidField === 'guest-emergency-name' ? 'guest-emergency-name-error' : null} />
              {#if guestInvalidField === 'guest-emergency-name'}
                <p id="guest-emergency-name-error" class="field-error" role="alert">{guestError}</p>
              {/if}
            </div>
            <div class="form-group">
              <label for="guest-emergency-phone">Emergency Contact Phone *</label>
              <input id="guest-emergency-phone" type="tel" bind:value={guestForm.emergency_contact_phone} placeholder="(555) 123-4567" disabled={guestSubmitting} required aria-invalid={guestInvalidField === 'guest-emergency-phone'} aria-describedby={guestInvalidField === 'guest-emergency-phone' ? 'guest-emergency-phone-error' : null} />
              {#if guestInvalidField === 'guest-emergency-phone'}
                <p id="guest-emergency-phone-error" class="field-error" role="alert">{guestError}</p>
              {/if}
            </div>
          </div>
          <div class="form-group">
            <label for="guest-affiliation">Team / Club Affiliation *</label>
            {#if $affiliations.some(option => option.name === 'N/A')}
              <small>No club membership needed. Choose “I’m volunteering independently” if you don’t belong to a team.</small>
            {/if}
            <select id="guest-affiliation" bind:value={guestForm.team_club_affiliation_id} disabled={guestSubmitting} required aria-invalid={guestInvalidField === 'guest-affiliation'} aria-describedby={guestInvalidField === 'guest-affiliation' ? 'guest-affiliation-error' : null}>
              <SignupAffiliations />
            </select>
            {#if guestInvalidField === 'guest-affiliation'}
              <p id="guest-affiliation-error" class="field-error" role="alert">{guestError}</p>
            {/if}
          </div>

          <div class="guest-form-actions">
            <button
              type="button"
              class="btn btn-primary btn-guest-submit"
              on:click={submitGuestSignup}
              disabled={guestSubmitting}
            >
              {guestSubmitting ? 'Sending the link…' : 'Email me the link'}
            </button>
          </div>
        </div>
      {:else if alreadySignedUp}
        <div class="success-card">
          <div class="success-icon">✓</div>
          <h2>You're signed up!</h2>
          <p>You're already signed up for this shift. We'll send you a reminder before the event.</p>
        </div>
        <SignupNextSteps {role} {eventDay} signupId={existingSignupId} />
      {:else if loadingUserData && !hasLoadedUserData}
        <div class="loading secondary">Preparing your signup form...</div>
      {:else}
        <form on:submit|preventDefault={handleSubmit}>
          <div class="form-section">
            <h3>Your Information</h3>
            
            <div class="form-group">
              <label for="email">Email (from your account)</label>
              <input
                type="email"
                id="email"
                value={$auth.profile?.email}
                disabled
              />
            </div>

            <div class="form-group">
              <label for="phone">Phone Number (optional)</label>
              <input
                type="tel"
                id="phone"
                bind:value={phone}
                placeholder="(555) 123-4567"
                disabled={submitting}
              />
              <small>Optional - we may use this to contact you on event day</small>
            </div>
          </div>

          {#if needsEmergencyContact}
            <div class="form-section">
              <h3>Emergency Contact</h3>
              <p class="form-hint">Organizers use this only if something happens to you on race day.</p>
              <div class="form-row">
                <div class="form-group">
                  <label for="signup-emergency-name">Emergency Contact Name *</label>
                  <input type="text" id="signup-emergency-name" bind:value={emergencyName} autocomplete="off"
                    placeholder="Full name" required disabled={submitting} />
                </div>
                <div class="form-group">
                  <label for="signup-emergency-phone">Emergency Contact Phone *</label>
                  <input type="tel" id="signup-emergency-phone" bind:value={emergencyPhone} autocomplete="off"
                    placeholder="(555) 987-6543" required disabled={submitting} />
                </div>
              </div>
              <div class="form-group">
                <label for="signup-emergency-relationship">Relationship (optional)</label>
                <select id="signup-emergency-relationship" bind:value={emergencyRelationship} disabled={submitting}>
                  <option value="">Select relationship...</option>
                  {#each ['Spouse', 'Partner', 'Parent', 'Child', 'Sibling', 'Friend', 'Coworker', 'Other'] as relationship}
                    <option value={relationship}>{relationship}</option>
                  {/each}
                </select>
              </div>
            </div>
          {/if}

          {#if needsWaiver || showWaiverForDemo}
            <div class="form-section waiver-section">
              <h3>Liability Waiver</h3>
              
              <div class="waiver-text">
                {#if waiverText}
                  {waiverText}
                {:else if showWaiverForDemo}
                  <em>Demo mode: the full USA Cycling waiver text would load here. Check "I will be under 18" to see the parent consent section.</em>
                {/if}
              </div>

              <div class="checkbox-group minor-toggle">
                <input
                  type="checkbox"
                  id="under-18"
                  bind:checked={isMinor}
                  disabled={submitting}
                />
                <label for="under-18">
                  {role?.event_date ? 'I will be under 18 on the day of the event' : 'I am under 18 today'}
                </label>
              </div>

              {#if isMinor}
                <div class="form-group">
                  <label for="signature">Your Full Name (optional volunteer assent)</label>
                  <input
                    type="text"
                    id="signature"
                    bind:value={minorAssent}
                    placeholder="Your Full Name"
                    disabled={submitting}
                  />
                  <small>You may also sign to acknowledge your participation; the parent/guardian signature below is legally required.</small>
                </div>
                <div class="parent-consent-section">
                  <h4>Parent / Legal Guardian Consent</h4>
                  <p class="parent-consent-intro">
                    For volunteers under 18, a parent or legal guardian must sign the waiver on your behalf. 
                    The USA Cycling waiver states that if you are younger than 18, your parent or legal guardian must execute the waiver below.
                  </p>
                  <div class="form-group">
                    <label for="parent-name">Parent/Guardian Full Name *</label>
                    <input
                      type="text"
                      id="parent-name"
                      bind:value={parentGuardianName}
                      placeholder="Full legal name"
                      required
                      disabled={submitting}
                    />
                  </div>
                  <div class="form-group">
                    <label for="parent-email">Parent/Guardian Email *</label>
                    <input
                      type="email"
                      id="parent-email"
                      bind:value={parentGuardianEmail}
                      placeholder="email@example.com"
                      required
                      disabled={submitting}
                    />
                  </div>
                  <div class="form-group">
                    <label for="parent-phone">Parent/Guardian Phone (optional)</label>
                    <input
                      type="tel"
                      id="parent-phone"
                      bind:value={parentGuardianPhone}
                      placeholder="(555) 123-4567"
                      disabled={submitting}
                    />
                  </div>
                  <p class="parent-attestation">
                    I am the parent or legal guardian of <strong>{[$auth.profile?.first_name, $auth.profile?.last_name].filter(Boolean).join(' ') || 'the volunteer'}</strong> and I have read and agree to the waiver above on their behalf.
                  </p>
                  <div class="form-group">
                    <label for="parent-signature">Parent/Guardian Digital Signature (Full Name) *</label>
                    <input
                      type="text"
                      id="parent-signature"
                      bind:value={parentSignatureName}
                      placeholder="Parent/guardian full name"
                      required
                      disabled={submitting}
                    />
                  </div>
                </div>
              {:else}
                <div class="form-group">
                  <label for="signature">Digital Signature (Full Name)</label>
                  <input
                    type="text"
                    id="signature"
                    bind:value={signatureName}
                    placeholder="Your Full Name"
                    required
                    disabled={submitting}
                  />
                </div>
              {/if}

              {#if !isMinor}
                <div class="checkbox-group">
                  <input
                    type="checkbox"
                    id="waiver-agree"
                    bind:checked={waiverAgreed}
                    required
                    disabled={submitting}
                  />
                  <label for="waiver-agree">
                    I have read and agree to the waiver above
                  </label>
                </div>
              {:else}
                <div class="checkbox-group">
                  <input
                    type="checkbox"
                    id="waiver-agree"
                    bind:checked={waiverAgreed}
                    required
                    disabled={submitting}
                  />
                  <label for="waiver-agree">
                    I have read the waiver above and confirm that my parent/guardian will sign on my behalf (or I have entered their consent above).
                  </label>
                </div>
              {/if}
            </div>
          {/if}

          {#if submitError}
            <div class="alert alert-error" role="alert" bind:this={submitErrorEl}>{submitError}</div>
          {/if}

          <div class="form-actions">
            <button
              type="button"
              class="btn btn-secondary"
              on:click={() => push('/volunteer')}
              disabled={submitting}
            >
              Cancel
            </button>
            
            <button
              type="submit"
              class="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? 'Signing up...' : 'Confirm Signup'}
            </button>
          </div>
        </form>
      {/if}

      <div class="signup-other-shifts">
        <OpenShiftList
          groups={otherShiftGroups}
          loaded={otherShiftsLoaded}
          title={alreadySignedUp ? 'Shifts that still need people' : 'Other open shifts'}
        />
      </div>
    </div>
  {/if}
</div>

<style>
  .signup-other-shifts {
    margin-top: 2rem;
  }


  .signup-page {
    max-width: 800px;
    margin: 0 auto;
  }

  .loading {
    text-align: center;
    padding: 3rem;
    color: var(--text-secondary);
  }

  .loading.secondary {
    padding: 2rem;
  }

  .error-card,
  .success-card {
    background: var(--bg-primary);
    padding: 3rem;
    border-radius: 12px;
    text-align: center;
    border: 1px solid var(--border-color);
  }

  .error-card p,
  .success-card p {
    text-wrap: pretty;
  }

  .success-icon {
    width: 80px;
    height: 80px;
    background: #28a745;
    color: white;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 3rem;
    margin: 0 auto 1.5rem;
  }

  .signup-container {
    background: var(--bg-primary);
    padding: 2rem;
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }

  h1 {
    margin: 0 0 1.5rem 0;
    color: var(--text-primary);
  }

  .alert {
    padding: 1rem;
    border-radius: 8px;
    margin-bottom: 1.5rem;
  }

  .alert-error {
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
  }

  .alert-warning {
    background: var(--warning-surface);
    color: var(--warning-text);
    border: 1px solid var(--warning-border);
  }

  .role-summary {
    background: var(--bg-secondary);
    padding: 1.5rem;
    border-radius: 8px;
    margin-bottom: 2rem;
  }

  .role-title-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.75rem 1rem;
    flex-wrap: wrap;
    margin: 0 0 1rem;
  }

  .role-summary h2 {
    margin: 0;
    min-width: 0;
    color: var(--text-primary);
    overflow-wrap: anywhere;
  }

  .see-other-shifts {
    margin: 0;
    padding: 0.35rem 0;
    min-height: 44px;
    border: 0;
    background: none;
    color: var(--primary-color);
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.15em;
    cursor: pointer;
  }

  .see-other-shifts:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .field-error {
    margin: 0.35rem 0 0 0;
    color: var(--danger-text);
    font-size: 0.875rem;
    text-wrap: pretty;
  }

  .summary-details {
    display: grid;
    gap: 0.75rem;
  }

  .summary-details {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 0.5rem 1.25rem;
    margin: 0;
  }

  .detail {
    display: contents;
  }

  .detail dt {
    color: var(--text-secondary);
    font-weight: 600;
  }

  .detail dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .description {
    margin-top: 1.25rem;
    padding-top: 1.25rem;
    border-top: 1px solid var(--border-color);
  }

  .description summary { cursor: pointer; padding-block: .65rem; }

  .description h3 {
    margin: 0;
    font-size: 1rem;
  }

  .description p {
    max-width: 65ch;
    margin: 0.75rem 0 0;
    line-height: 1.6;
  }

  .description a {
    color: var(--primary-color);
    text-decoration: underline;
  }

  .role-page-link {
    margin: 1rem 0 0;
  }

  .role-page-link a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    font-weight: 600;
  }

  .role-page-link a:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .form-section {
    margin-bottom: 2rem;
  }

  .form-section h3 {
    margin: 0 0 1rem 0;
    color: var(--text-primary);
  }

  .waiver-section {
    border: 2px solid var(--primary-color);
    padding: 1.5rem;
    border-radius: 8px;
  }

  .waiver-text {
    background: var(--bg-primary);
    padding: 1rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    margin-bottom: 1.5rem;
    max-height: 200px;
    overflow-y: auto;
    line-height: 1.6;
    font-size: 0.95rem;
  }

  .form-group {
    margin-bottom: 1.5rem;
  }

  label {
    display: block;
    margin-bottom: 0.5rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  input[type="email"],
  input[type="tel"],
  input[type="text"],
  select {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    background: var(--bg-primary);
  }

  input:disabled {
    background: var(--bg-tertiary);
    cursor: not-allowed;
  }

  small {
    display: block;
    margin-top: 0.25rem;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .checkbox-group {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
  }

  .checkbox-group input[type="checkbox"] {
    margin-top: 0.25rem;
    width: auto;
  }

  .checkbox-group label {
    margin: 0;
    font-weight: normal;
  }

  .checkbox-group.minor-toggle {
    margin-bottom: 1rem;
  }

  .parent-consent-section {
    margin-top: 1.5rem;
    padding: 1.25rem;
    background: var(--bg-secondary);
    border: 1px solid var(--border-color);
    border-radius: 8px;
  }

  .parent-consent-section h4 {
    margin: 0 0 0.75rem 0;
    font-size: 1.1rem;
    color: var(--text-muted);
  }

  .parent-consent-intro {
    margin: 0 0 1rem 0;
    font-size: 0.95rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .parent-attestation {
    margin: 1rem 0 0.75rem 0;
    font-size: 0.95rem;
    color: var(--text-primary);
  }

  .form-actions {
    display: flex;
    gap: 1rem;
    justify-content: flex-end;
    padding-top: 1rem;
    border-top: 1px solid var(--border-color);
  }

  .btn {
    padding: 0.75rem 1.5rem;
    border: none;
    border-radius: 6px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.2s;
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-primary:hover:not(:disabled) {
      background: #0056b3;
    }
  }

  .btn-primary:active:not(:disabled) {
    background: #00458e;
  }

  .btn-primary:disabled {
    background: #6c757d;
    cursor: not-allowed;
  }

  .btn:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .btn-secondary {
    background: var(--bg-primary);
    color: var(--text-secondary);
    border: 1px solid #6c757d;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-secondary:hover:not(:disabled) {
      background: var(--bg-secondary);
    }
  }

  .guest-signup {
    margin-top: 0.5rem;
    padding-top: 1.5rem;
    border-top: 1px solid var(--border-color);
  }

  @media (max-width: 600px) {
    .shift-repeat { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  }

  .guest-signup-title {
    margin: 0 0 0.35rem 0;
    color: var(--text-primary);
    font-size: 1.25rem;
  }

  .guest-signup input,
  .guest-signup select {
    min-height: 44px;
    color: var(--text-primary);
  }

  .guest-signup input::placeholder {
    color: var(--text-muted);
  }

  .guest-signup input:focus-visible,
  .guest-signup select:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .guest-signup input[aria-invalid='true'],
  .guest-signup select[aria-invalid='true'] {
    border-color: var(--danger-border);
  }

  .form-hint {
    margin: 0 0 1rem;
    color: var(--text-secondary);
    text-wrap: pretty;
  }

  .form-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  @media (max-width: 768px) {
    .form-row {
      grid-template-columns: 1fr;
    }

    .error-card,
    .success-card {
      padding: 1.5rem;
    }
  }

  .guest-form-actions {
    margin-top: 1.5rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 1rem;
  }

  .btn-guest-submit {
    width: 100%;
    min-height: 44px;
    padding: 0.85rem 1.25rem;
    font-size: 1.05rem;
    white-space: nowrap;
  }
</style>
