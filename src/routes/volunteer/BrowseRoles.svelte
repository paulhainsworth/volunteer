<script context="module">
  // Only an opaque key enters browser history. Queries can contain volunteer names.
  const recentLists = new Map();
</script>

<script>
  import ShiftQuestions from '../../lib/components/ShiftQuestions.svelte';
  import TimeQuestion from '../../lib/components/TimeQuestion.svelte';
  import { shiftRank, suggestJobWord, matchesPeriod, parseShiftQuery, limitLabel, LOCATION_MATCH, RELATED_MATCH } from '../../lib/shiftSearch';
  import EmergencyContactNotice from '../../lib/components/EmergencyContactNotice.svelte';
  import SignupAffiliations from '../../lib/components/SignupAffiliations.svelte';
  import SignupRecovery from '../../lib/components/SignupRecovery.svelte';
  import SignupSteps from '../../lib/components/SignupSteps.svelte';
  import { confirmDiscard } from '../../lib/stores/notifications';
  import VolunteerStories from '../../lib/components/VolunteerStories.svelte';
  import ShiftVolunteerNames from '../../lib/components/ShiftVolunteerNames.svelte';
  import { fetchPublicShiftNames } from '../../lib/shiftNameSharing';
  import { fetchPublicShiftLeaders, fetchStaffShiftRoster, isShiftStaff } from '../../lib/shiftRoster';
  import { firstGuestIssue, focusIssue } from '../../lib/utils/guestSignup';
  import { onDestroy, onMount, tick } from 'svelte';
  import { modalDialog } from '../../lib/actions/modalDialog';
  import { formatWebsiteMessage, loadPublishedWebsiteMessages } from '../../lib/websiteMessages';
  import { roles } from '../../lib/stores/roles';
  import ReturningVolunteerLink from '../../lib/components/ReturningVolunteerLink.svelte';
  import { auth } from '../../lib/stores/auth';
  import { push, querystring } from 'svelte-spa-router';
  import { getCriticalOpenSpots } from '../../lib/utils/criticalSpots';
  import { teamPhoto } from '../../lib/teamPhotos';
  import BhrrRegistrationPlace from '../../lib/components/BhrrRegistrationPlace.svelte';
  import { trackPublicAction } from '../../lib/analytics';
  import { firstTimeJob, publicTitle, missingDetails, flexibleRemote, shiftHours, extraCommitment, pendingLogistics, scheduleSummary, estimateConflict, openTimeQuestion } from '../../lib/shiftReadiness';
  import { jobGuide } from '../../lib/jobGuides';
  import { deriveRaceDatesByYear, raceCardLabels, raceEventDay } from '../../lib/raceDays';
  import { compareMarshalNeed, needsMarshals, needsRoadRaceMarshals } from '../../lib/courseMarshalPlace';
  import { loadMeetingPoints, meetingPointFor, meetingPoints } from '../../lib/meetingPoints';
  import MeetingPointText from '../../lib/components/MeetingPointText.svelte';
  import { reimbursesVehicleGas, vehicleGasNote } from '../../lib/vehicleGas';
  import CourseMarshalPlace from '../../lib/components/CourseMarshalPlace.svelte';
  import ShiftCard from '../../lib/components/ShiftCard.svelte';
  import Icon from '../../lib/components/Icon.svelte';

  /** On the homepage the intro above already has the page heading and tagline. */
  export let embedded = false;
  import {
    calculateDuration,
    isFlexibleTime,
    formatEstimateDuration,
    formatRoleScheduleDate,
    getRoleScheduleSortTime,
    hasShiftEnded,
    isRoleScheduleInPast
  } from '../../lib/utils/timeDisplay';
  import { supabase } from '../../lib/supabaseClient';
  import { createVolunteerAccount } from '../../lib/volunteerSignup';
  import { signups } from '../../lib/stores/signups';
  import { affiliations } from '../../lib/stores/affiliations';
  import { waiver as waiverStore } from '../../lib/stores/waiver';

  // Race-day meeting points are edited by leaders and admins; load them once per page view.
  loadMeetingPoints();

  let loading = true;
  let error = '';
  let searchQuery = '';
  let relatedTeamIds = [];
  let sortBy = 'date';
  let filterStatus = !embedded && new URLSearchParams($querystring).get('open') === '1' ? 'available' : 'all';
  const raceLabels = {
    bhrr: 'BHRR · Hills Road Race',
    bsc: 'BSC · Streets Criterium',
    other: 'Other days'
  };
  const defaults = { day: 'all', period: 'all', duration: 'all', beginner: false };
  let selected = { ...defaults };
  $: parsed = parseShiftQuery(searchQuery);
  $: raceDayFilter = parsed.filters.day ?? selected.day;
  $: period = parsed.filters.period ?? selected.period;
  $: filterDuration = parsed.filters.duration ?? selected.duration;
  $: firstTime = parsed.filters.beginner ?? selected.beginner;

  function selectFilter(key, value) {
    if (parsed.without[key] !== undefined) searchQuery = parsed.without[key];
    selected[key] = value;
    matchView = 'jobs';
  }
  function searchFrom(includeNames) {
    relatedTeamIds = [];
    includeVolunteerNames = includeNames;
    matchView = 'jobs';
  }

  let scheduleHeading;
  // The big race buttons set the same filter as the Event day menu, which also has pre- and post-race.
  const raceSwitchOptions = [
    { value: 'all', name: 'All shifts', day: 'Both races' },
    { value: 'bhrr', name: 'Saturday', day: 'Road race' },
    { value: 'bsc', name: 'Sunday', day: 'Criterium' },
  ];
  let raceSwitchAnchor;

  function chooseRace(value) {
    selectFilter('day', value);
    // The switch stays pinned while scrolling; bring the list back to its start after switching.
    if (raceSwitchAnchor && raceSwitchAnchor.getBoundingClientRect().top < 0) {
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      raceSwitchAnchor.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }
  let showExtraFilters = false;
  // One-tap shortcuts for the most common choices. They set the same filters as the menus below.
  let finderOpen = false;
  let includeVolunteerNames = false;
  let confirmedOnly = false;
  const starts = { morning: 'Before noon', afternoon: 'Noon to 5 PM', evening: '5 PM or later' };
  const dayLabels = { bhrr: 'Saturday', bsc: 'Sunday', 'pre-race': 'Before race weekend', 'post-race': 'After race weekend' };
  $: detected = Object.entries(parsed.filters).map(([key, value]) => ({
    key,
    label: key === 'duration' ? limitLabel(value) : key === 'day' ? dayLabels[value] : key === 'period' ? starts[value] : 'First time'
  }));
  $: quickPicks = [
    { id: 'new', label: 'First time', pressed: firstTime },
    { id: 'open', label: 'Open spots', pressed: filterStatus === 'available' },
    { id: 'urgent', label: 'Most needed', pressed: filterStatus === 'urgent' },
    { id: 'short', label: '1 hr or less', pressed: filterDuration === '1-or-less' },
  ];

  function toggleQuickPick(id) {
    if (id === 'new') selectFilter('beginner', !firstTime);
    if (id === 'open') filterStatus = filterStatus === 'available' ? 'all' : 'available';
    if (id === 'urgent') filterStatus = filterStatus === 'urgent' ? 'all' : 'urgent';
    if (id === 'short') selectFilter('duration', filterDuration === '1-or-less' ? 'all' : '1-or-less');
  }
  // On phones the Event day menu sits behind Filters, so count the days the race switch can't show.
  $: activeExtraFilters = Number(filterDuration !== 'all') + Number(raceDayFilter === 'pre-race' || raceDayFilter === 'post-race');
  // The homepage shows a few shifts per race until the visitor searches, filters or asks for more.
  const homePreviewCount = 4;
  let expandedRaceGroups = new Set();
  $: homePreview = embedded && !finderOpen && period === 'all' && !confirmedOnly && !firstTime && !searchQuery.trim() && filterStatus === 'all' && filterDuration === 'all';
  function showWholeRaceGroup(id) {
    expandedRaceGroups = new Set(expandedRaceGroups).add(id);
  }
  let selectedRole = null; // For modal
  $: infoPhoto = teamPhoto(selectedRole?.domain?.name, selectedRole?.name);
  $: infoGuide = jobGuide(selectedRole);
  let collapsedDomains = new Set();
  let isProspectiveVolunteer = false;
  let websiteMessages;
  // Signed-in visitors: shifts they hold, how many are upcoming, and their team's season count.
  let mySignupRoleIds = new Set();
  let myUpcomingCount = null;
  let myTeam = null;
  // Set once onMount has passed its redirects, so the summary loads only on a page that stays.
  let personalSummaryReady = false;
  let personalSummaryUser = null;
  // Auth can finish after mount on a reload, so load whenever a signed-in user appears.
  $: if (personalSummaryReady && $auth.user?.id && personalSummaryUser !== $auth.user.id) {
    personalSummaryUser = $auth.user.id;
    void loadPersonalSummary();
  }

  async function loadPersonalSummary() {
    try {
      const mine = (await signups.fetchMySignups($auth.user.id)) ?? [];
      mySignupRoleIds = new Set(mine.map((signup) => signup.role_id));
      myUpcomingCount = mine.filter((signup) => signup.role && !isRoleScheduleInPast(signup.role)).length;
    } catch (err) {
      console.error('Your signups did not load:', err);
    }
    const { data, error: teamError } = await supabase.rpc('get_my_team_volunteer_count');
    if (teamError) console.error('Team count did not load:', teamError);
    else myTeam = data?.[0] ?? null;
  }

  let copyMessage = '';
  let copyMessageTimeout = null;
  let restoreFocusEl = null;

  function captureFocus() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) restoreFocusEl = active;
  }

  function restoreFocus() {
    const el = restoreFocusEl;
    restoreFocusEl = null;
    el?.focus();
  }


  // PII modal for new volunteer signup (unauthenticated)
  let showPiiModal = false;
  let piiRole = null;
  const emptyPiiForm = {
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    team_club_affiliation_id: ''
  };
  let piiForm = { ...emptyPiiForm };
  let piiSubmitting = false;
  let piiInvalid = '';
  let piiError = '';
  let awaitingVerification = false;

  // Sign-in passes through this page, so a slow answer must not redirect someone who has moved on.
  let onThisPage = true;
  onDestroy(() => { onThisPage = false; });

  let listKey;
  let lastScroll = 0;
  let matchView = 'jobs';
  function rememberScroll() {
    if (history.state?.shiftList === listKey && !loading && !dialogOpen) lastScroll = window.scrollY;
  }
  onDestroy(() => {
    if (!listKey) return;
    recentLists.set(listKey, { searchQuery, relatedTeamIds, includeVolunteerNames, filterStatus, sortBy, selected, matchView,
      confirmedOnly, finderOpen, showExtraFilters,
      expandedRaceGroups, collapsedDomains, lastScroll });
    if (recentLists.size > 10) recentLists.delete(recentLists.keys().next().value);
  });

  onMount(async () => {
    listKey = history.state?.shiftList ?? crypto.randomUUID();
    history.replaceState({ ...history.state, shiftList: listKey }, '');
    const saved = recentLists.get(listKey);
    recentLists.delete(listKey);
    // ?race=bhrr or ?race=bsc opens the list on one race, e.g. from a signup confirmation.
    const linkedRace = new URLSearchParams(window.location.hash.split('?')[1] || '').get('race');
    if (raceSwitchOptions.some((option) => option.value === linkedRace)) selected.day = linkedRace;

    if (saved) {
      ({ searchQuery, relatedTeamIds, includeVolunteerNames, filterStatus, sortBy, selected, matchView,
        confirmedOnly, finderOpen, showExtraFilters,
        expandedRaceGroups, collapsedDomains } = saved);
    }

    if (!saved && !embedded && !/[?&](info|signup)=/.test(window.location.hash)) {
      scheduleHeading?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    if (!$auth.user) {
      void loadPublishedWebsiteMessages().then((messages) => { websiteMessages = messages; });
    }

    // Signed-in volunteers without an emergency contact can browse; the signup form asks for it.
    // Redirect to sign waiver if volunteer hasn't signed current waiver (e.g. admin-added volunteer)
    if ($auth.user && $auth.profile?.emergency_contact_name && $auth.profile?.role === 'volunteer') {
      try {
        const status = await waiverStore.checkWaiverStatus();
        if (!onThisPage) return;
        if (status.needsToSign) {
          push('/volunteer/waiver?return=' + encodeURIComponent('/volunteer'));
          return;
        }
      } catch (_) {
        // continue to load roles
      }
    }

    personalSummaryReady = true;
    const rolesData = await loadShiftList();
    if (!onThisPage) return;

    if (saved) {
      await tick();
      if (onThisPage) window.scrollTo({ top: saved.lastScroll, behavior: 'instant' });
    }

    // If arrived with ?info=ROLE_ID (e.g. from homepage featured role) → open Role Info modal
    // If arrived with ?signup=ROLE_ID (e.g. from shared link or confirmation email) → open PII modal
    const hash = typeof window !== 'undefined' ? window.location.hash || '' : '';
    const queryIndex = hash.indexOf('?');
    if (queryIndex !== -1 && rolesData.length) {
      const queryParams = new URLSearchParams(hash.slice(queryIndex));
      const infoId = queryParams.get('info');
      const signupId = queryParams.get('signup');
      if (infoId) {
        const r = rolesData.find((x) => x.id === infoId);
        if (r) {
          selectedRole = r;
        }
      } else if (signupId) {
        const r = rolesData.find((x) => x.id === signupId);
        if (r) {
          if ($auth.user || hasShiftEnded(r)) {
            // Signed-in volunteers use the signup page, which asks for anything their profile lacks.
            // It also says when a shift from an old link is over.
            push(`/signup/${signupId}`);
            return;
          }
          piiRole = r;
          showPiiModal = true;
        }
      }
    }
  });

  let shiftListLoad = 0;
  let publicNames = new Map();
  let publicLeaders = new Map();
  let staffRosters = new Map();
  let listedRoles = [];
  let staffRosterKey = '';

  // Pass the maps explicitly so already-open cards update when roster requests finish.
  function signedUpNames(role, staffRosters, publicNames) {
    const staff = staffRosters.get(role.id);
    if (staff?.length) return staff;
    return publicNames.get(role.id) ?? [];
  }

  async function loadStaffRoster(rolesData, userId) {
    try {
      const names = await fetchStaffShiftRoster(rolesData);
      if (userId === $auth.user?.id) staffRosters = names;
    } catch {
      if (userId === $auth.user?.id) staffRosters = new Map();
    }
  }

  // Auth can finish after the shift list, so ask for the roster once the viewer is staff.
  $: {
    const userId = $auth.user?.id;
    const key = personalSummaryReady && isShiftStaff($auth.profile) && listedRoles.length
      ? `${userId}:${listedRoles.map((role) => role.id).join(',')}`
      : '';
    if (key && key !== staffRosterKey) {
      staffRosterKey = key;
      void loadStaffRoster(listedRoles, userId);
    } else if (!key && staffRosterKey) {
      staffRosterKey = '';
      staffRosters = new Map();
    }
  }

  function shiftListErrorMessage(err) {
    const message = err?.message || '';
    if (err?.name === 'TimeoutError' || /timed out/i.test(message)) {
      return 'Request timed out. Check your connection or try again.';
    }
    return 'Shifts could not load. Check your connection and try again.';
  }

  async function loadShiftList() {
    const requestId = ++shiftListLoad;
    error = '';
    loading = true;
    publicNames = new Map();
    publicLeaders = new Map();
    staffRosters = new Map();
    staffRosterKey = '';
    listedRoles = [];
    let timeoutId;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error('Request timed out. Check your connection or try again.'));
      }, 15000);
    });
    try {
      const rolesData = (await Promise.race([roles.fetchRoles(), timeoutPromise])) || [];
      if (requestId !== shiftListLoad) return [];
      listedRoles = rolesData;
      void fetchPublicShiftNames(rolesData).then((names) => {
        if (requestId === shiftListLoad) publicNames = names;
      }).catch(() => {});
      void fetchPublicShiftLeaders(rolesData).then((names) => {
        if (requestId === shiftListLoad) publicLeaders = names;
      }).catch(() => {});
      return rolesData;
    } catch (err) {
      if (requestId === shiftListLoad) {
        error = shiftListErrorMessage(err);
        console.error('BrowseRoles fetch error:', err);
      }
      return [];
    } finally {
      clearTimeout(timeoutId);
      if (requestId === shiftListLoad) loading = false;
    }
  }

  function getFillStatus(role) {
    const percentage = (role.positions_filled / role.positions_total) * 100;
    if (percentage >= 100) return { label: 'Full', class: 'full' };
    if (percentage >= 75) return { label: 'Almost Full', class: 'almost-full' };
    if (percentage >= 50) return { label: 'Filling Up', class: 'filling' };
    return { label: 'Available', class: 'available' };
  }

  /** Duration in hours: estimate_duration_hours if set, else from start/end time. Null if unknown. */
  function getRoleDurationHours(role) {
    if (extraCommitment(role)) return null;
    // Until the organizer settles which is right, count the longer one.
    if (estimateConflict(role)) {
      return Math.max(Number(role.estimate_duration_hours), calculateDuration(role.start_time, role.end_time));
    }
    if (role.estimate_duration_hours != null && role.estimate_duration_hours > 0) {
      return Number(role.estimate_duration_hours);
    }
    return calculateDuration(role.start_time, role.end_time);
  }

  /** True if role's duration falls in the given bucket. */
  function roleMatchesDurationFilter(role, bucket) {
    if (bucket === 'all') return true;
    const hours = getRoleDurationHours(role);
    if (!(hours > 0)) return false;
    if (bucket.startsWith('max-') || bucket === '1-or-less') {
      const limit = bucket === '1-or-less' ? 60 : Number(bucket.slice(4));
      const scheduled = calculateDuration(role.start_time, role.end_time);
      return Math.round(Math.max(hours, scheduled || 0) * 60) <= limit;
    }
    switch (bucket) {
      case '2-3': return hours > 1 && hours <= 3;
      case '4-5': return hours > 3 && hours <= 5;
      case '6-8': return hours > 5 && hours <= 8;
      case 'full-day': return hours > 8;
      default: return true;
    }
  }

  function getDomainMeta(role, publicLeaders) {
    const domainName = role.domain?.name || 'Other shifts';
    const leader = role.domain?.leader || role.direct_leader;
    const leaderName = publicLeaders.get(role.id)?.[0]
      || [leader?.first_name, leader?.last_name].filter(Boolean).join(' ').trim()
      || 'Not assigned';
    return {
      name: domainName,
      leaderName,
      leader
    };
  }

  function domainWhenLabel(domainEntry) {
    const seen = [];
    const ordered = domainEntry.roles.toSorted(
      (a, b) => getRoleScheduleSortTime(a) - getRoleScheduleSortTime(b)
    );
    for (const role of ordered) {
      const label = formatRoleScheduleDate(role, 'long');
      if (label && !seen.includes(label)) seen.push(label);
    }
    if (seen.length === 0) return '';
    if (seen.length === 1) return seen[0];
    if (seen.length === 2) return `${seen[0]} and ${seen[1]}`;
    return `${seen[0]} and ${seen.length - 1} other days`;
  }

  // The leader line is left off a card until someone leads the shift.
  function assignedLeaderName(role, publicLeaders) {
    const { leaderName } = getDomainMeta(role, publicLeaders);
    return leaderName === 'Not assigned' ? '' : leaderName;
  }

  function cardEstimateLabel(role) {
    if (extraCommitment(role) || estimateConflict(role)) return '';
    const label = formatEstimateDuration(role.estimate_duration_hours);
    return label === '—' ? '' : label;
  }

  /** The length to show after the time, including one the organizer hasn't confirmed. */
  function lengthNote(role) {
    const estimate = cardEstimateLabel(role);
    return openTimeQuestion(role)?.label ?? (estimate && `Est. ${estimate}`);
  }

  function cardTimeLabel(role) {
    const duration = calculateDuration(role.start_time, role.end_time);
    if (extraCommitment(role)) return scheduleSummary(role);
    return shiftHours(role) + (!cardEstimateLabel(role) && duration != null ? ` (~${formatEstimateDuration(duration)})` : '');
  }

  function getRemainingSpots(role) {
    return Math.max((role.positions_total || 0) - (role.positions_filled || 0), 0);
  }

  // These jobs stay most needed for the whole season. A full shift drops off.
  function isMostNeededShift(role) {
    const name = role?.name || '';
    if (/\bsign(?:age)?\b/i.test(name)) return false;
    if (/\bcourse[\s-]?marshals?\b/i.test(name)) return true;
    if (/\blead[\s-]?out\b/i.test(name)) return true;
    return /\bfollow[\s-]?cars?\b/i.test(name);
  }

  function compareRolesForDomain(a, b) {
    const criticalCompare = Number(getCriticalOpenSpots(b) > 0) - Number(getCriticalOpenSpots(a) > 0);
    if (criticalCompare !== 0) return criticalCompare;
    return (a?.name || '').localeCompare(b?.name || '');
  }

  function hasOpenCriticalRole(domainEntry) {
    return domainEntry.roles.some((role) => getCriticalOpenSpots(role) > 0);
  }

  function getDomainSortKey(domainEntry) {
    return domainEntry.roles.reduce((best, role) => {
      const time = getRoleScheduleSortTime(role);
      const tieBreaker = isFlexibleTime(role) ? 1 : 0;
      const start = role.start_time || '';
      const candidate = { time, tieBreaker, start };
      if (
        candidate.time < best.time ||
        (candidate.time === best.time && candidate.tieBreaker < best.tieBreaker) ||
        (candidate.time === best.time && candidate.tieBreaker === best.tieBreaker && candidate.start < best.start)
      ) {
        return candidate;
      }
      return best;
    }, { time: Infinity, tieBreaker: 1, start: '' });
  }

  function formatDateForDisplay(role) {
    return formatRoleScheduleDate(role, 'long');
  }

  // The race has its own line on the card, so the date stays a plain date.
  function formatDateCompact(role) {
    return formatRoleScheduleDate(role, 'short');
  }

  // Toggle domain expansion
  function toggleDomain(domainId) {
    const newSet = new Set(collapsedDomains);
    if (newSet.has(domainId)) {
      newSet.delete(domainId);
    } else {
      newSet.add(domainId);
    }
    collapsedDomains = newSet;
  }

  function clearFilters() {
    selected = { ...defaults };
    matchView = 'jobs';
    includeVolunteerNames = false;
    confirmedOnly = false;
    searchQuery = '';
    relatedTeamIds = [];
    filterStatus = 'all';
    sortBy = 'date';
    showExtraFilters = false;
  }

  // Published dates win; seasons with none recorded use dates worked out from the shifts.
  $: derivedRaceDates = deriveRaceDatesByYear($roles);
  $: isProspectiveVolunteer = !$auth.user;

  $: upcomingRoles = $roles.filter((role) => !hasShiftEnded(role));
  $: pending = new Set(upcomingRoles.filter(role =>
    pendingLogistics(role, assignedLeaderName(role, publicLeaders)).length));
  $: ranks = new Map(upcomingRoles.map(role => [role,
    shiftRank(role, parsed.job, includeVolunteerNames ? publicNames.get(role.id) : [])]));
  $: byMatch = (a, b) => Number(pending.has(a)) - Number(pending.has(b)) || ranks.get(a) - ranks.get(b);
  $: eligibleRoles = upcomingRoles
    .filter(role => {
      if (confirmedOnly && (pending.has(role) || estimateConflict(role))) return false;
      if (firstTime && (!firstTimeJob(role) || getRemainingSpots(role) <= 0)) return false;
      if (!matchesPeriod(role, period)) return false;

      if (raceDayFilter !== 'all' && eventDayForRole(role, derivedRaceDates) !== raceDayFilter) return false;

      // Status filter
      const total = role.positions_total ?? 0;
      const filled = role.positions_filled ?? 0;
      if (filterStatus === 'available' && total > 0 && filled >= total) return false;
      if (filterStatus === 'urgent' && (!isMostNeededShift(role) || getRemainingSpots(role) <= 0)) return false;

      return true;
    });
  $: candidates = eligibleRoles.filter(role => ranks.get(role) >= 0
    && (!relatedTeamIds.length || relatedTeamIds.includes(role.domain_id || role.domain?.id)));
  $: jobCorrection = candidates.length === 0
    ? suggestJobWord(parsed.job, eligibleRoles.filter(role => roleMatchesDurationFilter(role, filterDuration))) : null;

  function correctJobSearch() {
    const word = parsed.job.toLowerCase();
    searchQuery = searchQuery.replace(/\b[a-z]+\b/gi, original => original.toLowerCase() === word ? jobCorrection : original);
    searchFrom(false);
  }

  $: matchingFullTeams = [...new Set(fullRoles.map(role => role.domain_id || role.domain?.id).filter(Boolean))];
  $: openWithCurrentFilters = eligibleRoles.filter(role => getRemainingSpots(role) > 0
    && roleMatchesDurationFilter(role, filterDuration));
  $: similarTeams = matchingFullTeams.filter(team =>
    openWithCurrentFilters.some(role => (role.domain_id || role.domain?.id) === team));

  function browseAlternatives() {
    relatedTeamIds = similarTeams;
    selected = { ...selected, ...parsed.filters };
    searchQuery = '';
    filterStatus = 'available';
    matchView = 'jobs';
  }

  $: remoteWithoutEstimate = candidates.filter(role => flexibleRemote(role)
    && getRemainingSpots(role) > 0 && getRoleDurationHours(role) == null);
  $: matches = candidates
    .filter(role => roleMatchesDurationFilter(role, filterDuration))
    .sort((a, b) => {
      if (sortBy === 'date') {
        const timeA = getRoleScheduleSortTime(a);
        const timeB = getRoleScheduleSortTime(b);
        const dateCompare = timeA - timeB;
        if (dateCompare !== 0) return dateCompare;
        if (isFlexibleTime(a) && !isFlexibleTime(b)) return 1;
        if (!isFlexibleTime(a) && isFlexibleTime(b)) return -1;
        return (a.start_time || '').localeCompare(b.start_time || '');
      }
      if (sortBy === 'duration') {
        const da = getRoleDurationHours(a) ?? Infinity;
        const db = getRoleDurationHours(b) ?? Infinity;
        return da - db;
      }
      if (sortBy === 'name') {
        return (a.name || '').localeCompare(b.name || '');
      }
      return 0;
    });

  $: locationMatches = matches.filter(role => ranks.get(role) === LOCATION_MATCH);
  $: related = matches.filter(role => ranks.get(role) === RELATED_MATCH);
  $: jobs = matches.filter(role => ranks.get(role) < LOCATION_MATCH);
  $: locationsOnly = locationMatches.length > 0 && (matchView === 'locations' || (!jobs.length && !related.length));
  $: relatedOnly = !locationsOnly && related.length > 0 && (matchView === 'related' || !jobs.length);
  $: filteredRoles = locationsOnly ? locationMatches : relatedOnly ? related : jobs;

  function rankMatches(list, dates, compareMatch, beginner, onlyBeginners) {
    const weekend = role => ['bhrr', 'bsc'].includes(eventDayForRole(role, dates));
    return list.filter(role => {
      if (getRemainingSpots(role) <= 0 || missingDetails(role).length || extraCommitment(role)) return false;
      // Road race marshals are the biggest need, so they lead the homepage without a first-time label.
      if (beginner && !firstTimeJob(role) && (onlyBeginners || !needsRoadRaceMarshals(role))) return false;
      return true;
    }).sort((a,b) => compareMatch(a, b) || weekend(b) - weekend(a) || compareMarshalNeed(a, b) || firstTimeJob(b) - firstTimeJob(a)
      || getCriticalOpenSpots(b) - getCriticalOpenSpots(a)
      || (getRoleDurationHours(a) ?? Infinity) - (getRoleDurationHours(b) ?? Infinity)).slice(0, 3);
  }
  // Before a shift has been reviewed, let visitors inspect the first opening without endorsing it.
  $: firstOpening = embedded && homePreview && !finderOpen
    ? filteredRoles.filter(role => getRemainingSpots(role) > 0 && role.event_date && role.location && role.description && !extraCommitment(role))
      .toSorted(compareMarshalNeed)[0]
    : null;
  $: suggestions = locationsOnly || relatedOnly ? [] : rankMatches(filteredRoles, derivedRaceDates, byMatch, firstTime || !finderOpen, firstTime);

  let showFull = false;
  $: fullRoles = isProspectiveVolunteer ? filteredRoles.filter(role => getRemainingSpots(role) === 0) : [];

  $: if (filteredRoles) showFull = false;
  $: groupedDomains = (() => {
    const map = new Map();
    filteredRoles.forEach(role => {
      if (isProspectiveVolunteer && !getRemainingSpots(role)) return;
      const domainId = role.domain?.id || `general-${role.direct_leader?.id || 'unassigned'}`;
      const meta = getDomainMeta(role, publicLeaders);
      const remainingSpots = getRemainingSpots(role);

      if (!map.has(domainId)) {
        map.set(domainId, {
          id: domainId,
          name: meta.name,
          leaderName: meta.leaderName,
          leader: meta.leader,
          roles: [],
          openSpots: 0
        });
      }

      const domainEntry = map.get(domainId);
      domainEntry.roles.push(role);
      domainEntry.openSpots += remainingSpots;
    });

    return Array.from(map.values())
      .map((domainEntry) => ({
        ...domainEntry,
        roles: isProspectiveVolunteer ? domainEntry.roles.toSorted((a,b) => byMatch(a,b) || compareRolesForDomain(a,b)) : domainEntry.roles
      }))
      .filter((domainEntry) => !isProspectiveVolunteer || domainEntry.openSpots > 0)
      .sort((a, b) => {
        if (isProspectiveVolunteer) {
          const relevance = byMatch(a.roles[0], b.roles[0]);
          if (relevance) return relevance;
          const criticalDomainCompare = Number(hasOpenCriticalRole(b)) - Number(hasOpenCriticalRole(a));
          if (criticalDomainCompare !== 0) return criticalDomainCompare;
          return a.name.localeCompare(b.name);
        }

        if (filterStatus === 'urgent') {
          const marshalCompare = Number(b.roles.some(needsMarshals)) - Number(a.roles.some(needsMarshals));
          if (marshalCompare !== 0) return marshalCompare;
        }
        const keyA = getDomainSortKey(a);
        const keyB = getDomainSortKey(b);
        if (keyA.time !== keyB.time) return keyA.time - keyB.time;
        if (keyA.tieBreaker !== keyB.tieBreaker) return keyA.tieBreaker - keyB.tieBreaker;
        if (keyA.start !== keyB.start) return keyA.start.localeCompare(keyB.start);
        return a.name.localeCompare(b.name);
      });
  })();

  function compareCriticalDayRoles(a, b) {
    const marshalCompare = compareMarshalNeed(a, b);
    if (marshalCompare !== 0) return marshalCompare;
    const timeCompare = getRoleScheduleSortTime(a) - getRoleScheduleSortTime(b);
    if (timeCompare !== 0) return timeCompare;
    const startCompare = (a.start_time || '').localeCompare(b.start_time || '');
    if (startCompare !== 0) return startCompare;
    return (a.name || '').localeCompare(b.name || '');
  }

  function eventDayForRole(role, derived = derivedRaceDates) {
    return raceEventDay(role, derived);
  }

  function raceForRole(role, derived = derivedRaceDates) {
    const day = eventDayForRole(role, derived);
    return day === 'bhrr' || day === 'bsc' ? day : 'other';
  }

  /** Unauthenticated hub: list shifts that still need people, separated by race day. */
  $: criticalDayGroups = isProspectiveVolunteer && !locationsOnly && !relatedOnly
    ? ['bhrr', 'bsc', 'other'].map((dayId) => {
        return {
          id: dayId,
          headingId: `critical-shifts-${dayId}`,
          title: dayId === 'other' && (raceDayFilter === 'pre-race' || raceDayFilter === 'post-race')
            ? (raceDayFilter === 'pre-race' ? 'Pre-race' : 'Post-race')
            : raceLabels[dayId],
          allRoles: filteredRoles
            .filter((role) => (
              raceForRole(role, derivedRaceDates) === dayId
              && (getCriticalOpenSpots(role) > 0 || needsMarshals(role))
              && getRemainingSpots(role) > 0
            ))
            .toSorted((a,b) => byMatch(a,b) || compareCriticalDayRoles(a,b))
        };
      })
        .filter((group) => group.allRoles.length > 0)
        .map((group) => ({
          ...group,
          roles: homePreview && !expandedRaceGroups.has(group.id) ? group.allRoles.slice(0, homePreviewCount) : group.allRoles,
        }))
    : [];

  $: topCriticalRoles = criticalDayGroups.flatMap((group) => group.allRoles);

  $: topCriticalRoleIds = new Set(topCriticalRoles.map((r) => r.id));

  /** Avoid duplicating spotlight roles in the expandable domain sections */
  $: groupedDomainsDisplay = (() => {
    if (!isProspectiveVolunteer || topCriticalRoleIds.size === 0) {
      return groupedDomains;
    }
    return groupedDomains
      .map((d) => {
        const roles = d.roles.filter((r) => !topCriticalRoleIds.has(r.id));
        const openSpots = roles.reduce((sum, r) => sum + getRemainingSpots(r), 0);
        return { ...d, roles, openSpots };
      })
      .filter((d) => d.roles.length > 0);
  })();

  $: displayGroups = fullRoles.length
    ? [...groupedDomainsDisplay, { id: 'full', name: 'Full shifts', roles: fullRoles, openSpots: 0 }]
    : groupedDomainsDisplay;

  function handleSignup(roleOrId) {
    const role = typeof roleOrId === 'object' ? roleOrId : $roles.find((r) => r.id === roleOrId);
    if (!$auth.user) {
      if (!showPiiModal && !selectedRole) captureFocus();
      trackPublicAction('signup_started');
      piiRole = role;
      piiInvalid = '';
      piiForm = { ...emptyPiiForm };
      piiError = '';
      awaitingVerification = false;
      showPiiModal = true;
      affiliations.fetchAffiliations().catch(() => {});
      return;
    }
    push(`/signup/${role?.id || roleOrId}`);
  }

  $: hasPiiEdits = !awaitingVerification && Object.keys(emptyPiiForm)
    .some((key) => piiForm[key] !== emptyPiiForm[key]);

  async function dismissPiiModal() {
    if (piiSubmitting) return;
    if (!hasPiiEdits || await confirmDiscard()) closePiiModal();
  }

  function closePiiModal() {
    showPiiModal = false;
    piiRole = null;
    piiError = '';
    awaitingVerification = false;
    piiSubmitting = false;
    // With the shift dialog still open, the browser returns focus inside it.
    if (!selectedRole) restoreFocus();
  }

  async function submitPiiModal() {
    const f = piiForm;
    const issue = firstGuestIssue(f);
    piiInvalid = issue ? 'pii-' + issue[0] : '';
    if (issue) {
      piiError = issue[1];
      await tick();
      focusIssue(piiInvalid);
      return;
    }
    if (!piiRole) return;
    const signupRoleId = piiRole.id;
    piiSubmitting = true;
    piiError = '';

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
        signupRoleId
      );

      if (result.pendingVerification) {
        trackPublicAction('signup_link_requested');
        awaitingVerification = true;
        return;
      }

      backEntry = '';
      closePiiModal();
      push(`/signup/${signupRoleId}`);
    } catch (err) {
      piiError = err.message || 'Signup failed. Please try again.';
    } finally {
      piiSubmitting = false;
    }
  }

  function handleShare(role) {
    const url = `${window.location.origin}#/signup/${role.id}`;
    
    if (navigator.share) {
      navigator.share({
        title: publicTitle(role),
        text: `Sign up to volunteer: ${publicTitle(role)}`,
        url: url
      }).catch(() => {});
    } else {
      copyRoleLink(role);
    }
  }

  function copyRoleLink(role) {
    const url = `${window.location.origin}#/signup/${role.id}`;

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url)
        .then(() => showCopyMessage('Link copied to clipboard!'))
        .catch(() => fallbackCopy(url));
    } else {
      fallbackCopy(url);
    }
  }

  function fallbackCopy(url) {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const successful = document.execCommand('copy');
      document.body.removeChild(textarea);

      if (successful) {
        showCopyMessage('Link copied to clipboard!');
      } else {
        showCopyMessage('Copy not supported. Please copy the link manually.', true);
        window.prompt('Copy this shift link:', url);
      }
    } catch (err) {
      console.error('Copy failed:', err);
      showCopyMessage('Copy not supported. Please copy the link manually.', true);
      window.prompt('Copy this shift link:', url);
    }
  }

  function showCopyMessage(message, isError = false) {
    copyMessage = isError ? `⚠️ ${message}` : message;

    if (copyMessageTimeout) {
      clearTimeout(copyMessageTimeout);
    }

    copyMessageTimeout = setTimeout(() => {
      copyMessage = '';
      copyMessageTimeout = null;
    }, 4000);
  }

  function showMoreInfo(role) {
    if (!selectedRole && !showPiiModal) captureFocus();
    selectedRole = role;
  }

  function closeModal() {
    selectedRole = null;
    if (!showPiiModal) restoreFocus();
  }

  // Back closes an open dialog instead of leaving the list. The dialog gets its own history entry;
  // backEntry is that entry's address, or empty when there is none.
  let backEntry = '';
  /** True while the entry of a closed dialog is being removed, which finishes with a popstate. */
  let removingEntry = false;
  $: dialogOpen = showPiiModal || Boolean(selectedRole);
  $: syncBackEntry(dialogOpen);

  function syncBackEntry(open) {
    if (removingEntry) return;
    if (open && !backEntry) {
      window.history.pushState(window.history.state, '');
      backEntry = window.location.href;
    } else if (!open && backEntry) {
      removingEntry = backEntry === window.location.href;
      backEntry = '';
      if (removingEntry) window.history.back();
    }
  }

  function onPopstate() {
    if (removingEntry) {
      removingEntry = false;
      // Another dialog may have opened in the meantime.
      syncBackEntry(dialogOpen);
      return;
    }
    // Following a link also fires popstate, but at another address.
    if (!backEntry || window.location.href !== backEntry) return;
    backEntry = '';
    // A dialog that stays, or asks first, needs its entry back at once: another Back must not leave.
    if (showPiiModal && (hasPiiEdits || piiSubmitting || selectedRole)) syncBackEntry(true);
    if (showPiiModal) void dismissPiiModal();
    else closeModal();
  }
</script>

<svelte:window on:scroll={rememberScroll} on:popstate={onPopstate} />

<div class="browse-roles">
  <div class="header" class:embedded>
    {#if embedded}
      <h2 id="homepage-volunteer-shifts" tabindex="-1">Volunteer shifts</h2>
    {:else}
      <h1 bind:this={scheduleHeading} tabindex="-1">Volunteer shifts</h1>
      <p>Find a shift that fits your schedule.</p>
      <p class="jobs-link"><a class="friend-shifts-link" href="#/volunteer/friends">Find a friend’s shift</a></p>
      <p class="jobs-link"><a href="https://berkeleyomnium.com/volunteer">See the jobs at each race on berkeleyomnium.com</a></p>
    {/if}
  </div>

  {#if $auth.user}
    <section class="welcome" aria-label="Your volunteering">
      <p class="welcome-title">Hi {$auth.profile?.first_name || 'there'}!</p>
      {#if myUpcomingCount > 0}
        <p>You have {myUpcomingCount} upcoming shift{myUpcomingCount === 1 ? '' : 's'}. <a href="#/my-signups">See your shifts</a></p>
      {:else if myUpcomingCount === 0}
        <p>You haven't picked a shift yet. Choose one below. Shifts with critical spots need people most.</p>
      {/if}
      {#if myTeam}
        <p class="welcome-team">
          {#if myTeam.volunteer_count > 0}
            {myTeam.volunteer_count} {myTeam.volunteer_count === 1 ? 'volunteer' : 'volunteers'} from {myTeam.team_name} {myTeam.volunteer_count === 1 ? 'has' : 'have'} signed up this season.
          {:else}
            No one from {myTeam.team_name} has signed up yet this season. Be the first.
          {/if}
        </p>
      {/if}
    </section>
  {/if}

  {#if isProspectiveVolunteer && !loading && !error && upcomingRoles.length}
    <div class="finder">
      <div class="finder-actions">
        <button type="button" class="finder-toggle" aria-expanded={finderOpen} on:click={() => finderOpen = !finderOpen}>
          {finderOpen ? 'Close shift finder' : 'Help me choose a shift'}
        </button>
        <button type="button" class="finder-toggle" aria-pressed={filterDuration === '1-or-less'} on:click={() => toggleQuickPick('short')}>Shifts of 1 hour or less</button>
      </div>
      {#if confirmedOnly && !finderOpen}
        <button type="button" class="finder-toggle" aria-label="Remove confirmed details filter" on:click={() => confirmedOnly = false}>Confirmed details only ×</button>
      {/if}
      {#if period !== 'all' && !parsed.filters.period}
        <button type="button" class="finder-toggle" aria-label={'Remove start time filter, ' + starts[period]} on:click={() => selectFilter('period', 'all')}>Starts · {starts[period]} ×</button>
      {/if}
      {#if finderOpen}
        <div class="preferences">
          <label>Preferred day<select value={raceDayFilter} on:change={event => selectFilter('day', event.currentTarget.value)}>
            <option value="all">Any day</option><option value="bhrr">{raceLabels.bhrr}</option><option value="bsc">{raceLabels.bsc}</option>
            <option value="pre-race">Before race weekend</option><option value="post-race">After race weekend</option>
          </select></label>
          <label>Start time<select value={period} on:change={event => selectFilter('period', event.currentTarget.value)}>
            <option value="all">Any time</option><option value="morning">Before noon</option><option value="afternoon">Noon to 5 PM</option><option value="evening">5 PM or later</option>
          </select></label>
          <label>Time available<select value={filterDuration} on:change={event => selectFilter('duration', event.currentTarget.value)}>
            <option value="all">Any length</option><option value="1-or-less">Up to 1 hour</option>
            {#if filterDuration.startsWith('max-')}<option value={filterDuration}>{limitLabel(filterDuration)}</option>{/if}
            <option value="2-3">Over 1 to 3 hours</option><option value="4-5">Over 3 to 5 hours</option>
            <option value="6-8">Over 5 to 8 hours</option><option value="full-day">Over 8 hours</option>
          </select></label>
          <label>Interest<input bind:value={searchQuery} on:input={() => searchFrom(false)} placeholder="Try Sunday morning marshal" /></label>
          {#if detected.length && !includeVolunteerNames}
            <div class="detected" role="group" aria-label="Filters from search">
              {#each detected as choice}
                <button type="button" class="finder-toggle" aria-label={'Remove ' + choice.label} on:click={() => selectFilter(choice.key, defaults[choice.key])}>{choice.label} ×</button>
              {/each}
            </div>
          {/if}
          <label><input type="checkbox" bind:checked={confirmedOnly} /> Confirmed details only</label>
          <label><input type="checkbox" checked={firstTime} on:change={event => selectFilter('beginner', event.currentTarget.checked)} /> First-time shifts only</label>
        </div>
      {/if}
      {#if suggestions.length && (embedded || firstTime || finderOpen)}
        <section class="starter" aria-label="Suggested shifts">
          {#each suggestions.slice(0, finderOpen || firstTime ? 3 : 1) as shift (shift.id)}
            <div>
              <span class="fit">{firstTimeJob(shift) ? 'First-time volunteers welcome' : 'Open shift'}</span>
              <strong>{publicTitle(shift)}</strong>
              <div>{raceCardLabels[eventDayForRole(shift, derivedRaceDates)] || 'Other dates'} · {formatDateCompact(shift)}</div>
              <div>{cardTimeLabel(shift)}{#if lengthNote(shift)}{' · '}{lengthNote(shift)}{/if}</div>
              <TimeQuestion question={openTimeQuestion(shift)} />
              <div>{flexibleRemote(shift) ? 'Remote' : `Meet at ${shift.location}`}</div>
              <p>Requirements · {shift.requirements}</p>
              {#if needsRoadRaceMarshals(shift) && /deliver lunch/i.test(shift.description)}<p>Lunch provided.</p>{/if}
              <button type="button" on:click={() => handleSignup(shift)}>Sign up<span class="visually-hidden"> for {publicTitle(shift)}</span></button>
              <details><summary>Shift details</summary>
                <p>{shift.description}</p>
                <ShiftQuestions role={shift} />
              </details>
            </div>
          {/each}
        </section>
      {:else if firstOpening}
        <div class="opening">
          <strong>Open shift · {publicTitle(firstOpening)}</strong>
          <div>{formatDateCompact(firstOpening)} · {cardTimeLabel(firstOpening)}{#if openTimeQuestion(firstOpening)} · {openTimeQuestion(firstOpening).label}{/if}</div>
          <button type="button" class="finder-toggle" on:click={() => showMoreInfo(firstOpening)}>View details and sign up</button>
        </div>
      {:else if !locationsOnly && !relatedOnly && (finderOpen || firstTime) && (groupedDomainsDisplay.length || topCriticalRoles.length)}
        <p role="status">No reviewed shifts match. Check the details on the shifts below.</p>
      {/if}
    </div>
  {/if}

  <div bind:this={raceSwitchAnchor}></div>
  <div class="race-switch" role="group" aria-label="Show shifts for">
    {#each raceSwitchOptions as option (option.value)}
      <button type="button" aria-label={option.value === 'all' ? undefined : option.name + ' ' + option.day + ' (' + option.value.toUpperCase() + ')'} class:selected={raceDayFilter === option.value} aria-pressed={raceDayFilter === option.value}
        on:click={() => chooseRace(option.value)}>
        <span class="race-switch-name">{option.name}</span>
        <span class="race-switch-day">{option.day}</span>
      </button>
    {/each}
  </div>

  <div class="quick-picks" role="group" aria-label="Quick filters">
    {#each quickPicks as pick (pick.id)}
      <button type="button" aria-pressed={pick.pressed} on:click={() => toggleQuickPick(pick.id)}>{pick.label}</button>
    {/each}
  </div>

  <div class="filters">
    <label id="event-day-filter" class="filter-field filter-race" class:expanded={showExtraFilters}>
      <span>Event day</span>
      <select value={raceDayFilter} on:change={event => selectFilter('day', event.currentTarget.value)}>
        <option value="all">All shifts</option>
        <option value="bhrr">{raceLabels.bhrr}</option>
        <option value="bsc">{raceLabels.bsc}</option>
        <option value="pre-race">Pre-race</option>
        <option value="post-race">Post-race</option>
      </select>
    </label>

    <label class="filter-field filter-search">
      <span>Search shifts</span>
      <input type="search" placeholder="Shift or volunteer name" bind:value={searchQuery} on:input={() => searchFrom(true)} />
    </label>

    <button
      type="button"
      class="filters-toggle"
      aria-expanded={showExtraFilters}
      aria-controls="event-day-filter extra-role-filters"
      on:click={() => { showExtraFilters = !showExtraFilters; }}
    >
      Filters{activeExtraFilters ? ` (${activeExtraFilters})` : ''}
      <span class="filter-chevron" aria-hidden="true"></span>
    </button>

    <div class="filter-extra" class:expanded={showExtraFilters} id="extra-role-filters">
      <label class="filter-field">
        <span>Sort by</span>
        <select bind:value={sortBy}>
          <option value="date">Date</option>
          <option value="name">Name</option>
          <option value="duration">Duration</option>
        </select>
      </label>

      <label class="filter-field">
        <span>Duration</span>
        <select value={filterDuration} on:change={event => selectFilter('duration', event.currentTarget.value)}>
          <option value="all">Any duration</option>
          <option value="1-or-less">1 hr or less</option>
          {#if filterDuration.startsWith('max-')}<option value={filterDuration}>{limitLabel(filterDuration)}</option>{/if}
          <option value="2-3">2–3 hrs</option>
          <option value="4-5">4–5 hrs</option>
          <option value="6-8">6–8 hrs</option>
          <option value="full-day">Full day</option>
        </select>
      </label>
    </div>
  </div>

  {#if detected.length && (includeVolunteerNames || !finderOpen)}
    <div class="detected" role="group" aria-label="Filters from search">
      {#each detected as choice}
        <button type="button" class="finder-toggle" aria-label={'Remove ' + choice.label} on:click={() => selectFilter(choice.key, defaults[choice.key])}>{choice.label} ×</button>
      {/each}
    </div>
  {/if}

  {#if loading}
    <div class="loading">Loading shifts…</div>
  {:else if error}
    <div class="error" role="alert">
      <p>{error}</p>
      <button type="button" class="btn btn-secondary" on:click={loadShiftList}>Try again</button>
    </div>
  {:else if upcomingRoles.length === 0}
    <div class="empty">
      <p>No shifts are open right now. Check back when the next race’s shifts are posted.</p>
    </div>
  {:else if groupedDomainsDisplay.length === 0 && topCriticalRoles.length === 0 && !fullRoles.length}
    <div class="empty">
      {#if filterDuration !== 'all' && remoteWithoutEstimate.length}
        <p role="status">{remoteWithoutEstimate.length} remote {remoteWithoutEstimate.length === 1 ? 'shift has' : 'shifts have'} no time estimate.</p>
        <button type="button" class="finder-toggle" on:click={() => selectFilter('duration', 'all')}>Show remote shifts without a time limit</button>
      {:else if finderOpen}
        <p role="status">No reviewed shifts match. Try another time or remove a filter.</p>
      {:else}
        <p>No shifts match these filters.</p>
      {/if}
      {#if relatedTeamIds.length}
        <button type="button" class="finder-toggle" on:click={() => { relatedTeamIds = []; }}>Show all open shifts with these filters</button>
      {/if}
      {#if jobCorrection}
        <button type="button" class="finder-toggle" on:click={correctJobSearch}>Search for {jobCorrection}</button>
      {/if}
      {#if firstTime && !(filterDuration !== 'all' && remoteWithoutEstimate.length)}<p>Try another race day or check the job guide for other ways to help.</p>{/if}
      <button type="button" class="btn btn-secondary" on:click={clearFilters}>Clear filters</button>
    </div>
  {:else}
    {@const totalOpenSpots = filteredRoles.reduce((sum, r) => sum + getRemainingSpots(r), 0)}
    {#if related.length || locationMatches.length}
      <p role="status">{locationsOnly ? 'Matches meeting location' : relatedOnly ? 'Related duties' : 'Matches job or volunteer'} · {filteredRoles.length} {filteredRoles.length === 1 ? 'shift' : 'shifts'}</p>
      {#if (locationsOnly || relatedOnly) && jobs.length}
        <button type="button" class="finder-toggle" on:click={() => { matchView = 'jobs'; }}>Show job and volunteer matches ({jobs.length})</button>
      {/if}
      {#if !relatedOnly && related.length}
        <button type="button" class="finder-toggle" on:click={() => { matchView = 'related'; }}>Related duties ({related.length})</button>
      {/if}
      {#if !locationsOnly && locationMatches.length}
        <button type="button" class="finder-toggle" on:click={() => { matchView = 'locations'; }}>Show meeting location matches ({locationMatches.length})</button>
      {/if}
    {/if}
    <div class="opportunities-summary">
      {#if homePreview && topCriticalRoles.length}
        <a class="all-shifts-link" href="#/volunteer">Browse all shifts</a>
      {/if}
      {#if isProspectiveVolunteer && !homePreview}
        {@const available = filteredRoles.length - fullRoles.length}
        <span>{available} available shift{available === 1 ? '' : 's'}</span>
        {#if fullRoles.length && available}
          <button type="button" class="finder-toggle" on:click={() => {
            showFull = true;
            document.querySelector('#full-shifts button')?.focus();
          }}>View {fullRoles.length} full shift{fullRoles.length === 1 ? '' : 's'}</button>
        {/if}
      {/if}
      {#if searchQuery.trim().toLowerCase() === 'remote' && filteredRoles.every(role => role.location?.trim().toLowerCase() === 'remote')}
        <span>{totalOpenSpots} remote opening{totalOpenSpots === 1 ? '' : 's'}</span>
      {:else}
      <span>{totalOpenSpots} total open spot{totalOpenSpots === 1 ? '' : 's'}</span>
      {/if}
      {#if searchQuery.trim() || period !== 'all' || filterDuration !== 'all' || confirmedOnly || firstTime || raceDayFilter !== 'all' || filterStatus !== 'all'}
        <button type="button" class="finder-toggle" on:click={clearFilters}>Clear filters</button>
      {/if}
    </div>

    {#if isProspectiveVolunteer && parsed.job && fullRoles.length && filteredRoles.length === fullRoles.length && openWithCurrentFilters.length}
      <p role="status">All shifts matching this search are full.</p>
      <button type="button" class="btn btn-secondary" on:click={browseAlternatives}>
        {similarTeams.length ? 'See similar open shifts' : 'Browse open shifts with these filters'}
      </button>
    {/if}
    {#if relatedTeamIds.length}
      <p role="status">Showing open shifts from the same {relatedTeamIds.length === 1 ? 'team' : 'teams'}.</p>
      <button type="button" class="finder-toggle" on:click={() => { relatedTeamIds = []; }}>Show all open shifts with these filters</button>
    {/if}
    {#if filterDuration !== 'all' && remoteWithoutEstimate.length}
      <p>{remoteWithoutEstimate.length} more remote {remoteWithoutEstimate.length === 1 ? 'shift has' : 'shifts have'} no time estimate.</p>
      <button type="button" class="finder-toggle" on:click={() => selectFilter('duration', 'all')}>Show remote shifts without a time limit</button>
    {/if}

    {#if isProspectiveVolunteer && topCriticalRoles.length > 0}
      <section class="critical-spotlight" aria-labelledby="critical-shifts-title">
        <h2 id="critical-shifts-title" class="domains-section-heading">Shifts that need people</h2>
        {#each criticalDayGroups as group (group.id)}
          <section class="critical-day-group" aria-labelledby={group.headingId}>
            <h3 id={group.headingId} class="critical-day-heading">
              {group.title}
            </h3>
            <div class="roles-grid critical-spotlight-grid">
          {#each group.roles as role, index (role.id)}
              {#if index > 0 && pending.has(role) && !pending.has(group.roles[index - 1])}
                <p class="pending-divider">Shifts with details to confirm</p>
              {/if}
              <ShiftCard {role} headingLevel={4} raceLabel={group.id === 'other' ? (raceCardLabels[eventDayForRole(role, derivedRaceDates)] || '') : ''}
                dateLabel={formatDateCompact(role)} timeLabel={cardTimeLabel(role)} estimateLabel={cardEstimateLabel(role)}
                meetingPoint={meetingPointFor(role, $meetingPoints, derivedRaceDates)} remainingSpots={getRemainingSpots(role)}
                criticalOpenSpots={getCriticalOpenSpots(role)} leaderName={assignedLeaderName(role, publicLeaders)} names={signedUpNames(role, staffRosters, publicNames)}
                status={getFillStatus(role)} isMine={mySignupRoleIds.has(role.id)} guide={jobGuide(role)}
                onSignup={handleSignup} onDetails={showMoreInfo} />
          {/each}
            </div>
            {#if group.allRoles.length > group.roles.length}
              <button type="button" class="show-whole-group" on:click={() => showWholeRaceGroup(group.id)}>
                Show all {group.allRoles.length} {group.title} priority shifts
              </button>
            {/if}
          </section>
        {/each}
        {#if websiteMessages?.opportunities_message}
          <p class="critical-spotlight-intro">{formatWebsiteMessage(websiteMessages.opportunities_message, websiteMessages.event_year)}</p>
        {/if}
      </section>
    {/if}

    {#if homePreview && topCriticalRoles.length > 0}
      <p class="browse-every-shift"><a href="#/volunteer">Browse every shift by team</a></p>
    {:else}
    {#if isProspectiveVolunteer && topCriticalRoles.length > 0 && groupedDomainsDisplay.length > 0}
      <h2 class="domains-section-heading">Browse by volunteer job</h2>
    {/if}

    <div class="domains-list">
      {#each displayGroups as domain (domain.id)}
        {@const full = domain.id === 'full'}
        {@const isExpanded = full ? showFull : !collapsedDomains.has(domain.id)}
        {@const whenLabel = domainWhenLabel(domain)}
        {@const photo = teamPhoto(domain.name)}
        <section class="domain-section" id={full ? 'full-shifts' : undefined}>
          {#if full}
            <button type="button" class="finder-toggle" aria-expanded={showFull} on:click={() => showFull = !showFull}>
              {showFull ? 'Hide' : 'Show'} {fullRoles.length} full shift{fullRoles.length === 1 ? '' : 's'}
            </button>
          {:else}
          <div 
            class="domain-header clickable" 
            on:click={() => toggleDomain(domain.id)}
            role="button"
            tabindex="0"
            aria-expanded={isExpanded}
            on:keydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleDomain(domain.id);
              }
            }}
          >
            <div class="domain-toggle">
              <span class="toggle-icon" aria-hidden="true"></span>
              <!-- Decorative here: the team name labels the row, and the Info window describes the photo. -->
              <picture class="team-photo">
                {#if photo.avif !== false}<source srcset={`${photo.src}.avif`} type="image/avif" />{/if}
                <img src={`${photo.src}.jpg`} alt="" width="96" height="72" loading="lazy" decoding="async"
                  style:object-position={photo.focus} />
              </picture>
              <div class="domain-info">
                <h2>{domain.name}</h2>
                {#if whenLabel}
                  <p class="domain-when">{whenLabel}</p>
                {/if}
                <p>Leader: {domain.leaderName}</p>
              </div>
            </div>
            <div class="domain-summary">
              <span>{domain.openSpots} open</span>
            </div>
          </div>

          {/if}
          {#if isExpanded}
            <div class="roles-grid">
              {#each domain.roles as role, index (role.id)}
                  {#if isProspectiveVolunteer && index > 0 && pending.has(role) && !pending.has(domain.roles[index - 1])}
                    <p class="pending-divider">Shifts with details to confirm</p>
                  {/if}
                  <ShiftCard {role} headingLevel={3} raceLabel={raceCardLabels[eventDayForRole(role, derivedRaceDates)] || ''}
                    dateLabel={formatDateCompact(role)} timeLabel={cardTimeLabel(role)} estimateLabel={cardEstimateLabel(role)}
                    meetingPoint={meetingPointFor(role, $meetingPoints, derivedRaceDates)} remainingSpots={getRemainingSpots(role)}
                    criticalOpenSpots={getCriticalOpenSpots(role)} leaderName={assignedLeaderName(role, publicLeaders)} names={signedUpNames(role, staffRosters, publicNames)}
                    status={getFillStatus(role)} isMine={mySignupRoleIds.has(role.id)} guide={jobGuide(role)}
                    onSignup={handleSignup} onDetails={showMoreInfo} />
              {/each}
            </div>
          {/if}
        </section>
      {/each}
    </div>
    {/if}
  {/if}
  <!-- Everyone gets this link, signed in or not. The homepage puts it here so the shifts start sooner. -->
  {#if embedded}
    <p class="jobs-link roles-index-link"><a href="https://berkeleyomnium.com/volunteer">See the jobs at each race on berkeleyomnium.com</a></p>
  {/if}
  <p class="jobs-link roles-index-link"><a href="#/roles">Duties, time commitment, and required checks</a></p>
  <slot name="before-stories" />
  <VolunteerStories />
</div>

{#if selectedRole}
  {@const status = getFillStatus(selectedRole)}
  {@const duration = calculateDuration(selectedRole.start_time, selectedRole.end_time)}
  {@const estimateLabel = cardEstimateLabel(selectedRole)}
  {@const timeQuestion = openTimeQuestion(selectedRole)}
  {@const isFull = selectedRole.positions_filled >= selectedRole.positions_total}
  {@const isOver = hasShiftEnded(selectedRole)}
  {@const domainMeta = getDomainMeta(selectedRole, publicLeaders)}
  {@const timeDisplay = extraCommitment(selectedRole) ? cardTimeLabel(selectedRole) : shiftHours(selectedRole) + (!estimateLabel && duration != null ? ` (${formatEstimateDuration(duration)})` : '')}
  
  <dialog
    class="modal-content"
    aria-labelledby="shift-info-title"
    use:modalDialog={{ onClose: closeModal }}
  >
      <button class="modal-close" on:click={closeModal} aria-label="Close">×</button>
      
      <picture class="shift-photo">
        {#if infoPhoto.avif !== false}<source srcset={`${infoPhoto.src}.avif`} type="image/avif" />{/if}
        <img src={`${infoPhoto.src}.jpg`} alt={infoPhoto.alt} width="1200" height="675" decoding="async"
          style:object-position={infoPhoto.focus} />
      </picture>
      <div class="modal-header">
        <h2 id="shift-info-title">{publicTitle(selectedRole)}</h2>
        <span class="status-badge {status.class}">{status.label}</span>
      </div>

      <div class="modal-body">
        <div class="modal-details">
          <div class="detail-row">
            <Icon name="calendar" />
            <div>
              <strong>Date</strong>
              <p>{formatDateForDisplay(selectedRole)}</p>
            </div>
          </div>
          
          <div class="detail-row">
            <Icon name="clock" />
            <div>
              <strong>Time</strong>
              <p>{timeDisplay}</p>
            </div>
          </div>

          {#if timeQuestion}
            <div class="detail-row">
              <Icon name="timer" />
              <div>
                <strong>Time needed</strong>
                <p>{timeQuestion.label}</p>
                <TimeQuestion question={timeQuestion} />
              </div>
            </div>
          {:else if estimateLabel}
            <div class="detail-row">
              <Icon name="timer" />
              <div>
                <strong>Est. duration</strong>
                <p>{estimateLabel}</p>
              </div>
            </div>
          {/if}

          {#if selectedRole.location}
            <div class="detail-row">
              <Icon name="pin" />
              <div>
                <strong>Location</strong>
                <p>{selectedRole.location}</p>
              </div>
            </div>
          {/if}
          <BhrrRegistrationPlace role={selectedRole} />

          {#if meetingPointFor(selectedRole, $meetingPoints, derivedRaceDates)}
            <div class="detail-row">
              <Icon name="meet" />
              <div>
                <strong>Meet at</strong>
                <p><MeetingPointText point={meetingPointFor(selectedRole, $meetingPoints, derivedRaceDates)} /></p>
              </div>
            </div>
          {/if}
          {#if reimbursesVehicleGas(selectedRole)}
            <div class="detail-row">
              <div>
                <p>{vehicleGasNote}</p>
              </div>
            </div>
          {/if}

          <CourseMarshalPlace role={selectedRole} />

          <div class="detail-row">
            <Icon name="people" />
            <div>
              <strong>Positions</strong>
              <p>{getRemainingSpots(selectedRole)} of {selectedRole.positions_total} spots open</p>
            </div>
          </div>

          <div class="detail-row">
            <Icon name="leader" />
            <div>
              <strong>Team</strong>
              <p>{domainMeta.name} • Leader: {domainMeta.leaderName}</p>
            </div>
          </div>
        </div>

        <ShiftVolunteerNames names={signedUpNames(selectedRole, staffRosters, publicNames)} confirmedCount={selectedRole.positions_filled} />

        <ShiftQuestions role={selectedRole} leaderName={assignedLeaderName(selectedRole, publicLeaders)} />
        {#if selectedRole.requirements}<p>Requirements · {selectedRole.requirements}</p>{/if}
        {#if selectedRole.description}
          <div class="description-section">
            <strong>Description</strong>
            <p>{selectedRole.description}</p>
          </div>
        {/if}
        <a class="job-guide" href={infoGuide.url}
          target={infoGuide.page ? undefined : '_blank'}
          rel={infoGuide.page ? undefined : 'noopener'}
          aria-label={infoGuide.page ? `What this job involves: ${infoGuide.job}` : (infoGuide.job ? `What this job involves: ${infoGuide.job}, on berkeleyomnium.com, opens in a new tab` : 'See all volunteer jobs on berkeleyomnium.com, opens in a new tab')}>
          {infoGuide.job ? 'What this job involves' : 'See all volunteer jobs'}{#if !infoGuide.page}<span aria-hidden="true"> ↗</span>{/if}
        </a>
      </div>

      <div class="modal-actions">
        <button
          class="btn btn-primary btn-large"
          on:click={() => handleSignup(selectedRole)}
          disabled={isFull || isOver}
        >
          {isOver ? 'This shift is over' : isFull ? 'This shift is full' : 'Sign up for this shift'}
        </button>
        
        <button
          class="btn btn-secondary"
          on:click={() => handleShare(selectedRole)}
        >
          Share this shift
        </button>

        <button
          class="btn btn-outline"
          on:click={() => copyRoleLink(selectedRole)}
        >
          Copy Link
        </button>
      </div>

      <div role="status">
        {#if copyMessage}
          <div class="copy-message">
            {copyMessage}
          </div>
        {/if}
      </div>
  </dialog>
{/if}

{#if showPiiModal && piiRole}
  <dialog
    class="modal-content pii-modal"
    aria-labelledby="shift-signup-title"
    use:modalDialog={{ onClose: closePiiModal, onDismiss: dismissPiiModal }}
  >
      <button class="modal-close" on:click={dismissPiiModal} aria-label="Close">×</button>
      <div class="modal-header">
        <h2 id="shift-signup-title">Sign up for {publicTitle(piiRole)}</h2>
      </div>
      {#if awaitingVerification}
        <div class="modal-body" role="status">
          <SignupSteps current={2} />
          <p>{formatDateCompact(piiRole)} · {cardTimeLabel(piiRole)}{#if lengthNote(piiRole)}{' · '}{lengthNote(piiRole)}{/if}</p>
          <p>Check your email for the link back to this shift. Follow it to complete the waiver and confirm your signup. If you’re under 18, ask a parent or guardian to sign the waiver. A spot has not been reserved.</p>
          <SignupRecovery email={piiForm.email} roleId={piiRole.id} edit={() => { awaitingVerification = false; piiError = ''; }} />
        </div>
      {:else}
      <div class="modal-body">
        <p>{formatDateCompact(piiRole)} · {cardTimeLabel(piiRole)}{#if lengthNote(piiRole)}{' · '}{lengthNote(piiRole)}{/if}</p>
        <TimeQuestion question={openTimeQuestion(piiRole)} />
        {#if piiRole.requirements}<p>Requirements · {piiRole.requirements}</p>{/if}
        <ShiftQuestions role={piiRole} leaderName={assignedLeaderName(piiRole, publicLeaders)} />
        <SignupSteps remote={flexibleRemote(piiRole)} />
          <p>No password needed.</p>
        <ReturningVolunteerLink roleId={piiRole.id} hasEdits={hasPiiEdits} submitting={piiSubmitting} />
        <div class="form-row">
          <div class="form-group">
            <label for="pii-first">First Name *</label>
            <input id="pii-first" type="text" bind:value={piiForm.first_name} placeholder="First name" disabled={piiSubmitting} required aria-invalid={piiInvalid === 'pii-first'} aria-describedby={piiInvalid === 'pii-first' ? 'pii-issue' : undefined} />
            {#if piiInvalid === 'pii-first'}<span id="pii-issue" role="alert" class="field-error">{piiError}</span>{/if}
          </div>
          <div class="form-group">
            <label for="pii-last">Last Name *</label>
            <input id="pii-last" type="text" bind:value={piiForm.last_name} placeholder="Last name" disabled={piiSubmitting} required aria-invalid={piiInvalid === 'pii-last'} aria-describedby={piiInvalid === 'pii-last' ? 'pii-issue' : undefined} />
            {#if piiInvalid === 'pii-last'}<span id="pii-issue" role="alert" class="field-error">{piiError}</span>{/if}
          </div>
        </div>
        <div class="form-group">
          <label for="pii-email">Email Address *</label>
          <input id="pii-email" type="email" bind:value={piiForm.email} placeholder="you@example.com" disabled={piiSubmitting} required aria-invalid={piiInvalid === 'pii-email'} aria-describedby={piiInvalid === 'pii-email' ? 'pii-issue' : undefined} />
            {#if piiInvalid === 'pii-email'}<span id="pii-issue" role="alert" class="field-error">{piiError}</span>{/if}
        </div>
        <div class="form-group">
          <label for="pii-phone">Phone Number (optional)</label>
          <input id="pii-phone" type="tel" bind:value={piiForm.phone} placeholder="(555) 123-4567" disabled={piiSubmitting} />
        </div>
        <EmergencyContactNotice />
        <div class="form-row">
          <div class="form-group">
            <label for="pii-emergency-name">Emergency Contact Name *</label>
            <input id="pii-emergency-name" type="text" bind:value={piiForm.emergency_contact_name} placeholder="Full name" disabled={piiSubmitting} required aria-invalid={piiInvalid === 'pii-emergency-name'} aria-describedby={piiInvalid === 'pii-emergency-name' ? 'pii-issue' : undefined} />
            {#if piiInvalid === 'pii-emergency-name'}<span id="pii-issue" role="alert" class="field-error">{piiError}</span>{/if}
          </div>
          <div class="form-group">
            <label for="pii-emergency-phone">Emergency Contact Phone *</label>
            <input id="pii-emergency-phone" type="tel" bind:value={piiForm.emergency_contact_phone} placeholder="(555) 123-4567" disabled={piiSubmitting} required aria-invalid={piiInvalid === 'pii-emergency-phone'} aria-describedby={piiInvalid === 'pii-emergency-phone' ? 'pii-issue' : undefined} />
            {#if piiInvalid === 'pii-emergency-phone'}<span id="pii-issue" role="alert" class="field-error">{piiError}</span>{/if}
          </div>
        </div>
        <div class="form-group">
          <label for="pii-affiliation">Team / Club Affiliation *</label>
          {#if $affiliations.some(option => option.name === 'N/A')}
            <small>No club membership needed. Choose “I’m volunteering independently” if you don’t belong to a team.</small>
          {/if}
          <select id="pii-affiliation" bind:value={piiForm.team_club_affiliation_id} disabled={piiSubmitting} required aria-invalid={piiInvalid === 'pii-affiliation'} aria-describedby={piiInvalid === 'pii-affiliation' ? 'pii-issue' : undefined}>
            <SignupAffiliations />
          </select>
            {#if piiInvalid === 'pii-affiliation'}<span id="pii-issue" role="alert" class="field-error">{piiError}</span>{/if}
        </div>

      </div>
      <div class="modal-actions">
        {#if piiError && !piiInvalid}<div class="alert alert-error" role="alert">{piiError}</div>{/if}
        <button type="button" class="btn btn-secondary" on:click={dismissPiiModal} disabled={piiSubmitting}>Cancel</button>
        <button type="button" class="btn btn-primary" on:click={submitPiiModal} disabled={piiSubmitting}>
          {piiSubmitting ? 'Continuing…' : 'Email me my signup link'}
        </button>
      </div>
      {/if}
  </dialog>
{/if}

<style>
  .pending-divider { grid-column: 1 / -1; font-weight: 600; margin: .5rem 0 0; }
  .field-error { color: var(--danger-text, var(--text-primary)); font-weight: 600; }
  .pii-modal [aria-invalid=true] { outline: 2px solid currentColor; }
  .pii-modal .modal-actions:has(.alert) { flex-wrap: wrap; }
  .pii-modal .alert { width: 100%; }

  .opening { margin: .65rem 0; line-height: 1.6; overflow-wrap: anywhere; }
  .starter { margin: .5rem 0 1rem; padding: .75rem 1rem; background: var(--bg-secondary); border-radius: var(--radius-md); }
  .finder-actions { display: flex; gap: .5rem; }
  @container (max-width: 30rem) {
    .finder-actions .finder-toggle { flex: 1; padding: .5rem; line-height: 1.25; }
  }
  .finder-toggle[aria-pressed="true"] { background: var(--primary-button-bg); color: white; }
  .finder-toggle { padding: .65rem; min-height: 44px; font: inherit; color: var(--primary-color); background: var(--bg-primary); border-radius: .5rem; border: 1px solid currentColor; cursor: pointer; }
  .preferences { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: .6rem; padding: .75rem 0; }
  .preferences select, .preferences input:not([type=checkbox]) { width: 100%; box-sizing: border-box; min-height: 44px; font: inherit; }
  .starter > div + div { border-top: 1px solid var(--border-color); padding-top: .65rem; }
  .starter p { margin: .3rem 0; }
  .starter { overflow-wrap: anywhere; line-height: 1.5; }
  .starter .fit { color: var(--primary-color); font-size: .9rem; font-weight: 600; }
  .starter strong { display: block; font-size: 1.125rem; margin: .25rem 0; }
  .starter button { margin: .65rem 0 .25rem; padding: .6rem 1.25rem; min-height: 44px; font: inherit; font-weight: 600; color: white; border: 0; border-radius: .5rem; background: var(--primary-button-bg); cursor: pointer; }
  .starter button:hover { box-shadow: var(--shadow-md); }
  .browse-roles {
    overflow-wrap: anywhere;
    container-type: inline-size;
    max-width: 1200px;
    margin: 0 auto;
  }

  .header {
    margin-bottom: 2rem;
  }

  .header h1 {
    margin: 0 0 0.5rem 0;
  }


  .job-guide {
    display: inline-block;
    margin-top: 0.5rem;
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

    .header .jobs-link {
    margin: 0.5rem 0 0;
    font-size: 1rem;
  }

  .jobs-link a {
    color: var(--primary-color);
    text-decoration: underline;
    text-underline-offset: 0.16em;
  }

  .jobs-link a:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .friend-shifts-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    font-weight: 600;
  }

  .roles-index-link {
    margin: 1.5rem 0 2rem;
  }

  .roles-index-link a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }

  .header.embedded {
    margin: 1.5rem 0 1rem;
  }

  .header.embedded h2 {
    font-size: 1.375rem;
    font-weight: 600;
    line-height: 1.2;
    margin: 0;
  }

  .header p {
    color: var(--text-muted);
    font-size: 1.1rem;
  }

  .race-switch {
    position: sticky;
    top: 0;
    z-index: 5;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    padding: 0.5rem 0;
    margin-bottom: 0.75rem;
    background: var(--bg-page);
  }

  .race-switch button {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.125rem;
    min-height: 52px;
    padding: 0.5rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    color: var(--text-primary);
    font: inherit;
    cursor: pointer;
    transition: background-color 0.2s ease, border-color 0.2s ease;
  }

  .race-switch button.selected {
    background: var(--primary-button-bg);
    border-color: var(--primary-button-bg);
    color: #fff;
  }

  .race-switch button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  @media (hover: hover) and (pointer: fine) {
    .race-switch button:not(.selected):hover {
      border-color: var(--primary-color);
    }
  }

  .race-switch-name {
    font-weight: 700;
    font-size: 1rem;
  }

  .race-switch-day {
    font-size: 0.8125rem;
  }

  .race-switch button:not(.selected) .race-switch-day {
    color: var(--text-muted);
  }

  /* Keep short shifts visible without horizontal scrolling on phones. */
  .quick-picks {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-bottom: 0.75rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .quick-picks button {
    flex: 0 0 auto;
    min-height: 40px;
    padding: 0.375rem 0.75rem;
    white-space: nowrap;
    border: 1px solid var(--border-color);
    border-radius: 999px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
    transition: background-color 0.2s ease, border-color 0.2s ease;
  }

  @media (max-width: 480px) {
    .quick-picks button { flex: 1 1 42%; min-height: 44px; white-space: normal; }
  }

  .quick-picks button[aria-pressed='true'] {
    background: var(--primary-button-bg);
    border-color: var(--primary-button-bg);
    color: #fff;
  }

  .quick-picks button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  @media (hover: hover) and (pointer: fine) {
    .quick-picks button[aria-pressed='false']:hover {
      border-color: var(--primary-color);
    }
  }

  .filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1.6fr)) repeat(2, minmax(0, 1fr));
    align-items: end;
    gap: 0.75rem;
    margin-bottom: 1.25rem;
  }

  .filter-field {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
    color: var(--text-muted);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .filter-field input,
  .filter-field select,
  .filters-toggle {
    min-width: 0;
    width: 100%;
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font-family: inherit;
    font-size: 1rem;
    line-height: 1.4;
    font-weight: 400;
  }

  .filter-field input::placeholder {
    color: var(--text-muted);
  }

  .filter-field input:focus-visible,
  .filter-field select:focus-visible,
  .filters-toggle:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .filter-extra {
    display: contents;
  }

  .filters-toggle {
    display: none;
  }

  .loading,
  .error,
  .empty {
    text-align: center;
    padding: 3rem;
    color: var(--text-secondary);
  }

  .empty .btn,
  .error .btn {
    flex: none;
    margin-top: 1rem;
    min-height: 44px;
    padding: 0.75rem 1.25rem;
  }

  .empty .btn:focus-visible,
  .error .btn:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .error {
    color: var(--danger-color);
  }

  .detected { display: flex; flex-wrap: wrap; gap: .5rem; margin-block: .5rem; }

  .all-shifts-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-right: 0.75rem;
    font-weight: 700;
  }

  .opportunities-summary {
    text-align: right;
    margin-bottom: 1rem;
    color: var(--text-muted);
    font-weight: 500;
  }

  .critical-spotlight {
    margin-bottom: 2.5rem;
  }

  .critical-spotlight-intro {
    white-space: pre-line;
    overflow-wrap: anywhere;
    margin: 0 0 1.25rem 0;
    padding: 1.25rem 1.35rem;
    background: var(--info-surface);
    border: 1px solid var(--info-border);
    border-radius: 10px;
    color: var(--info-text);
    font-size: 1.05rem;
    line-height: 1.55;
  }

  .critical-spotlight-grid {
    margin-top: 0;
  }

  .show-whole-group {
    margin-top: 1rem;
    min-height: 44px;
    padding: 0.5rem 1rem;
    border: 1px solid var(--primary-color);
    border-radius: 6px;
    background: transparent;
    color: var(--primary-color);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .browse-every-shift {
    margin: 2rem 0 0;
    font-size: 1.0625rem;
    font-weight: 600;
  }

  .critical-day-group + .critical-day-group {
    margin-top: 1.75rem;
  }

  .critical-day-heading {
    margin: 0.25rem 0 0.75rem;
    color: var(--text-primary);
    font-size: 1.15rem;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.25;
  }

  .domains-section-heading {
    margin: 1.75rem 0 0.35rem;
    font-size: 1.25rem;
    color: var(--text-primary);
    font-weight: 600;
  }

  .critical-spotlight .domains-section-heading {
    margin-top: 0;
  }

  .roles-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 1rem;
    margin-top: 1rem;
  }

  .domains-list {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .domain-section {
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 1rem;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
  }

  .domain-header {
    flex-wrap: wrap;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    padding: 0.5rem 0;
  }

  .domain-header.clickable {
    cursor: pointer;
    user-select: none;
    border-radius: 4px;
    transition: background-color 0.2s;
  }

  .domain-header.clickable:active {
    background: var(--bg-secondary);
  }

  @media (hover: hover) and (pointer: fine) {
    .domain-header.clickable:hover {
      background: var(--bg-secondary);
    }
  }

  .domain-header.clickable:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .domain-toggle {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex: 1 1 12rem;
    min-width: 0;
  }

  .toggle-icon {
    width: 0.55rem;
    height: 0.55rem;
    flex: none;
    margin: 0 0.25rem;
    border-right: 2px solid var(--text-secondary);
    border-bottom: 2px solid var(--text-secondary);
    transform: rotate(-45deg);
  }

  .domain-header[aria-expanded="true"] .toggle-icon {
    transform: rotate(45deg);
  }

  .toggle-icon, .filter-chevron {
    transition: none;
  }

  @media (prefers-reduced-motion: no-preference) {
    .toggle-icon, .filter-chevron {
      transition: transform 160ms ease-out;
    }
  }

  .team-photo img {
    display: block;
    width: 96px;
    height: 72px;
    object-fit: cover;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-secondary);
  }

  .team-photo {
    flex-shrink: 0;
  }

  .shift-photo img {
    display: block;
    width: 100%;
    height: auto;
    aspect-ratio: 16 / 9;
    object-fit: cover;
    border-radius: var(--radius-lg);
    background: var(--bg-secondary);
    margin-bottom: 1rem;
  }

  @media (max-width: 600px) {
    .team-photo img {
      width: 64px;
      height: 48px;
    }
  }

  .domain-info h2 {
    margin: 0;
    font-size: 1.1rem;
    color: var(--text-primary);
    font-weight: 600;
  }

  .domain-info p {
    margin: 0.25rem 0 0 0;
    color: var(--text-secondary);
    font-weight: 400;
    font-size: 0.9rem;
  }

  .domain-when {
    margin: 0.35rem 0 0;
    color: var(--text-primary);
    font-size: 1rem;
    font-weight: 600;
    line-height: 1.4;
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }

  .domain-summary {
    padding: 0.25rem 0.75rem;
    background: var(--info-surface);
    color: var(--info-text);
    border-radius: 999px;
    font-weight: 600;
    font-size: 0.85rem;
    white-space: nowrap;
  }










  .status-badge {
    padding: 0.25rem 0.75rem;
    border-radius: 20px;
    font-size: 0.85rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .status-badge.available {
    background: var(--success-surface);
    color: var(--success-text);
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

  .welcome {
    margin: 0 0 1.5rem;
    padding: 1rem 1.25rem;
    border-left: 4px solid var(--primary-color);
    border-radius: 8px;
    background: var(--bg-secondary);
  }

  .welcome p {
    margin: 0.25rem 0 0;
    color: var(--text-secondary);
    text-wrap: pretty;
  }

  .welcome .welcome-title {
    margin: 0;
    color: var(--text-primary);
    font-size: 1.15rem;
    font-weight: 700;
  }

  .welcome a {
    color: var(--primary-color);
    font-weight: 600;
  }

  .role-details {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-bottom: 1rem;
  }


  .detail {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.95rem;
    color: var(--text-muted);
  }




  .role-actions {
    display: flex;
    gap: 0.75rem;
    margin-top: 1rem;
  }


  .btn {
    flex: 1;
    padding: 0.75rem;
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
    .btn-secondary:hover {
      background: var(--bg-secondary);
    }
  }

  .btn-outline {
    padding: 0.75rem;
    border-radius: 6px;
    font-weight: 600;
    background: var(--bg-primary);
    color: var(--text-primary);
    border: 1px solid var(--input-border);
    cursor: pointer;
    transition: background 0.2s, border-color 0.2s;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-outline:hover {
      background: var(--bg-secondary);
      border-color: var(--input-border);
    }
  }

  .copy-message {
    margin-top: 0.5rem;
    padding: 0.75rem;
    background: var(--info-surface);
    color: var(--info-text);
    border-radius: 8px;
    font-size: 0.9rem;
    border: 1px solid var(--info-border);
  }

  /* Modal Styles */
  .modal-content {
    background: var(--bg-primary);
    border-radius: 16px;
    max-width: 600px;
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
    color: var(--text-primary);
    transition: background 0.2s;
    z-index: 1;
  }

  @media (hover: hover) and (pointer: fine) {
    .modal-close:hover {
      background: var(--bg-tertiary);
    }
  }

  .modal-close:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .modal-header {
    padding: 2rem 2rem 1rem 2rem;
    border-bottom: 1px solid var(--border-color);
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    padding-right: 4.75rem;
  }

  .modal-header h2 {
    margin: 0;
    color: var(--text-primary);
    font-size: 1.75rem;
    flex: 1;
  }

  .modal-body {
    padding: 2rem;
  }

  .modal-details {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    margin-bottom: 2rem;
  }

  .detail-row {
    display: flex;
    gap: 1rem;
    align-items: flex-start;
  }

  .detail-row :global(.icon) {
    width: 1.25rem;
    height: 1.25rem;
    margin-top: 0.1rem;
    color: var(--text-secondary);
  }

  .detail-row div {
    flex: 1;
  }

  .detail-row strong {
    display: block;
    color: var(--text-primary);
    margin-bottom: 0.25rem;
    font-size: 0.9rem;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .detail-row p {
    margin: 0;
    color: var(--text-muted);
    font-size: 1rem;
  }

  .description-section {
    background: var(--bg-secondary);
    padding: 1.5rem;
    border-radius: 8px;
    margin-top: 1.5rem;
  }

  .description-section strong {
    display: block;
    color: var(--text-primary);
    margin-bottom: 0.75rem;
    font-size: 0.9rem;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .description-section p {
    margin: 0;
    color: var(--text-muted);
    line-height: 1.6;
    font-size: 1rem;
  }

  .modal-actions {
    padding: 1.5rem 2rem 2rem 2rem;
    border-top: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  /* Scope display to the open state so it never overrides the closed dialog. */
  .pii-modal[open] {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .pii-modal .modal-header {
    flex-direction: column;
    flex-shrink: 0;
  }

  @media (max-width: 600px) {
    .pii-modal .modal-header h2 { font-size: 1.1rem; overflow-wrap: anywhere; max-height: 4.5em; overflow-y: auto; }
    .pii-modal .modal-body > p { margin: .3rem 0; }
  }

  @media (max-width: 360px) {
    .pii-modal .modal-body { padding: .75rem; line-height: 1.4; }
    .pii-modal .modal-header { padding: .75rem 4.25rem .75rem .75rem; }
  }

  .pii-modal .modal-body {
    scroll-padding-block: 1.5rem;
    overflow-y: auto;
    min-height: 0;
  }

  .modal-content:focus {
    outline: none;
  }

  .pii-modal .form-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  .pii-modal .form-group {
    margin-bottom: 1rem;
  }

  .pii-modal .form-group label {
    display: block;
    margin-bottom: 0.35rem;
    font-weight: 600;
    color: var(--text-primary);
    font-size: 0.9rem;
  }

  .pii-modal .form-group input,
  .pii-modal .form-group select {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    background-color: var(--bg-primary);
    color: var(--text-primary);
    font-size: 1rem;
  }

  .pii-modal .form-group input:focus-visible,
  .pii-modal .form-group select:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .pii-modal .form-group input:disabled,
  .pii-modal .form-group select:disabled {
    background-color: var(--bg-tertiary);
    cursor: not-allowed;
  }

  .pii-modal .alert {
    padding: 0.75rem 1rem;
    border-radius: 8px;
    margin-bottom: 1rem;
    font-size: 0.9rem;
  }

  .pii-modal .alert-error {
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
  }

  .pii-modal .modal-actions {
    flex-direction: row;
    justify-content: flex-end;
    flex-shrink: 0;
  }

  .pii-modal .modal-actions .btn:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .btn-large {
    padding: 1rem;
    font-size: 1.1rem;
  }

  @media (max-width: 768px) {
    .filters {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .header {
      margin-bottom: 1.25rem;
    }

    .filter-race,
    .filter-extra {
      grid-column: 1 / -1;
    }

    .opportunities-summary:has(.all-shifts-link) { margin-bottom: 0; }

    .opportunities-summary {
      margin-bottom: 0.5rem;
      text-align: left;
    }

    .critical-spotlight-intro {
      padding: 0.75rem 1rem;
      font-size: 0.9375rem;
      line-height: 1.5;
    }

    /* Search and Filters share a row. The race switch above already picks the race day. */
    .filter-race {
      order: 1;
    }

    .filter-extra {
      order: 2;
    }

    .filter-race:not(.expanded),
    .filter-extra {
      display: none;
    }

    .filter-extra.expanded {
      display: grid;
      gap: 0.75rem;
    }

    .filters-toggle {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.65rem;
      font-weight: 600;
      cursor: pointer;
    }

    .filters-toggle:active {
      background: var(--bg-tertiary);
    }

    .filter-chevron {
      display: block;
      width: 0.45rem;
      height: 0.45rem;
      border-right: 2px solid currentColor;
      border-bottom: 2px solid currentColor;
      transform: translateY(-0.125rem) rotate(45deg);
    }

    .filters-toggle[aria-expanded='true'] .filter-chevron {
      transform: translateY(0.125rem) rotate(225deg);
    }

    .domain-section {
      padding: 0.75rem;
    }

    .roles-grid {
      grid-template-columns: minmax(0, 1fr);
    }




    .modal-content {
      max-height: 95vh;
      margin: 0.5rem;
    }

    .modal-header {
      padding: 1.5rem 1.5rem 1rem 1.5rem;
      padding-right: 4.75rem;
    }

    .pii-modal .form-row {
      grid-template-columns: minmax(0, 1fr);
    }

    .pii-modal .modal-actions {
      flex-direction: row;
      flex-wrap: wrap;
      padding: .65rem 1rem;
      gap: .5rem;
    }

    .pii-modal .modal-actions .btn {
      width: auto;
      flex: 1 1 auto;
      padding: .65rem .5rem;
      min-height: 44px;
      white-space: normal;
    }

    .modal-header h2 {
      font-size: 1.5rem;
    }

    .modal-body {
      padding: 1.5rem;
    }

    .modal-actions {
      padding: 1rem 1.5rem 1.5rem 1.5rem;
    }
  }

  @container (max-width: 20rem) {
    .filters {
      grid-template-columns: minmax(0, 1fr);
    }

    .header h1 {
      font-size: 1.5rem;
    }

    .filter-field input, .filter-field select {
      padding-inline: 0.25rem;
    }

    .domain-section {
      padding: 0.5rem;
    }

    .domain-header {
      gap: 0.5rem;
    }

    .domain-toggle {
      flex-wrap: wrap;
    }

    .domain-summary {
      white-space: normal;
    }
  }

  @container (max-width: 16rem) {
    .race-switch {
      position: static;
      grid-template-columns: minmax(0, 1fr);
    }

    .quick-picks {
      flex-wrap: wrap;
    }

    .quick-picks button {
      max-width: 100%;
      white-space: normal;
    }
  }
</style>

