<script>
  import OpenMailButton from '../../lib/components/OpenMailButton.svelte';
  import { confirmDiscard } from '../../lib/stores/notifications';
  import VolunteerStories from '../../lib/components/VolunteerStories.svelte';
  import ShiftVolunteerNames from '../../lib/components/ShiftVolunteerNames.svelte';
  import { fetchPublicShiftNames } from '../../lib/shiftNameSharing';
  import { fetchPublicShiftLeaders, fetchStaffShiftRoster, isShiftStaff } from '../../lib/shiftRoster';
  import { onMount } from 'svelte';
  import { modalDialog } from '../../lib/actions/modalDialog';
  import { formatWebsiteMessage, loadPublishedWebsiteMessages } from '../../lib/websiteMessages';
  import { roles } from '../../lib/stores/roles';
  import ReturningVolunteerLink from '../../lib/components/ReturningVolunteerLink.svelte';
  import { auth } from '../../lib/stores/auth';
  import { push } from 'svelte-spa-router';
  import { getCriticalOpenSpots } from '../../lib/utils/criticalSpots';
  import { teamPhoto } from '../../lib/teamPhotos';
  import { jobGuide } from '../../lib/jobGuides';
  import { deriveRaceDatesByYear, raceCardLabels, raceEventDay } from '../../lib/raceDays';
  import { loadMeetingPoints, meetingPointFor, meetingPoints } from '../../lib/meetingPoints';
  import MeetingPointText from '../../lib/components/MeetingPointText.svelte';
  import { reimbursesVehicleGas, vehicleGasNote } from '../../lib/vehicleGas';
  import CourseMarshalPlace from '../../lib/components/CourseMarshalPlace.svelte';

  /** On the homepage the intro above already has the page heading and tagline. */
  export let embedded = false;
  import {
    formatTimeRange,
    calculateDuration,
    isFlexibleTime,
    formatEstimateDuration,
    formatRoleScheduleDate,
    getApproxDaysUntilScheduleEnd,
    getRoleScheduleSortTime,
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
  let sortBy = 'date';
  let filterStatus = 'all';
  const raceLabels = {
    bhrr: 'BHRR · Hills Road Race',
    bsc: 'BSC · Streets Criterium',
    other: 'Other days'
  };
  let raceDayFilter = 'all'; // 'all', 'bhrr', 'bsc', 'pre-race', 'post-race'
  // The big race buttons set the same filter as the Event day menu, which also has pre- and post-race.
  const raceSwitchOptions = [
    { value: 'all', name: 'All shifts', day: 'Both races' },
    { value: 'bhrr', name: 'BHRR', day: 'Sat · Road race' },
    { value: 'bsc', name: 'BSC', day: 'Sun · Criterium' },
  ];
  let raceSwitchAnchor;

  function chooseRace(value) {
    raceDayFilter = value;
    // The switch stays pinned while scrolling; bring the list back to its start after switching.
    if (raceSwitchAnchor && raceSwitchAnchor.getBoundingClientRect().top < 0) {
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      raceSwitchAnchor.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }
  let filterDuration = 'all'; // 'all', '1-or-less', '2-3', '4-5', '6-8', 'full-day'
  let showExtraFilters = false;
  // One-tap shortcuts for the most common choices. They set the same filters as the menus below.
  $: quickPicks = [
    { id: 'open', label: 'Open spots', pressed: filterStatus === 'available' },
    { id: 'urgent', label: 'Most needed', pressed: filterStatus === 'urgent' },
    { id: 'short', label: '1 hr or less', pressed: filterDuration === '1-or-less' },
  ];

  function toggleQuickPick(id) {
    if (id === 'open') filterStatus = filterStatus === 'available' ? 'all' : 'available';
    if (id === 'urgent') filterStatus = filterStatus === 'urgent' ? 'all' : 'urgent';
    if (id === 'short') filterDuration = filterDuration === '1-or-less' ? 'all' : '1-or-less';
  }
  $: activeExtraFilters = Number(filterDuration !== 'all');
  // The homepage shows a few shifts per race until the visitor searches, filters or asks for more.
  const homePreviewCount = 4;
  let expandedRaceGroups = new Set();
  $: homePreview = embedded && !searchQuery.trim() && filterStatus === 'all' && filterDuration === 'all';
  function showWholeRaceGroup(id) {
    expandedRaceGroups = new Set(expandedRaceGroups).add(id);
  }
  let selectedRole = null; // For modal
  $: infoPhoto = teamPhoto(selectedRole?.domain?.name, selectedRole?.name);
  $: infoGuide = jobGuide(selectedRole);
  let expandedDomains = new Set(); // Track which domains are expanded
  let domainsInitialized = false; // Track if we've initialized domains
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
  let piiError = '';
  let awaitingVerification = false;

  onMount(async () => {
    // ?race=bhrr or ?race=bsc opens the list on one race, e.g. from a signup confirmation.
    const linkedRace = new URLSearchParams(window.location.hash.split('?')[1] || '').get('race');
    if (raceSwitchOptions.some((option) => option.value === linkedRace)) raceDayFilter = linkedRace;

    if (!$auth.user) {
      void loadPublishedWebsiteMessages().then((messages) => { websiteMessages = messages; });
    }

    // Signed-in volunteers without an emergency contact can browse; the signup form asks for it.
    // Redirect to sign waiver if volunteer hasn't signed current waiver (e.g. admin-added volunteer)
    if ($auth.user && $auth.profile?.emergency_contact_name && $auth.profile?.role === 'volunteer') {
      try {
        const status = await waiverStore.checkWaiverStatus();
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
          if ($auth.user) {
            // Signed-in volunteers use the signup page, which asks for anything their profile lacks.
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

  function signedUpNames(role) {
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
    if (role.estimate_duration_hours != null && role.estimate_duration_hours > 0) {
      return Number(role.estimate_duration_hours);
    }
    return calculateDuration(role.start_time, role.end_time);
  }

  /** True if role's duration falls in the given bucket. */
  function roleMatchesDurationFilter(role, bucket) {
    if (bucket === 'all') return true;
    const hours = getRoleDurationHours(role);
    if (hours == null) return false;
    switch (bucket) {
      case '1-or-less': return hours <= 1;
      case '2-3': return hours > 1 && hours <= 3;
      case '4-5': return hours > 3 && hours <= 5;
      case '6-8': return hours > 5 && hours <= 8;
      case 'full-day': return hours > 8;
      default: return true;
    }
  }

  function getDomainMeta(role) {
    const domainName = role.domain?.name || 'General Opportunities';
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

  function getRemainingSpots(role) {
    return Math.max((role.positions_total || 0) - (role.positions_filled || 0), 0);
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
    const newSet = new Set(expandedDomains);
    if (newSet.has(domainId)) {
      newSet.delete(domainId);
    } else {
      newSet.add(domainId);
    }
    expandedDomains = newSet;
  }

  function clearFilters() {
    searchQuery = '';
    filterStatus = 'all';
    sortBy = 'date';
    raceDayFilter = 'all';
    filterDuration = 'all';
    showExtraFilters = false;
  }

  // Published dates win; seasons with none recorded use dates worked out from the shifts.
  $: derivedRaceDates = deriveRaceDatesByYear($roles);
  $: isProspectiveVolunteer = !$auth.user;

  $: isProspectiveVolunteer = !$auth.user;

  $: filteredRoles = $roles
    .filter(role => {
      // Search filter
      const query = searchQuery.trim().toLowerCase();
      if (query) {
        const matchesName = role.name.toLowerCase().includes(query);
        const matchesDescription = role.description?.toLowerCase().includes(query);
        const matchesLocation = role.location?.toLowerCase().includes(query);
        const matchesVolunteer = publicNames.get(role.id)?.some((name) => name.toLowerCase().includes(query));
        if (!matchesName && !matchesDescription && !matchesLocation && !matchesVolunteer) return false;
      }

      if (raceDayFilter !== 'all' && eventDayForRole(role, derivedRaceDates) !== raceDayFilter) return false;

      // Status filter
      const total = role.positions_total ?? 0;
      const filled = role.positions_filled ?? 0;
      if (filterStatus === 'available' && total > 0 && filled >= total) return false;
      if (filterStatus === 'urgent') {
        const percentage = total > 0 ? (filled / total) * 100 : 0;
        const daysUntil = getApproxDaysUntilScheduleEnd(role);
        if (percentage >= 50 || daysUntil > 7) return false;
      }

      // Duration filter
      if (!roleMatchesDurationFilter(role, filterDuration)) return false;

      return true;
    })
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
        const durationA = calculateDuration(a.start_time, a.end_time);
        const durationB = calculateDuration(b.start_time, b.end_time);
        const da = durationA ?? Infinity;
        const db = durationB ?? Infinity;
        return da - db;
      }
      if (sortBy === 'name') {
        return (a.name || '').localeCompare(b.name || '');
      }
      return 0;
    });

  $: groupedDomains = (() => {
    const map = new Map();
    filteredRoles.forEach(role => {
      const domainId = role.domain?.id || `general-${role.direct_leader?.id || 'unassigned'}`;
      const meta = getDomainMeta(role);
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
        roles: isProspectiveVolunteer ? domainEntry.roles.toSorted(compareRolesForDomain) : domainEntry.roles
      }))
      .filter((domainEntry) => !isProspectiveVolunteer || domainEntry.openSpots > 0)
      .sort((a, b) => {
        if (isProspectiveVolunteer) {
          const criticalDomainCompare = Number(hasOpenCriticalRole(b)) - Number(hasOpenCriticalRole(a));
          if (criticalDomainCompare !== 0) return criticalDomainCompare;
          return a.name.localeCompare(b.name);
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
  $: criticalDayGroups = isProspectiveVolunteer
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
              && getCriticalOpenSpots(role) > 0
              && getRemainingSpots(role) > 0
            ))
            .toSorted(compareCriticalDayRoles)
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

  // Initialize domains as closed by default (only once; after groupedDomainsDisplay exists)
  $: if (groupedDomainsDisplay && groupedDomainsDisplay.length > 0 && !domainsInitialized) {
    expandedDomains = new Set();
    domainsInitialized = true;
  }

  function handleSignup(roleOrId) {
    const role = typeof roleOrId === 'object' ? roleOrId : $roles.find((r) => r.id === roleOrId);
    if (!$auth.user) {
      if (!showPiiModal && !selectedRole) captureFocus();
      piiRole = role;
      piiForm = { ...emptyPiiForm };
      piiError = '';
      awaitingVerification = false;
      showPiiModal = true;
      affiliations.fetchAffiliations().catch(() => {});
      return;
    }
    push(`/signup/${role?.id || roleOrId}`);
  }

  async function dismissPiiModal() {
    if (piiSubmitting) return;
    const hasEdits = !awaitingVerification && Object.keys(emptyPiiForm)
      .some((key) => piiForm[key] !== emptyPiiForm[key]);
    if (!hasEdits || await confirmDiscard()) closePiiModal();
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
    if (!f.first_name?.trim() || !f.last_name?.trim() || !f.email?.trim()) {
      piiError = 'First name, last name, and email are required.';
      return;
    }
    if (!f.team_club_affiliation_id?.trim()) {
      piiError = 'Please select a team or club affiliation.';
      return;
    }
    if (!f.emergency_contact_name?.trim() || !f.emergency_contact_phone?.trim()) {
      piiError = 'Add an emergency contact name and phone. We use them on race day.';
      return;
    }
    if (!piiRole) {
      piiError = 'No shift selected.';
      return;
    }
    const signupRoleId = piiRole.id;
    piiSubmitting = true;
    piiError = '';
    awaitingVerification = false;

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
        awaitingVerification = true;
        return;
      }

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
        title: role.name,
        text: `Sign up to volunteer: ${role.name}`,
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

</script>

<div class="browse-roles">
  <div class="header" class:embedded>
    {#if embedded}
      <h2 id="homepage-volunteer-shifts" tabindex="-1">Volunteer shifts</h2>
    {:else}
      <h1>Volunteer shifts</h1>
      <p>Find a shift that fits your schedule.</p>
      <p class="jobs-link"><a class="friend-shifts-link" href="#/volunteer/friends">Find a friend’s shift</a></p>
    {/if}
    <!-- Shown to everyone, signed in or not, on the homepage and on /volunteer. -->
    <p class="jobs-link"><a href="https://berkeleyomnium.com/volunteer">See the jobs at each race on berkeleyomnium.com</a></p>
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

  <div bind:this={raceSwitchAnchor}></div>
  <div class="race-switch" role="group" aria-label="Show shifts for">
    {#each raceSwitchOptions as option (option.value)}
      <button type="button" class:selected={raceDayFilter === option.value} aria-pressed={raceDayFilter === option.value}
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
    <label class="filter-field filter-race">
      <span>Event day</span>
      <select bind:value={raceDayFilter}>
        <option value="all">All shifts</option>
        <option value="bhrr">{raceLabels.bhrr}</option>
        <option value="bsc">{raceLabels.bsc}</option>
        <option value="pre-race">Pre-race</option>
        <option value="post-race">Post-race</option>
      </select>
    </label>

    <label class="filter-field filter-search">
      <span>Search shifts</span>
      <input type="search" placeholder="Shift or volunteer name" bind:value={searchQuery} />
    </label>

    <button
      type="button"
      class="filters-toggle"
      aria-expanded={showExtraFilters}
      aria-controls="extra-role-filters"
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
        <select bind:value={filterDuration}>
          <option value="all">Any duration</option>
          <option value="1-or-less">1 hr or less</option>
          <option value="2-3">2–3 hrs</option>
          <option value="4-5">4–5 hrs</option>
          <option value="6-8">6–8 hrs</option>
          <option value="full-day">Full day</option>
        </select>
      </label>
    </div>
  </div>

  {#if loading}
    <div class="loading">Loading shifts…</div>
  {:else if error}
    <div class="error" role="alert">
      <p>{error}</p>
      <button type="button" class="btn btn-secondary" on:click={loadShiftList}>Try again</button>
    </div>
  {:else if groupedDomainsDisplay.length === 0 && topCriticalRoles.length === 0}
    <div class="empty">
      <p>No shifts match these filters.</p>
      <button type="button" class="btn btn-secondary" on:click={clearFilters}>Clear filters</button>
    </div>
  {:else}
    {@const totalOpenSpots = filteredRoles.reduce((sum, r) => sum + getRemainingSpots(r), 0)}
    <div class="opportunities-summary">
      <span>{totalOpenSpots} total open spot{totalOpenSpots === 1 ? '' : 's'}</span>
    </div>

    {#if isProspectiveVolunteer && topCriticalRoles.length > 0}
      <section class="critical-spotlight" aria-labelledby="critical-shifts-title">
        <h2 id="critical-shifts-title" class="domains-section-heading">Shifts that need people</h2>
        {#if websiteMessages?.opportunities_message}
          <p class="critical-spotlight-intro">{formatWebsiteMessage(websiteMessages.opportunities_message, websiteMessages.event_year)}</p>
        {/if}
        {#each criticalDayGroups as group (group.id)}
          <section class="critical-day-group" aria-labelledby={group.headingId}>
            <h3 id={group.headingId} class="critical-day-heading">
              {group.title}
            </h3>
            <div class="roles-grid critical-spotlight-grid">
          {#each group.roles as role (role.id)}
            {@const status = getFillStatus(role)}
            {@const duration = calculateDuration(role.start_time, role.end_time)}
            {@const showEstimate = formatEstimateDuration(role.estimate_duration_hours) !== '—'}
            {@const isFull = role.positions_filled >= role.positions_total}
            {@const criticalOpenSpots = getCriticalOpenSpots(role)}
            {@const guide = jobGuide(role)}
            {@const eventDay = eventDayForRole(role, derivedRaceDates)}
            {@const isMine = mySignupRoleIds.has(role.id)}

            <div class="role-card compact">
              <div class="role-main">
                <div class="role-title-row">
                  <h4>
                    {#if criticalOpenSpots > 0}
                      <span class="critical-icon" aria-hidden="true">⚠</span>
                    {/if}
                    {role.name}
                  </h4>
                  {#if isMine}
                    <span class="status-badge mine">You're signed up</span>
                  {:else}
                    <span class="status-badge {status.class}">{status.label}</span>
                  {/if}
                </div>

                <div class="role-details-compact">
                  {#if raceCardLabels[eventDay]}
                    <div class="detail-inline race-line">
                      <span class="icon" aria-hidden="true">🏁</span>
                      <span>{raceCardLabels[eventDay]}</span>
                    </div>
                  {/if}

                  <div class="detail-inline">
                    <span class="icon" aria-hidden="true">📅</span>
                    <span>{formatDateCompact(role)}</span>
                  </div>

                  <div class="detail-inline">
                    <span class="icon" aria-hidden="true">🕐</span>
                    <span>{formatTimeRange(role)}{#if !showEstimate && duration != null} (~{duration}h){/if}</span>
                  </div>

                  {#if showEstimate}
                    <div class="detail-inline">
                      <span class="icon" aria-hidden="true">⏱</span>
                      <span>Est. {formatEstimateDuration(role.estimate_duration_hours)}</span>
                    </div>
                  {/if}

                  {#if role.location}
                    <div class="detail-inline">
                      <span class="icon" aria-hidden="true">📍</span>
                      <span>{role.location}</span>
                    </div>
                  {/if}

                  {#if meetingPointFor(role, $meetingPoints, derivedRaceDates)}
                    <div class="detail-inline">
                      <span class="icon" aria-hidden="true">🚩</span>
                      <span>Meet at: <MeetingPointText point={meetingPointFor(role, $meetingPoints, derivedRaceDates)} /></span>
                    </div>
                  {/if}
                  {#if reimbursesVehicleGas(role)}
                    <div class="detail-inline">
                      <span>{vehicleGasNote}</span>
                    </div>
                  {/if}

                  <CourseMarshalPlace {role} compact />

                  <div class="detail-inline">
                    <span class="icon" aria-hidden="true">👥</span>
                    <span>{getRemainingSpots(role)} of {role.positions_total} spots open</span>
                  </div>

                  {#if criticalOpenSpots > 0}
                    <div class="detail-inline critical-detail">
                      <span class="icon" aria-hidden="true">⚠</span>
                      <span>{criticalOpenSpots} critical spot{criticalOpenSpots === 1 ? '' : 's'} still needed</span>
                    </div>
                  {/if}
                </div>
                <div class="detail-inline">
                  <span class="icon" aria-hidden="true">★</span>
                  <span>Leader: {getDomainMeta(role).leaderName}</span>
                </div>
                <ShiftVolunteerNames names={signedUpNames(role)} confirmedCount={role.positions_filled} compact />
                <a class="job-guide" href={guide.url}
                  target={guide.page ? undefined : '_blank'}
                  rel={guide.page ? undefined : 'noopener'}
                  aria-label={guide.page ? `What this job involves: ${guide.job}` : (guide.job ? `What this job involves: ${guide.job}, on berkeleyomnium.com, opens in a new tab` : 'See all volunteer jobs on berkeleyomnium.com, opens in a new tab')}>
                  {guide.job ? 'What this job involves' : 'See all volunteer jobs'}{#if !guide.page}<span aria-hidden="true"> ↗</span>{/if}
                </a>
              </div>

              <div class="role-actions-compact">
                {#if isMine}
                  <a class="btn btn-secondary btn-compact" href="#/signup/{role.id}" aria-label={`Your shift: ${role.name}`}>Your shift</a>
                {:else}
                  <button
                    class="btn btn-primary btn-compact"
                    on:click={() => handleSignup(role)}
                    disabled={isFull}
                  >
                    {isFull ? 'Full' : 'Sign Up'}
                  </button>
                {/if}

                <button
                  class="btn btn-secondary btn-compact"
                  on:click={() => showMoreInfo(role)}
                  title="View full details"
                >
                  Info
                </button>
              </div>
            </div>
          {/each}
            </div>
            {#if group.allRoles.length > group.roles.length}
              <button type="button" class="show-whole-group" on:click={() => showWholeRaceGroup(group.id)}>
                Show all {group.allRoles.length} {group.title} shifts
              </button>
            {/if}
          </section>
        {/each}
      </section>
    {/if}

    {#if homePreview && topCriticalRoles.length > 0}
      <p class="browse-every-shift"><a href="#/volunteer">Browse every shift by team</a></p>
    {:else}
    {#if isProspectiveVolunteer && topCriticalRoles.length > 0 && groupedDomainsDisplay.length > 0}
      <h2 class="domains-section-heading">Browse by team</h2>
      <p class="domains-section-lead">Expand a team to see more shifts and sign up.</p>
    {/if}

    <div class="domains-list">
      {#each groupedDomainsDisplay as domain (domain.id)}
        {@const isExpanded = expandedDomains.has(domain.id)}
        {@const whenLabel = domainWhenLabel(domain)}
        {@const photo = teamPhoto(domain.name)}
        <section class="domain-section">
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
              <span class="toggle-icon" aria-hidden="true">{isExpanded ? '▼' : '►'}</span>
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

          {#if isExpanded}
            <div class="roles-grid">
              {#each domain.roles as role (role.id)}
                {@const status = getFillStatus(role)}
                {@const duration = calculateDuration(role.start_time, role.end_time)}
                {@const showEstimate = formatEstimateDuration(role.estimate_duration_hours) !== '—'}
                {@const isFull = role.positions_filled >= role.positions_total}
                {@const criticalOpenSpots = getCriticalOpenSpots(role)}
                {@const guide = jobGuide(role)}
                {@const eventDay = eventDayForRole(role, derivedRaceDates)}
                {@const isMine = mySignupRoleIds.has(role.id)}

                <div class="role-card compact">
                  <div class="role-main">
                    <div class="role-title-row">
                      <h3>
                        {#if criticalOpenSpots > 0}
                          <span class="critical-icon" aria-hidden="true">⚠</span>
                        {/if}
                        {role.name}
                      </h3>
                      {#if isMine}
                        <span class="status-badge mine">You're signed up</span>
                      {:else}
                        <span class="status-badge {status.class}">{status.label}</span>
                      {/if}
                    </div>

                    <div class="role-details-compact">
                      {#if raceCardLabels[eventDay]}
                        <div class="detail-inline race-line">
                          <span class="icon" aria-hidden="true">🏁</span>
                          <span>{raceCardLabels[eventDay]}</span>
                        </div>
                      {/if}

                      <div class="detail-inline">
                        <span class="icon" aria-hidden="true">📅</span>
                        <span>{formatDateCompact(role)}</span>
                      </div>
                      
                      <div class="detail-inline">
                        <span class="icon" aria-hidden="true">🕐</span>
                        <span>{formatTimeRange(role)}{#if !showEstimate && duration != null} (~{duration}h){/if}</span>
                      </div>

                      {#if showEstimate}
                        <div class="detail-inline">
                          <span class="icon" aria-hidden="true">⏱</span>
                          <span>Est. {formatEstimateDuration(role.estimate_duration_hours)}</span>
                        </div>
                      {/if}

                      {#if role.location}
                        <div class="detail-inline">
                          <span class="icon" aria-hidden="true">📍</span>
                          <span>{role.location}</span>
                        </div>
                      {/if}
                      {#if meetingPointFor(role, $meetingPoints, derivedRaceDates)}
                        <div class="detail-inline">
                          <span class="icon" aria-hidden="true">🚩</span>
                          <span>Meet at: <MeetingPointText point={meetingPointFor(role, $meetingPoints, derivedRaceDates)} /></span>
                        </div>
                      {/if}
                      {#if reimbursesVehicleGas(role)}
                        <div class="detail-inline">
                          <span>{vehicleGasNote}</span>
                        </div>
                      {/if}

                      <CourseMarshalPlace {role} compact />

                      <div class="detail-inline">
                        <span class="icon" aria-hidden="true">👥</span>
                        <span>{getRemainingSpots(role)} of {role.positions_total} spots open</span>
                      </div>

                      {#if criticalOpenSpots > 0}
                        <div class="detail-inline critical-detail">
                          <span class="icon" aria-hidden="true">⚠</span>
                          <span>{criticalOpenSpots} critical spot{criticalOpenSpots === 1 ? '' : 's'} still needed</span>
                        </div>
                      {/if}
                    </div>
                    <div class="detail-inline">
                      <span class="icon" aria-hidden="true">★</span>
                      <span>Leader: {getDomainMeta(role).leaderName}</span>
                    </div>
                    <ShiftVolunteerNames names={signedUpNames(role)} confirmedCount={role.positions_filled} compact />
                    <a class="job-guide" href={guide.url}
                      target={guide.page ? undefined : '_blank'}
                      rel={guide.page ? undefined : 'noopener'}
                      aria-label={guide.page ? `What this job involves: ${guide.job}` : (guide.job ? `What this job involves: ${guide.job}, on berkeleyomnium.com, opens in a new tab` : 'See all volunteer jobs on berkeleyomnium.com, opens in a new tab')}>
                      {guide.job ? 'What this job involves' : 'See all volunteer jobs'}{#if !guide.page}<span aria-hidden="true"> ↗</span>{/if}
                    </a>
                  </div>

                  <div class="role-actions-compact">
                    {#if isMine}
                      <a class="btn btn-secondary btn-compact" href="#/signup/{role.id}" aria-label={`Your shift: ${role.name}`}>Your shift</a>
                    {:else}
                      <button
                        class="btn btn-primary btn-compact"
                        on:click={() => handleSignup(role)}
                        disabled={isFull}
                      >
                        {isFull ? 'Full' : 'Sign Up'}
                      </button>
                    {/if}
                    
                    <button
                      class="btn btn-secondary btn-compact"
                      on:click={() => showMoreInfo(role)}
                      title="View full details"
                    >
                      Info
                    </button>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </section>
      {/each}
    </div>
    {/if}
  {/if}
  <p class="jobs-link roles-index-link"><a href="#/roles">Duties, time commitment, and required checks</a></p>
  <slot name="before-stories" />
  <VolunteerStories />
</div>

{#if selectedRole}
  {@const status = getFillStatus(selectedRole)}
  {@const duration = calculateDuration(selectedRole.start_time, selectedRole.end_time)}
  {@const estimateLabel = formatEstimateDuration(selectedRole.estimate_duration_hours)}
  {@const isFull = selectedRole.positions_filled >= selectedRole.positions_total}
  {@const domainMeta = getDomainMeta(selectedRole)}
  {@const timeDisplay = formatTimeRange(selectedRole) + (estimateLabel === '—' && duration != null ? ` (${duration}h)` : '')}
  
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
        <h2 id="shift-info-title">{selectedRole.name}</h2>
        <span class="status-badge {status.class}">{status.label}</span>
      </div>

      <div class="modal-body">
        <div class="modal-details">
          <div class="detail-row">
            <span class="icon" aria-hidden="true">📅</span>
            <div>
              <strong>Date</strong>
              <p>{formatDateForDisplay(selectedRole)}</p>
            </div>
          </div>
          
          <div class="detail-row">
            <span class="icon" aria-hidden="true">🕐</span>
            <div>
              <strong>Time</strong>
              <p>{timeDisplay}</p>
            </div>
          </div>

          <div class="detail-row">
            <span class="icon" aria-hidden="true">⏱</span>
            <div>
              <strong>Est. duration</strong>
              <p>{estimateLabel}</p>
            </div>
          </div>

          {#if selectedRole.location}
            <div class="detail-row">
              <span class="icon" aria-hidden="true">📍</span>
              <div>
                <strong>Location</strong>
                <p>{selectedRole.location}</p>
              </div>
            </div>
          {/if}

          {#if meetingPointFor(selectedRole, $meetingPoints, derivedRaceDates)}
            <div class="detail-row">
              <span class="icon" aria-hidden="true">🚩</span>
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
            <span class="icon" aria-hidden="true">👥</span>
            <div>
              <strong>Positions</strong>
              <p>{getRemainingSpots(selectedRole)} of {selectedRole.positions_total} spots open</p>
            </div>
          </div>

          <div class="detail-row">
            <span class="icon" aria-hidden="true">🤝</span>
            <div>
              <strong>Team</strong>
              <p>{domainMeta.name} • Leader: {domainMeta.leaderName}</p>
            </div>
          </div>
        </div>

        <ShiftVolunteerNames names={signedUpNames(selectedRole)} confirmedCount={selectedRole.positions_filled} />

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
          disabled={isFull}
        >
          {isFull ? 'This shift is full' : 'Sign up for this shift'}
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
        <h2 id="shift-signup-title">Sign up for {piiRole.name}</h2>
        {#if !awaitingVerification}
          <p class="modal-subtitle">New volunteers may need to verify their email before signing the waiver. If you’re under 18, a parent or guardian must sign. We’ll show a confirmation when your spot is reserved.</p>
        {/if}
      </div>
      {#if awaitingVerification}
        <div class="modal-body" role="status">
          <p>Check your email for the link back to this shift. Follow it to complete the waiver and confirm your signup. If you’re under 18, ask a parent or guardian to sign the waiver. A spot has not been reserved.</p>
          <OpenMailButton email={piiForm.email} />
        </div>
      {:else}
      <div class="modal-body">
        <ReturningVolunteerLink roleId={piiRole.id} />
        {#if piiError}
          <div class="alert alert-error">{piiError}</div>
        {/if}
        <div class="form-row">
          <div class="form-group">
            <label for="pii-first">First Name *</label>
            <input id="pii-first" type="text" bind:value={piiForm.first_name} placeholder="First name" disabled={piiSubmitting} />
          </div>
          <div class="form-group">
            <label for="pii-last">Last Name *</label>
            <input id="pii-last" type="text" bind:value={piiForm.last_name} placeholder="Last name" disabled={piiSubmitting} />
          </div>
        </div>
        <div class="form-group">
          <label for="pii-email">Email Address *</label>
          <input id="pii-email" type="email" bind:value={piiForm.email} placeholder="you@example.com" disabled={piiSubmitting} />
        </div>
        <div class="form-group">
          <label for="pii-phone">Phone Number (optional)</label>
          <input id="pii-phone" type="tel" bind:value={piiForm.phone} placeholder="(555) 123-4567" disabled={piiSubmitting} />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="pii-emergency-name">Emergency Contact Name *</label>
            <input id="pii-emergency-name" type="text" bind:value={piiForm.emergency_contact_name} placeholder="Full name" disabled={piiSubmitting} required />
          </div>
          <div class="form-group">
            <label for="pii-emergency-phone">Emergency Contact Phone *</label>
            <input id="pii-emergency-phone" type="tel" bind:value={piiForm.emergency_contact_phone} placeholder="(555) 123-4567" disabled={piiSubmitting} required />
          </div>
        </div>
        <div class="form-group">
          <label for="pii-affiliation">Team / Club Affiliation *</label>
          <select id="pii-affiliation" bind:value={piiForm.team_club_affiliation_id} disabled={piiSubmitting} required>
            <option value="">-- Select team or club --</option>
            {#each $affiliations as aff (aff.id)}
              <option value={aff.id}>{aff.name}</option>
            {/each}
          </select>
        </div>

      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" on:click={dismissPiiModal} disabled={piiSubmitting}>Cancel</button>
        <button type="button" class="btn btn-primary" on:click={submitPiiModal} disabled={piiSubmitting}>
          {piiSubmitting ? 'Continuing…' : 'Continue signup'}
        </button>
      </div>
      {/if}
  </dialog>
{/if}

<style>
  .browse-roles {
    max-width: 1200px;
    margin: 0 auto;
  }

  .header {
    margin-bottom: 2rem;
  }

  .header h1 {
    margin: 0 0 0.5rem 0;
  }

  .race-line {
    font-weight: 600;
    color: var(--text-primary);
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

  /* One row on phones so the shift list doesn't move further down; it scrolls sideways if it must. */
  .quick-picks {
    display: flex;
    gap: 0.5rem;
    margin-bottom: 0.75rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .quick-picks button {
    flex: none;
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

  .domains-section-lead {
    margin: 0 0 1rem 0;
    color: var(--text-secondary);
    font-size: 0.95rem;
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

  .domain-header.clickable:hover,
  .domain-header.clickable:active {
    background: var(--bg-secondary);
  }

  .domain-header.clickable:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .domain-toggle {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex: 1;
  }

  .toggle-icon {
    font-size: 0.75rem;
    color: var(--text-secondary);
    min-width: 1rem;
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

  .role-card.compact {
    background: var(--bg-secondary);
    border: 1px solid var(--border-color);
    border-radius: 6px;
    padding: 1rem;
    transition: transform 0.2s, box-shadow 0.2s;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
  }

  .role-card.compact:hover {
    transform: translateY(-1px);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    border-color: var(--primary-color);
  }

  .role-main {
    flex: 1;
    min-width: 0;
  }

  .role-title-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.75rem;
    margin-bottom: 0.5rem;
  }

  .role-title-row h3,
  .role-title-row h4 {
    margin: 0;
    color: var(--text-primary);
    font-size: 1rem;
    font-weight: 600;
    flex: 1;
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

  .critical-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--danger-color);
    font-size: 0.85rem;
    line-height: 1;
  }

  .role-meta {
    margin-top: 0.35rem;
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    font-size: 0.9rem;
    color: var(--text-secondary);
  }

  .role-meta-label {
    text-transform: uppercase;
    font-weight: 600;
    letter-spacing: 0.06em;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .role-meta-value {
    font-weight: 600;
    color: var(--text-primary);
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

  .role-details-compact {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .detail {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.95rem;
    color: var(--text-muted);
  }

  .detail-inline {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.85rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  .detail-inline.critical-detail {
    color: var(--danger-text);
    font-weight: 600;
  }

  .icon {
    font-size: 1rem;
    flex-shrink: 0;
  }

  .detail-inline .icon {
    font-size: 0.9rem;
  }

  .role-actions {
    display: flex;
    gap: 0.75rem;
    margin-top: 1rem;
  }

  .role-actions-compact {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    flex-shrink: 0;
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

  .btn-compact {
    padding: 0.5rem 0.75rem;
    font-size: 0.875rem;
    white-space: nowrap;
    min-width: 70px;
  }

  .role-actions-compact .btn {
    flex: none;
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: white;
  }

  .btn-primary:hover:not(:disabled) {
    background: #0056b3;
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

  .btn-secondary:hover {
    background: var(--bg-secondary);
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

  .btn-outline:hover {
    background: var(--bg-secondary);
    border-color: var(--input-border);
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

  .modal-close:hover {
    background: var(--bg-tertiary);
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

  .detail-row .icon {
    font-size: 1.5rem;
    flex-shrink: 0;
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

  .pii-modal .modal-body {
    overflow-y: auto;
    min-height: 0;
  }

  .pii-modal .modal-subtitle {
    margin: 0.75rem 0 0;
    color: var(--text-primary);
    font-size: 1rem;
    font-weight: 400;
    line-height: 1.5;
    max-width: 65ch;
    text-wrap: pretty;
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
    .filter-search,
    .filter-extra,
    .filters-toggle {
      grid-column: 1 / -1;
    }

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
      grid-template-columns: 1fr;
    }

    .role-card.compact {
      flex-direction: column;
    }

    .role-actions-compact {
      flex-direction: row;
      width: 100%;
    }

    .role-actions-compact .btn {
      flex: 1;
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
      flex-direction: column;
    }

    .pii-modal .modal-actions .btn {
      width: 100%;
      white-space: nowrap;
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
</style>

